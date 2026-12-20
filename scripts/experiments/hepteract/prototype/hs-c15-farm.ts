import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { AchievementId } from '../../hs-core/gds/hs-gamedata-api-achievement';
import { buildCorruptionPredictionModel, corruptionChallengeCaps, corruptionMaxLevel, assertCorruptionPredictionMode } from './hs-corruption-prediction-model';
import { scanCorruptionAdaptively } from './hs-corruption-adaptive-scan';
import { corruptionCompletionCeilings, predictCorruptionLevel, validateCorruptionModel,
    shortlistCorruptionLevels, refineCorruptionWinner, type CorruptionPredictionModel } from './hs-corruption-prediction';
import { parseGameDataDecimal, getRuneEXP } from '../../hs-core/gds/hs-gamedata-utils';
import { AntUpgrades } from '../../../types/data-types/hs-gamedata-api-types';
import { EventBuffType } from '../../../types/data-types/hs-event-data';
import type { GameData } from '../../../types/data-types/hs-player-savedata';

// Synergism 4.4.2 Statistics.allCubeStatsProduct. The timer belongs to the
// outgoing ascension. Only One Mind prices its accumulated time at current speed.
function allCubeFactor(ctx: HSGameDataAPI, data: GameData, counter: number) {
    if (data.singularityChallenges.limitedTime.enabled) throw new Error('Limited Time requires a changing penalty.');
    const time = counter / 10;
    const tokens = Math.min(1e4, ctx.getCampaignData()?.tokens ?? 0);
    const powder = data.overfluxPowder;
    const oct = data.totalWowOcteracts;
    const octeracts = data.singularityChallenges.noOcteracts.enabled ? 1 :
        oct < 1000 ? (1 + .002*oct > 1.00001 ? 1 + .002*oct : 1)
            : 3 * (Math.log10(oct) - 2) ** (2 + ctx.getSingularityChallengeEffect('noOcteracts','octeractPow'));
    const a = data.singularityChallenges.noAmbrosiaUpgrades.enabled ? 0 : data.lifetimeAmbrosia;
    const ambrosia = 1 + Math.min(1.5, Math.floor(a/66)/100)
        + (a >= 1e4 ? Math.min(1.5, Math.floor(a/666)/100) : 0)
        + (a >= 1e5 ? Math.floor(a/6666)/100 : 0);
    const red = ctx.ambrosia.getRedAmbrosiaUpgradeEffects('redAmbrosiaCube').unlockedRedAmbrosiaCube
        ? 1 + data.lifetimeRedAmbrosia ** (.4 + ctx.ambrosia.getRedAmbrosiaUpgradeEffects('redAmbrosiaCubeImprover').extraExponent) / 100 : 1;
    const event = ctx.getCalculationContext().isEvent;
    const speed = ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') ? ctx.calculateAscensionSpeedMult() : undefined;
    const omega = data.platonicUpgrades[15];
    let factor = (event ? (1 + ctx.calculateEventSourceBuff(EventBuffType.AscensionScore)) ** .4 : 1)
        * (1 + .06 * ctx.getPCoinUpgradeLevel('CUBE_BUFF'))
        * (data.achievements[AchievementId.Challenge12Tier1] ? time : Math.min(1, time))
        * (1 + .01 * Math.min(100,tokens) + Math.log10(Math.max(100,tokens)/100));
    let c15 = 1;
    for (const reward of ['cube1','cube2','cube3','cube4','cube5'] as const) c15 *= ctx.calculateChallenge15Reward(reward);
    factor *= c15;
    factor *= ctx.rune.getRuneEffects('infiniteAscent').cubeMult;
    factor *= 1 + data.platonicUpgrades[10];
    factor *= 1.01 ** (omega * data.challengecompletions[9]);
    factor *= powder > 1e4 ? 1 + Math.log10(powder)**2/16 : 1 + powder/1e4;
    factor *= 1 / ctx.calculateSingularityDebuff('Cubes');
    factor *= ctx.quarkShop.getShopUpgradeEffects('shopPanthema', 'cubeMult');
    for (const name of ['seasonPassY','seasonPassZ','seasonPassInfinity'] as const)
        factor *= ctx.quarkShop.getShopUpgradeEffects(name,'globalCubeMult');
    factor *= ctx.quarkShop.getShopUpgradeEffects('shopCashGrabUltra','cubesMult');
    factor *= ctx.quarkShop.getShopUpgradeEffects('shopEXUltra','cubeMult');
    // These six cube effects have no GDS effect handlers. Use its adjusted levels.
    factor *= 1 + 4 * ctx.goldenQuark.actualGQUpgradeTotalLevels('starterPack');
    factor *= 1 + .006 * ctx.goldenQuark.actualGQUpgradeTotalLevels('singCubes1');
    factor *= 1 + .08 * ctx.goldenQuark.actualGQUpgradeTotalLevels('singCubes2');
    factor *= 1 + .04 * ctx.goldenQuark.actualGQUpgradeTotalLevels('singCubes3');
    for (const name of ['singCitadel','singCitadel2'] as const) {
        const n = ctx.goldenQuark.actualGQUpgradeTotalLevels(name);
        factor *= (1 + .02*n) * (1 + Math.floor(n/10)/100);
    }
    factor *= ctx.goldenQuark.getGQUpgradeEffect('platonicDelta','cubeMult');
    factor *= 1 + .25 * Number(event) * (data.cubeUpgrades[58] ?? 0);
    factor *= 1 + (data.cubeUpgrades[66] ?? 0) * (1 - omega);
    factor *= octeracts;
    factor *= ctx.getSingularityChallengeEffect('noSingularityUpgrades','cubes');
    factor *= ambrosia;
    for (const name of ['ambrosiaTutorial','ambrosiaCubes1','ambrosiaLuckCube1','ambrosiaQuarkCube1','ambrosiaCubes2'] as const)
        factor *= ctx.ambrosia.getAmbrosiaUpgradeEffects(name).cubes;
    factor *= ctx.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaHyperflux').hyperFlux;
    factor *= ctx.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaCubes3').cubes;
    factor *= ctx.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaCubes4').cubes;
    factor *= ctx.ambrosia.getRedAmbrosiaUpgradeEffects('tutorial').cubeMult;
    factor *= red;
    if (speed !== undefined) factor *= speed ** (1 + (speed >= 1
        ? ctx.purple.getPurpleAmbrosiaUpgradeEffects('aquarius','infiniteTranscriptionExponent') : 0)) / 1e6;
    return Math.min(1e300, factor);
}

