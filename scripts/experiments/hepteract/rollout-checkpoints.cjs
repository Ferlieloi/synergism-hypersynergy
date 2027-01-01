// Shared production checkpoints for the live optimiser and sheet diagnostics.
// Price each target from the same wallet before comparing purchase orders.
const {groupPrice}=require('./planning-horizon.cjs')
const {when}=require('./ascension-search.cjs')

const caps={15:1,17:20,19:50}
const lines=levels=>levels[15]?[17,19]:[15]

// Price each level once, keeping the same addition order as remainingBill.
function* lineBills(id,owned,forge,price,units,goal) {
    let total=0,largest=0
    for (let level=owned+1;level<=caps[id];level++) {
        const amount=price(id,level-1)
        if (amount==null) break
        total+=amount
        largest=Math.max(largest,amount)
        const bill=groupPrice(forge,units,total,largest)
        if (bill>=goal) break
        yield {level,bill}
    }
}

// Pick shared comparison points BEFORE any candidate spends. Measure gains
// above the best level already affordable in that line. Keep the last level
// when less than a doubling remains, so a nearly complete line is visible.
function referenceTargets(run,{levels,forge,price,units,goal,rate},initial) {
    if (!forge.unlocked || !Number.isFinite(goal)) return []
    initial??=rate(levels)
    if (!(initial>0 && Number.isFinite(initial))) return []
    const targets=[]
    for (const id of lines(levels)) {
        const next=levels.slice()
        let affordable=levels[id],base=initial
        for (const {level,bill} of lineBills(id,levels[id],forge,price,units,goal)) {
            next[id]=level
            if (bill<=run.stock) {
                affordable=level
                continue
            }
            if (level===affordable+1 && affordable>levels[id]) {
                next[id]=affordable
                base=rate(next)
                next[id]=level
            }
            const value=rate(next)
            const gain=(value/base)**run.tau
            if (!(gain>1 && Number.isFinite(gain))) continue
            if (gain>=2 || level===caps[id]) {
                targets.push({id,level,affordable,bill,gain,rateRatio:base/initial})
                break
            }
        }
    }
    return targets
}

// Price the first available wallet on both sides of the reset. A timing
// preview banks the exact payout once and starts a fresh production clock.
// Only the untouched farm determines when the target can actually be paid.
function checkpointMilestone(current,model) {
    const {rate,levels,limit,settlement=0}=model
    if (current.decay || !model.forge.unlocked || !Number.isFinite(model.goal)) return
    // Avoid projecting a fresh reset and pricing its blessings when no
    // intermediate target can exist. A pending reward belongs to C10 only.
    const stock=current.cleared?Math.min(1e300,current.stock+current.pending):current.stock
    if (stock>=model.goal || lines(levels).every(id=>levels[id]>=caps[id])) return
    const initial=rate(levels)
    const bank=current.cleared
        ?{stock,rate:initial,
            pending:0,elapsed:0,tau:current.tau,bonus:current.bonus,growth:model.growth,rebuild:1}
        :current
    if (!(bank.rate>0)) return
    let best
    for (const point of referenceTargets(bank,model,initial)) {
        const {id,level,bill:stock,gain,affordable}=point
        if (best && stock>=best.stock) continue
        const wait=when(current,stock,true)
        if (!Number.isSafeInteger(wait) || wait>=limit) continue
        const window=checkpointWindow(bank,point,limit,bank===current?wait:undefined)
        if (!window) continue
        const horizon=Math.min(limit,window.horizon+(current.cleared?settlement:0))
        best={id,level,stock,wait,gain,horizon,affordable,fundedIn:window.fundedIn}
    }
    return best
}

// Estimate the comparison window for a banked wallet. Buying the affordable
// prefix reduces cash and the target bill by the same amount. It changes
// the rate on the unfunded gap. The trigger for a player who keeps farming
// still uses the original rate. Never use this shortcut for EX7 decay.
function checkpointWindow(run,{bill,gain,rateRatio},limit,wait) {
    if (run.cleared || run.decay || !(bill>run.stock && gain>1 && rateRatio>0))
        throw Error('Expected an unfunded checkpoint in an ordinary banked wallet')
    wait??=when(run,bill,true)
    const faster=rateRatio>1?when({...run,rate:run.rate*rateRatio},bill,true):wait
    const fundedIn=Math.min(wait,faster)
    if (!Number.isFinite(fundedIn) || fundedIn>=limit) return
    const horizon=Math.min(limit,Math.max(1,Math.ceil(fundedIn/(1-1/gain))))
    return {wait,fundedIn,horizon}
}

function fundingCheckpoints(run,{levels,forge,price,units,delay,goal}) {
    if (!forge.unlocked || !Number.isFinite(goal)) return []
    const rows=[]
    const add=(id,level,bill)=>{
        const wait=bill<=run.stock ? 0 : when(run,bill)
        if (Number.isFinite(wait)) rows.push({id,level,bill,seconds:delay+run.at+wait})
    }
    // At Omega the later lines open. The two remaining major lines are
    // alternatives. The same stock cannot be used to pay for both.
    for (const id of lines(levels)) {
        for (const {level,bill} of lineBills(id,levels[id],forge,price,units,goal)) {
            add(id,level,bill)
        }
    }
    add(20,1,goal)
    return rows
}

module.exports={fundingCheckpoints,referenceTargets,checkpointWindow,checkpointMilestone}
