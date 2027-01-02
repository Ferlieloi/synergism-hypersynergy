import Decimal from 'break_infinity.js';
import type { GameData, GameDecimal } from '../../../types/data-types/hs-player-savedata';
import { AntUpgrades, type RuneKeys } from '../../../types/data-types/hs-gamedata-api-types';
import { EventBuffType } from '../../../types/data-types/hs-event-data';
import { AchievementId } from '../../hs-core/gds/hs-gamedata-api-achievement';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { getBlessingEXP, getRuneEXP, getSpiritEXP, parseGameDataDecimal } from '../../hs-core/gds/hs-gamedata-utils';
import { heaterCoinRunePurchasedLevel } from '../hs-heater/hs-heater-coins';
import { addProductionLogs, subtractLogs, type CorruptionProductionStats } from './hs-corruption-production';
import { projectSpeedResearch } from './hs-corruption-research';
import { ANT_MASTERY } from './hs-corruption-ant-mastery';
import { limitedTimeClock } from '../../hs-core/gds/hs-limited-time.cjs';

export interface CorruptionGrowthState {
    production: CorruptionProductionStats;
    globalSpeedLog10: number;
    taxExponent: number;
}

export interface CorruptionGrowth {
    state(challenge: number, completions: readonly number[], upgrades: readonly number[]): CorruptionGrowthState;
    awardReset(challenge: number, completions: readonly number[], upgrades: readonly number[], crystal: number): void;
    advance(seconds: number, challenge: number, completions: readonly number[], upgrades: readonly number[],
        crystal: number, particles: number, speed: number, manualSacrifice?: boolean, mythos?: number): number;
}

const FIRST_RUNES = ['speed', 'duplication', 'prism', 'thrift', 'superiorIntellect'] as const;
const RUNES = [...FIRST_RUNES, 'infiniteAscent', 'antiquities', 'horseShoe',
    'finiteDescent', 'topHat'] as const satisfies readonly RuneKeys[];
const BLESSING_COSTS = [1e6, 1e7, 1e9, 1e12, 1e15];
const SPIRIT_COSTS = [1e45, 1e52, 1e60, 1e72, 1e85];
// AntProducers and AntUpgrades data, with logarithmic costs and generation rates.
const PRODUCERS: readonly (readonly [cost: number, scale: number, production: number])[] = [
    [0, Math.log10(3), -2], [1, 1, Math.log10(1.5e-4)], [5, 2, Math.log10(5e-6)],
    [12, 4, Math.log10(3e-5)], [145, 8, -30], [700, 16, -90], [5000, 32, -600],
    [25000, 64, -3500], [1e6, 128, -110000]];
const UPGRADE_COSTS: readonly (readonly [cost: number, scale: number])[] = [
    [2, 1], [2, 1], [3, 1], [3, 1], [5, 2], [6, 2], [11, 2], [15, 3],
    [20, 3], [6, 2], [120, 20], [300, 100], [70, 4], [400, 10], [300, 2], [37777, 2000]];
const PRODUCER_UNLOCKS = [AchievementId.AntCrumbsTier5, AchievementId.SacMultTier1, AchievementId.SacMultTier2,
    AchievementId.SacMultTier3, AchievementId.SacMultTier4, AchievementId.SacMultTier5, AchievementId.SacMultTier6,
    AchievementId.SacMultTier7, AchievementId.SacMultTier8];
