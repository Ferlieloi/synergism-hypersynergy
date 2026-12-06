import Decimal from 'break_infinity.js';
import type { ReadAntETAInputs } from '../../types/hs-game-bridge';
import { AchievementId } from '../hs-core/gds/hs-gamedata-api-achievement';
import { parseGameDataDecimal } from '../hs-core/gds/hs-gamedata-utils';
import { HSGlobal } from '../hs-core/hs-global';
import { HSLogger } from '../hs-core/hs-logger';
import { HSModule } from '../hs-core/module/hs-module';
import { ANT_MASTERY } from './hs-corruption-predictor/hs-corruption-ant-mastery';
import { projectAntProductionETA, type ForecastAntMastery } from './hs-reborn-elo-production';

interface ImmortalELOSample {
    at: number;
    value: number;
    gameSeconds: number;
}

const THRESHOLD_TRANCHES = [
    { stages: 100, perStage: 100 },
    { stages: 100, perStage: 1_000 },
    { stages: 100, perStage: 3_000 },
    { stages: 700, perStage: 20_000 },
    { stages: Number.POSITIVE_INFINITY, perStage: 100_000 }
] as const;

const SAMPLE_INTERVAL_MS = 1_000;
const SAMPLE_WINDOW_MS = 60_000;
const MIN_SAMPLE_SPAN_MS = 10_000;
const MAX_SAMPLE_GAP_MS = 8_000;
const FORECAST_INTERVAL_MS = 5_000;
const FORECAST_HISTORY_SIZE = 5;
const MIN_FORECAST_DISAGREEMENT_MS = 60_000;
const RELATIVE_FORECAST_DISAGREEMENT = 0.02;
const FORECAST_HALF_LIFE_MS = 15_000;
const MAX_FORECAST_ADJUSTMENT_PER_SECOND = 2;
const MAX_PROJECTION_SECONDS = 10 * 365.25 * 24 * 60 * 60;
const secondsFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

type ExposedPlayer = NonNullable<typeof HSGlobal.exposedPlayer>;

const AUTO_MASTERY_ACHIEVEMENTS = [AchievementId.AntCrumbsTier5, AchievementId.SacMultTier1, AchievementId.SacMultTier2,
    AchievementId.SacMultTier3, AchievementId.SacMultTier4, AchievementId.SacMultTier5, AchievementId.SacMultTier6,
    AchievementId.SacMultTier7, AchievementId.SacMultTier10];

function forecastAntMasteries(player: ExposedPlayer, tiers: number[]): ForecastAntMastery[] {
    if (!player.ants.toggles.autobuyMasteries) return [];
    const unlockedTiers = AUTO_MASTERY_ACHIEVEMENTS.filter(id => player.achievements[id] > 0).length;
    const candidates = [];
    for (const tier of tiers.slice(0, unlockedTiers)) {
        const mastery = player.ants.masteries[tier];
        if (!mastery || !ANT_MASTERY[tier]) continue;
        const [requirements, costs, multiplierLogs, power] = ANT_MASTERY[tier];
        for (let level = mastery.mastery; level < Math.min(mastery.highestMastery, costs.length); level++) {
            const logPerPurchaseBoost = Math.log1p((level + 1) * power + 0.01)
                - Math.log1p(level * power + (level > 0 ? 0.01 : 0));
            candidates.push({
                rebornELO: Math.max(player.ants.rebornELO, requirements[level]),
                tier,
                level,
                cost: costs[level],
                logPerPurchaseBoost,
                logOutputBoost: logPerPurchaseBoost * player.ants.producers[tier].purchased
                    + (multiplierLogs[level + 1] - multiplierLogs[level]) * Math.LN10
            });
        }
    }
    candidates.sort((a, b) => a.rebornELO - b.rebornELO || b.tier - a.tier || a.level - b.level);
    let particles = parseGameDataDecimal(player.reincarnationPoints);
    const nextLevel = tiers.map(tier => player.ants.masteries[tier]?.mastery ?? 0);
    return candidates.filter(candidate => {
        if (candidate.level !== nextLevel[candidate.tier]) return false;
        const cost = Decimal.pow(10, candidate.cost);
        if (particles.lt(cost)) return false;
        particles = particles.sub(cost);
        nextLevel[candidate.tier]++;
        return true;
    });
}

