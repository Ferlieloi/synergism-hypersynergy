// Daily reset converts every held Orb, including those held before the
// purchase. The whole unclaimed timer receives the new cube multiplier.
// Only quote a single conversion in a comparison that crosses midnight.
const {payout,when,minimum,secondsUntil}=require('./ascension-search.cjs')
const {orbCost,orbOrder}=require('./orb-purchases.cjs')

function multiplier(powder) {
    return powder>1e4 ? 1+Math.log10(powder)**2/16 : 1+powder/1e4
}

function priceConversion({held,powder,perOrb,gross,stock,tau}) {
    const base=powder+held*perOrb
    if (!(Number.isFinite(base) && base>=0 && perOrb>0 && gross>0 && gross<1e300 &&
        Number.isFinite(stock) && stock>=0 && tau>=1 && tau<=2)) return
    const scale=multiplier(powder)
    const max=orbOrder(stock,100).orbs
    const gain=p=>gross*(multiplier(p)/scale)**tau
    let best={orbs:0,ratio:multiplier(base)/scale,net:gain(base)}
    const test=orbs=>{
        if (!(orbs>=1 && orbs<=max)) return
        const p=base+orbs*perOrb
        const net=gain(p)-orbs*orbCost
        if (Number.isFinite(net) && net>best.net) best={orbs,ratio:multiplier(p)/scale,net}
    }
    // Up to 10,000 Powder the return is convex. Above it the logarithmic
    // branch has decreasing marginal value for the game's Tau range.
    test(max)
    let low=Math.max(base,1e4),high=base+max*perOrb
    if (high>low) {
        for (let i=0;i<56;i++) {
            const p=Math.sqrt(low)*Math.sqrt(high)
            if (p<=low || p>=high) break
            const value=gain(p)*tau*(perOrb/p)*Math.log10(p)/(8*Math.LN10*multiplier(p))
            if (value>orbCost) low=p
            else high=p
        }
        const n=Math.floor((low-base)/perOrb)
        test(n)
        test(n+1)
    }
    return best
}

function converted(run,ratio,clock,dailyPowder) {
    return {...run,dailyPowder,rebuild:Math.max(run.rebuild??0,clock),
        rate:run.rate*ratio,pending:run.pending*ratio**run.tau}
}

// A corruption recheck replaces rate and pending with a new farm measured
// before midnight. Apply the same conversion exactly once to that new rate.
function dailyRecheck(run) {
    if (run.dailyPowder==null) return run
    return converted(run,multiplier(run.dailyPowder)/multiplier(run.s.overfluxPowder),0,run.dailyPowder)
}

function finalOpportunity(input,direct,instant,decay) {
    const delay=input.hsDailySeconds
    return !!input.hsLastAscension && !input.autoWarpCheck && !instant && !decay &&
        delay>30 && delay<=25*3600 && delay<direct
}

// Holding through midnight also converts the Orbs already owned. This
// comparison cannot spend any part of the unclaimed payout. Require the
// calendar boundary even with C10 cleared on the outgoing farm.
function dailyHold(run,{horizon,delay,perOrb}) {
    const {overfluxOrbs:held,overfluxPowder:powder}=run.s
    const base=powder+held*perOrb
    if (!(delay>run.at && delay<horizon && held>0 && base>powder && Number.isFinite(base))) return run
    return {...converted(run,multiplier(base)/multiplier(powder),secondsUntil(run.at,delay),base),cleared:false}
}

// A paid example can put PU20 inside the direct comparison window even
// when the unconverted farm would take weeks. Require the projected bank
// to pass the ordinary purchase checks as well as covering the price.
function reachesAfterConversion(run,daily,goal,check) {
    const converted=dailyHold(run,daily)
    if (converted===run) return false
    const wait=when(converted,goal)
    return Number.isSafeInteger(wait) && wait<=daily.horizon && !!check(converted,wait).actions
}

