// Compare the next investment with one uninterrupted wait for PU20.
// Only the time of the next reset is binding. Reprice the actual wallet.
const {minimum,payout,when,peakWait}=require('./ascension-search.cjs')
const {nextFill}=require('./sheet-policy.cjs')
const {deadlines}=require('./bonus-clock.cjs')

// A 1% gain has a similar value across early farms. Near the end compare
// seconds directly. The score is a ranking heuristic, never a reported ETA.
function remainingCost(seconds,window) {
    return seconds<=window?seconds:window*(1+Math.log(seconds/window))
}

// A new investment cannot return income before the next rebuild. Use
// the current farm alone when the remaining Abyss bill fits that window.
// The live payout still decides when to signal a reset.
function imminentFinish(run,goal,recovery,mode) {
    if (!run.cleared || !(run.pending>0 && run.stock<goal && Number.isFinite(goal)) ||
        !(run.rate>0 && Number.isFinite(run.rate)) || when(run,goal,true)>recovery) return
    return nextFarm(run,{goal,mode,preview:()=>[]})
}

// An opening or provisional purchase may no longer pay back by the time
// the quote arrives. For a late reply require both the clock and the live
// wallet to agree. Refined purchases have their own measured comparison.
function currentTiming(timing,farm,latest) {
    const {best,finish,earliestReturn}=timing
    if (finish?.kind!=='finish' || best.kind!=='reset') return timing
    const budget=best.reason==='opening'?best.delay+best.rebuild:earliestReturn
    if (!(budget>0)) return timing
    const gap=finish.wait-best.wait
    if (earliestReturn>0 && gap<=budget) return {...timing,best:finish}
    if (!(best.stock<finish.goal && latest.elapsed>farm.elapsed+best.wait)) return timing
    const time=finish.wait-(latest.elapsed-farm.elapsed)
    const share=(finish.goal-latest.stock-latest.pending)/(finish.goal-best.stock)
    // Goal times are rounded to whole seconds. A one-second lead for
    // opening alone may expire while pricing it. Keep larger gains and
    // require the actual payout to have moved by the quoted lead too.
    const lead=finish.wait-best.fundedIn
    const uncertain=best.reason==='opening' && lead>0 && lead<=1
    const limit=uncertain?Math.max(budget,best.fundedIn-best.wait):budget
    if (Math.max(time,gap*share)<=limit) return {...timing,best:finish}
    return timing
}

// A large held bank can hide a whole day's earnings. For a cube-only
// reset, reprice when keeping the accumulated Tau timer would erase the
// quoted gain. This schedules a fresh comparison, never a reset.
function incomeReview(run,{best,incomeHorizon:horizon}) {
    if (!(horizon>0) || run.decay) return
    // A long event can outlast the comparison. Stay strictly inside its
    // first interval. The rolling-window check handles the boundary itself.
    const end=run.bonus?.windows[1]?.at??Infinity
    const at=run.at??0
    let limit=Math.min(horizon,Math.floor(end-at)-horizon)
    if (at+(limit+horizon)>=end) limit--
    if (limit<60) return
    const revisit=limit===horizon?horizon:undefined
    if (best.kind==='hold') return revisit
    if (best.kind!=='reset' || best.reason!=='opening' || best.wait!==0) return
    const resetIncome=best.net-run.pending
    const catchesUp=wait=>payout(run,wait+horizon)-payout(run,wait)>=resetIncome
    if (!(run.tau>1 && resetIncome>0) || !catchesUp(limit)) return revisit

    // Beyond the initial build-up the rolling gain increases with age.
    // Throttle near ties only, without delaying a live wallet or event.
    let low=60,high=limit
    while (low<high) {
        const mid=Math.floor((low+high)/2)
        if (catchesUp(mid)) high=mid
        else low=mid+1
    }
    return low
}

