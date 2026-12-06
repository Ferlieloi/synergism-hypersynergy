const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({
    entryPoints: [path.join(__dirname, '../../src/mod/class/hs-modules/hs-autosing/hs-autosing-quarks.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
});
const loaded = { exports: {} };
new Function('module', outputFiles[0].text)(loaded);
const { readAutosingQuarkStats } = loaded.exports;

test('Auto-Sing reads the Ant ledger and keeps the full singularity total', () => {
    assert.deepEqual(readAutosingQuarkStats({
        quarkLedger: { awarded: { ants: 5.5 } },
        quarksThisSingularity: 40,
    }), { quarksFromAnts: 5.5, quarksThisSingularity: 40 });
    assert.equal(readAutosingQuarkStats({
        quarkLedger: { awarded: { ants: 0 } },
        ants: { quarksGainedFromAnts: 3 },
    }).quarksFromAnts, 0);
});

test('Auto-Sing can read older saves and handles absent quark counters', () => {
    assert.equal(readAutosingQuarkStats({ ants: { quarksGainedFromAnts: 3 } }).quarksFromAnts, 3);
    assert.deepEqual(readAutosingQuarkStats({ quarksThisSingularity: Infinity }), {
        quarksFromAnts: 0,
        quarksThisSingularity: 0,
    });
});