function forecastFromAntProduction(player: ExposedPlayer, gameEstimateSeconds: number,
    readAntInputs: ReadAntETAInputs): number | undefined {
    const ants = player.ants;
    if (!ants?.toggles?.autobuyProducers || !(ants.producers?.[0]?.purchased > 0)) return;

    const tiers = Object.keys(ants.producers).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
    if (!tiers.every((tier, index) => tier === index)) return;
    try {
        const native = readAntInputs(tiers);
        const logAntCounts = tiers.map(tier => parseGameDataDecimal(ants.producers[tier].generated)
            .add(ants.producers[tier].purchased).ln());
        const logCrumbsMade = parseGameDataDecimal(ants.crumbsThisSacrifice).ln();
        const challenge = player.currentChallenge?.ascension;
        const taxman = player.singularityChallenges?.taxmanLastStand;
        let exponent = 1;
        if (challenge === 12) exponent = 0.75;
        else if (challenge === 13 || (taxman?.enabled && taxman.completions >= 8)) exponent = 0.23;
        else if (challenge === 14) exponent = 0.2;
        else if (challenge === 15) exponent = player.platonicUpgrades[10] > 0 ? 0.625 : 0.5;

        const logWorkerSpeed = Math.log1p(player.upgrades[77] / 250)
            + Math.log1p(player.researches[96] / 5000) + Math.log1p((player.cubeUpgrades[65] ?? 0) / 250);
        const eloUpgradeLevel = ants.upgrades[12] ?? 0;
        const remainingELOUpgradeELO = ants.toggles.autobuyUpgrades && eloUpgradeLevel > 0
            ? Math.max(0, ants.antSacrificeCount - eloUpgradeLevel - 200) : 0;
        const logSpeedPerAntSpeedUpgrade = ants.toggles.autobuyUpgrades && ants.upgrades[0] > 0
            ? exponent * Math.log(1.1 + player.researches[101] / 1_000 + player.researches[162] / 1_000) : 0;
        const projection = {
            gameEstimateSeconds,
            rebornELO: ants.rebornELO,
            immortalELO: ants.immortalELO,
            logAntCounts,
            logCrumbsMade,
            logCrumbs: parseGameDataDecimal(ants.crumbs).ln(),
            purchasedWorkers: ants.producers[0].purchased,
            logSpeedPerRebornELO: exponent * Math.log(1.02),
            logSpeedPerPurchasedWorker: exponent * logWorkerSpeed,
            logSpeedPerAntSpeedUpgrade,
            masteryLevels: tiers.map(tier => ants.masteries[tier]?.mastery ?? 0),
            remainingELOUpgradeELO,
            maxSeconds: MAX_PROJECTION_SECONDS
        };
        // Reusing the current production chains after a mastery change is suitable for large colonies
        // whose newly produced ants dominate the previous population. Keep the small-colony model unchanged.
        const upcomingMasteries = logCrumbsMade >= 10_000 ? forecastAntMasteries(player, tiers) : [];
        return (upcomingMasteries.length ? projectAntProductionETA({ ...projection, upcomingMasteries }, native) : undefined)
            ?? projectAntProductionETA(projection, native);
    } catch {
        // Older or differently minified game bundles can still use the sampled estimate.
        return;
    }
}

function estimateImmortalELOGainPerSecond(samples: ImmortalELOSample[]): number {
    const first = samples[0];
    let timeSum = 0;
    let valueSum = 0;
    let timeSquaredSum = 0;
    let timeValueSum = 0;

    // Fit a slope across all samples so a purchase near either end of the window has less influence.
    for (const sample of samples) {
        const time = (sample.at - first.at) / 1_000;
        const value = sample.value - first.value;
        timeSum += time;
        valueSum += value;
        timeSquaredSum += time * time;
        timeValueSum += time * value;
    }

    const variance = timeSquaredSum - timeSum * timeSum / samples.length;
    const covariance = timeValueSum - timeSum * valueSum / samples.length;
    return variance > 0 ? Math.max(0, covariance / variance) : 0;
}

function stageSpeedMultiplier(singularityCount: number): number {
    const perkLevels = [1, 9, 25, 49, 81, 121, 169, 196, 225, 256, 289];
    let increase = 0;
    for (let index = perkLevels.length - 1; index >= 0; index--) {
        if (singularityCount >= perkLevels[index]) {
            increase = 0.0001 + 0.00009 * index;
            break;
        }
    }
    return Math.min(1, 0.98 + increase);
}

