import { settleConstants } from '../hs-hepteracts/hs-hepteract-constants.cjs';
import { farmingMode } from '../hs-hepteracts/hs-hepteract-exalt.cjs';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { fortify, fortifyLegacyPlayer, resetPushTalismans } from './hs-c15-talismans';
export { resetPushTalismans } from './hs-c15-talismans';
import { getRuneEXP, parseGameDataDecimal } from '../../hs-core/gds/hs-gamedata-utils';
import type { GameData, GameDecimal } from '../../../types/data-types/hs-player-savedata';
import { challengeRequirementLog10 } from './hs-corruption-prediction';
import { buildC15ProductionModel, corruptionChallengeCaps } from './hs-corruption-prediction-model';
import type { C15GameData } from './hs-corruption-production';
import { creditedCorruptions, farmPayout, farmTimers, outgoingCount, recoveredResearch } from './hs-c15-farm';
import { readC15Wallet } from './hs-c15-forges';
import type { ManualControl } from './hs-c15-income';
import { shardFloor } from './hs-c15-settled';

const amount = (mantissa = 0, exponent = 0) => ({mantissa,exponent} as unknown as GameDecimal);
const challengeOrder = [10,9,8,7,6,1,2,3,4,5];
const withoutC10 = challengeOrder.filter(id => id !== 10);

// Construct the lower-layer starting balances on a fresh ascension. Use
// already recovered research as the estimate for the automated rebuild.
function enter(api: HSGameDataAPI, start: GameData, payout: number) {
    const s = start.highestSingularityCount;
    const c = [0,0,0,0,0,0,+(s>=4),+(s>=7),+(s>=10)+4*+(s>=15),+(s>=20),0,
        ...start.challengecompletions.slice(11)];
    const levels = [...(start.runeLevels ?? [])];
    levels[6] = api.rune.getRuneLevelFromEXP('antiquities',getRuneEXP(start,'antiquities'));
    const entry: C15GameData = {
        ...start,
        researches:recoveredResearch(start),
        currentChallenge:{ascension:15,transcension:0,reincarnation:0},
        corruptions:creditedCorruptions(start,api.corruption.getAscensionCorruptionLevel()),
        autoPlatonicUpgradesToggle:false, autoChallengeRunning:false,
        challengecompletions:c,highestchallengecompletions:[...c],runeLevels:levels,
        ascensionCount:start.ascensionCount+outgoingCount(api,start),
        ascensionCounter:0, ascensionCounterReal:0, ascensionCounterRealReal:0, wowAbyssals:Math.min(1e300,start.wowAbyssals+payout),
        coins:amount(1,2), coinsThisAscension:amount(1,2), coinsThisPrestige:amount(1,2),
        coinsThisTranscension:amount(1,2), prestigePoints:amount(), transcendPoints:s>=2 ? amount(1.001,3) : amount(),
        reincarnationPoints:s>=15 ? amount(2.22,2222) : s>=7 ? amount(1,100) :
            s>=4 ? amount(1,16) : s>=3 ? amount(1,1) : amount(), prestigeShards:amount(), transcendShards:amount(), reincarnationShards:amount(),
        coinBuildings:[+(s>=2),0,0,0,0],diamondBuildings:[1,1,1,1,1],mythosBuildings:[0,0,0,0,0],
        particleBuildings:Array(5).fill(+(start.cubeUpgrades[27]===1)), accelerators:0, multipliers:0, acceleratorBoosts:0,
        upgrades:start.upgrades.map((_,i)=>+(i>=81 && i<=100)),crystalUpgrades:Array(8).fill(0),
        ants:{...start.ants,toggles:{...start.ants.toggles,autoSacrificeEnabled:false}},
    };
    for (const tier of ['first','second','third','fourth','fifth']) {
        for (const kind of ['Coin','Diamonds','Mythos','Particles'])
            Object.assign(entry,{[tier+'Generated'+kind]:amount()});
    }
    // Newly banked wallets can have the new buildings but still show the
    // old Constant levels. These affect offerings, rune EXP and ant income.
    return settleConstants({shardFloor,parseGameDataDecimal},api,entry);
}

/** One no-purchase projection per ordinary snapshot. No game host or paid
 * replay is consulted. A push uses two challenge passes only if needed. */
export function projectC15Control(api: HSGameDataAPI, start: GameData, seconds = 30): ManualControl {
    if (!Number.isFinite(seconds) || seconds<5 || seconds>300) throw new Error('Use a 5–300 second push.');
    return project(api,start,seconds).control;
}

// Offline replay of an already selected push, including the score at exit.
export function projectC15Visit(api: HSGameDataAPI, start: GameData, seconds: number) {
    if (!Number.isFinite(seconds) || seconds<5 || seconds>300) throw new Error('Use a 5–300 second push.');
    return project(api,start,seconds,undefined,true);
}

// A bounded pass ends when all available challenges cap or their visits expire.
// The player can leave after any pass. The last wait includes ant recovery.
export type C15PassPlan = {
    passes: 1 | 2 | 3;
    beforeRetry: number;
    beforeFinal: number;
    finalSacrifice: boolean;
    recovery: number;
};

