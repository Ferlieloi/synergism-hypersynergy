import Decimal from 'break_infinity.js';
import { computeFreeAntUpgradeLevels } from '../../hs-core/gds/hs-gamedata-api-ant';
import { AntUpgrades } from '../../../types/data-types/hs-gamedata-api-types';
import { AchievementId } from '../../hs-core/gds/hs-gamedata-api-achievement';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { heaterCoinRunePurchasedLevel } from '../hs-heater/hs-heater-coins';
import { getRuneEXP, parseGameDataDecimal } from '../../hs-core/gds/hs-gamedata-utils';
import type { GameDecimal } from '../../../types/data-types/hs-player-savedata';
import { buildC15ProductionModel, corruptionChallengeCaps } from './hs-corruption-prediction-model';
import type { C15GameData } from './hs-corruption-production';

// A reusable no-purchase growth sample. Deliberately exclude earned coins, buildings,
// producer balances, current score, record, forge levels and every native production rate.
const growthFields = ['researches', 'unlocks', 'achievements', 'ants', 'commonFragments', 'rareFragments',
    'epicFragments', 'legendaryFragments', 'uncommonFragments', 'mythicalFragments', 'talismanShards',
    'talismans', 'runeEXP', 'blessingEXP', 'spiritEXP', 'runeLevels',
    'obtainium', 'challengecompletions', 'highestchallengecompletions', 'constantUpgrades'] as const;

export function sampleC15Growth(data: C15GameData, beforeSacrifice?: C15GameData) {
    if (data.currentChallenge.ascension !== 15) throw new Error('Sample growth inside Challenge 15.');
    const fields = Object.fromEntries(growthFields.map(key => [key, data[key]])) as Pick<C15GameData, typeof growthFields[number]>;
    const history = data.history?.ants?.at(-1);
    const reward = history?.offerings;
    // The 4.4.2 history contains a live Decimal even though older saves used numbers.
    const lastSacrifice = beforeSacrifice && reward ? {
        eloMultiplier: history.baseELO > 0 ? history.effectiveELO / history.baseELO : undefined,
        reborn: beforeSacrifice.ants.rebornELO,
        mastery: Object.values(beforeSacrifice.ants.masteries).map(m => m.mastery),
        particles: parseGameDataDecimal(beforeSacrifice.reincarnationPoints).plus(1).log10(),
        offerings: parseGameDataDecimal(reward as unknown as GameDecimal).log10(),
        blessing: beforeSacrifice.blessingEXP?.map(value => parseGameDataDecimal(value).plus(1).log10()),
        spirit: beforeSacrifice.spiritEXP?.map(value => parseGameDataDecimal(value).plus(1).log10()),
    } : undefined;
    return { fields, lastSacrifice, talismanShardsThisAscension: data.stats.talismanShardsThisAscension,
        platonicUpgrades: [...data.platonicUpgrades], singularity: data.singularityCount };
}

// Buy.ts convertLegacyTesseractBuildingsPaid. Older exports store a
// cumulative payment instead of the purchased count.
export function tesseractOwned(building: {owned?: number; paid?: number}, index: number) {
    if (building.owned !== undefined) return building.owned;
    const paid = building.paid;
    if (paid === undefined || !Number.isFinite(paid) || paid < 0) throw new Error('Missing tesseract building count.');
    const cost = 10 ** index;
    const total = (n: number) => cost * (n * (n + 1) / 2) ** 2;
    const count = Math.floor((Math.sqrt(1 + 8 * Math.sqrt(paid / cost)) - 1) / 2);
    if (total(count + 1) <= paid) return count + 1;
    return count > 0 && total(count) > paid ? count - 1 : count;
}

// Conservative contribution from one 25 ms pass through all five tesseract tiers.
// Include the first two constant upgrades. Ignore speed and other bonuses. Do not stringify the
// resulting Decimal, whose exponent can exceed break_infinity's serialization limit.
export function shardFloor(api: HSGameDataAPI, data: C15GameData) {
    const current = parseGameDataDecimal(data.ascendShards);
    if (!Number.isFinite(current.exponent) || String(data.ascendShards) === 'Infinity')
        throw new Error('Use an unrounded live shard balance.');
    const buildings = [data.ascendBuilding1,data.ascendBuilding2,data.ascendBuilding3,
        data.ascendBuilding4,data.ascendBuilding5].map(tesseractOwned);
    const owned = buildings[4];
    const platonic = data.platonicUpgrades[18] ?? 0;
    const achievement = data.achievements?.[AchievementId.ConstantTier11] ? 0.01 : 0;
    const first = Math.log10(1.05 + achievement + 0.001 * platonic) * (data.constantUpgrades[1] ?? 0);
    const total = buildings.reduce((sum,n)=>sum+n,0);
    const scale = total > 100000 ? Math.sqrt(100000) * Math.sqrt(total) : total;
    const maximum = 100 + 1000 * achievement + 10 * api.quarkShop.getShopUpgradeEffects('constantEX', 'maxPercentIncrease')
        + 1000 * (api.calculateChallenge15Reward('exponent') - 1) + 3 * platonic;
    const second = Math.log10(1 + 0.001 * Math.min(maximum, data.constantUpgrades[2] ?? 0)) * scale;
    const gain = Math.log10(owned) + 5 * (Math.log10(0.05 * 0.025) + first + second);
    if (!(gain > current.exponent + 1)) return data.ascendShards;
    return { mantissa: 1, exponent: Math.floor(gain) } as unknown as GameDecimal;
}

