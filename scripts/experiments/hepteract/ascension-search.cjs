const {collection,earned,deadlines}=require('./bonus-clock.cjs')
// A node is an ordinary run in progress. Its stock excludes the pending payout.
// Project every prefix all the way to the same objective before pruning it.
// A live C10 clear can be banked immediately. Simulated branches
// still need time to rebuild after resetting.
const minimum = run => run.rebuild ?? 0
// Interpolate the measured, timer-normalised gain during the rebuild.
// Tau applies to the whole accumulated payout, including past timer units.
function durationFactor(elapsed,growth=1) {
    if (growth===1) return 1
    return 1+(growth-1)*Math.max(0,Math.min(1,(elapsed-60)/(219-60)))
}
function payout(run,wait) {
    // EX7 rates use the planning snapshot's prices. The entire unclaimed
    // payout depreciates in overtime, including time earned before the limit.
    const overtime=run.decay?Math.max(0,(run.at??0)+wait-Math.max(0,run.decay.remaining)):0
    const bonus=run.bonus?collection(run,wait):1
    if (wait===0 && !overtime && bonus===1) return run.pending
    const tau=run.tau??1
    const seconds=run.bonus?earned(run.bonus,run.at??0,wait):wait
    const base=run.pending**(1/tau)/durationFactor(run.elapsed,run.growth)+run.rate*seconds
    const factor=overtime?run.decay.divisor**-overtime*bonus:bonus
    return Math.min(1e300,Math.floor((base*durationFactor(run.elapsed+wait,run.growth)*factor)**tau))
}

// Each piece of the growth curve is a product of one or two rising linear
// factors and the EX7 exponential. Its log derivative decreases throughout.
// Check both sides of the continuous maximum on each whole-second interval.
function* peaks(run,floor,limit) {
    if (!run.bonus) return yield* turns(run,floor,limit)
    for (const {low,high,x} of slices(run,floor,limit)) yield* turns(run,low,high,x)
}

// Check the same forward clock as collection. For example, 28.7 + 9
// reaches 37.7 even though subtracting the endpoints rounds above 9.
function secondsUntil(at,end) {
    const wait=Math.floor(end-at)
    return at+wait<end?wait+1:wait
}

// A step down in the payout can make a previously reachable wallet
// unaffordable. Intersect with whole seconds, keeping the strict bell end.
function* slices(run,floor,limit) {
    const at=run.at??0
    const windows=run.bonus.windows
    const carry=run.pending**(1/(run.tau??1))/durationFactor(run.elapsed,run.growth)/run.rate
    let low=floor
    for (let i=0;i<windows.length && low<=limit;i++) {
        const {rate,factor}=windows[i]
        const high=i+1===windows.length?limit:Math.min(limit,secondsUntil(at,windows[i+1].at)-1)
        if (high<low) continue
        // Inside this window the pre-Tau payout grows like (wait+x).
        const x=(carry+earned(run.bonus,at,low))/rate-low
        yield {low,high,x,rate,factor}
        low=high+1
    }
}
function* turns(run,floor,limit,offset) {
    const {remaining,divisor}=run.decay
    const deadline=Math.max(0,remaining)-(run.at??0)
    const lifetime=1/Math.log(divisor)
    const x=offset??run.pending**(1/(run.tau??1))/durationFactor(run.elapsed,run.growth)/run.rate
    const segments=[]
    if (run.growth>1) {
        // Solve 1/(w+x) + 1/(w+y) = 1/lifetime on the rising ramp.
        const y=run.elapsed-60+159/(run.growth-1)
        const d=Math.abs(x-y)/2
        const turn=lifetime-Math.min(x,y)+lifetime**2/(Math.hypot(lifetime,d)+d)
        segments.push([60-run.elapsed,lifetime-x],[219-run.elapsed,turn])
    }
    segments.push([Infinity,lifetime-x])
    let low=floor
    for (const [end,turn] of segments) {
        const high=Math.floor(Math.min(limit,end))
        if (high<low) continue
        const top=Math.max(low,Math.min(high,Math.max(deadline,turn)))
        const a=Math.floor(top),b=Math.ceil(top)
        yield a===b || payout(run,a)>=payout(run,b)?a:b
        low=high+1
        if (low>limit) break
    }
}

function peakWait(run,limit=Infinity) {
    if (!run.decay) return limit
    let best=minimum(run)
    for (const wait of peaks(run,best,limit)) if (payout(run,wait)>payout(run,best)) best=wait
    return best
}
// The lower bound misses and the upper bound pays. Stay within one
// rising interval so a later event drop cannot hide an earlier crossing.
function firstPaid(run,cost,low,high) {
    while (high-low>1) {
        const mid=Math.floor(low+(high-low)/2)
        if (mid===low || mid===high) break
        if (run.stock+payout(run,mid)>=cost) high=mid
        else low=mid
    }
    return high
}

