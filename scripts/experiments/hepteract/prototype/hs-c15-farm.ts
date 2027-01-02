import { barClockRate, farmingMode } from '../hs-hepteracts/hs-hepteract-exalt.cjs';
import { limitedTimeClock } from '../../hs-core/gds/hs-limited-time.cjs';
import { smartCubeCount } from '../hs-hepteracts/hs-cube-reserve';
export { cubeDigitGain } from '../hs-hepteracts/hs-cube-reserve';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { ANT_TIMER_WARNING, checkAntTimer, manualAntSettings, manualAntsWorthwhile, retryAntTiming } from './hs-corruption-sacrifices';
import { fortify, resetPushTalismans } from './hs-c15-talismans';
import { recoveredResearch } from './hs-corruption-research';
export { recoveredResearch };
import { AchievementId } from '../../hs-core/gds/hs-gamedata-api-achievement';
import { buildCorruptionPredictionModel, corruptionChallengeCaps, corruptionMaxLevel, assertCorruptionPredictionMode } from './hs-corruption-prediction-model';
import { scanCorruptionAdaptively } from './hs-corruption-adaptive-scan';
import { corruptionCompletionCeilings, predictCorruptionLevel, validateCorruptionModel,
    shortlistCorruptionLevels, refineCorruptionWinner, type CorruptionPredictionModel } from './hs-corruption-prediction';
import { heaterCoinRunePurchasedLevel } from '../hs-heater/hs-heater-coins';
import { parseGameDataDecimal, getRuneEXP, getSpiritEXP, getBlessingEXP } from '../../hs-core/gds/hs-gamedata-utils';
import { AntUpgrades } from '../../../types/data-types/hs-gamedata-api-types';
import { EventBuffType } from '../../../types/data-types/hs-event-data';
import type { GameData } from '../../../types/data-types/hs-player-savedata';

// Reset.ts and Hepteracts.ts grant the same immediate Powder per Orb.
// Conversion of held Orbs at the next daily reset is a separate event.
export function conversionPerOrb(ctx: HSGameDataAPI, data: GameData) {
    const achievement = (key: AchievementId) => 1 + .05 * Number(data.achievements[key] ?? 0);
    const conversion = .01 * achievement(AchievementId.AscensionScoreTier11)
        * achievement(AchievementId.AscensionScoreTier12) * ctx.calculateChallenge15Reward('powder')
        * ctx.quarkShop.getShopUpgradeEffects('powderEX','orbToPowderConversionMult')
        * (1 + .01 * data.platonicUpgrades[16]) * (1 + ctx.calculateEventSourceBuff(EventBuffType.PowderConversion));
    return Math.min(1e300,conversion);
}

export function immediatePowder(ctx: HSGameDataAPI, data: GameData) {
    return ctx.quarkShop.getShopUpgradeEffects('powderAuto','automaticPowderFraction') * conversionPerOrb(ctx,data);
}

// Synergism 4.4.2 Statistics.allCubeStatsProduct. The timer belongs to the
// outgoing ascension. Only One Mind prices its accumulated time at current speed.
function allCubeFactor(ctx: HSGameDataAPI, data: GameData, counter: number) {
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
    if (event) factor *= 1 + ctx.calculateEventSourceBuff(EventBuffType.Cubes);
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
    // Statistics.allCubeStatsProduct applies the timer to the entire payout before Tau.
    const deadline = limitedTimeClock(data);
    if (deadline && deadline.remaining < 0) factor *= deadline.divisor ** deadline.remaining;
    if (speed !== undefined) factor *= speed ** (1 + (speed >= 1
        ? ctx.purple.getPurpleAmbrosiaUpgradeEffects('aquarius','infiniteTranscriptionExponent') : 0)) / 1e6;
    return Math.min(1e300, factor);
}