export type C15Growth = ReturnType<typeof sampleC15Growth>;
type GrowthFields = { -readonly [K in keyof C15Growth['fields']]: C15Growth['fields'][K] };

/** Estimate a settled push, starting from the candidate's actual entry state.
 * Pre-AOAG uses a projected growth sample for the same push.
 * The entry-only mode assumes all lower caps and automated production research.
 * Recompute C15 reward feedback from the candidate's own projected score. */
export function estimateC15Hold(api: HSGameDataAPI, entry: C15GameData, growth?: C15Growth, lower = 0, seed = entry.challenge15Exponent,
    scratch = api.createCalculationSnapshot(entry), initial = api.createCalculationSnapshot(entry)) {
    if (entry.currentChallenge.ascension !== 15 || entry.currentChallenge.reincarnation || entry.currentChallenge.transcension
        || parseGameDataDecimal(entry.coinsThisAscension).plus(1).log10() > 3)
        throw new Error('Use a fresh C15 entry before the lower challenge sweep.');
    if (lower !== 0 && lower !== 6) throw new Error('Only the hold and C6 revisit are supported.');
    // PU17 changes ordinary corruption (overridden inside C15). PU18 feeds
    // the constant-upgrade multipliers in shardFloor via the candidate entry.
    // PU19 boosts Chronos through the GDS effective hepteract formula.
    if (growth && (growth.singularity !== entry.singularityCount
        || growth.platonicUpgrades.some((level, i) => i !== 17 && i !== 18 && i !== 19 && entry.platonicUpgrades[i] !== level)))
        throw new Error('Different progression at C15 entry. Run this purchase natively.');
    const data = { ...entry, ...growth?.fields, upgrades: [...entry.upgrades],
        stats: { ...entry.stats, talismanShardsThisAscension: growth?.talismanShardsThisAscension ?? entry.stats.talismanShardsThisAscension },
        currentChallenge: { ...entry.currentChallenge, reincarnation: lower } };
    const autoRecord = initial.quarkShop.getShopUpgradeEffects('challenge15Auto', 'unlocked');
    const caps = corruptionChallengeCaps(initial, entry);
    if (!growth) {
        if (!(entry.runeLevels?.[6] ?? 0) || !entry.autoResearchToggle || entry.autoResearchMode !== 'cheapest')
            throw new Error('This push needs a no-purchase growth sample.');
        data.challengecompletions = [...caps, ...entry.challengecompletions.slice(11)];
        // Research.ts maxima for automated production and tax upgrades on a capped push.
        const research = [...entry.researches];
        for (const id of [1, 2, 3, 18, 19, 20, 39, 40]) research[id] = 1;
        for (const id of [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 33, 34, 35, 36, 37, 38,
            51, 52, 53, 54, 55, 126, 127, 128, 141, 142, 143, 156, 157, 158, 171, 172, 173]) research[id] = 10;
        for (const id of [86, 87, 88, 89, 93, 94, 186, 187, 188]) research[id] = 20;
        data.researches = research;
    }
    const incomplete = caps.some((cap, i) => i > 0 && data.challengecompletions[i] < cap);
    data.ascendShards = shardFloor(initial, data);
    // Construction and rune stats are built before the first tick. Evaluate them
    // with the inexpensive automated upgrades that the settled state has recovered.
    for (const id of [48, 61, 66, 71]) data.upgrades[id] = 1;

    if (autoRecord) data.challenge15Exponent = Math.max(seed, entry.challenge15Exponent);
    let previous: { x: number; delta: number } | undefined;
    const maxIterations = 32;
    for (let iteration = 1; iteration <= maxIterations; iteration++) {
        const model = buildC15ProductionModel(api, data, scratch);
        const run = model.createProductionRun();
        let best = 0;
        for (let tick = 1; tick <= 360; tick++) {
            run.advance(0.025, model.completions);
            if (tick % 20) continue;
            const score = run.score().score;
            if (tick >= 80 && best > 0 && score <= best * (1 + 1e-8)) break;
            best = score;
        }
        const { score } = run.score();
        if (!growth && !run.atProductionCaps()) return undefined;
        if (!Number.isFinite(score) || score <= 0) throw new Error('Invalid C15 hold score.');
        const x = Math.log(Math.max(1, data.challenge15Exponent));
        const delta = Math.log(score) - x;
        const floor = data.challenge15Exponent === entry.challenge15Exponent && delta <= 0;
        if (!autoRecord || floor || Math.abs(delta) < 1e-6 || iteration === maxIterations)
            return { score, record: Math.max(entry.challenge15Exponent, score), iteration, incomplete,
                converged: !autoRecord || Math.abs(delta) < 1e-6 || floor, lower,
                projection: { ...run.growthInputs(), data, model, caps, scratch } };
        // Automatic rewards can have multiple stable scores. Extrapolating while
        // the record is still far below production can skip the first one.
        // Follow earned scores until the residual is small, then use a local secant.
        const factor = previous ? (x - previous.x) / (previous.delta - delta) : 1;
        const step = previous && Math.abs(previous.delta) < 0.05 && Math.abs(delta) < 0.02
            && factor > 1 && factor <= 3 ? factor : 1;
        data.challenge15Exponent = Math.max(entry.challenge15Exponent, Math.exp(x + step * delta));
        previous = { x, delta };
    }
    throw new Error('Unreachable C15 iteration limit.');
}

