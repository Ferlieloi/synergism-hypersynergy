// Isolated growth reuses fixed inputs between ticks. Check each mutable
// dependency against a fresh snapshot made from the same projected player.
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { PRESETS, loadStubs } = require('../harness/lib/node-stubs.cjs')

async function main() {
    const root = path.resolve(__dirname, '../..')
    const built = await require('esbuild').build({
        stdin: { resolveDir: root, contents: `
            export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api'
            export { AntUpgrades } from './src/mod/types/data-types/hs-gamedata-api-types'
            export { createCorruptionGrowth } from './src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-growth'
        ` },
        bundle: true, write: false, platform: 'node', format: 'cjs',
        define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
        banner: { js: PRESETS.gds.banner },
        plugins: [{ name: 'gds-stubs', setup: build => loadStubs(build, PRESETS.gds.stubs) }],
    })
    const runtime = new Module(path.join(root, 'growth-cache-test.cjs'), module)
    runtime.paths = module.paths
    runtime._compile(built.outputFiles[0].text, runtime.id)
    const { HSGameDataAPI, AntUpgrades, createCorruptionGrowth } = runtime.exports
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI', context:'HSGameDataAPI'})
    const p = structuredClone(require('../fixtures/gds-reference.json').base)
    p.ascendShards = '1e1000'
    p.challenge15Exponent = 0
    p.currentChallenge.ascension = 15
    p.highestchallengecompletions = [...p.challengecompletions]
    api._updateGameData(p)

    const stats = ctx => ({
        recordBonus: ctx.calculateChallenge15Reward('talismanBonus'),
        normal: ctx.talisman.getRuneBonusFromAllTalismansBatch(),
        base: ctx.talisman.getRuneBonusFromAllTalismansBatch('true_base'),
        rarity: ctx.talisman.getTalismanRarity('mortuus'),
        speed: ctx.rune.getRuneEffectiveLevel('speed'),
    })
    let stage
    const growth = createCorruptionGrowth(api, p, 0, (ctx, data) => {
        const sampled = stats(ctx)
        assert.deepEqual(sampled, stats(api.createCalculationSnapshot(data)))
        return sampled
    }, data => { stage = data })
    const c = Array(11).fill(0)
    const sample = challenge => growth.state(challenge, c, p.upgrades)
    stage.ants.upgrades[AntUpgrades.Mortuus] = 0
    stage.ants.upgrades[AntUpgrades.Mortuus2] = 0
    const locked = sample(1)
    assert.equal(locked.rarity, 0)
    stage.ants.upgrades[AntUpgrades.Mortuus] = 1
    const unlocked = sample(2)
    assert.ok(unlocked.rarity > 0)
    stage.ants.upgrades[AntUpgrades.Mortuus2] = 100
    assert.notDeepEqual(sample(3).normal, unlocked.normal)
    c[9] = 20
    const prior = sample(9)
    // The automatic C15 record can change without any other input moving.
    stage.challenge15Exponent = 1e30
    const updated = sample(4)
    assert.ok(updated.recordBonus > prior.recordBonus)
    assert.notDeepEqual(updated.base, prior.base)
    assert.deepEqual(sample(5), updated)

    // Reprice in place, including the same investment on opposite sides
    // of the ledger migration and a change of the overclock cap.
    const gq = api.goldenQuark
    p.goldenQuarkUpgrades.cookies5.goldenQuarksInvested = 1.66e15
    assert.equal(gq.getGQUpgradeLevel('cookies5'), 1)
    p.quarkLedger = {}
    assert.equal(gq.getGQUpgradeLevel('cookies5'), 0)
    p.octUpgrades.octeractImprovedFree.octeractsInvested = 100
    assert.equal(api.octeract.getOcteractUpgradeLevel('octeractImprovedFree'), 1)
    p.octUpgrades.octeractImprovedFree.octeractsInvested = 99
    assert.equal(api.octeract.getOcteractUpgradeLevel('octeractImprovedFree'), 0)
    p.goldenQuarkUpgrades.goldenQuarks1.goldenQuarksInvested = 1e100
    const cap = gq.getGQUpgradeLevel('goldenQuarks1')
    p.highestSingularityCount = 1
    assert.ok(gq.getGQUpgradeLevel('goldenQuarks1') < cap)

    const exp = stage.runeEXP[0]
    exp.mantissa = 1
    exp.exponent = 100
    const level = () => api.rune.getRuneLevelFromEXP('speed', exp)
    const old = level()
    exp.mantissa = 2
    assert.ok(level() > old)
    exp.exponent = 99
    assert.ok(level() < old)
    console.log('Growth snapshots follow record, Mortuus, rune and upgrade changes.')
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1) })
