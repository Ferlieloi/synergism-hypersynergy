'use strict'
const {orbOrder,withOrbs}=require('./orb-purchases.cjs')

// Estimate the benefit of balance B as T log(B), in hepteracts. Each
// extra unit up to T pays its own cost. An expansion first consumes the
// base capacity. A full doubling pays when T log(2) covers both costs.
function meterBudget(f,T) {
    if (!f?.unlocked) return 0
    const balance=f.balance*f.unit,cap=f.capacity*f.unit
    if (!(T>balance && cap>0)) return 0
    if (T<=cap) return T-balance
    const loss=f.baseCapacity/f.capacity
    const limit=T*Math.LN2/(1+loss)
    const full=cap*2**Math.max(0,Math.floor(Math.log2(limit/cap))+1)
    const spent=full-balance+(full-cap)*loss
    // Compare stopping at the last profitable fill to one more partial.
    const amount=Math.min(2*full,T)
    const extra=amount-full+loss*full
    return amount>full && T*Math.log(amount/full)>extra ? spent+extra : spent
}

// These approximate elasticities suggest additional orders. Only the
// normal pricing, C15 and farming estimates can select a purchase.
function marginalOrders(start,w,model,gross,quote) {
    const {stock,forge}=w
    if (!start.platonicUpgrades[20] || start.hsLastAscension || !(stock>0 && gross>0)) return []
    const powder=model.perOrb(start)
    const reserve=Number('1e'+(Math.floor(Math.log10(stock))-3))
    const cash=stock-reserve-stock*1e-10
    if (!(powder>0 && reserve>=1 && cash>0 && Number.isFinite(cash+gross))) return []
    const price=quote??model.quote(start,w)
    const power=model.tau*(1/6+start.platonicUpgrades[19]/750)
    const prior=start.overfluxPowder*250000/powder
    const ratio=2*model.tau/Math.log(Math.max(1e8,start.overfluxPowder,stock*.03*powder/250000))
    const weights={chronos:power,challenge:.014,abyss:.0016,accelerator:.009,acceleratorBoost:.005,multiplier:.010}
    const quotes=[],seen=new Set()
    // One productive Chronos doubling raises gross by roughly 20%.
    // Keep the existing mixes when a full proposal cannot be funded.
    for (const estimate of [gross*1.2,gross]) {
        const spend={}
        let total=0
        for (const [k,factor] of Object.entries(weights)) {
            const value=meterBudget(forge[k],estimate*factor)
            if (value>0) {spend[k]=value*(1+4*Number.EPSILON);total+=value}
        }
        const orb=Math.max(0,ratio*estimate-prior)
        if (total+orb>cash) continue
        const paid=price({spend})
        if (!paid?.steps.length) continue
        const order=orbOrder(orb,100)
        if (order.spent+reserve>paid.remaining) continue
        const final=withOrbs(paid,{...order,stock:stock-order.spent},powder)
        if (!(final.remaining>=reserve+stock*1e-12)) continue
        const key=JSON.stringify(final.steps)
        if (seen.has(key)) continue
        seen.add(key)
        quotes.push({...final,reserve})
    }
    return quotes
}
module.exports={meterBudget,marginalOrders}
