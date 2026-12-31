// Search in raw hepteracts. Only the manual quote decides which clicks can
// actually be paid for. A full forge loses its base capacity on expansion.
function fillBudgets({balance,capacity,baseCapacity,unit},stock) {
    if (![unit,baseCapacity,capacity,balance,stock].every(Number.isFinite)
        || !(unit>0 && baseCapacity>0 && capacity>=baseCapacity && balance>=0 && balance<=capacity))
        throw Error('Invalid forge boundary')
    let units = capacity-balance
    let first, previous, last
    while (units*unit<=stock) {
        if (units>0) {
            previous = last
            last = Math.min(stock,units*unit*(1+4*Number.EPSILON))
            first ??= last
        }
        units += baseCapacity+capacity
        baseCapacity *= 2
        capacity *= 2
    }
    // A very large wallet may span hundreds of expansions.
    if (first === undefined) return []
    if (first === last) return [first]
    if (previous === first || previous === last) return [first,last]
    return [first,previous,last]
}

// Move along the boundary of the budget as well as towards its interior.
// Moving to cash tests whether a partial fill pays for itself. Unspent
// allocations (e.g. missing cubes) are immediately available to other forges.
function* neighbours(row,keys,stock,step) {
    const spend = row.spentByType
    const entries = Object.entries(spend).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1])
    const cash = Math.max(0,stock-row.spent)
    const donors = [...entries]
    if (cash>0) donors.unshift(['cash',cash])
    for (const [from,available] of donors) {
        const amount = Math.min(available,stock*step)
        for (const to of ['cash',...keys]) {
            if (from===to) continue
            const next = {...spend}
            if (from!=='cash') next[from] = available-amount
            if (to!=='cash') next[to] = (next[to]??0)+amount
            const total = Object.values(next).reduce((a,b)=>a+b,0)
            if (total>stock) {
                const largest = Object.keys(next).sort((a,b)=>next[b]-next[a])[0]
                next[largest] -= total-stock+stock*4*Number.EPSILON
            }
            yield {...row.plan,spend:next}
        }
    }
}

// Re-rank between rounds. Keep both the best return and a high-record
// alternative, since the current farming level may hide a corruption jump.
function refineAllocations(wallet,rows,consider) {
    const {forge,stock} = wallet
    if (!(stock>0) || !rows.some(r=>r.steps.length)) return
    const keys = Object.keys(forge).filter(k=>forge[k].unlocked)
    for (const k of keys) {
        for (const budget of fillBudgets(forge[k],stock)) consider({spend:{[k]:budget}})
    }
    const gain = r=>r.income?.gain ?? -Infinity
    for (const step of [.125,.03125,.0078125,.001953125]) {
        const paid = rows.filter(r=>r.steps.length)
        const best = paid.reduce((a,b)=>gain(a)>=gain(b)?a:b)
        const score = paid.reduce((a,b)=>a.record>b.record || (a.record===b.record && gain(a)>=gain(b))?a:b)
        const seeds = [...new Set([best,score])]
        for (const seed of seeds) {
            let count = 0
            const tryPlan = plan=>{
                if (consider(plan)) count++
                return count>=12/seeds.length
            }
            for (const id of [19,17,18]) {
                if (tryPlan({...seed.plan,upgrades:[...(seed.plan.upgrades??[]),id],fundAbyss:true})) break
            }
            if (seed.plan.upgrades?.length) tryPlan({...seed.plan,upgrades:seed.plan.upgrades.slice(0,-1)})
            for (const plan of neighbours(seed,keys,stock,step)) if (tryPlan(plan)) break
        }
    }
}

module.exports = {fillBudgets,neighbours,refineAllocations}
