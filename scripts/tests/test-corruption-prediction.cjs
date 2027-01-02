const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const esbuild = require('esbuild');
const Decimal = require('break_infinity.js');
const { PRESETS, loadStubs } = require('../harness/lib/node-stubs.cjs');
const corruptionWorkerPlugin = require('../corruption-worker-plugin.cjs');

async function checkWorker(root, input, expected, capScore, oneCap) {
    const built = await esbuild.build({
        absWorkingDir: root,
        stdin: { contents: "import source from 'hs-corruption-worker-source'; output.source = source;" },
        bundle: true, write: false, platform: 'browser',
        plugins: [corruptionWorkerPlugin({ minify: true })],
    });
    const output = {};
    vm.runInNewContext(built.outputFiles[0].text, { output });
    let response;
    const self = { postMessage: message => { response = structuredClone(message); } };
    // MessageChannel initializes when GDS loads HSUtils. Calculations never use either port.
    vm.runInNewContext(output.source, { self, console, MessageChannel: class { port1 = {}; port2 = {}; } });
    const send = data => {
        self.onmessage({ data: structuredClone(data) });
        return response;
    };
    assert.match(send({ phase: 'detailed', levels: [expected.level] }).error, /not started/);
    assert.equal(send({ phase: 'prepare', input, includeBounds: true }).capScores[expected.level], capScore);
    assert.equal(send({ phase: 'scan', levels: [0] }).results[0].scoreLog10, -Infinity);
    assert.deepEqual(send({ phase: 'detailed', levels: [expected.level] }).results, [expected]);
    const prepared = send({ phase: 'prepare', input: oneCap.input, includeBounds: true });
    assert.equal(prepared.capScores[0], oneCap.capScore, 'the worker bounds payout with C8’s five starting completions');
    assert.equal(prepared.observed.completions[8], 5);
    const simulated = send({ phase: 'scan', levels: [0] }).results[0];
    assert.equal(simulated.completions[8], 5, 'a fast sweep keeps the native above-cap grant');
}

async function checkAdaptiveScan(scan) {
    const max = 141;
    const capScores = Array.from({ length: max + 1 }, (_, level) => level);
    const makeResult = (level, scoreLog10, c10) => ({ level, scoreLog10, completions: [...Array(10).fill(0), c10] });
    const fixture = capScores.map(level => makeResult(level, level < 50 ? level - Math.max(0, level - 42) * 2 : -Infinity, +(level < 50)));
    async function run(rows, bounds = capScores, observed) {
        const seen = new Set();
        const ranked = await scan(rows.length - 1, bounds, observed, async levels => levels.map(level => {
            assert.ok(!seen.has(level), `Level ${level} was searched twice`);
            seen.add(level);
            return rows[level];
        }));
        return { best: ranked.slice(0, 3).map(row => row.level), seen };
    }
    const ordinary = await run(fixture);
    assert.deepEqual(ordinary.best, [42, 41, 43], 'a tie prefers the lower level');
    assert.ok(ordinary.seen.size < 40, 'both losing tails can be pruned');
    const observed = { ...makeResult(135, 110, 1), observed: true };
    assert.deepEqual((await run(fixture, capScores, observed)).best, [135, 42, 41],
        'an observed run beyond the simulated C10 frontier can win');

    const recovery = [...fixture];
    recovery[53] = makeResult(53, 20, 1);
    recovery[121] = makeResult(121, 120, 1);
    assert.deepEqual((await run(recovery)).best, [121, 42, 41],
        'C10 returning in the boundary audit keeps the upper range in play');

    const locked = fixture.map(row => row.level < 60 ? { ...row, scoreLog10: -Infinity } : row);
    locked[121] = recovery[121];
    assert.deepEqual((await run(locked, capScores.map(level => level < 60 ? -Infinity : level))).best, [121],
        'an empty shortlist triggers a wider search for the chosen resource');
    const small = await run(fixture.slice(0, 8), capScores.slice(0, 8));
    assert.equal(small.seen.size, 8, 'small ranges are scanned in full');
}