function geometricSum(start: number, count: number, ratio: number): number {
    if (count <= 0) return 0;
    if (ratio === 1) return count;
    return ratio ** start * (ratio ** count - 1) / (ratio - 1);
}

/**
 * Converts Reborn ELO into the amount of pre-stage production needed to create it.
 * This is the same stage integral used by the game, including the Singularity perk
 * which slightly weakens the 2% slowdown.
 */
export function productionRequiredForRebornELO(elo: number, singularityCount: number): number {
    if (!(elo > 0)) return 0;

    let remaining = elo;
    let stage = 0;
    let production = 0;
    const perStageProduction = 1 / stageSpeedMultiplier(singularityCount);

    for (const tranche of THRESHOLD_TRANCHES) {
        const completed = Math.min(tranche.stages, Math.floor(remaining / tranche.perStage));
        production += geometricSum(stage, completed, perStageProduction) * tranche.perStage;
        stage += completed;
        remaining -= completed * tranche.perStage;

        if (completed < tranche.stages) {
            production += remaining * perStageProduction ** stage;
            break;
        }
    }

    return production;
}

interface ProjectionInput {
    gameEstimateSeconds: number;
    rebornELO: number;
    immortalELO: number;
    immortalELOGainPerSecond: number;
    singularityCount: number;
}

/**
 * Projects when Reborn ELO catches a moving Immortal ELO target. The observed target
 * rate is kept for the duration of the game's original ETA, then held flat: this avoids
 * pretending that the current Ant autobuyer rate continues forever while still counting
 * the Immortal ELO it is expected to add during the grind.
 */
export function projectMovingRebornELOETA(input: ProjectionInput): number {
    const { gameEstimateSeconds, rebornELO, immortalELO, immortalELOGainPerSecond, singularityCount } = input;
    if (!(gameEstimateSeconds > 0) || !(immortalELO > rebornELO) || !(immortalELOGainPerSecond > 0)
        || !(immortalELO > 0)) return gameEstimateSeconds;

    const currentProduction = productionRequiredForRebornELO(rebornELO, singularityCount);
    const targetProduction = productionRequiredForRebornELO(immortalELO, singularityCount);
    const productionGap = targetProduction - currentProduction;
    const baseProductionPerSecond = productionGap / gameEstimateSeconds;
    if (!(baseProductionPerSecond > 0) || !Number.isFinite(baseProductionPerSecond)) return gameEstimateSeconds;

    const growthHorizon = Math.min(gameEstimateSeconds, MAX_PROJECTION_SECONDS);
    const productionAt = (seconds: number): number => {
        const growingFor = Math.min(seconds, growthHorizon);
        const relativeGrowth = immortalELOGainPerSecond / immortalELO;
        const whileGrowing = baseProductionPerSecond
            * (growingFor + 0.5 * relativeGrowth * growingFor ** 2);
        if (seconds <= growthHorizon) return currentProduction + whileGrowing;

        const finalSpeedScale = 1 + relativeGrowth * growthHorizon;
        return currentProduction + whileGrowing
            + baseProductionPerSecond * finalSpeedScale * (seconds - growthHorizon);
    };
    const targetAt = (seconds: number): number => immortalELO
        + immortalELOGainPerSecond * Math.min(seconds, growthHorizon);
    const caughtAt = (seconds: number): boolean => productionAt(seconds)
        >= productionRequiredForRebornELO(targetAt(seconds), singularityCount);

    let high = Math.max(1, gameEstimateSeconds);
    while (!caughtAt(high) && high < MAX_PROJECTION_SECONDS) high *= 2;
    high = Math.min(high, MAX_PROJECTION_SECONDS);
    if (!caughtAt(high)) return gameEstimateSeconds;

    let low = 0;
    for (let iteration = 0; iteration < 60; iteration++) {
        const middle = (low + high) / 2;
        if (caughtAt(middle)) high = middle;
        else low = middle;
    }

    return Math.max(gameEstimateSeconds, high);
}

