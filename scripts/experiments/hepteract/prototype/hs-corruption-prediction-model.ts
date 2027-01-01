import { EventBuffType } from '../../../types/data-types/hs-event-data';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { getRuneEXP, parseGameDataDecimal } from '../../hs-core/gds/hs-gamedata-utils';
import { fortify } from './hs-c15-talismans';
import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { SingularityChallengeDataKeys } from '../../../types/data-types/hs-gamedata-api-types';
import { createHeaterCoinsC15Evaluator } from '../hs-heater/hs-heater-coins';
import { buildCorruptionCoinInput } from './hs-corruption-coin-input';
import { corruptionCompletionCeilings, type C15ProductionModel, type CorruptionPredictionModel } from './hs-corruption-prediction';
import { createCorruptionProductionRun, corruptionProductionStats, type C15GameData } from './hs-corruption-production';
import { createCorruptionGrowth, type CorruptionGrowthState } from './hs-corruption-growth';
import { AchievementId } from '../../hs-core/gds/hs-gamedata-api-achievement';
import { hasFreeBuildings, projectCorruptionTributes, type AscensionPayout } from './hs-corruption-snapshot';

export const CORRUPTION_TARGETS = {
    cubes: 'Cubes', tesseracts: 'Tesseracts', hypercubes: 'Hypercubes',
    platonics: 'Platonic cubes', hepteracts: 'Hepteracts', octeracts: 'Octeracts',
} as const;
export type CorruptionTarget = keyof typeof CORRUPTION_TARGETS;
export const CORRUPTION_TARGET_ORDER: readonly CorruptionTarget[] = Object.keys(CORRUPTION_TARGETS) as CorruptionTarget[];
const CRYSTAL_AUTOBUY_MILESTONES = [
    'tier1CrystalAutobuy', 'tier2CrystalAutobuy', 'tier3CrystalAutobuy', 'tier4CrystalAutobuy', 'tier5CrystalAutobuy',
] as const;

export function getCorruptionExalt(data: GameData): SingularityChallengeDataKeys | undefined {
    const keys = Object.keys(data.singularityChallenges) as SingularityChallengeDataKeys[];
    return keys.find(key => data.singularityChallenges[key].enabled);
}

export function assertCorruptionPredictionMode(data: GameData): void {
    if (data.currentChallenge.ascension !== 0) throw new Error('Leave the ascension challenge first.');
    if (data.insideSingularityChallenge && !getCorruptionExalt(data)) {
        throw new Error('Wait for the Exalt to finish loading.');
    }
}

export function corruptionMaxLevel(data: GameData): number {
    return data.challengecompletions[11] > 0
        ? data.corruptions.highestCleared + (data.highestSingularityCount >= 2 ? 2 : 1)
        : 0;
}

export function canEarnCorruptionTarget(api: HSGameDataAPI, data: GameData, target: CorruptionTarget, level: number): boolean {
    return api.corruption.isCorruptionCubeUnlocked(level, target)
        && (target !== 'tesseracts' || data.challengecompletions[11] > 0)
        && (target !== 'hypercubes' || data.highestchallengecompletions[13] > 0)
        && (target !== 'platonics' || data.highestchallengecompletions[14] > 0)
        && (target !== 'octeracts' || api.goldenQuark.actualGQUpgradeTotalLevels('octeractUnlock') > 0);
}