// The estimate is for display. Keep the order size fixed while the
// player farms, so faster/slower production advances/delays the bell.
function due(plan,{cleared,stock,pending,now}) {
    if (!cleared) return false
    const wallet=stock+pending
    return (Number.isFinite(plan.goal) && wallet>=plan.goal)
        || (plan.kind==='reset' && !plan.confirming && wallet>=plan.targetStock && (!plan.bonus || now>=plan.bonus.at && now<plan.bonus.until))
}
// The wallet search can deliberately leave a cheap sheet prefix unbought.
// A paid row's quote is cumulative. An unpaid row only quotes itself.
function nextSheetOrder(rows,held) {
    let prefix=0
    const names=[]
    for (const row of rows) {
        if (row.truncated) throw Error('Sheet target exceeds the row limit')
        names.push(row.name)
        if (row.need>0) return {...row,need:prefix+row.need,names}
        prefix=row.q.spent
        if (prefix>held) return {...row,names}
    }
}
// The wallet must be priced where the order first becomes affordable.
// At later prices still evaluate holding and anything already paid for
// by existing stock. These are the controls for purchases-only timing.
function needsQuote(run,wait,spent) {
    return spent<=run.stock || when(run,spent)===wait
}
// The same price sequence drives serial ranking and parallel precomputation.
// Return only legal investments strictly before the uninterrupted finish.
function priceWaits(run,targets,direct,latest=Infinity) {
    const times=new Set([minimum(run)])
    if (run.bonus) for (const {wait} of deadlines(run)) times.add(wait)
    for (const cost of targets) if (cost>run.stock) times.add(when(run,cost))
    return [...times].filter(wait=>wait<direct && wait<=latest && wait<=Number.MAX_SAFE_INTEGER && payout(run,wait)>0)
        .sort((a,b)=>a-b)
}
// Test the actual settlement wallets, including payout overshoot. Keep
// borderline cases for the full quote: craft debits can round differently
// from multiplying the total Abyss requirement by its unit price.
function omegaOutOfReach(run,waits,bill) {
    return Number.isFinite(bill) && bill>0 &&
        waits.every(wait=>Math.min(1e300,run.stock+payout(run,wait))<bill*(1-1e-9))
}
// A reset solely to open cubes needs a material gain over staying.
// A known expiry, a purchase or a push gives its own reason to visit.
const openingGain=.001
function nextFarm(run,{goal,holding=run,openingReference,switchLoss=0,targets=[],waits,preview,firstRow,window=60,mode='active',incomeHorizon,milestone,compareIncome=goal===null}) {
    if (mode!=='active' && mode!=='purchases') throw Error('Use active or purchases timing')
    const income=compareIncome && Number.isSafeInteger(incomeHorizon) && incomeHorizon>=(milestone?1:120)
    if (!run.cleared || !(run.rate>0 && Number.isFinite(run.rate) && (income || Number.isFinite(goal) && goal>0) && window>0))
        throw Error('Need a cleared farm, positive production and a reachable Abyss target')
    // Holding can also benefit from delayed Powder. Keep purchase quotes,
    // payout checks and the ready signal on the actual run.
    const aoag=when(holding,goal,true)
    const direct=milestone?.wait??(income?incomeHorizon:aoag)
    if (!Number.isSafeInteger(direct)) throw Error('Cannot estimate the direct wait at this production rate')
    // A locked forge has no payable AOAG target. A comparison horizon
    // must never become an instruction to ascend at the deadline.
    // The EX7 penalty can erase the entire unclaimed reward. When no
    // target is reachable, collect at the peak and reprice after banking.
    const peak=run.decay && income ? peakWait(run,incomeHorizon) : undefined
    const net=income?payout(holding,peak??incomeHorizon):undefined
    const fallback=peak===undefined?undefined:{
        kind:'reset',reason:'peak',wait:peak,goal,targetStock:run.stock+net,stock:run.stock+net,net
    }
    const finish=fallback && !Number.isFinite(aoag)?fallback:goal==null
        ?{kind:'hold',reason:goal===null?'Abyss locked':'Keep farming',goal,net:payout(holding,direct)}
        :{kind:'finish',reason:'AOAG',goal,targetStock:goal,wait:aoag,stock:run.stock+payout(holding,aoag),
            requiredPayout:Math.max(0,goal-run.stock),fundedIn:aoag}
    // Keep the true AOAG override separate from an intermediate bank
    // target. The deadline used to value an order is never a reset trigger.
    const bank=!income || goal==null?finish:milestone
        ?{kind:'reset',reason:'purchase',goal,targetStock:milestone.stock,wait:direct,
            requiredPayout:milestone.stock-run.stock,stock:run.stock+payout(run,direct),net}
        :fallback??{kind:'hold',reason:'Keep farming',goal,net}
    // Score both modes in a single pass. The sheet already requires a
    // newly affordable order, so its two recommendations coincide.
    const options=[bank],paidOptions=[bank]
    const result=(active,purchases)=>{
        const best=mode==='active'?active:purchases
        const base={mode,best,options:mode==='active'?options:paidOptions,finish,modes:{active,purchases}}
        if (income) return {...base,incomeHorizon,milestone}
        if (firstRow) return base
        const secondsSaved=direct-best.fundedIn
        const convenient=best!==finish && secondsSaved<=30?finish:undefined
        return {...base,window,secondsSaved,convenient}
    }
    const min=minimum(run)
    // Use the first sheet order requiring a new payout, including Powder.
    if (firstRow) {
        const row=min<direct?firstRow(min):undefined
        const targetStock=row?.need??row?.q?.spent
        if (targetStock>run.stock && (income || targetStock<goal)) {
            const wait=when(run,targetStock)
            if (wait<direct) {
                const expectedPayout=payout(run,wait)
                const best={kind:'reset',reason:'purchase',goal,wait,targetStock,stock:run.stock+expectedPayout,
                    requiredPayout:Math.max(0,targetStock-run.stock),expectedPayout,
                    purchase:row.name,rows:row.names,orbs:row.orbs,steps:row.q?.steps}
                options.push(best)
                paidOptions.push(best)
                return result(best,best)
            }
        }
        return result(bank,bank)
    }
    let best=bank,paid=bank
    const windows=run.bonus?deadlines(run):undefined
    for (const wait of waits??priceWaits(run,targets,direct)) {
        if (!income && paid!==finish && wait>=paid.score && wait>=best.score) break
        const credit=payout(run,wait)
        const edge=windows?.find(row=>row.wait===wait)
        let winner,order
        const offers=[]
        let keep=Infinity,keepTime=Infinity
        for (const plan of preview(wait)) {
            // A smaller order can only compete in the wallet where
            // it first becomes affordable. Never borrow later openings.
            const {remaining,spent:targetStock}=plan
            // The uninterrupted farm can finish its partially charged EX10
            // bars. An immediate loadout switch forfeits those timer units.
            const delay=plan.delay+(!wait && !income && switchLoss>0?switchLoss:0)
            if (!(targetStock>=0 && targetStock<=run.stock+credit)) continue
            if (income ? !Number.isFinite(plan.net) : !(delay>=0 && remaining>=0 && Number.isFinite(delay+remaining))) continue
            const fundedIn=income?undefined:wait+delay+remaining
            // Compare against banking the last payout first. Only the
            // choice between viable investments discounts distant income.
            const value=plan.output??plan.net
            if (income && !Number.isFinite(value)) continue
            const score=income?-value:wait+delay+remainingCost(remaining,window)
            // A reset can pay off through openings alone. Never justify
            // it with a token purchase that adds nothing to that benefit.
            // Compare holding (with or without C15) even at later prices.
            if (targetStock<=run.stock) {
                keep=Math.min(keep,score)
                if (!income) keepTime=Math.min(keepTime,delay+(plan.walletWait??remaining))
            }
            if (income?value<=bank.net:fundedIn>=direct) continue
            // A bonus is a second, independent reason to collect a
            // previously affordable wallet. A no-spend bank competes too.
            if (!edge && when(run,targetStock)!==wait) continue
            const candidate={...plan,kind:'reset',wait,goal,targetStock,delay,
                requiredPayout:Math.max(0,targetStock-run.stock),
                reason:plan.steps?.length || targetStock>0?'purchase':plan.challenges?'challenges':plan.push?'C15':'opening',
                stock:run.stock+credit,expectedPayout:credit,score,fundedIn}
            if (edge) candidate.bonus={...edge,at:run.bonus.origin+wait*1000}
            if (!winner || score<winner.score) winner=candidate
            if (targetStock>run.stock && plan.steps?.length) offers.push(candidate)
        }
        // The fresh wallet has no C10 clear yet. Check its own clock
        // too. A one-second difference can disappear from rounding alone.
        for (const offer of offers) {
            if (!income && keepTime-offer.delay-(offer.walletWait??offer.remaining)<=1) continue
            if (offer.score>=keep || (order && offer.score>=order.score)) continue
            order=offer
        }
        if (order) {
            paidOptions.push(order)
            if (paid===bank || order.score<paid.score) paid=order
        }
        if (!winner) continue
        // Check the winning action, so a worse token purchase cannot
        // replace a marginal cube opening and trigger the same reset.
        if (!edge && winner.reason==='opening') {
            if (income) {
                const baseline=openingReference && !wait
                    ?Math.max(bank.net,payout(openingReference,incomeHorizon)):bank.net
                if (-winner.score<baseline*(1+openingGain)) continue
            } else if (direct-winner.fundedIn<direct*openingGain) continue
        }
        options.push(winner)
        // Prefer continuing to farm on a tie. Avoid buying a marginal
        // improvement by committing to an unnecessary reset.
        if (best===bank || winner.score<best.score) best=winner
    }
    // A precise reminder can leave very little time before a payout
    // drops. For the first expiry only, distinguish a comparable claim
    // available now. Both options have already beaten holding. Keep the
    // original wait for the bell, order preparation and all decisions.
    if (best.bonus && best.wait>0 && best.reason==='opening' && income && goal===undefined &&
        !run.decay && best.bonus.until===run.bonus.origin+1000*run.bonus.windows[1].at &&
        options.some(plan=>plan.wait===0 && plan.reason==='opening' && plan.net>=.99*best.net))
        best.bonus.flexible=true
    return result(best,paid)
}

// First complete fill beyond the earliest wallet, including lost bases.
function boundaries(wallet,available=0) {
    return Object.values(wallet.forge).filter(f=>f.unlocked).map(f=>{
        let cost=nextFill(f)
        let step=(f.capacity+f.baseCapacity)*f.unit*(f.balance===f.capacity?2:1)
        if (!(step>0 && Number.isFinite(available))) throw Error('Invalid forge boundary')
        while (cost<=available) {cost+=step;step*=2}
        return cost
    })
}
module.exports={openingGain,nextFarm,incomeReview,currentTiming,imminentFinish,due,boundaries,nextSheetOrder,needsQuote,priceWaits,omegaOutOfReach}