type Hold = NonNullable<ReturnType<typeof estimateC15Hold>>;
type Projection = Hold['projection'] & { controlVisits?: number[] };
type Samples = { hold: C15Growth; revisit?: C15Growth; reference?: Projection };

// A control needs a single production solve, independent of the number of buying plans.
export function prepareC15Control(api: HSGameDataAPI, entry: C15GameData, samples: Samples): Samples {
    const baseline = estimateC15Hold(api, entry, samples.hold);
    if (!baseline?.converged) throw new Error('The control did not converge.');
    return { ...samples, reference: { ...baseline.projection, controlVisits: [] } };
}

function visitCoins(p: Projection, challenge: number) {
    const run = p.model.createProductionRun();
    run.enter(challenge);
    for (let tick = 0; tick < 40; tick++) run.advance(0.025, p.model.completions);
    return run.score().coinsThisAscensionLog10;
}

const logRatio = (a: number, b: number) => a > 0 && b > 0 ? Math.log10(a / b) : 0;

// In the exponential range a tenfold change in log10(coins) buys 15 more
// transcension completions, or 12 / scaling more C10 completions. Compare
// identical lower resets to cancel timing and difficulty shared by the pair.
function projectChallenges(ref: Projection, plan: Projection) {
    const ctx = plan.scratch;
    const counts = [...ref.data.challengecompletions];
    const difficulty = logRatio(
        ref.scratch.calculateChallenge15Reward('transcendChallengeReduction'),
        ctx.calculateChallenge15Reward('transcendChallengeReduction'));
    for (const id of [3, 10]) {
        if (counts[id] >= ref.caps[id] || counts[id] < (id === 3 ? 100 : 25)) continue;
        const scaling = 1 + ctx.quarkShop.getShopUpgradeEffects('challengeTome', 'c9c10ScalingReduction')
            + ctx.quarkShop.getShopUpgradeEffects('challengeTome2', 'c9c10ScalingReduction');
        // Every purchase compares to the same unmodified no-buy projection.
        const baseline = ref.controlVisits ? ref.controlVisits[id] ??= visitCoins(ref, id) : visitCoins(ref, id);
        const delta = logRatio(visitCoins(plan, id), baseline) + difficulty;
        const increase = Math.round(delta * (id === 3 ? 15 : 12 / scaling));
        counts[id] = Math.min(ref.caps[id], counts[id] + Math.max(0, increase));
    }
    return counts;
}

function scaleAmount(amount: GameDecimal, change: number) {
    if (!change) return amount;
    return parseGameDataDecimal(amount).times(Decimal.pow(10, change)) as unknown as GameDecimal;
}