// The four other currencies claimed alongside hepteracts. Each uses the
// outgoing run's timer, shared cube multiplier and its own Tau application.
export function cubePayouts(ctx: HSGameDataAPI, s: GameData, collection = 1) {
    const zero = {wowCubes:0,wowTesseracts:0,wowHypercubes:0,wowPlatonicCubes:0};
    if (!s.challengecompletions[10]) return zero;
    ctx._updateGameData(s);
    const level = ctx.calculateSynergismLevel();
    const effective = ctx.corruption.getAscensionEffectiveCorruptionLevel();
    const actual = ctx.corruption.getAscensionCorruptionLevel();
    const common = allCubeFactor(ctx,s,s.ascensionCounter) * collection;
    const tau = ctx.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower');
    const a = (i: AchievementId) => Number(s.achievements[i] ?? 0);
    const b = s.platonicBlessings;
    const square = ctx.talisman.getTalismanEffects('wowSquare');
    const r = s.researches, u = s.cubeUpgrades.map(n=>n??0);
    const shardLog = parseGameDataDecimal(s.ascendShards).plus(1).log10();
    const shards = 1 + .01*shardLog/Math.log10(4)*Math.min(1,s.constantUpgrades[10] ?? 0);
    const capped = Math.min(1,shardLog/1e5);
    const tier6 = 1+249*a(AchievementId.ConstantTier6)*capped;
    const shop = ctx.quarkShop;
    const payout = (type: 'cubes'|'tesseracts'|'hypercubes'|'platonics', index:number,
        threshold:number, offset:number, statue:number, factors:number) => {
        if (!ctx.corruption.isCorruptionCubeUnlocked(actual,type)) return 0;
        const levelBonus = level>=threshold ? (1+(level-offset)/20)*1.07**(Math.floor(level/10)-offset/10) : 1;
        const x = b[type]/(type==='platonics'?8e4:4e6);
        const gross = Math.min(1e300,(ctx.calculateCubeGainBase(true,type) as number)*common*levelBonus
            * (1+statue*(x<1?x:x**.2)) * (1+.01*index*effective*s.platonicUpgrades[index])*factors);
        const result = Math.floor(Math.min(1e300,gross>1?gross**tau:gross));
        if (!(result>=0)) throw new Error('Invalid '+type+' payout');
        return result;
    };
    const rune = 'duplication';
    const spirit = heaterCoinRunePurchasedLevel(getSpiritEXP(s,rune),1e52,2)
        * heaterCoinRunePurchasedLevel(getBlessingEXP(s,rune),1e7,4)
        * (ctx.rune.getRuneLevelFromEXP(rune,getRuneEXP(s,rune))+ctx.rune.getRuneFreeLevels(rune))
        * (1+.08*r[164]) * (s.currentChallenge.ascension && r[165]?2:1)
        * (1+.15*parseGameDataDecimal(s.legendaryFragments).plus(1).log10()*r[189])
        * (1+.02*r[194])*ctx.calculateChallenge15Reward('spiritBonus')
        * (s.currentChallenge.ascension===15?ctx.corruption.getChallenge15CorruptionEffect('spirit'):1);
    const research = (1+r[119]/1000)*(1+r[120]/200)*(1+r[137]/100)*(1+.009*r[152])*(1+.008*r[167])
        * (1+.007*r[182])*(1+r[192]*ctx.antUpgrade.calculateTrueAntLevel(AntUpgrades.Mortuus)/500)
        * (1+.006*r[197])*(1+.00004*r[200]);
    const digits = s.wowAbyssals<1?0:Math.floor(Math.log10(s.wowAbyssals))+1;
    return {
        wowCubes:payout('cubes',1,70,60,2,(1+2*a(AchievementId.AscensionCountTier7)*Math.min(1,s.ascensionCount/5e8))
            * (1+a(AchievementId.ConstantTier4)*(Math.floor(shardLog)+1)/400)*tier6*(1+.1*a(AchievementId.AscensionScoreTier9))
            * shop.getShopUpgradeEffects('seasonPass','wowCubeMult')*square.oddDimBonus*research
            * ctx.antUpgrade.getAntUpgradeEffectValue(AntUpgrades.WowCubes,'wowCubes')
            * (1+.04*u[1])*(1+.04*u[11])*(1+.4*u[30])*shards*(1+spirit/77777700)
            * 1.01**(Math.min(5,ctx.rune.getRuneEffectiveLevel('antiquities'))*s.singularityCount)
            * (1+(1.03**digits-1)*u[63])),
        wowTesseracts:payout('tesseracts',2,90,80,1.5,tier6*(1+.1*a(AchievementId.AscensionScoreTier10))
            * shop.getShopUpgradeEffects('seasonPass','wowTesseractMult')*square.evenDimBonus*shards
            * (1+.4*u[30])*(1+u[38]*Math.min(20,effective)/20)),
        wowHypercubes:payout('hypercubes',3,110,100,1,(1+.1*a(AchievementId.AscensionScoreTier8))
            * shop.getShopUpgradeEffects('seasonPass2','wowHypercubeMult')*square.oddDimBonus
            * (1+.0006*ctx.calculateHepteractEffective('hyperrealism'))),
        wowPlatonicCubes:payout('platonics',4,140,120,1,(1+19*a(AchievementId.ConstantTier7)*capped)
            * (1+2*a(AchievementId.Challenge14Tier6)*Math.min(1,s.ascensionCount/2.674e9))
            * (1+.1*a(AchievementId.AscensionScoreTier11))*shop.getShopUpgradeEffects('seasonPass2','wowPlatonicMult')
            * square.evenDimBonus)
    };
}