export function projectC15Passes(api: HSGameDataAPI, start: GameData, plan: C15PassPlan) {
    if (![1,2,3].includes(plan.passes) || typeof plan.finalSacrifice !== 'boolean'
        || ![plan.beforeRetry,plan.beforeFinal,plan.recovery].every(t=>Number.isInteger(40*t) && t>=0 && t<=60)
        || plan.recovery<.025) throw new Error('Invalid C15 pass plan.');
    return project(api,start,300,plan);
}

function project(api: HSGameDataAPI, start: GameData, seconds: number, plan?: C15PassPlan, scoreExit = false) {
    if (start.currentChallenge.ascension || !farmingMode(start)
        || !start.challengecompletions[11]) throw new Error('Use a hepteract farm in an ordinary run or EX1–EX10.');
    start = fortifyLegacyPlayer(api,start);
    const before = api.createCalculationSnapshot(start);
    before._updateGameData(start);
    if (!before.calculateChallenge15Reward('hepteractsUnlocked')) throw new Error('Unlock hepteracts before comparing purchases.');
    const entryPayout = farmPayout(before,start);
    const reset = resetPushTalismans(enter(before,start,entryPayout));
    let entry = reset;
    let warmupLoss = 0;
    if (start.autoFortifyToggle && (entry.researches[130] || entry.researches[135])) {
        // A capped post-AOAG push can skip ant sacrifices. Fragment
        // buying also needs automatic rune sacrifices. Only credit what
        // the projected push earns after resetting ascension talismans.
        // Use the fast recovery pass for live pre-AOAG controls.
        // Keep the paid reference, S0 and explicit pass plans at 40 Hz.
        const estimate = entry.highestSingularityCount>0 && !entry.runeLevels?.[6] && !scoreExit && !plan && seconds===30;
        const early = push(api,entry,seconds,plan,false,estimate);
        const recovered = fortify(api,early.hold,true);
        entry = {...entry,talismans:recovered.talismans};
        // Credit the slower clock until the first sacrifice funds Chronos.
        const ctx = api.createCalculationSnapshot(entry);
        const speed = ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') ? 1e6 : ctx.calculateAscensionSpeedMult();
        warmupLoss = early.warmupSeconds*(speed*early.hold.ascensionCounterReal-early.hold.ascensionCounter)/early.seconds;
    }
    const result = push(api,entry,seconds,plan,scoreExit);
    const {passes,record} = result;
    // The first pass estimates production bonuses. Settle the actual scoring
    // pass once from the empty investment and its own gross fragment balances.
    // The final sacrifice can fund levels unavailable during the estimate.
    const hold = result.hold;
    if (entry !== reset) Object.assign(hold,fortify(api,{...hold,talismans:reset.talismans},true));
    seconds = result.seconds;
    const timers = farmTimers(start,Math.max(0,hold.ascensionCounter-warmupLoss),seconds,hold.ascensionCounterReal);
    const control = {start,entry,hold:{...hold,...timers},seconds,initial:readC15Wallet(api,start),entryPayout,exitPayout:0};
    return {control,passes,record};
}

