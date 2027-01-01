// GDS against the real game: scripts/fixtures/gds-reference.json holds what the game's Stats for nerds showed, at full
// precision, on states of one save (scripts/harness/gds-vs-game.cjs writes it). No game, no Chrome here.
// GDS_REFERENCE=<file> replays another reference (another save, a newer game).
const fs = require('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const esbuild = require('esbuild')
const { PRESETS, loadStubs } = require('../harness/lib/node-stubs.cjs')

const root = path.resolve(__dirname, '../..')
const referenceFile = process.env.GDS_REFERENCE ?? path.join(root, 'scripts/fixtures/gds-reference.json')
const reference = JSON.parse(fs.readFileSync(referenceFile, 'utf8'))

const bundled = esbuild.build({
    stdin: {
        resolveDir: root,
        contents: `export { upgradeCosts } from './src/mod/class/hs-core/gds/hs-upgrade-costs';
            export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';
            export { createQuarkShopCalculationCacheEntries } from './src/mod/class/hs-core/gds/hs-gamedata-api-cache';`,
    },
    bundle: true, write: false, platform: 'node', format: 'cjs',
    tsconfig: path.join(root, 'tsconfig.json'),
    define: { HS_DEV_BUILD: 'true', HS_BUILD_VERSION: '"test"' },
    banner: { js: PRESETS.gds.banner },
    logLevel: 'warning',
    plugins: [{ name: 'gds-stubs', setup: build => loadStubs(build, PRESETS.gds.stubs) }],
})

const luck = key => api => api.luck.calculateLuck(true)[key]
const rune = (name, effect) => api => api.rune.getRuneEffects(name)[effect]

// Each id the game shows, and the GDS value that is meant to equal it
const TOTALS = {
    statAL: luck('luckBase'),
    statALM: luck('luckMult'),
    statAL2: luck('luckTotal'),
    statAB: api => api.ambrosia.calculateBlueberryInventory(true),
    statAG: api => api.ambrosia.calculateAmbrosiaGenerationSpeed(true),
    statLC: api => api.luck.calculateLuckConversion(true),
    statRAL: api => api.luck.calculateRedAmbrosiaLuck(true),
    statRAGM2: api => api.ambrosia.calculateRedAmbrosiaGenerationSpeed(true),
    statFCL: api => api.corruption.calculateFreeCorruptionLevels(true),
    statSV2: api => api.calculateAllShopTablets(true),
    statASM: api => api.calculateRawAscensionSpeedMult(true),
    statASM2: api => api.calculateAscensionSpeedMult(),
    statCB2: api => api.calculateCubeBank(true),
    statPHoL: api => api.purple.calculatePurpleHoneyLuck(),
    statSalvPos2: api => api.rune.calculatePositiveSalvage(),
    statSalvNeg2: api => api.rune.calculateNegativeSalvage(),
    statSalvFirstFive: api => api.rune.calculateFirstFiveRuneSalvage(),
    statREMFF: api => api.firstFiveEffectiveRuneLevelMult(),
    statREMSI: api => api.firstFiveEffectiveRuneLevelMult() * api.rune.SIEffectiveRuneLevelMult(),
    statConBase: api => api.building.calculateRawConstruction(),
    statConBase2: api => api.building.calculateConstruction(),
}
const LINES = {
    sMiscRuneSum: api => api.rune.calculateTotalRuneLevels(),
    statSalvPosRuneBonus: rune('thrift', 'salvage'),
    statSalvPosInfiniteAscentRune: rune('infiniteAscent', 'salvage'),
    statConBaseThriftRune: rune('thrift', 'construction'),
    statFreeAccelMultSpeedRune: rune('speed', 'multiplicativeAccelerators'),
    statFreeMultMultDuplicationRune: rune('duplication', 'multiplicativeMultipliers'),
    statObtRune5: rune('superiorIntellect', 'obtainiumMult'),
    statGSMSpeedRune: rune('speed', 'globalSpeed'),
    statTaxDuplicationRune: rune('duplication', 'taxReduction'),
    statTaxThriftRune: rune('thrift', 'taxReduction'),
    statALHorseShoeRune: rune('horseShoe', 'ambrosiaLuck'),
    statRALHorseShoeRune: rune('horseShoe', 'redLuck'),
    statPHoLHorseShoeRune: rune('horseShoe', 'purpleHoneyLuck'),
    statConBuildCoinBuildings: api => api.building.calculateCoinConstruction(),
}

const same = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1e-12, Math.abs(a), Math.abs(b))

