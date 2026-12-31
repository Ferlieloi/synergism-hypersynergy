const assert = require('node:assert/strict')
const {rememberBank, purchaseBalances, paidCubes, materialTarget} = require('../experiments/hepteract/cube-wallet.cjs')
const {fundedWallet} = require('../experiments/hepteract/plan-ascensions.cjs')
const {due} = require('../experiments/hepteract/next-farm.cjs')

async function main() {
    const t = await require('../experiments/hepteract/prototype/test-c15-production.cjs')()
    const wallet = {stock: 1e15, hepteractCostMultiplier: 1, forge: {abyss: {unlocked: true}}}
    const s = {
        currentChallenge: {ascension: 0}, singularityCount: 20, highestSingularityCount: 20,
        singularityChallenges: {limitedAscensions: {completions: 0}}, platonicUpgrades: Array(21).fill(0),
        hepteracts: {abyss: {BAL: 0, TIMES_CAP_EXTENDED: 0}}, offerings: 0, obtainium: 0,
        wowCubes: 1e23, wowTesseracts: 1e15, wowHypercubes: 1e14, wowPlatonicCubes: 1e12,
    }
    const quote = (state, upgrades, assume = true) => t.prepareC15Forges(null, purchaseBalances(state),
        {...state, currentChallenge: {ascension: 15}}, wallet, 1, true, assume)({upgrades, fundAbyss: true})
    for (const k of ['wowCubes', 'wowTesseracts', 'wowHypercubes', 'wowPlatonicCubes']) {
        assert.throws(() => quote({...s, [k]: 0}, [15]), new RegExp('PU15 needs more ' + k))
        const held = fundedWallet(s, {blocked: 'PU20 needs more ' + k}, {})
        assert.equal(held.cubeShortage, true)
        assert.deepEqual(held.best.actions, [])
        assert.doesNotMatch(held.blocked, /wow/)
    }
    assert.throws(() => quote(s, [15], false), /offerings/)
    assert.equal(quote(s, [15]).cubes.wowPlatonicCubes, 0)

    // Both levels fit only if costs are debited before opening. Each new
    // alternative must undo the previous projection of surplus blessings.
    const bank = {...s, wowHypercubes: 3.5e21, cubeUpgrades: [], researches: [], challengecompletions: {13: 1},
        cubeBlessings: {}, tesseractBlessings: {}, hypercubeBlessings: {accelerator: 0}, platonicBlessings: {}}
    const hold = rememberBank(t.settleCubes(bank, undefined, true, true).next, bank, t.settleCubes, 0)
    assert.equal(hold.wowHypercubes, 1e21)
    const both = quote(hold, [19, 19])
    assert.throws(() => quote(hold, [19, 19, 19, 19]), /wowHypercubes/)
    const first = quote(hold, [19])
    const prefix = paidCubes(hold, {...first.entry, currentChallenge: s.currentChallenge}, first.cubes)
    const rest = quote(prefix, [19])
    assert.deepEqual(rest.cubes, both.cubes)
    const result = paidCubes(prefix, {...rest.entry}, rest.cubes)
    const expected = t.settleCubes({...bank, ...both.cubes}, undefined, true, true).next
    assert.deepEqual(result.hypercubeBlessings, expected.hypercubeBlessings)
    assert.equal(result.wowHypercubes, expected.wowHypercubes)
    assert.ok(hold.hypercubeBlessings.accelerator > result.hypercubeBlessings.accelerator)
    assert.equal(bank.hypercubeBlessings.accelerator, 0)

    const saved = {...s, wowAbyssals: 1e12}
    const cost = {cubes: [2e23, 1e15, 5e14, 1e12]}
    const target = materialTarget(saved, cost, s, 1000, 2, 20)
    assert.equal(target.wait, 20)
    assert.equal(due(target, {cleared: true, stock: saved.wowAbyssals, pending: 3999}), false)
    assert.equal(due(target, {cleared: true, stock: saved.wowAbyssals, pending: 4000}), true)
    assert.equal(materialTarget(saved, cost, {...s, wowHypercubes: 0}, 1000, 2, 20), undefined)
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1) })
