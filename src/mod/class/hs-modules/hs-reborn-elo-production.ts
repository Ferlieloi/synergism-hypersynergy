import type { ReadAntETAInputs } from '../../types/hs-game-bridge';

const WORKER_LOG_COST_INCREASE = Math.log(3);
const ELO_UPGRADE_LOG_COST_INCREASE = 4 * Math.LN10;
const PRODUCER_LOG_COST_INCREASES = [WORKER_LOG_COST_INCREASE, ...[1, 2, 4, 8, 16, 32, 64, 128].map(n => n * Math.LN10)];
const MASTERY_SELF_POWER_INCREMENTS = [0.001, 0.002, 0.005, 0.01, 0.02, 0.04, 0.1, 0.3, 0.5];
const MAX_STEPS = 2_048;

function logAdd(a: number, b: number): number {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    return Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
}

export interface ForecastAntMastery {
    rebornELO: number;
    tier: number;
    logOutputBoost: number;
    logPerPurchaseBoost: number;
}

interface AntProductionProjection {
    gameEstimateSeconds: number;
    rebornELO: number;
    immortalELO: number;
    logAntCounts: number[];
    logCrumbsMade: number;
    logCrumbs: number;
    purchasedWorkers: number;
    logSpeedPerRebornELO: number;
    logSpeedPerPurchasedWorker: number;
    logSpeedPerAntSpeedUpgrade?: number;
    masteryLevels?: number[];
    upcomingMasteries?: readonly ForecastAntMastery[];
    remainingELOUpgradeELO?: number;
    maxSeconds: number;
}

