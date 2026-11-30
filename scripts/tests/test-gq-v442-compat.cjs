const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

async function main() {
    const root = path.resolve(__dirname, '../..');
    const bundled = await esbuild.build({
        entryPoints: [path.join(root, 'src/mod/class/hs-core/gds/hs-gamedata-api-goldenQuark.ts')],
        bundle: true, write: false, platform: 'node', format: 'cjs',
        tsconfig: path.join(root, 'tsconfig.json'),
    });
    const runtime = new Module(path.join(root, 'gq-v442-test-runtime.cjs'), module);
    runtime._compile(bundled.outputFiles[0].text, runtime.filename = path.join(root, 'gq-v442-test-runtime.cjs'));
    const { GoldenQuarkHelper } = runtime.exports;
    const noChallenge = { enabled: false };
    const gameData = {
            quarkLedger: {},
            goldenQuarkUpgrades: {
                platonicDelta: { level: 1, goldenQuarksInvested: 2.5e11, freeLevel: 0 },
                platonicPhi: { level: 1, goldenQuarksInvested: 2e13, freeLevel: 0 },
                goldenQuarks1: { level: 0, goldenQuarksInvested: 0, freeLevel: 4 },
            },
            cubeUpgrades: Array(76).fill(0),
            highestSingularityCount: 0,
            singularityChallenges: {
                noSingularityUpgrades: noChallenge, sadisticPrequel: noChallenge,
                limitedAscensions: noChallenge, limitedTime: noChallenge,
            },
        };
    const api = {
        getGameData: () => gameData,
        getSavedUpgradeFreeLevel: upgrade => upgrade.freeLevel ?? 0,
        quarkShop: { getShopUpgradeEffects: () => 1 },
        octeract: { getOcteractUpgradeEffect: () => 0 },
        getFavoriteUpgradeMaxedDependencyCount: () => 0,
    };
    const helper = new GoldenQuarkHelper(api);

    assert.equal(helper.getGQUpgradeCumulativeCost('platonicDelta', 1), 2.5e11);
    assert.equal(helper.getGQUpgradeCumulativeCost('platonicPhi', 1), 2e13);
    assert.equal(helper.getGQUpgradeCumulativeCost('singCitadel2', 1), 2e16);
    assert.equal(helper.getGQUpgradeCumulativeCost('wowPass5', 1), 2e31);
    assert.equal(helper.getGQUpgradeEffect('platonicDelta', 'cubeMult'), 10);
    assert.equal(helper.getGQUpgradeEffect('platonicPhi', 'dailyCodes'), 50);
    assert.equal(helper.computeGQUpgradeFreeLevelSoftcap('goldenQuarks1'), 2);
    api.getGameData().cubeUpgrades[75] = 100;
    assert.equal(helper.computeFreeLevelMultiplierGQ(), 1.3);
    delete gameData.quarkLedger;
    assert.equal(helper.getGQUpgradeCumulativeCost('platonicDelta', 1), 5e9);
    assert.equal(helper.getGQUpgradeCumulativeCost('singCitadel2', 1), 1e14);
    console.log('GQ v4.4.2 compatibility checks passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