export function corruptionChallengeCaps(api: HSGameDataAPI, data: GameData): number[] {
    if (data.singularityChallenges.oneChallengeCap.enabled) return [0, ...Array<number>(10).fill(1)];
    const cap = (i: number) => {
        if (i <= 5) return data.researches[105] > 0 ? 400 : 25 + 5 * data.researches[65 + i];
        return 40 + 4 * (data.cubeUpgrades[29] ?? 0)
            + api.quarkShop.getShopUpgradeEffects('challengeExtension', 'reincarnationChallengeCap')
            + (data.platonicUpgrades[5] > 0 ? 10 : 0) + (data.platonicUpgrades[10] > 0 ? 10 : 0)
            + (data.platonicUpgrades[15] > 0 ? 30 : 0)
            + api.goldenQuark.getGQUpgradeEffect('singChallengeExtension', 'reincarnationCapIncrease')
            + api.goldenQuark.getGQUpgradeEffect('singChallengeExtension2', 'reincarnationCapIncrease')
            + api.goldenQuark.getGQUpgradeEffect('singChallengeExtension3', 'reincarnationCapIncrease')
            + Number(api.getSingularityChallengeEffect('oneChallengeCap', 'capIncrease') ?? 0)
            + Number(api.getSingularityChallengeEffect('oneChallengeCap', 'reinCapIncrease2') ?? 0);
    };
    // C6 through C10 use the same extensions in this snapshot.
    return [0, ...Array.from({ length: 5 }, (_, i) => cap(i + 1)), ...Array<number>(5).fill(cap(6))];
}

function fixedProductionSpeedLog(api: HSGameDataAPI, data: GameData,
    limitedTimeEffect: 'globalSpeed' | 'ascensionSpeed' = 'globalSpeed'): number {
    const blessingCount = data.platonicBlessings.globalSpeed ?? 0;
    const blessingSpeed = 1 + (blessingCount < 1e4 ? blessingCount : 1e4 ** (7 / 8) * blessingCount ** (1 / 8)) / 1e4;
    return [blessingSpeed,
        api.goldenQuark.getGQUpgradeEffect('intermediatePack', 'globalSpeedMult'),
        1 + api.octeract.actualOcteractUpgradeTotalLevels('octeractImprovedGlobalSpeed') * data.singularityCount / 100,
        Number(api.getSingularityChallengeEffect('limitedTime', limitedTimeEffect) ?? 1),
        api.quarkShop.getShopUpgradeEffects('shopChronometerS', 'globalSpeedMult'),
        1 + api.calculateEventSourceBuff(EventBuffType.GlobalSpeed),
    ].reduce((sum, n) => sum + Math.log10(n), 0);
}

