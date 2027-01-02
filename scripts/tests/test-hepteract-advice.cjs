const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const file = path.resolve(__dirname, '../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-advice.ts');
const runtime = new Module(file);
runtime._compile(require('esbuild').buildSync({
    entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text, file);
const { adviceStamp, adviceTransition, purchaseLines, targetReached, warnCubeOpening } = runtime.exports;

{
    const { farmingTips } = runtime.exports;
    const farm = { level: 62, payout: 100, seconds: 60, completions: [150, 150, 150] };
    const alt = { ...farm, payout: 102.5 };
    const before = { ...farm, level: 60, payout: 80 };
    assert.deepEqual(farmingTips(farm, before, alt, alt), [
        'Corruption 60 → 62 · ~+25% hepts/s', 'Auto Sacrifice → 5 real seconds · ~+2.5% hepts/s']);
    assert.match(farmingTips(farm, { ...before, payout: 5 })[0], /20× hepts\/s/);
    assert.match(farmingTips(farm, undefined, undefined, alt)[0], /manually.*2.5%/);
    for (const change of [{ seconds: 90 }, { level: 63 }, { completions: [150,149,150] },
        { payout: 100.9 }, { payout: NaN }, { payout: Infinity }]) {
        assert.deepEqual(farmingTips(farm, undefined, { ...alt, ...change }), []);
    }
    assert.deepEqual(farmingTips({ ...farm, payout: 0 }, before, alt, alt), []);
    assert.deepEqual(farmingTips(farm, { ...before, payout: 0 }), []);
}

{
    const { dailyResetDelay } = runtime.exports;
    const start = new Date(2026, 9, 25);
    const next = new Date(2026, 9, 26).getTime();
    const noon = new Date(2026, 9, 25, 12).getTime();
    const today = { dayCheck: start.toISOString() };
    assert.equal(dailyResetDelay(today, noon), (next - noon) / 1000);
    assert.equal(dailyResetDelay(today, next - 1500), 1.5);
    assert.equal(dailyResetDelay({ ...today, autoWarpCheck: true }, noon), undefined);
    for (const dayCheck of [null, 'bad', new Date(start.getTime() - 86400000).toISOString(),
        new Date(next).toISOString()]) {
        assert.equal(dailyResetDelay({ dayCheck }, noon), undefined);
    }
}

const { workerOptions } = require('../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-workers.cjs');
assert.deepEqual(workerOptions({}), { maximum: 2, automatic: 2, selected: 0, count: 2 });
for (const [hardwareConcurrency, automatic, maximum] of [
    [1, 2, 2], [4, 2, 2], [6, 3, 4], [8, 4, 6], [10, 5, 8], [12, 6, 10], [16, 6, 12], [64, 6, 12],
]) {
    const device = { hardwareConcurrency };
    assert.deepEqual(workerOptions(device, 0), { maximum, automatic, selected: 0, count: automatic });
    for (let n = 2; n <= maximum; n++) assert.equal(workerOptions(device, n).count, n);
    for (const n of [1, 2.5, '2', NaN, maximum + 1])
        assert.deepEqual(workerOptions(device, n), workerOptions(device));
}
assert.equal(workerOptions({ hardwareConcurrency: 16, deviceMemory: 2 }, 8).count, 2);
assert.equal(workerOptions({ hardwareConcurrency: 16, deviceMemory: 4 }, 8).count, 4);
assert.equal(workerOptions({ hardwareConcurrency: 16, deviceMemory: 8 }, 12).count, 12);

const p = {
    ascensionCount: 6, ascensionCounterReal: 61, challengecompletions: { 10: 5 }, wowAbyssals: 1e15,
    hepteracts: { chronos: { BAL: 60 } }, ants: { toggles: {} }, corruptions: { used: 35 },
    ambrosiaUpgrades: { someUpgrade: 1 },
};
const { farmingMode, risksAutoOmega } = require(path.join(path.dirname(file), 'hs-hepteract-exalt.cjs'));
const ex2 = { ...p, insideSingularityChallenge: true, highestSingularityCount: 247,
    singularityChallenges: { oneChallengeCap: { enabled: true, completions: 13 } },
    platonicUpgrades: { 15: 0 }, autoPlatonicUpgradesToggle: true };
const ex1 = { ...ex2, singularityChallenges: { noSingularityUpgrades: { enabled: true, completions: 0 } } };
const ex3 = { ...ex2, singularityChallenges: { limitedAscensions: { enabled: true, completions: 7 } } };
const ex4 = { ...ex2, singularityChallenges: { noQuarkUpgrades: { enabled: true, completions: 6 } } };
const ex5 = { ...ex2, singularityChallenges: { noOcteracts: { enabled: true, completions: 3 } } };
assert.equal(farmingMode(ex5), 'noOcteracts/3');
assert.equal(risksAutoOmega(ex5), false);
assert.equal(farmingMode({ ...ex5, insideSingularityChallenge: false }), undefined);
assert.equal(farmingMode(ex4), 'noQuarkUpgrades/6');
assert.equal(risksAutoOmega(ex4), false);
assert.equal(farmingMode({ ...ex4, insideSingularityChallenge: false }), undefined);
assert.equal(farmingMode(ex3), 'limitedAscensions/7');
assert.equal(risksAutoOmega(ex3), false);
assert.equal(farmingMode(p), 'ordinary');
assert.equal(farmingMode(ex1), 'noSingularityUpgrades/0');
assert.equal(farmingMode(ex2), 'oneChallengeCap/13');
assert.equal(farmingMode({ ...ex2, insideSingularityChallenge: false }), undefined);
for (const singularityChallenges of [{}, { ...ex2.singularityChallenges, ...ex1.singularityChallenges },
    { oneChallengeCap: { enabled: true } }, { limitedAscensions: { enabled: true, completions: -1 } },
    { noOcteracts: { enabled: true } }, { noAmbrosiaUpgrades: { enabled: true, completions: 0.5 } },
    { unknownExalt: { enabled: true, completions: 1 } }])
    assert.equal(farmingMode({ ...ex2, singularityChallenges }), undefined);
for (const key of ['noAmbrosiaUpgrades', 'limitedTime', 'sadisticPrequel', 'taxmanLastStand', 'barDependence']) {
    const active = { ...ex2, singularityChallenges: { [key]: { enabled: true, completions: 4 } } };
    assert.equal(farmingMode(active), key + '/4');
    assert.equal(risksAutoOmega(active), false);
    assert.equal(farmingMode({ ...active, insideSingularityChallenge: false }), undefined);
}
assert.equal(risksAutoOmega(ex1), false);
assert.equal(risksAutoOmega(ex2), true);
assert.equal(risksAutoOmega({ ...ex2, autoPlatonicUpgradesToggle: false }), false);
assert.equal(risksAutoOmega({ ...ex2, platonicUpgrades: { 15: 1 } }), false);
assert.equal(risksAutoOmega({ ...ex2, highestSingularityCount: 49 }), false);
assert.notEqual(adviceStamp(ex1).wallet, adviceStamp(ex2).wallet);
const warp = (overfluxPowder, dailyWarpActive, autoWarpCheck = true) =>
    adviceStamp({ ...p, overfluxPowder, dailyWarpActive, autoWarpCheck });
assert.equal(warp(25025, false).key, warp(25000, true).key);
assert.notEqual(warp(25024, false).key, warp(24999, true).key);
assert.notEqual(warp(25026, false).key, warp(25000, true).key);
assert.notEqual(warp(25025, false).key, warp(25000, false).key);
assert.notEqual(warp(25025, false, false).key, warp(25000, true, false).key);
const farming = adviceStamp(p);
const {remainingChallenges,c13Recovery} = runtime.exports;
const visit = {action:'challenges',targets:[{id:11,target:55},{id:13,target:60}]};
assert.deepEqual(remainingChallenges(visit,{11:55,13:42}),[visit.targets[1]]);
assert.deepEqual(remainingChallenges(visit,{11:57,13:60}),[]);
assert.match(c13Recovery(1),/C6 once.*C9 once/);
assert.doesNotMatch(c13Recovery(4),/C6/);
assert.match(c13Recovery(19),/C9 once/);
assert.doesNotMatch(c13Recovery(20),/C9/);
assert.notEqual(farming.key, adviceStamp({...p, challengecompletions: {...p.challengecompletions, 13: 22}}).key);
assert.notEqual(adviceStamp(p, { reducers: true }).wallet, adviceStamp(p, { reducers: false }).wallet);
assert.notEqual(adviceStamp(p, { bar: { level: 1 } }).key, adviceStamp(p, { bar: { level: 2 } }).key);
{
    const { spendingResearch } = runtime.exports;
    const researches = Array(201).fill(7);
    const player = { researches, challengecompletions: Array(11).fill(1) };
    const projected = spendingResearch(player, false, 1);
    assert.deepEqual(projected, researches.map((v, i) => [106, 107, 118].includes(i) ? 0 : v));
    assert.deepEqual(researches, Array(201).fill(7));
    assert.equal(spendingResearch(player, true, 1), researches);
    assert.equal(spendingResearch(player, false, 0), researches);
    assert.equal(spendingResearch({ ...player, researches: projected }, false, 1), projected);
    player.challengecompletions[10] = 0;
    assert.equal(spendingResearch(player, false, 1), researches);
}

{
    const { reducerHelps, spendingHint } = runtime.exports;
    const equipped = { forge: 20, platonic: 8 };
    const alt = { prices: { forge: 10, platonic: 6 }, added: 2 };
    assert.equal(spendingHint(equipped, undefined, false), '');
    assert.match(spendingHint(equipped, alt, false), /50% less .*Ratios .*Use singularity reducers/);
    const talisman = { prices: { forge: 19.999, platonic: 8 }, added: 0 };
    assert.match(spendingHint(equipped, talisman, true), /<0.1% less .*Also swap/);
    assert.match(spendingHint(equipped, talisman, false), /both reducer options/);
    for (const prices of [equipped, { forge: 10, platonic: 9 }, { forge: NaN, platonic: 8 }])
        assert.equal(spendingHint(equipped, { ...alt, prices }, false), '');
    const live = { forge: 3, platonic: 4 };
    const lower = { forge: 2, platonic: 3 };
    assert.equal(reducerHelps([], live, lower), false);
    assert.equal(reducerHelps([{ orbs: 100 }, { expand: 'chronos' }], live, lower), false);
    assert.equal(reducerHelps([{ craft: 'abyss', units: 1 }], live, lower), true);
    assert.equal(reducerHelps([{ upgrade: 20 }], live, lower), true);
    assert.equal(reducerHelps([{ upgrade: 20 }], live, { ...lower, platonic: 4 }), false);
    assert.equal(reducerHelps([{ craft: 'chronos', units: 100 }], live, live), false);
}
const bars = { ...p, insideSingularityChallenge: true, singularityChallenges: { barDependence: { enabled: true, completions: 4 } },
    purpleReactor: { redAmbrosiaBarPointPercentage: 10 }, ascensionCounterReal: 12.7, ascensionCounterRealReal: 207.5 };
const stamp = adviceStamp(bars);
assert.equal(stamp.elapsed, 207.5);
assert.equal(stamp.credit, 0);
assert.equal(adviceStamp({ ...bars, ascensionCounterReal: 300 }).credit, 0);
const added = adviceStamp({ ...p, ascensionCounterReal: 300, ascensionCounterRealReal: 120 });
assert.equal(added.credit, 180);
assert.equal(added.key, farming.key);
assert.equal(adviceTransition(stamp, adviceStamp({ ...bars, ascensionCounterReal: 13.35, ascensionCounterRealReal: 208 })).changed, false);
assert.equal(adviceTransition(stamp, adviceStamp({ ...bars, ascensionCounterRealReal: 0 })).changed, true);
assert.equal(adviceTransition(stamp, adviceStamp({ ...bars, purpleReactor: { redAmbrosiaBarPointPercentage: 20 } })).changed, true);
assert.deepEqual(adviceTransition(undefined, farming), { changed: true, settle: false });
p.ascensionCounterReal++;
p.challengecompletions[10]++;
assert.deepEqual(adviceTransition(farming, adviceStamp(p)), { changed: false, settle: false });
assert.ok(adviceTransition(farming, { ...farming, elapsed: 0 }).changed);
assert.ok(adviceTransition(farming, { ...farming, count: 7 }).changed);
assert.ok(adviceTransition(farming, { ...farming, cleared: false }).settle);

p.challengecompletions[10] = 0;
p.ascensionCount++;
p.ascensionCounterReal = 0.1;
p.wowAbyssals = 3e15;
const bank = adviceStamp(p);
assert.ok(adviceTransition(farming, bank).settle);
assert.ok(adviceTransition(undefined, bank).settle);
assert.deepEqual(adviceTransition(bank, adviceStamp(p)), { changed: false, settle: false });
p.hepteracts.chronos.BAL++;
const bought = adviceStamp(p);
assert.ok(adviceTransition(bank, bought).settle);
p.ambrosiaUpgrades.someUpgrade++;
assert.ok(adviceTransition(bought, adviceStamp(p)).settle);

const plan = { kind: 'reset', targetStock: 1e15, goal: 5e15 };
assert.equal(targetReached(plan, 1e15), true);
assert.equal(targetReached(plan, 0), false);
// An affordable first estimate must not flash "Ascend now". A funded
// AOAG bill still takes precedence while the full comparison is running.
assert.equal(targetReached({ ...plan, confirming: true }, 1e15), false);
assert.equal(targetReached({ ...plan, confirming: true }, 5e15), true);
const peak = { ...plan, reason: 'peak', wait: 17 };
assert.equal(targetReached(peak, 1e15 - 1, 16.95), false);
assert.equal(targetReached(peak, 1e15 - 1, 17 - 1e-10), true);
assert.equal(targetReached(peak, 1e14, 19), true);
assert.equal(targetReached(plan, 1e14, 19), false);
assert.equal(targetReached(plan, 1e15 - 1), false);
assert.equal(targetReached(plan, 5e15), true);
assert.equal(targetReached({ kind: 'finish', goal: 5e15 }, 1e15), false);
const opening = { highestSingularityCount: 54, wowAbyssals: 0, autoOpenCubes: true, openCubes: 100 };
assert.equal(warnCubeOpening(opening, plan, 5e15), true);
assert.equal(warnCubeOpening(opening, plan, 1e15), false);
assert.equal(warnCubeOpening({ ...opening, openCubes: 99 }, plan, 5e15), false);
assert.equal(warnCubeOpening({ ...opening, highestSingularityCount: 1 }, plan, 5e15), false);
assert.equal(warnCubeOpening({ ...opening, wowAbyssals: 5e15 }, plan, 5e15), false);

// A funded EX1 bank with Auto Cube Upgrades on. 68 rises from 16 to
// 194, leaving little for PU20. Waiting a fraction of a level can help.
const { autoUpgradeShortfall } = runtime.exports
const capped = [null,
    13,10,5,1,1,1,1,1,1,1,13,10,1,10,10,10,5,1,1,1,13,10,1,10,10,10,1,1,5,1,
    13,1,1,10,10,10,10,1,1,10,13,10,10,10,10,20,1,1,1,100000,
    1,900,100,900,900,20,3,1,400,10000,100,1,1,1,1,1,1,16,0
]
const payer = { highestSingularityCount: 103, cubeUpgrades: capped, wowCubes: 1e43,
    autoCubeUpgradesToggle: true, cubeUpgradesBuyMaxToggle: true, autoPlatonicUpgradesToggle: false }
const need = 2.109e46
const soon = 3.57971e48
assert.equal(autoUpgradeShortfall(payer, soon, need), true)
const row5 = [...capped, 0, 1, 1, 5, 1, 30]
const { cubeWindowShare } = runtime.exports
const near = { ...payer, cubeUpgrades: row5, wowCubes: 0 }
const step17 = 1e40 * 17 ** 3
const step18 = 1e40 * 18 ** 3
const availableShare = cubeWindowShare(near, step17, step17 + step18, step18 / 3)
assert.ok(Math.abs(availableShare - 2 / 3) < 1e-12)
assert.equal(cubeWindowShare(near,step17,step17 + step18,step18),0)
assert.equal(cubeWindowShare(near,step17,1e100,need),0)
// When CU69 is cheaper, the game pays 1e50 first and recalculates
// the number of CU68 levels. The original bulk quote here was level 447.
const with69 = { ...near, cubeUpgrades: row5.with(68, 0) }
const level101 = 1e40 * (101 * 102 / 2) ** 2
const to102 = 1e40 * 102 ** 3
const after69 = 1e50 + level101
assert.ok(Math.abs(cubeWindowShare(with69, after69, after69 + to102, to102 / 4) - 0.75) < 1e-10)
// If the last CU68 level was cheaper, CU69 can be bought second.
const last = { ...near, cubeUpgrades: row5.with(68, 999) }
assert.ok(Math.abs(cubeWindowShare(last, 9e49, 1.2e50, 1e49) - 2 / 3) < 1e-12)
assert.ok(Math.abs(cubeWindowShare({ ...last, wowCubes: 1e49 }, 8e49, 1.1e50, 1e49) - 2 / 3) < 1e-12)
assert.equal(cubeWindowShare({ ...last, cubeUpgrades: last.cubeUpgrades.with(69, 1) }, 9e49, 1.2e50, 1e49), 1)
assert.ok(Math.abs(cubeWindowShare({ ...last, cubeUpgrades: last.cubeUpgrades.with(68, 1000) },
    9e49, 1.1e50, 5e48) - 0.75) < 1e-12)
assert.equal(cubeWindowShare({...near,cubeUpgradesBuyMaxToggle:false},step17,step17 + step18,1e38),0)
assert.equal(cubeWindowShare(payer,step17,step17 + step18,1e38),0)
assert.equal(autoUpgradeShortfall({...payer,cubeUpgrades:row5}, soon, need, true), true)
for (let i=71;i<=75;i++)
    assert.equal(autoUpgradeShortfall({...payer,cubeUpgrades:row5.with(i,row5[i]-1)},soon,need,true),false)
assert.equal(autoUpgradeShortfall(payer, soon + 3e46, need), false)
assert.equal(autoUpgradeShortfall(payer, soon + 7.6e46, need), true)
for (const state of [{autoCubeUpgradesToggle:false}, {autoPlatonicUpgradesToggle:true}, {highestSingularityCount:49},
    {cubeUpgradesBuyMaxToggle:false}, {cubeUpgrades:capped.with(67,0)}, {cubeUpgrades:capped.with(68,1000)}])
    assert.equal(autoUpgradeShortfall({...payer,...state},soon,need),false)
for (const wrong of [0, NaN, undefined, -1, 1e100]) assert.equal(autoUpgradeShortfall(payer,wrong,need),false)
// Upgrade 69 wins the initial price sort. Level 68 must be repriced.
const buy69Only = {...payer,cubeUpgrades:capped.with(68,1000),wowCubes:0}
assert.equal(autoUpgradeShortfall(buy69Only,1e50,need),true)
assert.equal(autoUpgradeShortfall(buy69Only,1.1e50,need),false)
assert.equal(autoUpgradeShortfall({...buy69Only,cubeUpgrades:buy69Only.cubeUpgrades.with(69,1)},1e50,need),false)
assert.equal(autoUpgradeShortfall({...payer,wowCubes:0},1e50+soon,need),true)
assert.equal(autoUpgradeShortfall({...payer,wowCubes:0,cubeUpgrades:capped.with(68,60)},2.26981e45,1e45),true)

assert.deepEqual(purchaseLines([
    { craft: 'chronos', units: 45678 }, { expand: 'chronos' }, { orbs: 2 }, { upgrade: 15 },
]), ['Craft 45678 Chronos', 'Expand Chronos', 'Buy 2 Orbs', 'Buy Omega ×1']);
const { craftBatches, craftShare, immediateOrder, executableOrder, sameBank, purchaseTotals } = runtime.exports;
const steps = [
    { craft: 'chronos', units: 1000 }, { orbs: 2 }, { expand: 'chronos' }, { craft: 'chronos', units: 2000 },
    { craft: 'abyss', units: 1 }, { upgrade: 15 }, { craft: 'abyss', units: 1 },
];
const quote = { stage: 'wallet', stock: 231e6, actions: [{ action: 'buy', spent: 230500000, remaining: 5e5, steps }, {action:'push'}] };
assert.equal(immediateOrder(quote, quote.stock, 1), steps);
assert.equal(immediateOrder(quote, quote.stock + 1, 1), undefined);
assert.equal(immediateOrder(quote, quote.stock, 2), undefined);
for (const change of [{stage:'budget'}, {blocked:'materials'}, {actions:[{action:'push'}, ...quote.actions]},
    {actions:[{action:'buy AOAG'}]}, {actions:[]}, {actions:[{...quote.actions[0],steps:[{craft:'quark',units:23050}]}]}])
    assert.equal(immediateOrder({...quote,...change}, quote.stock, 1), undefined);
// S292. The cost reduction returns during pricing, but Auto craft happens
// after the next rune reset. Validate the original arithmetic at reset prices.
const banked = {...quote,autoCraft:true,forgePrice:1,platonicPrice:20};
{
    const { waitingOnProduction } = runtime.exports;
    const all = { cubes:true, tesseracts:true, hypercubes:true, platonics:true, abyssals:true, offerings:true, obtainium:true };
    assert.equal(waitingOnProduction(), false);
    assert.equal(waitingOnProduction({ affordable: all }), false);
    for (const key of ['offerings', 'obtainium']) {
        const affordable = { ...all, [key]:false };
        assert.equal(waitingOnProduction({ affordable }), true);
        for (const stock of ['cubes','tesseracts','hypercubes','platonics','abyssals'])
            assert.equal(waitingOnProduction({ affordable: {...affordable,[stock]:false} }), false);
    }
}
const onlyOrbs = { ...banked, stock: 5e5, actions: [{ action: 'buy', spent: 5e5, remaining: 0, steps: [{ orbs: 2 }] }] };
assert.deepEqual(executableOrder(onlyOrbs, 5e5, 2, 30), [{ orbs: 2 }]);
assert.equal(executableOrder(banked,quote.stock,.99981,19.99),steps);
assert.equal(executableOrder(banked,quote.stock,1,20),steps);
assert.equal(executableOrder(banked,quote.stock,1.001,20),undefined);
assert.equal(executableOrder(banked,quote.stock,1,21),undefined);
assert.equal(executableOrder(banked,quote.stock+1,1,20),undefined);
assert.equal(executableOrder({...banked,forgePrice:1.2},quote.stock,1,20),undefined);
assert.equal(sameBank(bank, {...bank,key:'new settings'}),true);
{
    const paid = { ...p, particleBuildings: [0,0,0,0,0] };
    const original = adviceStamp(paid);
    paid.particleBuildings[0] = 1;
    assert.ok(sameBank(original, adviceStamp(paid)), 'buying particles is still the paid run');
    for (const k of ['cubeOpenedDaily', 'tesseractOpenedDaily', 'hypercubeOpenedDaily', 'platonicCubeOpenedDaily']) {
        const after = adviceStamp({ ...paid, [k]: 100 });
        assert.equal(sameBank(original, after), false);
        assert.equal(original.key, after.key);
    }
    paid.particleBuildings = [...paid.particleBuildings];
    assert.equal(sameBank(original, adviceStamp(paid)), false, 'a C10-free reset ends spending authority');
}
{
    const paid = { ...p, challengecompletions: { 10: 0 }, dayCheck: '2026-01-01T00:00:00.000Z',
        autoWarpCheck: false, shopUpgrades: { powderAuto: 0, powderEX: 2 } };
    const original = adviceStamp(paid);
    for (const change of [{ autoWarpCheck: true }, { dayCheck: '2026-01-02T00:00:00.000Z' },
        { shopUpgrades: { powderAuto: 1, powderEX: 2 } }, { shopUpgrades: { powderAuto: 0, powderEX: 3 } }])
        assert.equal(sameBank(original,adviceStamp({ ...paid, ...change })),false);
    assert.ok(sameBank(original, adviceStamp({ ...paid, ascensionCounterReal: paid.ascensionCounterReal + 3 })));
    const done = { ...paid, platonicUpgrades: { 20: 1 } };
    assert.ok(sameBank(adviceStamp(done), adviceStamp({ ...done, autoWarpCheck: true })));
    assert.equal(sameBank(adviceStamp(done, {}, true), adviceStamp({ ...done, autoWarpCheck: true }, {}, true)), false);
}
assert.equal(sameBank(bank,bought),false);
const timedReward = {kind:'reset', targetStock:100, bonus:{at:8000,until:9900}, goal:500};
assert.equal(targetReached(timedReward, 100, 1e5, 7999),false);
assert.equal(targetReached(timedReward, 99, 1e5, 8000),false);
assert.equal(targetReached(timedReward, 100, 0, 8000),true);
assert.equal(targetReached(timedReward, 100, 1e5, 9900),false);
assert.equal(targetReached(timedReward, 500, 0, 7500),true);
assert.equal(sameBank(bank,{...bank,count:bank.count+1}),false);
assert.equal(sameBank(bank,{...bank,elapsed:0}),false);
assert.equal(sameBank(bank,{...bank,cleared:true}),false);
for (const key of ['autoFortifyToggle','autoBuyFragment','buyTalismanShardPercent','autoSacrificeToggle']) {
    const changed = adviceStamp({ ...p, [key]: key === 'buyTalismanShardPercent' ? 20 : true });
    assert.equal(sameBank(adviceStamp(p), changed), false);
    assert.ok(adviceTransition(adviceStamp(p), changed).settle);
}
const batches = craftBatches(steps);
{
    const { warpSafeBatches, needsOfferingFarm } = runtime.exports;
    const a = {key:'abyss', units:338, expansions:0}, o = {key:'orbs', units:871885, expansions:0};
    const o2 = {...o,units:9}, extra = {key:'chronos',units:3,expansions:0};
    const u = upgrade => ({upgrade});
    const before = [a,u(15),o,u(17),a,o2,u(18),u(19),extra,o];
    const moved = warpSafeBatches(before,0,1);
    assert.deepEqual(moved,[a,u(15),u(17),a,u(18),u(19),o,o2,extra,o]);
    assert.ok(needsOfferingFarm(moved,0) && needsOfferingFarm(moved,3));
    assert.deepEqual(before,[a,u(15),o,u(17),a,o2,u(18),u(19),extra,o]);
    assert.equal(warpSafeBatches(before,25,1),before);
    assert.equal(warpSafeBatches(before,0,0),before);
    for(const same of [[a,o,u(16),u(17)], [...before,u(20)], [o,u(17)], [a,u(17),o], [a,o,u(15)],
        [a,{...o,units:2502500},u(18)], [a,u(17)],[]]) assert.equal(warpSafeBatches(same,0,1),same);
    assert.deepEqual(warpSafeBatches([a,{...o,units:2502500},u(17)],0,.1),[a,u(17),{...o,units:2502500}]);
}
{
    const { needsOfferingFarm } = runtime.exports;
    const abyss = {key:'abyss', units:123, expansions:0};
    const orbs = {key:'orbs', units:42, expansions:0};
    for (const upgrade of [17,18,19]) {
        const order = [abyss,orbs,{upgrade:15},{upgrade},abyss,{upgrade:20}];
        assert.equal(needsOfferingFarm(order,0), false);
        assert.equal(needsOfferingFarm(order,1), true);
        assert.equal(needsOfferingFarm(order,4), false);
    }
    assert.equal(needsOfferingFarm([abyss,{upgrade:15}],0), false);
    assert.equal(needsOfferingFarm([orbs],0), false);
}
assert.deepEqual([...purchaseTotals([...batches,{upgrade:15}])],[['Chronos',3000],['Abyss',2],['Orbs',2],['Omega',2]]);
assert.deepEqual(batches, [{key:'chronos',units:3000,expansions:1}, {key:'abyss',units:1,expansions:0},
    {key:'orbs',units:2,expansions:0}, {upgrade:15}, {key:'abyss',units:1,expansions:0}]);
const auto = { wowAbyssals: quote.stock, overfluxOrbs: 2, singularityChallenges:{limitedAscensions:{completions:0}},
    hepteracts: { chronos: {BAL:0,TIMES_CAP_EXTENDED:0} } };
const share = craftShare(auto,batches[0],1);
assert.equal(Math.floor(Math.floor(auto.wowAbyssals * (share.percentage/100))/1e4),3000);
assert.equal(share.done(),false);
auto.hepteracts.chronos = {BAL:2000,TIMES_CAP_EXTENDED:1};
auto.wowAbyssals -= 3000 * 1e4;
assert.equal(share.done(),true);
assert.throws(()=>craftShare(auto,{...batches[0],expansions:0},1),/capacity/);
assert.throws(()=>craftShare({...auto,wowAbyssals:100},batches[1],1),/allocate/);
// S203. Buying Orbs first leaves 6,322,191,859,711.999 affordable
// Abyss units. The last expansion needs the full integer count.
{
    const price = 956.3158966145128, units = 6322191859712, orbs = 1090922451735063300;
    const bank = {wowAbyssals:8.773318706227113e23, overfluxOrbs:0,
        singularityChallenges:{limitedAscensions:{completions:7}},
        hepteracts:{abyss:{BAL:2**37,TIMES_CAP_EXTENDED:37}}};
    const [fill, powder] = craftBatches([{orbs},{craft:'abyss',units},...Array(4).fill({expand:'abyss'})]);
    assert.equal(fill.key,'abyss');
    const share = craftShare(bank,fill,price);
    assert.equal(share.units,units);
    bank.wowAbyssals -= share.units * price * 1e8;
    bank.hepteracts.abyss = {BAL:2**42,TIMES_CAP_EXTENDED:41};
    assert.ok(share.done());
    const last = craftShare(bank,powder,price);
    assert.equal(last.units,orbs-256);
    bank.wowAbyssals -= last.units*250000;
    bank.overfluxOrbs += last.units;
    assert.ok(last.done());
}
// S203. A near-total Chronos fill leaves less than the Orb quote by
// one floating point step of the starting wallet, many steps of the remainder.
{
    const initial = 3.062148343039516e24;
    const bank = {wowAbyssals:3.38846523540148e22, overfluxOrbs:0};
    const row = {key:'orbs',units:135538609416060290,expansions:0};
    const portion = craftShare(bank,row,956.3158966145128,initial);
    assert.equal(portion.units,135538609416059200);
    assert.equal(portion.percentage,100);
    assert.throws(()=>craftShare(bank,{...row,units:row.units+1e6},1,initial),/allocate/);
    bank.wowAbyssals -= portion.units*250000;
    bank.overfluxOrbs += portion.units;
    assert.ok(portion.done());
}
// S292. At 100% the native rounded price exceeds the balance after Chronos.
{
    const wallet = {wowAbyssals:1.6523021835137808e38,overfluxOrbs:2.6e33};
    const amount = 6.609208734055124e32;
    const nativeCount = pct => Math.floor(Math.floor(wallet.wowAbyssals * (pct / 100)) / 250000);
    assert.equal(nativeCount(100),amount);
    assert.ok(amount * 250000 > wallet.wowAbyssals);
    const portion = craftShare(wallet,{key:'orbs',units:amount,expansions:0},1,6.633504779832514e38);
    assert.equal(nativeCount(portion.percentage),portion.units);
    assert.ok(portion.units < amount && portion.units >= amount * (1 - 8 * Number.EPSILON));
    assert.ok(portion.units * 250000 <= wallet.wowAbyssals);
    assert.ok(!portion.done());
    wallet.wowAbyssals -= portion.units * 250000;
    wallet.overfluxOrbs += portion.units;
    assert.ok(portion.done());
}
// S225. The naive midpoint buys one extra Orb. Two doubles below it is exact.
const orbBank = { ...auto, wowAbyssals: 2.0442783916501083e23 };
const orbCount = 3489917235031274;
const orbShare = craftShare(orbBank, { key:'orbs', units:orbCount, expansions:0 }, 1);
assert.equal(Math.floor(Math.floor(orbBank.wowAbyssals * (orbShare.percentage / 100)) / 250000), orbCount);
// Here the percentage jumps from one short to one over. Keep the spare Orb's cost.
const skipped = 7999999999999976;
const under = craftShare(orbBank, { key:'orbs', units:skipped, expansions:0 }, 1);
assert.equal(Math.floor(Math.floor(orbBank.wowAbyssals * (under.percentage / 100)) / 250000), skipped - 1);
orbBank.wowAbyssals -= orbCount * 250000;
orbBank.overfluxOrbs += orbCount;
assert.ok(orbShare.done());
// On the last S225 farm a full Hyperrealism meter lies between two percentages.
// The higher one fills it exactly because Auto craft stops at full capacity.
const hyperBank = { ...auto, wowAbyssals: 1.2364639057074428e27,
    singularityChallenges:{limitedAscensions:{completions:1}},
    hepteracts: { hyperrealism: { BAL: 4398046511104000 - 1773129461932668, TIMES_CAP_EXTENDED:41 } } };
const hyperPrice = 9211.81464968961;
const hyperCount = 8370199228588668;
const full = craftShare(hyperBank, { key:'hyperrealism', units:hyperCount, expansions:1 }, hyperPrice);
assert.equal(Math.floor(Math.floor(hyperBank.wowAbyssals * (full.percentage / 100)) / (hyperPrice * 1e4)), hyperCount + 1);
hyperBank.wowAbyssals -= hyperCount * hyperPrice * 1e4;
hyperBank.hepteracts.hyperrealism = { BAL: 8796093022208000, TIMES_CAP_EXTENDED:42 };
assert.ok(full.done());
// On S203 a partial Challenge fill cannot rely on the capacity limit.
const challengeBank = { ...auto, wowAbyssals: 4.183263810469148e23,
    singularityChallenges:{limitedAscensions:{completions:1}},
    hepteracts: { challenge: { BAL: 274877906944000 - 32132216600891, TIMES_CAP_EXTENDED:37 } } };
const challengePrice = 956.3158966145128;
const partial = craftShare(challengeBank, { key:'challenge', units:5014030823528431, expansions:4 }, challengePrice);
assert.equal(Math.floor(Math.floor(challengeBank.wowAbyssals * (partial.percentage / 100)) / (challengePrice * 5e4)), 5014030823528430);
challengeBank.wowAbyssals -= 5014030823528430 * challengePrice * 5e4;
challengeBank.hepteracts.challenge = { BAL: 3195192211791539, TIMES_CAP_EXTENDED:41 };
assert.ok(partial.done());
// S260-scale amounts can lie between two representable percentage values.
// Ascension auto-craft must fund the upgrade despite that rounding.
const huge = { ...auto, singularityChallenges:{limitedAscensions:{completions:1}}, wowAbyssals: 3.2857484316095995e37,
    hepteracts: { abyss: { BAL: 0, TIMES_CAP_EXTENDED: 0 } } };
const units = 7.934e17;
const large = craftShare(huge,{key:'abyss', units, expansions:58},5.465e5);
const paid = Math.floor(Math.floor(huge.wowAbyssals * (large.percentage / 100))/(5.465e5 * 1e8));
assert.ok(paid >= units && paid - units < 1500);
// Several S293 P4x4 purchases round up before the final Abyss fill.
// Only previously verified overproduction can explain the smaller debit.
{
    const price = 2753956037.868818;
    const capacity = 2 ** 60;
    const surplus = 4096;
    const stock = 7.01458257489429e36;
    const bank = { ...huge, wowAbyssals:stock,
        hepteracts:{abyss:{BAL:surplus,TIMES_CAP_EXTENDED:59}} };
    const fill = {key:'abyss',units:capacity,expansions:0};
    assert.throws(()=>craftShare(bank,fill,price),/capacity/);
    const q = craftShare(bank,fill,price,stock,surplus);
    assert.equal(q.units,capacity-surplus);
    assert.throws(()=>craftShare(bank,{...fill,units:capacity+16384},price,stock,surplus),/capacity/);
    assert.throws(()=>craftShare(bank,{...fill,units:2*capacity},price,stock,capacity),/capacity/);
    bank.hepteracts.abyss.BAL = capacity;
    bank.wowAbyssals -= q.units*price*1e8;
    assert.ok(q.done());
    bank.hepteracts.abyss.TIMES_CAP_EXTENDED++;
    assert.ok(!q.done());
}
assert.throws(()=>craftBatches([{craft:'quark',units:3}]),/Invalid Auto/);
console.log('Hepteract advisor snapshot, reset, target and purchase order checks passed.');
