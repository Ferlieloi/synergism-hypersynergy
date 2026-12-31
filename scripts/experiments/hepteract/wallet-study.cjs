// Controlled first-wallet comparisons. Only exact paid orders with the
// same push decision share an ordinary rebuild. Names aren't cache keys.
const {walletFinalists,missingDirectFarm}=require('./wallet-finalists.cjs')
const {search,incomeAtDeadline}=require('./ascension-search.cjs')
const {fillBudgets}=require('./adaptive-purchases.cjs')
const {combineQuotes}=require('./marginal-distribution.cjs')
const {distributorQuote,orbOrder,withOrbs}=require('./orb-purchases.cjs')

const purchase=r=>r.actions[0]?.action==='buy'?r.actions[0]:undefined
const pushed=r=>r.actions.some(a=>a.action==='push')
const key=r=>JSON.stringify([purchase(r)?.steps??[],pushed(r)])
function source(r) {
    const buy=purchase(r)
    if (!buy) return 'hold'
    if (buy.seed==='orbs' && buy.steps.some(s=>s.upgrade)) return 'orbsAfterUpgrades'
    return buy.seed??'sheet'
}
function coverage(wallet,pool,checked) {
    const summary={}
    for (const [k,f] of Object.entries(wallet.forge)) {
        const solo=new Set(),mixed=new Set(),final=new Set()
        for (const r of pool) {
            const steps=purchase(r)?.steps??[]
            if (!steps.some(s=>s.craft===k && s.units>0)) continue
            const group=steps.every(s=>(s.craft??s.expand)===k)?solo:mixed
            group.add(key(r))
        }
        for (const r of checked) final.add(key(r))
        const kept=group=>[...group].filter(id=>final.has(id)).length
        summary[k]={unlocked:f.unlocked,unitAffordable:f.unlocked && wallet.stock>=f.unit,
            solo:solo.size,mixed:mixed.size,soloChecked:kept(solo),mixedChecked:kept(mixed)}
    }
    return summary
}

// A small fixed menu, independent of the sheet. Test every available
// forge both alone and as part of a mixed allocation. Retain unspent stock.
function proposals({start,model,distribute,add},includeExtra=true) {
    const w=model.wallet(start),price=model.quote(start,w)
    const simple=[],extra=[]
    const offer=(list,q,name)=>{
        if (q?.steps.length) list.push(...add(q,name))
    }
    for (const [k,f] of Object.entries(w.forge)) {
        if (!f.unlocked || f.unit>w.stock) continue
        for (const cost of new Set([...fillBudgets(f,w.stock),w.stock]))
            offer(simple,price({spend:{[k]:cost}}),'solo')
        if (includeExtra) offer(extra,price({spend:{[k]:w.stock/2}}),'partial')
    }
    const prefixes=[undefined]
    for (const id of [15,17,18,19]) {
        const q=price({upgrades:[id],fundAbyss:true})
        if (!q) continue
        offer(simple,q,'upgrade')
        prefixes.push(q)
    }
    for (const prefix of prefixes) {
        const state=prefix?model.apply(start,prefix):start
        const wallet=model.wallet(state)
        if (!(wallet.stock>0)) continue
        const quote=model.quote(state,wallet),powder=model.perOrb(state)
        const mix=(pct,weights)=>{
            const q=distributorQuote(wallet,distribute,quote,powder,pct,weights)
            return prefix?combineQuotes(prefix,q):q
        }
        offer(simple,mix(3),'preset')
        if (!includeExtra) continue
        // Perturb the mix separately for every affordable forge, including
        // those the other methods never picked. Also test bulk Powder.
        const keys=Object.keys(wallet.forge).filter(k=>wallet.forge[k].unlocked && wallet.forge[k].unit<=wallet.stock)
        if (keys.length>1) for (const k of keys) {
            const weights=Object.fromEntries(keys.map(j=>[j,j===k?keys.length-1:1]))
            offer(extra,mix(3,weights),'tilt')
        }
        if (powder>0 && wallet.stock>=250000) for (const pct of [0,15,30]) offer(extra,mix(pct),'powder')
    }
    return {simple,extra}
}

