// Cookie 13 counts held digits at payout. Cost the original order separately
// and leave every non-Orb debit in the same order. Forge prices do not depend
// on Powder and execution batches the Orbs after the crafts.
const cost=250000
function* reserveOrders(s,q,perOrb,post=false) {
    if (!q || !(perOrb>0 && Number.isFinite(perOrb)) || q.steps.some(x=>x.upgrade===20)) return
    const stock=s.wowAbyssals
    const old=q.steps.reduce((n,x)=>n+(x.orbs??0),0)
    if (!(old>0)) return
    const fixed=Math.max(0,q.spent-old*cost)
    const budget=stock-fixed
    if (!(budget>=1 && Number.isFinite(budget))) return
    // Leave room for rounding in the actual series of game debits. At huge
    // counts an adjustment by one Orb alone can round to the same number.
    let slack=stock*Number.EPSILON*(q.steps.length+8)
    // Several rounded craft batches can precede the final Orb debit.
    if (post) slack=Math.max(slack*16,stock*1e-12)
    const top=10**Math.floor(Math.log10(budget))
    const targets=new Set([top,top/10,top/100])
    if (q.remaining>=1) targets.add(10**Math.floor(Math.log10(q.remaining)))
    const seen=new Set([old])
    for (const target of targets) {
        const reserve=post?Number('1e'+Math.round(Math.log10(target))):target
        if (!(reserve>=1 && reserve>slack && reserve<=budget)) continue
        if (!post && (reserve<=q.remaining || Math.floor(Math.log10(reserve))<=Math.floor(Math.log10(q.remaining)))) continue
        const orbs=Math.max(0,Math.floor((budget-reserve-slack)/cost))
        if (seen.has(orbs)) continue
        seen.add(orbs)
        const orbSpend=orbs*cost
        const spent=fixed+orbSpend
        const remaining=stock-spent
        if (remaining<reserve || !Number.isFinite(remaining) || post && remaining-reserve<slack/2) continue
        const steps=q.steps.filter(x=>!x.orbs)
        if (orbs) steps.push({orbs})
        if (!steps.length) continue
        const entry={...q.entry,wowAbyssals:remaining,overfluxOrbs:s.overfluxOrbs+orbs,
            overfluxPowder:s.overfluxPowder+perOrb*orbs}
        if (!Number.isFinite(entry.overfluxPowder) || !Number.isFinite(entry.overfluxOrbs)) continue
        yield {...q,steps,spent,remaining,orbSpend,entry,reserve}
    }
}

// One common check-in. Never displace a route that can already finish
// before the openings could help. The base route can also wait uninterrupted.
function choosePreReserve({winner,variants,finish,openingRun,push,recovery,pushSeconds,reinvest,singleBank=false}) {
    const base=finish(winner)
    if (!base || base.limit<=recovery+pushSeconds) return
    const wait=Math.min(60,Math.floor((base.limit-recovery)/2))
    if (wait<Math.max(winner.rebuild??0,1)) return
    const rivals=variants(winner).filter(r=>!!r.exit===!!winner.exit && r.level===winner.level)
    if (!rivals.length) return
    const compare=(run,direct)=>{
        if (singleBank) return direct.loss
        const opening=openingRun(run,wait)
        const opened=finish(opening)
        if (!opened) return direct.loss
        const pushed=opened.limit>pushSeconds?push(opening):undefined
        let loss=Math.min(direct.loss,opened.loss,pushed?finish(pushed)?.loss??Infinity:Infinity)
        // A later investment can make the new blessings worth a C15 run.
        // Requote it against each projected wallet and charge every debit.
        if (opened.limit>pushSeconds && reinvest)
            for (const row of reinvest(opening)) loss=Math.min(loss,finish(row)?.loss??Infinity)
        return loss
    }
    let best=compare(winner,base),selected
    for (const run of rivals) {
        const direct=finish(run)
        if (!direct || direct.limit<=wait) continue
        const loss=compare(run,direct)
        if (loss<best) {
            best=loss
            selected=run
        }
    }
    return selected
}

module.exports={reserveOrders,choosePreReserve}