/** Build the sampled production approximation from a live 4.4.2 Challenge 15 snapshot. */
export function buildC15ProductionModel(api: HSGameDataAPI, data: C15GameData, scratch?: HSGameDataAPI,
    onGrowth?: (stage: GameData) => void): C15ProductionModel {
    if (data.currentChallenge.ascension !== 15) throw new Error('Enter Challenge 15 before estimating coin production.');
    if (data.coinsThisAscension === undefined || data.crystalUpgrades?.length !== 8
        || ![data.accelerators, data.multipliers, data.acceleratorBoosts].every(n => Number.isFinite(n) && n >= 0)
        || ![data.coinBuildings, data.diamondBuildings, data.mythosBuildings, data.particleBuildings].every(n => n?.length === 5))
        throw new Error('A complete Challenge 15 production snapshot is required.');
    const shards = parseGameDataDecimal(data.ascendShards);
    if (!Number.isFinite(shards.exponent) || String(data.ascendShards) === 'Infinity')
        throw new Error('Ascension shard precision was lost. Estimate from a live Challenge 15 snapshot.');
    // A private solve can refresh a snapshot without replaying identical talisman investments.
    // The caller's live API is never refreshed here.
    if (scratch === api) throw new Error('Production scratch state must be isolated.');
    scratch?._updateGameData(data);
    const baselineAPI = scratch ?? api.createCalculationSnapshot(data);
    const corruption = baselineAPI.corruption;
    const tokens = baselineAPI.getCampaignData()?.tokens ?? 0;
    const scoreTokens = Math.min(tokens, 16000);
    const campaignScore = scoreTokens >= 250 && data.challengecompletions[14] > 0
        ? 1 + 0.05 / 250 * Math.min(scoreTokens - 250, 250) + 0.19 * Math.log2(Math.max(scoreTokens, 500) / 500)
        : 1;
    const scoreMultiplier = campaignScore * (1 + 0.0005 * baselineAPI.calculateHepteractEffective('challenge'))
        * (1 + 0.25 * data.platonicUpgrades[15]);
    const fixedSpeedLog = fixedProductionSpeedLog(baselineAPI, data, 'ascensionSpeed');
    const taxmanOmega = data.singularityChallenges.taxmanLastStand.enabled
        && data.singularityChallenges.taxmanLastStand.completions >= 8;
    const startingTotal = [4, 7, 10, 15, 15, 15, 15, 20].filter(threshold => data.highestSingularityCount >= threshold).length;
    const talismanPower = baselineAPI.talisman.allTalismanRuneBonusStatsSum('true_base');
    const calculateState = (stageAPI: HSGameDataAPI, stage: GameData) => {
        const input = buildCorruptionCoinInput(stageAPI, stage, tokens, false);
        input.taxExponentWithoutRunes *= 0.000005;
        input.globalSpeedLog10WithoutRunesAndBrick += Math.log10(corruption.getChallenge15CorruptionEffect('dilation'));
        input.speedSpiritPerRuneLevel *= corruption.getChallenge15CorruptionEffect('spirit');
        // The evaluator leaves out the singularity divisor so the live GDS divisor applies exactly once below.
        const state = createHeaterCoinsC15Evaluator(input, {
            exalt: stageAPI.getActiveExalt(), singularity: data.singularityCount, postAoag: true, talismanPower,
        })({
            coefficient: input.baselineCoefficientModuleLevel, talisman: input.baselineTalismanModuleLevel,
            stabilizer: 0, brick: stageAPI.ambrosia.calculateAmbrosiaUpgradeValue('ambrosiaBrickOfLead'),
        });
        const evaluated = { ...state, production: corruptionProductionStats(stageAPI, stage),
            globalSpeedLog10: Math.min(151, state.globalSpeedLog10) + Math.min(300, fixedSpeedLog
                - Math.log10(stageAPI.calculateSingularityDebuff('Global Speed'))) };
        return evaluated;
    };
    const buildStage = (challenge: number) => {
        // The settled solve already calculated milestones and speed on this
        // exact stage. Keep those cached values until a lower reset changes it.
        if (scratch && scratch.getGameData() === data
            && data.currentChallenge.transcension === (challenge <= 5 ? challenge : 0)
            && data.currentChallenge.reincarnation === (challenge > 5 ? challenge : 0))
            return calculateState(scratch, data);
        const stage = { ...data, currentChallenge: { ascension: 15,
            transcension: challenge <= 5 ? challenge : 0, reincarnation: challenge > 5 ? challenge : 0 } };
        const stageAPI = scratch ?? baselineAPI.createCalculationSnapshot(stage);
        if (scratch) scratch._updateGameData(stage);
        const result = calculateState(stageAPI,stage);
        if (scratch) scratch._updateGameData(data);
        return result;
    };
    const states: ReturnType<typeof buildStage>[] = [];
    // For a fixed C15 snapshot only C6 (tax) and C9 (tax and runes)
    // change the input to calculateState. The tick still uses the real
    // lower challenge for prices, production, resets and completion tax.
    const stage = (challenge: number) => {
        const key = challenge === 6 || challenge === 9 ? challenge : 0;
        return states[key] ??= buildStage(challenge);
    };
    const shardLog = shards.plus(1).log10();
    const c10TaxFactor = Math.log(1 + shardLog) / 300;
    const freeCrystalProducers = CRYSTAL_AUTOBUY_MILESTONES.map(milestone => baselineAPI.getLevelMilestone(milestone));
    const freeBuildings = hasFreeBuildings(baselineAPI);
    return {
        completions: [...data.challengecompletions],
        createProductionRun: () => createCorruptionProductionRun({
            data, freeBuildings, stats: [], speedLog10: [],
            freeCrystalProducers, constructionPenalty: 1, viscosity: 1,
            growth: onGrowth ? createCorruptionGrowth(api,data,0,calculateState,onGrowth) : undefined,
            recession: corruption.getChallenge15CorruptionEffect('recession'),
            c15: { stage, snapshot: data, scoreMultiplier,
                freeProductionPower: corruption.getChallenge15CorruptionEffect('viscosity'),
                deflation: corruption.getChallenge15CorruptionEffect('deflation') },
            tax: (challenge, completions, upgrades, baseTax) => Math.max(1e-300, (baseTax ?? stage(challenge).taxExponent)
                * (completions[6] > 0 ? 0.965 ** completions[6] / 1.075 : 1)
                * (challenge === 6 ? (1 + completions[6] / 25) ** 2 : 1)
                * Math.exp(-c10TaxFactor * completions[10] * (upgrades[125] ?? 0))
                * (upgrades[121] ? 0.5 : 1)
                * (taxmanOmega ? 400 * (1 + data.challengecompletions[13] / 6)
                    * 1.05 ** Math.max(0, completions.slice(1, 11).reduce((sum, n) => sum + n, 0) - startingTotal) : 1)),
        }),
    };
}

