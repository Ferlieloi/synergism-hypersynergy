const {when,minimum,payout,peakWait}=require('./ascension-search.cjs')

function groupPrice(forge,units,total,largest) {
    // All prices increase with level. Paying earlier bills before the
    // last expansion consumes balance, but never expands an extra time.
    const crafts=largest<=forge.balance?Math.max(0,total-forge.balance):
        units({...forge,finalCapacity:forge.capacity},largest)+(total-largest)
    return crafts*forge.unit
}

// A partial purchase of the milestone is progress, including Abyss
// already crafted and any capacity unlocked for a later level.
function remainingBill({id,level},owned,forge,price,units) {
    let total=0,largest=0
    for (let i=owned;i<level;i++) {
        const amount=price(id,i)
        total+=amount
        largest=Math.max(largest,amount)
    }
    return groupPrice(forge,units,total,largest)
}

// Estimate the next substantial change in production, not a prescribed
// spending order. A group can reuse the same capacity after each debit:
// only the largest individual price needs expansion, not the sum.
function nextMilestone(run,{levels,price,forge,units,rate,goal,limit,oneChallengeCap=false}) {
    if (!forge.unlocked || !Number.isFinite(goal)) return
    const base=rate(levels)
    if (!(base>0)) return
    let best
    // In EX2 Omega loses the cube upgrade 66 bonus for a single C9.
    // The later Platonic upgrades can already be bought without it.
    const options=levels[15]?[17,19]:oneChallengeCap?[15,17,19]:[15]
    for (const id of options) {
        const next=levels.slice()
        let total=0,largest=0
        for (;;) {
            const amount=price(id,next[id])
            if (amount==null) break
            next[id]++
            largest=Math.max(largest,amount)
            total+=amount
            const stock=groupPrice(forge,units,total,largest)
            // A funded upgrade belongs in today's purchase menu. Do not
            // let it shorten the evaluation of its own benefits to zero.
            if (stock<=run.stock) continue
            if (stock>=goal || stock>=(best?.stock??Infinity)) break
            const wait=when(run,stock,true)
            if (wait>=limit) break
            const gain=(rate(next)/base)**run.tau
            if (!(gain>=2 && Number.isFinite(gain))) continue
            // Waiting lets the same permanent improvement be bought
            // afterwards in about 1/gain of the time. Charge the avoided
            // cost (1-1/gain) by scaling the break-even window instead.
            const horizon=Math.min(limit,Math.max(1,Math.ceil(wait/(1-1/gain))))
            best={id,level:next[id],stock,wait,gain,horizon}
            break
        }
    }
    return best
}

// Include earlier payouts, all debits, rebuilds and any C15 time. Avoid
// subtracting two almost equal, very large starting wallets.
function netAt(run,horizon,progress=0) {
    const wait=horizon-run.at
    if (wait<minimum(run)) return
    return run.actions.reduce((v,a)=>v+(a.payout??0)-(a.spent??0),progress)+payout(run,peakWait(run,wait))
}
module.exports={nextMilestone,remainingBill,groupPrice,netAt}
