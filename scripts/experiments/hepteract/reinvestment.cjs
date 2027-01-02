// Compare buying at the current payout and banking again at the proposed
// later price with waiting for that price. The continuation is a forecast,
// never a second order or an instruction to reset automatically.
const {payout,minimum,when}=require('./ascension-search.cjs')
const {openingGain}=require('./next-farm.cjs')

function compareReinvestment(timing,first,model) {
    const later=timing.best
    if (!(later?.wait>0 && later.reason==='purchase' && later.steps?.length &&
        !later.bonus && !later.challenges && Number.isFinite(later.net))) return
    const now=timing.options.find(x=>x.wait===0)
    if (!now?.steps?.length || now.reason!=='purchase' || now.challenges || now.bonus ||
        !(now.requiredPayout>0) || !first || first.steps!==now.steps) return
    const run=first.run
    const duration=later.wait-run.at
    if (!(duration>=Math.max(minimum(run),model.minimumRebuild))) return
    // Conservative screen. Require the early farm to replace the entire
    // later wallet, even though its first purchases are already owned.
    const bank=run.stock+payout(run,duration)
    if (!(bank>=later.stock && bank<later.goal && Number.isFinite(bank))) return
    // Stress the screen with a slower recovery. Repricing can spend more
    // of the first wallet than the timing preview, so a barely recovered
    // balance is fragile. Require coverage even without income during the
    // rebuild. The scored path still earns for the full duration.
    const rebuild=model.rebuild(run)
    if (!(rebuild>=0 && duration>=rebuild &&
        run.stock+payout(run,duration-rebuild)>=later.stock)) return
    let best=later.net
    for (const next of model.reinvest(run,duration)) {
        const value=model.value(next)
        if (Number.isFinite(value) && value>best) best=value
    }
    if (!(best>later.net*(1+1e-9))) return
    // Preserve the actual first order and its own net value. No part of
    // the simulated second wallet may leak into the live purchase preview.
    return chooseFirst(timing,now)
}

function chooseFirst(timing,now) {
    const later=timing.best
    const bestNow={...now,level:later.level}
    const modes={...timing.modes}
    for (const mode of ['active','purchases']) {
        if (mode==='purchases' && !now.steps?.length) continue
        if (modes[mode]===later) modes[mode]=bestNow
    }
    return {...timing,modes,best:bestNow}
}

// Return the leading purchase per wait and the unspent alternatives
// at real collection windows. Reuse the coordinator's immutable save.
// A structured clone loses the object identity used by challengeRefs.
function packInvestments(rows,start,visits) {
    return Array.from(rows,([key,{net,steps,run,opening}])=>{
        const {s,exit,bonus,actions,...farm}=run
        const fields={}
        for (const key of Object.keys(s))
            if (s[key]!==start[key] && key!=='hsVisit') fields[key]=s[key]
        return {key,net,steps,opening,farm,fields,visit:visits.indexOf(s.hsVisit),
            actions:actions.map(({spent,payout})=>({spent,payout}))}
    })
}

function restoreInvestments(rows,packed,start,bonus,visits) {
    for (const {key,net,steps,opening,farm,fields,visit,actions} of packed) {
        const s={...start,...fields}
        if (visit>=0) s.hsVisit=visits[visit]
        rows.set(key,{net,steps,opening,run:{...farm,s,bonus,actions}})
    }
}

function priceContinuation(model,run,wait,includeSheet,stopAt=Infinity) {
    let leader,net=-Infinity
    for (const next of model.reinvest(run,wait,includeSheet)) {
        const value=model.value(next)
        if (Number.isFinite(value) && value>net) {
            net=value
            leader=next
            // Only the first action is returned. Once the last
            // challenger overtakes every earlier one, the remaining
            // second orders cannot change that action.
            if (net>stopAt) break
        }
    }
    return {net,leader}
}