type Rewards = ReturnType<typeof cubePayouts>;
const weights = {accelerator:4,multiplier:4,offering:2,runeExp:2,obtainium:2,antSpeed:2,antSacrifice:1,
    antELO:1,talismanBonus:1,globalSpeed:1};
const platonicWeights = {cubes:13200,tesseracts:13200,hypercubes:13200,platonics:396,
    hypercubeBonus:1,taxes:1,scoreBonus:1,globalSpeed:1};

// Reset.ts runs auto-opening even when the reset pays nothing. Use expected
// drops for the random remainder. Free openings never debit the lower tier.
export function settleCubes(s: GameData, rewards?: Rewards, auto = true, manage = false, digitGain = 0) {
    const next = {...s,wowCubes:Number(s.wowCubes),wowTesseracts:Number(s.wowTesseracts),
        wowHypercubes:Number(s.wowHypercubes),wowPlatonicCubes:Number(s.wowPlatonicCubes)};
    const opened = {wowCubes:0,wowTesseracts:0,wowHypercubes:0,wowPlatonicCubes:0};
    const active = auto && s.highestSingularityCount>=10;
    const take = (key:keyof Rewards,enabled:boolean,pct:number) => {
        const available = Math.min(1e300,Number(s[key])+(rewards?.[key]??0));
        const count = active && manage ? smartCubeCount(key, available, s, digitGain)
            : active && enabled && pct>0 ? Math.min(available,Math.floor(available*pct/100)) : 0;
        next[key]=available-count;
        opened[key]=count;
        return count;
    };
    const c=s.challengecompletions;
    const cubes=take('wowCubes',s.autoOpenCubes,s.openCubes);
    const tess=take('wowTesseracts',s.autoOpenTesseracts && c[11]>0 &&
        (!s.tesseractAutoBuyerToggle || s.resetToggleModes.ascension===1),s.openTesseracts);
    const hyper=take('wowHypercubes',s.autoOpenHypercubes && c[13]>0,s.openHypercubes);
    const plat=take('wowPlatonicCubes',s.autoOpenPlatonicsCubes && c[14]>0,s.openPlatonicsCubes);
    const r=s.researches, u=s.cubeUpgrades;
    const add=(key:'cubeBlessings'|'tesseractBlessings'|'hypercubeBlessings',n:number)=>{
        if (!n) return;
        const b=next[key]={...next[key]};
        for (const k of Object.keys(weights) as (keyof typeof weights)[]) b[k]+=weights[k]*(n/20);
    };
    const openCubes=(n:number)=>{
        if (!n) return;
        const old=Object.values(next.cubeBlessings).reduce((a,b)=>a+b,0);
        let base=Math.min(Math.max(0,1e300-old),Math.floor(n*(1+r[138]/1000)*(1+.8*r[168]/1000)*(1+.6*r[198]/1000)));
        const taxman=s.singularityChallenges?.taxmanLastStand;
        if (taxman?.enabled && taxman.completions>=5) base/=(1+Math.log(1+old+base))**3;
        // The game awards bonuses for complete groups only. A fractional
        // EX9 remainder still gets one last random draw.
        add('cubeBlessings',Math.ceil(base)+Math.floor(base/20)*[13,23,33].filter(i=>u[i]===1).length);
    };
    const openTess=(n:number)=>{
        add('tesseractBlessings',n);
        if (r[153]) openCubes(Math.floor(12*n*r[153]));
    };
    const openHyper=(n:number)=>{
        add('hypercubeBlessings',n);
        if (r[183]) openTess(Math.floor(100*n*r[183]));
    };
    openCubes(cubes);
    openTess(tess);
    openHyper(hyper);
    if (plat) {
        const b=next.platonicBlessings={...s.platonicBlessings};
        for (const k of Object.keys(platonicWeights) as (keyof typeof platonicWeights)[]) {
            const w=platonicWeights[k];
            b[k]+=(w===1 && u[64]?2:1)*w*(plat/40000);
        }
        if (s.achievements[AchievementId.ConstantTier12])
            openHyper(Math.floor(plat*Math.min(1,parseGameDataDecimal(s.ascendShards).plus(1).log10()/1e6)));
    }
    return {next,opened};
}

