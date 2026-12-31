const assert = require('node:assert/strict')
const test = require('node:test')
const { compareHepteractIncome, compareC15Branches } = require('../harness/lib/c15-income.cjs')

test('a purchase can win without C15 and missing farming payouts block a ranking', () => {
    const control = { name: 'hold', entryHepteractsEarned: 100, spent: 0, farm: { c10: 1, payout: 50, rate: 5 } }
    const paid = { ...control, name: 'paid', entryHepteractsEarned: 200, spent: 10 }
    const exit = { hepteractsEarned: 2 }
    const results = {
        seconds: 30, baseline: { ...control, exit, end: { elapsedSeconds: 5 } },
        candidates: [{ ...paid, exit, end: { elapsedSeconds: 5 } }], farmOnly: [control, paid]
    }
    const { bestPlan } = compareC15Branches(results, 100)
    assert.equal(bestPlan.id, 'paid')
    assert.equal(bestPlan.push, false)
    assert.equal(bestPlan.netGain, 90)
    assert.equal(compareC15Branches(results, 100).rankedPlans.find(plan => plan.push).elapsedSeconds, 5)
    results.baseline.farm = { c10: 0, payout: 0, rate: 0 }
    assert.equal(compareC15Branches(results, 100).bestPlan, null)
    assert.deepEqual(compareC15Branches(results, 100).incomplete, [{ id: 'hold', push: true }])
})

test('ranks completed visits by net return over the same real-time horizon', () => {
    const result = compareHepteractIncome({
        horizonSeconds: 30,
        baselineRate: 10,
        baselineEntryPayout: 100,
        plans: [
            { id: 'slower', elapsedSeconds: 5, entryPayout: 120, spend: 10, exitPayout: 60, farmRate: 9 },
            { id: 'faster', elapsedSeconds: 10, entryPayout: 100, spend: 30, exitPayout: 10, farmRate: 20 },
            { id: 'unfinished', elapsedSeconds: 31, entryPayout: 100, spend: 0, exitPayout: 500, farmRate: 20 },
        ],
    })
    assert.equal(result.baselineIncome, 400)
    assert.deepEqual(result.rankedPlans.map(plan => plan.id), ['faster', 'slower'])
    assert.equal(result.bestPlan.id, 'faster')
    assert.equal(result.bestPlan.visitIncome, 80)
    assert.equal(result.bestPlan.projectedIncome, 480)
    assert.equal(result.bestPlan.netGain, 80)
    assert.equal(result.bestPlan.breakEvenSeconds, 22)
    assert.equal(result.rankedPlans[1].breakEvenSeconds, 5)
    assert.equal(result.rankedPlans[1].netGain, -5)
})

test('a shared entry payout does not hide spend and lost farming time', () => {
    // Gross entry payout and craft debit from the 4.4.2 pre-entry replay.
    const entryPayout = 2.2296525572180455e51
    const spend = 2.88734794731729e49
    const baselineRate = 1e47
    const result = compareHepteractIncome({
        horizonSeconds: 30,
        baselineRate,
        baselineEntryPayout: entryPayout,
        plans: [{ id: 'production trio', elapsedSeconds: 30, entryPayout, spend, exitPayout: 0, farmRate: baselineRate }],
    })
    assert.equal(result.bestPlan, null)
    assert.equal(result.rankedPlans[0].netGain, -spend - 30 * baselineRate)
    assert.equal(result.rankedPlans[0].breakEvenSeconds, null)
})

test('prefers immediate farming on a tie and reports break-even beyond the horizon', () => {
    const result = compareHepteractIncome({
        horizonSeconds: 20,
        baselineRate: 5,
        plans: [
            { id: 'tie', elapsedSeconds: 10, entryPayout: 0, spend: 0, exitPayout: 0, farmRate: 10 },
            { id: 'later', elapsedSeconds: 10, entryPayout: 0, spend: 50, exitPayout: 0, farmRate: 10 },
        ],
    })
    assert.equal(result.bestPlan, null)
    assert.equal(result.rankedPlans[0].breakEvenSeconds, 20)
    assert.equal(result.rankedPlans[1].breakEvenSeconds, 30)
})

test('rejects invalid rate inputs', () => {
    assert.throws(() => compareHepteractIncome({ horizonSeconds: 30, baselineRate: -1, plans: [] }), /baselineRate/)
    assert.throws(() => compareHepteractIncome({
        horizonSeconds: 30,
        baselineRate: 0,
        plans: [{ elapsedSeconds: 30, entryPayout: 0, spend: 0, exitPayout: 0, farmRate: NaN }],
    }), /farmRate/)
})
