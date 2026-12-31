import Decimal from "break_infinity.js";
import { HSGlobal } from "../hs-global";
import { parseGameDataDecimal } from "./hs-gamedata-utils";
import { AntUpgrades, CalculationCache, CalculationMode, RuneKeys, TalismanKeys, TalismanTypeMap, } from "../../../types/data-types/hs-gamedata-api-types";
import { TALISMAN_ACHIEVEMENT_EFFECT_INSCRIPT_VALUES, TALISMAN_CHRONOS_INSCRIPT_VALUES, TALISMAN_COOKIEGRANDMA_INSCRIPT_VALUES, TALISMAN_EXEMPTION_INSCRIPT_VALUES, TALISMAN_METAPHYSICS_INSCRIPT_VALUES, TALISMAN_MIDAS_INSCRIPT_VALUES, TALISMAN_MORTUUS_INSCRIPT_VALUES, TALISMAN_PLASTIC_INSCRIPT_VALUES, TALISMAN_POLYMATH_INSCRIPT_VALUES, TALISMAN_WOWSQUARE_INSCRIPT_VALUES, TALISMAN_HORSESHOE_INSCRIPT_VALUES, TALISMAN_BASE_COEFFICIENTS, TALISMAN_RARITY_VALUES, getTalismanMaxLevel, talismanCostKeys, TalismanCostKey, talismanLevelCost } from "./hs-gamedata-tables";
import { HSLogger } from "../hs-logger";
import type { GameData, TalismanShards } from "../../../types/data-types/hs-player-savedata";
import type { HSGameDataAPI } from "./hs-gamedata-api";

/**
 * The fragments invested in a talisman: player.talismans, live since game commit 075dfeaa. Before it, the live player's
 * were only a copy the game made at each save (every 5 s), and the live ones were in the game's talismans object
 * (patcher: window.__HS_talismans, fragmentsInvested). A save's own are what that save holds.
 */
export const getTalismanFragments = (data: GameData, t: TalismanKeys): Readonly<TalismanShards> => {
    const live = typeof window === 'undefined' ? undefined : window.__HS_talismans?.[t]?.fragmentsInvested;
    if (live && data === (HSGlobal.exposedPlayer as unknown)) return live;
    return data.talismans[t];
};

const TALISMAN_KEYS = Object.keys(TALISMAN_BASE_COEFFICIENTS) as TalismanKeys[];
const TALISMAN_RUNE_KEYS = TALISMAN_KEYS.length > 0
    ? Object.keys(TALISMAN_BASE_COEFFICIENTS[TALISMAN_KEYS[0]]) as RuneKeys[]
    : [] as RuneKeys[];

/**
 * Class: TalismanHelper
 * IsExplicitHSModule: No
 * Description:
 *     Talismans: levels, rarities, effects and the rune bonuses they give.
 * Author: Shewchou
 */