// Compare an intermediate purchase with keeping the current target. Both
// paths still have the opportunity to spend at that target. Owning upgrades
// can compensate for arriving with a smaller wallet.
function compareIntermediate(timing,rows,model) {
    const later=timing.best
    if (!(later.kind==='reset' && later.wait>0 && later.stock>0 &&
        later.wait<timing.incomeHorizon && Number.isFinite(later.net))) return
    const candidates=[]
    for (const offer of timing.options) {
        if (!(offer.wait<later.wait && offer.requiredPayout>0 && offer.steps?.length)) continue
        const row=rows.get(offer.wait)
        if (!row || row.steps!==offer.steps || row.net!==offer.net) continue
        const {run}=row
        const wait=later.wait-run.at
        if (wait<Math.max(minimum(run),model.minimumRebuild)) continue
        const credit=payout(run,wait)
        if (!(credit>0 && Number.isFinite(credit))) continue
        candidates.push({offer,run,wait,bank:run.stock+credit})
    }
    // Opening cubes can accelerate the next farm even if the player
    // saves every hepteract. Require a larger bank at the same deadline
    // before pricing a continuation. A larger purchase menu on its own
    // must not justify an otherwise unproductive extra reset.
    const free=[]
    if (timing.mode==='active') for (const {opening:offer,run} of rows.values()) {
        if (!offer || offer.wait>=later.wait) continue
        const wait=later.wait-run.at
        if (wait<Math.max(minimum(run),model.minimumRebuild)) continue
        const bank=run.stock+payout(run,wait)
        // The real wallet will be repriced and can favour spending or
        // pushing. Do not rely on saving it when giving up that action
        // costs more projected income than the extra bank would recover.
        const alternative=timing.options.find(x=>x.wait===offer.wait)
        const forgone=Math.max(0,(alternative?.net??offer.net)-offer.net)
        let baseline=later.stock
        if (!offer.wait && !offer.push && model.openingReference) {
            const farm=model.openingReference
            baseline=Math.max(baseline,farm.stock+payout(farm,later.wait))
        }
        if (bank>baseline*(1+1e-9)+forgone && Number.isFinite(bank)) free.push({offer,run,wait,bank,forgone})
    }
    if (!candidates.length && !free.length) return
    // Keep both the largest second wallet and the largest gross earnings
    // by that same time. Spending is added back ONLY to choose candidates.
    // The full comparison below still charges every purchase.
    const top=key=>candidates.reduce((a,b)=>key(b)>key(a)?b:a)
    const shortlist=new Set(candidates.length?[top(x=>x.bank),top(x=>x.bank+x.offer.spent)]:[])
    // A partial Abyss payment or a newly unlocked production upgrade can
    // bring the next checkpoint forward even with little unspent stock.
    if (model.milestone) {
        let earliest=later.wait,progress
        for (const x of candidates) {
            const bill=model.milestone(x.run)
            const at=bill<=x.run.stock?x.run.at:x.run.at+when(x.run,bill)
            if (at<earliest) {earliest=at;progress=x}
        }
        if (progress) shortlist.add(progress)
    }
    const edge=candidates.find(x=>x.offer.bonus)
    if (edge) shortlist.add(edge)
    // Bound the extra work even when many bells expire separately.
    // Keep the strongest bank with and without a C15 push.
    for (const push of [false,true]) {
        const bestBank=free.filter(x=>!!x.offer.push===push)
            .reduce((a,b)=>!a || b.bank>a.bank || b.bank===a.bank && b.offer.wait<a.offer.wait?b:a,undefined)
        if (bestBank) shortlist.add(bestBank)
    }
    let winner,finish=Infinity,best=later.net
    const floors=new Map()
    const floor=run=>{
        if (!floors.has(run)) floors.set(run,Math.max(minimum(run),model.minimumRebuild,model.rebuild(run)))
        return floors.get(run)
    }
    const lower=run=>Math.max(minimum(run),model.minimumRebuild)
    const feasible=(run,wait)=>wait>=lower(run) && (wait>=model.maxRebuild || wait>=floor(run))
        && payout(run,wait)>0
    // Two staggered drops before the target can pay for two collections.
    // Test only one extra route. Keep the best earlier balance at the
    // last drop and bank there without another push. Charge both missed
    // alternatives before allowing an extra full continuation search.
    if (model.bank && free.length>1) {
        const last=free.filter(x=>x.offer.bonus && !x.offer.push)
            .reduce((a,b)=>!a || b.offer.wait>a.offer.wait?b:a,undefined)
        let first,leading=0
        if (last) for (const x of free) {
            if (!x.offer.bonus || x.offer.wait>=last.offer.wait) continue
            const gap=last.offer.wait-x.run.at
            if (gap<lower(x.run)) continue
            const balance=x.run.stock+payout(x.run,gap)-x.forgone
            if (balance>leading && feasible(x.run,gap)) {first=x;leading=balance}
        }
        if (first) {
            const run=model.bank(first.run,last.offer.wait-first.run.at)
            const wait=later.wait-run.at
            if (wait>=lower(run)) {
                const bank=run.stock+payout(run,wait)
                const single=free.reduce((n,x)=>Math.max(n,x.bank),0)
                if (bank>single*(1+1e-9)+first.forgone+last.forgone && Number.isFinite(bank))
                    shortlist.add({offer:first.offer,run,wait,bank})
            }
        }
    }
    const threshold=offer=>offer.reason==='opening' && !offer.bonus
        ?later.net*(1+openingGain):later.net*(1+1e-9)
    function consider(offer,net) {
        if (Number.isFinite(net) && net>best && net>=threshold(offer)) {best=net;winner=offer}
    }
    function continuation(offer,run,wait,includeSheet,last=false) {
        const {net,leader}=priceContinuation(model,run,wait,includeSheet,
            last?Math.max(best,threshold(offer)):Infinity)
        consider(offer,net)
        return leader
    }
    const viable=[]
    for (const {offer,run,wait,bank} of shortlist) {
        if (!feasible(run,wait)) continue
        // Do not rank projected income beyond an already affordable rune.
        // Price the remaining Abyss after the purchases, including changes
        // in capacity. The earliest possible clear limits any finish.
        const goal=model.goal(run)
        // A bonus can make an earlier wallet larger than the later bank.
        // If even the earliest legal start misses by more than a tick,
        // there is no need to measure the exact rebuild for that check.
        const checkPeak=run.bonus && (run.decay || !model.maxRebuild || wait<model.maxRebuild
            || when({...run,rebuild:lower(run)},goal)<=wait+1)
        if (bank>=goal || checkPeak) {
            const at=run.at+when({...run,rebuild:floor(run)},goal)
            if (at<later.wait && at<finish) {
                finish=at
                winner=offer
            }
        }
        if (Number.isFinite(finish) || bank>=goal) continue
        viable.push({offer,run,wait})
    }
    if (Number.isFinite(finish)) return chooseFirst(timing,winner)
    // Keep the first continuation on this thread. Independent alternatives
    // can run concurrently. Reduce in the serial order, including ties.
    if (model.parallel && viable.length>1) {
        const [first,...rest]=viable
        const remote=rest.map(async x=>model.parallel(x.run,x.wait))
        const local=Promise.resolve().then(()=>continuation(first.offer,first.run,first.wait,!!first.run.bonus))
        return Promise.all([local,...remote]).then(([, ...values])=>{
            for (const [i,net] of values.entries()) consider(rest[i].offer,net)
            return complete()
        })
    }
    for (const [i,{offer,run,wait}] of viable.entries())
        continuation(offer,run,wait,!!run.bonus,i===viable.length-1 && !edge)
    return complete()
    function complete() {
        // When the original target falls after expiry, the early purchase
        // can still collect at expiry AND return at the original target.
        if (edge) {
            const gross=x=>x.run.stock+payout(x.run,edge.offer.wait-x.run.at)+x.offer.spent
            const first=candidates.filter(x=>x.run.at+model.minimumRebuild<=edge.offer.wait)
                .reduce((a,b)=>!a || gross(b)>gross(a)?b:a,undefined)
            if (first && feasible(first.run,edge.offer.wait-first.run.at)) {
                const mid=continuation(first.offer,first.run,edge.offer.wait-first.run.at,true)
                if (mid && feasible(mid,later.wait-mid.at))
                    continuation(first.offer,mid,later.wait-mid.at,true)
            }
        }
        if (winner && best>later.net*(1+1e-9)) return chooseFirst(timing,winner)
    }
}

module.exports={priceContinuation,compareReinvestment,compareIntermediate,packInvestments,restoreInvestments}
