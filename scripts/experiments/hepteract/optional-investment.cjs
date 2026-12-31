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
            const remaining=when({rate,tau:run.tau,stock,pending,rebuild,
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
function afterVisits(winner,pool,{price,project,verify}) {
    if (!winner?.exit || !winner.s.hsVisit || winner.rebuiltFarm) return
    const visit=pool.find(r=>!r.exit && r.s.hsVisit===winner.s.hsVisit &&
        r.actions.length===winner.actions.length-1 && r.actions.every((a,i)=>a===winner.actions[i]))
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
module.exports={continuation,withoutPush,afterVisits}
