const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { build } = require('esbuild')
const { PRESETS, loadStubs } = require('../harness/lib/node-stubs.cjs')
const { base } = require('../fixtures/gds-reference.json')

async function main() {
    const root = path.resolve(__dirname, '../..')
    const { outputFiles } = await build({
        stdin: {
            resolveDir: root,
            contents: `export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';
                export { AntUpgrades } from './src/mod/types/data-types/hs-gamedata-api-types';`,
        },
        bundle: true, write: false, platform: 'node', format: 'cjs',
        tsconfig: path.join(root, 'tsconfig.json'),
        define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
        banner: { js: PRESETS.gds.banner },
        plugins: [{ name: 'gds-stubs', setup: b => loadStubs(b, PRESETS.gds.stubs) }],
    })
    const file = path.join(root, 'gds-upgrade-test-runtime.cjs')
    const runtime = new Module(file, module)
    runtime.filename = file
    runtime.paths = module.paths
    globalThis.window ??= globalThis
    runtime._compile(outputFiles[0].text, file)
    const { HSGameDataAPI, AntUpgrades } = runtime.exports

    const player = structuredClone(base)
    const api = new HSGameDataAPI({ moduleName: 'HSGameDataAPI', context: 'HSGameDataAPI' })
    api._updateGameData(player)
    const ant = api.antUpgrade.getAntUpgradeEffectValue

    // Both properties use the same cached effect, even when revisiting a previous live state.
    const coinMultiplier = ant(AntUpgrades.Coins, 'coinMultiplier')
    const crumbExponent = ant(AntUpgrades.Coins, 'crumbToCoinExp')
    player.currentChallenge.ascension = 15
    assert.notEqual(ant(AntUpgrades.Coins, 'crumbToCoinExp'), crumbExponent)
    player.currentChallenge.ascension = 0
    assert.equal(ant(AntUpgrades.Coins, 'crumbToCoinExp'), crumbExponent)
    const crumbs = player.ants.crumbs
    player.ants.crumbs = '100'
    assert.notEqual(ant(AntUpgrades.Coins, 'coinMultiplier').toString(), coinMultiplier.toString())
    player.ants.crumbs = crumbs
    assert.equal(ant(AntUpgrades.Coins, 'coinMultiplier'), coinMultiplier)

    const antSpeed = ant(AntUpgrades.AntSpeed, 'antSpeed')
    player.researches[101] += 100
    assert.notEqual(ant(AntUpgrades.AntSpeed, 'antSpeed').toString(), antSpeed.toString())
    player.researches[101] -= 100
    assert.equal(ant(AntUpgrades.AntSpeed, 'antSpeed'), antSpeed)

    const antElo = ant(AntUpgrades.AntELO, 'antELO')
    player.ants.antSacrificeCount = 1
    assert.ok(antElo > 1)
    assert.equal(ant(AntUpgrades.AntELO, 'antELO'), 1)
    const globalSpeed = ant(AntUpgrades.Mortuus, 'globalSpeed')
    player.ants.upgrades[AntUpgrades.Mortuus] = 0
    assert.equal(ant(AntUpgrades.Mortuus, 'globalSpeed'), globalSpeed)
    api.clearCache()
    assert.equal(ant(AntUpgrades.Mortuus, 'talismanUnlock'), false)
    assert.equal(ant(AntUpgrades.Mortuus, 'globalSpeed'), 1)

    const shop = api.quarkShop
    const redLuck = mode => shop.getShopUpgradeEffects('shopRedLuck1', 'redLuck', mode)
    const luck = redLuck('normal')
    for (const mode of ['true_base', 'non_ambrosia', 'normal']) {
        const level = shop.getShopLevel('shopRedLuck1', mode)
        assert.equal(redLuck(mode), 0.05 * level)
        assert.equal(shop.getShopUpgradeEffects('shopRedLuck1', 'luckConversionRatio', mode), -0.01 * Math.floor(level / 20))
    }
    assert.ok(luck > redLuck('true_base'))
    assert.equal(redLuck('normal'), luck)

    const cubeMultiplier = () => shop.getShopUpgradeEffects('seasonPassZ', 'globalCubeMult')
    const seasonPassLevel = shop.getShopLevel('seasonPassZ')
    const initialMultiplier = cubeMultiplier()
    player.singularityCount++
    assert.equal(cubeMultiplier(), initialMultiplier)
    api.clearCache()
    assert.equal(shop.getShopLevel('seasonPassZ'), seasonPassLevel)
    assert.equal(cubeMultiplier(), 1 + 0.01 * seasonPassLevel * player.singularityCount)
    assert.notEqual(cubeMultiplier(), initialMultiplier)

    player.singularityChallenges.noQuarkUpgrades.enabled = true
    api._updateGameData(player)
    assert.equal(redLuck('normal'), 0)
    assert.equal(redLuck('true_base'), 0)

    console.log('gds upgrade caches: live dependencies, generation changes and shop modes match')
    process.exit(0)
}

main().catch(error => { console.error(error); process.exit(1) })