// AntMasteries/data and AntProducers/data, game 4.4.2. Costs and base speed
// are log10 values. Index a requirement by the current level, speed by the new level.
const masteryData = [
    { power: 0.001, elo: [0, 0, 0, 0, 0, 500, 1250, 3000, 7500, 25000, 256000, 1024000],
        cost: [700, 1200, 2600, 5000, 12500, 20000, 32000, 100000, 800000, 3000000, 10000000, 100000000],
        speed: [0, 0.477121255, 0.954242509, 1.301029996, 2, 4, 6, 9, 11, 20, 50, 200, 1000] },
    { power: 0.002, elo: [0, 0, 0, 0, 2500, 3000, 8000, 30000, 60000, 115000, 403000, 1344000],
        cost: [1000, 2000, 3000, 12500, 40000, 100000, 1500000, 5000000, 10000000, 17500000, 175000000, 1750000000],
        speed: [0, 0.602059991, 1.204119983, 2, 4.301029996, 8.477121255, 11.477121255, 25, 40, 70, 120, 400, 1400] },
    { power: 0.005, elo: [0, 0, 1250, 2600, 6000, 9000, 27000, 55000, 100000, 180000, 598000, 1996000],
        cost: [2500, 6000, 20000, 60000, 400000, 1000000, 2000000, 4000000, 8000000, 20000000, 40000000, 300000000],
        speed: [0, 1, 2.301029996, 4, 7, 9, 16, 32, 55, 100, 160, 600, 2000] },
    { power: 0.01, elo: [0, 0, 2700, 10000, 25000, 42000, 65000, 102000, 160000, 260000, 800000, 2900000],
        cost: [6000, 15000, 70000, 2000000, 5000000, 10000000, 25000000, 60000000, 120000000, 300000000, 1000000000, 5000000000],
        speed: [0, 1.77815125, 4, 8, 12, 24, 48, 80, 120, 200, 300, 800, 3000] },
    { power: 0.02, elo: [2500, 3100, 11000, 22000, 44000, 83000, 142000, 221000, 333333, 500000, 1500000, 4300000],
        cost: [50000, 100000, 1200000, 5000000, 8000000, 12500000, 30000000, 80000000, 200000000, 500000000, 2000000000, 8000000000],
        speed: [0, 3, 7, 14, 24, 48, 80, 120, 200, 300, 600, 1550, 4500] },
    { power: 0.04, elo: [6000, 12000, 31000, 61000, 122000, 200000, 340000, 525000, 740000, 1115000, 2400000, 6200000],
        cost: [40000, 100000, 250000, 600000, 1250000, 3000000, 8000000, 20000000, 50000000, 150000000, 600000000, 1250000000],
        speed: [0, 5, 12, 24, 48, 80, 120, 200, 300, 600, 1000, 2500, 7000] },
    { power: 0.1, elo: [23000, 53000, 100000, 190000, 377000, 621000, 1021000, 1600000, 2340000, 3400000, 4400000, 5999000],
        cost: [100000, 400000, 1250000, 4000000, 6000000, 13000000, 26000000, 50000000, 150000000, 400000000, 1000000000, 3000000000],
        speed: [0, 24, 48, 80, 120, 200, 300, 600, 1000, 1800, 3000, 5000, 10000] },
    { power: 0.3, elo: [100000, 200000, 400000, 750000, 1400000, 2400000, 3500000, 4666000, 6020000, 7250000, 9000000, 10000000],
        cost: [400000, 1250000, 4000000, 6000000, 13000000, 26000000, 50000000, 150000000, 400000000, 1000000000, 3000000000, 10000000000],
        speed: [0, 80, 120, 200, 300, 600, 1000, 1800, 3000, 5000, 11000, 25000, 60000] },
    { power: 0.5, elo: [2500000, 3500000, 4500000, 5500000, 6250000, 7000000, 7750000, 8500000, 9250000, 10000000, 11000000, 12500000],
        cost: [0, 0.301029996, 0.477121255, 0.602059991, 0.698970004, 0.77815125, 0.84509804, 0.903089987, 0.954242509, 1, 1.041392685, 1.079181246],
        speed: [0, 2500, 4200, 8000, 13000, 19000, 26000, 34000, 43000, 55000, 70000, 90000, 150000] },
];
const producerStart = [0, 1, 5, 12, 145, 700, 5000, 25000, 1e6];

export function masteryGain(sac: C15Growth['lastSacrifice'], tiers: number, peak: number, crumbs: number, elo: number) {
    if (!sac || (!crumbs && !elo)) return 0;
    let gain = 0;
    for (let i = 0; i < tiers; i++) {
        const { power, cost, speed, elo: required } = masteryData[i];
        const old = sac.mastery[i] ?? 0;
        let level = old;
        // Count only newly reachable levels. A stalled control may have unspent
        // resources and cannot establish the timing of an already affordable purchase.
        if (sac.reborn < required[old]) {
            while (level < required.length && sac.reborn + elo >= required[level] && sac.particles >= cost[level]) level++;
        }
        const step = i ? 2 ** (i - 1) : Math.log10(3);
        const previous = (peak - producerStart[i]) / step;
        const boost = (n: number) => n ? Math.log10(1.01 + power * n) : 0;
        gain += speed[level] - speed[old] + previous * (boost(level) - boost(old)) + crumbs / step * boost(level);
    }
    return gain;
}