function push(api: HSGameDataAPI, entry: C15GameData, seconds: number, plan?: C15PassPlan, scoreExit = false, estimateRecovery = false) {
    const ctx = api.createCalculationSnapshot(entry);
    ctx._updateGameData(entry);
    const caps = corruptionChallengeCaps(ctx,entry);
    const hyper = ctx.corruption.getChallenge15CorruptionEffect('hyperchallenge');
    const requirements = {
        c10Reduction:1e8*[140,155,170,185].reduce((n,i)=>n+entry.researches[i],0)
            + ctx.quarkShop.getShopUpgradeEffects('challengeTome','c10RequirementReduction')
            + ctx.quarkShop.getShopUpgradeEffects('challengeTome2','c10RequirementReduction'),
        c9c10Scaling:1+ctx.quarkShop.getShopUpgradeEffects('challengeTome','c9c10ScalingReduction')
            + ctx.quarkShop.getShopUpgradeEffects('challengeTome2','c9c10ScalingReduction'),
        reincarnationReduction:ctx.calculateChallenge15Reward('reincarnationChallengeReduction')*hyper,
        transcensionReduction:ctx.calculateChallenge15Reward('transcendChallengeReduction')*hyper,
        hyperchallenge:()=>1
    };
    const counts = [...entry.challengecompletions];
    const automatic = ctx.quarkShop.getShopUpgradeEffects('challenge15Auto','unlocked');
    let stage!: GameData & {challenge15Exponent:number};
    const model = buildC15ProductionModel(ctx,entry,undefined,p=>{stage=p;});
    const run = model.createProductionRun();
    // The two requirement rewards read only the record. Keep a private
    // view of that scalar instead of constructing all GDS helpers per record.
    const rewards = { ...entry };
    const rewardAPI = ctx.createCalculationSnapshot(rewards);
    let tick = 0;
    const end = Math.round(seconds*40);
    function advance(sacrifice=false, ticks=1) {
        run.advance(.025*ticks,counts,sacrifice);
        tick+=ticks;
        if (automatic && tick%4===0) {
            const score = run.score().score;
            if (score > stage.challenge15Exponent) {
                stage.challenge15Exponent = score;
                rewards.challenge15Exponent = score;
                requirements.reincarnationReduction = rewardAPI.calculateChallenge15Reward('reincarnationChallengeReduction') * hyper;
                requirements.transcensionReduction = rewardAPI.calculateChallenge15Reward('transcendChallengeReduction') * hyper;
            }
        }
    }
    function wait(until: number, sacrifice=false) {
        const limit = Math.min(end,Math.round(until));
        // In the recovery estimate sample idle growth every 300 ms,
        // aligning to the record clock and ending exactly on each sacrifice.
        while (tick<limit) {
            const ticks = estimateRecovery ? Math.min(12-tick%4,limit-tick) : 1;
            advance(sacrifice && tick+ticks===limit,ticks);
        }
    }
    // Skip C10 on every EX3 pass. Entry still pays for a real outgoing clear.
    const order = entry.singularityChallenges.limitedAscensions.enabled ? withoutC10 : challengeOrder;
    // Late EX9 applies Challenge 13 even inside C15. Instant Challenge II
    // cannot grant more than one completion per simulated game tick.
    const taxman = entry.singularityChallenges.taxmanLastStand;
    const singleClear = taxman.enabled && taxman.completions >= 8;
    function pass(deadline:number, visitTicks=48) {
        for (const id of order) {
            if (tick>=deadline) break;
            if (counts[id]>=caps[id]) continue;
            const pending = order.slice(order.indexOf(id)).filter(i=>counts[i]<caps[i]).length;
            const until = Math.min(tick+visitTicks,tick+Math.ceil((deadline-tick)/pending));
            run.enter(id);
            while (tick<until && counts[id]<caps[id]) {
                // Sample every 100 ms in the estimate. The scoring pass
                // still advances one game tick at a time throughout.
                const ticks = estimateRecovery ? Math.min(4-tick%4,until-tick) : 1;
                advance(false,ticks);
                const budget = run.amount(id);
                const limit = singleClear ? Math.min(caps[id],counts[id]+ticks) : caps[id];
                while (counts[id]<limit && challengeRequirementLog10(requirements,id,counts[id],0)<=budget)
                    counts[id]++;
            }
            run.enter(0);
        }
    }
    let warmupSeconds = 0;
    const passes: {seconds:number; completions:number[]}[] = [];
    if (plan) {
        const pre = !entry.runeLevels?.[6];
        // Manual sacrifices run at the end of a production tick. When requested
        // immediately, charge the first tick of recovery rather than adding time.
        function pause(delay:number, recover:number, sacrifice:boolean) {
            const from = tick;
            if (sacrifice) {
                wait(from+Math.max(1,delay*40),true);
                if (!warmupSeconds) warmupSeconds = tick/40;
            }
            wait(from+(delay+recover)*40);
        }
        for (let i=0; i<plan.passes && order.some(id=>counts[id]<caps[id]); i++) {
            if (i) pause(plan.beforeRetry,.25,true);
            pass(end,12);
            passes.push({seconds:tick/40,completions:counts.slice(1,11)});
        }
        pause(pre ? plan.beforeFinal : 0,plan.recovery,pre && plan.finalSacrifice);
        seconds = tick/40;
    } else {
        pass(Math.floor(end*.3));
        // In EX2 a single pass often caps everything. Match the native
        // replay then: let ants build until the late score sacrifice.
        // Keep ordinary pre-AOAG warm-ups and retries for unfinished runs.
        const warmup = !entry.runeLevels?.[6] && !entry.singularityChallenges.oneChallengeCap.enabled;
        if (warmup || order.some(i=>counts[i]<caps[i])) {
            const spacing = Math.min(180,(end*.5-tick)/2);
            const first = tick+spacing;
            warmupSeconds = first/40;
            wait(first,true);
            wait(first+spacing,true);
            if (order.some(i=>counts[i]<caps[i])) pass(Math.floor(end*.65));
        }
        if (!entry.runeLevels?.[6]) wait(end-Math.min(400,Math.max(40,(end-tick)*.1)),true);
        wait(end);
    }
    const final = ctx.createCalculationSnapshot(stage);
    const runeLevels = [...(entry.runeLevels ?? [])];
    for (const [i,key] of (['speed','duplication','prism','thrift','superiorIntellect','infiniteAscent'] as const).entries())
        runeLevels[i] = final.rune.getRuneLevelFromEXP(key,getRuneEXP(stage,key));
    const hold: C15GameData = {...entry,...stage,runeLevels,corruptions:entry.corruptions,crystalUpgrades:entry.crystalUpgrades,challengecompletions:counts,
        currentChallenge:{ascension:15,transcension:0,reincarnation:0},
        ascensionCounterReal:entry.singularityChallenges.barDependence.enabled ? stage.ascensionCounterReal : seconds};
    const settled = {...hold,ascendShards:shardFloor(api.createCalculationSnapshot(hold),hold)};
    return {hold:settled,warmupSeconds,seconds,passes,record:plan || scoreExit ? run.score().record : undefined};
}
