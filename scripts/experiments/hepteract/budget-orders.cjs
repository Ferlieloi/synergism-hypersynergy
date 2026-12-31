// An order is a hint, never a list of clicks to send to the game. Fund
// Platonic levels again, then reallocate what is actually left. Orb counts
// belong to this order only and don't read the Distributor's settings.
const {combineQuotes}=require('./marginal-distribution.cjs')
const {fillBudgets}=require('./adaptive-purchases.cjs')
const {orbCost,orbOrder,withOrbs}=require('./orb-purchases.cjs')

function recipe(steps,wallet) {
    const upgrades=[],units={}
    let orbs=0
    for (const step of steps) {
        if (step.upgrade) upgrades.push(step.upgrade)
        if (step.orbs) orbs+=step.orbs
        if (step.craft) units[step.craft]=(units[step.craft]??0)+step.units
    }
    // Upgrade funding is repriced from the new Abyss balance. Only treat
    // additional Abyss crafts after the last purchase as discretionary.
    if (upgrades.length) {
        delete units.abyss
        for (let i=steps.length-1;i>=0 && !steps[i].upgrade;i--)
            if (steps[i].craft==='abyss') units.abyss=(units.abyss??0)+steps[i].units
    }
    const spend=Object.fromEntries(Object.entries(units).map(([k,n])=>[k,n*wallet.forge[k].unit]))
    return {upgrades,spend,orbs}
}

function* repriceOrders(s,model,orders) {
    const wallet=model.wallet(s),quote=model.quote(s,wallet)
    const seen=new Set(),prefixes=new Map(),prices=new Map()
    function* add(q) {
        if (!q?.steps.length) return
        const key=JSON.stringify(q.steps)
        if (seen.has(key)) return
        seen.add(key)
        yield q
    }
    function* variants() {
        for (const order of orders) {
            yield order
            // A whole block of shard levels can displace a useful fill.
            // Compare the same purchases with that block deferred.
            const upgrades=order.upgrades.filter(id=>id!==18)
            if (upgrades.length!==order.upgrades.length) yield {...order,upgrades}
            // A late reset can unlock the next level of the leading block.
            const id=upgrades.at(-1)
            if (!order.sample && (id===17 || id===19)) yield {...order,upgrades:[...upgrades,id],extra:true}
        }
    }
    for (const {upgrades,spend,orbs,extra,sample} of variants()) {
        let n=upgrades.length,prefix
        // A smaller actual wallet may buy only part of the planned prefix.
        // Nearby budgets often buy the same levels on the actual wallet.
        while (n) {
            const ids=upgrades.slice(0,n),key=ids.join(',')
            if (!prefixes.has(key)) prefixes.set(key,quote({upgrades:ids,fundAbyss:true}))
            prefix=prefixes.get(key)
            if (prefix) break
            n--
        }
        if (extra && n<upgrades.length) continue
        yield* add(prefix)
        if (!prices.has(prefix)) {
            const state=prefix?model.apply(s,prefix):s
            const remaining=prefix?model.wallet(state):wallet
            const price=prefix?model.quote(state,remaining):quote
            let powder
            prices.set(prefix,{remaining,price,perOrb:()=>powder??=model.perOrb(state),allocations:new Set()})
        }
        const {remaining,price,perOrb,allocations}=prices.get(prefix)
        const stock=remaining.stock
        if (!(stock>0)) continue
        const entries=Object.entries(spend).filter(([k,v])=>v>0 && remaining.forge[k]?.unlocked)
        const total=entries.reduce((a,[,v])=>a+v,0)+orbs*orbCost
        if (!(total>0 && Number.isFinite(total))) continue
        const full=!!(extra || sample)
        const key=JSON.stringify([entries,orbs,full])
        if (allocations.has(key)) continue
        allocations.add(key)
        // Preserve the absolute amount (saving the difference) as well as
        // the relative weights. Compete against buying no Orbs at all.
        for (const budget of new Set(full?[stock]:[Math.min(total,stock),stock])) {
            const orbShare=Math.min(1,orbs*orbCost/total)
            const splits=budget===stock && entries.length && orbs && orbShare<1?[orbShare,orbShare/2,Math.min(.6,orbShare*2),0]:[orbShare]
            for (const share of splits) {
                const order=orbOrder(budget,100*share)
                const scale=share===orbShare?budget/total:(budget-order.spent)/(total-orbs*orbCost)
                const amounts=Object.fromEntries(entries.map(([k,v])=>[k,v*scale]))
                const sum=Object.values(amounts).reduce((a,b)=>a+b,0)
                if (sum>stock-order.spent) {
                    const safe=(stock-order.spent)/sum*(1-8*Number.EPSILON)
                    for (const k in amounts) amounts[k]*=safe
                }
                const q=price({spend:amounts})
                if (!q) continue
                const paid=withOrbs(q,{...order,stock:stock-order.spent},perOrb())
                yield* add(prefix?combineQuotes(prefix,paid):paid)
            }
        }
    }
}

// A fallback for a reset that beats preparation. Probe several amounts
// committed to PU levels, then let each mixed order compete against the
// solo fills. These are sample budgets, independent of player settings.
function* quickOrders(s,model) {
    const w=model.wallet(s),price=model.quote(s,w)
    if (!(w.stock>0)) return
    const upgrades=[]
    const prefixes=[]
    for (const id of [15,17,19]) {
        for (let n=0;n<50;n++) {
            const q=price({upgrades:[...upgrades,id],fundAbyss:true})
            if (!q) break
            upgrades.push(id)
            prefixes.push({spent:q.spent,upgrades:upgrades.slice()})
        }
    }
    const seen=new Set()
    for (const fraction of [0,.25,.4,.55,.75]) {
        const chosen=prefixes.filter(p=>p.spent<=w.stock*fraction).at(-1)
        if (seen.has(chosen)) continue
        seen.add(chosen)
        const budget=w.stock-(chosen?.spent??0)
        if (!(budget>0)) continue
        const weights={chronos:52,challenge:20,abyss:2,accelerator:1,acceleratorBoost:1,multiplier:1,hyperrealism:1}
        const orbWeight=22
        const options=Object.entries(weights).filter(([k])=>w.forge[k]?.unlocked)
        const total=options.reduce((n,[,v])=>n+v,orbWeight)
        const spend=Object.fromEntries(options.map(([k,v])=>[k,budget*v/total]))
        yield {upgrades:chosen?.upgrades??[],spend,orbs:Math.floor(budget*orbWeight/total/orbCost),sample:true}
    }
}
// Near AOAG a fill plus Powder can outperform both an extra expansion
// and pure Orbs. Test each forge, including fills that leave cash unused.
function* quickFills(s,model) {
    const w=model.wallet(s),price=model.quote(s,w),perOrb=model.perOrb(s)
    for (const [k,f] of Object.entries(w.forge)) {
        if (!f.unlocked || f.unit>w.stock) continue
        const fill=fillBudgets(f,w.stock).at(-1)
        if (!fill) continue
        const q=price({spend:{[k]:fill}})
        if (!q?.steps.length) continue
        yield q
        const left=orbOrder(q.remaining,100)
        if (left.orbs && perOrb>0) yield withOrbs(q,{...left,stock:w.stock-left.spent},perOrb)
    }
}
module.exports={recipe,repriceOrders,quickOrders,quickFills}