// Only the final non-decaying interval can grow without a deadline.
// Inverting Tau and subtracting the carried timer can round either way.
// A quote is exact only when the previous legal second still falls short.
function finalWait(run,cost,low,estimate) {
    let high=Math.max(low+1,Math.ceil(estimate))
    if (!Number.isFinite(high)) return Infinity
    if (run.stock+payout(run,high)>=cost) {
        if (high-low<=1 || run.stock+payout(run,high-1)<cost) return high
        return firstPaid(run,cost,low,high-1)
    }
    low=high
    for (let gap=1;;gap*=2) {
        high=low+gap
        if (!Number.isFinite(high)) return Infinity
        if (run.stock+payout(run,high)>=cost) return firstPaid(run,cost,low,high)
    }
}

function when(run,cost,final=false) {
    if (!(run.rate>0 && Number.isFinite(cost)) || cost>1e300) return Infinity
    const floor = final && run.cleared ? 0 : minimum(run)
    if (run.stock+payout(run,floor)>=cost) return floor
    if (run.bonus) {
        for (const {low,high,x,rate,factor} of slices(run,floor,Infinity)) {
            if (run.stock+payout(run,low)>=cost) return low
            if (!run.decay && !Number.isFinite(high)) {
                const target=Math.ceil(cost-run.stock)**(1/(run.tau??1))
                return finalWait(run,cost,low,target/(run.rate*rate*factor)-x)
            }
            const maxima=run.decay?turns(run,low,high,x):[high]
            for (const right of maxima) {
                if (run.stock+payout(run,right)>=cost) return firstPaid(run,cost,low,right)
            }
        }
        return Infinity
    }
    if (run.decay) {
        // Beyond the peak a larger wallet can be unreachable. Find the
        // first affordable second, never binary-search a falling tail.
        for (const high of peaks(run,floor,Infinity)) {
            if (run.stock+payout(run,high)>=cost) return firstPaid(run,cost,floor,high)
        }
        return Infinity
    }
    const inverse=1/(run.tau??1)
    const pending=run.pending**inverse/durationFactor(run.elapsed,run.growth)
    if (run.growth>1 && run.elapsed+floor<219) {
        const end=Math.ceil(219-run.elapsed)
        if (run.stock+payout(run,end)>=cost) return firstPaid(run,cost,floor,end)
    }
    const target=Math.ceil(cost-run.stock)**inverse
    return finalWait(run,cost,floor,(target/(run.growth??1)-pending)/run.rate)
}
function settle(run,wait,final=false) {
    if (!(Number.isFinite(wait) && wait>=0) || (wait<minimum(run) && !(final && run.cleared)))
        throw Error('Premature ascension')
    const credit = payout(run,wait)
    const stock = Math.min(1e300,run.stock+credit)
    if (!(credit>0 && Number.isFinite(stock))) throw Error('No collectible payout')
    return {at:run.at+wait,stock,actions:[...run.actions,{action:'ascend',at:run.at+wait,
        elapsed:run.elapsed+wait,level:run.level,payout:credit,stock}]}
}

function timings(run,targets,limit) {
    const min = minimum(run)
    const times = new Set([min,Math.max(min,Math.ceil(219-run.elapsed))])
    if (run.decay) times.add(peakWait(run))
    if (run.bonus) for (const {wait} of deadlines(run)) times.add(wait)
    for (const t of [600,3600,14400,43200,86400]) if (t<limit) times.add(Math.max(min,t))
    for (const cost of targets) times.add(when(run,cost))
    return [...times].filter(t=>t<limit && t<=Number.MAX_SAFE_INTEGER && payout(run,t)>0).sort((a,b)=>a-b)
}

// Select a diverse beam. Two schedules buying the same balance at almost the
// same time shouldn't crowd out a different first purchase or a later push.
function choose(rows,width) {
    const selected=[],seen=new Set()
    for (const row of rows) {
        const first = row.actions.find(x=>x.action==='buy')
        const key = [first?.steps.map(s=>s.craft||s.expand||s.upgrade||(s.orbs?'orbs':'')).join(','),row.actions.some(x=>x.action==='push'),
            row.actions.find(x=>x.action==='ascend')?.at].join('/')
        if (seen.has(key)) continue
        selected.push(row)
        if (selected.length===width) return selected
        seen.add(key)
    }
    return selected.concat(rows.filter(r=>!selected.includes(r)).slice(0,width-selected.length))
}

function compare(a,b) {
    return a.loss-b.loss || a.actions.length-b.actions.length
}

