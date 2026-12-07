const assert = require('node:assert/strict')
const test = require('node:test')
const { validateC15SimulationOptions } = require('../harness/lib/c15-simulator.cjs')

function validate(candidates, extraOptions = {}) {
    return validateC15SimulationOptions({ save: 'test-save', seconds: 15, candidates, ...extraOptions })
}

test('rejects missing game time and ambiguous clocks before launching a replay', () => {
    const trace = [
        { atMilliseconds: 1000, kind: 'tick', dtMilliseconds: 1000 },
        { atMilliseconds: 1000, kind: 'slow' },
    ]
    assert.deepEqual(validate([], { seconds: 1, trace }).trace, trace)
    assert.throws(() => validate([], { seconds: 1, trace: [] }), /cover/)
    assert.throws(() => validate([], { seconds: 2, trace }), /cover/)
    assert.throws(() => validate([], { seconds: 1, trace, tickMilliseconds: 25 }), /captured trace or a fixed tick/)
})

test('accepts a joint forge budget and preserves independent candidate inputs', () => {
    const spend = { challenge: 2e25, multiplier: 1e25, accelerator: 1e25, acceleratorBoost: 1e25 }
    const plans = [{ name: 'combined', spend }, { name: 'sensitivity', balances: { chronos: 0 } }]
    const options = validate(plans)
    assert.deepEqual(options.candidates, plans)
    options.candidates[0].spend.challenge = 1
    assert.equal(spend.challenge, 2e25)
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