/** Eases a revised forecast into the displayed finish time, in milliseconds. */
function adjustDisplayedRebornFinish(displayed: number, estimated: number, elapsedMs: number): number {
    const weight = 1 - 0.5 ** (elapsedMs / FORECAST_HALF_LIFE_MS);
    const adjustment = (estimated - displayed) * weight;
    const limit = elapsedMs * MAX_FORECAST_ADJUSTMENT_PER_SECOND;
    return displayed + Math.max(-limit, Math.min(limit, adjustment));
}

/** Displays a separate projection on the Ant Altar while instant Immortal ELO is active. */
export class HSRebornELOETA extends HSModule {
    #samples: ImmortalELOSample[] = [];
    #nextSampleAt = 0;
    #nextForecastAt = 0;
    #lastRebornELO?: number;
    #finishTimes: number[] = [];
    #forecast?: { latestFinish: number; medianFinish: number; recalculating: boolean; source: string };
    #displayedForecast?: { at: number; finishesAt: number };
    #row?: HTMLParagraphElement;

    async init(): Promise<void> {
        HSLogger.log('Initializing HSRebornELOETA module', this.context);
        window.__HS_updateRebornELOETA = (estimate, readAntInputs) => this.#update(estimate, readAntInputs);
        this.isInitialized = true;
    }

