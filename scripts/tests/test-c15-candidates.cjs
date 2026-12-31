const assert = require('node:assert/strict')
const test = require('node:test')
const { validateC15SimulationOptions } = require('../harness/lib/c15-simulator.cjs')
const { createC15Replay } = require('../harness/lib/c15-replay.cjs')

function validate(candidates, extraOptions = {}) {
    return validateC15SimulationOptions({ save: 'test-save', seconds: 15, candidates, ...extraOptions })
}

test('rejects missing game time and ambiguous clocks before launching a replay', () => {
    const trace = [
        { atMilliseconds: 1000, kind: 'tick', dtMilliseconds: 1000 },
        { atMilliseconds: 1000, kind: 'slow' },
        { atMilliseconds: 1000, kind: 'quarks' },
    ]
    assert.deepEqual(validate([], { seconds: 1, trace }).trace, trace)
    assert.throws(() => validate([], { seconds: 1, trace: [] }), /cover/)
    assert.throws(() => validate([], { seconds: 2, trace }), /cover/)
    assert.throws(() => validate([], { seconds: 1, trace, tickMilliseconds: 25 }), /captured trace or a fixed tick/)
    assert.throws(() => validate([], { seconds: 1, trace, stopAtPlateau: true }), /Early stopping/)
    assert.throws(() => validate([], { strategy: 'saved-auto', stopAtPlateau: true }), /Early stopping/)
})

test('accepts a joint forge budget and preserves independent candidate inputs', () => {
    const spend = { challenge: 2e25, multiplier: 1e25, accelerator: 1e25, acceleratorBoost: 1e25 }
    const plans = [{ name: 'combined', spend }, { name: 'sensitivity', balances: { chronos: 0 } }]
    const options = validate(plans)
    assert.deepEqual(options.candidates, plans)
    options.candidates[0].spend.challenge = 1
    assert.equal(spend.challenge, 2e25)
})

test('farming controls require paid plans, comparable clocks and a common horizon', () => {
    const opts = { farmSeconds: 30, horizonSeconds: 45, tickMilliseconds: 25 }
    assert.equal(validate([], opts).farmSeconds, 30)
    assert.throws(() => validate([], { ...opts, horizonSeconds: 44 }), /horizon/)
    assert.throws(() => validate([], { farmSeconds: 30 }), /horizon/)
    assert.throws(() => validate([], { ...opts, tickMilliseconds: 17 }), /fixed tick/)
    assert.throws(() => validate([{ name: 'edited', balances: { challenge: 10 } }], opts), /actual spending/)
})

test('rejects unsupported forges, invalid budgets and ambiguous purchase scenarios', () => {
    for (const candidate of [
        { name: 'quark', spend: { quark: 1 } },
        { name: 'typo', spend: { acceleratorboost: 1 } },
        { name: 'negative', spend: { challenge: -1 } },
        { name: 'overflow', spend: { abyss: Infinity } },
        { name: 'string', spend: { multiplier: '4' } },
        { name: 'fractional units', balances: { chronos: 0.5 } },
        { name: 'mixed', spend: { abyss: 1 }, balances: { abyss: 1 } },
        { name: 'hold' },
    ]) assert.throws(() => validate([candidate]))
    assert.throws(() => validate([{ name: 'same' }, { name: 'same' }]))
})

test('separates forge spending, skipped purchases and entry payout, including a resumed visit', () => {
    const player = {
        highestSingularityCount: 1, wowAbyssals: 100, currentChallenge: { ascension: 0 },
        coinsThisAscension: { log10: () => 1, eq: () => false },
        unlocks: {}, corruptions: {}, runeLevels: [], toggles: [],
        hepteracts: { accelerator: {}, multiplier: {} }
    }
    const native = {
        player: () => player, score: () => 1, scoreMultiplier: () => 1, reward: () => 1,
        autoRecord: () => false, craftPenalty: () => 1, unlocked: () => true, capacity: () => 10,
        craft(key) {
            if (key === 'accelerator') return 0
            player.wowAbyssals -= 10
            return 10
        },
        enter() {
            player.currentChallenge.ascension = 15
            player.wowAbyssals += 40
            return 40
        }
    }
    const prepare = spend => createC15Replay(native, null, null, null, Object.keys(player.hepteracts))
        .prepare({ spend }, { strategy: 'saved-auto' })
    const result = prepare({ accelerator: 5, multiplier: 12 })
    assert.deepEqual(result.zeroSpendForges, ['accelerator'])
    assert.equal(result.spent, 10)
    assert.equal(result.remaining, 90)
    assert.equal(result.entryHepteractsEarned, 40)
    assert.equal(result.start.stock, 130)
    const resumed = prepare({ accelerator: 0 })
    assert.deepEqual(resumed.zeroSpendForges, [])
    assert.equal(resumed.entryHepteractsEarned, 0)
    assert.equal(resumed.start.stock, 130)
})