export function buildCorruptionPredictionModel(api: HSGameDataAPI, data: GameData, target: CorruptionTarget = 'hepteracts',
    payout?: AscensionPayout, onGrowth?: (stage: GameData) => void,
    observeOfferings?: (readLog10: () => number) => void): CorruptionPredictionModel {
    assertCorruptionPredictionMode(data);
    if (!(data.challengecompletions[11] > 0)) throw new Error('Complete Challenge 11 to unlock corruption levels.');
    const shards = parseGameDataDecimal(data.ascendShards);
    // break_infinity.js revives the serialized string "Infinity" as 1e9000000000000000.
    if (!Number.isFinite(shards.exponent) || (shards.mantissa === 1 && shards.exponent === 9e15)) {
        throw new Error('Ascension shard precision was lost in the save. Calculate from a live game with the original shard value.');
    }
    if (payout) {
        const projected = projectCorruptionTributes(data, payout);
        if (projected !== data) api = api.createCalculationSnapshot(projected);
        data = projected;
    }
    const caps = corruptionChallengeCaps(api, data);
    const instantChallenge = api.quarkShop.getShopUpgradeEffects('instantChallenge', 'unlocked');
    const completionsPerTick = api.quarkShop.getShopUpgradeEffects('instantChallenge2', 'unlocked')
        ? Infinity : 1 + api.quarkShop.getShopUpgradeEffects('instantChallenge', 'extraCompPerTick');
    const baseline = { ...data, currentChallenge: { transcension: 0, reincarnation: 0, ascension: 0 },
        challengecompletions: [...data.challengecompletions] };
    for (let i = 1; i <= 10; i++) baseline.challengecompletions[i] = 0;
    const context = {
        exalt: api.getActiveExalt(), singularity: data.singularityCount,
        postAoag: true,
        talismanPower: api.talisman.allTalismanRuneBonusStatsSum('true_base'),
    };
    const fixedSpeedLog = fixedProductionSpeedLog(api, data);
    const brick = api.ambrosia.calculateAmbrosiaUpgradeValue('ambrosiaBrickOfLead');
    const recoverTalismans = target === 'hepteracts' && !data.insideSingularityChallenge && !data.challengecompletions[10]
        && data.autoFortifyToggle && (data.researches[130] || data.researches[135])
        && !parseGameDataDecimal(data.talismans.chronos.shard).mantissa
        && !api.rune.getRuneLevelFromEXP('antiquities', getRuneEXP(data, 'antiquities'));
    const calculateState = (stageAPI: HSGameDataAPI, stage: GameData): CorruptionGrowthState => {
        // After the first C10 clear, price auto-fortification before the next
        // reincarnation visit. Only the detailed farm has earned fragments.
        // fortify replaces the shared starting investments with a private copy
        // and debits this stage. The final pass can spend only the remainder.
        if (recoverTalismans && stage.talismans === data.talismans && stage.challengecompletions[10] > 0
            && stage.currentChallenge.reincarnation >= 6 && stage.currentChallenge.reincarnation < 10
            && parseGameDataDecimal(stage.talismanShards).mantissa) {
            Object.assign(stage, fortify(stageAPI, stage, true));
            stageAPI.clearCache();
        }
        const input = buildCorruptionCoinInput(stageAPI, stage, api.getCampaignData()?.tokens ?? 0, false);
        const state = createHeaterCoinsC15Evaluator(input, context)({
            coefficient: input.baselineCoefficientModuleLevel, talisman: input.baselineTalismanModuleLevel,
            stabilizer: 0, brick,
        });
        state.globalSpeedLog10 = Math.min(151, state.globalSpeedLog10) + fixedSpeedLog
            - Math.log10(stageAPI.calculateSingularityDebuff('Global Speed'));
        return { ...state, production: corruptionProductionStats(stageAPI, stage) };
    };
    // A requested level or a detailed worker batch never needs the initial
    // scan. Only that scan holds production fixed across the sweep. Keep its
    // starting counts separate from the scratch counts used to rank payouts.
    const buildScan = () => {
        const fixed: CorruptionGrowthState[] = [];
        const states = Array.from({ length: 11 }, (_, challenge) => {
            // Outside C15 also distinguish the no-challenge salvage bonus.
            const key = challenge === 0 || challenge === 6 || challenge === 9 ? challenge : 1;
            if (fixed[key]) return fixed[key];
            const stage = { ...baseline, currentChallenge: { ascension: 0,
                transcension: challenge <= 5 ? challenge : 0, reincarnation: challenge > 5 ? challenge : 0 } };
            return fixed[key] = calculateState(api.createCalculationSnapshot(stage), stage);
        });
        return { stats: states.map(s => s.production), speedLog10: states.map(s => s.globalSpeedLog10),
            taxes: states.map(s => s.taxExponent) };
    };
    let scan: ReturnType<typeof buildScan> | undefined;
    const scanInputs = () => scan ??= buildScan();
    const shardLog = shards.plus(1).log10();
    const c10TaxFactor = Math.log(1 + shardLog) / 300;
    const payoutState = { ...baseline, challengecompletions: [...baseline.challengecompletions] };
    const snapshotAPI = api.createCalculationSnapshot(payoutState);
    const hasOcteractCookie = target === 'octeracts' && (data.cubeUpgrades[70] ?? 0) > 0;
    const hasDivinePack = target === 'octeracts' && api.goldenQuark.actualGQUpgradeTotalLevels('divinePack') > 0;
    const freeCrystalProducers = CRYSTAL_AUTOBUY_MILESTONES.map(milestone => api.getLevelMilestone(milestone));
    const freeBuildings = hasFreeBuildings(api);
    const startingCompletions = [0, 0, 0, 0, 0, 0, +(data.highestSingularityCount >= 4), +(data.highestSingularityCount >= 7),
        +(data.highestSingularityCount >= 10) + 4 * +(data.highestSingularityCount >= 15), +(data.highestSingularityCount >= 20), 0];
    const startingTotal = startingCompletions.reduce((total, n) => total + n, 0);
    const taxmanOmega = data.singularityChallenges.taxmanLastStand.enabled
        && data.singularityChallenges.taxmanLastStand.completions >= 8;
    const omegaTaxBase = 400 * (1 + data.challengecompletions[13] / 6);
    const observed = data.challengecompletions[10] === caps[10] && caps[10] > 0
        ? { level: api.corruption.getAscensionCorruptionLevel(),
            completions: corruptionCompletionCeilings(caps, startingCompletions)
                .map((ceiling, i) => Math.min(ceiling, data.challengecompletions[i] ?? 0)) }
        : undefined;
    const createRun = (level: number, detailed: boolean) => createCorruptionProductionRun({
        data, freeBuildings, stats: detailed ? [] : scanInputs().stats, speedLog10: detailed ? [] : scanInputs().speedLog10,
        freeCrystalProducers,
        growth: detailed ? createCorruptionGrowth(api, data, level, calculateState, onGrowth, true, observeOfferings) : undefined,
        constructionPenalty: api.corruption.getCorruptionEffectNumber(level, 'construction'),
        viscosity: api.corruption.getCorruptionEffectNumber(level, 'viscosity'),
        recession: api.corruption.getCorruptionEffectNumber(level, 'recession'),
        tax: (challenge, completions, upgrades, baseTax) => Math.max(1e-300,
            (baseTax ?? scanInputs().taxes[challenge]) * (completions[6] > 0 ? 0.965 ** completions[6] / 1.075 : 1)
            * (challenge === 6 ? (1 + completions[6] / 25) ** 2 : 1)
            * Math.exp(-c10TaxFactor * completions[10] * (upgrades[125] ?? 0))
            * (upgrades[121] ? 0.5 : 1)
            * (taxmanOmega ? omegaTaxBase * 1.05 ** Math.max(0, completions.reduce((total, n) => total + n, 0) - startingTotal) : 1)
            * (data.achievements[AchievementId.Challenge6Tier6]
                ? 0.9925 ** completions.slice(6, 11).reduce((a, b) => a + b, 0) : 1)),
    });
    return {
        maxLevel: corruptionMaxLevel(data), caps,
        c10Reduction: 1e8 * [140, 155, 170, 185].reduce((sum, i) => sum + data.researches[i], 0)
            + api.quarkShop.getShopUpgradeEffects('challengeTome', 'c10RequirementReduction')
            + api.quarkShop.getShopUpgradeEffects('challengeTome2', 'c10RequirementReduction'),
        c9c10Scaling: 1 + api.quarkShop.getShopUpgradeEffects('challengeTome', 'c9c10ScalingReduction')
            + api.quarkShop.getShopUpgradeEffects('challengeTome2', 'c9c10ScalingReduction'),
        reincarnationReduction: api.calculateChallenge15Reward('reincarnationChallengeReduction'),
        transcensionReduction: api.calculateChallenge15Reward('transcendChallengeReduction'),
        hyperchallenge: level => api.corruption.getCorruptionEffectNumber(level, 'hyperchallenge'),
        startingCompletions,
        completionsPerTick,
        singleCompletionPerTick: taxmanOmega,
        resetOnCompletion: !instantChallenge,
        autoTranscension: [71,72,73,74,75].map(i=>data.researches[i]>0),
        retainTranscensionCompletions: instantChallenge,
        observed,
        createProductionRun: level => createRun(level, false),
        createDetailedProductionRun: level => createRun(level, true),
        rewardLog10: (level, completions) => {
            for (let i = 1; i <= 10; i++) payoutState.challengecompletions[i] = completions[i];
            payoutState.corruptions = { ...data.corruptions, used: level, next: level, ascensionLevel: level };
            snapshotAPI.clearCache();
            const effective = api.corruption.getEffectiveCorruptionLevel(level);
            if (!canEarnCorruptionTarget(api, data, target, level)) return -Infinity;
            const bankAndRate = Math.log10(snapshotAPI.calculateCubeBank() as number)
                + Math.log10(api.corruption.getCorruptionCubeRate(target, effective));
            const tau = api.goldenQuark.getGQUpgradeEffect('platonicTau', 'tauPower');
            if (target === 'octeracts') {
                // Vanilla Octeract income uses the active level for Cookie Upgrade 20 and Divine Pack.
                const cookie = hasOcteractCookie ? Math.log10(1 + 0.2 * effective) : 0;
                const divinePack = hasDivinePack ? Math.log10(1.3) * Math.min(10, Math.max(0, effective - 35)) : 0;
                return (bankAndRate + cookie + divinePack) * tau;
            }
            const platonicIndex = { cubes: 1, tesseracts: 2, hypercubes: 3, platonics: 4, hepteracts: 0 }[target];
            const platonicBonus = platonicIndex ? 1 + 0.01 * platonicIndex * effective * data.platonicUpgrades[platonicIndex] : 1;
            const tesseractBonus = target === 'tesseracts' ? 1 + 0.05 * (data.cubeUpgrades[38] ?? 0) * Math.min(20, effective) : 1;
            return (bankAndRate
                + Math.log10(platonicBonus) + Math.log10(tesseractBonus)
                + Math.log10(1.01) * data.platonicUpgrades[15] * completions[9]) * tau;
        },
    };
}