export class TalismanHelper {
    #lastCacheGeneration?: number
    readonly #talismanLevelCache = new Map<TalismanKeys, number>()
    readonly #talismanRarityCache = new Map<TalismanKeys, number>()
    readonly #talismanUnlockedCache = new Map<TalismanKeys, boolean>()
    readonly #talismanEffectsCache = new Map<TalismanKeys, Map<number, unknown>>()
    #allRuneBonusesCache?: Record<RuneKeys, number>
    #growth?: {
        mortuus: boolean; mortuus2: number; c9: number; record: number;
        baseBonuses?: Record<RuneKeys, number>;
        powers: Partial<Record<CalculationMode, number>>;
    }
    // Related snapshots can alternate between several fragment budgets.
    // Share only the pure replay results. Effects and unlocks stay per snapshot.
    readonly #replayedLevels: Map<TalismanKeys, { inputs: (string | number | null)[]; level: number; throughCap: number }[]>;
    #statsComputed = false
    readonly #api: HSGameDataAPI;

    constructor(api: HSGameDataAPI, source?: TalismanHelper) {
        this.#api = api;
        this.#replayedLevels = source ? source.#replayedLevels : new Map();
    }

    #clearCachesIfGameDataChanged(): void {
        const generation = this.#api.getCacheGeneration();
        if (generation !== this.#lastCacheGeneration) {
            this.#lastCacheGeneration = generation;
            this.#talismanLevelCache.clear();
            this.#talismanRarityCache.clear();
            this.#talismanUnlockedCache.clear();
            this.#talismanEffectsCache.clear();
            this.#allRuneBonusesCache = undefined;
            this.#growth = undefined;
            this.#statsComputed = false;
        }
    }

    /**
     * Only for consecutive ticks of a private corruption growth run. The
     * investments, C11–14, research, achievements, shop and loadout stay
     * fixed. Mortuus can unlock, and Mortuus II changes its cap and rune
     * multiplier. C9 supplies the variable free levels of both upgrades.
     * A C15 record changes both free ant levels and talisman power.
     * A normal cache clear or a new snapshot always starts from scratch.
     */
    continueCorruptionGrowth(): void {
        const generation = this.#api.getCacheGeneration();
        const data = this.#api.getGameData()!;
        const mortuus = data.ants.upgrades[AntUpgrades.Mortuus] > 0;
        const mortuus2 = data.ants.upgrades[AntUpgrades.Mortuus2];
        const c9 = data.challengecompletions[9];
        const record = data.challenge15Exponent;
        const previous = this.#growth;
        if (previous && this.#lastCacheGeneration === generation - 1
            && previous.mortuus === mortuus && previous.mortuus2 === mortuus2
            && previous.c9 === c9 && previous.record === record) {
            this.#lastCacheGeneration = generation;
            return;
        }
        this.#clearCachesIfGameDataChanged();
        this.#growth = { mortuus, mortuus2, c9, record, powers: {} };
    }

    #getTalismanKeys(): TalismanKeys[] {
        const data = this.#api.getGameData();
        if (!data) return [];
        return Object.keys(data.talismans) as TalismanKeys[];
    }

    #calculateTalismanRarityFromLevel(t: TalismanKeys, level: number, unlocked: boolean): number {
        if (!unlocked) return 0;

        const maxLevel = getTalismanMaxLevel(t);
        const levelRatio = level / maxLevel;
        let extraRarity = 0;
        if (levelRatio >= 1) {
            if (levelRatio >= 2) extraRarity += 1;
            if (levelRatio >= 4) extraRarity += 1;
            if (levelRatio >= 8) extraRarity += 1;
        }

        return 1 + Math.min(6, Math.floor(6 * levelRatio)) + extraRarity;
    }

    /**
     * The live player's level is the game's own. A save holds only the fragments invested, from which the levels are
     * replayed. Related snapshots can reuse a replay of the same fragments at a different cap.
     */
    #getTalismanLevel(t: TalismanKeys, commonCap: number): number {
        const data = this.#api.getGameData();
        if (!data) return 0;

        const shards = getTalismanFragments(data, t);
        const cap = talismanLevelCap(t, this.#api, commonCap);
        // Saves often repeat exactly the same seven strings for thousands
        // of snapshots. Parse them only on a miss. For mutable game Decimals
        // copy both numeric fields, never keep the object as a cache key.
        const inputs: (string | number | null)[] = [];
        for (const item of talismanCostKeys) {
            const raw: unknown = shards[item];
            if (typeof raw === 'string' || typeof raw === 'number') inputs.push(raw, null);
            else {
                const amount = parseGameDataDecimal(raw);
                inputs.push(amount.mantissa, amount.exponent);
            }
        }
        let levels = this.#replayedLevels.get(t);
        if (!levels) {
            levels = [];
            this.#replayedLevels.set(t, levels);
        }
        for (const kept of levels) {
            if (cap <= kept.throughCap && inputs.every((n, i) => n === kept.inputs[i])) {
                // Replay buys one level while level < cap, even for a fractional cap.
                return cap >= kept.level ? kept.level : Math.max(0, Math.ceil(cap));
            }
        }

        const budget: Record<TalismanCostKey, Decimal> = {
            shard: parseGameDataDecimal(shards.shard),
            commonFragment: parseGameDataDecimal(shards.commonFragment),
            uncommonFragment: parseGameDataDecimal(shards.uncommonFragment),
            rareFragment: parseGameDataDecimal(shards.rareFragment),
            epicFragment: parseGameDataDecimal(shards.epicFragment),
            legendaryFragment: parseGameDataDecimal(shards.legendaryFragment),
            mythicalFragment: parseGameDataDecimal(shards.mythicalFragment),
        };
        const level = replayTalismanLevel(t, budget, cap);
        // Keep memory bounded through long sessions and repeated imports.
        if (levels.length >= 4) levels.shift();
        // A replay stopped by cost also settles higher caps. A capped replay only settles lower or equal ones.
        levels.push({ inputs, level, throughCap: level < cap ? Infinity : cap });
        return level;
    }

    #computeAllTalismanStats(): void {
        // Before the early return: stats computed from an older save must not be kept
        this.#clearCachesIfGameDataChanged();
        if (this.#statsComputed) return;

        const keys = this.#getTalismanKeys();
        for (const key of keys) {
            const unlocked = isTalismanUnlocked(key, this.#api);
            this.#talismanUnlockedCache.set(key, unlocked);
        }

        const live = typeof window !== 'undefined' && this.#api.getGameData() === (HSGlobal.exposedPlayer as unknown)
            ? window.__HS_talismans : undefined;
        const commonCap = live ? 0 : universalTalismanMaxLevelIncreasers(this.#api);
        for (const key of keys) {
            const level = live ? live[key].level : this.#getTalismanLevel(key, commonCap);
            this.#talismanLevelCache.set(key, level);
        }

        for (const key of keys) {
            const level = this.#talismanLevelCache.get(key) ?? 0;
            const unlocked = this.#talismanUnlockedCache.get(key) ?? false;
            const rarity = this.#calculateTalismanRarityFromLevel(key, level, unlocked);
            this.#talismanRarityCache.set(key, rarity);
        }

        this.#statsComputed = true;
    }

    #computeAllRuneBonuses(mode: CalculationMode = 'normal'): Record<RuneKeys, number> {
        this.#computeAllTalismanStats();
        if (mode === 'normal' && this.#allRuneBonusesCache) return this.#allRuneBonusesCache;
        if (mode === 'true_base' && this.#growth?.baseBonuses) return this.#growth.baseBonuses;

        const totalBonuses = TALISMAN_RUNE_KEYS.reduce((acc, rune) => {
            acc[rune] = 0;
            return acc;
        }, {} as Record<RuneKeys, number>);

        for (const talisman of TALISMAN_KEYS) {
            const level = this.#talismanLevelCache.get(talisman) ?? 0;
            const rarity = this.#talismanRarityCache.get(talisman) ?? 0;
            if (rarity === 0) continue;

            let bonusMult = 1;
            if (talisman === 'metaphysics') {
                const effects = this.getTalismanEffects('metaphysics', rarity);
                bonusMult *= effects.talismanEffect;
                bonusMult *= effects.extraTalismanEffect;
            }
            if (talisman === 'mortuus') {
                bonusMult *= this.#api.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Mortuus2, 'talismanEffectBuff');
            }

            const rarityValue = TALISMAN_RARITY_VALUES[rarity] ?? 0;
            const talismanMultiplier = level * rarityValue * bonusMult;

            for (const rune of TALISMAN_RUNE_KEYS) {
                const coef = TALISMAN_BASE_COEFFICIENTS[talisman][rune];
                totalBonuses[rune] += coef * talismanMultiplier;
            }
        }

        const specialMultiplier = this.allTalismanRuneBonusStatsSum(mode);
        for (const rune of TALISMAN_RUNE_KEYS) {
            totalBonuses[rune] *= specialMultiplier;
        }

        if (mode === 'normal') this.#allRuneBonusesCache = totalBonuses;
        if (mode === 'true_base' && this.#growth) this.#growth.baseBonuses = totalBonuses;
        return totalBonuses;
    }

    allTalismanRuneBonusStatsSum = (mode: CalculationMode = 'normal'): number => {
        this.#clearCachesIfGameDataChanged();
        if (this.#growth) return this.#growth.powers[mode] ??= allTalismanRuneBonusStatsSum(this.#api, mode);
        if (mode !== 'normal') return allTalismanRuneBonusStatsSum(this.#api, mode);
        const data = this.#api.getGameData();
        const cacheName = 'AllTalismanRuneBonusStatsSum' as keyof CalculationCache;
        const calculationVars = [
            data?.researches?.[106] ?? 0,
            data?.researches?.[107] ?? 0,
            data?.researches?.[118] ?? 0,
            data?.researches?.[200] ?? 0,
            data?.cubeUpgrades?.[50] ?? 0,
            Number(this.#api.achievement.AchRewards.talismanPower() ?? 0),
            this.#api.calculateChallenge15Reward('talismanBonus') ?? 0,
            this.#api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes1') ?? 0,
            this.#api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes2') ?? 0,
            this.#api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes3') ?? 0,
            this.#api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes4') ?? 0,
            this.#api.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaTalismanBonusRuneLevel', mode).talismanBonusRuneLevel ?? 0,
            this.#api.getSingularityChallengeEffect('taxmanLastStand', 'talismanRuneEffect') ?? 0,
        ];

        return this.#api.memoizeCalculation(cacheName, calculationVars, () => allTalismanRuneBonusStatsSum(this.#api, mode));
    }

    getTalismanEffects = <K extends TalismanKeys>(t: K, rarity?: number): TalismanTypeMap[K] => {
        this.#computeAllTalismanStats();
        const actualRarity = rarity === undefined ? this.getTalismanRarity(t) : rarity;
        let rarityCache = this.#talismanEffectsCache.get(t);
        if (!rarityCache) {
            rarityCache = new Map<number, unknown>();
            this.#talismanEffectsCache.set(t, rarityCache);
        }

        if (rarityCache.has(actualRarity)) {
            return rarityCache.get(actualRarity) as TalismanTypeMap[K];
        }

        const result = getTalismanEffects(t, actualRarity);
        rarityCache.set(actualRarity, result);
        return result;
    }

    getTalismanLevel = (t: TalismanKeys): number => {
        this.#computeAllTalismanStats();
        return this.#talismanLevelCache.get(t) ?? 0;
    }

    getTalismanRarity = (t: TalismanKeys): number => {
        this.#computeAllTalismanStats();
        return this.#talismanRarityCache.get(t) ?? 0;
    }

    calculateTalismanRarityTotal = (): number => {
        this.#computeAllTalismanStats();
        return Array.from(this.#talismanRarityCache.values()).reduce((sum, rarity) => sum + rarity, 0);
    }

    getRuneBonusFromAllTalismansBatch = (mode: CalculationMode = 'normal'): Record<RuneKeys, number> => {
        return this.#computeAllRuneBonuses(mode);
    }

    getRuneBonusFromAllTalismans = (rune: RuneKeys, mode: CalculationMode = 'normal'): number => {
        const bonuses = this.#computeAllRuneBonuses(mode);
        return bonuses[rune] ?? 0;
    }
}

const allTalismanRuneBonusStatsSum = (api: HSGameDataAPI, mode: CalculationMode = 'normal'): number => {
    const data = api.getGameData();
    if (!data) return 0;

    const taxmanTalismanRuneEffect = api.getSingularityChallengeEffect('taxmanLastStand', 'talismanRuneEffect');
    const talismanPowerAchievement = Number(api.achievement.AchRewards.talismanPower() ?? 0);
    const research5x6 = Number(data.researches[106] ?? 0) / 1000;
    const research5x7 = Number(data.researches[107] ?? 0) / 1000;
    const research5x18 = 2 * Number(data.researches[118] ?? 0) / 1000;
    const research8x25 = 0.004 * Math.floor(Number(data.researches[200] ?? 0) / 10000);
    const cube5x10 = 0.006 * Math.floor(Number(data.cubeUpgrades[50] ?? 0) / 10000);
    const challenge15TalismanBonus = (api.calculateChallenge15Reward('talismanBonus') ?? 0) - 1;
    const gqTalismanBonus1 = api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes1') ?? 0;
    const gqTalismanBonus2 = api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes2') ?? 0;
    const gqTalismanBonus3 = api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes3') ?? 0;
    const gqTalismanBonus4 = api.goldenQuark.getGQUpgradeEffect('singTalismanBonusRunes4') ?? 0;
    const ambrosiaTalismanBonus = api.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaTalismanBonusRuneLevel', mode).talismanBonusRuneLevel ?? 0;
    const taxmanTalismanEffect = taxmanTalismanRuneEffect ?? 0;

    const total = (
        1
        + talismanPowerAchievement
        + research5x6
        + research5x7
        + research5x18
        + research8x25
        + cube5x10
        + challenge15TalismanBonus
        + gqTalismanBonus1
        + gqTalismanBonus2
        + gqTalismanBonus3
        + gqTalismanBonus4
        + ambrosiaTalismanBonus
        + taxmanTalismanEffect
    );

    if (!Number.isFinite(total) || Number.isNaN(total)) { HSLogger.errorOnce(`<red>Invalid talisman power sum</red>`, "HSGameDataAPI", "gds-talisman-power-sum"); return 0; }


    return total;
};

const getTalismanEffects = <K extends TalismanKeys>(
    t: K,
    rarity: number,
): TalismanTypeMap[K] => {
    const rarityIndex = Math.max(0, Math.min(10, rarity));

    switch (t) {
        case 'exemption':
            return {
                taxReduction: TALISMAN_EXEMPTION_INSCRIPT_VALUES[rarityIndex] ?? 0,
                duplicationOOMBonus: rarityIndex >= 6 ? 12 : 0,
            } as TalismanTypeMap[K];
        case 'chronos':
            return {
                globalSpeed: TALISMAN_CHRONOS_INSCRIPT_VALUES[rarityIndex] ?? 1,
                speedOOMBonus: rarityIndex >= 6 ? 12 : 0,
            } as TalismanTypeMap[K];
        case 'midas':
            return {
                blessingBonus: TALISMAN_MIDAS_INSCRIPT_VALUES[rarityIndex] ?? 1,
                thriftOOMBonus: rarityIndex >= 6 ? 12 : 0,
            } as TalismanTypeMap[K];
        case 'metaphysics':
            return {
                talismanEffect: TALISMAN_METAPHYSICS_INSCRIPT_VALUES[rarityIndex] ?? 1,
                extraTalismanEffect: rarityIndex >= 6 ? 1.07 : 1,
            } as TalismanTypeMap[K];
        case 'polymath':
            return {
                ascensionSpeedBonus: TALISMAN_POLYMATH_INSCRIPT_VALUES[rarityIndex] ?? 1,
                SIOOMBonus: rarityIndex >= 6 ? 12 : 0,
            } as TalismanTypeMap[K];
        case 'mortuus':
            return {
                antBonus: TALISMAN_MORTUUS_INSCRIPT_VALUES[rarityIndex] ?? 1,
                prismOOMBonus: rarityIndex >= 6 ? 12 : 0,
            } as TalismanTypeMap[K];
        case 'plastic':
            return {
                quarkBonus: TALISMAN_PLASTIC_INSCRIPT_VALUES[rarityIndex] ?? 1,
            } as TalismanTypeMap[K];
        case 'wowSquare':
            return {
                evenDimBonus: TALISMAN_WOWSQUARE_INSCRIPT_VALUES[rarityIndex] ?? 1,
                oddDimBonus: rarityIndex >= 6 ? 1.20 : 1,
            } as TalismanTypeMap[K];
        case 'achievement':
            return {
                positiveSalvageMult: TALISMAN_ACHIEVEMENT_EFFECT_INSCRIPT_VALUES[rarityIndex] ?? 0,
                negativeSalvageMult: rarityIndex >= 6 ? -0.02 : 0,
            } as TalismanTypeMap[K];
        case 'purpleGem':
            return {
                purpleHoneyLuck: [0, 1, 2, 3, 4, 5, 6, 10, 20, 30, 40][rarityIndex] ?? 0,
                purpleAmbrosiaDiscount: rarityIndex >= 6 ? 0.80 : 1,
            } as TalismanTypeMap[K];
        case 'cookieGrandma':
            return {
                freeCorruptionLevel: TALISMAN_COOKIEGRANDMA_INSCRIPT_VALUES[rarityIndex] ?? 0,
                cookieSix: rarityIndex >= 6,
            } as TalismanTypeMap[K];
        case 'horseShoe':
            return {
                luckPercentage: TALISMAN_HORSESHOE_INSCRIPT_VALUES[rarityIndex] ?? 0,
                redLuck: rarityIndex >= 6 ? 40 : 0,
            } as TalismanTypeMap[K];
        default:
            throw new Error(`Unknown talisman key: ${t}`);
    }
};

const replayTalismanLevel = (t: TalismanKeys, budget: Record<TalismanCostKey, Decimal>, cap: number): number => {
    let level = 0;
    const smallBufferMult = new Decimal(1.0001);

    while (level < cap) {
        const costs = talismanLevelCost(t, level);

        let canAfford = true;

        for (const item of talismanCostKeys) {
            const cost = costs[item];
            if (cost.gt(budget[item].times(smallBufferMult))) {
                canAfford = false;
                break;
            }
        }

        if (!canAfford) break;

        for (const item of talismanCostKeys) {
            budget[item] = budget[item].minus(costs[item]);
        }

        level++;
    }

    return level;
};

export const getTalismanLevelCap = (t: TalismanKeys, api: HSGameDataAPI): number =>
    talismanLevelCap(t, api, t === 'achievement' ? 0 : universalTalismanMaxLevelIncreasers(api));

const talismanLevelCap = (t: TalismanKeys, api: HSGameDataAPI, commonCap: number): number => {
    const baseMax = getTalismanMaxLevel(t);
    let increase = t === 'achievement' ? 0 : commonCap;

    switch (t) {
        case 'metaphysics':
            increase += (api.getGameData()?.cubeUpgrades[67] ?? 0) > 0 ? 1337 : 0;
            break;
        case 'mortuus':
            increase += api.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Mortuus2, 'talismanLevelIncreaser');
            break;
        case 'plastic':
            increase += api.getPCoinUpgradeLevel('INSTANT_UNLOCK_1') ? 10 : 0;
            break;
        case 'achievement':
            increase += api.getLevelMilestone('achievementTalismanEnhancement');
            break;
        case 'purpleGem':
            increase += 54;
            break;
        case 'cookieGrandma':
            increase += 54;
            break;
        case 'horseShoe':
            increase += 88;
            break;
    }

    return baseMax + increase;
};

const universalTalismanMaxLevelIncreasers = (api: HSGameDataAPI): number => {
    const data = api.getGameData();
    if (!data) return 0;

    const taxmanTalismanFreeLevel = api.getSingularityChallengeEffect('taxmanLastStand', 'talismanFreeLevel');
    return (
        6 * data.challengecompletions[13]
        + Math.floor((data.researches[200] ?? 0) / 400)
        + taxmanTalismanFreeLevel
        + (api.octeract.getOcteractUpgradeEffect('octeractTalismanLevelCap1') as number)
        + (api.octeract.getOcteractUpgradeEffect('octeractTalismanLevelCap2') as number)
        + (api.octeract.getOcteractUpgradeEffect('octeractTalismanLevelCap3') as number)
        + (api.octeract.getOcteractUpgradeEffect('octeractTalismanLevelCap4') as number)
    );
};

const isTalismanUnlocked = (t: TalismanKeys, api: HSGameDataAPI): boolean => {
    const data = api.getGameData();
    if (!data) return false;

    switch (t) {
        case 'exemption':
            return api.getTalismanProgressUnlocks()?.exemption ?? data.unlocks.rrow1;
        case 'chronos':
            return Boolean(api.achievement.AchRewards.chronosTalisman());
        case 'midas':
            return Boolean(api.achievement.AchRewards.midasTalisman());
        case 'metaphysics':
            return Boolean(api.achievement.AchRewards.metaphysicsTalisman());
        case 'polymath':
            return Boolean(api.achievement.AchRewards.polymathTalisman());
        case 'mortuus':
            return api.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.Mortuus, 'talismanUnlock');
        case 'plastic':
            return api.quarkShop.getShopUpgradeEffects('shopTalisman', 'unlocked') as boolean;
        case 'wowSquare':
            return api.getTalismanProgressUnlocks()?.wowSquare ?? data.challengecompletions[11] >= 1;
        case 'achievement':
            return api.getLevelMilestone('achievementTalismanUnlock') === 1;
        case 'purpleGem':
            return Boolean(api.getSingularityChallengeEffect('taxmanLastStand', 'talismanUnlock'));
        case 'cookieGrandma':
            return (data.cubeUpgrades[80] ?? 0) > 0;
        case 'horseShoe':
            return Boolean(api.purple.getPurpleAmbrosiaUpgradeEffects('capricorn', 'horseshoeTalismanUnlocked'));
        default:
            return false;
    }
};