    #reset(): void {
        this.#samples = [];
        this.#nextForecastAt = 0;
        this.#lastRebornELO = undefined;
        this.#finishTimes = [];
        this.#forecast = undefined;
        this.#displayedForecast = undefined;
    }

    #hide(): void {
        if (this.#row) this.#row.hidden = true;
        this.#reset();
    }

    #show(nativeRow: HTMLElement, text: string, title = ''): void {
        if (!this.#row || this.#row.previousElementSibling !== nativeRow) {
            this.#row?.remove();
            this.#row = document.createElement('p');
            this.#row.id = 'hs-reborn-elo-eta';
            nativeRow.insertAdjacentElement('afterend', this.#row);
        }
        if (this.#row.textContent !== text) this.#row.textContent = text;
        if (this.#row.title !== title) this.#row.title = title;
        this.#row.hidden = false;
    }

    #showCountdown(nativeRow: HTMLElement, now: number): void {
        if (!this.#forecast) return;
        const { latestFinish, medianFinish, recalculating, source } = this.#forecast;
        const latestSeconds = Math.max(1, Math.ceil((latestFinish - now) / 1_000));
        const latestTitle = `${source}\nLatest forecast: ${secondsFormat.format(latestSeconds)} seconds.`;
        if (recalculating) {
            this.#show(nativeRow, '[HS] Recalculating time until max…', latestTitle);
            return;
        }
        const previous = this.#displayedForecast;
        const finishesAt = previous
            ? adjustDisplayedRebornFinish(previous.finishesAt, medianFinish, now - previous.at)
            : medianFinish;
        // Revise the shared finish time gradually while ordinary countdown time passes at its usual rate.
        this.#displayedForecast = { at: now, finishesAt };
        // The game confirms zero in #update once Reborn ELO actually reaches the target.
        const seconds = Math.max(1, Math.ceil((finishesAt - now) / 1_000));
        const title = Math.abs(latestSeconds - seconds) >= 60 ? latestTitle : source;
        this.#show(nativeRow, `[HS] Estimated time until max: ${secondsFormat.format(seconds)} seconds`, title);
    }

    #recordForecast(latestFinish: number, source: string, now: number): void {
        this.#finishTimes.push(latestFinish);
        if (this.#finishTimes.length > FORECAST_HISTORY_SIZE) this.#finishTimes.shift();

        const sorted = [...this.#finishTimes].sort((a, b) => a - b);
        const middle = Math.floor(sorted.length / 2);
        // Keep the first finish time until a third forecast can break a tie.
        const medianFinish = sorted.length < 3 ? this.#finishTimes[0]
            : (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[middle]) / 2;
        const tolerance = Math.max(MIN_FORECAST_DISAGREEMENT_MS, (medianFinish - now) * RELATIVE_FORECAST_DISAGREEMENT);
        const outliers = sorted.filter(finish => Math.abs(finish - medianFinish) > tolerance).length;
        const previous = this.#displayedForecast;
        const largeRevision = previous !== undefined && Math.abs(medianFinish - previous.finishesAt) > tolerance;
        const wasRecalculating = this.#forecast?.recalculating ?? false;
        const recalculating = outliers >= 2
            || (wasRecalculating ? sorted.length < FORECAST_HISTORY_SIZE : largeRevision);
        // Once the forecasts agree again, resume at their median instead of easing from a stale finish time.
        if (wasRecalculating && !recalculating) this.#displayedForecast = undefined;
        this.#forecast = { latestFinish, medianFinish, recalculating, source };
    }

    #update(gameEstimateSeconds: number | undefined, readAntInputs?: ReadAntETAInputs): void {
        if (gameEstimateSeconds === undefined || !Number.isFinite(gameEstimateSeconds)) {
            this.#hide();
            return;
        }

        const now = performance.now();
        const mayHaveReachedMax = gameEstimateSeconds <= 0 && this.#samples.length > 0;
        if (now < this.#nextSampleAt && !mayHaveReachedMax) return;
        this.#nextSampleAt = now + SAMPLE_INTERVAL_MS;

        // The hook runs from the Altar renderer. Also check the overview is actually displayed.
        const nativeRow = document.getElementById('rebornELOTimeRemaining');
        if (!nativeRow || nativeRow.getClientRects().length === 0) {
            this.#hide();
            return;
        }

        const player = HSGlobal.exposedPlayer;
        const rebornELO = Number(player?.ants?.rebornELO);
        const immortalELO = Number(player?.ants?.immortalELO);
        const instantImmortal = Number(player?.cubeUpgrades?.[49]) > 0;
        if (!player || !instantImmortal || !Number.isFinite(rebornELO) || !Number.isFinite(immortalELO)) {
            this.#hide();
            return;
        }

        if (gameEstimateSeconds <= 0) {
            this.#reset();
            if (rebornELO >= immortalELO) this.#show(nativeRow, '[HS] Estimated time until max: 0 seconds');
            else this.#hide();
            return;
        }

        const previous = this.#samples.at(-1);
        const gameSeconds = Number(player.antSacrificeTimerReal);
        if ((previous && (immortalELO < previous.value || now - previous.at > MAX_SAMPLE_GAP_MS))
            || (previous && gameSeconds < previous.gameSeconds)
            || (this.#lastRebornELO !== undefined && rebornELO < this.#lastRebornELO)) {
            this.#reset();
        }
        this.#lastRebornELO = rebornELO;
        this.#samples.push({ at: now, value: immortalELO, gameSeconds });
        while (this.#samples.length > 1 && this.#samples[0].at < now - SAMPLE_WINDOW_MS) this.#samples.shift();

        if (now < this.#nextForecastAt) {
            this.#showCountdown(nativeRow, now);
            return;
        }
        this.#nextForecastAt = now + FORECAST_INTERVAL_MS;

        // Native production uses the current save state, so it can forecast on the first visible render.
        // History is only needed for wall-clock calibration and the fallback based on observed ELO gains.
        const productionForecast = readAntInputs && forecastFromAntProduction(player, gameEstimateSeconds, readAntInputs);
        const firstSample = this.#samples[0];
        const sampleSpanMs = now - firstSample.at;
        const hasSampleHistory = sampleSpanMs >= MIN_SAMPLE_SPAN_MS;
        if (productionForecast === undefined && !hasSampleHistory) {
            this.#show(nativeRow, '[HS] Estimating time until max…');
            return;
        }

        const sampledClockRate = hasSampleHistory ? (gameSeconds - firstSample.gameSeconds) / (sampleSpanMs / 1_000) : 1;
        const gameSecondsPerSecond = sampledClockRate >= 0.25 && sampledClockRate <= 4 ? sampledClockRate : 1;
        const projectedSeconds = productionForecast ?? projectMovingRebornELOETA({
            gameEstimateSeconds,
            rebornELO,
            immortalELO,
            immortalELOGainPerSecond: estimateImmortalELOGainPerSecond(this.#samples) / gameSecondsPerSecond,
            singularityCount: Number(player?.singularityCount) || 0
        });
        const seconds = (Number.isFinite(projectedSeconds) ? projectedSeconds : gameEstimateSeconds) / gameSecondsPerSecond;
        const source = productionForecast === undefined
            ? 'Projected from recent Immortal ELO gains.'
            : 'Projected from ant production, worker purchases, and Reborn ELO stages.';
        this.#recordForecast(now + seconds * 1_000, source, now);
        this.#showCountdown(nativeRow, now);
    }
}