function dailyProjection(run,{horizon,delay,perOrb,goal,conversion}) {
    const {actions,s,stock,at,tau}=run
    // The order is paid before any visits or C15. If midnight passes
    // during the push, the next farm already has the converted Powder.
    const old=actions.findIndex(a=>a.action==='buy')
    // Orb-only alternatives have no buy step yet. The first challenge
    // starts when the wallet is ready, after any ascension recovery.
    const first=old>=0?old:actions.findIndex(a=>a.action!=='ascend')
    const purchaseAt=actions[first]?.at??at
    if (!(purchaseAt+30<delay && delay<horizon && at<horizon)) return run
    const gross=payout(run,horizon-at)
    const clock=Math.max(minimum(run),secondsUntil(at,delay))
    if (!(gross>0 && stock+payout(run,clock)<goal)) return run
    // C15 updates the Powder reward on exit. A push still in progress
    // at midnight has no known intermediate record to credit.
    if (run.exit && at<delay && conversion) perOrb=conversion(s)
    const already=actions.some(a=>a.steps?.some(step=>step.orbs))
    const price=income=>priceConversion({held:s.overfluxOrbs,powder:s.overfluxPowder,
        perOrb,gross:income,stock:already?0:stock,tau})
    let choice=price(gross)
    if (!choice) return run
    // If conversion can fund PU20, value time to that purchase, not
    // extra earnings after it. Do not spend just because the next
    // midnight can get there with the Orbs already in the wallet.
    const shortfall=goal-stock
    let low=clock,high=Math.ceil(horizon-at)
    if (run.bonus && Number.isFinite(shortfall)) {
        // A drop can erase a finish before midnight or before the horizon.
        // Each stage grows monotonically. Search the first one that pays.
        for (const window of run.bonus.windows) {
            const end=secondsUntil(at,window.at)-1
            if (end<minimum(run)) continue
            if (end>=high) break
            const income=payout(run,end)
            if (end<clock) {
                if (stock+income>=goal) return run
                continue
            }
            if (end<low) continue
            if (price(income)?.net>=shortfall) {
                high=end
                break
            }
            low=end+1
        }
    }
    if (high<Math.ceil(horizon-at) || choice.net>=shortfall) {
        while (low<high) {
            const mid=Math.floor((high+low)/2)
            if (price(payout(run,mid))?.net>=shortfall) high=mid
            else low=mid+1
        }
        const income=payout(run,high)
        choice=price(income)
        const base=s.overfluxPowder+s.overfluxOrbs*perOrb
        const funded=n=>income*(multiplier(base+n*perOrb)/multiplier(s.overfluxPowder))**tau-n*orbCost>=shortfall
        let min=0,max=choice.orbs
        if (funded(0)) max=0
        while(max-min>1) {
            const n=Math.floor((min+max)/2)
            if (n===min || n===max) break
            if (funded(n)) max=n
            else min=n
        }
        choice={orbs:max,ratio:multiplier(base+max*perOrb)/multiplier(s.overfluxPowder)}
    }
    // These are terminal comparisons only. No pending or banked funds
    // in the actual game are changed by an unconverted Orb.
    const {orbs,ratio}=choice
    const projected=converted(run,ratio,clock,s.overfluxPowder+(s.overfluxOrbs+orbs)*perOrb)
    if (!orbs) return projected
    const spent=orbs*orbCost
    const remaining=stock-spent
    const list=actions.slice()
    if (old>=0) {
        const a=list[old]
        list[old]={...a,dailyOrbs:true,steps:[...a.steps,{orbs}],spent:a.spent+spent,remaining}
    } else {
        list.splice(first<0?list.length:first,0,{action:'buy',dailyOrbs:true,at:purchaseAt,
            steps:[{orbs}],spent,remaining,forgeTargets:{},seed:'daily'})
    }
    return {...projected,stock:remaining,actions:list,
        s:{...s,wowAbyssals:remaining,overfluxOrbs:s.overfluxOrbs+orbs}}
}
module.exports={priceConversion,dailyHold,dailyProjection,dailyRecheck,finalOpportunity,reachesAfterConversion}