export function farmPayout(api: HSGameDataAPI, data: GameData) {
    if (!(data.challengecompletions[10] > 0)) return 0;
    const ctx = api.createCalculationSnapshot(data);
    ctx._updateGameData(data);
    if (!ctx.corruption.isCorruptionCubeUnlocked(ctx.corruption.getAscensionCorruptionLevel(), 'hepteracts')) return 0;
    const level = ctx.calculateSynergismLevel();
    const levelBonus = level >= 170 ? (1 + (level - 150)/20) * 1.07 ** (Math.floor(level/10) - 15) : 1;
    const achievements = (1 + .1 * Number(data.achievements[AchievementId.AscensionScoreTier13] ?? 0))
        * (1 + Number(data.achievements[AchievementId.ConstantTier11] ?? 0)
            * Math.min(1, parseGameDataDecimal(data.ascendShards).plus(1).log10()/1e6));
    const gross = Math.min(1e300, (ctx.calculateCubeGainBase(true,'hepteracts') as number)
        * allCubeFactor(ctx,data,data.ascensionCounter)
        * levelBonus * achievements * ctx.quarkShop.getShopUpgradeEffects('seasonPass3','wowHepteractMult')
        * ctx.talisman.getTalismanEffects('wowSquare').oddDimBonus);
    const result = Math.floor(Math.min(1e300, gross > 1 ? gross ** ctx.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower') : gross));
    if (!Number.isFinite(result) || result < 0) throw new Error('Invalid farm payout.');
    return result;
}

// Statistics.ascensionCountMultStatsProduct. Crossing a power of ten
// changes the next run's ascension speed. The count is paid only once.
export function outgoingCount(ctx: HSGameDataAPI, data: GameData) {
    if (!data.challengecompletions[10]) return 0;
    const time = data.ascensionCounter;
    const a = (key: AchievementId) => Number(data.achievements[key] ?? 0);
    const add = (time > 10 ? 100*a(AchievementId.AscensionCountTier6)
        + 2*data.ascensionCounterReal*a(AchievementId.AscensionCountTier7) : 0)
        + 2*time*(a(AchievementId.Challenge11Tier6) + a(AchievementId.Challenge12Tier6)
            + a(AchievementId.Challenge13Tier6) + a(AchievementId.Challenge14Tier6));
    const mult = (1 + .8*a(AchievementId.AscensionCountTier5)*ctx.corruption.getAscensionEffectiveCorruptionLevel())
        * (1 + .1*a(AchievementId.AscensionCountTier8)) * (1 + .1*a(AchievementId.AscensionCountTier9))
        * (1 + a(AchievementId.ReincarnationCountTier9)*Math.min(.25,.25*time/1e6));
    const gq = ctx.goldenQuark.actualGQUpgradeTotalLevels('ascensions');
    const oct = (key: 'octeractAscensions' | 'octeractAscensions2') => {
        const n = ctx.octeract.actualOcteractUpgradeTotalLevels(key);
        return (1 + n/100)*(1 + 2*Math.floor(n/10)/100);
    };
    const panthema = 1 + .01*ctx.quarkShop.getShopLevel('shopPanthema')
        * ctx.quarkShop.getShopLevel('shopResetUpgradesImprover')
        * ctx.quarkShop.getShopUpgradeEffects('shopPanthema','infinityMetaBoost');
    return Math.min(1e300, (1+add)*mult*ctx.calculateChallenge15Reward('ascensions')
        * (data.platonicUpgrades[15] > 0 ? 2 : 1)
        * (1 + data.platonicUpgrades[16]*.02*(1 + Math.min(1,data.overfluxPowder/1e5)))
        * (1 + data.singularityCount/10)*(1 + 2*gq/100)*(1 + Math.floor(gq/10)/100)
        * oct('octeractAscensions')*oct('octeractAscensions2')*panthema
        * (ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') ? ctx.calculateAscensionSpeedMult()/1e6 : 1));
}

// Three short visits per challenge, then divide the remaining active time evenly.
// The settled model stops after 219 s. Later gains assume constant speed and stats.
function farmVisits(seconds: number) {
    return [.5,.5,.5,(Math.min(seconds,219)-19)/10];
}

async function chooseLevel(model: CorruptionPredictionModel, visits: number[]) {
    const caps = corruptionCompletionCeilings(model.caps,model.startingCompletions);
    const bounds = Array.from({length:model.maxLevel+1},(_,level)=>model.rewardLog10(level,caps));
    const score = (levels: number[], detailed = false) => levels.map(level =>
        predictCorruptionLevel(model,level,1,detailed,visits));
    const ranked = await scanCorruptionAdaptively(model.maxLevel,bounds,undefined,async levels=>score(levels));
    if (!ranked.length) throw new Error('No corruption level yields hepteracts.');
    const shortlist = shortlistCorruptionLevels(ranked,model.maxLevel);
    const search = refineCorruptionWinner(shortlist,score(shortlist,true),ranked[0],model.maxLevel,level=>bounds[level]);
    let step = search.next();
    while (!step.done) step = search.next(score(step.value,true));
    return step.value.level;
}

/** Forecast one new ordinary ascension. Never credit the outgoing payout or
 * assume its challenge counts can be reproduced within the new time budget. */
export async function forecastFarm(api: HSGameDataAPI, data: GameData, seconds: number, requestedLevel?: number) {
    if (!Number.isFinite(seconds) || seconds < 60) throw new Error('Use at least 60 seconds for an ordinary farm.');
    assertCorruptionPredictionMode(data);
    if (data.insideSingularityChallenge) throw new Error('Exalt farming is not modelled.');
    const ctx = api.createCalculationSnapshot(data);
    ctx._updateGameData(data);
    if (requestedLevel !== undefined && (!Number.isInteger(requestedLevel) || requestedLevel < 0
        || requestedLevel > corruptionMaxLevel(data))) throw new Error('Invalid corruption level.');
    const shards = parseGameDataDecimal(data.ascendShards);
    const lostPrecision = shards.mantissa === 1 && shards.exponent === 9e15;
    let state: GameData;
    let mode: 'repeat-capped' | 'simulation';
    if (lostPrecision) {
        // A serialized Infinity cannot support an extrapolation to a harder level.
        const caps = corruptionChallengeCaps(ctx,data);
        if (!ctx.rune.getRuneLevelFromEXP('antiquities',getRuneEXP(data,'antiquities'))
            || requestedLevel !== ctx.corruption.getAscensionCorruptionLevel()
            || requestedLevel !== data.corruptions.used
            || caps.some((cap,i) => i && data.challengecompletions[i] < cap))
            throw new Error('Missing shard precision. Only a repeat of a capped post-AOAG level can be quoted.');
        const clock = ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') ? 1e6 : ctx.calculateAscensionSpeedMult();
        state = {...data,ascensionCounter:seconds*clock};
        mode = 'repeat-capped';
    } else {
        const visits = farmVisits(seconds);
        let capture = false;
        let end: GameData | undefined;
        const model = buildCorruptionPredictionModel(ctx,data,'hepteracts',undefined,s=>{if (capture) end=s;});
        model.observed = undefined;
        validateCorruptionModel(model);
        const level = requestedLevel ?? await chooseLevel(model,visits);
        // Replay the selected candidate, since the search can finish on a different level.
        capture = true;
        const result = predictCorruptionLevel(model,level,1,true,visits);
        if (!end || end.corruptions.used !== level) throw new Error('Missing projected farming state.');
        state = {...end, currentChallenge:{ascension:0,transcension:0,reincarnation:0},
            challengecompletions:[...result.completions.slice(0,11),...data.challengecompletions.slice(11)],
            ascensionCounter:end.ascensionCounter * Math.max(1,seconds/219)};
        mode = 'simulation';
    }
    // C10 credits every level up to the one in use. Recompute the derived
    // token total on a private snapshot, including the first-ever clear bonus.
    if (!state.corruptions.tokenCompletions) throw new Error('Missing campaign progress.');
    const tokenCompletions = [...state.corruptions.tokenCompletions];
    for (let i=1; i<=state.corruptions.used; i++) {
        tokenCompletions[i] = Math.max(tokenCompletions[i] ?? 0,state.challengecompletions[10]);
    }
    state = {...state,corruptions:{...state.corruptions,tokenCompletions},
        ascensionCount:data.ascensionCount + outgoingCount(ctx,data)};
    // A repeat quote has no production run. Only here approximate what
    // minimum-cooldown sacrifices leave for the Ascension Score upgrade.
    if (mode === 'repeat-capped' && immediateSacrifices(data)) {
        state = {...state, ants:{...state.ants,upgrades:{...state.ants.upgrades,[AntUpgrades.AscensionScore]:0}}};
    }
    const payout = farmPayout(ctx,state);
    return {mode,level:state.corruptions.used,seconds,payout,rate:payout/seconds,
        completions:state.challengecompletions.slice(1,11),counter:state.ascensionCounter};
}

function immediateSacrifices(data: GameData) {
    const ant = data.ants.toggles;
    return ant.autoSacrificeEnabled && ant.autoSacrificeMode === 1 && ant.autoSacrificeThreshold === 0
        && !ant.onlySacrificeMaxRebornELO && data.highestSingularityCount >= 20;
}

type Farm = Awaited<ReturnType<typeof forecastFarm>>;

// Do not trade away a challenge completion on a fragile prediction. Two percent
// is an advisory margin for this experiment, not a bound on the simulator error.
export function sacrificeWarning(on: Farm, off: Farm) {
    if (on.level !== off.level || on.seconds !== off.seconds || !(on.payout > 0)
        || off.payout <= 1.02*on.payout || off.completions.some((n,i)=>n < on.completions[i])) return;
    return 'Turn off 0-second auto-sacrifice for this farm. Letting ants build up should earn more hepteracts.';
}

/** Keep the recommendation separate from the forecast. Never silently credit
 * the player with the proposed improvement or change a save setting. */
export async function adviseFarm(api: HSGameDataAPI, data: GameData, seconds: number, level?: number) {
    const currentPayout = farmPayout(api,data);
    const farm = await forecastFarm(api,data,seconds,level);
    const result = {currentPayout, farm};
    if (!immediateSacrifices(data) || !farm.payout || !data.ants.toggles.autobuyUpgrades) return result;
    const off = {...data,ants:{...data.ants,toggles:{...data.ants.toggles,autoSacrificeEnabled:false}}};
    const withoutSacrifices = await forecastFarm(api,off,seconds,farm.level);
    const warning = sacrificeWarning(farm,withoutSacrifices);
    return {...result,withoutSacrifices,warning};
}