// Linearize the late ant run around the control. Near saturation the linked
// producers multiply by ant speed once per tier. More workers increase both
// ELO and speed, so feed their incremental purchases back into the chain.
function antGrowth(base: HSGameDataAPI, ctx: HSGameDataAPI, ref: Projection, counts: readonly number[],
    obtainium: number, blessing: number, speed: number, sac: C15Growth['lastSacrifice']) {
    const p = ref.data;
    const a = p.ants;
    const previous = p.challengecompletions;
    if (!a.toggles.autobuyUpgrades || !a.toggles.maxBuyUpgrades || !a.toggles.autobuyProducers
        || !a.toggles.maxBuyProducers || !a.immortalELO || !a.upgrades[6] || !p.blessingEXP?.[4]) return a;
    const log = Math.log10;
    const r = p.researches;
    const loom = parseGameDataDecimal(p.obtainium).plus(1).log10();
    const level = base.rune.getRuneLevelFromEXP('superiorIntellect', getRuneEXP(p, 'superiorIntellect'))
        + base.rune.getRuneFreeLevels('superiorIntellect');
    const power = heaterCoinRunePurchasedLevel(parseGameDataDecimal(p.blessingEXP[4]), 1e15, 4)
        * level * (1 + 0.069 * r[134]) * base.talisman.getTalismanEffects('midas').blessingBonus
        * (1 + 0.1 * parseGameDataDecimal(p.epicFragments).plus(1).log10() * r[174])
        * (1 + r[194] / 50) * (1 + r[160] / 4) * base.calculateChallenge15Reward('blessingBonus') / 1e6;
    if (power < 1 || loom < 1) return a;
    const fromObtainium = (loom + obtainium) * Math.log1p(power * 10 ** blessing) - loom * Math.log1p(power);
    const total = counts.reduce((sum, n, i) => sum + n - previous[i], 0);
    const extra = fromObtainium + 4 * speed + total * log(1 + p.platonicUpgrades[12] / 100);
    // Producer 8 opens at 1e25000 crumbs. Persistent upgrade purchases
    // survive the last sacrifice even when workers have only just restarted.
    const tiers = producerStart.filter(n => n <= a.upgrades[1] + 2).length;
    const exponent = (p.singularityChallenges.taxmanLastStand.enabled && p.singularityChallenges.taxmanLastStand.completions >= 8
        ? 0.23 : 0.5) * (p.platonicUpgrades[10] ? 1.25 : 1);
    const perk = [2, 10, 26, 50, 82, 122, 170, 197, 226, 257, 290].filter(n => n <= p.singularityCount).length;
    const eloBonus = (elo: number) => !perk ? 0 : Math.min(elo, 200000) * (0.02 + 0.018 * (perk - 1))
        + Math.min(1800000, Math.max(0, elo - 200000)) * (0.001 + 0.0009 * (perk - 1));
    const eloMult = sac?.eloMultiplier ?? 1.07 + 0.05 * p.platonicUpgrades[12] + base.calculateSingularityDebuff('Ant ELO');
    const worker = log(1.004 * (1 + r[96] / 5000) * (1 + (p.cubeUpgrades[65] ?? 0) / 250));
    const perUpgrade = log(1.1 + (r[101] + r[162]) / 1000) / base.corruption.getChallenge15CorruptionEffect('extinction');
    const freeBase = Math.min(a.upgrades[1], computeFreeAntUpgradeLevels(base));
    const freePlan = computeFreeAntUpgradeLevels(ctx);
    const antSpeed = logRatio(ctx.calculateChallenge15Reward('antSpeed'), base.calculateChallenge15Reward('antSpeed'));
    let crumbs = 0;
    let elo = 0;
    for (let i = 0; i < 8; i++) {
        const workers = crumbs / log(3);
        elo = (workers + 100 * (counts[10] - previous[10]) + eloBonus(a.immortalELO + elo) - eloBonus(a.immortalELO)) * eloMult;
        const mastery = a.toggles.autobuyMasteries ? masteryGain(sac, tiers, a.upgrades[1] + 2, crumbs, elo) : 0;
        const free = Math.min(a.upgrades[1] + crumbs, freePlan) - freeBase;
        crumbs = mastery + tiers * exponent * (extra + antSpeed + elo * log(1.02) + workers * worker + (crumbs + free) * perUpgrade);
    }
    const upgrades = { ...a.upgrades };
    // These auto-upgrades keep their peak levels. Mortuus II is bought with
    // particles and the reset-sensitive upgrades are left at control levels.
    const costs = [0, 1, 1, 1, 2, 2, 2, 3, 3, 2, 0, 100, 0, 0, 2, 10];
    costs.forEach((cost, id) => {
        if (cost && upgrades[id]) upgrades[id] = Math.max(0, upgrades[id] + Math.round(crumbs / cost));
    });
    return { ...a, upgrades, immortalELO: Math.max(0, Math.round(a.immortalELO + elo)) };
}

