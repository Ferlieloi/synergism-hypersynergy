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
    if (wait===0 && !overtime) return run.pending
    const tau=run.tau??1
    const base=run.pending**(1/tau)/durationFactor(run.elapsed,run.growth)+run.rate*wait
    const factor=overtime?run.decay.divisor**-overtime:1
    return Math.min(1e300,Math.floor((base*durationFactor(run.elapsed+wait,run.growth)*factor)**tau))
}

// Each piece of the growth curve is a product of one or two rising linear
// factors and the EX7 exponential. Its log derivative decreases throughout.
// Check both sides of the continuous maximum on each whole-second interval.
function* peaks(run,floor,limit) {
    const {remaining,divisor}=run.decay
    const deadline=Math.max(0,remaining)-(run.at??0)
    const lifetime=1/Math.log(divisor)
    const x=run.pending**(1/(run.tau??1))/durationFactor(run.elapsed,run.growth)/run.rate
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
function when(run,cost,final=false) {
    if (!(run.rate>0 && Number.isFinite(cost))) return Infinity
    const floor = final && run.cleared ? 0 : minimum(run)
    if (run.stock+payout(run,floor)>=cost) return floor
    if (run.decay) {
        // Beyond the peak a larger wallet can be unreachable. Find the
        // first affordable second, never binary-search a falling tail.
        for (let high of peaks(run,floor,Infinity)) {
            if (run.stock+payout(run,high)<cost) continue
            let low=floor
            while(high-low>1) {
                const mid=Math.floor((high+low)/2)
                if (run.stock+payout(run,mid)>=cost) high=mid
                else low=mid
            }
            return high
        }
        return Infinity
    }
    const inverse=1/(run.tau??1)
    const pending=run.pending**inverse/durationFactor(run.elapsed,run.growth)
    if (run.growth>1 && run.elapsed+floor<219 && run.stock+payout(run,219-run.elapsed)>=cost) {
        let low=floor,high=Math.ceil(219-run.elapsed)
        while(high-low>1) {
            const mid=Math.floor((high+low)/2)
            if (run.stock+payout(run,mid)>=cost) high=mid
            else low=mid
        }
        return high
    }
    const wait = Math.max(floor,Math.ceil(((cost-run.stock)**inverse/(run.growth??1)-pending)/run.rate))
    // At large magnitudes one ulp in the quotient can put a craft just out of reach.
    return run.stock+payout(run,wait)>=cost ? wait : wait+1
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
module.exports={fortificationGrowth,incomeAtDeadline,durationFactor,minimum,payout,when,peakWait,settle,timings,choose,search}
