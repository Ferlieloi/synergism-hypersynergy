const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = path.resolve(__dirname, '../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-research.ts');
const { outputFiles } = require('esbuild').buildSync({
    entryPoints: [source], bundle: true, write: false, format: 'cjs',
});
const runtime = { exports: {} };
vm.runInNewContext(outputFiles[0].text, { module: runtime });
const { canRecoverResearch, recoveredResearch, projectSpeedResearch, speedResearchCostLog } = runtime.exports;

const data = {
    autoResearchToggle: true, autoResearchMode: 'cheapest', autoResearch: 1,
    highestSingularityCount: 20, cubeUpgrades: { 47: 1 },
    researches: Array.from({ length: 201 }, (_, i) => i === 200 ? 100000 : 0),
};
const caps = Object.freeze(recoveredResearch(data));

test('Speed research requires the same cheapest-first recovery settings as the base forecast', () => {
    assert.equal(canRecoverResearch(data), true);
    for (const change of [{ autoResearchToggle: false }, { autoResearch: 0 }, { autoResearchMode: 'manual' },
        { highestSingularityCount: 10 }, { cubeUpgrades: {} }, { researches: { 200: 99999 } }]) {
        const disabled = { ...data, ...change };
        assert.equal(canRecoverResearch(disabled), false);
        assert.equal(recoveredResearch(disabled), disabled.researches);
    }
});

test('Illiteracy can leave R200 capped while R174 and R189 are unaffordable', () => {
    const levels = caps.slice();
    projectSpeedResearch(levels, caps, 1043.61 - 1019.51);
    assert.equal(levels[121], 25);
    assert.equal(levels[134], 0);
    assert.equal(levels[174], 0);
    assert.equal(levels[189], 0);
    assert.equal(levels[200], 100000);
    assert.equal(levels[169], caps[169]);
    assert.equal(data.researches[121], 0);
});

test('Each affordable threshold buys exactly one more level on a private candidate', () => {
    const levels = caps.slice();
    let next = projectSpeedResearch(levels, caps, -Infinity);
    assert.equal(next, 21);
    for (const i of [121, 134, 136, 151, 164, 166, 174, 181, 189, 194, 196]) {
        assert.equal(levels[i], 0);
        for (let count = 1; count <= caps[i]; count++) {
            assert.equal(projectSpeedResearch(levels, caps, next - 1e-8), next);
            assert.equal(levels[i], count - 1);
            const previous = next;
            next = projectSpeedResearch(levels, caps, next);
            assert.equal(levels[i], count);
            assert.ok(next > previous);
            if (next === Infinity) assert.equal(previous, speedResearchCostLog(caps));
        }
    }
    assert.equal(next, Infinity);
    assert.deepEqual(levels, caps);
});