function lateStages(elo: number) {
    let count = 0;
    for (const [limit, cost] of [[100, 100], [100, 1000], [100, 3000], [700, 20000], [Infinity, 100000]]) {
        const gained = Math.min(limit, Math.floor(elo / cost));
        count += gained;
        elo -= gained * cost;
    }
    return count;
}

// Predict the change in rewards relative to a no-buy push. Only scale balances
// actually produced by this run. Keep the candidate's own entry state intact.
export function projectGrowth(api: HSGameDataAPI, growth: C15Growth, ref: Projection, plan: Projection, projected?: number[]): C15Growth & { ascentLogChange: number } {
    const ctx = plan.scratch;
    const base = ref.scratch;
    const counts = projected ?? projectChallenges(ref, plan);
    const old = ref.data.challengecompletions;
    const fields = { ...growth.fields, challengecompletions: counts,
        highestchallengecompletions: growth.fields.highestchallengecompletions.map((v, i) => Math.max(v, counts[i] ?? 0)) };
    const reward = (name: Parameters<typeof api.calculateChallenge15Reward>[0]) =>
        logRatio(ctx.calculateChallenge15Reward(name), base.calculateChallenge15Reward(name));
    const dr = ctx.corruption.getChallenge15CorruptionEffect('illiteracy');
    // Half Mind supplies the same global speed through the time multiplier that
    // normal sacrifice timers accrue directly. Count it once.
    const rune = (name: 'prism' | 'thrift' | 'superiorIntellect', offset = 0) => {
        const level = (a: HSGameDataAPI, p: C15GameData) =>
            a.rune.getRuneLevelFromEXP(name, getRuneEXP(p, name)) + a.rune.getRuneFreeLevels(name);
        return logRatio(offset + level(ctx, plan.data), offset + level(base, ref.data));
    };
    const fragment = (key: 'epicFragments' | 'legendaryFragments', factor: number) =>
        logRatio(1 + factor * parseGameDataDecimal(plan.data[key]).plus(1).log10(),
            1 + factor * parseGameDataDecimal(ref.data[key]).plus(1).log10());
    const levels = (key: 'blessingEXP' | 'spiritEXP', index: number, cost: number) => {
        const level = (p: C15GameData) => heaterCoinRunePurchasedLevel(parseGameDataDecimal(p[key]?.[index] ?? 0), cost,
            key === 'blessingEXP' ? 4 : 2);
        return logRatio(level(plan.data), level(ref.data));
    };
    const blessing = reward('blessingBonus') + fragment('epicFragments', 0.1 * plan.data.researches[174]);
    const spirit = reward('spiritBonus') + fragment('legendaryFragments', 0.15 * plan.data.researches[189]);
    const intellect = rune('superiorIntellect') + levels('blessingEXP', 4, 1e15);
    const sacrifice = plan.speed - ref.speed + blessing + rune('prism') + levels('blessingEXP', 2, 1e9)
        + logRatio(50 + counts[10], 50 + old[10]) + 0.5 * logRatio(plan.data.ants.upgrades[1], ref.data.ants.upgrades[1]);
    const obtainiumBase = sacrifice + reward('obtainium') + dr * (2 * logRatio(plan.mythos, ref.mythos)
        + spirit + intellect + levels('spiritEXP', 4, 1e85) + rune('superiorIntellect', 200)
        + logRatio(ctx.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Obtainium, 'obtainiumMult'),
            base.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Obtainium, 'obtainiumMult')));
    fields.ants = antGrowth(base, ctx, ref, counts, obtainiumBase, blessing + intellect, plan.speed - ref.speed, growth.lastSacrifice);
    const reborn = growth.lastSacrifice?.reborn ?? ref.data.ants.immortalELO;
    const stages = lateStages(reborn + fields.ants.immortalELO - ref.data.ants.immortalELO) - lateStages(reborn);
    const stageBonus = stages * Math.log10(1.05);
    const obtainium = obtainiumBase + stageBonus;
    const challengeBonus = (c: readonly number[]) => 1 + c[6] / 50 + c[8] / 25 + c[10] / 10;
    const total = (c: readonly number[]) => 1 + c.reduce((sum, n) => sum + n, 0) * plan.data.researches[85] / 10000;
    const offerings = logRatio(total(counts), total(old)) + stageBonus + sacrifice + reward('offering') + spirit + 0.5 * logRatio(plan.crystal, ref.crystal)
        + logRatio(challengeBonus(counts), challengeBonus(old)) + rune('superiorIntellect', 2000)
        + rune('thrift') + levels('blessingEXP', 3, 1e12) + levels('spiritEXP', 3, 1e72)
        + logRatio(ctx.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Offerings, 'offeringMult'),
            base.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Offerings, 'offeringMult'));
    let talismanShardsThisAscension = growth.talismanShardsThisAscension;
    if (plan.data.autoBuyFragment) {
        for (const k of ['commonFragments', 'uncommonFragments', 'rareFragments', 'epicFragments',
            'legendaryFragments', 'mythicalFragments', 'talismanShards'] as const) {
            fields[k] = scaleAmount(fields[k], obtainium);
        }
        talismanShardsThisAscension = scaleAmount(talismanShardsThisAscension, obtainium);
    }
    const salvage = (ctx.rune.calculateTotalSalvage() - base.rune.calculateTotalSalvage()) / 30;
    const budget = offerings + salvage;
    // The automatic buyers only retain whole blessing/spirit levels. Center
    // the unknown remainder within the level paid for in the control.
    for (const [k, steps, toggle] of [['blessingEXP', 4, 36], ['spiritEXP', 2, 37]] as const) {
        if (plan.data.toggles?.[toggle])
            fields[k] = fields[k]?.map(value => scaleAmount(value, Math.round(steps * budget) / steps));
    }
    if (growth.lastSacrifice && plan.data.toggles?.[36] && plan.data.toggles?.[37])
        projectLastSacrifice(growth, fields, base.rune.calculateTotalSalvage() / 30, budget);
    fields.runeEXP = fields.runeEXP?.map((value, i) => i < 5 ? scaleAmount(value, budget + reward('runeExp')) : value);
    // The last sacrifice pays for whole levels. Preserve the relative EXP budget
    // for the farm estimate, without changing the score's starting rune levels.
    const ascentLogChange = budget + reward('runeExp');
    return { ...growth, fields, talismanShardsThisAscension, ascentLogChange };
}

