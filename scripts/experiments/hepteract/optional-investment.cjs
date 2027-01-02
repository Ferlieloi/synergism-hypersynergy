// Near the rune, an immediate C15 record gets too much credit if the
// projection assumes the player will never buy again. Give BOTH routes an
// optional reinvestment within the time budget of that push. Nothing here
// becomes a second purchase, a scheduled reset or an automatic challenge.
const {when,minimum,payout}=require('./ascension-search.cjs')
const {orbOrder,withOrbs}=require('./orb-purchases.cjs')

function continuation(run,direct,{openingRun,model,farmStats,recovery,rebuild,pushSeconds}) {
    let best=direct
    for (const wait of [Math.ceil(pushSeconds/2),pushSeconds]) {
        if (wait<minimum(run) || run.at+wait+2*recovery>=best || !(payout(run,wait)>0)) continue
        const next=openingRun(run,wait)
        const s=next.s,wallet=model.wallet(s)
        const goal=model.goal(s,wallet)
        if (!(wallet.stock>0 && wallet.stock<goal)) continue
        const consider=({rate,speed},stock)=>{
            // openingRun already accounts for the order delay. Its timer
            // units were earned before buying Chronos. The cube multiplier
            // can still change their value, as in the actual order search.
            const pending=Math.floor(next.pending*(rate/next.rate*next.speed/speed)**run.tau)
            const remaining=when({rate,tau:run.tau,stock,pending,rebuild,at:next.at,bonus:next.bonus,decay:next.decay,
                growth:next.growth,elapsed:next.elapsed},goal)
            best=Math.min(best,next.at+remaining+recovery)
        }
        consider(next,wallet.stock)
        if (!wallet.forge.chronos?.unlocked) continue
        const price=model.quote(s,wallet),powder=model.perOrb(s)
        for (const pct of [0,10,25]) {
            const order=orbOrder(wallet.stock,pct)
            if (pct && (!order.orbs || !(powder>0))) continue
            const q=price({spend:{chronos:order.stock}})
            if (!q) continue
            const paid=withOrbs(q,order,powder)
            consider(farmStats(model.apply(s,paid)),paid.remaining)
        }
    }
    return best
}

function withoutPush(winner,pool,context) {
    if (!winner.exit || winner.rebuiltFarm || winner.s.hsVisit || winner.s.insideSingularityChallenge) return
    const levels=winner.s.platonicUpgrades
    if (!levels[15] || levels[17]<20 || levels[19]<50) return
    // Keep the paid order identical. Do not compare farms at different
    // corruptions using a shared marginal-rate estimate.
    const direct=pool.find(r=>!r.exit && r.level===winner.level && r.actions.length===winner.actions.length-1 &&
        r.actions.every((a,i)=>a===winner.actions[i]))
    if (!direct) return
    const {finish,pushSeconds,verify}=context
    const a=finish(direct),b=finish(winner)
    if (!(Number.isFinite(a?.seconds) && Number.isFinite(b?.seconds) &&
        a.seconds>=b.seconds && a.seconds<b.seconds+pushSeconds)) return
    const noPush=continuation(direct,a.seconds,context)
    if (!(noPush+1<b.seconds) || !verify(a)) return
    const withPush=continuation(winner,b.seconds,context)
    // Whole-second crossing times cannot resolve one-second differences.
    if (noPush+1<withPush) return direct
}
// An income comparison may start without the cubes for PU20. The
// stronger farm after the recommended C11–14 visits can already pay
// the whole bill in less than the time of the optional C15 run.
function sameVisits(winner,pool) {
    if (!winner?.exit || !winner.s.hsVisit || winner.rebuiltFarm) return
    return pool.find(r=>!r.exit && r.s.hsVisit===winner.s.hsVisit &&
        r.actions.length===winner.actions.length-1 && r.actions.every((a,i)=>a===winner.actions[i]))
}

