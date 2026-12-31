const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const file = path.resolve(__dirname, '../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-advice.ts');
const runtime = new Module(file);
runtime._compile(require('esbuild').buildSync({
    entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text, file);
const { HSPlatonicShortage, waitingOnProduction } = runtime.exports;

const stock = ['cubes', 'tesseracts', 'hypercubes', 'platonics', 'abyssals'];
const quote = (...missing) => ({
    affordable: Object.fromEntries([...stock, 'offerings', 'obtainium'].map(k => [k, !missing.includes(k)]))
});
const shortage = (q, level = 40) => new HSPlatonicShortage(17, q, level);
const farm = /corruption 0/;
for (const missing of [['offerings'], ['offerings', 'obtainium'], ['obtainium']]) {
    const q = quote(...missing);
    const error = shortage(q);
    assert.ok(error instanceof Error && error instanceof HSPlatonicShortage);
    assert.match(error.message, /^Buy P4x2 manually/);
    assert.equal(waitingOnProduction(q), true);
    assert.equal(farm.test(error.message), missing.includes('offerings'));
    assert.equal(error.message.includes('Sacrifice ants'), missing.includes('offerings'));
    assert.equal(shortage(q, 0).message.includes('Sacrifice ants'), missing.includes('offerings'));
    assert.doesNotMatch(shortage(q, 0).message, farm);
    for (const resource of stock) {
        const blocked = quote(...missing, resource);
        assert.equal(waitingOnProduction(blocked), false);
        assert.doesNotMatch(shortage(blocked).message, farm);
        assert.doesNotMatch(shortage(blocked).message, /Sacrifice ants/);
    }
}
for (const unavailable of [undefined, quote()]) {
    assert.equal(waitingOnProduction(unavailable), false);
    assert.doesNotMatch(shortage(unavailable).message, farm);
}