// Each rune initially has one tenth of the offering reward. The spirit
// purchase shares what remains after paying only for whole blessing levels.
// Simulate the two purchases relative to the same control and carry forward
// the earlier balances in units of their actual EXP costs.
function projectLastSacrifice(growth: C15Growth, fields: GrowthFields, salvage: number, change: number) {
    const sac = growth.lastSacrifice;
    if (!sac?.blessing || !sac.spirit || !Number.isFinite(sac.offerings) || !change) return;
    const budget = sac.offerings + salvage - 1;
    if (budget < 90 || budget + change < 90) return;
    const allocate = (delta: number) => {
        let spent = 0;
        const blessing = sac.blessing!.map(prior => {
            const old = 10 ** (prior - budget);
            const paid = Math.floor(4 * (budget + delta + Math.log10(1 + old))) / 4;
            spent += Math.max(0, 10 ** (paid - budget - delta) - old) / 10;
            return paid;
        });
        const spirit = sac.spirit!.map(prior =>
            Math.floor(2 * (budget + delta + Math.log10(1 - spent + 10 ** (prior - budget)))) / 2);
        return { blessing, spirit };
    };
    const control = allocate(0);
    const plan = allocate(change);
    fields.blessingEXP = growth.fields.blessingEXP?.map((v, i) => scaleAmount(v, plan.blessing[i] - control.blessing[i]));
    fields.spiritEXP = growth.fields.spiritEXP?.map((v, i) => scaleAmount(v, plan.spirit[i] - control.spirit[i]));
}

// Within one fixed control the settled coin model uses global speed.
// Chronos affects the farm timer and Hyperrealism affects openings,
// both priced separately by the planner. Keep the growth correction
// flag, the five relevant balances and the Abyss achievement count.
export function settledForgeKey(entry: C15GameData, baseline: C15GameData) {
    const f = entry.hepteracts;
    return [forgeChanged(entry, baseline), f.accelerator.BAL, f.acceleratorBoost.BAL,
        f.multiplier.BAL, f.challenge.BAL, f.abyss.BAL, f.abyss.TIMES_CAP_EXTENDED];
}

