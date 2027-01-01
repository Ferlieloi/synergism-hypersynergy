'use strict'
const {marginalOrders}=require('./post-marginal.cjs')
const {reserveOrders}=require('./reserve-orders.cjs')
const {orbOrder,withOrbs}=require('./orb-purchases.cjs')

// A very large carried timer or bank can be worth much more than the next
// farm. Read its production directly, never by adding debits back to net.
function productionScore(payout,spent,bank) {
    // At most a tenth of a percent for retaining the entire bank. A small
    // extra expense competes against just its own fraction of that allowance.
    return payout*(1-.001*(bank>0?spent/bank:0))
}

function reserveFor(stock) {
    return Number('1e'+(Math.floor(Math.log10(stock))-3))
}

// Reprice complete mixes and an independent Chronos fill. The wallet pass
// can also top up the existing order and explore both sides of each fill.
// The preview stays small because it runs at every candidate reset time.
function* productionOrders(s,w,model,gross,{base,community,preview=false}={}) {
    const {stock,forge}=w
    if (!(stock>0 && Number.isFinite(stock) && gross>0) || s.hsLastAscension) return
    const reserve=Math.max(reserveFor(stock),base?.reserve??0)
    const free=stock-reserve-stock*1e-10
    if (!(free>0)) return
    const seen=new Set()
    function* offer(q) {
        if (!q?.steps.length || !(q.remaining>=reserve+stock*1e-12)) return
        const key=JSON.stringify(q.steps)
        if (seen.has(key)) return
        seen.add(key)
        yield {...q,reserve}
    }
    const price=model.quote(s,w)
    if (forge.chronos?.unlocked && free>=forge.chronos.unit)
        yield* offer(price({spend:{chronos:free}}))
    const powder=model.perOrb(s)
    if (powder>0) {
        // The usual 3% Orb order can exhaust the bank. Keep the community
        // forge allocations intact and trim only Orbs to fund the reserve.
        if (community && community.remaining<reserve) {
            let safe
            for (const q of reserveOrders(s,community,powder,true))
                if (q.remaining>=reserve && (!safe || q.remaining<safe.remaining)) safe=q
            // reserveOrders already checks the native rounding margin.
            if (safe) yield safe
        }
        const estimates=preview?[gross,stock*4]:[
            ...[.02,.08,.2,.4,.6,.8,1,1.05,1.1,1.18,1.25,1.4,1.6,1.85,2,2.25,2.6,3,3.5,4,5,6,8,12].map(x=>gross*x),
            ...[.25,.5,1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6].map(x=>stock*x)]
        for (const estimate of new Set(estimates))
            for (const q of marginalOrders(s,w,model,estimate,price)) yield* offer(q)
    }
    if (preview || !forge.chronos?.unlocked) return
    const support={}
    let orbs=0,chronos=0
    for (const step of base?.steps??[]) {
        if (step.orbs) orbs+=step.orbs*250000
        if (!step.craft) continue
        const cost=step.units*forge[step.craft].unit
        if (step.craft==='chronos') chronos+=cost
        else support[step.craft]=(support[step.craft]??0)+cost*(1+4*Number.EPSILON)
    }
    const available=free-orbs-Object.values(support).reduce((a,b)=>a+b,0)
    const order=orbOrder(orbs,100)
    for (const fraction of [.001,.002,.005,.01,.015,.02,.025,.03,.04,.05,.06,.07,.08,.09,.10,.12,.15,.17,.2,.24,.28,.32,.4,.5,.6,.7,.8,.9,.95,.98,.995,1]) {
        const amount=Math.min(available,chronos+fraction*stock)
        if (!(amount>chronos)) break
        const q=price({spend:{...support,chronos:amount}})
        if (q && q.remaining>=orbs+reserve)
            yield* offer(orbs?withOrbs(q,{...order,stock:stock-order.spent},powder):q)
        if (amount===available) break
    }
}

// The earlier pass chose the push, rebuilt corruption and Orb reserve.
// Refine purchases on that same farm only. Keep the incumbent on a tie
// unless a cheaper order achieves the same result.
function productionWinner(winner,pool,finish,stock,extra) {
    const initial=winner.actions.find(a=>a.action==='buy')
    const reserve=Math.max(reserveFor(stock),initial?.reserve??0)
    let top=-Infinity,paid=Infinity,best=winner
    function consider(run) {
        if (!!run.exit!==!!winner.exit || run.level!==winner.level) return
        const buy=run.actions.find(a=>a.action==='buy')
        if (run!==winner && buy && !(buy.remaining>=reserve && buy.remaining>stock*1e-4)) return
        const income=finish(run)?.actions.at(-1)?.payout
        if (!(income>0 && Number.isFinite(income))) return
        const spent=buy?.spent??0
        const value=productionScore(income,spent,stock)
        if (value>top || value===top && spent<paid) {best=run;top=value;paid=spent}
    }
    consider(winner)
    for (const run of pool) if (run!==winner) consider(run)
    for (const run of extra) consider(run)
    return best
}
module.exports={productionOrders,productionWinner,productionScore,reserveFor}