// Independent challenger. Sample direct spending, including cash, without
// using Distributor weights. Repeat with the same draws after funding Omega.
function mixedProbes({start,model,add}) {
    const rows=[]
    const omega=model.quote(start,model.wallet(start))({upgrades:[15],fundAbyss:true})
    for (const prefix of omega?[undefined,omega]:[undefined]) {
        const s=prefix?model.apply(start,prefix):start
        const w=model.wallet(s),powder=model.perOrb(s),quote=model.quote(s,w)
        const keys=Object.keys(w.forge).filter(k=>w.forge[k].unlocked && w.forge[k].unit<=w.stock)
        if (keys.length<2) continue
        let seed=127
        const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
        for (let i=0;i<32;i++) {
            const order=orbOrder(w.stock,powder>0?random()*35:0)
            const budget=order.stock*(1-random()*.3)
            const weights=keys.map(()=>random()**4)
            const total=weights.reduce((a,b)=>a+b,0)
            const spend=Object.fromEntries(keys.map((k,j)=>[k,budget*weights[j]/total]))
            const q=withOrbs(quote({spend}),order,powder)
            if (q.steps.length) rows.push(...add(prefix?combineQuotes(prefix,q):q,'sample'))
        }
    }
    return rows
}

async function studyWallet({start,model,distribute,add,sheet,hybrid,finish,verify,recheck,describe,prior}) {
    const wallet=model.wallet(start)
    const {simple,extra}=proposals({start,model,distribute,add})
    const memo=new Map(prior.map(r=>[key(r),r]))
    const exact=async r=>{
        const id=key(r)
        if (!memo.has(id)) memo.set(id,await recheck(r))
        const checked=memo.get(id)
        // Preserve the original action references for the paired skip check.
        return checked && {...checked,actions:r.actions}
    }
    const rank=rows=>search(rows,{finish,verify},{depth:0}).best
    const methods={}
    async function compare(name,pool,additional=[]) {
        const finalists=walletFinalists(pool,finish)
        const checked=[]
        const seen=new Set()
        for (const r of [...finalists,...additional]) {
            if (seen.has(key(r))) continue
            seen.add(key(r))
            const item=await exact(r)
            if (item) checked.push(item)
        }
        let best=rank(checked)
        const direct=missingDirectFarm(best,pool,checked)
        if (direct && !seen.has(key(direct))) {
            const item=await exact(direct)
            if (item) {checked.push(item);best=rank(checked)}
        }
        const winner=checked.find(r=>key(r)===key(best))
        const origins=[...new Set(pool.filter(r=>key(r)===key(best)).map(source))]
        const count=rows=>new Set(rows.map(key)).size
        methods[name]={best:describe(best),origins,compared:count(pool),rebuilt:checked.length,
            pushes:count(pool.filter(pushed)),net300:incomeAtDeadline(winner,300)-(purchase(winner)?.spent??0),
            coverage:coverage(wallet,pool,checked)}
    }
    const hold=sheet.filter(r=>!purchase(r))
    await compare('sheet',sheet)
    await compare('simple',[...hold,...simple])
    await compare('lite',[...sheet,...simple,...extra])
    await compare('hybrid',hybrid,prior)
    const mixed=mixedProbes({start,model,add})
    await compare('independentMix',[...hold,...mixed])
    // Keep the entire hybrid shortlist, then challenge it with the most
    // promising standalone order for each forge. No change to normal pruning.
    const probes=[]
    for (const k of Object.keys(wallet.forge)) {
        const solo=[...hybrid,...simple,...extra].filter(r=>{
            const steps=purchase(r)?.steps
            return steps?.some(s=>s.craft===k) && steps.every(s=>(s.craft??s.expand)===k)
        })
        const top=solo.map(r=>({r,loss:finish(r)?.loss})).filter(x=>Number.isFinite(x.loss))
            .sort((a,b)=>a.loss-b.loss)[0]
        if (top) probes.push(top.r)
    }
    const probePool=probes.flatMap(r=>pushed(r)?[r,missingDirectFarm(r,[...hybrid,...simple,...extra],[])].filter(Boolean):[r])
    await compare('soloCheck',[...hybrid,...probePool],prior.concat(probes))
    // Removing only the final Orb alternatives keeps the sheet's own Orb
    // purchases and allocations intact. This is a shortlist ablation.
    await compare('withoutOrbRefinement',hybrid.filter(r=>!['orbs','orbsAfterUpgrades','blessings'].includes(source(r))))
    return {methods,uniqueRebuilds:memo.size}
}
module.exports={studyWallet,proposals,mixedProbes,coverage,source,key}
