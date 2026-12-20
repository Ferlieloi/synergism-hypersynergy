const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const esbuild = require('esbuild');
const { PRESETS, loadStubs } = require('../../../harness/lib/node-stubs.cjs');

async function main() {
    const root = path.resolve(__dirname, '../../../..');
    const base = './src/mod/class/hs-modules/hs-corruption-predictor/';
    const built = await esbuild.build({
        stdin: { contents: `export { sampleC15Growth, estimateC15Push, prepareC15Control, projectGrowth, estimateC15Hold, masteryGain } from '${base}hs-c15-settled';
            export * from '${base}hs-c15-farm';
            export { prepareManualC15 } from '${base}hs-c15-income';
            export { manualPlatonicPrice, prepareC15Forges, readC15Wallet } from '${base}hs-c15-forges';
            export { predictC15Coins } from '${base}hs-corruption-prediction';
            export { buildC15ProductionModel } from '${base}hs-corruption-prediction-model';
            export { computeFreeAntUpgradeLevels } from './src/mod/class/hs-core/gds/hs-gamedata-api-ant';
            export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';`, resolveDir: root, loader: 'ts' },
        bundle: true, write: false, platform: 'node', format: 'cjs',
        define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
        banner: { js: PRESETS.gds.banner },
        plugins: [{ name: 'gds-stubs', setup: build => loadStubs(build, PRESETS.gds.stubs) },
            { name: 'experimental-c15', setup(build) {
                build.onResolve({filter: /hs-c15-(settled|forges|income|farm)$/}, args => ({path: path.resolve(args.resolveDir, args.path + '.ts')}))
                build.onLoad({filter: /hs-(corruption-(prediction(-model)?|production)|c15-(settled|forges|income|farm))\.ts$/}, args => ({
                    loader: 'ts', contents: require('./read-overlay.cjs')(args.path),
                    resolveDir: path.dirname(args.path)
                }))
            }}],
    });
    const runtime = new Module(path.join(root, 'c15-production-test-runtime.cjs'), module);
    runtime.paths = module.paths;
    runtime._compile(built.outputFiles[0].text, runtime.id);
    if (require.main !== module) return runtime.exports;
    const { buildC15ProductionModel, predictC15Coins, HSGameDataAPI } = runtime.exports;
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
    assert.deepEqual(predictC15Coins(model, 0, [{ seconds: 0, challenge: 9, completions: model.completions }]), initial);
    assert.equal(data.currentChallenge.ascension, 15);
    assert.equal(data.coinsThisAscension, '1e1000');
    const { estimateC15Push, sampleC15Growth } = runtime.exports;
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
module.exports = main;
if (require.main === module) main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
