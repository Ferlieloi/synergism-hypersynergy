const {fillBudgets}=require('./adaptive-purchases.cjs')

// A fixed wallet, no prescribed ratios. Every observation is a joint manual
// quote. The evaluator may keep the existing record or simulate a new push.
function optimiseDistribution({stock,forge},quote,evaluate,stopAfterSeeds) {
    const keys=Object.keys(forge).filter(k=>forge[k].unlocked && forge[k].unit<=stock)
    const seen=new Map()
    let winner
    const trial=amounts=>{
        const spend={...amounts}
        const total=Object.values(spend).reduce((a,b)=>a+b,0)
        if (total>stock) {
            const k=Object.keys(spend).sort((a,b)=>spend[b]-spend[a])[0]
            spend[k]=Math.max(0,spend[k]-(total-stock)-stock*8*Number.EPSILON)
        }
        const q=quote({spend})
        const id=JSON.stringify(q.steps)
        if (!seen.has(id)) {
            const row={q,...evaluate(q)}
            seen.set(id,row)
            if (!winner || row.rate>winner.rate || row.rate===winner.rate && q.spent<winner.q.spent) winner=row
        }
        return seen.get(id)
    }
    const hold=trial({})
    const best=()=>winner
    // Boundary optima are common. Include the last affordable fills even
    // when a full wallet would expand again, consuming the existing balance.
    for (const k of keys) {
        for (const cost of [...fillBudgets(forge[k],stock),stock]) trial({[k]:cost})
    }
    // A previous C15 record can hide every individual contribution. Try
    // simultaneous purchases before using marginal improvements to steer.
    if (keys.length>1) {
        trial(Object.fromEntries(keys.map(k=>[k,stock/keys.length])))
        const anchor=best().q.spentByType
        const main=Object.keys(anchor).sort((a,b)=>anchor[b]-anchor[a])[0]
        if (main) {
            for (const f of [1/2,1/16,1/512]) {
                trial(Object.fromEntries(keys.map(k=>[k,stock*(k===main?1-f:f/(keys.length-1))])))
            }
        }
    }
    // A caller can stop a clearly weaker alternative after its single-forge
    // boundaries and mixed allocations have all been priced.
    if (stopAfterSeeds?.([...seen.values()]))
        return {hold,best:best(),samples:[...seen.values()],screened:true}
    // Optimise one forge against the largest other allocation plus cash.
    // Always transfer actual paid amounts. A capped / material-limited forge
    // may leave much more available than the nominal split suggests.
    for (const step of [1/8,1/32,1/128,1/512,1/2048]) {
        for (const k of keys) {
            const q=best().q
            const paid=q.spentByType
            const other=Object.keys(paid).filter(x=>x!==k).sort((a,b)=>paid[b]-paid[a])[0]
            const own=paid[k]??0
            const available=(paid[other]??0)+q.remaining+own
            const move=amount=>{
                const spend={...paid,[k]:amount}
                if (other) spend[other]=Math.max(0,available-amount)
                return trial(spend)
            }
            if (own>0) move(Math.max(0,own-stock*step))
            if (available>own) move(Math.min(available,own+stock*step))
        }
    }
    // The strongest forge may sit at a cap. Moving a small amount out of
    // it then always loses, even when reallocating the rest would win.
    // Test a second donor, repeated moves on smooth slopes and exact
    // expansion thresholds for the Abyss achievement.
    for (const step of [1/8,1/32,1/128,1/512,1/2048]) {
        for (const k of keys) {
            const start=best().q
            const donors=Object.keys(start.spentByType).filter(x=>x!==k)
                .sort((a,b)=>start.spentByType[b]-start.spentByType[a]).slice(0,2)
            for (const donor of donors) {
                const {spentByType:paid,remaining}=best().q
                if (!paid[donor]) continue
                const own=paid[k]??0
                const available=paid[donor]+remaining+own
                const move=n=>trial({...paid,[k]:n,[donor]:available-n})
                if (step===1/8) {
                    if (own) move(0)
                    for (const cost of fillBudgets(forge[k],available)) move(cost)
                    if (k==='abyss') {
                        const {balance,capacity,baseCapacity,unit}=forge[k]
                        let cost=(capacity-balance+baseCapacity)*unit
                        // A full first balance need only replace the expansion loss.
                        for (let i=0;i<8 && cost<=available;i++) {
                            move(Math.min(available,cost*(1+8*Number.EPSILON)))
                            cost+=(capacity+2*baseCapacity)*unit*2**i
                        }
                    }
                }
                for (let i=1;i<=3;i++) {
                    const amount=Math.min(available,own+stock*step*i)
                    if (move(amount)!==best() || amount===available) break
                }
            }
        }
    }
    return {hold,best:best(),samples:[...seen.values()]}
}

// Final values are in comparable raw hepteracts. Expansion losses affect
// the purchase cost but don't remain in the balance used by Distributor.
function describeDistribution(wallet,row,tau) {
    const {q,rate,pushed}=row
    const values=Object.entries(wallet.forge).filter(([,f])=>f.unlocked)
        .map(([k,f])=>[k,q.entry.hepteracts[k].BAL*f.unit])
    const total=values.reduce((sum,[,n])=>sum+n,0)
    return {farm60:(rate*60)**tau,push:pushed,remaining:q.remaining,
        orbShare:(q.orbSpend??0)/wallet.stock,
        budgetShare:Object.fromEntries(values.map(([k])=>[k,(q.spentByType[k]??0)/wallet.stock])),
        balanceShare:Object.fromEntries(values.map(([k,v])=>[k,total?v/total:0])),steps:q.steps}
}
// The second quote starts from the first quote's debited wallet, including
// secondary resources. Only the click list and cost breakdown are cumulative.
function combineQuotes(prefix,next) {
    const spentByType={...prefix.spentByType}
    for (const [k,v] of Object.entries(next.spentByType)) spentByType[k]=(spentByType[k]??0)+v
    return {...next,spent:prefix.spent+next.spent,spentByType,steps:[...prefix.steps,...next.steps]}
}
module.exports={optimiseDistribution,describeDistribution,combineQuotes}
