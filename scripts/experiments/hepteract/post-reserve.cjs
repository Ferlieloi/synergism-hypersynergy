const {settle}=require('./ascension-search.cjs')

// Keep a second mixed order for large wallets. Chronos directly increases
// the farm clock. The lighter support weights still fund a paid C15 push.
const focusedWeights={chronos:160,hyperrealism:1,challenge:8,accelerator:1,acceleratorBoost:1,multiplier:1}
function focusedOrder(start,community,quote,powder,keepDigits) {
    if (!community?.spentByType.chronos || !community.spentByType.challenge ||
        start.hsLastAscension || !(powder>0)) return
    const order=quote(focusedWeights)
    const paid=order?.spentByType
    if (!paid?.chronos || !(paid.accelerator || paid.acceleratorBoost || paid.multiplier || paid.hyperrealism)) return
    if (!keepDigits || order.remaining>start.wowAbyssals*1e-12) return order

    // A final Orb debit can otherwise leave only rounding dust. Trim it
    // to the smallest quoted reserve, with room for native craft rounding.
    let best
    for (const q of require('./reserve-orders.cjs').reserveOrders(start,order,powder,true))
        if (!best || q.reserve<best.reserve) best=q
    return best
}

// Price the original paid build once. Change only the Orb count, preserving
// the selected C15 decision, the corruption and any reliable held digits.
// The projected end-of-window cubes are a tie-break only. There is no
// second purchase, second income window or future push in the comparison.
async function choosePostReserve({pool,result,finish,variants,recheck,start,autoOpen,afterReset,horizon}) {
    const {actions,net}=result.best
    const order=actions[0]
    if (!start.cubeUpgrades[63] || start.insideSingularityChallenge || !autoOpen ||
        order?.action!=='buy' || !order.steps?.some(x=>x.orbs>0) || !(net>0 && Number.isFinite(net))) return
    const end=actions.findIndex(a=>a.action==='ascend')
    const winner=pool.find(r=>r.actions.length===end && r.actions.every((a,i)=>a===actions[i]))
    if (!winner || winner.s.hsVisit || !(winner.stock>=0 && Number.isFinite(winner.stock))) return
    const gross=actions[end].payout
    if (!(gross>0 && Number.isFinite(gross))) return
    const slack=Number.EPSILON*(order.steps.length+8)*start.wowAbyssals
    const digits=winner.stock>=1 && winner.stock>slack ? Math.floor(Math.log10(winner.stock))+1 : 0
    // Native batches can leave the original order just above a new digit.
    // For extra spending, protect that upper bound with the guaranteed
    // reserve. Keep the uninflated cash test for ties that save more.
    const upper=Math.max(16*slack,1e-12*start.wowAbyssals)
    const upperDigits=Math.floor(Math.log10(Math.max(1,winner.stock+upper)))+1
    const bids=variants(winner).filter(r=>!!r.exit===!!winner.exit &&
        r.actions[0].reserve>0 && Number.isFinite(r.stock) && r.stock>=r.actions[0].reserve &&
        (r.stock>=winner.stock || Math.floor(Math.log10(r.actions[0].reserve))+1>=upperDigits))
    if (!bids.length) return

    // Include both direct holding and holding through C15. Never trade away
    // more than a tenth of the original lead over the best hold.
    let hold=-Infinity
    for (const r of pool) {
        if (r.actions.some(a=>a.action==='buy')) continue
        const value=finish(r)?.net
        if (Number.isFinite(value)) hold=Math.max(hold,value)
    }
    if (!Number.isFinite(hold) || hold>=net) return
    const tolerance=Math.min(.0001*net,.1*(net-hold))
    // Same pricing basis on both sides. A higher paid corruption requires
    // a matching rebuild. At the original level use the same common farm.
    const rows=winner.rebuiltFarm ? await Promise.all(bids.map(r=>recheck(r,winner.level,true))) : bids
    const blessings=(run,control=false)=>{
        // Sequential native debits can leave a digit-bearing remainder
        // even on an exactly spent quote. Use the rounding ceiling
        // for the original Cookie reward, never for income or costs.
        const view=control?{...run,s:{...run.s,wowAbyssals:upper}}:run
        const wait=horizon-run.at
        const reset=settle(run,wait)
        const next=afterReset(view,reset,wait)
        const opened=reset.actions.at(-1).opened?.wowCubes
        if (!(opened>0 && next?.cubeBlessings)) return
        // Smart open drops at decade boundaries. A smaller remainder
        // could open more just below the last retained decade.
        if (control && start.hsManageCubes && next.wowCubes>opened) return
        return Object.values(next.cubeBlessings).reduce((sum,n)=>sum+n,0)
    }
    let base,top=net
    const valid=[]
    for (const run of rows) {
        if (!run || run.level!==winner.level) continue
        const value=finish(run)?.net
        if (!Number.isFinite(value) || value<=hold || net-value>tolerance) continue
        if (value-net<=.002*gross) {
            // A near tie is useful only when a genuinely empty order can
            // gain substantial ordinary blessings at the current payout.
            if (digits || run.stock<=winner.stock) continue
            base??=blessings(winner,true)??0
            if (!base) continue
            const next=blessings(run)
            if (!(base>0 && Number.isFinite(next) && next>=1.25*base)) continue
        }
        top=Math.max(top,value)
        valid.push({run,value,change:Math.abs(run.stock-winner.stock)})
    }
    return valid.filter(x=>top-x.value<=tolerance).sort((a,b)=>a.change-b.change)[0]?.run
}

module.exports={choosePostReserve,focusedOrder}