const ELO_THRESHOLDS = [[100, 100], [100, 1000], [100, 3000], [700, 20000], [Infinity, 100000]];
// Talismans.ts costs in log10 units, followed by ant sacrifice ELO and reward.
const CRAFT_ITEMS = [
    ['talismanShards', 2, 13, 0, 1], ['commonFragments', 4, 14, 300, .4],
    ['uncommonFragments', 5, 16, 600, .1], ['rareFragments', 6, 18, 1200, .06],
    ['epicFragments', 7, 20, 2000, .02], ['legendaryFragments', 8, 22, 7500, .0008],
    ['mythicalFragments', 9, 24, 7500, .0001],
] as const;
const ANT_UPDATE = 0.05;
const TIMER_EPSILON = 1e-9;
const STAT_UPDATE = 0.5;
const MIND_DIVISOR = 1e6;
const log = Math.log10;
const decimal = (value: Decimal) => value as unknown as GameDecimal;
const fromLog = (exponent: number) => exponent === -Infinity ? new Decimal(0) : Decimal.pow(10, exponent);
// All amounts are log10. The game fixes seven equal budgets up front.
// At 100%, subtracting the last seventh can leave zero in one JS engine
// and enough for thousands of rune levels in another. Native Decimal
// purchases also leave small balances intermittently. Estimate their
// scale over repeated buys only when every item uses its whole share.
export function fragmentAllocation(offerings: number, obtainium: number, fraction: number) {
    if (!(fraction > 0)) return { counts: CRAFT_ITEMS.map(() => -Infinity), offerings, obtainium };
    const initialOfferings = offerings;
    const initialObtainium = obtainium;
    const perItem = log(fraction / CRAFT_ITEMS.length);
    const offeringBudget = offerings + perItem;
    const obtainiumBudget = obtainium + perItem;
    let fullOfferings = fraction === 1;
    let fullObtainium = fraction === 1;
    const counts = CRAFT_ITEMS.map(([, cost, obCost]) => {
        if (offerings < cost || obtainium < obCost) {
            fullOfferings = fullObtainium = false;
            return -Infinity;
        }
        const budget = Math.min(offeringBudget - cost, obtainiumBudget - obCost);
        // Keep real change from integer purchases and mixed bottlenecks.
        fullOfferings &&= budget >= 15 && budget === offeringBudget - cost;
        fullObtainium &&= budget >= 15 && budget === obtainiumBudget - obCost;
        const count = budget < 15 ? log(Math.max(1, Math.floor(10 ** budget))) : budget;
        offerings = subtractLogs(offerings, count + cost);
        obtainium = subtractLogs(obtainium, count + obCost);
        return count;
    });
    return { counts, offerings: fullOfferings ? initialOfferings - 15 : offerings,
        obtainium: fullObtainium ? initialObtainium - 15 : obtainium };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const logProduct = (factors: readonly number[]) => factors.reduce((value, factor) => value + log(factor), 0);
const masteryLog = ANT_MASTERY.map(([, , bonuses, power]) =>
    bonuses.map((_, level) => log(1 + level * power + 0.01 * Math.min(1, level))));

// Each run owns a snapshot. Keep only the inputs that stay fixed as
// ant purchases, challenge clears and rune upgrades invalidate other stats.
function fixedDuringGrowth<K extends string>(read: (key: K) => number) {
    const values = new Map<K, number>();
    return (key: K) => {
        let value = values.get(key);
        if (value === undefined) {
            value = read(key);
            values.set(key, value);
        }
        return value;
    };
}

function getStages(elo: number): [number, number] {
    let stages = 0;
    for (const [length, cost] of ELO_THRESHOLDS) {
        const earned = Math.min(length, Math.floor(elo / cost));
        elo -= earned * cost;
        stages += earned;
        if (earned < length) return [stages, cost - elo];
    }
    return [stages, Infinity];
}

// Ant ELO has its own logarithmic tribute chain in Hypercubes, Tesseracts and Cubes.
export function antELOBlessing(cubes: number, tesseracts: number, hypercubes: number, upgrade: number): number {
    const hyper = 1 + log(1 + hypercubes) / 25;
    const tess = 1 + log(1 + tesseracts) * hyper / 100;
    return (1 + 0.1 * log(1 + cubes) * tess) ** (1 + upgrade / 100);
}

// activateELO caps the budget first. Each threshold discounts only the
// unspent part of that tick, independently of the stage speed perk.
export function activateRebornELO(current: number, limit: number, gain: number, remaining = getStages(current)[1]): number {
    let budget = Math.min(limit - current, gain);
    while (budget >= remaining) {
        current += remaining;
        budget = (budget - remaining) / 1.02;
        remaining = getStages(current)[1];
    }
    return Math.min(limit, current + budget);
}

/** Only the shortlist advances the reset-sensitive parts of the live snapshot. */
export function createCorruptionGrowth(api: HSGameDataAPI, source: GameData, level: number,
    calculateState: (api: HSGameDataAPI, data: GameData) => CorruptionGrowthState, onGrowth?: (stage: GameData) => void,
    rebuildObtainium = false, observeOfferings?: (readLog10: () => number) => void,
    researchCostLog?: number): CorruptionGrowth {
    const before = api.createCalculationSnapshot(source);
    // Only the experimental push supplies a C15 source. The two upgrades
    // used below (Ant Speed and Ant Sacrifice) both take extinction.
    const push = source.currentChallenge.ascension === 15;
    const dynamicObtainium = push || rebuildObtainium;
    const extinction = push ? before.corruption.getChallenge15CorruptionEffect('extinction') : 1;
    const levelReward = before.calculateSynergismLevel();
    const sing = source.highestSingularityCount;
    const { limitedAscensions, limitedTime, noOcteracts, taxmanLastStand, barDependence } = source.singularityChallenges;
    const taxmanCap = taxmanLastStand.enabled && taxmanLastStand.completions >= 2;
    const antSpeedExponent = (taxmanLastStand.enabled && taxmanLastStand.completions >= 8 ? 0.23 : push ? 0.5 : 1)
        * (push && source.platonicUpgrades[10] > 0 ? 1.25 : 1);
    const idle = (source as GameData & { hsBarRates?: { blueRewardPerSecond: number, redRewardPerSecond: number } }).hsBarRates;
    const barIncome = barDependence.enabled ? idle ?? before.ambrosia.calculateBarChargingIncome() : null;
    // Bar Dependence awards reset time on blue rewards and ascension time on red rewards.
    const resetClockRate = barDependence.enabled ? 0.01 * (barIncome?.blueRewardPerSecond ?? 0) : 1;
    const ascensionClockRate = barDependence.enabled ? 0.05 * (barIncome?.redRewardPerSecond ?? 0) : 1;
    const ascensionCrumbs = sing >= 20 ? 100 : 0;
    const sacrificeCrumbs = sing >= 20 ? 50 : 0;
    const projectedResearch = researchCostLog !== undefined ? source.researches.slice() : undefined;
    const researches = projectedResearch ?? source.researches;
    const r = (i: number) => researches[i] ?? 0;
    const cube = (i: number) => source.cubeUpgrades[i] ?? 0;
    const plat = (i: number) => source.platonicUpgrades[i] ?? 0;
    const ach = (i: AchievementId) => Number(!!source.achievements[i]);
    const stage = {
        ...source, researches,
        currentChallenge: { ascension: source.currentChallenge.ascension === 15 ? 15 : 0, transcension: 0, reincarnation: 0 },
        corruptions: { ...source.corruptions, used: level, next: level, ascensionLevel: level },
        challengecompletions: [...source.challengecompletions],
        highestchallengecompletions: [...source.highestchallengecompletions],
        upgrades: [...source.upgrades],
        // C15 starts from an already reset snapshot. Fresh farms and exits without C10 also keep their count.
        ascensionCount: source.ascensionCount + Number(limitedAscensions.enabled && !push && source.challengecompletions[10] > 0),
        ascensionCounter: 0,
        ascensionCounterReal: 0,
        stats: { ...source.stats, talismanShardsThisAscension: decimal(new Decimal(0)) },
        runeEXP: RUNES.map(key => decimal(getRuneEXP(source, key))),
        blessingEXP: FIRST_RUNES.map(key => decimal(getBlessingEXP(source, key))),
        spiritEXP: FIRST_RUNES.map(key => decimal(getSpiritEXP(source, key))),
        ants: { ...source.ants, upgrades: { ...source.ants.upgrades }, crumbs: decimal(fromLog(ascensionCrumbs)),
            crumbsThisSacrifice: decimal(fromLog(0)), immortalELO: 0, rebornELO: 0 },
    } satisfies GameData;
    // resetTalismanData('ascension') clears loose resources and the shard
    // counter used by Constant Upgrade 9, even when talisman levels persist.
    for (const [key] of CRAFT_ITEMS) stage[key] = decimal(new Decimal(0));
    // The projected player is private to this run. Consumers read it once the sweep ends.
    onGrowth?.(stage);
    const snapshot = api.createCalculationSnapshot(stage);
    const ascensionSpeed = before.goldenQuark.getGQUpgradeEffect('oneMind', 'unlocked')
        ? MIND_DIVISOR : snapshot.calculateAscensionSpeedMult();
    // The detailed run keeps achievement and account progression at the starting snapshot.
    snapshot.calculateSynergismLevel = () => levelReward;
    const points = snapshot.synergismLevel.calculateAchievementPoints();
    snapshot.synergismLevel.calculateAchievementPoints = () => points;
    // During a C15 push the control can raise the record after any tick.
    if (!push) snapshot.calculateChallenge15Reward = fixedDuringGrowth(snapshot.calculateChallenge15Reward.bind(snapshot));
    snapshot.calculateHepteractEffective = fixedDuringGrowth(snapshot.calculateHepteractEffective);
    for (const [i, key] of RUNES.entries()) {
        if (i >= 5 && key !== 'finiteDescent') continue;
        const seed = snapshot.rune.runes[key].costCoefficient.times(Decimal.pow(10, 3 * cube(26) / snapshot.rune.getLevelsPerOOM(key)).minus(1));
        stage.runeEXP[i] = decimal(seed);
    }
    stage.challengecompletions.fill(0, 1, 11);
    stage.highestchallengecompletions.fill(0, 1, 11);

    const antToggles = source.ants.toggles;
    const tiers = Math.min(PRODUCERS.length, sum(PRODUCER_UNLOCKS.map(ach)));
    const autobuy = [ach(AchievementId.SacMultTier1), ach(AchievementId.SacMultTier1), ach(AchievementId.SacMultTier2),
        ach(AchievementId.SacMultTier3), ach(AchievementId.SacMultTier3), ach(AchievementId.SacMultTier4),
        ach(AchievementId.SacCountTier2), ach(AchievementId.AntCrumbsTier6), ach(AchievementId.SacCountTier2),
        ach(AchievementId.SacCountTier2), ach(AchievementId.SacCountTier2), r(145),
        before.getLevelMilestone('antSpeed2Autobuyer'), before.getLevelMilestone('wowCubesAutobuyer'),
        before.getLevelMilestone('ascensionScoreAutobuyer'), before.getLevelMilestone('mortuus2Autobuyer')];
    const owned = Array<number>(PRODUCERS.length).fill(0);
    // Each producer changes only on a purchase or reset. Keep its
    // logarithm alongside the count through the intervening ticks.
    const ownedLog = [...owned];
    const generated = [...owned];
    const masteries = [...owned];
    const masteryCaps = owned.map((_, i) => source.ants.masteries[i]?.highestMastery ?? 0);
    const purchased = stage.ants.upgrades;
    const resetAnts = (ascension: boolean) => {
        owned.fill(0);
        generated.fill(-Infinity);
        masteries.fill(0);
        owned[0] = sing >= 15 ? 40 : sing >= 10 ? 20 : 0;
        owned[1] = sing >= 15 ? 20 : 0;
        owned[2] = sing >= 20 ? 25 : 0;
        for (let i = 0; i < owned.length; i++) ownedLog[i] = log(owned[i]);
        for (let i = 0; i < UPGRADE_COSTS.length; i++) {
            if (i === AntUpgrades.Mortuus2) continue;
            if (ascension || i === AntUpgrades.AntSpeed || i === AntUpgrades.AntSacrifice || i === AntUpgrades.AntELO)
                purchased[i] = 0;
        }
        purchased[AntUpgrades.AntSpeed] = sing >= 20 ? 25 : sing >= 10 ? 10 : 0;
        if (sing >= 20) purchased[AntUpgrades.Mortuus] = Math.max(1, purchased[AntUpgrades.Mortuus]);
    };
    resetAnts(true);

    const halfMind = before.goldenQuark.getGQUpgradeEffect('halfMind', 'unlocked');
    const hyperTribute = before.calculateHypercubeBlessingMultiplierPlatonicBlessing() / 1000;
    const tribute = (n: number, p: number) => n < 1000 ? n : 1000 ** (1 - p) * n ** p;
    // Cubes.ts adds DRIncrease to both the limit exponent and the count exponent.
    const cubeLog = (n: number, extra: number, factor: number) => n < 1000
        ? (1 + extra) * addProductionLogs(0, log(n * factor))
        : addProductionLogs(0, log(factor) + 3 * (1 / 3 + extra) + (2 / 3 + extra) * log(n));
    const nestedTribute = (key: 'offering' | 'antSacrifice' | 'obtainium', hyper: number, tess: number) => {
        const hyperEffect = 1 + hyperTribute * tribute(source.hypercubeBlessings[key] ?? 0, hyper);
        return 1 + hyperEffect / 1000 * tribute(source.tesseractBlessings[key] ?? 0, tess);
    };
    const offeringCubeLog = cubeLog(source.cubeBlessings.offering ?? 0, cube(24) / 150,
        nestedTribute('offering', 1 / 6, 1 / 3) / 2000);
    const sacrificeCubeLog = cubeLog(source.cubeBlessings.antSacrifice ?? 0, cube(15) / 50,
        nestedTribute('antSacrifice', 1 / 12, 1 / 6) / 5000);
    const antSpeedCubeLog = (2 + cube(22) / 40) * log(1 + (source.cubeBlessings.antSpeed ?? 0) / 1000
        + 0.1 * Math.min(source.cubeBlessings.antSpeed ?? 0, 1)) + log(1 + (source.tesseractBlessings.antSpeed ?? 0) / 1000)
        + log(1 + hyperTribute * tribute(source.hypercubeBlessings.antSpeed ?? 0, 0.5));
    const tokens = before.getCampaignData()?.tokens ?? 0;
    const offeringKeys = ['offeringEX', 'cashGrab', 'shopPanthema', 'cashGrab2', 'offeringEX2', 'offeringEX3', 'shopEXUltra'] as const;
    const gqOffering = ['starterPack', 'singOfferings1', 'singOfferings2', 'singOfferings3', 'singCitadel', 'singCitadel2'] as const;
    const offeringGQLevels = gqOffering.map(key => before.goldenQuark.actualGQUpgradeTotalLevels(key));
    const [starter, charge, storm, tempest, citadel, citadel2] = offeringGQLevels;
    const citadelMult = (n: number) => (1 + 0.02 * n) * (1 + Math.floor(n / 10) / 100);
    const purpleOffering = before.purple.getPurpleReactorUpgradeLevel('offerings');
    const purpleELO = before.purple.getPurpleReactorUpgradeLevel('lifetimeHoneyAntELO');
    const purpleReborn = before.purple.getPurpleReactorUpgradeLevel('lifetimeHoneyRebornELOSpeed');
    const honey = source.purpleReactor?.lifetimePurpleHoney ?? 0;
    const octeracts = Math.min(1e300, source.totalWowOcteracts ?? 0);
    const octeractBonus = noOcteracts.enabled ? 1 : octeracts < 1000 ? 1 + 0.002 * octeracts : 3 * (log(octeracts) - 2)
        ** (2 + Number(before.getSingularityChallengeEffect('noOcteracts', 'octeractPow') ?? 0));
    const savedObtainium = parseGameDataDecimal(source.obtainium).log10();
    const obtainiumLog = Math.max(0, savedObtainium);
    // Taxman's Last Stand uses the other balance's digit count, including
    // a zero penalty below one. Potions are capped before multiplying by count.
    const taxmanPenalty = (balance: number) => taxmanLastStand.enabled && balance >= 0
        ? Math.min(500, 1 + Math.floor(balance)) * log(2.5) : 0;
    const cappedGrant = (balance: number, gain: number) => taxmanCap
        ? Math.min(gain, addProductionLogs(balance + 2, 0)) : gain;
    const deadline = limitedTimeClock(source);
    const timePenaltyLog = deadline ? log(deadline.divisor) : 0;
    const penalty = () => deadline ? Math.max(0, clock - deadline.remaining) * timePenaltyLog : 0;
    const offeringFixedLog = offeringCubeLog + levelReward * log(1.01) + Math.max(0, levelReward - 100) * log(1.02)
        + log(1 + .02 * ach(AchievementId.PrestigeCountTier4) * Math.max(1, Math.floor(log(source.prestigeCount ?? 0)) + 1))
        + log(1.04) * cube(72) * before.talisman.calculateTalismanRarityTotal()
        - parseGameDataDecimal(before.corruption.getCorruptionEffect(level, 'drought')).log10()
        + logProduct([1 + r(119) / 200, 1 + 0.02 * (source.constantUpgrades[3] ?? 0), tokens > 0 ? 1.2 : 1,
            1 + 0.12 * source.challengecompletions[12], 1 + r(200) / 10000,
            1 + 0.05 * cube(46), 1 + 0.0002 * cube(50), 1 + plat(5), 1 + 2.5 * plat(10), 1 + 5 * plat(15),
            1 / before.calculateSingularityDebuff('Offering'), push && cube(62) ? 8 : 1,
            1 + before.talisman.getTalismanLevel('midas') * (.0003 * r(149) + .0004 * r(179)),
            1 + cube(54) / 100, 1 + 0.01 * before.octeract.actualOcteractUpgradeTotalLevels('octeractOfferings1'),
            before.getSingularityChallengeEffect('noOcteracts', 'offeringBonus') ? octeractBonus ** 1.25 : 1,
            before.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaOffering1').offeringMult,
            before.ambrosia.getRedAmbrosiaUpgradeEffects('tutorial').offeringMult,
            before.ambrosia.getRedAmbrosiaUpgradeEffects('redAmbrosiaOffering').unlockRedAmbrosiaOffering
                ? 1 + (source.lifetimeRedAmbrosia ?? 0) ** 0.6 / 100 : 1,
            1 + Math.log1p(purpleOffering / 100) * 1.002 ** Math.floor(purpleOffering / 100),
            ...offeringKeys.map(key => before.quarkShop.getShopUpgradeEffects(key, 'offeringMult')),
            1 + 5 * starter, 1 + 0.02 * charge, 1 + 0.08 * storm, 1 + 0.04 * tempest,
            citadelMult(citadel), citadelMult(citadel2),
            1 + before.calculateEventSourceBuff(EventBuffType.Offering)]);
    // Helper.addTimers('autoPotion') uses real seconds. Potion value itself
    // scales with global speed, even when Half Mind replaces the reset clock.
    const gq = before.goldenQuark;
    const oct = before.octeract;
    const potionPower = logProduct([7200, Math.max(1, 10 * gq.actualGQUpgradeTotalLevels('potionBuff') ** 2),
        Math.max(1, 2 * gq.actualGQUpgradeTotalLevels('potionBuff2')),
        1 + .5 * gq.actualGQUpgradeTotalLevels('potionBuff3'),
        1 + .02 * oct.actualOcteractUpgradeTotalLevels('octeractAutoPotionEfficiency')]);
    const potionPeriod = 180 * 1.03 ** -sing / (1 + .04 * oct.actualOcteractUpgradeTotalLevels('octeractAutoPotionSpeed'));
    let potionTimer = source.autoPotionTimer ?? 0;
    let potionStock = source.shopUpgrades.offeringPotion ?? 0;
    const freeBrew = before.getPCoinUpgradeLevel('AUTO_POTION_FREE_POTIONS_QOL');
    // The seven purchases share one pair of budgets. Fresh projections
    // replenish Obtainium as the challenge sweep progresses.
    const fragmentShare = source.autoBuyFragment && sing >= 40 ? (source.buyTalismanShardPercent ?? 0) / 100 : 0;
    let obtainium = push ? 0 : savedObtainium;
    let nextResearchCost = -Infinity;
    let projectedBudget = -Infinity;
    let nextSample = 0;
    if (dynamicObtainium && (projectedResearch || taxmanLastStand.enabled)) {
        // Reset.ts clears the old balance, then applies the S4 starting grant.
        obtainium = sing >= 4 ? log(Math.floor(500 * before.calculateSingularityDebuff('Researches'))) : -Infinity;
        stage.obtainium = decimal(fromLog(obtainium));
    }

    // After an ascension or C15 entry, rebuild the Obtainium budget
    // consumed by talisman purchases and the Superior Intellect blessing.
    // Statistics.ts separates the factors affected by illiteracy from the
    // ones outside the exponent. The time multiplier is external to both.
    const obtainiumStats = dynamicObtainium || projectedResearch ? (() => {
        const boost = (key: 'singObtainium1' | 'singObtainium2' | 'singObtainium3') => gq.actualGQUpgradeTotalLevels(key);
        const shop = ['cashGrab','obtainiumEX','shopPanthema','cashGrab2','obtainiumEX2','obtainiumEX3','shopEXUltra'] as const;
        const purple = before.purple.getPurpleReactorUpgradeLevel('obtainium');
        const base = sum(before.allBaseObtainiumStats.map(line => Number(line.stat())));
        const fixed = logProduct([base, 1 + .04*cube(42), 1 + .03*cube(43), tokens ? 1.2 : 1,
            1+plat(5), 1+1.5*plat(9), 1+2.5*plat(10), 1+5*plat(15), 1+cube(55)/100, push && cube(62) ? 8 : 1,
            before.ambrosia.getRedAmbrosiaUpgradeEffects('tutorial').obtainiumMult,
            before.ambrosia.getRedAmbrosiaUpgradeEffects('redAmbrosiaObtainium').unlockRedAmbrosiaObtainium
                ? 1+(source.lifetimeRedAmbrosia ?? 0)**.6/100 : 1,
            before.quarkShop.getShopUpgradeEffects('obtainiumEX3','immaculateObtainiuMult'),
            1+before.calculateEventSourceBuff(EventBuffType.Obtainium)])
            + log(1.04)*cube(71)*before.talisman.calculateTalismanRarityTotal()
            + before.rune.getRuneEffectiveLevel('antiquities');
        const blessing = 2 * cubeLog(source.cubeBlessings.obtainium ?? 0, cube(40) / 150,
            nestedTribute('obtainium', 1/6, 1/3) / 2000);
        const affected = blessing - (push ? 0 : new Decimal(before.corruption.getCorruptionEffect(level, 'obtainium')).log10())
            + (levelReward-15)*log(1.01) + Math.max(0,levelReward-100)*log(1.02)
            + logProduct([1+.02*ach(AchievementId.ReincarnationCountTier3)*Math.max(1,Math.floor(log(source.reincarnationCount ?? 0))+1),
                1+r(65)/5,1+r(76)/10,1+r(81)/10,1+r(119)/200,1+.04*(source.constantUpgrades[4] ?? 0),
                1+.1*cube(3),1+.5*source.challengecompletions[12],1+.0002*cube(50),
                ...shop.map(key=>before.quarkShop.getShopUpgradeEffects(key,'obtainiumMult')),
                1+5*starter,1+.02*boost('singObtainium1'),1+.08*boost('singObtainium2'),1+.04*boost('singObtainium3'),
                citadelMult(citadel),citadelMult(citadel2),
                before.getSingularityChallengeEffect('noOcteracts','obtainiumBonus') ? octeractBonus**1.25 : 1,
                1+.01*oct.actualOcteractUpgradeTotalLevels('octeractObtainium1'),
                before.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaObtainium1').obtainiumMult,
                1+Math.log1p(purple/100)*1.002**Math.floor(purple/100),1/before.calculateSingularityDebuff('Obtainium')]);
        return {fixed,affected,base:log(base)};
    })() : undefined;
    function earnObtainium(ctx: HSGameDataAPI, mythos: number, extra: number, count = 1, ticks = 1) {
        if (!obtainiumStats) return;
        const key = 'superiorIntellect';
        const intellect = ctx.rune.getRuneLevelFromEXP(key,getRuneEXP(stage,key)) + ctx.rune.getRuneFreeLevels(key);
        const spirit = heaterCoinRunePurchasedLevel(getSpiritEXP(stage,key),1e85,2)
            * heaterCoinRunePurchasedLevel(getBlessingEXP(stage,key),1e15,4) * intellect
            * (1+.15*parseGameDataDecimal(stage.legendaryFragments).plus(1).log10()*r(189))
            * (1+.08*r(164))*(1+.02*r(194))*ctx.calculateChallenge15Reward('spiritBonus')
            * (push && r(165) ? 2 : 1)*ctx.corruption.getChallenge15CorruptionEffect('spirit')/77777700;
        const u = stage.upgrades;
        const mult = obtainiumStats.affected + 2*log(Math.max(1,mythos/300))
            + logProduct([u[69]?10:1,u[72]?Math.min(50,1+2*sum(stage.challengecompletions.slice(6,11))):1,
                u[74]?5:1,ctx.rune.getRuneEffects(key).obtainiumMult,ctx.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Obtainium,'obtainiumMult'),
                1+spirit,1+.03*parseGameDataDecimal(stage.uncommonFragments).plus(1).log(4)*r(144)]);
        const dr = push ? Math.min(1,.2*(1+.01*plat(9)*Math.min(100,Math.max(0,obtainium)))) : 1;
        const total = obtainiumStats.fixed + log(ctx.calculateChallenge15Reward('obtainium')) + (mult-taxmanPenalty(offerings))*dr - penalty();
        const gain = taxmanLastStand.enabled ? Math.max(obtainiumStats.base,total) : total;
        if (!dynamicObtainium && researchCostLog !== undefined) {
            projectedBudget = Math.max(projectedBudget, gain + extra - researchCostLog);
            return;
        }
        const batch = log(count);
        for (let i = 0; i < ticks; i++) {
            obtainium = addProductionLogs(obtainium, cappedGrant(obtainium, gain + extra) + batch);
        }
        stage.obtainium = decimal(fromLog(obtainium));
    }
    // 4.4.3 migrated the old master switch to separate rune, blessing,
    // spirit and fragment settings. Old replays still carry the master switch.
    const legacy = source.autoSacrificeToggle;
    const freeRunes = before.quarkShop.getShopLevel('shopFreeRuneLevels') > 0
        && !source.singularityChallenges.taxmanLastStand.enabled;
    const autoRune = freeRunes || (legacy !== false && before.quarkShop.getShopUpgradeEffects('offeringAuto', 'autoRune'));
    const buyRuneLevels = legacy ?? source.toggles?.[44];
    const allRunes = !!cube(20);
    const selectedRune = source as GameData & {
        autoSacrificeRune?: number | null; autoSacrifice?: number;
        autoRuneTargets?: boolean[]; autoBlessingTargets?: boolean[]; autoSpiritTargets?: boolean[];
    };
    const runeIndex = selectedRune.autoSacrificeRune ?? ((selectedRune.autoSacrifice ?? 0) - 1);
    const runeInterval = 1 / Math.max(1, before.quarkShop.getShopUpgradeEffects('offeringAuto', 'autoRuneSpeedMult')
        * (allRunes ? 2 : 1) * before.getLevelMilestone('runeAutobuyImprover'));
    const canBuyRune = RUNES.map((key, i) => before.rune.runes[key].isUnlocked(source) && (freeRunes ||
        (buyRuneLevels && (allRunes ? selectedRune.autoRuneTargets?.[i] !== false : runeIndex === i)
            && (i !== 5 || sing >= 30) && (i !== 6 || sing >= 50))));
    const runeCount = Math.max(1, canBuyRune.filter(Boolean).length);
    const freeAntBonus = before.achievement.AchRewards.freeAntUpgrades();
    const antSpeedImprover = before.achievement.AchRewards.antSpeed2UpgradeImprover();
    const constantAnts = Math.round(2000 * (1 - 0.999 ** (source.constantUpgrades[6] ?? 0)));
    const freeAntLevels = (c: readonly number[]) => (c[9] + constantAnts
        + 12 * source.challengecompletions[11] + 2 * r(97) + 2 * r(98) + r(102) + 2 * r(132) + Math.floor(r(200) / 200)
        + freeAntBonus) * snapshot.calculateChallenge15Reward('bonusAntLevel');
    const upgradeSpeed = log(1.1 + (r(101) + r(162)) / 1000);
    const challengeSpeed = log(1 + plat(12) / 100);
    let offeringSpeed: number | undefined;
    // The run advances blessing EXP, using the projected Obtainium balance when available.
    const antBlessingMultiplier = () => (1 + 6.9 * r(134) / 100) * before.talisman.getTalismanEffects('midas').blessingBonus
        * (1 + 0.1 * parseGameDataDecimal(stage.epicFragments).plus(1).log10() * r(174))
        * (1 + 2 * r(194) / 100) * (1 + 0.25 * r(160)) * snapshot.calculateChallenge15Reward('blessingBonus');
    const antConstant = antSpeedCubeLog + logProduct([1 + 0.1 * parseGameDataDecimal(source.ascendShards).plus(1).log10()
        * (source.constantUpgrades[5] ?? 0),
        1 + 0.2 * ach(AchievementId.AntCrumbsTier3), 1 + 0.25 * ach(AchievementId.AntCrumbsTier4),
        1 + 0.4 * ach(AchievementId.AntCrumbsTier5),
        1 + 99999 * before.octeract.actualOcteractUpgradeTotalLevels('octeractStarter'),
        sing >= 100 ? 1e12 : sing >= 70 ? 1e6 : sing >= 40 ? 1e3 : sing > 0 ? 4.44 : 1]);
    const eloPerk = [2, 10, 26, 50, 82, 122, 170, 197, 226, 257, 290].filter(n => source.singularityCount >= n).length;
    const eloMultPerk = [3, 11, 27, 51, 83, 123, 171, 198, 227, 258, 291].filter(n => source.singularityCount >= n).length;
    const eloBase = (levelReward >= 60 ? 25 * Math.min(71, levelReward - 59) + 50 * Math.max(0, Math.min(100, levelReward - 100))
        + 100 * Math.max(0, levelReward - 200) : 0) + before.quarkShop.getShopUpgradeEffects('antSpeed', 'antELO')
        + 25 * (r(108) + r(109)) + 2 * r(120) + 50 * r(123) + 0.02 * r(169) + 666 * r(178)
        + Math.min(tokens, 25000);
    const eloMult = 1 + .01 * ach(AchievementId.SacCountTier4) + (push ? 0.05 * plat(12) : 0) + before.calculateSingularityDebuff('Ant ELO') + (eloMultPerk > 0 ? 0.001 + 0.0009 * (eloMultPerk - 1) : 0)
        - before.corruption.getCorruptionEffectNumber(level, 'blunders')
        + (purpleELO > 0 ? (0.0001 + 0.00001 * purpleELO) * Math.log1p(honey) : 0);
    const eloRegen = 0.01 * (1 + r(110) / 50) * (1 + r(120) / 250) * (1 + r(148) / 50)
        * before.talisman.getTalismanEffects('mortuus').antBonus * (1 + plat(12) / 10)
        * antELOBlessing(source.cubeBlessings.antELO ?? 0, source.tesseractBlessings.antELO ?? 0,
            source.hypercubeBlessings.antELO ?? 0, cube(25))
        * (purpleReborn > 0 ? 1 + (0.04 + 0.004 * purpleReborn) * Math.log1p(honey / 100) : 1);
    const rebornEloBonus = limitedTime.enabled && before.rune.getRuneLevelFromEXP('antiquities', getRuneEXP(source, 'antiquities')) === 0
        ? 5 : 1;
    const speedPerks = [1, 9, 25, 49, 81, 121, 169, 196, 225, 256, 289]
        .filter(n => source.singularityCount >= n).length;
    const stageSpeed = 0.98 + (speedPerks > 0 ? 0.0001 + 0.00009 * (speedPerks - 1) : 0);

    let crumbs = ascensionCrumbs, crumbsThisSacrifice = 0, offerings = -Infinity;
    let antReal = 0, antTime = 0, prestigeTime = 0, runeTime = 0;
    // A replay can inspect the unspent balance after automatic rune purchases.
    observeOfferings?.(() => offerings);
    let passiveOfferings = 0;
    let clock = 0, refreshedAt = -Infinity, stageIndex = -1, effectiveELO = 0, antSpeedRune = 1, antBlessingLog = 0;
    let cached: CorruptionGrowthState;
    let speedLog = 0;

    function sync(challenge: number, c: readonly number[], upgrades: readonly number[]): HSGameDataAPI {
        stage.currentChallenge.transcension = challenge <= 5 ? challenge : 0;
        stage.currentChallenge.reincarnation = challenge >= 6 ? challenge : 0;
        stage.ants.crumbs = decimal(fromLog(crumbs));
        stage.ants.crumbsThisSacrifice = decimal(fromLog(crumbsThisSacrifice));
        for (let i = 1; i <= 10; i++) {
            stage.challengecompletions[i] = c[i];
            stage.highestchallengecompletions[i] = Math.max(stage.highestchallengecompletions[i], c[i]);
        }
        stage.upgrades = [...upgrades];
        snapshot.clearCache();
        snapshot.talisman.continueCorruptionGrowth();
        return snapshot;
    }

    // Of the base offering lines, only C2, U62 and Offering EX3 can
    // change in this run. Top Hat feeds both shop groups of Offering EX3.
    let offeringBase: { total: number; c2: number; u62: number; hat: number; value: number } | undefined;
    function offeringGain(ctx: HSGameDataAPI, crystal: number, timerMultiplier: number): number {
        const c = stage.challengecompletions;
        const u = stage.upgrades;
        const total = sum(c);
        const hat = ctx.rune.getRuneEffectiveLevel('topHat');
        if (!offeringBase || offeringBase.total !== total || offeringBase.c2 !== c[2]
            || offeringBase.u62 !== u[62] || offeringBase.hat !== hat) {
            offeringBase = { total, c2: c[2], u62: u[62], hat,
                value: sum(ctx.allBaseOfferingStats.map(line => Number(line.stat()))) };
        }
        const base = offeringBase.value;
        const antOffering = ctx.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Offerings, 'offeringMult');
        const thrift = ctx.rune.getRuneLevelFromEXP('thrift', getRuneEXP(stage, 'thrift')) + ctx.rune.getRuneFreeLevels('thrift');
        const thriftSpirit = heaterCoinRunePurchasedLevel(getSpiritEXP(stage, 'thrift'), SPIRIT_COSTS[3], 2)
            * heaterCoinRunePurchasedLevel(getBlessingEXP(stage, 'thrift'), BLESSING_COSTS[3], 4)
            * thrift * (1 + 0.15 * parseGameDataDecimal(stage.legendaryFragments).plus(1).log10() * r(189))
            * (1 + 0.08 * r(164)) * (1 + 2 * r(194) / 100) * ctx.calculateChallenge15Reward('spiritBonus')
            * (push && r(165) ? 2 : 1) * ctx.corruption.getChallenge15CorruptionEffect('spirit') / 77777700;
        const timePenalty = penalty();
        return log(base) + Math.max(0, offeringFixedLog - timePenalty - taxmanPenalty(dynamicObtainium ? obtainium : savedObtainium)
            + log(ctx.calculateChallenge15Reward('offering')) + ctx.rune.getRuneEffectiveLevel('antiquities')
            + logProduct([1 + Math.sqrt(Math.max(0, crystal)) / 5, ctx.rune.getRuneEffects('superiorIntellect').offeringMult ?? 1,
                1 + c[6] / 50 + c[8] / 25 + c[10] / 10, 1 + 0.2 * u[38], 1 + 2 * u[75],
                1 + total * r(85) / 10000, antOffering, 1 + thriftSpirit, timerMultiplier]));
    }

    function awardOfferings(gain: number, count = 1): void {
        offerings = addProductionLogs(offerings, cappedGrant(offerings,gain) + log(count));
    }

    function buyFragments(): void {
        if (!(fragmentShare > 0)) return;
        const allocation = fragmentAllocation(offerings, obtainium, fragmentShare);
        for (const [i, count] of allocation.counts.entries()) {
            if (count === -Infinity) continue;
            const key = CRAFT_ITEMS[i][0];
            stage[key] = decimal(fromLog(addProductionLogs(parseGameDataDecimal(stage[key]).log10(), count)));
        }
        offerings = allocation.offerings;
        obtainium = allocation.obtainium;
        stage.stats.talismanShardsThisAscension = stage.talismanShards;
    }

    function buyRunes(ctx: HSGameDataAPI): void {
        // 4.4.3 buys fragments before all rune targets. The old master
        // switch ran blessings and spirits first.
        if (legacy === undefined) buyFragments();
        const salvage = ctx.rune.calculateTotalSalvage() / 30;
        if (sing >= 15 || freeRunes) {
            for (const [unlocked, enabled, exp, targets] of [
                [source.unlocks.blessings, source.toggles?.[36], stage.blessingEXP, selectedRune.autoBlessingTargets],
                [source.unlocks.spirits, source.toggles?.[37], stage.spiritEXP, selectedRune.autoSpiritTargets],
            ] as const) {
                if (unlocked === false || (!freeRunes && (!enabled || (targets && !targets.some(Boolean))))) continue;
                const budget = freeRunes ? offerings : offerings - 1;
                if (budget < 0) continue;
                for (let i = 0; i < exp.length; i++) {
                    if (!freeRunes && targets?.[i] === false) continue;
                    const current = parseGameDataDecimal(exp[i]).log10();
                    exp[i] = decimal(fromLog(freeRunes ? Math.max(current, budget + salvage)
                        : addProductionLogs(current, budget + salvage)));
                }
                if (!freeRunes) offerings -= log(2);
            }
        }
        if (legacy !== undefined) buyFragments();
        if (dynamicObtainium) stage.obtainium = decimal(fromLog(obtainium));
        const budget = offerings - (allRunes && !freeRunes ? log(2 * runeCount) : 0);
        if (budget < 0) return;
        // The first five share this tick's effective rune levels and
        // corruption penalties. Later purchases can change Antiquities
        // and therefore the singularity penalty within the same batch.
        let firstFiveSalvage: number | undefined;
        for (const [i, key] of RUNES.entries()) {
            if (!canBuyRune[i]) continue;
            const current = getRuneEXP(stage, key);
            const level = ctx.rune.getRuneLevelFromEXP(key, current);
            const runeSalvage = i < 5 ? (firstFiveSalvage ??= ctx.rune.calculateFirstFiveRuneSalvage()) : undefined;
            const expPerOffering = ctx.rune.universalRuneEXPMult(level, runeSalvage).log10();
            if (freeRunes) {
                if (budget + expPerOffering > current.log10()) stage.runeEXP[i] = decimal(fromLog(budget + expPerOffering));
                continue;
            }
            const available = fromLog(addProductionLogs(current.log10(), budget + expPerOffering));
            const next = ctx.rune.getRuneLevelFromEXP(key, available);
            if (next <= level) continue;
            const spentEXP = ctx.rune.runes[key].costCoefficient.times(Decimal.pow(10, next / ctx.rune.getLevelsPerOOM(key)).minus(1));
            const spend = Math.max(0, Math.min(budget, subtractLogs(spentEXP.log10(), current.log10()) - expPerOffering));
            stage.runeEXP[i] = decimal(spentEXP);
            offerings = subtractLogs(offerings, spend);
        }
    }

    function buyLevels(current: number, cost: number, scale: number, maxBuy: boolean): number {
        const sunkCost = current > 0 ? cost + scale * (current - 1) : -Infinity;
        const budget = addProductionLogs(crumbs, sunkCost);
        const limit = Math.max(current, 1 + Math.floor((budget - cost) / scale));
        const next = maxBuy ? limit : Math.min(limit, current + 1);
        if (next > current) crumbs = subtractLogs(crumbs, subtractLogs(cost + scale * (next - 1), sunkCost));
        return next;
    }

    return {
        state(challenge, c, upgrades) {
            if (challenge !== stageIndex || clock - refreshedAt >= STAT_UPDATE - 1e-9) {
                if (dynamicObtainium && researchCostLog !== undefined) projectedBudget = obtainium - researchCostLog;
                if (projectedResearch && projectedBudget >= nextResearchCost) {
                    // Only reconsider the eleven costs after crossing the next threshold.
                    nextResearchCost = projectSpeedResearch(projectedResearch, source.researches, projectedBudget);
                }
                const ctx = sync(challenge, c, upgrades);
                cached = calculateState(ctx, stage);
                const rune = 'superiorIntellect';
                antSpeedRune = ctx.rune.getRuneEffects(rune).antSpeed ?? 1;
                const runeLevel = ctx.rune.getRuneLevelFromEXP(rune, getRuneEXP(stage, rune)) + ctx.rune.getRuneFreeLevels(rune);
                const blessingLevel = heaterCoinRunePurchasedLevel(getBlessingEXP(stage, rune), BLESSING_COSTS[4], 4);
                antBlessingLog = (dynamicObtainium ? Math.max(0,obtainium) : obtainiumLog) * Math.log1p(runeLevel * blessingLevel * antBlessingMultiplier() / 1e6);
                refreshedAt = clock;
                stageIndex = challenge;
            }
            return cached;
        },
        awardReset(challenge, c, upgrades, crystal) {
            const timer = prestigeTime / 10;
            const timerMultiplier = (before.getLevelMilestone('offeringTimerScaling') ? timer : Math.min(1, timer))
                * (halfMind ? 10 ** speedLog / MIND_DIVISOR : 1);
            awardOfferings(offeringGain(sync(challenge, c, upgrades), crystal, timerMultiplier));
            prestigeTime = 0;
        },
        advance(seconds, challenge, c, upgrades, crystal, particles, speed, manualSacrifice = false, mythos = 0) {
            speedLog = speed;
            clock += seconds;
            const resetTime = seconds * (halfMind ? MIND_DIVISOR : 10 ** speed);
            prestigeTime += resetTime * resetClockRate;
            stage.ascensionCounter += seconds * ascensionSpeed * ascensionClockRate;
            stage.ascensionCounterReal = clock * ascensionClockRate;
            antReal += seconds;
            antTime += resetTime;
            runeTime += seconds;
            // The game runs the sacrifice check in the tick, then the 50 ms
            // autobuy callback. Use one clock so rounded visit lengths cannot
            // put a sacrifice a tick behind a simultaneous purchase.
            const antUpdate = Math.floor((clock + TIMER_EPSILON) / ANT_UPDATE);
            const buyAnts = antUpdate > Math.floor((clock - seconds + TIMER_EPSILON) / ANT_UPDATE);
            const freeAnt = freeAntLevels(c);
            const antLevel = (i: AntUpgrades) => (purchased[i] + Math.min(purchased[i], freeAnt)) / extinction;
            if (c[8] > 0 || cube(48) > 0) {
                const purchases = owned[0];
                const crumbsLog = Math.max(1, crumbs);
                const antSpeed = antConstant + log(snapshot.calculateChallenge15Reward('antSpeed')) + antBlessingLog + (speed > 0 ? (1 + 3 * upgrades[79]) * speed : speed)
                    + stage.ants.rebornELO * log(1.02) + antLevel(AntUpgrades.AntSpeed) * upgradeSpeed
                    + purchases * log((1 + upgrades[77] / 250) * (1 + r(96) / 5000) * (1 + cube(65) / 250))
                    + c[9] * log(1.1) + 5 * source.challengecompletions[11] + sum(stage.highestchallengecompletions) * challengeSpeed
                    + logProduct([1 + 0.6 * upgrades[39], 1 + 4 * upgrades[76],
                        upgrades[78] ? (offeringSpeed ??= 1 + 0.005 * parseGameDataDecimal(source.maxOfferings).plus(1).log10() ** 2) : 1,
                        1 + r(117) * stage.ants.antSacrificeCount / 10000, 1 + r(147) * crumbsLog, 1 + r(177) * crumbsLog,
                        antSpeedRune, ach(AchievementId.AntCrumbsTier1) ? crumbsLog : 1,
                        ach(AchievementId.AntCrumbsTier6) ? 1 + stage.ants.immortalELO / 1000 : 1]);
                const speedBonus = antSpeed * antSpeedExponent;
                const duration = log(seconds);
                for (let i = PRODUCERS.length - 1; i >= 0; i--) {
                    const mastery = masteries[i];
                    const production = addProductionLogs(ownedLog[i], generated[i]) + PRODUCERS[i][2]
                        + speedBonus + duration + ANT_MASTERY[i][2][mastery] + owned[i] * masteryLog[i][mastery];
                    if (i === 0) {
                        crumbs = addProductionLogs(crumbs, production);
                        crumbsThisSacrifice = addProductionLogs(crumbsThisSacrifice, production);
                    } else generated[i - 1] = addProductionLogs(generated[i - 1], production);
                }
            }
            const elo = stage.ants.immortalELO;
            if (stage.ants.rebornELO < elo) {
                const [stages, remaining] = getStages(stage.ants.rebornELO);
                const gain = seconds * eloRegen * rebornEloBonus * effectiveELO
                    * (1 + 0.1 * upgrades[124]) * stageSpeed ** stages
                    * [1.15, 1.25, 1.4, 2, 3].reduce((factor, boost, i) => owned[i + 4] ? factor * boost : factor, 1);
                stage.ants.rebornELO = activateRebornELO(stage.ants.rebornELO, elo, gain, remaining);
            }
            if (sing >= 6 && !barDependence.enabled && autoRune) {
                potionTimer += seconds;
                const fast = source.toggles?.[42] && potionStock > 0;
                const period = fast ? Math.min(1, potionPeriod) / 20 : potionPeriod;
                const count = Math.floor(potionTimer / period);
                if (count > 0) {
                    potionTimer %= period;
                    if (!fast || freeBrew || potionStock >= count) {
                        if (fast && !freeBrew) potionStock -= count;
                        const gain = offeringGain(sync(challenge, c, upgrades), crystal, 10 ** speed / 10);
                        awardOfferings(gain + potionPower, count);
                        if (dynamicObtainium) earnObtainium(snapshot,mythos,speed-1+potionPower,count);
                    }
                }
            }
            if (autoRune && runeTime >= runeInterval && offerings >= 0) {
                buyRunes(sync(challenge, c, upgrades));
                runeTime = 0;
                refreshedAt = -Infinity;
            }
            const rebornMax = stage.ants.immortalELO - stage.ants.rebornELO < 0.001;
            const threshold = antToggles.autoSacrificeThreshold;
            const modes = [antTime >= threshold, antReal >= threshold - TIMER_EPSILON,
                effectiveELO - stage.ants.immortalELO >= Math.floor(threshold), rebornMax];
            const ready = (ach(AchievementId.AntCrumbsTier5) || sing >= 10) && crumbsThisSacrifice >= 40
                && antReal >= ANT_UPDATE - TIMER_EPSILON;
            const automatic = antToggles.autoSacrificeEnabled && (!antToggles.onlySacrificeMaxRebornELO || rebornMax)
                && (modes[antToggles.autoSacrificeMode] || (antToggles.alwaysSacrificeMaxRebornELO && rebornMax));
            const rewardLog = (ctx: HSGameDataAPI, stages: number) => {
                const antMultiplier = logProduct([Math.sqrt(1 + antLevel(AntUpgrades.AntSacrifice) / 10), 1 + r(103) / 20,
                    1 + r(104) / 20, 1 + c[10] / 50, 1 + r(122) / 50, 1 + 0.03 * r(133), 1 + 0.02 * r(163),
                    1 + r(193) / 100, 1 + 0.25 * upgrades[40]]) + sacrificeCubeLog + stages * log(1.05);
                const prism = ctx.rune.getRuneLevelFromEXP('prism', getRuneEXP(stage, 'prism')) + ctx.rune.getRuneFreeLevels('prism');
                const blessing = heaterCoinRunePurchasedLevel(getBlessingEXP(stage, 'prism'), BLESSING_COSTS[2], 4);
                return antMultiplier + logProduct([1 + .25 * ach(AchievementId.Challenge9Tier4),
                    1 + prism * blessing * antBlessingMultiplier() / 1e6, 1 + before.calculateEventSourceBuff(EventBuffType.AntSacrifice)]);
            };
            // calculateResearchAutomaticObtainium applies the ant multiplier
            // even without a sacrifice when cube upgrade 47 is owned.
            // EX9 caps research on every grant, so two ticks cannot share one cap.
            const researchTicks = taxmanCap
                ? Math.floor((clock + TIMER_EPSILON) * 40) - Math.floor((clock - seconds + TIMER_EPSILON) * 40)
                : +buyAnts;
            // A candidate using the outgoing wallet for non-research spending needs
            // only a rough scale, so sample the idle rate on a logarithmic clock.
            const sample = projectedResearch && !dynamicObtainium && challenge === 0 && clock >= nextSample;
            if ((dynamicObtainium || sample) && researchTicks > 0 && (!taxmanCap || r(61) === 1)) {
                const multiplier = .5 * r(61) + .1 * r(62) + .8 * cube(3);
                if (multiplier > 0) {
                    const ctx = sync(challenge, c, upgrades);
                    const bonus = cube(47) ? Math.max(0, rewardLog(ctx, getStages(stage.ants.rebornELO)[0])) : 0;
                    const interval = sample ? Math.max(ANT_UPDATE, clock) : taxmanCap ? 0.025 : ANT_UPDATE;
                    if (sample) nextSample = 2 * clock;
                    earnObtainium(ctx, mythos, bonus + speed + log(multiplier * interval / 10), 1, researchTicks);
                }
            }
            const sacrifice = () => {
                const ctx = sync(challenge, c, upgrades);
                const [stages] = getStages(stage.ants.rebornELO);
                const reward = rewardLog(ctx, stages) + log(antTime / 10) + (halfMind ? speed - log(MIND_DIVISOR) : 0);
                // Both ant rewards use the balances before either is credited.
                const grant = offeringGain(ctx, crystal, 1) + reward;
                if (dynamicObtainium || projectedResearch) earnObtainium(ctx,mythos,reward);
                awardOfferings(grant);
                if (c[9] > 0) {
                    for (const [key, , , required, multiplier] of CRAFT_ITEMS) {
                        if (effectiveELO < required) continue;
                        const gain = reward + stages * log(1.2 / 1.05) + log((effectiveELO - required + 1) * multiplier);
                        stage[key] = decimal(fromLog(addProductionLogs(parseGameDataDecimal(stage[key]).log10(), gain)));
                    }
                    stage.stats.talismanShardsThisAscension = stage.talismanShards;
                }
                stage.ants.immortalELO = Math.max(stage.ants.immortalELO, effectiveELO);
                stage.ants.rebornELO = 0;
                crumbs = sacrificeCrumbs;
                crumbsThisSacrifice = 0;
                // A coarse step can end between two autobuys. Keep the
                // remainder of a repeating minimum-cooldown sacrifice.
                antReal = automatic && antToggles.autoSacrificeMode === 1 && threshold <= ANT_UPDATE
                    && !antToggles.onlySacrificeMaxRebornELO && buyAnts
                    ? Math.max(0, clock - antUpdate * ANT_UPDATE) : 0;
                antTime = antReal * (halfMind ? MIND_DIVISOR : 10 ** speed);
                resetAnts(false);
                refreshedAt = -Infinity;
            };
            if (ready && automatic) sacrifice();
            if (buyAnts) {
                if (antToggles.autobuyMasteries) {
                    for (let i = tiers - 1; i >= 0; i--) {
                        const [requirements, costs] = ANT_MASTERY[i];
                        while (masteries[i] < Math.min(masteryCaps[i], costs.length)
                            && requirements[masteries[i]] <= stage.ants.rebornELO && costs[masteries[i]] <= particles) {
                            particles = subtractLogs(particles, costs[masteries[i]]);
                            masteries[i]++;
                        }
                    }
                }
                if (antToggles.autobuyProducers) {
                    for (let i = tiers - 1; i >= 0; i--) {
                        const next = buyLevels(owned[i], PRODUCERS[i][0], PRODUCERS[i][1], antToggles.maxBuyProducers);
                        if (next !== owned[i]) {
                            owned[i] = next;
                            ownedLog[i] = log(next);
                        }
                    }
                }
                if (antToggles.autobuyUpgrades) {
                    for (let i = 0; i < UPGRADE_COSTS.length; i++) {
                        if (autobuy[i]) purchased[i] = buyLevels(purchased[i], ...UPGRADE_COSTS[i], antToggles.maxBuyUpgrades);
                    }
                }
                const antEloPerk = eloPerk > 0 ? Math.min(2e5, elo) * (0.02 + 0.018 * (eloPerk - 1))
                    + Math.min(1.8e6, Math.max(0, elo - 2e5)) * (0.001 + 0.0009 * (eloPerk - 1)) : 0;
                const count = stage.ants.antSacrificeCount;
                const countElo = upgrades[80] ? 10 * Math.min(50, count) + 5 * Math.min(50, Math.max(0, count - 50))
                    + Math.min(250, Math.max(0, count - 100)) : 0;
                const levelElo = antLevel(AntUpgrades.AntELO);
                const extraElo = Math.min(count, levelElo + 200 * Math.min(1, levelElo))
                    + Math.min(levelElo, antSpeedImprover);
                effectiveELO = Math.floor((eloBase + owned[0] + c[10] * 100 + countElo + extraElo + 25 * ach(AchievementId.SacCountTier5)
                    + 5 * Math.min(200, antLevel(AntUpgrades.AntSacrifice)) + antEloPerk)
                    * Math.max(0.01, eloMult + sum([0.01, 0.01, 0.01, 0.02, 0.02].filter((_, i) => owned[4 + i]))));
                if (cube(49)) stage.ants.immortalELO = Math.max(stage.ants.immortalELO, effectiveELO);
            }
            // A manual action occurs between visits, after the game's autobuy.
            if (manualSacrifice && !antToggles.autoSacrificeEnabled && ready) sacrifice();
            if (c[3] > 0 || stage.highestchallengecompletions[3] > 0) {
                passiveOfferings += seconds / 2;
                const earned = Math.floor(passiveOfferings);
                offerings = addProductionLogs(offerings, log(earned));
                passiveOfferings -= earned;
            }
            return particles;
        },
    };
}
