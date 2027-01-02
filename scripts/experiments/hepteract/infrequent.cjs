const {payout,minimum}=require('./ascension-search.cjs')

// Price a single order followed by uninterrupted farming. A known
// checkpoint bounds the comparison from likely funding to break-even.
// Without one, stress a longer farm, stopping before a known deadline.
function infrequentScore(current,horizon,limit,milestone) {
    const end=milestone?Math.max(1,milestone.fundedIn??milestone.wait):Math.floor(Math.min(limit,4*horizon))
    if (!(horizon>0 && end>0 && Math.abs(end-horizon)>1)) return
    const base=payout(current,horizon)
    if (!(base>0 && base<1e300)) return
    const samples=[Math.round(Math.sqrt(horizon*end)),end]
        .map(at=>({at,hold:payout(current,at)}))
    if (samples.some(x=>!(x.hold>0 && x.hold<1e300))) return
    // Put each result in the first sample's units. Holding is worth the
    // same at every sample, even with accrued timers and nonlinear Tau.
    // Only the last payout changes. Carry all prior debits and checkpoint
    // progress once per scenario, without resimulating purchases.
    return (run,net)=>{
        const first=payout(run,horizon-run.at)
        let total=0
        for (const {at,hold} of samples) {
            // A push or order can still be in progress at the earlier
            // sample. Give it no advantage over holding until collectible.
            const value=at-run.at<minimum(run)?hold:net+(payout(run,at-run.at)-first)
            total+=value*(base/hold)-net
        }
        return Number.isFinite(total)?net+total/3:net
    }
}

module.exports={infrequentScore}