function playerOf(state) {
    const player = structuredClone(reference.base)
    for (const [p, value] of Object.entries(state.changes)) {
        const keys = p.split('.')
        let o = player
        while (keys.length > 1) o = o[keys.shift()]
        o[keys[0]] = value
    }
    return player
}

function feed(api, player) {
    const { pseudoCoinLevels, quarkBonus } = reference.account
    if (quarkBonus) api._updateMeData({ globalBonus: Number(quarkBonus.global) || 0, bonus: { quark: Number(quarkBonus.personal) || 0 } })
    if (pseudoCoinLevels) api._updatePseudoData({ coins: 0, upgrades: [], playerUpgrades: Object.entries(pseudoCoinLevels).map(([internalName, level], upgradeId) => ({ upgradeId, internalName, level })) })
    api._updateGameData(player)
}

async function main() {
    const { outputFiles } = await bundled
    const runtime = new Module(path.join(root, 'gds-formulas-test-runtime.cjs'), module)
    runtime.filename = path.join(root, 'gds-formulas-test-runtime.cjs')
    runtime.paths = module.paths
    globalThis.window ??= globalThis
    runtime._compile(outputFiles[0].text, runtime.filename)
    const { upgradeCosts, HSGameDataAPI, createQuarkShopCalculationCacheEntries } = runtime.exports
    const newApi = () => new HSGameDataAPI({ moduleName: 'HSGameDataAPI', context: 'HSGameDataAPI' })

    // Red row levels apply without a purchase. Purple levels only apply
    // after paying for the corresponding blue upgrade. Exercise both live
    // edits and alternating simulations sharing the investment cache.
    {
        const player = playerOf({changes:{}})
        for (const challenge of Object.values(player.singularityChallenges)) challenge.enabled = false
        const key = 'ambrosiaTutorial'
        const blue = player.ambrosiaUpgrades[key]
        blue.ambrosiaInvested = 0
        blue.purpleAmbrosiaInvested = 3
        player.redAmbrosiaUpgrades.freeTutorialLevels = 1
        const api = newApi()
        feed(api, player)
        const read = ctx => [ctx.ambrosia.calculateAmbrosiaUpgradeValue(key),
            ctx.ambrosia.calculateAmbrosiaUpgradeValue(key, true)]
        assert.deepEqual(read(api), [1,1])
        blue.ambrosiaInvested = 4
        assert.deepEqual(read(api), [5,3])
        const copy = api.createCalculationSnapshot(structuredClone(player))
        blue.purpleAmbrosiaInvested = 6
        assert.deepEqual(read(api), [6,4])
        player.redAmbrosiaUpgrades.freeTutorialLevels = 3
        assert.deepEqual(read(api), [7,5])
        assert.deepEqual(read(copy), [5,3])
        assert.deepEqual(read(api), [7,5])
        player.singularityChallenges.noAmbrosiaUpgrades.enabled = true
        assert.equal(api.ambrosia.getAmbrosiaUpgradeEffectiveLevels(key), 0)
        assert.equal(copy.ambrosia.getAmbrosiaUpgradeEffectiveLevels(key), 5)
    }

    const shopCache = createQuarkShopCalculationCacheEntries()
    for (const key of ['shopInfiniteShopUpgrades2', 'shopPurpleHoneyLuckFreeLevels']) {
        for (const prefix of ['QUARKSHOP_SHOP_LEVEL_', 'QUARKSHOP_BONUS_LEVELS_']) {
            assert.ok(Object.hasOwn(shopCache, prefix + key), `${prefix}${key}`)
            assert.ok(Object.hasOwn(shopCache, prefix + key + '_FREE'), `${prefix}${key}_FREE`)
        }
    }

    // Fractional ascent counts are possible in EX8. The EX3 reward starts
    // at one full count and must refresh without replacing the live player.
    {
        const player = playerOf({changes: {ascensionCount: 0.5}})
        player.singularityChallenges.limitedAscensions.enabled = false
        player.singularityChallenges.limitedAscensions.completions = 5
        const api = newApi()
        feed(api, player)
        const speed = api.calculateRawAscensionSpeedMult()
        const bonus = api.getSingularityChallengeEffect('limitedAscensions', 'ascensionSpeedMult')
        assert.ok(bonus > 1)
        for (const [count, digits] of [[0, 0], [1, 1], [9.5, 1], [10, 2]]) {
            player.ascensionCount = count
            assert.ok(same(api.calculateRawAscensionSpeedMult(), speed * bonus ** digits), 'EX3 reward at ' + count)
        }
    }

    // A live player can change Exalt before the next data refresh. A price
    // calculated at the same singularity must use the active EX5 tier.
    {
        const player = playerOf({changes: {'runeEXP.6': '0', insideSingularityChallenge: true}})
        const challenges = player.singularityChallenges
        for (const challenge of Object.values(challenges)) challenge.enabled = false
        challenges.limitedAscensions.enabled = true
        challenges.noOcteracts.completions = 3
        const api = newApi()
        feed(api, player)
        const normal = api.calculateEffectiveSingularities()
        const price = api.calculateSingularityDebuff('Hepteract Costs')
        const daily = api.octeract.actualOcteractUpgradeTotalLevels('octeractImprovedDaily')
        assert.ok(daily > 0 && api.octeract.actualOcteractUpgradeTotalLevels('octeractImprovedAscensionSpeed') > 0)
        challenges.limitedAscensions.enabled = false
        challenges.noOcteracts.enabled = true
        assert.equal(api.octeract.actualOcteractUpgradeTotalLevels('octeractImprovedDaily'), daily)
        assert.equal(api.octeract.actualOcteractUpgradeTotalLevels('octeractImprovedAscensionSpeed'), 0)
        assert.ok(same(api.calculateEffectiveSingularities(), normal * 64))
        const ex5Price = api.calculateSingularityDebuff('Hepteract Costs')
        assert.ok(ex5Price > price)
        challenges.noOcteracts.completions = 4
        assert.ok(api.calculateSingularityDebuff('Hepteract Costs') > ex5Price)
        challenges.noOcteracts.enabled = false
        player.insideSingularityChallenge = false
        assert.equal(api.calculateSingularityDebuff('Hepteract Costs'), price)
    }

    // Sibling simulations alternate fragment budgets and C13 caps. Neither
    // changing a cap nor evicting an old replay may leak a level into another run.
    const source = newApi()
    feed(source, structuredClone(reference.base))
    {
        const points = (mind, runes, highest) => {
            const data = structuredClone(reference.base)
            data.shopUpgrades.shopMindPalace = mind
            data.shopUpgrades.shopFreeRuneLevels = runes
            data.highestSingularityCount = highest
            data.singularityChallenges.taxmanLastStand.enabled = true
            return source.createCalculationSnapshot(data).synergismLevel.calculateProgressiveAchievementPoints()
        }
        // Shop achievement points count purchases even where the effects are disabled.
        const initial = points(0, 0, 299)
        assert.equal(points(1, 0, 299).quarkUpgrades, initial.quarkUpgrades + 4)
        assert.equal(points(1, 1, 299).quarkUpgrades, initial.quarkUpgrades + 8)
        assert.equal(initial.singularityCount, 3585)
        assert.equal(points(0, 0, 301).singularityCount, 3600)
    }
    const sample = structuredClone(reference.base)
    const talisman = sample.talismans.chronos
    for (const k of Object.keys(talisman)) talisman[k] = '1e290'
    const levelAt = (completions, shards) => {
        sample.challengecompletions[13] = completions
        talisman.shard = shards
        const fresh = newApi()
        feed(fresh, structuredClone(sample))
        const expected = fresh.talisman.getTalismanLevel('chronos')
        const snapshot = source.createCalculationSnapshot(structuredClone(sample))
        assert.equal(snapshot.talisman.getTalismanLevel('chronos'), expected)
        return expected
    }
    const cap = levelAt(1, '1e290')
    assert.ok(cap > 0)
    assert.equal(levelAt(1, '0'), 0)
    assert.equal(levelAt(2, '1e290'), cap + 6)
    // At fixed investment a cost-limited replay still stops at the same level with a higher cap.
    // A richer investment can hit a new cap, including one below every previous cap.
    assert.equal(levelAt(3, '0'), 0)
    assert.equal(levelAt(0, '1e290'), cap - 6)
    assert.equal(levelAt(3, '1e290'), cap + 12)
    for (const amount of ['1e12', '1e14', '1e16', '1e18']) levelAt(1, amount)
    assert.equal(levelAt(1, '1e290'), cap)

    const enchantments = structuredClone(reference.base)
    enchantments.singularityChallenges.taxmanLastStand.completions = 1
    const enchantApi = newApi()
    for (const [invested, nextCost, maxCost] of [[0, 1, 15], [3, 3, 12], [10, 5, 5], [15, 0, 0]]) {
        enchantments.ambrosiaUpgrades.ambrosiaTutorial.purpleAmbrosiaInvested = invested
        feed(enchantApi, enchantments)
        const { craftRedAmbrosiaCost, craftPurpleHoneyCost } = enchantApi.calculatePurpleAmbrosiaCraftCosts()
        assert.deepEqual(enchantApi.ambrosia.getPurpleUpgradeCosts('ambrosiaTutorial'), nextCost === 0 ? null : {
            next: { red: nextCost * craftRedAmbrosiaCost, honey: nextCost * craftPurpleHoneyCost },
            max: { red: maxCost * craftRedAmbrosiaCost, honey: maxCost * craftPurpleHoneyCost },
        })
    }

    const budget = structuredClone(reference.base)
    budget.quarkLedger ??= {}
    delete budget.goldenQuarkUpgrades.offeringAutomatic
    budget.goldenQuarkUpgrades.cookies5 = { goldenQuarksInvested: 1.66e15, freeLevel: 1 }
    budget.octUpgrades.octeractStarter = { octeractsInvested: 0, freeLevel: 5 }
    budget.redAmbrosiaUpgrades.freeLevelsRow2 = 30
    budget.singularityChallenges.taxmanLastStand.completions = 1
    budget.ambrosiaUpgrades.ambrosiaTutorial.ambrosiaInvested = 4
    budget.ambrosiaUpgrades.ambrosiaTutorial.purpleAmbrosiaInvested = 3
    budget.purpleAmbrosiaUpgrades.aries = 3
    budget.purpleReactorUpgrades.tutorial = 6
    budget.synthesisUpgrades = { purpleHoneyReduction: { purpleAmbrosia: 5, purpleHoney: 2500 } }
    const budgetApi = newApi()
    feed(budgetApi, budget)
    const categories = upgradeCosts(budgetApi)
    assert.deepEqual(categories.map(c => c.count), [80, 47, 30, 59, 32])
    const allRows = categories.flatMap(c => c.groups.flatMap(group => group.rows))
    const row = key => allRows.find(r => r.translation === key)
    assert.equal(row('singularity.data.cookies5').cost, 3.32e17)
    assert.equal(row('octeract.data.octeractStarter').cost, 1e-15)
    assert.equal(row('redAmbrosia.data.freeLevelsRow2').cost, 280)
    assert.equal(row('ambrosia.data.ambrosiaTutorial').cost, 12)
    assert.equal(row('purpleAmbrosia.data.aries').cost, 322)
    assert.equal(row('purpleReactor.upgrades.tutorial').cost, 114)
    assert.equal(row('purpleReactor.synthesis.upgrades.purpleHoneyReduction').cost, 495)
    assert.equal(categories[3].extra.purpleHoney, 247500)
    assert.ok(allRows.every(r => Number.isFinite(r.cost) && (r.level === r.max ? r.cost === 0 : r.cost > 0)))
    const craft = budgetApi.calculatePurpleAmbrosiaCraftCosts()
    assert.deepEqual(categories[3].rates, craft)
    assert.deepEqual(budgetApi.ambrosia.getBlueUpgradeCosts('ambrosiaTutorial'), { level: 2, maxLevel: 10, next: 5, cost: 96 })
    assert.equal(budgetApi.ambrosia.getRedUpgradeCosts('freeLevelsRow2').next, 40)
    assert.equal(budgetApi.ambrosia.getBlueUpgradeCosts('twoMind'), null)
    const locked = structuredClone(budget)
    locked.singularityChallenges.taxmanLastStand.completions = 0
    const lockedApi = newApi()
    feed(lockedApi, locked)
    assert.deepEqual(upgradeCosts(lockedApi).map(c => c.name), ['Golden Quarks', 'Octeracts', 'Red Ambrosia'])
    assert.equal(lockedApi.ambrosia.getPurpleUpgradeCosts('aries'), null)
    assert.equal(lockedApi.ambrosia.getPurpleUpgradeCosts('ambrosiaTutorial'), null)
    assert.deepEqual(budgetApi.ambrosia.getPurpleUpgradeCosts('aries'), {
        next: { red: 3 * craft.craftRedAmbrosiaCost, honey: 3 * craft.craftPurpleHoneyCost },
        max: { red: 322 * craft.craftRedAmbrosiaCost, honey: 322 * craft.craftPurpleHoneyCost },
    })

    const failures = []
    let checks = 0
    if (reference.states.length === 0) failures.push('the reference has no states')
    for (const state of reference.states) {
        const api = newApi()
        feed(api, playerOf(state))
        const check = (id, expected, fn) => {
            checks++
            const want = Number(expected)
            let got
            try { got = fn(api) } catch (e) { failures.push(`[${state.name}] ${id}: threw ${e.message}`); return }
            if (typeof got !== 'number' || !same(got, want)) failures.push(`[${state.name}] ${id}: game ${expected}, GDS ${got}`)
        }
        for (const [id, value] of Object.entries(state.totals)) {
            if (!TOTALS[id]) failures.push(`${id}: a total this test doesn't map`)
            else check(id, value, TOTALS[id])
        }
        for (const [id, value] of Object.entries(state.lines)) {
            if (!LINES[id]) failures.push(`${id}: a line this test doesn't map`)
            else check(id, value, LINES[id])
        }
        check('achievement points', state.achievementPoints, a => a.synergismLevel.calculateAchievementPoints())
        for (const [key, value] of Object.entries(state.progressive)) {
            check(`achievement points: ${key}`, value, a => a.synergismLevel.calculateProgressiveAchievementPoints()[key])
        }
    }
    if (failures.length) {
        console.error(`${failures.length} of ${checks} checks failed on ${reference.states.length} states:\n${failures.slice(0, 60).join('\n')}`)
        process.exit(1)
    }
    console.log(`gds formulas: ${checks} checks on ${reference.states.length} states match the game`)

    const modern = playerOf({ changes: {} })
    modern.quarkLedger = { awarded: {} }
    modern.singularityChallenges.noQuarkUpgrades.enabled = false
    Object.assign(modern.shopUpgrades, {
        shopInfiniteShopUpgrades2: 31,
        shopAmbrosiaLuck4: 100,
        shopAmbrosiaLuck5: 100,
        shopPurpleHoneyLuck: 100,
        shopPurpleHoneyLuckFreeLevels: 20,
    })
    Object.assign(modern, {
        wowCubes: 0, wowTesseracts: 99, wowHypercubes: 100,
        wowPlatonicCubes: 1, wowAbyssals: 10, wowOcteracts: 0,
    })
    const api = newApi()
    feed(api, modern)
    const allVouchers = api.calculateAllShopTablets(false)
    assert.equal(allVouchers['White Vouchers [Quarks]'], Math.floor(api.calculateSynergismLevel() / 20))
    const infinityLevels = api.calculateAllShopTablets(true)
        + api.getSingularityChallengeEffect('noQuarkUpgrades', 'freeInfinityLevels')
        + api.rune.getRuneEffects('topHat').freeInfinityLevels
    const luckLevels = api.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaFreeLuckUpgrades').freeLuckUpgrades
    assert.ok(same(api.quarkShop.getShopUpgradeEffects('shopAmbrosiaLuck5', 'additiveAmbrosiaLuckMult'), 0.0001 * (100 + infinityLevels + luckLevels)))
    assert.ok(same(api.purple.calculatePurpleHoneyLuckBreakdown().shopLuck, 0.01 * (120 + infinityLevels)))
    assert.equal(api.calculateTotalCubesExp(), 8)

    // Luck V receives both voucher and Luck levels. Infinite upgrades alone miss the latter.
    const extraLuck = structuredClone(modern)
    extraLuck.singularityChallenges.noAmbrosiaUpgrades.enabled = false
    extraLuck.singularityChallenges.sadisticPrequel.enabled = false
    extraLuck.ambrosiaUpgrades.ambrosiaFreeLuckUpgrades.ambrosiaInvested = 25 * 25 * 5000
    const luckApi = newApi()
    feed(luckApi, extraLuck)
    assert.ok(luckApi.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaFreeLuckUpgrades').freeLuckUpgrades >= 25)
    assert.ok(same(luckApi.quarkShop.getShopLevel('shopAmbrosiaLuck5') - 100,
        luckApi.quarkShop.getShopLevel('shopAmbrosiaLuck4') - extraLuck.shopUpgrades.shopAmbrosiaLuck4 +
        luckApi.calculateAllShopTablets(true) + luckApi.getSingularityChallengeEffect('noQuarkUpgrades', 'freeInfinityLevels') +
        luckApi.rune.getRuneEffects('topHat').freeInfinityLevels))

    // Equal balances are common at expansion caps. Their softcaps differ.
    for (const order of [['chronos','hyperrealism'],['hyperrealism','chronos']]) {
        const sample = structuredClone(reference.base)
        sample.platonicUpgrades[19] = 0
        for (const key of order) sample.hepteracts[key].BAL = 1e15
        const formulas = newApi()
        feed(formulas,sample)
        for (const key of order) {
            assert.ok(same(formulas.calculateHepteractEffective(key),key === 'chronos' ? 1e5 : 1e7))
        }
    }

    const withBoot = structuredClone(reference.base)
    withBoot.purpleAmbrosiaUpgrades.sagittarius = 1e12
    withBoot.purpleAmbrosiaUpgrades.capricorn = 1e12
    for (const key of Object.keys(withBoot.talismans.horseShoe)) withBoot.talismans.horseShoe[key] = '1e1200'
    for (const challenge of Object.values(withBoot.singularityChallenges)) challenge.enabled = false
    withBoot.ambrosiaUpgrades.ambrosiaTalismanBonusRuneLevel.ambrosiaInvested = 0
    const withoutPower = newApi()
    feed(withoutPower, structuredClone(withBoot))
    withBoot.ambrosiaUpgrades.ambrosiaTalismanBonusRuneLevel.ambrosiaInvested = 1_000_000
    const withPower = newApi()
    feed(withPower, withBoot)
    const baseRuneLevel = withoutPower.rune.getHorseShoeRuneLevel()
    assert.ok(baseRuneLevel > 0)
    assert.ok(withPower.rune.getHorseShoeRuneLevel() > baseRuneLevel)
    assert.ok(same(withPower.rune.getHorseShoeRuneLevel('true_base'), baseRuneLevel))
    // Something in the bundle keeps node alive
    process.exit(0)
}

main().catch(e => { console.error(e.stack || e); process.exit(1) })
