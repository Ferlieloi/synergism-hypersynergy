function requireNonnegative(value, name) {
    if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`${name} must be a finite nonnegative number.`)
    }
}

/**
 * Compare the future hepteracts from completed C15 visits against farming immediately.
 * All payouts are gross new hepteracts. Rates use hepteracts per real second and
 * should represent farming under each branch's actual conditions, including any
 * recurring spend if farming income is measured net. The initial wallet is common.
 */
function compareHepteractIncome({ horizonSeconds, baselineRate, baselineEntryPayout = 0, plans }) {
    requireNonnegative(horizonSeconds, 'horizonSeconds')
    requireNonnegative(baselineRate, 'baselineRate')
    requireNonnegative(baselineEntryPayout, 'baselineEntryPayout')
    const baselineIncome = baselineEntryPayout + horizonSeconds * baselineRate
    requireNonnegative(baselineIncome, 'baselineIncome')
    const rankedPlans = []
    for (const plan of plans) {
        const { elapsedSeconds, entryPayout, spend, exitPayout, farmRate } = plan
        for (const [name, value] of Object.entries({ elapsedSeconds, entryPayout, spend, exitPayout, farmRate })) {
            requireNonnegative(value, name)
        }
        if (elapsedSeconds > horizonSeconds) continue

        const visitIncome = entryPayout + exitPayout - spend
        const remainingSeconds = horizonSeconds - elapsedSeconds
        const projectedIncome = visitIncome + remainingSeconds * farmRate
        // Cancel common payouts before subtracting smaller costs.
        const gainAtExit = (entryPayout - baselineEntryPayout) + exitPayout - spend - elapsedSeconds * baselineRate
        const rateGain = farmRate - baselineRate
        const netGain = gainAtExit + remainingSeconds * rateGain
        if (!Number.isFinite(projectedIncome) || !Number.isFinite(netGain)) {
            throw new RangeError('Projected hepteract income exceeds the supported number range.')
        }

        // Earliest time since the comparison started when a completed visit
        // matches or beats farming. A slower post-visit rate can erase that lead.
        let breakEvenSeconds = null
        if (gainAtExit >= 0) {
            breakEvenSeconds = elapsedSeconds
        } else if (rateGain > 0) {
            const crossing = elapsedSeconds - gainAtExit / rateGain
            if (Number.isFinite(crossing)) breakEvenSeconds = crossing
        }
        rankedPlans.push({ ...plan, visitIncome, projectedIncome, netGain, breakEvenSeconds })
    }
    rankedPlans.sort((left, right) => right.netGain - left.netGain)
    const bestPlan = rankedPlans[0]?.netGain > 0 ? rankedPlans[0] : null
    return { baselineIncome, rankedPlans, bestPlan }
}

// Every purchase also gets a control with the same crafting and no C15 visit.
// The common no-purchase, no-C15 case is the baseline.
function compareC15Branches({ baseline, candidates, farmOnly }, horizonSeconds) {
    const [control, ...purchases] = farmOnly
    const visits = [baseline, ...candidates]
    const branches = [...visits, ...farmOnly]
    const missing = branches.filter(row => !(row.farm.c10 > 0 && row.farm.payout > 0))
    if (missing.length) {
        return { horizonSeconds, bestPlan: null, incomplete: missing.map(row => ({ id: row.name, push: !!row.exit })),
            reason: 'Missing farming payout. Check the saved challenge sweep and allow more time to complete C10.' }
    }
    const comparison = compareHepteractIncome({
        horizonSeconds, baselineRate: control.farm.rate, baselineEntryPayout: control.entryHepteractsEarned,
        plans: [...visits, ...purchases].map(row => ({
            id: row.name, push: !!row.exit, elapsedSeconds: row.exit ? row.end.elapsedSeconds : 0,
            entryPayout: row.entryHepteractsEarned, spend: row.spent,
            exitPayout: row.exit?.hepteractsEarned ?? 0, farmRate: row.farm.rate
        }))
    })
    return { horizonSeconds, ...comparison }
}

module.exports = { compareHepteractIncome, compareC15Branches }