function afterVisits(winner,pool,{price,project,verify}) {
    const visit=sameVisits(winner,pool)
    if (!visit) return
    const due=project(visit,true)
    if (!(due?.seconds+1<winner.at)) return
    const quote=verify(due)
    if (!quote) return
    const {autoCubeUpgradesToggle,highestSingularityCount}=visit.s
    if (autoCubeUpgradesToggle && highestSingularityCount>=50) {
        const cubes=quote.actions.find(a=>a.action==='ascend')?.cubePayout?.wowCubes
        // Cubes.ts spends before the mod. Even the whole 1000-level
        // upgrade 68 and upgrade 69 must leave enough, regardless of
        // how many levels were bought during the visits.
        if (!(cubes>=price().cubes[0]+1e40*(1000*1001/2)**2+1e50 && cubes<1e100)) return
    }
    return visit
}
// A C15 push immediately after C11–14 competes with using that time
// to fund the rune or finish a partly paid production upgrade. Only the
// existing no-push twin can win. The hypothetical order is never returned.
async function visitOpportunity(winner,pool,context) {
    const visit=sameVisits(winner,pool)
    if (!visit) return
    const {s}=visit
    if (!s.hsVisit.instant || !s.retrychallenges || s.autoChallengeRunning ||
        s.autoAscend || !s.hsManageCubes || s.hsChallengeCubes===false) return
    const {project,verify,recovery,pushSeconds,price,cubeShare,openingRun,
        model,communityOrder,farmStats,recheck}=context
    const due=project(visit,true)
    const room=pushSeconds-recovery-1
    if (due && due.seconds+1<winner.at && due.limit<room) {
        const first=verify(due)
        if (first) {
            if (!s.hsCheckCubeWindow) return
            // CU68 can leave enough cubes between automatic purchases.
            // Compare the total opportunity over the interval, never
            // assume a particular fractional-second player reaction.
            const gross=q=>q?.actions.find(a=>a.action==='ascend')?.cubePayout?.wowCubes
            const share=cubeShare(s,gross(first),gross(verify({...due,limit:room})),price().cubes[0])
            if ((room-due.limit)*share>1) return {visit,direct:true}
            return
        }
    }
    // Keep the immediate rune check above even when the player does
    // not expect to return for another investment during a C15 push.
    if (context.singleBank) return
    const levels=s.platonicUpgrades
    const id=levels[17]<20?17:19
    const needed=(id===17?20:50)-levels[id]
    if (!levels[15] || !levels[id] || !(needed>0)) return
    const wait=Math.ceil(pushSeconds/2)
    const continuation=async run=>{
        if (wait<minimum(run) || !(payout(run,wait)>0)) return
        const next=openingRun(run,wait)
        const wallet=model.wallet(next.s)
        if (!(wallet.stock>0 && wallet.stock<model.goal(next.s,wallet))) return
        const q=model.quote(next.s,wallet)({fundAbyss:true,upgrades:Array(needed).fill(id)})
        if (!q) return
        const partial=model.apply(next.s,q)
        const support=communityOrder(partial,model.wallet(partial))
        if (!support) return
        const paid=model.apply(partial,support)
        const {rate,speed}=farmStats(paid)
        const pending=Math.floor(next.pending*(rate/next.rate*next.speed/speed)**run.tau)
        // Keep the chosen corruption. Rebuild both candidates with the
        // offered purchases and charge settlement time before the next bill.
        const checked=await recheck({...next,s:paid,rate,speed,stock:support.remaining,rebuild:0,pending},next.level,true)
        return checked && project(checked,true)
    }
    const best=await continuation(visit)
    if (!best || !verify(best)) return
    const verified=plan=>plan && verify(plan)?plan.seconds:Infinity
    const straight=verified(project(winner,true))
    if (straight<=best.seconds+1) return
    const withPush=Math.min(straight,verified(await continuation(winner)))
    if (Number.isFinite(withPush) && best.seconds+1<withPush) return {visit,direct:false}
}

module.exports={continuation,withoutPush,afterVisits,visitOpportunity}
