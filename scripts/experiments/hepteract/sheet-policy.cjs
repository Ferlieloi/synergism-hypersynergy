// A row is one complete fill or one Platonic upgrade. Rank the next
// target even when it costs more than today's wallet. Only the real quote
// can turn a row into an executable purchase.
const {breakEvenCost}=require('./purchase-seeds.cjs')
const {withOrbs}=require('./orb-purchases.cjs')
const {combineQuotes}=require('./marginal-distribution.cjs')
const orbPrice=250000
const forgeKeys=['chronos','challenge','abyss','hyperrealism','accelerator','acceleratorBoost','multiplier']
const secondaryForges=['hyperrealism','accelerator','acceleratorBoost','multiplier']
const support=new Set(['challenge','accelerator','acceleratorBoost','multiplier','PU18'])

// The sheet matches marginal Orb cost effectiveness to the next row.
// Use the game's current Powder multiplier and Tau. For very large stocks
// the effect of one Orb is smaller than one ulp, so use the log derivative.
function powderCost(powder,perOrb,tau) {
    if (!(perOrb>0)) return Infinity
    const l=Math.log10(Math.max(1,powder))
    const scale=powder<=1e4?1e4+powder:powder*Math.LN10*((16+l*l)/(2*l))
    return orbPrice*scale/(tau*perOrb)
}
function orbTarget(powder,perOrb,tau,ce) {
    if (!(perOrb>0 && Number.isFinite(ce) && powderCost(powder,perOrb,tau)<ce)) return 0
    // The two branches meet at 10,000 but the slope drops there.
    let target=Math.min(1e4,ce/orbPrice*tau*perOrb-1e4)
    if (powderCost(1e4*(1+Number.EPSILON),perOrb,tau)<ce) {
        let low=4, high=300
        for (let i=0;i<56;i++) {
            const mid=(low+high)/2
            if (powderCost(10**mid,perOrb,tau)<ce) low=mid
            else high=mid
        }
        target=10**low
    }
    const n=Math.max(0,Math.floor((target-powder)/perOrb))
    // Bisection approaches the boundary from below. Accept the next
    // whole Orb if rounding left it exactly on the target.
    return n<Number.MAX_SAFE_INTEGER && powderCost(powder+(n+1)*perOrb,perOrb,tau)<=ce?n+1:n
}

function nextFill(f) {
    return (f.balance<f.capacity?f.capacity-f.balance:f.capacity+f.baseCapacity)*f.unit
}

// A nominal price divided back by its unit can round just below
// the cap, leaving a tiny gap whose production gain rounds to zero.
function fillBudget(cost,stock) {
    return Math.min(stock,cost*(1+4*Number.EPSILON))
}

// Batch only entire fills. No Abyss, Platonic levels or expansion without
// a refill. Bound the total debit across all forges by the opening wallet.
function cheapFills(wallet,limit,keys=forgeKeys) {
    const spend={}
    let remaining=limit
    for (const key of keys) {
        const f=wallet.forge[key]
        if (key==='abyss' || !f?.unlocked) continue
        let cost=nextFill(f)
        let next=(f.capacity+f.baseCapacity)*f.unit*(f.balance===f.capacity?2:1)
        if (!(cost>0 && next>0)) continue
        while (cost<=remaining) {
            spend[key]=(spend[key]??0)+cost
            remaining-=cost
            cost=next
            next*=2
        }
    }
    return spend
}

// The pre-AOAG baseline supplements the ranked rows only. The extended
// diagnostic can instead rank all seven forges and PU18 independently.
function sheetOptions(policy,post,cheapFraction=.001) {
    const extended=policy==='extended' || policy==='cheap'
    const baseline=!post && (policy==='sheet' || policy==='hybrid')
    return {extended,cheapFraction:baseline || policy==='cheap'?cheapFraction:0}
}

function cheapQuote(s,original,quote,extended,cheapFraction) {
    if (cheapFraction>0 && original.stock>0) {
        const limit=original.stock*cheapFraction
        const spend=cheapFills(original,limit,extended?forgeKeys:secondaryForges)
        if (Object.keys(spend).length) {
            const budgets=Object.fromEntries(Object.entries(spend).map(([k,v])=>[k,fillBudget(v,original.stock)]))
            const q=quote(s,original)({spend:budgets})
            if (q && q.spent>0 && q.spent<=limit &&
                Object.entries(spend).every(([k,n])=>q.spentByType[k]>=n*(1-1e-12)))
                return q
        }
    }
}

function forgeCost(w,key) {
    const f=w.forge[key]
    if (!f?.unlocked) return
    // Abyss gives the achievement at expansion. A partial forge
    // must first fill, then replace the lost base in this quote.
    const cost=key==='abyss' && f.balance<f.capacity
        ?(f.capacity-f.balance+f.baseCapacity)*f.unit:nextFill(f)
    if (!(cost>0 && cost<1e300)) return
    return cost
}

// Same marginal Challenge quote for advance preparation and the next
// comparison on the current wallet. Never spend the temporary stock.
function challengeProbe(s,{wallet,quote,apply},w=wallet(s)) {
    const challenge=forgeCost(w,'challenge')
    if (!challenge) return
    const q=quote(s,{...w,stock:1e300})({spend:{challenge:fillBudget(challenge,1e300)}})
    if (q?.steps.length) return apply(s,{...q,remaining:Math.max(0,w.stock-q.spent)})
}

