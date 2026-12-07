const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({
    entryPoints: [path.join(__dirname, '../../src/mod/class/hs-modules/hs-quark-ledger/hs-quark-ledger-gains.ts')],
    bundle: true, write: false, format: 'cjs',
});
const loaded = { exports: {} };
new Function('module', outputFiles[0].text)(loaded);
const { extraQuarksFromLoadout, pendingBonusExpiry, quarkLedgerDebt, shouldCollectQuarks } = loaded.exports;

test('quark debt stays on each source when other sources overtake their records', () => {
    const rows = [{ awarded: 100, projected: 75 }, { awarded: 150, projected: 200 }, { awarded: 50, projected: 25 }];
    assert.equal(quarkLedgerDebt({ rows }), 50);
});

test('projected settlement keeps higher records and floors rewards per category', () => {
    const credited = { primary: 121, miscellaneous: 20 };
    const rows = [
        { category: 'primary', awarded: 100.2 },
        { category: 'primary', awarded: 21.3 },
        { category: 'miscellaneous', awarded: 20 },
    ];
    const project = values => ({ credited, rows: rows.map((row, i) => ({ ...row, projected: values[i] })) });
    assert.equal(extraQuarksFromLoadout(project([90, 22.8, 20.7]), project([91, 23.8, 20.9])), 1);
    assert.equal(extraQuarksFromLoadout(project([100, 25, 30]), project([100, 24, 30])), -1);
});

test('normal collection requires one percent and a minute, expiring bonus only needs a payable gain', () => {
    assert.equal(shouldCollectQuarks(99, 10_000, 60_000, false), false);
    assert.equal(shouldCollectQuarks(100, 10_000, 59_999, false), false);
    assert.equal(shouldCollectQuarks(100, 10_000, 60_000, false), true);
    assert.equal(shouldCollectQuarks(1, 10_000, 1_000, true), true);
    assert.equal(shouldCollectQuarks(0, 10_000, 1_000, true), false);
    assert.equal(shouldCollectQuarks(Infinity, 10_000, 60_000, true), false);
});

test('overlapping bells use the earliest pending expiry and skip expired or handled bells', () => {
    const ends = [1000, 3000, 2500, 4000];
    assert.equal(pendingBonusExpiry(ends, 1500, 0), 2500);
    assert.equal(pendingBonusExpiry(ends, 1600, 2500), 3000);
    assert.equal(pendingBonusExpiry(ends, 1600, 3000), Infinity);
    assert.equal(pendingBonusExpiry(ends, 4000, 0), Infinity);
});
