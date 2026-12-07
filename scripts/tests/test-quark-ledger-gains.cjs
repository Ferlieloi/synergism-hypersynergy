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

test('quark debt stays on each source and is reported by category', () => {
    const rows = [
        { category: 'primary', awarded: 100, projected: 75 },
        { category: 'primary', awarded: 150, projected: 200 },
        { category: 'miscellaneous', awarded: 70, projected: 25 },
    ];
    assert.deepEqual(quarkLedgerDebt({ rows }), { primary: 25, miscellaneous: 45 });
});

test('projected settlement keeps higher records and floors rewards per category', () => {
    const credited = { primary: 121, miscellaneous: 20 };
    const rows = [
        { key: 'ants', category: 'primary', awarded: 100.2 },
        { key: 'cubes', category: 'primary', awarded: 21.3 },
        { key: 'export', category: 'miscellaneous', awarded: 20 },
    ];
    const project = values => ({ credited, rows: rows.map((row, i) => ({ ...row, projected: values[i] })) });
    assert.deepEqual(extraQuarksFromLoadout(project([90, 22.8, 20.7]), project([91, 23.8, 20.9])), { primary: 1, miscellaneous: 0 });
    assert.deepEqual(extraQuarksFromLoadout(project([100, 100, 20]), project([150, 21, 21])), { primary: 50, miscellaneous: 1 });
});

test('normal collection requires one percent in either category and a minute', () => {
    const credited = { primary: 1_000_000, miscellaneous: 10_000 };
    const qualifies = (primary, miscellaneous, elapsed = 60_000, expiry = false) =>
        shouldCollectQuarks({ primary, miscellaneous }, credited, elapsed, expiry);
    assert.equal(qualifies(9_999, 99), false);
    assert.equal(qualifies(0, 100, 59_999), false);
    assert.equal(qualifies(0, 100), true);
    assert.equal(qualifies(10_000, 0), true);
    assert.equal(qualifies(0, 1, 1_000, true), true);
    assert.equal(qualifies(0, 0, 1_000, true), false);
    assert.equal(qualifies(Infinity, NaN, 60_000, true), false);
});

test('overlapping bells use the earliest pending expiry and skip expired or handled bells', () => {
    const ends = [1000, 3000, 2500, 4000];
    assert.equal(pendingBonusExpiry(ends, 1500, 0), 2500);
    assert.equal(pendingBonusExpiry(ends, 1600, 2500), 3000);
    assert.equal(pendingBonusExpiry(ends, 1600, 3000), Infinity);
    assert.equal(pendingBonusExpiry(ends, 4000, 0), Infinity);
});