/** Forecasts an uninterrupted ant grind using the game's current production and stage calculations. */
export function projectAntProductionETA(
    input: AntProductionProjection,
    native: ReturnType<ReadAntETAInputs>
): number | undefined {
    const initialRequired = native.requiredProduction(input.rebornELO);
    const baseSpeedPerELO = (native.requiredProduction(input.immortalELO) - initialRequired)
        / input.gameEstimateSeconds / native.effectiveELO;
    if (!Number.isFinite(baseSpeedPerELO) || baseSpeedPerELO <= 0 || !Number.isFinite(native.eloPerWorker)
        || native.eloPerWorker <= 0 || !Number.isFinite(native.logProduction[0])) return;

    // Every tier generates the tier below it. In units of ant production time, each tier's existing
    // ants add a polynomial term to cumulative crumbs, with one integration per tier in the chain.
    const logCrumbCoefficients = [native.logProduction[0]];
    let lowerTierRates = 0;
    for (let tier = 1; tier < native.logProduction.length; tier++) {
        const lowerTierRate = native.logProduction[tier - 1] - input.logAntCounts[tier - 1];
        if (!Number.isFinite(lowerTierRate)) {
            if (native.logProduction.slice(tier).some(Number.isFinite)) return;
            break;
        }
        lowerTierRates += lowerTierRate - Math.log(tier + 1);
        logCrumbCoefficients.push(native.logProduction[tier] + lowerTierRates);
    }

    // Worker prices grow geometrically. Use crumbs made this sacrifice as the budget baseline to
    // approximate the same share of future crumbs going to workers as has gone to them so far.
    const logWorkerSpend = input.purchasedWorkers > 0
        ? (input.purchasedWorkers - 1) * WORKER_LOG_COST_INCREASE : -Infinity;
    const logBudget = Math.max(input.logCrumbsMade, logAdd(input.logCrumbs, logWorkerSpend));
    if (!Number.isFinite(logBudget)) return;

    const logBudgetGrowth = (logProductionTime: number): number => {
        let logCrumbs = -Infinity;
        for (let tier = 0; tier < logCrumbCoefficients.length; tier++) {
            logCrumbs = logAdd(logCrumbs, logCrumbCoefficients[tier] + (tier + 1) * logProductionTime);
        }
        return logAdd(0, logCrumbs - logBudget);
    };

    // Remove purchase speed bonuses from the time integral, then recover boosted ant production time.
    // Locally, these bonuses turn the speed multiplier into a power of production time. Integrating
    // that power in log space avoids millions of tiny steps when crumb counts grow by huge exponents.
    // Mastery boosts each tier's production per purchase. Along the chain the multipliers combine,
    // so represent their product as an equal per-tier boost in the effective production time.
    let masteryPower = 0;
    for (let tier = 0; tier < logCrumbCoefficients.length; tier++) {
        const level = input.masteryLevels?.[tier] ?? 0;
        if (level > 0) {
            masteryPower += Math.log1p(level * MASTERY_SELF_POWER_INCREMENTS[tier] + 0.01)
                / PRODUCER_LOG_COST_INCREASES[tier];
        }
    }
    let purchaseSpeedPower = input.logSpeedPerPurchasedWorker / WORKER_LOG_COST_INCREASE
        + (input.logSpeedPerAntSpeedUpgrade ?? 0) / Math.LN10
        + masteryPower / logCrumbCoefficients.length;
    if (!(purchaseSpeedPower >= 0 && purchaseSpeedPower * logCrumbCoefficients.length < 1)) return;
    const boostedTime = (logEffort: number): number => {
        if (purchaseSpeedPower === 0) return logEffort;
        let logTime = logEffort;
        for (let iteration = 0; iteration < 8; iteration++) {
            const growth = logBudgetGrowth(logTime);
            const power = purchaseSpeedPower * (logBudgetGrowth(logTime + 0.5) - logBudgetGrowth(logTime - 0.5));
            const logIntegratedEffort = logTime - purchaseSpeedPower * growth - Math.log1p(-power);
            const correction = (logIntegratedEffort - logEffort) / (1 - power);
            logTime -= correction;
            if (Math.abs(correction) < 1e-5) break;
        }
        return logTime;
    };
    const effectiveELOAt = (logEffort: number): number => {
        const growth = logBudgetGrowth(boostedTime(logEffort));
        const upgradeELO = Math.min(growth / ELO_UPGRADE_LOG_COST_INCREASE, input.remainingELOUpgradeELO ?? 0);
        return native.effectiveELO + native.eloPerWorker * (growth / WORKER_LOG_COST_INCREASE + upgradeELO);
    };

    let reborn = input.rebornELO;
    let required = initialRequired;
    let target = input.immortalELO;
    let effectiveELO = native.effectiveELO;
    let logEffort = -Infinity;
    let seconds = 0;
    const masteries = input.upcomingMasteries ?? [];
    let nextMastery = 0;
    // Integrate in Reborn ELO rather than wall time so late stages can take much longer per step.
    const step = Math.max(0.01, (target - reborn) / 256);
    for (let index = 0; index < MAX_STEPS; index++) {
        // Buy at the ELO threshold rather than freezing the snapshot's mastery levels for the whole run.
        while (nextMastery < masteries.length && masteries[nextMastery].rebornELO <= reborn) {
            const mastery = masteries[nextMastery++];
            if (mastery.tier >= logCrumbCoefficients.length) continue;
            // Once the colony is growing exponentially, output after the unlock dominates earlier output.
            // Adjust each production chain that passes through this tier and its speed per future purchase.
            for (let tier = mastery.tier; tier < logCrumbCoefficients.length; tier++) {
                logCrumbCoefficients[tier] += mastery.logOutputBoost;
            }
            purchaseSpeedPower += mastery.logPerPurchaseBoost
                / PRODUCER_LOG_COST_INCREASES[mastery.tier] / logCrumbCoefficients.length;
            if (!(purchaseSpeedPower * logCrumbCoefficients.length < 1)) return;
            if (logEffort !== -Infinity) {
                effectiveELO = effectiveELOAt(logEffort);
                target = Math.max(target, effectiveELO);
            }
        }
        const nextReborn = Math.min(reborn + step, masteries[nextMastery]?.rebornELO ?? Infinity);
        const nextRequired = native.requiredProduction(nextReborn);
        const production = nextRequired - required;
        if (!Number.isFinite(production) || production <= 0) return;

        const logSpeed = input.logSpeedPerRebornELO * (reborn - input.rebornELO);
        const rebornBoost = input.logSpeedPerRebornELO * (nextReborn - reborn);
        // Average the exponential Reborn ELO speed bonus over this step.
        const logAverageBoost = rebornBoost > 0
            ? rebornBoost + Math.log(-Math.expm1(-rebornBoost) / rebornBoost) : 0;
        const firstDuration = production / (baseSpeedPerELO * effectiveELO);
        const firstEffort = logAdd(logEffort, Math.log(firstDuration) + logSpeed + logAverageBoost);
        const endELO = effectiveELOAt(firstEffort);
        const duration = production / (baseSpeedPerELO * (effectiveELO + endELO) / 2);
        logEffort = logAdd(logEffort, Math.log(duration) + logSpeed + logAverageBoost);
        effectiveELO = effectiveELOAt(logEffort);
        const nextTarget = Math.max(target, effectiveELO);

        const gap = target - reborn;
        const nextGap = nextTarget - nextReborn;
        if (nextGap <= 0) {
            const catchUpSeconds = seconds + duration * gap / (gap - nextGap);
            return catchUpSeconds <= input.maxSeconds ? catchUpSeconds : undefined;
        }
        seconds += duration;
        if (!Number.isFinite(seconds) || seconds > input.maxSeconds) return;
        reborn = nextReborn;
        required = nextRequired;
        target = nextTarget;
    }
}
