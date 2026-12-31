const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

async function main() {
    const root = path.resolve(__dirname, '../..');
    const bundled = await esbuild.build({
        entryPoints: [path.join(root, 'src/mod/class/hs-modules/hs-hepteracts/hs-auto-orbs-plan.ts')],
        bundle: true, write: false, platform: 'node', format: 'cjs'
    });
    const runtime = new Module(path.join(root, 'auto-orbs-test-runtime.cjs'), module);
    runtime._compile(bundled.outputFiles[0].text, runtime.filename = path.join(root, 'auto-orbs-test-runtime.cjs'));
    const { cappedOrbBalance, autoOrbPurchase, ORB_COST, MAX_ORB_SPEND_FRACTION } = runtime.exports;

    // Independently expressed vanilla formula; each perk raises the cap by one (10 more Orb decades).
    const milestones = [1, 5, 10, 25, 50, 100, 200];
    const vanilla = (orbs, sing) => Math.min(1 + (orbs <= 1000 ? orbs * 0.0005 : 0.5 + 0.1 * Math.log10(orbs / 1000)),
        3 + milestones.filter(n => sing >= n).length);
    for (const [sing, target] of [[0, 1e18], [1, 1e28], [4, 1e28], [5, 1e38], [9, 1e38], [10, 1e48],
        [24, 1e48], [25, 1e58], [49, 1e58], [50, 1e68], [99, 1e68], [100, 1e78], [199, 1e78], [200, 1e88], [300, 1e88]]) {
        assert.equal(cappedOrbBalance(sing), target);
        const cap = vanilla(target, sing);
        assert.equal(cap, 3 + milestones.filter(n => sing >= n).length);
        assert.ok(vanilla(target / 10, sing) < cap);
        assert.equal(autoOrbPurchase(sing, target, 1e300), 0);
        assert.equal(autoOrbPurchase(sing, 0, 1e300), target);
    }
    assert.equal(autoOrbPurchase(200, 0, 249_999_999), 0);
    assert.equal(autoOrbPurchase(200, 0, 250_000_000), 1);
    assert.equal(autoOrbPurchase(200, 0, 749_999_999), 2);
    assert.equal(autoOrbPurchase(200, 0, 750_000_000), 3);
    assert.equal(autoOrbPurchase(0, 5e17, 1e100), 5e17);
    for (const invalid of [-1, NaN, Infinity, -Infinity]) {
        assert.equal(autoOrbPurchase(invalid, 0, 1e100), 0);
        assert.equal(autoOrbPurchase(200, invalid, 1e100), 0);
        assert.equal(autoOrbPurchase(200, 0, invalid), 0);
    }
    // Large exponent sweep: IEEE subtraction can debit a little more than the nominal cost.
    for (let exponent = 8; exponent <= 300; exponent++) {
        for (const mantissa of [1, 1.1, 1.23456789012345, 3.14159265358979, 9.99]) {
            const stock = Number(`${mantissa}e${exponent}`);
            for (const sing of [0, 100, 200]) {
                const orbs = cappedOrbBalance(sing) / 10;
                const amount = autoOrbPurchase(sing, orbs, stock);
                assert.ok(Number.isInteger(amount) && amount >= 0);
                const cost = amount * ORB_COST;
                assert.ok(cost <= stock * MAX_ORB_SPEND_FRACTION);
                assert.ok(stock - (stock - cost) <= stock * MAX_ORB_SPEND_FRACTION);
                assert.ok(orbs + amount <= cappedOrbBalance(sing));
            }
        }
    }
    console.log('Auto-craft Orbs: vanilla caps and hard budget checks passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
