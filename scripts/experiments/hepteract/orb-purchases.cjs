const {distributions,example}=require('./purchase-seeds.cjs')
const cost=250000

function orbOrder(stock,percent) {
    if (!(Number.isFinite(stock) && stock>=0 && percent>=0 && percent<=100))
        throw Error('Invalid Orb budget')
    let orbs=Math.floor(Math.floor(stock*percent/100)/cost)
    if (orbs*cost>stock) orbs=Math.floor(orbs*(1-2*Number.EPSILON))
    const spent=orbs*cost
    return {orbs,spent,stock:stock-spent}
}

// Filling a cheap forge then spending the residue on Orbs is sensitive
// to subtraction order. In a large wallet stock - (stock - paid) can
// round far below paid. Reserve the actual forge quote in both orders,
// trimming only the tail of the proposed Orb count when required.
function surplusOrbs(stock,q) {
    const order=orbOrder(q.remaining,100)
    let {orbs,spent}=order
    if (stock-spent<q.spent || spent+q.spent>stock) {
        orbs=Math.max(0,Math.min(orbs,Math.floor((stock-q.spent)/cost)))
        spent=orbs*cost
        if (stock-spent<q.spent || spent+q.spent>stock) {
            orbs=Math.floor(orbs*(1-2*Number.EPSILON))
            spent=orbs*cost
        }
    }
    return {orbs,spent,stock:stock-spent}
}

// The forge quote already uses only the post-Orb budget. Keep Orbs out of
// forge balances and the subsequent Distributor ratio calculation.
function withOrbs(q,order,powderPerOrb) {
    if (!order.orbs) return q
    if (!(Number.isFinite(powderPerOrb) && powderPerOrb>=0)) throw Error('Invalid Powder conversion')
    const {orbs,spent,stock}=order
    if (q.spent>stock*(1+1e-12)) throw Error('Forge order exceeds post-Orb stock')
    const remaining=Math.max(0,stock-q.spent)
    return {...q,remaining,spent:q.spent+spent,orbSpend:spent,steps:[{orbs},...q.steps],
        entry:{...q.entry,wowAbyssals:remaining,overfluxOrbs:q.entry.overfluxOrbs+orbs,
            overfluxPowder:q.entry.overfluxPowder+orbs*powderPerOrb}}
}

function distributorQuote(wallet,plan,quote,powderPerOrb,percent=3,weights=example) {
    const order=orbOrder(wallet.stock,percent)
    const proposal=distributions({...wallet,stock:order.stock},plan,true,weights).next().value
    return withOrbs(quote(proposal),order,powderPerOrb)
}
// Keep no-Orb routes intact. Try spending only cash left by a good fill,
// and also compete for money already assigned to the dominant forges.
function* orbAlternatives(wallet,quote,result,powderPerOrb,shortlist=false) {
    if (!(powderPerOrb>0 && wallet.stock>=cost)) return
    const {stock}=wallet
    const seen=new Set()
    function* add(q,order) {
        if (!order.orbs) return
        const id=JSON.stringify([q.steps,order.orbs])
        if (seen.has(id)) return
        seen.add(id)
        yield withOrbs(q,order,powderPerOrb)
    }
    const rows=[...result.samples].sort((a,b)=>b.rate-a.rate || a.q.spent-b.q.spent)
    const cash=new Set()
    for (const {q} of rows) {
        if (q.remaining<cost) continue
        const bucket=Math.floor(Math.log2(q.remaining/stock))
        if (cash.has(bucket)) continue
        cash.add(bucket)
        yield* add(q,surplusOrbs(stock,q))
        if (cash.size===(shortlist?1:6)) break
    }
    const top=result.best.q
    const donors=Object.keys(top.spentByType).sort((a,b)=>top.spentByType[b]-top.spentByType[a]).slice(0,2)
    for (const percent of shortlist?[3,100]:[.5,1,3,5,10,15,20,30,50,100]) {
        const order=orbOrder(stock,percent)
        if (!order.orbs) continue
        if (order.stock>=top.spent) yield* add(top,order)
        else {
            for (const k of donors) {
                const remaining=top.spentByType[k]-(top.spent-order.stock)
                if (remaining<0) continue
                const spend={...top.spentByType,[k]:remaining*(1-8*Number.EPSILON)}
                yield* add(quote({spend}),order)
            }
        }
        if (percent===100 || percent===3) yield* add(result.hold.q,order)
    }
}
// A Hyperrealism purchase can lose every immediate comparison. Requote
// near the leading allocation while preserving its exact Orb order.
function* blessingAlternatives(wallet,quote,top,powderPerOrb) {
    const forge=wallet.forge.hyperrealism
    if (!forge?.unlocked) return
    const spent=top.orbSpend??0
    const order={orbs:spent/cost,spent,stock:wallet.stock-spent}
    const paid=top.spentByType
    const own=paid.hyperrealism??0
    const donor=Object.keys(paid).filter(k=>k!=='hyperrealism')
        .sort((a,b)=>paid[b]-paid[a])[0]
    const available=top.remaining+own+(paid[donor]??0)
    if (available<forge.unit) return
    const fills=require('./adaptive-purchases.cjs').fillBudgets(forge,available)
    const seen=new Set()
    for (const n of [...fills,...[.01,.03,.05,.10].map(f=>order.stock*f)]) {
        if (n>available || n<forge.unit || n===own) continue
        const spend={...paid,hyperrealism:n}
        if (donor) spend[donor]=Math.min(paid[donor],available-n)*(1-8*Number.EPSILON)
        const q=quote({spend})
        if (!(q.spentByType.hyperrealism>0)) continue
        const key=JSON.stringify(q.steps)
        if (seen.has(key)) continue
        seen.add(key)
        yield withOrbs(q,order,powderPerOrb)
    }
}
module.exports={orbCost:cost,orbOrder,surplusOrbs,withOrbs,distributorQuote,orbAlternatives,blessingAlternatives}