async function main() {
    const root = path.resolve(__dirname, '../..');
    const base = './src/mod/class/hs-modules/hs-corruption-predictor/';
    const built = await esbuild.build({
        stdin: { contents: `export * from '${base}hs-corruption-prediction';
            export * from '${base}hs-corruption-adaptive-scan';
            export * from '${base}hs-corruption-prediction-model';
            export * from '${base}hs-corruption-coin-input';
            export * from '${base}hs-corruption-snapshot';
            export * from '${base}hs-corruption-production';
            export * from '${base}hs-corruption-generators';
            export * from '${base}hs-corruption-growth';
            export * from '${base}hs-corruption-research';
            export * from '${base}hs-corruption-sacrifices';
            export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';`, resolveDir: root, loader: 'ts' },
        bundle: true, write: false, platform: 'node', format: 'cjs',
        define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
        banner: { js: PRESETS.gds.banner },
        plugins: [{ name: 'gds-stubs', setup: build => loadStubs(build, PRESETS.gds.stubs) }],
    });
    const runtime = new Module(path.join(root, 'corruption-test-runtime.cjs'), module);
    runtime.filename = path.join(root, 'corruption-test-runtime.cjs');
    runtime.paths = module.paths;
    globalThis.window ??= globalThis;
    runtime._compile(built.outputFiles[0].text, runtime.filename);
    const { cappedCoinRateLog10, challengeRequirementLog10, predictCorruptionLevel, findOptimalCorruption, c9Advice,
        buildCorruptionPredictionModel, corruptionChallengeCaps, canEarnCorruptionTarget, corruptionMaxLevel, CORRUPTION_TARGET_ORDER,
        scanCorruptionAdaptively, corruptionCompletionCeilings, refineCorruptionWinner,
        HSGameDataAPI, buildCorruptionCoinInput,
        snapshotCorruptionData, projectCorruptionTributes, taxedProductionLog10, affordableProductionBuildings, acceleratorCostCurve, acceleratorBoostCostCurve,
        addProductionLogs, createCorruptionProductionRun, createCorruptionGrowth, effectiveFreeProduction } = runtime.exports;
    const { antELOBlessing, activateRebornELO } = runtime.exports;
    assert.equal(antELOBlessing(0, 0, 0, 0), 1);
    // Each tribute uses its own log10(1 + count), including beyond the
    // normal tribute softcaps. CU25 applies to the whole cube factor.
    assert.equal(antELOBlessing(1e40, 1e50, 1e25, 100), 81);
    assert.ok(Math.abs(antELOBlessing(999, 9999, 99999, 0) - (1 + .3 * (1 + .04 * 1.2))) < 1e-12);
    assert.equal(activateRebornELO(10, 500, 60), 70);
    assert.equal(activateRebornELO(95, 1000, 5), 100);
    assert.equal(activateRebornELO(95, 1000, 107), 200);
    // Crossing 10k increases the next interval from 100 to 1000.
    assert.equal(activateRebornELO(9990, 12000, 10 + 1.02 * (1000 + 1.02 * 50)), 11050);
    assert.equal(activateRebornELO(90, 202, 1e6), 200, 'cap the incoming budget before applying stage penalties');
    const {generatorUnlocked, advanceCoinGenerators} = runtime.exports;
    const unlocked = {prestige:true,generation:false,transcend:true};
    assert.ok(generatorUnlocked(101,unlocked));
    assert.ok(!generatorUnlocked(102,unlocked));
    assert.ok(generatorUnlocked(111,unlocked), 'C9 can recover conversions missing at the last reset');
    assert.ok(!generatorUnlocked(111,{...unlocked,transcend:false}));
    const ownedCoins = [10,0,0,0,100];
    const generatedCoins = Array(5).fill(-Infinity);
    const generators = Array(106).fill(1);
    // Reference the original full formula at the representable boundary.
    for (const a of [-Infinity, -1000, -0, 0, 2, 1e12, Infinity]) {
        for (const b of [-Infinity, a - 100, a - 16, a - 15.96, a - 15.95, a, a + 1, Infinity]) {
            const high = Math.max(a, b);
            const full = high === -Infinity ? high : high + Math.log10(1 + 10 ** (Math.min(a, b) - high));
            assert.equal(addProductionLogs(a, b), full);
            assert.equal(addProductionLogs(b, a), full);
        }
    }
    const generateCoins = (carry,seconds)=>advanceCoinGenerators(carry,seconds,ownedCoins,generatedCoins,generators,addProductionLogs);
    const carry = generateCoins(0,.025);
    assert.equal(generatedCoins[0],-Infinity);
    generateCoins(carry,.025);
    assert.deepEqual(generatedCoins,[2,2,2,2,1], 'U101-104 cascade before U105 adds purchased workers');
    const first = [...generatedCoins];
    generateCoins(0,.25);
    const batched = [...generatedCoins];
    generatedCoins.splice(0,5,...first);
    for(let i=0;i<5;i++) generateCoins(0,.05);
    assert.deepEqual(generatedCoins,batched);
    const {checkAntTimer, manualAntSettings, manualAntsWorthwhile, retryAntTiming} = runtime.exports;
    const toggles = {autoSacrificeEnabled:true, autobuyUpgrades:true, autoSacrificeThreshold:.1, autoSacrificeMode:1};
    const timer = changes => ({ants:{toggles:{...toggles,...changes}}});
    const original = timer({});
    assert.equal(checkAntTimer(original),true);
    for (const autoSacrificeThreshold of [0, 0.05]) {
        const fast = timer({autoSacrificeThreshold});
        const delayed = retryAntTiming(fast, 0);
        assert.equal(delayed.ants.toggles.autoSacrificeThreshold, 0.055);
        assert.ok(delayed.ants.toggles.autoSacrificeEnabled);
        assert.equal(fast.ants.toggles.autoSacrificeThreshold, autoSacrificeThreshold);
        assert.equal(retryAntTiming(fast, 1), undefined);
        for (const changes of [{autoSacrificeMode:0}, {autoSacrificeEnabled:false}, {onlySacrificeMaxRebornELO:true},
            {autoSacrificeThreshold:.051}, {autobuyUpgrades:false}])
            assert.equal(retryAntTiming(timer({autoSacrificeThreshold, ...changes}), 0), undefined);
    }
    assert.equal(checkAntTimer(manualAntSettings(original)),false);
    assert.equal(original.ants.toggles.autoSacrificeEnabled,true);
    for (const ignored of [{autoSacrificeMode:2},{autoSacrificeMode:3},{autoSacrificeThreshold:10},
        {onlySacrificeMaxRebornELO:true},{autobuyUpgrades:false}]) assert.equal(checkAntTimer(timer(ignored)),false);
    assert.equal(checkAntTimer(timer({autoSacrificeMode:0,autoSacrificeThreshold:10})),true);
    const auto = {scoreLog10:0,completions:[0,150,150]};
    assert.ok(manualAntsWorthwhile(auto,{...auto,scoreLog10:Math.log10(1.035)}));
    for (const score of [1.01,1.02,0,Infinity,NaN]) {
        assert.equal(manualAntsWorthwhile(auto,{...auto,scoreLog10:Math.log10(score)}),false);
    }
    assert.equal(manualAntsWorthwhile(auto,{scoreLog10:1,completions:[0,149,150]}),false);
    for (const tax of [0.1, 1, 3, 0.00001]) {
        const n = Math.floor(275 / (Math.log10(1.01) * tax)) - 1;
        const expected = n + 123 - Math.log10(1.01) * n * n / 550 * tax + 2 + Math.log10(40);
        assert.ok(Math.abs(cappedCoinRateLog10(tax, 123, 2) - expected) < Math.max(1, expected) * 1e-12);
    }
    const constantProduction = (rate, seen = [], visits = []) => () => {
        let challenge = 0, amount = -Infinity, visit;
        return {
            enter(next) { challenge = next; amount = -Infinity; visit = {challenge:next, seconds:0}; visits.push(visit); },
            advance(seconds, c) {
                if (!visit) this.enter(0);
                seen.push([challenge, ...c]);
                visit.seconds += seconds;
                amount = addProductionLogs(amount, rate + Math.log10(seconds));
            },
            amount() { return amount; },
        };
    };
    const model = {
        maxLevel: 6, caps: [0, ...Array(10).fill(10)], c10Reduction: 0,
        reincarnationReduction: 1, transcensionReduction: 1, c9c10Scaling: 1,
        createProductionRun: constantProduction(2.5e9 * 9 + 100),
        hyperchallenge: level => 2 ** level,
        rewardLog10: (level, c) => level * Math.log10(1.1) + c[10] * Math.log10(1.5),
    };
    for (const c of [0, 24, 25, 99, 100]) {
        assert.equal(challengeRequirementLog10(model, 1, c, 0), 10 * (1 + Math.min(c, 99)) ** 2 * 10 ** (Math.max(0, c - 99) / 15));
        assert.equal(challengeRequirementLog10(model, 10, c, 2), 2.5e9 * 4 * (1 + Math.min(c, 24)) ** 2 * 10 ** (Math.max(0, c - 24) / 12));
    }
    const best = findOptimalCorruption(model);
    const brute = Array.from({ length: 7 }, (_, level) => predictCorruptionLevel(model, level)).sort((a, b) => b.scoreLog10 - a.scoreLog10 || a.level - b.level)[0];
    assert.deepEqual(best, brute);
    assert.ok(best.level < model.maxLevel, 'the result may be below the maximum level');
    assert.equal(findOptimalCorruption({ ...model, createProductionRun: constantProduction(0) }), null, 'no C10 means no payout');
    const measured = [0, ...Array(10).fill(10)];
    assert.deepEqual(findOptimalCorruption({
        ...model, observed: { level: 6, completions: measured }, createProductionRun: constantProduction(0),
    }), { level: 6, completions: measured, scoreLog10: model.rewardLog10(6, measured), observed: true },
    'a completed run can outrank a lower simulated yield at the same level');
    assert.equal(findOptimalCorruption({ ...model, rewardLog10: () => 0 }).level, 0, 'ties prefer the easier level');
    assert.throws(() => findOptimalCorruption({ ...model, c9c10Scaling: 0 }));
    const shortlistModel = {
        ...model, caps: [0, ...Array(9).fill(0), 2], hyperchallenge: () => 1, rewardLog10: level => level,
        createProductionRun: level => constantProduction(level <= 3 ? 1e10 + 100 : 0)(),
        createDetailedProductionRun: level => constantProduction(level === 4 ? 1e10 + 100 : 0)(),
    };
    assert.equal(predictCorruptionLevel(shortlistModel, 4).completions[10], 0);
    assert.equal(findOptimalCorruption(shortlistModel).level, 4, 'the detailed pass can rescue a neighbor screened out on C10');
    const visited = [];
    assert.equal(findOptimalCorruption({
        ...shortlistModel, maxLevel: 20,
        createDetailedProductionRun(level) {
            visited.push(level);
            return constantProduction(level <= 12 ? 1e10 + 100 : 0)();
        },
    }).level, 12, 'growth can sustain C10 many levels above the fast shortlist');
    assert.deepEqual(visited, Array.from({ length: 14 }, (_, i) => i),
        'score each level once and stop at the first lost payout');

    // The page can already have a detailed score for the player's current level.
    // The quickbar must reach the same winner without that comparison.
    function climb({ lanes, current, limit = 70, ceiling = () => Infinity, score = level => level }) {
        const row = level => ({ level, scoreLog10: score(level), completions: [] });
        const initial = [53, 54, 55];
        const details = initial.map(row);
        if (current !== undefined) details.push(row(current));
        const search = refineCorruptionWinner(initial, details, row(54), limit, ceiling, lanes);
        let step = search.next();
        const probes = [];
        while (!step.done) {
            assert.ok(step.value.length <= lanes);
            probes.push(...step.value);
            step = search.next(step.value.map(row).reverse());
        }
        return { winner: step.value.level, probes };
    }
    for (const lanes of [1, 2]) {
        const settings = { lanes, score: level => level === 64 ? 60 : level };
        assert.equal(climb(settings).winner, 63, 'stop at the first decline even if the next result comes back first');
        const page = climb({ ...settings, current: 60 });
        assert.equal(page.winner, 63);
        assert.ok(!page.probes.includes(60), 'reuse the current level when reached');
        assert.equal(climb({ ...settings, current: 68 }).winner, 63, 'a distant comparison cannot bypass the decline');
        assert.equal(climb({ lanes, score: level => level === 56 ? 55 : level }).winner, 55, 'ties stop the climb');
        assert.deepEqual(climb({ lanes, limit: 56 }), { winner: 56, probes: [56] });
        assert.deepEqual(climb({ lanes, ceiling: () => 55 }), { winner: 55, probes: [] });
    }
    assert.equal(findOptimalCorruption({ ...shortlistModel, createDetailedProductionRun: constantProduction(0) }).level, 3,
        'a detailed pass with no usable payout falls back to the first scan');
    assert.equal(findOptimalCorruption({
        ...shortlistModel, rewardLog10: () => 1, createDetailedProductionRun: constantProduction(1e10 + 100),
    }).level, 0, 'the lower level also wins a detailed tie');
    // A real C9 trajectory can stay just below upgrade 13 in coarse
    // steps, then cap C9 immediately after purchasing it on a game tick.
    const thresholdRun = (coins, detailed, c10 = 10) => {
        let c9 = false;
        let elapsed = 0;
        let small = 0;
        const createProductionRun = () => ({
            enter(id) { c9 = id === 9; elapsed = small = 0; },
            advance(seconds) {
                if (c9 && elapsed >= 1 && seconds <= 0.025) small++;
                elapsed += seconds;
            },
            amount(id) { return id !== 9 ? 0 : small >= 4 ? 1e15 : coins; },
        });
        return predictCorruptionLevel({ ...model, createProductionRun,
            startingCompletions: [0, ...Array(8).fill(10), 1, c10],
        }, 0, 1, detailed);
    };
    const threshold = (...args) => thresholdRun(...args).completions[9];
    const delayed = thresholdRun(124.98, true);
    assert.ok(delayed.c9VisitSeconds > 1 && delayed.c9VisitSeconds < 1.2);
    assert.match(c9Advice(delayed, 0.2), /Auto Challenge/);
    assert.match(c9Advice(delayed), /C10/);
    assert.equal(c9Advice(delayed, 5), c9Advice(delayed), 'slow clears get a hint without blaming a longer timer');
    assert.equal(c9Advice({ ...delayed, observed: true }, 0.2), '');
    assert.equal(c9Advice(thresholdRun(119, true), 0.2), '', 'a failed visit is not a slow clear');
    assert.equal(c9Advice(thresholdRun(124.98, false), 0.2), '');
    const short = { ...delayed, c9VisitSeconds: 0.325 };
    assert.equal(c9Advice(short), '');
    assert.match(c9Advice(short, 0.2), /Auto Challenge/);
    assert.equal(c9Advice(short, 0.3), '', 'allow one tick of timer overshoot');
    assert.equal(threshold(124.98, true), 10);
    assert.equal(threshold(124.98, false), 1);
    assert.equal(threshold(124.98, true, 9), 1);
    assert.equal(threshold(119, true), 1);
    assert.equal(threshold(125, true), 1);

    // Check both clocks. A longer C9 may cross U13 within one attempt.
    // Time on a capped challenge is still elapsed time on the farm.
    function c9Budget(extraC9, interval = .25) {
        let clock = 0, attempt = 0, level, longest = 0;
        const createProductionRun = () => ({
            enter(id) { level = id; attempt = 0; },
            advance(dt) {
                clock += dt;
                if (level === 9) longest = Math.max(longest, attempt += dt);
            },
            amount(id) { return id !== 9 ? 0 : attempt >= 25 ? 1e15 : 120; },
        });
        const counts = predictCorruptionLevel({ ...model, createProductionRun,
            startingCompletions: [0, ...Array(8).fill(10), 1, 10],
        }, 0, 1, true, undefined, interval, extraC9);
        return [counts.completions[9], Math.round(clock), Math.floor(longest)];
    }
    assert.deepEqual(c9Budget(0), [1, 219, 20]);
    assert.deepEqual(c9Budget(40), [10, 259, 25]);
    assert.deepEqual(c9Budget(40, .05), [10, 259, 25]);
    assert.throws(() => c9Budget(-10), /interval/);
    assert.throws(() => c9Budget(40, 0), /interval/);

    const seen = [];
    predictCorruptionLevel({ ...model, createProductionRun: constantProduction(2.5e9 * 9 + 100, seen) }, 0);
    assert.ok(seen.some(row => row[0] === 10 && row[7] === 10), 'C6 bonuses carry into C10');
    assert.ok(seen.filter(row => row[0] === 10).length > 1, 'C10 gains update production before the next completion');
    assert.deepEqual(model.caps, [0, ...Array(10).fill(10)], 'search never writes its input caps');
    const omegaTicks = [];
    predictCorruptionLevel({
        ...model, singleCompletionPerTick: true, createProductionRun: constantProduction(1e20, omegaTicks),
    }, 0, 2);
    assert.deepEqual(omegaTicks.filter(row => row[0] === 1).slice(0, 6).map(row => row[2]), [0, 0, 1, 1, 2, 2],
        'Taxman’s Omega rule grants one completion per game tick, even at finer simulation resolution');

    // At 1e9 coins/s C1 needs 10 seconds: none of the three short visits
    // completes it, while the final long visit does. Other challenges are capped.
    const visits = [];
    const fourPass = predictCorruptionLevel({ ...model,
        caps: [0, 1, ...Array(9).fill(0)],
        createProductionRun: constantProduction(9, [], visits),
    }, 0);
    const attempts = visits.filter(visit => visit.challenge === 1).map(visit => visit.seconds);
    assert.deepEqual(attempts.slice(0, 3), [0.5, 0.5, 0.5], 'three short sweeps precede the long sweep');
    assert.ok(attempts[3] >= 10 - 1e-9 && attempts[3] <= 10.25, 'the final visit exits when the challenge caps');
    assert.ok(Math.abs(visits.reduce((seconds, visit) => seconds + visit.seconds, 0) - 219) < 1e-9,
        'all time is preserved, including the remainder of capped visits and gaps');
    assert.equal(fourPass.completions[1], 1);

    const limitedVisits = [];
    const limitedTicks = [];
    const limitedModel = {
        ...model, caps: [0, 25, ...Array(9).fill(0)], completionsPerTick: 11,
        createProductionRun: constantProduction(1e20, limitedTicks, limitedVisits),
    };
    const limitedResult = predictCorruptionLevel(limitedModel, 0, 2);
    assert.deepEqual(limitedTicks.filter(row => row[0] === 1).map(row => row[2]), [0, 0, 11, 11, 22, 22],
        'Instant Challenge I limits gains to eleven completions per game tick at level one');
    assert.equal(limitedResult.completions[1], 25);
    assert.ok(Math.abs(limitedVisits.reduce((seconds, visit) => seconds + visit.seconds, 0) - 364) < 1e-9,
        'the longer sweep preserves all visit time and gaps even when challenges cap early');

    const resetVisits = [];
    const resetResult = predictCorruptionLevel({
        ...limitedModel, caps: [0, 3, ...Array(9).fill(0)], completionsPerTick: 1, resetOnCompletion: true,
        createProductionRun: constantProduction(1e20, [], resetVisits),
    }, 0);
    assert.equal(resetVisits.filter(visit => visit.challenge === 1).length, 3,
        'without Instant Challenge I, each completion resets production');
    assert.equal(resetResult.completions[1], 3);

    const reference = require('../fixtures/gds-reference.json');
    const data = structuredClone(reference.base);
    data.highestchallengecompletions = [...data.challengecompletions];
    const api = new HSGameDataAPI({ moduleName: 'HSGameDataAPI', context: 'HSGameDataAPI' });
    api._updateGameData(data);
    const before = JSON.stringify(data);
    const normal = { ...data, currentChallenge: { transcension: 0, reincarnation: 0, ascension: 0 } };
    const coinInput = buildCorruptionCoinInput(api, normal, 0);
    assert.ok(coinInput.taxExponentWithoutRunes > 0);
    assert.ok(Number.isFinite(coinInput.globalSpeedLog10WithoutRunesAndBrick));
    assert.equal(JSON.stringify(data), before, 'input export never mutates the source save');
    assert.throws(() => buildCorruptionPredictionModel(api, { ...data, currentChallenge: { ...data.currentChallenge, ascension: 15 } }), /Leave/);
    assert.equal(JSON.stringify(data), before, 'refused predictions leave the save intact');
    assert.throws(()=>buildCorruptionPredictionModel(api, normal), /precision/, 'serialized Infinity is not silently treated as a smaller exponent');
    assert.throws(() => buildCorruptionPredictionModel(api, {
        ...normal, ascendShards: snapshotCorruptionData({ ascendShards: new Decimal('Infinity') }).ascendShards,
    }), /precision/, 'the game can revive serialized Infinity as a finite-looking sentinel');
    // The GDS fixture contains a serialized Infinity. Use an explicit synthetic finite
    // Decimal for integration testing; this is not a recovered player measurement.
    const finite = {...normal, ascendShards: {mantissa:1, exponent:1e18}};
    const finiteAPI = api.createCalculationSnapshot(finite);
    {
        const points = finiteAPI.synergismLevel.calculateAchievementPoints();
        assert.ok(points > finiteAPI.achievement.sumEarnedAchievementPoints());
        assert.equal(runtime.exports.corruptionProductionStats(finiteAPI, finite).achievementPoints, points,
            'Crystal and Mythos multipliers include progressive achievements');
    }
    {
        const { recoveredResearch } = runtime.exports;
        const fresh = structuredClone(finite);
        fresh.autoResearchToggle = true;
        fresh.autoResearchMode = 'cheapest';
        fresh.autoResearch = 1;
        fresh.cubeUpgrades[9] = fresh.cubeUpgrades[47] = 1;
        fresh.researches.fill(0);
        fresh.researches[200] = 100000;
        const projected = recoveredResearch(fresh);
        assert.equal(projected.filter(n => n > 0).length, 124, 'R200 and the 123 ascension-reset researches');
        assert.equal(projected[169], 100000);
        assert.equal(projected[193], 50);
        assert.equal(projected[153], 0, 'a missing persistent research stays missing');
        assert.equal(projected[140], 0, 'C10 reduction cannot be granted by recovery');
        assert.equal(recoveredResearch({ ...fresh, researches: projected }), projected);
        const snapshot = JSON.stringify(fresh);
        let stage;
        const model = buildCorruptionPredictionModel(api.createCalculationSnapshot(fresh), fresh, 'cubes',
            undefined, data => { stage = data; });
        model.createDetailedProductionRun(20);
        assert.deepEqual(stage.researches, projected);
        assert.equal(JSON.stringify(fresh), snapshot, 'recovery never modifies the input');
        for (const change of [{autoResearchToggle:false}, {autoResearchMode:'manual'}, {autoResearch:0},
            {cubeUpgrades:{}}, {researches:fresh.researches.with(200, 99999)}]) {
            const save = { ...fresh, ...change };
            assert.equal(recoveredResearch(save), save.researches);
        }
    }
    const blinded = structuredClone(finite);
    blinded.platonicUpgrades.fill(0);
    blinded.platonicUpgrades[6] = 10;
    blinded.platonicUpgrades[7] = 10;
    blinded.platonicUpgrades[8] = 5;
    const blindedAPI = api.createCalculationSnapshot(blinded);
    const blindedScaling = 1 - 3 * 0.025;
    assert.equal(blindedAPI.corruption.getCorruptionScaling(), blindedScaling,
        'three maxed qualifying Platonics reduce corruption scaling by 7.5%');
    assert.ok(Math.abs(blindedAPI.corruption.getCorruptionEffectNumber(49, 'construction')
        - 15 * 1.05 ** (49 * blindedScaling - 45)) < 1e-12,
    'level 49 uses the scaled corruption value and scaled endgame cutoff');
    const shopScaled = structuredClone(blinded);
    shopScaled.shopUpgrades.shopCorruptionScalingReduction = 1;
    const shopScaledAPI = api.createCalculationSnapshot(shopScaled);
    const combinedScaling = blindedScaling - 0.01;
    assert.equal(shopScaledAPI.corruption.getCorruptionScaling(), combinedScaling,
        'Blinded by the Light reduces scaling by another percentage point');
    assert.ok(Math.abs(shopScaledAPI.corruption.getCorruptionEffectNumber(49, 'construction')
        - (5 + 0.4 * (49 * combinedScaling - 20))) < 1e-12,
    'Blinded by the Light keeps corruption level 49 below the endgame cutoff');
    const actualModel = buildCorruptionPredictionModel(finiteAPI, finite);
    assert.equal(actualModel.completionsPerTick, Infinity);
    for (const instantChallenge of [0, 1]) {
        const earlyChallengeData = {
            ...finite, shopUpgrades: { ...finite.shopUpgrades, instantChallenge, instantChallenge2: 0 },
        };
        const earlyAPI = api.createCalculationSnapshot(earlyChallengeData);
        const earlyModel = buildCorruptionPredictionModel(earlyAPI, earlyChallengeData, 'cubes');
        assert.equal(earlyModel.completionsPerTick, 1 + 10 * instantChallenge);
        assert.equal(earlyModel.resetOnCompletion, instantChallenge === 0);
    }
    const inExalt = key => {
        const exalt = structuredClone(finite);
        exalt.insideSingularityChallenge = true;
        for (const status of Object.values(exalt.singularityChallenges)) status.enabled = false;
        exalt.singularityChallenges[key].enabled = true;
        return exalt;
    };
    const oneCapData = inExalt('oneChallengeCap');
    oneCapData.challengecompletions[8] = 5;
    oneCapData.challengecompletions[10] = 1;
    const oneCapAPI = finiteAPI.createCalculationSnapshot(oneCapData);
    const oneCapModel = buildCorruptionPredictionModel(oneCapAPI, oneCapData, 'cubes');
    assert.deepEqual(oneCapModel.caps, [0, ...Array(10).fill(1)]);
    assert.equal(oneCapModel.startingCompletions[8], 5);
    assert.equal(oneCapModel.observed.completions[8], 5);
    assert.equal(corruptionCompletionCeilings(oneCapModel.caps, oneCapModel.startingCompletions)[8], 5);
    const noQuarkData = inExalt('noQuarkUpgrades');
    noQuarkData.shopUpgrades = { ...noQuarkData.shopUpgrades, instantChallenge: 1, instantChallenge2: 1, challengeExtension: 5,
        shopMindPalace: 1, shopFreeRuneLevels: 1, challenge15Auto: 1, seasonPass3: 50 };
    noQuarkData.goldenQuarkUpgrades = {
        ...noQuarkData.goldenQuarkUpgrades, halfMind: { goldenQuarksInvested: 1.66e12, freeLevel: 0 },
    };
    const noQuarkAPI = finiteAPI.createCalculationSnapshot(noQuarkData);
    assert.equal(noQuarkAPI.quarkShop.getShopUpgradeEffects('instantChallenge2', 'unlocked'), true);
    assert.equal(noQuarkAPI.quarkShop.getShopLevel('challengeExtension'), 0);
    assert.equal(noQuarkAPI.quarkShop.getShopLevel('seasonPass3'), 0);
    assert.equal(noQuarkAPI.quarkShop.getShopLevel('shopMindPalace'), 1);
    // Utility purchases survive EX4. The shop effect still needs Wow Pass II.
    for (const [shop, invested, freeLevel, expected] of [
        [0,12500,0,false], [1,0,0,false], [1,12500,0,true], [1,0,1,true],
    ]) {
        const input = {
            ...noQuarkData,
            shopUpgrades: { ...noQuarkData.shopUpgrades, shopMindPalace: shop },
            goldenQuarkUpgrades: { ...noQuarkData.goldenQuarkUpgrades,
                wowPass2: { goldenQuarksInvested: invested, freeLevel } },
        };
        assert.equal(runtime.exports.hasFreeBuildings(finiteAPI.createCalculationSnapshot(input)), expected);
    }
    assert.equal(noQuarkAPI.quarkShop.getShopLevel('shopFreeRuneLevels'), 1);
    assert.equal(noQuarkAPI.quarkShop.getShopUpgradeEffects('challenge15Auto', 'unlocked'), true);
    assert.equal(noQuarkAPI.goldenQuark.getGQUpgradeEffect('halfMind', 'unlocked'), 1);
    const noQuarkModel = buildCorruptionPredictionModel(noQuarkAPI, noQuarkData, 'cubes');
    assert.equal(noQuarkModel.retainTranscensionCompletions, true);
    assert.equal(noQuarkModel.caps[10], actualModel.caps[10] - 10);
    for (const key of Object.keys(finite.singularityChallenges)) {
        const exalt = inExalt(key);
        const exaltAPI = api.createCalculationSnapshot(exalt);
        const model = buildCorruptionPredictionModel(exaltAPI, exalt, 'cubes');
        assert.ok(Number.isFinite(model.rewardLog10(0, model.caps)), key);
        const detailed = model.createDetailedProductionRun(0);
        detailed.enter(10);
        detailed.advance(0.025, model.startingCompletions);
        assert.ok(!Number.isNaN(detailed.amount(10)), key + ' detailed startup');
        exalt.challengecompletions[11] = 0;
        assert.throws(() => buildCorruptionPredictionModel(exaltAPI, exalt, 'cubes'), /Complete Challenge 11/, key);
    }
    const taxman = inExalt('taxmanLastStand');
    taxman.singularityChallenges.taxmanLastStand.completions = 8;
    assert.equal(buildCorruptionPredictionModel(api.createCalculationSnapshot(taxman), taxman, 'cubes').singleCompletionPerTick, true);
    {
        // A fresh EX9 farm cannot retain the previous run's Obtainium.
        // One large research grant is limited to 100 × current + 1.
        const input = structuredClone(taxman);
        input.autoSacrificeToggle = false;
        input.ants.toggles.autoSacrificeEnabled = false;
        input.researches[61] = 1;
        input.obtainium = '1e500';
        const ctx = api.createCalculationSnapshot(input);
        let stage;
        const growth = createCorruptionGrowth(ctx, input, 0, () => ({}), data => { stage = data; }, true);
        const grant = Math.floor(500 * ctx.calculateSingularityDebuff('Researches'));
        const c = Array(11).fill(0), u = Array(126).fill(0);
        growth.state(0, c, u);
        growth.advance(.025, 0, c, u, 100, 3, 150);
        assert.ok(Math.abs(stage.obtainium.log10() - Math.log10(grant * 101 + 1)) < 1e-10);
        // A coarse 100 ms estimate must give four separately capped grants.
        growth.advance(.1, 0, c, u, 100, 3, 150);
        assert.ok(Math.abs(stage.obtainium.log10() - Math.log10((grant + .01) * 101 ** 5 - .01)) < 1e-10);
        // Below the grant cap tier, every held Offering digit divides
        // ordinary Obtainium by 2.5 before it joins the current balance.
        input.singularityChallenges.taxmanLastStand.completions = 1;
        const research = withOfferings => {
            let projected, read;
            const run = createCorruptionGrowth(api.createCalculationSnapshot(input), input, 0, () => ({}),
                data => { projected = data; }, true, inspect => { read = inspect; });
            run.state(0, c, u);
            if (withOfferings) run.awardReset(0, c, u, 100);
            const digits = Math.max(0, Math.floor(read()) + 1);
            run.advance(.05, 0, c, u, 100, 3, 150);
            return { digits, log: projected.obtainium.log10() };
        };
        const full = research(false), taxed = research(true);
        assert.ok(taxed.digits > 0 && full.digits === 0);
        assert.ok(Math.abs(full.log - taxed.log - taxed.digits * Math.log10(2.5)) < 1e-10);
    }
    const limited = inExalt('limitedAscensions');
    limited.singularityChallenges.limitedAscensions.completions = 3;
    limited.ascensionCount = 19;
    assert.equal(api.createCalculationSnapshot(limited).calculateLimitedAscensionsDebuff(), 1);
    limited.ascensionCount++;
    assert.equal(api.createCalculationSnapshot(limited).calculateLimitedAscensionsDebuff(), 2);
    for (const [challenge, clears, count, penalty] of [[0, 0, 20, 2], [0, 100, 21, 4], [15, 0, 20, 2]]) {
        const input = structuredClone(limited);
        input.currentChallenge.ascension = challenge;
        input.challengecompletions[10] = clears;
        let stage;
        createCorruptionGrowth(api.createCalculationSnapshot(input), input, 0, () => ({}), data => { stage = data; });
        assert.equal(stage.ascensionCount, count);
        assert.equal(api.createCalculationSnapshot(stage).calculateLimitedAscensionsDebuff(), penalty);
        assert.equal(input.ascensionCount, 20);
    }
    function growthSample(autobuy, obtainium = '0', blessingEXP = '0', oneMind = false, modern) {
        const input = structuredClone(finite);
        input.autoSacrificeToggle = autobuy;
        if (modern) {
            delete input.autoSacrificeToggle;
            input.toggles = { ...input.toggles, 44: modern.enabled };
            input.autoRuneTargets = Array(10).fill(true);
            input.autoRuneTargets[0] = modern.first;
            if (modern.free) input.shopUpgrades.shopFreeRuneLevels = 1;
        }
        input.obtainium = obtainium;
        input.blessingEXP = ['0', '0', '0', '0', blessingEXP];
        input.goldenQuarkUpgrades = {
            ...input.goldenQuarkUpgrades, oneMind: { goldenQuarksInvested: oneMind ? 1.66e13 : 0, freeLevel: 0 },
        };
        input.cubeUpgrades[20] = 1;
        input.cubeUpgrades[48] = 1;
        input.ants.toggles.autobuyUpgrades = autobuy;
        input.ants.toggles.maxBuyUpgrades = true;
        input.ants.toggles.autoSacrificeEnabled = false;
        const original = JSON.stringify(input);
        const completions = Array(11).fill(0);
        const upgrades = Array(126).fill(0);
        let sampled;
        const growth = createCorruptionGrowth(api.createCalculationSnapshot(input), input, 0, (context, stage) => {
            sampled = {
                rune: stage.runeEXP[0].log10(),
                antSpeedUpgrade: stage.ants.upgrades[0],
                crumbs: stage.ants.crumbs.log10(),
                producedCrumbs: stage.ants.crumbsThisSacrifice.log10(),
                ascensionTime: stage.ascensionCounter,
            };
            return { globalSpeedLog10: 3, taxExponent: 1 };
        });
        growth.state(0, completions, upgrades);
        const reset = sampled;
        growth.advance(0.5, 0, completions, upgrades, 100, 3, 3);
        growth.awardReset(0, completions, upgrades, 100);
        growth.advance(1, 0, completions, upgrades, 100, 3, 3);
        growth.state(0, completions, upgrades);
        assert.equal(JSON.stringify(input), original, 'each detailed candidate owns its simulated player data');
        return { reset, after: sampled };
    }
    const automatedGrowth = growthSample(true);
    assert.equal(automatedGrowth.reset.antSpeedUpgrade, 25, 'the next ascension starts with its ant speed milestone');
    assert.equal(automatedGrowth.reset.crumbs, 100, 'the S20 ascension grant is 1e100 crumbs');
    assert.equal(automatedGrowth.reset.producedCrumbs, 0, 'the grant does not count toward the sacrifice threshold');
    assert.ok(automatedGrowth.after.rune > automatedGrowth.reset.rune, 'offering autobuy rebuilds rune EXP');
    assert.ok(automatedGrowth.after.antSpeedUpgrade > automatedGrowth.reset.antSpeedUpgrade, 'crumbs rebuild ant upgrades');
    const modernGrowth = (enabled, first, free = false) => growthSample(true, '0', '0', false, {enabled, first, free});
    assert.equal(modernGrowth(true, true).after.rune, automatedGrowth.after.rune, '4.4.3 rune automation rebuilds EXP');
    assert.equal(modernGrowth(false, true).after.rune, automatedGrowth.reset.rune, 'disabled rune automation');
    assert.equal(modernGrowth(true, false).after.rune, automatedGrowth.reset.rune, 'an excluded rune stays at its reset level');
    assert.ok(modernGrowth(false, false, true).after.rune > automatedGrowth.reset.rune, 'free rune levels ignore target switches');
    const manualGrowth = growthSample(false);
    assert.equal(manualGrowth.after.rune, manualGrowth.reset.rune, 'the detailed run respects disabled rune autobuying');
    assert.equal(manualGrowth.after.antSpeedUpgrade, manualGrowth.reset.antSpeedUpgrade, 'the detailed run respects disabled ant autobuying');
    assert.equal(growthSample(false, '0', '0', true).after.ascensionTime, 1.5e6,
        'One Mind advances the rune EXP clock by one million ascension seconds per real second');
    const blessedGrowth = growthSample(false, '1e100', '1e1000');
    const noObtainiumGrowth = growthSample(false, '0', '1e1000');
    assert.equal(growthSample(false, '1e100').after.producedCrumbs, manualGrowth.after.producedCrumbs);
    assert.ok(blessedGrowth.after.producedCrumbs > noObtainiumGrowth.after.producedCrumbs,
        'the Superior Intellect blessing converts Obtainium into ant production');
    // A real-time sacrifice at the minimum cooldown precedes the 50 ms
    // ant autobuy. The large batch and the just-short half-tick exercise
    // the same boundary as a truncated visit followed by its remaining gap.
    // S203 at C9. Seven nominally equal debits on this budget used to
    // leave zero in Chrome and about 1e103 offerings in Node.
    const { fragmentAllocation } = runtime.exports;
    const starting = 117.40195124928276;
    for (const balance of [starting, starting - 1e-12, starting + 1e-12]) {
        const split = fragmentAllocation(balance, 262.33285438090473, 1);
        assert.equal(split.offerings, balance - 15);
        assert.equal(split.counts.length, 7);
        assert.ok(Math.abs(split.counts[0] - (balance - Math.log10(7) - 2)) < 1e-12);
    }
    assert.equal(fragmentAllocation(200, 80, 1).obtainium, 65);
    assert.ok(Math.abs(fragmentAllocation(100, 200, .5).offerings - (100 - Math.log10(2))) < 1e-10);
    assert.equal(fragmentAllocation(100, 200, 0).offerings, 100);
    assert.equal(fragmentAllocation(100, 0, 1).offerings, 100);
    assert.ok(fragmentAllocation(100, 113, 1).offerings > 99, 'mixed resource limits leave genuine change');
    const small = fragmentAllocation(3, 25, 1);
    assert.ok(Math.abs(10 ** small.offerings - 900) < 1e-9, 'one affordable shard');
    function sampleRebuild(immediate, buyFragments) {
        const input = structuredClone(finite);
        input.stats = { ...input.stats, talismanShardsThisAscension: '1e800' };
        input.rareFragments = '1e700';
        input.autoSacrificeToggle = true;
        input.autoBuyFragment = buyFragments;
        input.buyTalismanShardPercent = 10;
        input.obtainium = '1e500';
        input.cubeUpgrades[48] = 1;
        input.cubeUpgrades[20] = 1;
        Object.assign(input.ants.toggles, { autobuyUpgrades: true, maxBuyUpgrades: true,
            autoSacrificeEnabled: immediate, autoSacrificeMode: 1, autoSacrificeThreshold: 0,
            onlySacrificeMaxRebornELO: false });
        const original = JSON.stringify(input);
        let stage;
        const run = createCorruptionGrowth(api.createCalculationSnapshot(input), input, 0, (_, projected) => {
            stage = projected;
            return { globalSpeedLog10: 3, taxExponent: 1 };
        });
        const c = Array(11).fill(0);
        const upgrades = Array(126).fill(0);
        run.state(0, c, upgrades);
        assert.ok(stage.stats.talismanShardsThisAscension.eq(0));
        assert.ok(stage.rareFragments.eq(0));
        for (const seconds of [0.025, 0.02499999999999984, 0.25, 0.25, 0.025, 0.025, 1]) {
            run.advance(seconds, 0, c, upgrades, 100, 3, 3);
        }
        assert.equal(JSON.stringify(input), original);
        return stage;
    }
    const immediate = sampleRebuild(true, true);
    assert.equal(immediate.ants.upgrades[2], 47, 'only the sacrifice grant funds the tax autobuyer');
    assert.equal(immediate.ants.upgrades[14], 0, 'minimum-cooldown sacrifices cannot bank the pre-sacrifice crumbs');
    const growing = sampleRebuild(false, true);
    assert.ok(growing.ants.upgrades[2] > immediate.ants.upgrades[2]);
    assert.ok(growing.stats.talismanShardsThisAscension.gt(0), 'automatic potion income funds fresh shards');
    assert.ok(growing.rareFragments.gt(0));
    assert.ok(sampleRebuild(false, false).stats.talismanShardsThisAscension.eq(0), 'respect disabled fragment buying');

    const targetData = {
        ...finite, challenge15Exponent: 0, highestchallengecompletions: [...finite.highestchallengecompletions],
        corruptions: { ...finite.corruptions, highestCleared: 4 },
    };
    targetData.highestchallengecompletions[13] = 0;
    targetData.highestchallengecompletions[14] = 0;
    const eligibleTargets = () => CORRUPTION_TARGET_ORDER.filter(target =>
        canEarnCorruptionTarget(api.createCalculationSnapshot(targetData), targetData, target, corruptionMaxLevel(targetData)));
    assert.deepEqual(eligibleTargets(), ['cubes', 'tesseracts'], 'C11 alone makes tesseracts the highest eligible objective');
    targetData.highestchallengecompletions[13] = 1;
    targetData.highestchallengecompletions[14] = 1;
    assert.equal(eligibleTargets().at(-1), 'hypercubes', 'platonic cubes need an allowed level of at least 11');
    targetData.corruptions.highestCleared = 18;
    targetData.challenge15Exponent = 1e15;
    assert.equal(eligibleTargets().at(-1), 'hepteracts', 'hepteracts require the C15 reward and an allowed level of at least 20');
    const octeractData = structuredClone(targetData);
    octeractData.corruptions.highestCleared = 60;
    octeractData.cubeUpgrades[39] = 10;
    octeractData.cubeUpgrades[70] = 1;
    octeractData.goldenQuarkUpgrades.octeractUnlock = { goldenQuarksInvested: 0, freeLevel: 0 };
    const lockedOcteracts = api.createCalculationSnapshot(octeractData);
    assert.equal(canEarnCorruptionTarget(lockedOcteracts, octeractData, 'octeracts', 60), false);
    octeractData.goldenQuarkUpgrades.octeractUnlock.goldenQuarksInvested = lockedOcteracts.goldenQuark.getGQUpgradeCumulativeCost('octeractUnlock', 1);
    octeractData.goldenQuarkUpgrades.divinePack = {
        goldenQuarksInvested: lockedOcteracts.goldenQuark.getGQUpgradeCumulativeCost('divinePack', 1), freeLevel: 0,
    };
    const octeractAPI = api.createCalculationSnapshot(octeractData);
    assert.equal(canEarnCorruptionTarget(octeractAPI, octeractData, 'octeracts', 34), false);
    assert.equal(canEarnCorruptionTarget(octeractAPI, octeractData, 'octeracts', 35), true);
    const octeractModel = buildCorruptionPredictionModel(octeractAPI, octeractData, 'octeracts');
    const hepteractComparison = buildCorruptionPredictionModel(octeractAPI, octeractData, 'hepteracts');
    const completions = [0, ...Array(10).fill(20)];
    const oneFewerC10 = [...completions];
    oneFewerC10[10]--;
    const octeractEffectiveLevel = octeractAPI.corruption.getEffectiveCorruptionLevel(60);
    const octeractTau = octeractAPI.goldenQuark.getGQUpgradeEffect('platonicTau', 'tauPower');
    const octeractGain = octeractModel.rewardLog10(61, oneFewerC10) - octeractModel.rewardLog10(60, completions);
    const cookieGain = (1 + 0.2 * (octeractEffectiveLevel + 1)) / (1 + 0.2 * octeractEffectiveLevel);
    const expectedOcteractGain = octeractTau * Math.log10(1.05 / 1.07 * cookieGain);
    assert.ok(Math.abs(octeractGain - expectedOcteractGain) < 1e-12 && octeractGain < 0);
    assert.ok(hepteractComparison.rewardLog10(61, oneFewerC10) > hepteractComparison.rewardLog10(60, completions),
        'the same increase can favor Hepteracts while hurting Octeract income');
    const withoutDivine = structuredClone(octeractData);
    withoutDivine.goldenQuarkUpgrades.divinePack.goldenQuarksInvested = 0;
    const withoutDivineModel = buildCorruptionPredictionModel(api.createCalculationSnapshot(withoutDivine), withoutDivine, 'octeracts');
    assert.ok(Math.abs(octeractModel.rewardLog10(60, completions) - withoutDivineModel.rewardLog10(60, completions)
        - 10 * octeractTau * Math.log10(1.3)) < 1e-12, 'Divine Pack caps at ten effective levels above 35');
    assert.deepEqual(corruptionChallengeCaps(api, data).slice(6), [150,150,150,150,150], 'all three GQ extensions contribute their missing 20 completions');
    const huge = { ...finite, ascendShards: Decimal.fromMantissaExponent_noNormalize(2, 1e90),
        nested: [{value: Decimal.fromMantissaExponent_noNormalize(3,1e100)}] };
    assert.equal(JSON.parse(JSON.stringify(huge)).ascendShards, 'Infinity');
    const preserved = snapshotCorruptionData(huge);
    assert.deepEqual(preserved.ascendShards, {mantissa:2,exponent:1e90});
    assert.deepEqual(preserved.nested[0].value, {mantissa:3,exponent:1e100});
    preserved.nested[0].value.exponent=1;
    assert.equal(huge.nested[0].value.exponent,1e100,'the cloned Decimal is isolated');

    const tributeInput = snapshotCorruptionData({
        ...data, wowCubes: { valueOf: () => 20 }, autoOpenCubes: true, openCubes: 50,
        autoOpenTesseracts: true, openTesseracts: 50, tesseractAutoBuyerToggle: false, wowTesseracts: 20,
        autoOpenHypercubes: false, autoOpenPlatonicsCubes: false,
        cubeBlessings: { accelerator: 0 }, tesseractBlessings: { accelerator: 0 },
        researches: Array(201).fill(0), cubeUpgrades: Array(81).fill(0),
    });
    tributeInput.researches[153] = 1;
    const withTributes = projectCorruptionTributes(tributeInput, {
        wowCubes: 180, wowTesseracts: 20, wowHypercubes: 0, wowPlatonicCubes: 0,
    });
    assert.equal(withTributes.tesseractBlessings.accelerator, 4, 'automatic opening uses the balance plus the payout');
    assert.equal(withTributes.cubeBlessings.accelerator, 68, 'opened tesseracts also grant cube tributes');
    assert.equal(tributeInput.cubeBlessings.accelerator, 0, 'projection leaves the input untouched');
    const taxedTributes = { ...tributeInput, singularityChallenges: taxman.singularityChallenges };
    const withoutPenalty = 68;
    const projected = projectCorruptionTributes(taxedTributes, {
        wowCubes: 180, wowTesseracts: 20, wowHypercubes: 0, wowPlatonicCubes: 0,
    });
    assert.ok(Math.abs(projected.cubeBlessings.accelerator
        - withoutPenalty / (1 + Math.log1p(340)) ** 3) < 1e-12,
        'Taxman reduces cube tributes after research and conversions');
    assert.equal(projected.tesseractBlessings.accelerator, 4, 'the tribute penalty is specific to opening Cubes');

    for (const tax of [0.1,1,0.0001]) for (const gross of [0,100,1e5,1e10]) {
        const flat=12;
        const n=Math.floor(275/(Math.log10(1.01)*tax))-1;
        const e=Math.max(0,Math.min(n+flat,Math.floor(Decimal.pow(10,gross).plus(1).log10()))-flat);
        const expected=Math.min(gross-Math.log10(1.01)*tax*e*e/550,n+flat-Math.log10(1.01)*tax*n*n/550);
        assert.ok(Math.abs(taxedProductionLog10(gross,flat,tax)-expected)<Math.max(1,Math.abs(expected))*1e-12);
    }
    assert.equal(affordableProductionBuildings(2,100,1.25,1000),1,'the initial 100 coins buy the first worker');
    assert.equal(effectiveFreeProduction(1e300,0,1e100,1e300),1,'the 1e300 cap is applied after the multiplier and before viscosity');
    assert.equal(effectiveFreeProduction(1000,500,2,100),30);
    for (const count of [1,25,1000,10000]) {
        const e=count<=1000?count:count+(count-1000)**2/1000;
        const budget=new Decimal(100/(1.25-1)).times(Decimal.pow(1.25,e).minus(1)).log10();
        assert.equal(affordableProductionBuildings(budget,100,1.25,1000),count);
    }
    const curve=acceleratorCostCurve(500,4,125,10000,1.32e6);
    for (const count of [1,125,1000,10000,50000,1e16]) {
        assert.ok(Math.abs(curve.affordable(curve.cost(count))-count)<=Math.max(1,count*1e-10));
    }
    const boostCurve=acceleratorBoostCostCurve(2);
    for(const count of [1,100,2000,50000,1e16]) assert.ok(Math.abs(boostCurve.affordable(boostCurve.cost(count))-count)<=Math.max(1,count*1e-10));
    const emptyStats={construction:1,coinExponent:1,antCoinsLog:0,buildingPowerResearch:1,buildingPowerExponent:1,
        speedRunePower:0,duplicationBoosts:0,freeAcceleratorMultiplier:1,freeMultiplierMultiplier:1,
        prismProductionLog:0,achievementPoints:0,hepteractAccelerators:0,hepteractMultipliers:0,acceleratorFinalMultiplier:1,multiplierFinalMultiplier:1,
        freeBoostMultiplier:1,totalRuneLevels:0,acceleratorsPerBoost:5,duplicationBlessing:1,prismCostReduction:0,prismSpiritCap:0,
        commonFragmentsLog4:0,multiplierCubeBlessing:1,thriftBlessingDelay:1};
    const earlyData={researches:Array(201).fill(0),cubeUpgrades:Array(81).fill(0),upgrades:Array(126).fill(0),
        unlocks:{},highestSingularityCount:0,goldenQuarks:0,prestigeCount:0,transcendCount:0,
        reincarnationPoints:'0',particleBuildings:Array(5).fill(0),challengecompletions:Array(16).fill(0)};
    const earlyOptions={data:earlyData,freeBuildings:false,level:0,stats:Array(11).fill(emptyStats),speedLog10:Array(11).fill(0),
        tax:()=>1e-20,constructionPenalty:1,viscosity:1,recession:1};
    const early=createCorruptionProductionRun(earlyOptions);
    early.enter(1); early.advance(1,Array(11).fill(0));
    assert.ok(Math.abs(early.amount(1)-Math.log10(110))<1e-10,'one worker earns ten coins per real second at speed one');
    const palace=createCorruptionProductionRun({...earlyOptions,freeBuildings:true});
    palace.enter(1); palace.advance(1,Array(11).fill(0));
    assert.ok(Math.abs(early.amount(9)-1)<1e-10,'the first worker normally spends the initial 100 coins');
    assert.ok(Math.abs(palace.amount(9)-Math.log10(110))<1e-10,'Mind Palace keeps the initial 100 coins and the worker earns ten');
    early.enter(6); early.advance(20,Array(11).fill(0));
    assert.equal(early.amount(6),-Infinity,'no mythos production does not grant capped C6');
    const earlyModel={...model,maxLevel:33,createProductionRun:()=>createCorruptionProductionRun(earlyOptions)};
    assert.equal(findOptimalCorruption(earlyModel),null,'a generous tax ceiling cannot create C10 production in an early state');
    assert.deepEqual(earlyData.upgrades,Array(126).fill(0),'simulated purchases do not mutate input upgrades');
    const grown=createCorruptionProductionRun({...earlyOptions,speedLog10:Array(11).fill(6)});
    grown.enter(1);
    for(let i=0;i<20;i++) grown.advance(0.025,Array(11).fill(0));
    assert.ok(grown.amount(1)>early.amount(1),'production grows through purchases when game time is available');
    const poor=structuredClone(earlyData);
    poor.upgrades[1]=1;
    const strongStats={...emptyStats,antCoinsLog:1e8};
    const normalRun=createCorruptionProductionRun({...earlyOptions,data:poor,stats:Array(11).fill(strongStats)});
    const recessed=createCorruptionProductionRun({...earlyOptions,data:poor,stats:Array(11).fill(strongStats),recession:1e-6,constructionPenalty:20});
    normalRun.enter(10); recessed.enter(10);
    for(let i=0;i<20;i++){normalRun.advance(0.025,Array(11).fill(0));recessed.advance(0.025,Array(11).fill(0));}
    assert.ok(normalRun.amount(10)>recessed.amount(10),'corruption reduces achievable C10 production even with the same tax ceiling');

    function c9CoinProduction(prismSpiritCap, tier4CrystalAutobuy) {
        const run = createCorruptionProductionRun({
            ...earlyOptions,
            stats: Array(11).fill({ ...strongStats, prismProductionLog: 100, prismSpiritCap }),
            freeCrystalProducers: [1, 1, 1, tier4CrystalAutobuy, 1],
        });
        run.enter(9);
        const completions = Array(11).fill(0);
        for (let i = 0; i < 20; i++) run.advance(0.025, completions);
        return run.amount(9);
    }
    assert.ok(c9CoinProduction(100, 1) > c9CoinProduction(0, 1), 'the tier 4 crystal autobuyer restores its coin exponent bonus inside C9');
    assert.equal(c9CoinProduction(100, 0), c9CoinProduction(0, 0), 'the tier 4 crystal upgrade requires its autobuy milestone');

    function c9WithMythosConversion(unlocked) {
        const data = structuredClone(earlyData);
        data.highestSingularityCount = 15;
        // Isolate U111 from the other generators. Transcension now
        // unlocks the whole group even when the saved upgrades are empty.
        data.unlocks = { prestige: true, transcend: false, reincarnate: true };
        data.researches[45] = 1;
        data.upgrades[111] = Number(unlocked);
        const run = createCorruptionProductionRun({
            ...earlyOptions, data, stats: Array(11).fill(strongStats), freeCrystalProducers: [1, 1, 1, 1, 1],
        });
        run.enter(9);
        const completions = Array(11).fill(0);
        for (let i = 0; i < 20; i++) run.advance(0.025, completions);
        return run.amount(9);
    }
    assert.ok(c9WithMythosConversion(true) > c9WithMythosConversion(false), 'mythos conversion increases crystal-backed coin production');

    const scoreCompletions=[0,400,400,400,400,400,150,150,150,150,150];
    const cubeModel=buildCorruptionPredictionModel(finiteAPI,finite,'cubes');
    const hepteractModel=buildCorruptionPredictionModel(finiteAPI,finite,'hepteracts');
    const tau=finiteAPI.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower');
    const effective=finiteAPI.corruption.getEffectiveCorruptionLevel(60);
    const cubeExpected=(Math.log10(1.05)+Math.log10((1+0.01*effective*finite.platonicUpgrades[1])/(1+0.01*(effective-1)*finite.platonicUpgrades[1])))*tau;
    assert.ok(Math.abs(cubeModel.rewardLog10(60,scoreCompletions)-cubeModel.rewardLog10(59,scoreCompletions)-cubeExpected)<1e-12);
    assert.ok(Math.abs(hepteractModel.rewardLog10(60,scoreCompletions)-hepteractModel.rewardLog10(59,scoreCompletions)-Math.log10(1.1)*tau)<1e-12);
    assert.equal(actualModel.rewardLog10(60,scoreCompletions),hepteractModel.rewardLog10(60,scoreCompletions),'hepteracts are the default objective');
    assert.equal(hepteractModel.rewardLog10(0,scoreCompletions),-Infinity,'free corruption levels do not bypass the raw-level hepteract unlock');
    const started = performance.now();
    const prediction = findOptimalCorruption(actualModel);
    assert.ok(prediction && prediction.level <= actualModel.maxLevel && prediction.completions[10] > 0);
    const refined=predictCorruptionLevel(actualModel,prediction.level,2,true);
    assert.deepEqual(refined.completions,prediction.completions,'the integration snapshot winner has stable completions at double resolution');
    const context = { ...finiteAPI.getCalculationContext(), pcoinLevels: { BASE_OFFERING_BUFF: 3 },
        talismanUnlocks: { exemption: false, wowSquare: true } };
    const transferred = HSGameDataAPI.fromCalculationContext(finite, context);
    assert.deepEqual(transferred.createCalculationSnapshot(finite).getTalismanProgressUnlocks(), context.talismanUnlocks);
    assert.equal(transferred.createCalculationSnapshot(finite).getPCoinUpgradeLevel('BASE_OFFERING_BUFF'), 3);
    const transferredModel = buildCorruptionPredictionModel(transferred, finite);
    const candidate = predictCorruptionLevel(transferredModel, prediction.level, 1, true);
    await checkWorker(root, { data: finite, context, target: 'hepteracts' }, candidate,
        transferredModel.rewardLog10(candidate.level, transferredModel.caps), {
            input: { data: oneCapData, context: oneCapAPI.getCalculationContext(), target: 'cubes' },
            capScore: oneCapModel.rewardLog10(0, corruptionCompletionCeilings(oneCapModel.caps, oneCapModel.startingCompletions)),
        });
    await checkAdaptiveScan(scanCorruptionAdaptively);
    assert.equal(JSON.stringify(data), before, 'a complete search leaves the reference save intact');
    console.log(`Reference snapshot: level ${prediction.level}, C10 ${prediction.completions[10]}, ${(performance.now() - started).toFixed(1)}ms`);
    console.log('Corruption prediction checks passed');
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
