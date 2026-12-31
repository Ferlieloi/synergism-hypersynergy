// A heuristic for income comparisons only. Time-to-AOAG cannot be
// compared to a rate. Require a large lead over every sampled alternative.
function farBehind(net, alternatives) {
    return Number.isFinite(net) && net>0 && alternatives.length>0 &&
        alternatives.every(value=>Number.isFinite(value) && value<net/3)
}

// Preserve the best of each materially different option before paying for
// a full ordinary challenge rebuild. A cheap score must never compete with
// a rebuilt score in the final ranking.
function walletFinalists(runs,finish,screen=false) {
    const groups=new Map()
    for (const run of runs) {
        const outcome=finish(run)
        if (!outcome || !Number.isFinite(outcome.loss)) continue
        const buy=run.actions.find(a=>a.action==='buy')
        const push=run.actions.some(a=>a.action==='push')
        const kind=!buy?'hold':buy.seed==='p4x3'?'p4x3':buy.seed?'allocation':'rows'
        const key=[kind,push,!!run.s.platonicUpgrades[15],!!run.s.hsVisit].join('/')
        const prior=groups.get(key)
        if (!prior || outcome.loss<prior.loss) groups.set(key,{run,loss:outcome.loss})
    }
    const finalists=[...groups.values()]
    const leader=finalists.reduce((best,row)=>!best || row.loss<best.loss?row:best,undefined)
    // Keep hold, all winning-side orders and every close competitor.
    // The matching direct order is also checked after ranking.
    return finalists.filter(({run,loss})=>!screen || !leader.run.s.platonicUpgrades[15] ||
        run.s.platonicUpgrades[15] || !run.actions.some(a=>a.action==='buy') ||
        !farBehind(-leader.loss,[-loss])).map(x=>x.run)
}

// A grouped shortlist can retain a different allocation for the direct
// farm. Compare the winning push with its own paid order at the same time.
// settle() and push() append actions while preserving the original buy object.
function missingDirectFarm(winner, pool, checked) {
    const index=winner.actions.findIndex(a=>a.action==='push')
    if (index<0) return
    const sameOrder=r=>r.actions.length===index && r.actions.every((a,i)=>a===winner.actions[i])
    if (!checked.some(sameOrder)) return pool.find(sameOrder)
}

// After AOAG an extra corruption level can reverse a close purchase
// ranking. Probe at most one neighbour each for the old wallet leader,
// the ratio order and the latest preview, only after a paid C15 push.
// The complete-fill comparison adds one probe only if its push
// leads at the current level. Keep all original groups intact.
function postPushLeaders(pool,finish,maxLevel,provisional) {
    const groups=new Map()
    for (const run of pool) {
        if (!run.exit || run.level>=maxLevel || run.actions[0]?.action!=='buy') continue
        const seed=run.actions[0].seed
        if (seed==='complete' && !provisional?.actions.includes(run.actions.at(-1))) continue
        const key=seed==='community' || seed==='preview' || seed==='complete'?seed:'other'
        const net=finish(run)?.net
        if (!Number.isFinite(net) || net<=(groups.get(key)?.net??-Infinity)) continue
        groups.set(key,{run,net})
    }
    return [...groups.values()].map(x=>x.run)
}

// A hybrid winner can obscure the sheet's own best push. Resolve the
// sheet's paired direct farm independently, then reuse those exact runs
// in the combined comparison, even under aggressive Omega screening.
async function rebuildWallet(pool,{finish,verify,recheck,screen=false,sheet=[],parallel=false,optional=false}) {
    const {search}=require('./ascension-search.cjs')
    const checked=[],seen=new Set()
    // Start independent rebuilds together, but retain the serial order
    // for ties, verification and the sheet's matched no-push control.
    const short=walletFinalists(sheet,finish)
    const all=walletFinalists(pool,finish,screen)
    const ready=new Map()
    if (parallel) {
        const unique=[...new Set([...short,...all])]
        const results=await Promise.all(unique.map(r=>recheck(r)))
        unique.forEach((r,i)=>ready.set(r,results[i]))
    }
    const add=async run=>{
        if (!run || seen.has(run)) return
        seen.add(run)
        const exact=ready.has(run)?ready.get(run):await recheck(run)
        if (exact) checked.push(exact)
    }
    const rank=()=>search(checked,{finish,verify},{depth:0})
    const payable=()=>checked.some(r=>{
        const outcome=finish(r)
        return Number.isFinite(outcome?.loss) && (!verify || verify(outcome))
    })
    if (sheet.length) {
        for (const run of short) await add(run)
        // The extra proposals can be the only payable route.
        if (payable()) await add(missingDirectFarm(rank().best,sheet,checked))
    }
    for (const run of all) await add(run)
    // An unaffordable sheet finish must not prevent a later hybrid order.
    if (optional && !payable()) return
    let result=rank()
    const before=checked.length
    await add(missingDirectFarm(result.best,pool,checked))
    if (checked.length>before) result=rank()
    return {checked,result}
}

// The next P4x3 level can leave shard production below the current balance.
// Also price a small block and the largest payable block, always from the
// same wallet. The caller checks all currencies and the in-game level cap.
function* shardOrders(price) {
    let low=0,high=40
    const quotes=new Map()
    while (low<high) {
        const n=Math.ceil((low+high)/2)
        const q=price({upgrades:Array(n).fill(18),fundAbyss:true})
        if (q) {quotes.set(n,q);low=n}
        else high=n-1
    }
    for (const n of new Set([1,5,low])) {
        if (n>0 && n<=low) yield quotes.get(n)??price({upgrades:Array(n).fill(18),fundAbyss:true})
    }
}
module.exports={rebuildWallet,farBehind,walletFinalists,shardOrders,missingDirectFarm,postPushLeaders}