export function farmPayout(api: HSGameDataAPI, data: GameData, scratch?: HSGameDataAPI) {
    if (!(data.challengecompletions[10] > 0)) return 0;
    const ctx = scratch ?? api.createCalculationSnapshot(data);
    ctx._updateGameData(data);
    return snapshotPayout(ctx, data.ascensionCounter);
}

// Farm pricing has already loaded this private snapshot to calculate
// speed. The resulting timer enters the payout through allCubeFactor.
export function snapshotPayout(ctx: HSGameDataAPI, counter: number) {
    const data = ctx.getGameData();
    if (!data || !(data.challengecompletions[10] > 0)) return 0;
    if (!ctx.corruption.isCorruptionCubeUnlocked(ctx.corruption.getAscensionCorruptionLevel(), 'hepteracts')) return 0;
    const level = ctx.calculateSynergismLevel();
    const levelBonus = level >= 170 ? (1 + (level - 150)/20) * 1.07 ** (Math.floor(level/10) - 15) : 1;
    const achievements = (1 + .1 * Number(data.achievements[AchievementId.AscensionScoreTier13] ?? 0))
        * (1 + Number(data.achievements[AchievementId.ConstantTier11] ?? 0)
            * Math.min(1, parseGameDataDecimal(data.ascendShards).plus(1).log10()/1e6));
    const gross = Math.min(1e300, (ctx.calculateCubeGainBase(true,'hepteracts') as number)
        * allCubeFactor(ctx,data,counter)
        * levelBonus * achievements * ctx.quarkShop.getShopUpgradeEffects('seasonPass3','wowHepteractMult')
        * ctx.talisman.getTalismanEffects('wowSquare').oddDimBonus);
    const result = Math.floor(Math.min(1e300, gross > 1 ? gross ** ctx.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower') : gross));
    if (!Number.isFinite(result) || result < 0) throw new Error('Invalid farm payout.');
    return result;
}

// Statistics.ascensionCountMultStatsProduct. Crossing a power of ten
// changes the next run's ascension speed. The count is paid only once.
export function outgoingCount(ctx: HSGameDataAPI, data: GameData, countFactor = 1) {
    if (!data.challengecompletions[10]) return 0;
    if (data.singularityChallenges.limitedAscensions.enabled) return 1;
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
        * (ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') ? ctx.calculateAscensionSpeedMult()*countFactor/1e6 : 1));
}

// Campaign.ts credits the outgoing C10 count at every cleared level.
export function creditedCorruptions(data: GameData, level: number) {
    if (!data.corruptions.tokenCompletions) throw new Error('Missing campaign progress.');
    const tokenCompletions = [...data.corruptions.tokenCompletions];
    for (let i=1; i<=level; i++) {
        tokenCompletions[i] = Math.max(tokenCompletions[i] ?? 0,data.challengecompletions[10]);
    }
    return {...data.corruptions,tokenCompletions};
}

// Three short visits per challenge, then up to 20 seconds each.
// An explicit extra C9 visit budget is part of the measured clock.
export const SETTLED_FARM_SECONDS = 219;
function farmVisits(seconds: number) {
    return [.5,.5,.5,(Math.min(seconds,SETTLED_FARM_SECONDS)-19)/10];
}

type FarmResult = ReturnType<typeof predictCorruptionLevel>;
type FarmRun = { result: FarmResult; end: GameData };
type FarmBatch = (data: GameData, levels: number[], detailed: boolean) => Promise<{ result: FarmResult; end?: GameData }[]>;

// One independent growth state per detailed run. The search often ends
// on a losing neighbour, so keep each result paired with its own farm.
export function createFarmSweep(api: HSGameDataAPI, data: GameData, seconds: number, manualSacrifices?: boolean, extraC9 = 0) {
    const visits = farmVisits(seconds);
    let current: GameData | undefined;
    const model = buildCorruptionPredictionModel(api,data,'hepteracts',undefined,s=>{current=s;});
    // C15 completions cannot establish a floor for ordinary farming.
    model.observed = undefined;
    model.manualSacrifices = manualSacrifices;
    validateCorruptionModel(model);
    const run = (basis: CorruptionPredictionModel, level: number, interval: number): FarmRun => {
        current = undefined;
        const result = predictCorruptionLevel(basis,level,1,true,visits,interval,extraC9);
        const end = current as GameData | undefined;
        if (!end || end.corruptions.used !== level) throw new Error('Missing projected farming state.');
        return { result, end };
    };
    let alternate: CorruptionPredictionModel | undefined;
    const simulate = (level: number, interval: number): FarmRun => {
        const first = run(model, level, interval);
        const retry = retryAntTiming(data, first.result.completions[10]);
        if (!retry) return first;
        if (!alternate) {
            alternate = buildCorruptionPredictionModel(api.createCalculationSnapshot(retry), retry, 'hepteracts', undefined,
                state => { current = state; });
            alternate.observed = undefined;
            alternate.manualSacrifices = manualSacrifices;
        }
        const second = run(alternate, level, interval);
        if (!second.result.completions[10]) return first;
        const { end } = second;
        return { result: second.result, end: { ...end, ants: { ...end.ants, toggles: data.ants.toggles } } };
    };
    const batch = (levels: number[], detailed: boolean): {result: FarmResult; end?: GameData}[] => levels.map(level =>
        detailed ? simulate(level,.25) : {result:predictCorruptionLevel(model,level,1,false,visits,.25,extraC9)});
    return {model,simulate,batch};
}

async function chooseLevel(model: CorruptionPredictionModel,
    score: (levels: number[], detailed?: boolean) => Promise<FarmResult[]>) {
    const caps = corruptionCompletionCeilings(model.caps,model.startingCompletions);
    const bounds = Array.from({length:model.maxLevel+1},(_,level)=>model.rewardLog10(level,caps));
    const ranked = await scanCorruptionAdaptively(model.maxLevel,bounds,undefined,score);
    if (!ranked.length) throw new Error('No corruption level yields hepteracts.');
    const shortlist = shortlistCorruptionLevels(ranked,model.maxLevel,undefined);
    const search = refineCorruptionWinner(shortlist,await score(shortlist,true),ranked[0],model.maxLevel,level=>bounds[level]);
    let step = search.next();
    while (!step.done) step = search.next(await score(step.value,true));
    return step.value.level;
}

// Reset.ts preserves both timers on an exit without a C10 clear. Only
// extrapolate the new farming interval when the requested run exceeds 219 s.
export function farmTimers(data: Pick<GameData,'challengecompletions'|'ascensionCounter'|'ascensionCounterReal'|'singularityChallenges'|'singChallengeTimer'>,
    counter: number,seconds: number,awardedSeconds = seconds) {
    const cleared = data.challengecompletions[10]>0;
    return {
        ...(data.singularityChallenges?.limitedTime?.enabled ? {singChallengeTimer:(data.singChallengeTimer ?? 0)+seconds} : {}),
        // A no-C10 reset keeps the red-bar award, but always clears wall time.
        ...(data.singularityChallenges?.barDependence?.enabled ? {ascensionCounterRealReal:seconds} : {}),
        ascensionCounter:counter+(cleared?0:data.ascensionCounter),
        ascensionCounterReal:awardedSeconds+(cleared?0:data.ascensionCounterReal)
    };
}

/** Forecast one new ordinary ascension. Never credit the outgoing payout or
 * assume its challenge counts can be reproduced within the new time budget. */
export async function forecastFarm(api: HSGameDataAPI, data: GameData, seconds: number, requestedLevel?: number,
    options: { manualSacrifices?: boolean; extraC9?: number; onFarm?: (state: GameData) => void; scoreBatch?: FarmBatch } = {}) {
    if (!Number.isFinite(seconds) || seconds < 60) throw new Error('Use at least 60 seconds for an ordinary farm.');
    assertCorruptionPredictionMode(data);
    if (!farmingMode(data)) throw new Error('Use a hepteract farm in an ordinary run or EX1–EX10.');
    const researches = recoveredResearch(data);
    if (researches !== data.researches) data = {...data,researches};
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
        const awarded = seconds * barClockRate(ctx,data);
        state = {...data,...farmTimers(data,awarded*clock,seconds,awarded)};
        mode = 'repeat-capped';
    } else {
        // Pad the final C9 only when explicitly testing a longer rebuild.
        // Extrapolate just the time beyond that sweep. Counting these
        // seconds as idle time as well would inflate the projected income.
        const extraC9 = Math.min(options.extraC9 ?? 0, Math.max(0, seconds - SETTLED_FARM_SECONDS));
        const elapsedFactor = Math.max(1, seconds / (SETTLED_FARM_SECONDS + extraC9));
        const {model,simulate,batch} = createFarmSweep(ctx,data,seconds,options.manualSacrifices,extraC9);
        const detailed = new Map<number,FarmRun>();
        const level = requestedLevel ?? await chooseLevel(model,async (levels,detail=false)=>{
            const runs = options.scoreBatch && levels.length>1
                ? await options.scoreBatch(data,levels,detail) : batch(levels,detail);
            return runs.map(({result,end})=>{
                if (end) detailed.set(result.level,{result,end});
                return result;
            });
        });
        // Maximum-Reborn-ELO sacrifices depend on intermediate ant purchases.
        // Price the selected level on every 50 ms autobuy boundary.
        const toggle = data.ants.toggles;
        const interval = toggle.autoSacrificeEnabled && (toggle.autoSacrificeMode===3
            || toggle.alwaysSacrificeMaxRebornELO || toggle.onlySacrificeMaxRebornELO) ? .05 : .25;
        const { result, end } = (interval===.25 ? detailed.get(level) : undefined) ?? simulate(level,interval);
        state = {...end, currentChallenge:{ascension:0,transcension:0,reincarnation:0},
            challengecompletions:[...result.completions.slice(0,11),...data.challengecompletions.slice(11)],
            ...farmTimers(data,end.ascensionCounter * elapsedFactor,seconds,
                data.singularityChallenges.barDependence.enabled ? end.ascensionCounterReal * elapsedFactor : seconds)};
        mode = 'simulation';
    }
    // C10 credits every level up to the one in use. Recompute the derived
    // token total on a private snapshot, including the first-ever clear bonus.
    state = {...state,corruptions:creditedCorruptions(state,state.corruptions.used),
        ascensionCount:data.ascensionCount + outgoingCount(ctx,data)};
    // A repeat quote has no production run. Only here approximate what
    // minimum-cooldown sacrifices leave for the Ascension Score upgrade.
    if (mode === 'repeat-capped' && immediateSacrifices(data)) {
        state = {...state, ants:{...state.ants,upgrades:{...state.ants.upgrades,[AntUpgrades.AscensionScore]:0}}};
    }
    // A lower-corruption push can afford high talismans that the next
    // ordinary farm cannot recover. Without mythical fragments even
    // unlimited shards stop at level 150. Use the new farm's own budget.
    if (!lostPrecision && !data.autoBuyFragment && !parseGameDataDecimal(state.mythicalFragments).mantissa
        && parseGameDataDecimal(data.talismans.chronos.mythicalFragment).mantissa) {
        state = fortify(ctx,resetPushTalismans(state),true);
    } else if (state.highestSingularityCount===0 || !parseGameDataDecimal(data.talismans.chronos.shard).mantissa) {
        // Recovered ordinary fragments can fund levels unavailable during C15.
        state = fortify(ctx,state,true);
    }
    const payout = farmPayout(ctx,state);
    options.onFarm?.(state);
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
    if (on.level !== off.level || on.seconds !== off.seconds) return;
    const outcome = (farm: Farm) => ({scoreLog10:Math.log10(farm.payout),completions:farm.completions});
    if (manualAntsWorthwhile(outcome(on),outcome(off))) return ANT_TIMER_WARNING;
}

/** Keep the recommendation separate from the forecast. Never silently credit
 * the player with the proposed improvement or change a save setting. */
export async function adviseFarm(api: HSGameDataAPI, data: GameData, seconds: number, level?: number) {
    const currentPayout = farmPayout(api,data);
    const farm = await forecastFarm(api,data,seconds,level);
    const result = {currentPayout, farm};
    if (!checkAntTimer(data) || !farm.payout) return result;
    const manualFarm = await forecastFarm(api,manualAntSettings(data),seconds,farm.level);
    return {...result,manualFarm,warning:sacrificeWarning(farm,manualFarm)};
}