// finish returns the cost of making no further investments. A single wait
// to the finish, including the final reset, competes at every depth.
function search(roots,model,{depth=3,width=3,firstWait}={}) {
    const outcomes=[]
    const rank = runs=>{
        const rows=[]
        for (const run of runs) {
            const result = model.finish(run)
            if (!result || !Number.isFinite(result.loss)) continue
            outcomes.push(result)
            rows.push({...run,loss:result.loss,limit:result.limit})
        }
        return rows.sort(compare)
    }
    // Keep the original shortlist intact. An extra proposed allocation
    // can earn a separate continuation without displacing any earlier path.
    const origin=r=>r.actions.find(a=>a.seed)?.seed
    const shortlist=(rows,initial=false)=>{
        const original=choose(rows.filter(r=>!origin(r)),width)
        const extra=rows.find(r=>origin(r) && !['afterUpgrades','orbs','community','blessings','greedy'].includes(origin(r)))
        const greedy=rows.find(r=>origin(r)==='greedy')
        const delayed=rows.filter(r=>origin(r)==='blessings')
        // Only the refined first wallet needs a look past its initial rate.
        const blessings=initial && model.preview && delayed.length>1
            ?delayed.map(r=>({r,loss:model.preview(r)})).sort((a,b)=>a.loss-b.loss)[0].r:delayed[0]
        const after=rows.find(r=>origin(r)==='afterUpgrades')
        const orbs=rows.find(r=>['orbs','community'].includes(origin(r)))
        return [...original,extra,greedy,after,orbs,blessings].filter(Boolean)
    }
    const explore=(starts,used)=>{
        let beam=shortlist(rank(starts),true)
        for (let n=used;n<depth && beam.length;n++) {
            const next=[]
            for (const run of beam) {
                // Fixed first investment time for paired wallet checks.
                // Holding through the finish always remains eligible.
                const waits=run.initialRun && firstWait!==undefined
                    ?[firstWait].filter(t=>t<run.limit):timings(run,model.thresholds(run),run.limit)
                for (const wait of waits) {
                    const reset = settle(run,wait)
                    next.push(...model.expand(run,reset,wait))
                }
            }
            beam=shortlist(rank(next))
        }
    }
    explore(roots,0)
    // Refine a single first wallet after screening the timings. Preserve
    // every original outcome and charge the same reset against both depths.
    if (model.refine && outcomes.length) {
        const first=outcomes.reduce((a,b)=>compare(a,b)<=0?a:b)
        const branch=model.refine(first)
        if (branch && branch.used<=depth) explore(branch.starts,branch.used)
    }
    if (!outcomes.length) throw Error('No comparable ascension schedule')
    outcomes.sort(compare)
    // Affordability can depend on the final reset. Requote in rank order
    // and discard provisional finishes that cannot actually buy the rune.
    const check = r=>model.verify?model.verify(r):r
    let best
    for (const r of outcomes) {
        best=check(r)
        if (best) break
    }
    if (!best) throw Error('No payable final route')
    const first = r=>r.actions.find(a=>a.action==='ascend')?.at ?? Infinity
    let later
    for (const r of outcomes) {
        if (first(r)<=first(best) || r.actions.length>best.actions.length) continue
        later=check(r)
        if (later && later.actions.length<=best.actions.length) break
        later=undefined
    }
    const investments=r=>r.actions.filter(a=>a.action==='ascend').length
    const comparisons={}
    let fewer
    for (const r of outcomes) {
        const method=origin(r)??'original'
        const simpler=!fewer && investments(r)<investments(best)
        if (!simpler && comparisons[method]!==undefined) continue
        const verified=check(r)
        if (!verified) continue
        if (simpler) fewer=verified
        comparisons[method]??=verified.loss-best.loss
    }
    return {best,later,fewer,comparisons,compared:outcomes.length}
}
// All trials start at the same wallet. The clock includes the whole C15
// visit even if the resulting farm clock starts again at zero.
function incomeAtDeadline(run,deadline) {
    const remaining=deadline-run.at
    return remaining>=minimum(run)?payout(run,remaining):null
}
// The sweep uses the reset clock until fortification is priced. Its
// final Polymath level can therefore raise the ongoing speed without
// changing units already awarded. Limit the long-run correction to the
// smaller of the observed clock gap and the recovered inscription.
function fortificationGrowth(ref,seconds,bonus) {
    const final=ref.clock*seconds
    if (!(ref.counter>0 && final>ref.counter*(1+1e-8))) return 1
    const [before,after]=bonus()
    if (!(after>before && before>0)) return 1
    return Math.min(final/ref.counter,after/before)
}
module.exports={fortificationGrowth,incomeAtDeadline,durationFactor,minimum,secondsUntil,payout,when,peakWait,settle,timings,choose,search}
