const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const esbuild = require('esbuild');
const { PRESETS, loadStubs } = require('../../../harness/lib/node-stubs.cjs');

const root = path.resolve(__dirname, '../../../..');

// A pool compiles once. Each worker still instantiates an isolated module.
async function bundle() {
    const { entry, overlay } = require('./simulator-build.cjs')
    const built = await esbuild.build({
        stdin: entry,
        bundle: true, write: false, platform: 'node', format: 'cjs',
        define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
        banner: { js: PRESETS.gds.banner },
        plugins: [{ name: 'gds-stubs', setup: build => loadStubs(build, PRESETS.gds.stubs) },
            overlay],
    });
    return built.outputFiles[0].text;
}

function instantiate(source) {
    const runtime = new Module(path.join(root, 'c15-production-test-runtime.cjs'), module);
    runtime.paths = module.paths;
    runtime._compile(source, runtime.id);
    return runtime.exports;
}

async function main() {
    const runtime = { exports: instantiate(await bundle()) };
    if (require.main !== module) return runtime.exports;
    {
        const { recoveredResearch } = runtime.exports;
        const researches = Array(201).fill(0);
        researches[200] = 100000;
        researches[1] = 2;
        const fresh = {researches,autoResearchToggle:true,autoResearchMode:'cheapest',autoResearch:1,
            highestSingularityCount:11,cubeUpgrades:{47:1}};
        const rebuilt = recoveredResearch(fresh);
        assert.equal(rebuilt[169],100000);
        assert.equal(rebuilt[193],50);
        assert.equal(rebuilt[1],2);
        assert.equal(researches[169],0);
        assert.equal(recoveredResearch({...fresh,researches:rebuilt}),rebuilt);
        for (const change of [{autoResearchToggle:false},{autoResearchMode:'manual'},{autoResearch:0},
            {highestSingularityCount:10},{cubeUpgrades:{}},{researches:researches.with(200,99999)}]) {
            const save = {...fresh,...change};
            assert.equal(recoveredResearch(save),save.researches);
        }
        assert.deepEqual(recoveredResearch({...fresh,highestSingularityCount:1,cubeUpgrades:{9:1,47:1}}),rebuilt);
    }
    {
        const ex3 = { singularityChallenges: { limitedAscensions: { enabled: true } }, ascensionCounter: 1e15 };
        for (const clears of [0, 1, 120]) {
            assert.equal(runtime.exports.outgoingCount(null, { ...ex3, challengecompletions: { 10: clears } }), Number(clears > 0));
        }
    }
    const { buildC15ProductionModel, predictC15Coins, HSGameDataAPI, addProductionLogs, affordableProductionBuildings } = runtime.exports;
    {
        const { orderShortfall } = runtime.exports;
        const wallet = { platonicUpgrades: Array(21).fill(0), offerings: 2e113, obtainium: 2e115 };
        const steps = [{ orbs: 2 }, { expand: 'abyss' }, { upgrade: 17 }, { upgrade: 17 }];
        const check = (s, order = steps) => orderShortfall(wallet, s, order, 1, 1);
        assert.deepEqual(check(wallet), { index: 3, resource: 'offerings' });
        assert.equal(check({ ...wallet, offerings: 3e113 }), undefined);
        assert.deepEqual(check({ ...wallet, offerings: 1e99 }), { index: 2, resource: 'offerings' });
        assert.deepEqual(check(wallet, [{ craft: 'chronos', units: 2 }, { craft: 'chronos', units: 1 }]),
            { index: 1, resource: 'obtainium' });
        assert.equal(wallet.platonicUpgrades[17], 0);
        const keys = ['chronos','hyperrealism','challenge','abyss','accelerator','acceleratorBoost','multiplier'];
        const start = {...wallet, offerings:0, obtainium:0, wowCubes:0, wowTesseracts:0, wowHypercubes:0, wowPlatonicCubes:0,
            currentChallenge:{ascension:0}, singularityCount:1, singularityChallenges:{limitedAscensions:{completions:0}},
            hepteracts:Object.fromEntries(keys.map(k=>[k,{BAL:0,TIMES_CAP_EXTENDED:0}]))};
        const entry = {...start,currentChallenge:{ascension:15}};
        const initial = {stock:1e10,hepteractCostMultiplier:1,forge:Object.fromEntries(keys.map(k=>[k,{unlocked:true}]))};
        const prepare = (auto,assume) => runtime.exports.prepareC15Forges(null,start,entry,initial,1,auto,assume);
        const spend = Object.fromEntries(keys.map(k=>[k,1e8]));
        assert.equal(prepare(false,false)({spend}).spent,0);
        const q = prepare(true,true)({spend});
        assert.deepEqual(Object.keys(q.spentByType),keys);
        assert.equal(q.spentByType.abyss,1e8);
        assert.equal(q.decimal.obtainium.toNumber(),0);
        assert.equal(q.cubes.wowCubes,0);
        assert.equal(orderShortfall(wallet,start,q.steps,1,1,true),undefined);
        assert.throws(()=>prepare(true,true)({upgrades:[15]}),/more Abyss/);
        assert.throws(()=>prepare(true,false)({upgrades:[15],fundAbyss:true}),/more offerings/);
        assert.throws(()=>prepare(true,true)({upgrades:[15],fundAbyss:true}),/more wowCubes/);
        const funded={...start,wowCubes:1e23,wowTesseracts:1e15,wowHypercubes:1e14,wowPlatonicCubes:1e12};
        const omega = runtime.exports.prepareC15Forges(null,funded,entry,initial,1,true,true)({upgrades:[15],fundAbyss:true});
        assert.equal(omega.spent,1e8);
        assert.equal(omega.entry.hepteracts.abyss.BAL,0);
        assert.equal(omega.entry.platonicUpgrades[15],1);
    }
    for (const gap of [0, 15, 16, 16.99, 17, 18, 30, Infinity]) {
        const expected = Math.log10(1 + 10 ** -gap);
        assert.equal(addProductionLogs(0, -gap), expected);
        assert.equal(addProductionLogs(-gap, 0), expected);
        for (const balance of [-10, -0, 0, 120, 1e30]) {
            const paid = balance - gap;
            const remaining = balance <= paid ? -Infinity : balance + Math.log10(-Math.expm1((paid - balance) * Math.LN10));
            assert.equal(runtime.exports.subtractLogs(balance, paid), remaining);
        }
    }
    assert.equal(addProductionLogs(-Infinity,-Infinity),-Infinity);
    for (const growth of [1.25, 1.25 ** 2, 1.25 ** 30]) {
        for (const count of [1, 5, 6, 12]) {
            const threshold=5, cost=100;
            const exponent=count + Math.max(0,count-threshold) ** 2 / threshold;
            const budget=Math.log10(cost * (growth ** exponent - 1) / (growth - 1));
            assert.equal(affordableProductionBuildings(budget,cost,growth,threshold),count);
            assert.equal(affordableProductionBuildings(budget-1e-6,cost,growth,threshold),count-1);
        }
    }
    const {tesseractOwned,planHepteractDistribution} = runtime.exports;
    const {distributions} = require('../purchase-seeds.cjs');
    const meter={unlocked:true,unit:1,capacity:100,baseCapacity:100,balance:0};
    const partials=[...distributions({stock:42,forge:{chronos:{...meter,balance:100},
        challenge:{...meter,unit:2},abyss:{...meter,unlocked:false}}},planHepteractDistribution)];
    assert.deepEqual(partials,[{spend:{challenge:42}}]);
    assert.equal(tesseractOwned({paid:999999},4),3);
    assert.equal(tesseractOwned({paid:1000000},4),4);
    assert.equal(tesseractOwned({paid:1000000,owned:0},4),0);
    const {mixedPurchases} = require('../estimate-fast-c15.cjs');
    const forge = Object.fromEntries(['chronos','challenge','abyss','accelerator','acceleratorBoost','multiplier']
        .map(k=>[k,{unlocked:k!=='multiplier'}]));
    const wallet = {initial:{stock:1000,forge},start:{platonicUpgrades:Array(21).fill(0)}};
    // Shared funds allow three levels of 19 and one of 17. A secondary
    // material shortage rules out another 19 even with spare Abyss.
    const quote = ({spend,upgrades})=>{
        assert.ok(Object.values(spend).reduce((a,b)=>a+b,0)<=wallet.initial.stock);
        assert.equal(spend.multiplier,undefined);
        if (upgrades.filter(i=>i===19).length>3) throw Error('PU19 needs more wowHypercubes');
        if (upgrades.length>4) throw Error('PU17 needs more Abyss');
    };
    const mixes = [...mixedPurchases(wallet,quote)];
    assert.ok(mixes.some(p=>p.spend.accelerator && p.spend.acceleratorBoost && p.spend.challenge && p.spend.chronos));
    assert.ok(mixes.some(p=>!p.upgrades));
    assert.deepEqual(mixes.find(p=>p.upgrades).upgrades,[19,19,19,17]);
    assert.throws(()=>[...mixedPurchases(wallet,()=>{throw Error('unexpected')})],/unexpected/);
    const {powerValues} = require('../estimate-fast-c15.cjs');
    assert.deepEqual(powerValues({holdFarmPayout:100,holdEntryPayout:100,farm:{payout:110},gain:-10}),
        {farmPowerPercent:10,netGainPercent:-5});
    assert.deepEqual(powerValues({holdFarmPayout:0,holdEntryPayout:0,farm:{payout:110},gain:10}),
        {farmPowerPercent:null,netGainPercent:null});
    const {farmTimers,settleCubes} = runtime.exports;
    {
        const empty = names=>Object.fromEntries(names.split(' ').map(k=>[k,0]));
        const group=empty('accelerator multiplier offering runeExp obtainium antSpeed antSacrifice antELO talismanBonus globalSpeed');
        const before={highestSingularityCount:10,challengecompletions:{11:1,13:1,14:1},
            wowCubes:100,wowTesseracts:200,wowHypercubes:300,wowPlatonicCubes:40000,
            autoOpenPlatonicsCubes:true,openPlatonicsCubes:100,
            autoOpenTesseracts:true,openTesseracts:100,tesseractAutoBuyerToggle:true,resetToggleModes:{ascension:2},
            cubeBlessings:group,tesseractBlessings:group,hypercubeBlessings:group,
            platonicBlessings:empty('cubes tesseracts hypercubes platonics hypercubeBonus taxes scoreBonus globalSpeed'),
            researches:{138:0,153:1,168:0,183:1,198:0},cubeUpgrades:{64:1},
            achievements:{271:1},ascendShards:{mantissa:1,exponent:1e6}};
        // Even a zero-payout reset opens existing balances. Free tiers never debit stock.
        const {next,opened}=settleCubes(before);
        assert.deepEqual(opened,{wowCubes:0,wowTesseracts:0,wowHypercubes:0,wowPlatonicCubes:40000});
        assert.equal(next.platonicBlessings.scoreBonus,2);
        assert.equal(next.hypercubeBlessings.antELO,2000);
        assert.equal(next.tesseractBlessings.antELO,200000);
        assert.equal(next.cubeBlessings.antELO,2400000);
        assert.equal(next.wowHypercubes,300);
        assert.equal(next.wowPlatonicCubes,0);
        assert.equal(before.platonicBlessings.scoreBonus,0);
        assert.equal(group.antELO,0);
        const rewards={wowHypercubes:100};
        const partial={...before,autoOpenHypercubes:true,openHypercubes:30};
        assert.equal(settleCubes(partial,rewards).next.wowHypercubes,280);
        assert.equal(settleCubes(partial,rewards,false).next.wowHypercubes,400);
        assert.equal(settleCubes({...partial,highestSingularityCount:9},rewards).next.wowHypercubes,400);
        // EX9 affects each batch of ordinary tributes, including free openings
        // from higher tiers. Its divisor uses the balance after earlier batches.
        const taxman = (enabled, completions) => settleCubes({...before,
            singularityChallenges:{taxmanLastStand:{enabled,completions}},
            autoOpenCubes:true,openCubes:100,wowCubes:1e10,
            cubeUpgrades:{13:1},cubeBlessings:{...group,antSpeed:1e8}});
        const taxed = taxman(true,5);
        const drops = (old,n) => {
            const raw=n/(1+Math.log(1+old+n))**3;
            return Math.ceil(raw)+Math.floor(raw/20);
        };
        const first=drops(1e8,1e10);
        assert.equal(taxed.next.cubeBlessings.antELO,(first+drops(1e8+first,48e6))/20);
        assert.equal(taxed.opened.wowCubes,1e10);
        assert.equal(taxed.next.tesseractBlessings.antELO,200000);
        assert.equal(taxman(true,4).next.cubeBlessings.antELO,(1e10+48e6)*1.05/20);
        assert.equal(taxman(false,8).next.cubeBlessings.antELO,(1e10+48e6)*1.05/20);
    }
    const timers = {challengecompletions:Array(11).fill(0),ascensionCounter:30,ascensionCounterReal:12};
    assert.deepEqual(farmTimers(timers,150,60),{ascensionCounter:180,ascensionCounterReal:72});
    timers.challengecompletions[10] = 1;
    assert.deepEqual(farmTimers(timers,150,60),{ascensionCounter:150,ascensionCounterReal:60});

    const {fillBudgets,refineAllocations} = require('../adaptive-purchases.cjs');
    const full = {capacity:1000,baseCapacity:1000,balance:1000,unit:10000};
    assert.deepEqual(fillBudgets(full,19999999),[]);
    assert.deepEqual(fillBudgets(full,20000000),[20000000]);
    assert.throws(()=>fillBudgets(full,Infinity),/Invalid forge/);
    assert.deepEqual(fillBudgets({...full,capacity:2000,balance:1500,unit:1},3500).map(Math.round),[500,3500]);
    // The second round must start from the first improvement, with cash left over.
    const trials = [];
    function consider(plan) {
        if (plan.upgrades) return false;
        const spent = plan.spend.chronos;
        assert.ok(spent>=0 && spent<=100);
        trials.push({plan,spent,spentByType:plan.spend,steps:[{}],record:1,
            income:{gain:-((spent-84.375)**2)}});
        return true;
    }
    consider({spend:{chronos:100}});
    refineAllocations({stock:100,forge:{chronos:{unlocked:true,capacity:200,baseCapacity:200,balance:0,unit:1}}},
        trials,consider);
    assert.ok(trials.some(row=>row.spent===84.375));
    const fixture = require('../../../fixtures/gds-reference.json').base;
    const data = {
        ...fixture, currentChallenge: { ascension: 15, transcension: 0, reincarnation: 0 },
        highestchallengecompletions: [...fixture.challengecompletions], ascendShards: '1e1000',
        coinsThisAscension: '1e1000', challenge15Exponent: 1e30,
        coinBuildings: [1, 0, 0, 0, 0], diamondBuildings: Array(5).fill(0),
        mythosBuildings: Array(5).fill(0), particleBuildings: Array(5).fill(0), crystalUpgrades: Array(8).fill(0),
        accelerators: 0, multipliers: 0, acceleratorBoosts: 0,
    };
    const api = new HSGameDataAPI({ moduleName: 'HSGameDataAPI', context: 'HSGameDataAPI' });
    {
        // Crystal production and the Mythos bonus use total AP, including progressive achievements.
        const ctx = api.createCalculationSnapshot(data);
        const total = ctx.synergismLevel.calculateAchievementPoints();
        assert.ok(total > ctx.achievement.sumEarnedAchievementPoints());
        assert.equal(runtime.exports.corruptionProductionStats(ctx, data).achievementPoints, total);
    }
    {
        const {farmPayout,snapshotPayout,readC15Wallet} = runtime.exports;
        const farm = {...fixture,ascendShards:'1e1000',overfluxPowder:0,ascensionCounter:120,ascensionCounterReal:60};
        api._updateGameData(farm);
        const snapshot = api.createCalculationSnapshot(farm);
        snapshot.calculateAscensionSpeedMult();
        for (const counter of [60,219,farm.ascensionCounter]) {
            const full = farmPayout(api,{...farm,ascensionCounter:counter});
            assert.ok(full>0);
            assert.equal(snapshotPayout(snapshot,counter),full);
        }
        const balance = {...fixture.hepteracts.chronos,BAL:42};
        const paid = {...farm,hepteracts:{...farm.hepteracts,chronos:balance}};
        const before = readC15Wallet(api,paid,1);
        assert.equal(before.forge.chronos.balance,42);
        assert.ok(before.forge.chronos.unlocked);
        assert.equal(readC15Wallet(api,{...paid,challenge15Exponent:0},1).forge.chronos.unlocked,false);
        assert.deepEqual(readC15Wallet(api,paid,1),before);
    }
    const {fortifyLegacyPlayer,resetPushTalismans,projectC15Passes} = runtime.exports;
    // The GDS reference caps in one pass. Retry waits must disappear and
    // post-AOAG must not spend any time building ants for a score sacrifice.
    const ordinary = {...data,currentChallenge:fixture.currentChallenge,ascensionCounter:100,ascensionCounterReal:90,
        ...Object.fromEntries([1,2,3,4,5].map(i=>['ascendBuilding'+i,{owned:1}])),
        challengecompletions:fixture.challengecompletions.map((n,i)=>i===10?0:n)};
    const plan = {passes:3,beforeRetry:1,beforeFinal:3,finalSacrifice:true,recovery:3};
    assert.throws(()=>projectC15Passes(api,ordinary,{...plan,passes:4}),/Invalid C15 pass/);
    assert.throws(()=>projectC15Passes(api,ordinary,{...plan,recovery:-1}),/Invalid C15 pass/);
    for (const post of [false,true]) {
        const save = {...ordinary,runeEXP:fixture.runeEXP.map((n,i)=>i===6&&!post?'0':n)};
        const unchanged = JSON.stringify(save);
        api._updateGameData(save);
        const trial = projectC15Passes(api,save,plan);
        assert.equal(trial.control.entry.runeLevels[6]>0,post);
        assert.equal(trial.passes.length,1);
        assert.equal(trial.control.seconds,trial.passes[0].seconds+(post?3:6));
        assert.ok(trial.record>=save.challenge15Exponent && Number.isFinite(trial.record));
        if (post) assert.deepEqual(trial,projectC15Passes(api,save,{...plan,beforeFinal:0,finalSacrifice:false}));
        assert.equal(JSON.stringify(save),unchanged);
    }
    const cappedEntry = {...data,runeLevels:[0,0,0,0,0,0,13]};
    const resetEntry = resetPushTalismans(cappedEntry);
    assert.ok(Number(data.talismans.chronos.shard)>0);
    for (const key of ['exemption','chronos','midas','metaphysics','polymath','mortuus','plastic','wowSquare'])
        assert.ok(Object.values(resetEntry.talismans[key]).every(v=>v.mantissa===0));
    assert.deepEqual(resetEntry.talismans.achievement,data.talismans.achievement);
    // Real settlement snapshots are taken before ascension talismans
    // refill. Paid replays may only recover what their own push earns.
    const fresh={...ordinary,ascensionCounter:0,ascensionCounterReal:0,
        runeEXP:fixture.runeEXP.map((n,i)=>i===6?'0':n),
        talismans:resetEntry.talismans,autoFortifyToggle:true}
    api._updateGameData(fresh)
    {
        // Only a funded revisit may buy ordinary ascension talismans.
        // Feed the private stage, never the source save, and exercise a
        // repeated quote with an identical cap but different resources.
        const fields=['talismanShards','commonFragments','uncommonFragments','rareFragments',
            'epicFragments','legendaryFragments','mythicalFragments']
        const input=JSON.stringify(fresh)
        const revisit=(seed,clears,amount)=>{
            let stage
            const model=runtime.exports.buildCorruptionPredictionModel(
                api.createCalculationSnapshot(seed),seed,'hepteracts',undefined,state=>stage=state)
            const run=model.createDetailedProductionRun(0)
            for(const f of fields) stage[f]=amount
            const counts=model.startingCompletions.slice()
            counts[10]=clears
            run.enter(9)
            run.advance(.025,counts)
            const held=stage.talismans
            run.enter(0)
            run.advance(.025,counts)
            run.enter(8)
            run.advance(.025,counts)
            assert.equal(held,stage.talismans)
            return stage
        }
        const original=revisit(fresh,1,'1e500')
        assert.notEqual(original.talismans,fresh.talismans)
        const snapshot=JSON.stringify(original.talismans)
        const shard=state=>runtime.exports.parseGameDataDecimal(state.talismans.chronos.shard).mantissa
        assert.ok(shard(original)>0)
        const hit=revisit(fresh,1,'1e500')
        assert.equal(JSON.stringify(hit.talismans),snapshot)
        hit.talismans.chronos.shard.mantissa=0
        assert.equal(JSON.stringify(revisit(fresh,1,'1e500').talismans),snapshot)
        assert.equal(shard(revisit(fresh,1,'1')),0)
        assert.equal(shard(revisit(fresh,0,'1e500')),0)
        assert.equal(shard(revisit({...fresh,autoFortifyToggle:false},1,'1e500')),0)
        assert.equal(JSON.stringify(fresh),input)
    }
    {
        // A capped C15 inventory cannot finance the next farm's talismans.
        // Lock out fragment buys and all sacrifices. The result should
        // match a fresh reset, including long-lived investments.
        const poor={...fresh,talismans:data.talismans,autoBuyFragment:false,mythicalFragments:'0',
            ants:{...fresh.ants,toggles:{...fresh.ants.toggles,autoSacrificeEnabled:false}}}
        const before=JSON.stringify(poor)
        const recover=async state=>{
            let next
            await runtime.exports.forecastFarm(api,state,60,0,{
                manualSacrifices:false,onFarm:s=>{next=s}
            })
            return next
        }
        const high=await recover(poor)
        const low=await recover(resetPushTalismans(poor))
        assert.equal(runtime.exports.parseGameDataDecimal(high.mythicalFragments).mantissa,0)
        assert.equal(runtime.exports.parseGameDataDecimal(high.talismans.chronos.mythicalFragment).mantissa,0)
        assert.deepEqual(high.talismans,low.talismans)
        assert.deepEqual(high.talismans.achievement,poor.talismans.achievement)
        assert.equal(JSON.stringify(poor),before)
    }
    {
        const bars={...fresh,insideSingularityChallenge:true,ascensionCounterRealReal:90,
            singularityChallenges:{...fresh.singularityChallenges,barDependence:{enabled:true,completions:4}}}
        const ctx=api.createCalculationSnapshot(bars)
        const {barClockRate}=require('../../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-exalt.cjs')
        const rate=barClockRate(ctx,bars)
        assert.ok(rate>0 && rate!==1)
        assert.equal(rate,ctx.ambrosia.calculateBarChargingIncome().redRewardPerSecond*0.05)
        assert.equal(barClockRate(ctx,{...bars,hsBarRates:{redRewardPerSecond:14}}),14*0.05)
        const timers=runtime.exports.farmTimers({...bars,ascensionCounter:120,ascensionCounterReal:2},10,60,0.5)
        assert.deepEqual(timers,{ascensionCounter:130,ascensionCounterReal:2.5,ascensionCounterRealReal:60})
        const exitTimers=runtime.exports.farmTimers({...bars,...timers},0,0,0)
        assert.deepEqual(exitTimers,{ascensionCounter:130,ascensionCounterReal:2.5,ascensionCounterRealReal:0})
        const visit=runtime.exports.projectC15Control(ctx,bars,30)
        assert.equal(visit.hold.ascensionCounterRealReal,30)
        assert.ok(Math.abs(visit.hold.ascensionCounterReal*1e6-visit.hold.ascensionCounter)<1e-5)
        let farm
        await runtime.exports.forecastFarm(ctx,bars,60,bars.corruptions.used,{onFarm:s=>{farm=s}})
        assert.equal(farm.ascensionCounterRealReal,60)
        assert.ok(Math.abs(farm.ascensionCounterReal-60*rate)<1e-8)
        assert.ok(Math.abs(farm.ascensionCounterReal*1e6-farm.ascensionCounter)<1e-5)
    }
    {
        const ex9={...fresh,insideSingularityChallenge:true,
            singularityChallenges:{...fresh.singularityChallenges,taxmanLastStand:{enabled:true,completions:8}}}
        const trial=projectC15Passes(api.createCalculationSnapshot(ex9),ex9,{...plan,passes:1})
        const starting=trial.control.entry.challengecompletions
        const gains=trial.passes[0].completions.map((n,i)=>n-starting[i+1])
        assert.ok(gains.some(n=>n===12) && gains.every(n=>n<=12), 'EX9 gives at most one clear per 25 ms tick')
    }
    {
        const ex3={...fresh,insideSingularityChallenge:true,ascensionCount:10,
            singularityChallenges:{...fresh.singularityChallenges,limitedAscensions:{enabled:true,completions:8}}}
        for (const clears of [0,1]) {
            const state={...ex3,overfluxPowder:0,ascensionCounter:120*clears,ascensionCounterReal:60*clears,
                challengecompletions:ex3.challengecompletions.map((n,i)=>i===10?clears:n)}
            const ctx=api.createCalculationSnapshot(state)
            const visit=runtime.exports.projectC15Control(ctx,state)
            assert.equal(visit.entry.ascensionCount,10+clears)
            assert.equal(visit.hold.ascensionCount,10+clears)
            assert.equal(visit.hold.challengecompletions[10],0)
            assert.ok(visit.hold.challengecompletions[9]>0)
            assert.equal(runtime.exports.outgoingCount(ctx,visit.hold),0)
            assert.equal(runtime.exports.farmTimers(visit.hold,0,60).ascensionCounterReal,90)
            assert.equal(ctx.createCalculationSnapshot(visit.hold).calculateLimitedAscensionsDebuff(),2**clears)
            if (!clears) {
                // A stronger purchase cannot add a clear to a challenge we skip.
                const weak={...visit.entry,hepteracts:{...visit.entry.hepteracts,
                    challenge:{...visit.entry.hepteracts.challenge,BAL:0}}}
                const hold=runtime.exports.sampleC15Growth(visit.hold)
                const sample=runtime.exports.prepareC15Control(ctx,weak,{hold})
                const estimate=entry=>runtime.exports.estimateC15Push(ctx,entry,sample).completions[10]
                assert.equal(estimate(weak),0)
                assert.equal(estimate(visit.entry),0)
                // A real clear still resets the timer and advances the EX3 penalty.
                const actual={...visit.hold,challengecompletions:visit.hold.challengecompletions.map((n,i)=>i===10?1:n)}
                assert.equal(runtime.exports.outgoingCount(ctx,actual),1)
                assert.equal(runtime.exports.farmTimers(actual,0,60).ascensionCounterReal,60)
            }
        }
    }
    const paidVisit=runtime.exports.projectC15Visit(api,fresh,30)
    assert.ok(paidVisit.control.hold.challengecompletions[10]>0, 'ordinary pushes still attempt C10')
    assert.equal(paidVisit.control.seconds,30)
    assert.ok(runtime.exports.parseGameDataDecimal(paidVisit.control.hold.talismans.chronos.shard).gt(0))
    assert.equal(fresh.talismans.chronos.shard.mantissa,0)
    assert.ok(paidVisit.record>=fresh.challenge15Exponent)
    // The browser planner calls the control directly, without an exit
    // score. It must still account for investments funded by the push.
    const live=runtime.exports.projectC15Control(api,fresh)
    assert.equal(live.seconds,30)
    const decimal=runtime.exports.parseGameDataDecimal
    assert.ok(decimal(live.entry.talismans.chronos.shard).gt(0))
    const total=decimal(live.hold.stats.talismanShardsThisAscension)
    let accounted=decimal(live.hold.talismanShards)
    for (const [k,v] of Object.entries(live.hold.talismans)) {
        const invested=decimal(v.shard).minus(decimal(fresh.talismans[k].shard))
        accounted=accounted.plus(invested)
    }
    assert.ok(total.gt(0) && Math.abs(accounted.div(total).toNumber()-1)<1e-10,
        'the final shard stock and purchases share one scoring-pass budget')
    assert.equal(fresh.talismans.chronos.shard.mantissa,0)
    const noFortify={...fresh,autoFortifyToggle:false}
    api._updateGameData(noFortify)
    const manual=runtime.exports.projectC15Control(api,noFortify)
    assert.equal(manual.hold.talismans.chronos.shard.mantissa,0)
    // A fully invested farm and a fresh wallet start the same C15.
    // Turning off fortification may never retain the previous farm's levels.
    const invested={...fresh,talismans:fixture.talismans}
    const originalInvestment=JSON.stringify(invested.talismans)
    api._updateGameData(invested)
    assert.deepEqual(runtime.exports.projectC15Control(api,invested).entry.talismans,live.entry.talismans)
    const disabledInvested={...invested,autoFortifyToggle:false}
    api._updateGameData(disabledInvested)
    assert.deepEqual(runtime.exports.projectC15Control(api,disabledInvested).entry.talismans,manual.entry.talismans)
    assert.equal(JSON.stringify(invested.talismans),originalInvestment)
    api._updateGameData(invested)
    // A worker may finish on a losing neighbour. The selected growth
    // state, payout and challenge counts must match the single-thread run.
    await require('../farm-workers.cjs').withFarmWorkers(2,async (forSnapshot,t)=>{
        const source = {...invested,overfluxPowder:0,challenge15Exponent:paidVisit.record}
        const context = require('../planner-api.cjs').plannerAPI(t,source)
        const serial = await t.forecastFarm(context,source,60)
        // The first sweep in each wallet has the same numeric id. Interleave
        // them to make each worker reload the right wallet on refinement.
        const other = {...source,overfluxPowder:1e28,challenge15Exponent:paidVisit.record*2}
        const otherContext = require('../planner-api.cjs').plannerAPI(t,other)
        const otherSerial = await t.forecastFarm(otherContext,other,60)
        assert.notEqual(otherSerial.payout,serial.payout)
        const first=forSnapshot(source),second=forSnapshot(other)
        assert.equal(first.workerCount,2)
        assert.equal(first.idleWorkers(),2)
        const [parallel,otherParallel] = await Promise.all([first(context,source,60),second(otherContext,other,60)])
        assert.equal(second.idleWorkers(),2)
        assert.deepEqual(parallel,serial)
        assert.deepEqual(otherParallel,otherSerial)
    })
    api._updateGameData(fresh)
    const empty = Object.fromEntries(Object.keys(fixture.talismans.exemption).map(k=>[k,'0']));
    const legacy = {...fixture, firstOwnedCoin:1, autoFortifyToggle:true, talismanShards:'10',
        talismans:{...fixture.talismans,exemption:empty,chronos:empty}};
    const disabled = {...legacy,autoFortifyToggle:false};
    assert.equal(fortifyLegacyPlayer(api,disabled),disabled);
    const fortified = fortifyLegacyPlayer(api,legacy);
    // Exemption spends 1+1+2+4. Chronos cannot spend the original ten again.
    assert.equal(Number(fortified.talismanShards),2);
    assert.equal(Number(fortified.talismans.exemption.shard),8);
    assert.equal(Number(fortified.talismans.chronos.shard),0);
    assert.equal(legacy.talismanShards,'10');
    assert.equal(legacy.talismans.exemption.shard,'0');
    // At level one, adding a price to zero can return the shared Decimal.
    // Mutating one projection must not rewrite a later purchase price.
    const single = {...legacy,talismanShards:'1'};
    const first = fortifyLegacyPlayer(api,single).talismans.exemption.shard;
    assert.equal(Number(first),1);
    first.mantissa = 9;
    assert.equal(Number(fortifyLegacyPlayer(api,single).talismans.exemption.shard),1);
    api._updateGameData(data);
    assert.throws(() => buildC15ProductionModel(api, fixture), /Enter Challenge 15/);
    const model = buildC15ProductionModel(api, data);
    const initial = predictC15Coins(model, 0);
    assert.equal(initial.coinsThisAscensionLog10, 1000);
    assert.equal(initial.record, 1e30);
    assert.throws(() => predictC15Coins(model, Infinity), /duration/);
    assert.throws(() => predictC15Coins(model, 1, [{ seconds: 2, challenge: 9, completions: model.completions }]), /transition/);
    assert.ok(initial.score >= 1000);
    const run = model.createProductionRun();
    run.enter(1);
    assert.equal(run.amount(1), 2);
    assert.deepEqual(run.score(), initial, 'a lower reset preserves all coins already earned through C15');
    // The entry had a producer. A lower reset clears it until the next
    // autobuyer pass, which must also refresh the cached production logs.
    run.advance(.025, model.completions);
    assert.equal(run.amount(1), 2);
    run.advance(.025, model.completions);
    run.advance(.025, model.completions);
    assert.ok(run.amount(1) > 2);
    run.enter(9);
    run.advance(.025, model.completions);
    assert.equal(run.amount(9), 2);
    assert.deepEqual(predictC15Coins(model, 0, [{ seconds: 0, challenge: 9, completions: model.completions }]), initial);
    assert.equal(data.currentChallenge.ascension, 15);
    assert.equal(data.coinsThisAscension, '1e1000');
    // A cached hold must not change any lower challenge relative to
    // building its inputs independently on the first tick.
    const visit = (production, challenge) => {
        const run = production.createProductionRun();
        if (challenge) run.enter(challenge);
        for (let i=0;i<40;i++) run.advance(.025,production.completions);
        return [run.score(),run.growthInputs(),run.amount(challenge)];
    };
    const reused = buildC15ProductionModel(api,data);
    for (const id of [0,3,10,6,9,1,2,4,5,7,8]) {
        assert.deepEqual(visit(reused,id),visit(buildC15ProductionModel(api,data),id));
    }
    const { estimateC15Push, sampleC15Growth, settledForgeKey } = runtime.exports;
    const baseForges = {platonicUpgrades:[],hepteracts:Object.fromEntries(['accelerator','acceleratorBoost','multiplier',
        'challenge','chronos','abyss','hyperrealism'].map(k=>[k,{BAL:10,TIMES_CAP_EXTENDED:1}]))};
    const key = (name,BAL,expansions=1) => settledForgeKey({...baseForges,hepteracts:{
        ...baseForges.hepteracts,[name]:{BAL,TIMES_CAP_EXTENDED:expansions}
    }},baseForges);
    const unchanged = key('chronos',10);
    assert.notDeepEqual(unchanged,key('chronos',11));
    assert.deepEqual(key('chronos',11),key('chronos',30,2));
    assert.deepEqual(key('hyperrealism',11),key('hyperrealism',24,2));
    for (const name of ['accelerator','acceleratorBoost','multiplier','challenge','abyss'])
        assert.notDeepEqual(key(name,11),key(name,12));
    assert.notDeepEqual(key('abyss',11),key('abyss',11,2));
    assert.throws(() => estimateC15Push(api, data, { hold:sampleC15Growth(data) }), /fresh C15 entry/);
    const zero = { ...data, coinsThisAscension: '0', runeLevels: Array(10).fill(0) };
    assert.throws(() => estimateC15Push(api, zero), /no-purchase control/);
    const sample = sampleC15Growth(data);
    assert.deepEqual(sample, sampleC15Growth({ ...data, coinsThisAscension:'1e3000',
        challenge15Exponent: 1e100, coinBuildings: Array(5).fill(1e40), hepteracts:{} }));
    assert.throws(() => estimateC15Push(api, zero, { hold:{ ...sample, singularity: -1 } }), /Different progression/);
    const { masteryGain } = runtime.exports;
    const sac = { reborn:195521, mastery:[10,10,10,9,7,5,4,1,0], particles:1e12 };
    const peak = 31855;
    assert.equal(masteryGain(sac, 8, peak, 0, 4478), 0);
    // Producer 6 and 8 each gain 40 orders of magnitude plus their per-unit speed boost.
    const expected = 80 + (peak-700)/16*Math.log10(1.25/1.21) + (peak-25000)/64*Math.log10(1.61/1.31);
    assert.ok(Math.abs(masteryGain(sac, 8, peak, 0, 4479)-expected)<1e-9);
    assert.equal(masteryGain({...sac,particles:0}, 8, peak, 0, 4479), 0);
    assert.equal(masteryGain(undefined, 8, peak, 0, 4479), 0);
    assert.equal(masteryGain(sac, 5, peak, 0, 4479), 0);
    assert.equal(masteryGain({...sac,reborn:200000}, 8, peak, 0, 1), 0);
    console.log('C15 resets, fresh entries, controls and ELO mastery thresholds passed.');

    for (const arg of process.argv.slice(2)) {
        const [savePath, referencePath] = arg.split('=');
        const save = JSON.parse(fs.readFileSync(savePath, 'utf8'));
        api._updateGameData(save);
        const start = performance.now();
        const realModel = buildC15ProductionModel(api, save);
        const initial = predictC15Coins(realModel, 0);
        const short = predictC15Coins(realModel, 1);
        const full = predictC15Coins(realModel, 120);
        const elapsedMs = performance.now() - start;
        assert.ok(Number.isFinite(full.score) && full.score >= short.score && short.score >= initial.score);
        console.log(path.basename(savePath), { initial, short, full, elapsedMs });
        if (referencePath) {
            const reference = JSON.parse(fs.readFileSync(referencePath, 'utf8'));
            const initialMultiplier = initial.score / Math.log10(Number(save.coinsThisAscension) + 1);
            assert.ok(Math.abs(initialMultiplier / reference.start.scoreMultiplier - 1) < 1e-12);
            const transitions = [];
            const completions = [...realModel.completions];
            for (const visit of reference.push.challenges) {
                if (visit.index >= 6) completions.fill(0, 1, 6);
                transitions.push({ seconds: visit.started / 1000, challenge: visit.index, completions: [...completions] });
                completions[visit.index] = visit.completed;
                transitions.push({ seconds: visit.finished / 1000, challenge: 0, completions: [...completions] });
            }
            const staged = predictC15Coins(realModel, reference.end.elapsedSeconds, transitions);
            console.log({ staged, nativeScore: reference.end.score, ratio: staged.score / reference.end.score });
        }
    }
}
module.exports = Object.assign(main, { bundle, instantiate });
if (require.main === module) main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