function forgeChanged(entry: C15GameData, baseline: C15GameData) {
    return (['accelerator', 'acceleratorBoost', 'multiplier', 'challenge', 'chronos', 'abyss', 'hyperrealism'] as const)
        .some(key => entry.hepteracts[key].BAL !== baseline.hepteracts[key].BAL)
        || entry.platonicUpgrades[18] !== baseline.platonicUpgrades[18]
        || entry.platonicUpgrades[19] !== baseline.platonicUpgrades[19];
}

/** Score peaks can occur during the C6 retry when upgrade 50 is active.
 * Only consider a retry that the control actually made. */
export function estimateC15Push(api: HSGameDataAPI, entry: C15GameData,
    control?: Samples, scratch?: HSGameDataAPI) {
    if (entry.runeLevels?.[6] && entry.autoResearchToggle && entry.autoResearchMode === 'cheapest') {
        const capped = estimateC15Hold(api, entry);
        if (capped) {
            const { projection, ...result } = capped;
            return { ...result, completions: projection.data.challengecompletions, mode: 'entry' as const, ascentLogChange: 0 };
        }
    }
    if (!control) throw new Error('A matching no-purchase control is required.');
    const ref = control.reference;
    let ascentLogChange = 0;
    // A caller comparing independent purchases may reuse its private
    // calculation context. Never share the reference projection's scratch.
    if (scratch && scratch === ref?.scratch) throw new Error('Use separate candidate and reference snapshots.');
    // Only the growth sample and seed change between retry passes.
    // Keep the entry API isolated from the moving production snapshot.
    const initial = api.createCalculationSnapshot(entry);
    let hold = estimateC15Hold(api, entry, control.hold, 0, entry.challenge15Exponent, scratch, initial);
    if (!hold) throw new Error('Invalid growth sample.');
    if (ref && !entry.runeLevels?.[6] && !control.revisit
        && ((entry.autoSacrificeToggle ?? entry.toggles?.[44]) || (initial.quarkShop.getShopLevel('shopFreeRuneLevels') > 0
            && !entry.singularityChallenges.taxmanLastStand.enabled))
        && hold.converged && hold.score > 0 && forgeChanged(entry, ref.data)) {
        const counts = projectChallenges(ref, hold.projection);
        if (counts.some((n, i) => n !== ref.data.challengecompletions[i])) {
            // C3 changes the Prism level immediately, even before earning new EXP.
            const next = { ...control.hold, fields: { ...control.hold.fields, challengecompletions: [...counts] } };
            hold = estimateC15Hold(api, entry, next, 0, hold.record, hold.projection.scratch, initial) ?? hold;
        }
        const otherGain = logRatio(hold.projection.crystal, ref.crystal);
        // For C4 and C5 the control also produces crystals. The dominant term
        // tracks sqrt(log10(coins)) through the coin-building cost curve.
        for (const id of [4, 5]) {
            if (counts[id] >= 100 && counts[id] < ref.caps[id])
                counts[id] = Math.min(ref.caps[id], counts[id] + Math.max(0, Math.round(30 * otherGain)));
        }
        // Very large score changes can unlock another challenge completion and
        // new ant levels. Always reproject from the same unmodified control.
        for (let pass = 0; pass < 3; pass++) {
            if (pass) {
                const revised = projectChallenges(ref, hold.projection);
                for (const id of [3, 10]) counts[id] = revised[id];
            }
            const previous = hold.score;
            const adjusted = projectGrowth(api, control.hold, ref, hold.projection, [...counts]);
            ascentLogChange = adjusted.ascentLogChange;
            hold = estimateC15Hold(api, entry, adjusted, 0, hold.record, hold.projection.scratch, initial) ?? hold;
            // Half a C3 step is 1/30 of a decade. Below this, another
            // rounded projection can add a spurious completion.
            if (!hold.converged || Math.abs(logRatio(hold.score, previous)) < 1 / 30) break;
        }
    }
    const retry = control.revisit && estimateC15Hold(api, entry, control.revisit, 6);
    const peak = retry && retry.score > hold.score ? retry : hold;
    const { projection, ...result } = peak;
    const completions = hold.projection.data.challengecompletions;
    return { ...result, mode: 'control' as const, ascentLogChange, completions,
        peakCompletions: projection.data.challengecompletions,
        incomplete: hold.incomplete || peak.incomplete,
        converged: hold.converged && (retry?.converged ?? true) };
}
