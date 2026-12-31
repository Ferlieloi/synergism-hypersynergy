// The old sheet's cost-effectiveness factor. With an empty wallet and
// constant income, this is the amount the old rate earns by break-even.
// It orders candidates. The actual decision uses the whole timed route.
function breakEvenCost(cost,multiplier) {
    if (!(Number.isFinite(cost) && cost>=0 && Number.isFinite(multiplier) && multiplier>1)) return Infinity
    return cost*(1+1/(multiplier-1))
}

// Ratios are target VALUES of balances, not shares of the new money.
// Vary one weight at a time around the player example. The Distributor
// proposes targets only. The manual quote handles secondary costs.
const example={chronos:80,hyperrealism:4,challenge:20,abyss:4,accelerator:4,acceleratorBoost:4,multiplier:4}
function* distributions(wallet,planDistribution,exampleOnly=false,weights=example) {
    const types=Object.entries(wallet.forge).filter(([key,f])=>weights[key]>0 && f.unlocked)
        .map(([key,f])=>({key,unitCost:f.unit,ratio:weights[key],balance:f.balance,
            finalCapacity:f.capacity,baseCapacity:f.baseCapacity}))
    if (types.length<2 && !exampleOnly) return
    const variants=[types]
    for (const type of types) {
        for (const factor of [.25,4]) variants.push(types.map(t=>t===type?{...t,ratio:t.ratio*factor}:t))
    }
    const seen=new Set()
    for (const variant of exampleOnly?[types]:variants) {
        const {targets}=planDistribution({hepteracts:wallet.stock,types:variant},true)
        const spend={}
        for (const {key,units} of targets) if (units) spend[key]=units*wallet.forge[key].unit
        const total=Object.values(spend).reduce((a,b)=>a+b,0)
        if (!total && !exampleOnly) continue
        if (total>wallet.stock) {
            const last=Object.keys(spend).sort((a,b)=>spend[b]-spend[a])[0]
            spend[last]=Math.max(0,spend[last]-(total-wallet.stock)-wallet.stock*4*Number.EPSILON)
        }
        const key=JSON.stringify(spend)
        if (seen.has(key)) continue
        seen.add(key)
        yield {spend}
    }
}

// Requote the whole prefix in manual order, so secondary resources are
// shared and a paid level can't spend the same Abyss twice. Use a single
// next step per forge, never a repeated percentage of a shrinking wallet.
function* greedyPlans(wallet,quote,rate,tau,goalCost,unavailable) {
    let plan={spend:{},upgrades:[],fundAbyss:true}
    let current=quote(plan)
    let before=rate(current),target=goalCost(current)
    for (let round=0;round<8;round++) {
        const candidates=[]
        for (const [k,f] of Object.entries(wallet.forge)) {
            if (!f.unlocked || k==='abyss' && plan.upgrades.length) continue
            const forge=current.entry.hepteracts[k]
            const multiple=2**(forge.TIMES_CAP_EXTENDED-f.expansions)
            const cap=f.capacity*multiple
            const units=forge.BAL<cap?cap-forge.BAL:cap+f.baseCapacity*multiple
            const budget=Math.min(current.remaining,units*f.unit*(1+4*Number.EPSILON))
            if (budget<f.unit) continue
            const previous=current.spentByType[k]??0
            const spend={...plan.spend,[k]:previous+budget}
            // Earlier budgets can reserve more than their rounded crafts
            // cost. Keep those budgets intact and trim only the new step.
            const total=Object.values(spend).reduce((a,b)=>a+b,0)
            if (total>wallet.stock) {
                spend[k]-=(total-wallet.stock)+wallet.stock*8*Number.EPSILON
                if (!(spend[k]>previous) || Object.values(spend).reduce((a,b)=>a+b,0)>wallet.stock) continue
            }
            candidates.push({...plan,spend})
        }
        for (const id of [15,17,18,19]) candidates.push({...plan,upgrades:[...plan.upgrades,id]})
        let best
        for (const candidate of candidates) {
            let q
            try {q=quote(candidate)} catch(e) {if(unavailable.test(e.message)) continue; throw e}
            if (q.spent<=current.spent && candidate.upgrades.length===plan.upgrades.length) continue
            const next=rate(q)
            if (!(next>before)) continue
            const required=goalCost(q)
            // Expansion can reduce the remaining cost to reach PU20. Conversely
            // an upgrade bought with held Abyss can increase it.
            const cost=Math.max(0,(q.spent-current.spent)+(required-target))
            const score=breakEvenCost(cost,(next/before)**tau)
            if (score<(best?.score??Infinity)) best={plan:candidate,q,score,next,required}
        }
        if (!best) break
        plan=best.plan
        current=best.q
        before=best.next
        target=best.required
        yield plan
    }
}
module.exports={breakEvenCost,distributions,greedyPlans,example}