function sheetPlan(name,w) {
    if (['PU15','PU17','PU19'].includes(name)) return {upgrades:[Number(name.slice(2))],fundAbyss:true}
    const cost=forgeCost(w,name)
    if (cost && cost<=w.stock) return {spend:{[name]:fillBudget(cost,w.stock)}}
}

// Probe from the actual paid prefix. The next Orb count is unknown, so
// these quotes are only hints for the C15 scorer, never purchase rows.
function* repeatProbes(s,model,name,wide) {
    const upgrade=name==='PU17' || name==='PU19'
    if (!upgrade && !(wide && name==='abyss')) return
    const depth=wide && upgrade?2:1
    for (let i=0;i<depth;i++) {
        const w=model.wallet(s)
        const plan=sheetPlan(name,w)
        if (!plan) return
        const q=model.quote(s,w)(plan)
        if (!q?.steps.length) return
        s=model.apply(s,q)
        yield s
        const marginal=challengeProbe(s,model)
        if (marginal) yield marginal
    }
}

// Replay only names and Orb counts from the projected sheet. Recalculate the cheap
// bundle, costs, materials and cube balances on the actual wallet. The
// extra Challenge quote is the marginal comparison needed on each row.
// These states can prime C15 calculations but never become candidates.
function* sheetProbes(start,model,rows,{cheapFraction}) {
    const {wallet,quote,apply,perOrb}=model
    let s=start
    const cheap=cheapQuote(s,wallet(s),quote,false,cheapFraction)
    if (cheap) s=apply(s,cheap)
    yield s
    for (const {name,orbs} of rows) {
        const w=wallet(s)
        const probe=challengeProbe(s,model,w)
        if (probe) yield probe
        const plan=sheetPlan(name,w)
        if (!plan) break
        const q=quote(s,w)(plan)
        const spent=orbs*orbPrice
        if (!q?.steps.length || q.spent+spent>w.stock) break
        s=apply(s,withOrbs(q,{orbs,spent,stock:w.stock-spent},perOrb(s)))
        yield s
    }
}

function* sheetOrders(start,model,{extended=false,cheapFraction=0,maxRows=128}={}) {
    if (!(cheapFraction>=0 && cheapFraction<=1) || !(Number.isInteger(maxRows)&&maxRows>0))
        throw Error('Invalid sheet policy limits')
    const {wallet,quote,apply,rate,goal,perOrb,tau}=model
    let s=start, prefix
    const merge=q=>{
        s=apply(s,q)
        prefix=prefix?combineQuotes(prefix,q):q
        return prefix
    }
    const original=wallet(s)
    if (original.stock>=goal(s,original)) return
    const cheap=cheapQuote(s,original,quote,extended,cheapFraction)
    if (cheap) yield {name:'cheap',q:merge(cheap)}
    for (let i=0;i<maxRows;i++) {
        const w=wallet(s)
        const terminal=goal(s,w)
        if (w.stock>=terminal) return
        const price=quote(s,{...w,stock:1e300})
        const actual=quote(s,w)
        let best={name:'AOAG',ce:terminal,cost:terminal}
        const before={}
        function consider(name,plan,minimum=0) {
            if (!(minimum>=0 && minimum<best.ce)) return
            const q=price(plan)
            if (!q || !q.steps.length || q.spent<minimum*(1-1e-12)) return
            // Never project the temporary pricing wallet into income.
            const next=apply(s,{...q,remaining:Math.max(0,w.stock-q.spent)})
            const kind=support.has(name)?'push':name==='hyperrealism'?'opening':'direct'
            const base=before[kind]??=rate(s,kind)
            const multiplier=(rate(next,kind)/base)**tau
            // Stored Abyss spent by a PU must eventually be replaced.
            const stored=plan.upgrades?(w.forge.abyss.balance-next.hepteracts.abyss.BAL)*w.forge.abyss.unit:0
            const ce=breakEvenCost(q.spent+stored,multiplier)
            if (ce<best.ce) best={name,ce,cost:q.spent,plan,multiplier}
        }
        for (const id of extended?[15,17,18,19]:[15,17,19])
            consider('PU'+id,{upgrades:[id],fundAbyss:true})
        for (const key of extended?forgeKeys:forgeKeys.slice(0,3)) {
            const cost=forgeCost(w,key)
            if (!cost) continue
            consider(key,{spend:{[key]:fillBudget(cost,1e300)}},cost)
        }

        if (!Number.isFinite(best.ce)) return
        const per=perOrb(s)
        const orbs=orbTarget(s.overfluxPowder,per,tau,best.ce)
        const orbSpend=orbs*orbPrice
        // At the terminal row, farming just to buy Powder would delay
        // the rune. Only test an affordable order against holding.
        if (!best.plan && !(orbs && orbSpend<=w.stock)) return
        const need=orbSpend+(best.plan?best.cost:0)
        if (need>w.stock) {
            yield {name:best.name,need,ce:best.ce,orbs}
            return
        }
        const plan=best.plan?.spend
            ?{spend:{[best.name]:Math.min(w.stock,best.plan.spend[best.name])}}:best.plan
        const q=actual(plan??{})
        if (!q || (best.plan && q.spent<best.cost*(1-1e-12))) return
        const order={orbs,spent:orbSpend,stock:w.stock-orbSpend}
        const paid=withOrbs(q,order,per)
        yield {name:best.plan?best.name:'orbs',ce:best.ce,orbs,multiplier:best.multiplier,q:merge(paid)}
        if (!best.plan) return
    }
    yield {truncated:true}
}
module.exports={sheetOrders,sheetProbes,challengeProbe,repeatProbes,sheetOptions,cheapFills,nextFill,orbTarget,powderCost}
