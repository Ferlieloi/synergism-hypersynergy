// Advisory wallet planner. The owner calls observe on a cleared farm and
// settle once on the real post-reset balances. Neither call plays the game.
const {barRouting,farmElapsed,farmingMode}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-exalt.cjs')
const {spawn,listen}=require('./planner-platform.cjs')
const {MAX_WORKERS}=require('./timing-workers.cjs')
const {due,boundaries,currentTiming}=require('./next-farm.cjs')
const {recipe}=require('./budget-orders.cjs')
const {limitedTimeClock}=require('../../../src/mod/class/hs-core/gds/hs-limited-time.cjs')

function fingerprint(s,revision) {
    // The host can invalidate external inputs such as a future spending
    // loadout. Passive income and timer changes are deliberately absent.
    // The automatic daily warp can debit 25 Powder on the reset.
    // Keep a useful recipe if the debit is under 0.1%. The actual price
    // and Powder bonus still come from the newly banked wallet.
    const powder=s.dailyWarpActive && s.overfluxPowder>=25000?s.overfluxPowder+25:s.overfluxPowder
    // Match a prepared farm to the count it will actually play at. A C10
    // reward advances EX3 once, while a crafting reset leaves it unchanged.
    const count=s.singularityChallenges?.limitedAscensions?.enabled
        ?s.ascensionCount+Number(s.challengecompletions[10]>0):undefined
    return JSON.stringify([revision,s.hsBonusClock?.key,count,s.runeLevels?.[6]>0,s.hsSpendingPrices,s.hsBarTree,!!s.hsAutoCraft,!!s.hsManageCubes,!!s.hsAssumePlatonicMaterials,s.singularityCount,s.highestSingularityCount,farmingMode(s),
        s.challenge15Exponent,[11,12,13,14].map(i=>s.challengecompletions?.[i]),s.hsChallengeCubes!==false,!!s.hsCheckCubeWindow,
        s.platonicUpgrades,s.hepteracts,s.overfluxOrbs,powder,s.hsLastAscension,!!s.hsInfrequent,
        s.ambrosiaUpgrades,s.purpleAmbrosiaUpgrades,s.redAmbrosiaUpgrades,s.ants.toggles,barRouting(s),
        s.autoFortifyToggle,s.autoBuyFragment,s.buyTalismanShardPercent,s.autoSacrificeToggle,
        s.autoOpenCubes,s.openCubes,s.autoOpenTesseracts,s.openTesseracts,s.autoOpenHypercubes,
        s.openHypercubes,s.autoOpenPlatonicsCubes,s.openPlatonicsCubes])
}

function neighbours(entries,stock) {
    // Beyond two budget increments, cached challenge estimates are a
    // poor substitute for a fresh search (for instance after offline time).
    entries=entries.filter(a=>a.stock>0 && a.stock<=stock*1.35 && stock<=a.stock*1.35)
    const below=entries.filter(a=>a.stock<=stock).sort((a,b)=>b.stock-a.stock)[0]
    const above=entries.filter(a=>a.stock>stock).sort((a,b)=>a.stock-b.stock)[0]
    return [below,above].filter(Boolean).sort((a,b)=>Math.abs(Math.log(a.stock/stock))-Math.abs(Math.log(b.stock/stock)))
}

function refreshAt(stock,targets,step) {
    if (stock===0) return Number.MIN_VALUE
    return targets.reduce((a,b)=>Number.isFinite(b) && b>stock?Math.min(a,b):a,stock*(1+step))
}

function shouldRefresh(anchor,bank) {
    return !anchor || bank>=anchor.next || bank<anchor.bank*.99
}

// Once EX7 is visibly erasing a pending reward the normal 1% loss rule
// would start a fresh search on every sample. Reprice on recovery or reset.
function fallingReward(previous,now) {
    if (!previous || !(now.farm.pending>0) || !(limitedTimeClock(now.s)?.remaining<0)) return false
    return now.farm.pending<previous.farm.pending || (previous.falling===true && now.farm.pending===previous.farm.pending)
}

// A prepared order and a measurement of the current level are independent.
// The former can survive a planned change of corruption. The latter cannot.
function settlementInputs(latest,entries,s,revision=0,paths=[]) {
    if (!latest || latest.key!==fingerprint(s,revision)) return {}
    const near=neighbours(entries,s.wowAbyssals)
    const observed=latest.level===s.corruptions.used?latest.s:undefined
    // Only the farm projections assume a particular destination. A recipe
    // contains no payout, so even an unannounced level change can reuse it.
    const refs=near.find(e=>(e.level??latest.next)===s.corruptions.used)?.refs
    const warmed={observed,refs,orders:near.flatMap(e=>e.orders)}
    // A row sequence predicts which C15 questions will be asked. It contains
    // neither rates nor scores, so a change of destination is harmless.
    const path=neighbours(paths,s.wowAbyssals)[0]
    if (path?.rows.length) warmed.path=path.rows
    return {warmed,budgets:near.map(a=>a.stock),preparation:near.length?'budget':observed?'farm':'fresh'}
}

// Timing often arrives before the full budget search. Only pass the
// purchase recipe to a compatible post-AOAG wallet. The banked balances,
// prices, corruption and push decision are always evaluated from scratch.
function postPreview(s,best) {
    // Reprice these mixes independently. Feeding their steps back as
    // percentages can erode the reserve or spend the rest of the wallet.
    if (best?.purchase==='focused' || best?.purchase==='marginal') return
    if (!(s.runeLevels?.[6]>0) || s.insideSingularityChallenge || best?.kind!=='reset' ||
        !best.steps?.length || !neighbours([best],s.wowAbyssals).length) return
    return structuredClone(best.steps)
}

// A Platonic digit changes the reserve on the next Smart opening.
// Its High-Scoring Statue bonus can fall even as the bank grows.
function platonicDigit(s) {
    if (!(s?.hsManageCubes && s.runeLevels?.[6]>0 && !s.insideSingularityChallenge &&
        s.highestSingularityCount>=10 && s.challengecompletions?.[14]>0)) return
    const payout=s.hsPendingPlatonic,held=Number(s.wowPlatonicCubes)
    if (!(payout>=0 && Number.isFinite(payout) && held>=0 && Number.isFinite(held))) return
    const total=Math.min(1e300,held+payout)
    return total>=1?Math.floor(Math.log10(total)):-1
}

function refreshPlatonic(before,after) {
    const now=platonicDigit(after)
    if (now===undefined) return false
    const prior=platonicDigit(before)
    return prior!==undefined && prior!==now
}

// A large held balance can hide an entire day's production. Revisit
// the post-rune comparison as a known bonus enters it, and once near
// expiry in case the projected advantage has faded with the rolling day.
function refreshBonus(before,after) {
    const prior=before?.hsBonusClock?.stages
    if (!prior || !after.hsBonusClock || !(after.runeLevels?.[6]>0)) return false
    // Only recheck the nearest expiry at short notice. Earlier drops
    // refresh the entire clock and closely spaced bells would otherwise
    // keep replacing each other's unfinished search.
    return after.hsBonusClock.stages.some((stage,i)=>{
        const was=prior[i]?.at
        return (was>86400 && stage.at<=86400) || (i===1 && was>120 && stage.at<=120)
    })
}

// Add codes advance the ascension timer independently of elapsed time.
// This matters even if a large held wallet barely changes. Ordinary and
// offline ticks advance both clocks, while EX10 earns its timer from bars.
function creditedTime(before,after) {
    return !!before && !after.singularityChallenges?.barDependence?.enabled &&
        after.ascensionCounterReal-before.ascensionCounterReal-
        (after.ascensionCounterRealReal-before.ascensionCounterRealReal)>1e-3
}

// Keep one in-flight calculation and just the latest observation. The
// previous answer remains useful if resources grow during a calculation.
function createAdaptivePlanner({onUpdate=()=>{},onError=console.error,onTimingBusy,step=.15,workers=4,timingMode='active',spendingLoadout,isolatedMessages=false}={}) {
    // The browser receives a private copy from postMessage and synchronously
    // posts replies. In-process callers can mutate either side, so copy there.
    const snapshot=isolatedMessages?value=>value:structuredClone
    // All jobs and stored orders in this session share one price basis.
    spendingLoadout=structuredClone(spendingLoadout)
    if (!(Number.isFinite(step) && step>0 && step<=1 && Number.isInteger(workers) && workers>=2 && workers<=MAX_WORKERS))
        throw Error(`Use a positive budget step up to 1 and 2–${MAX_WORKERS} workers`)
    let latest,anchor,job,ready,previousOrder,announced=false,entries=[],paths=[]
    function stop() {
        const old=job
        job=undefined
        if (old) {
            // Settlement has its own progress display. The background job
            // can stop during either timing or subsequent order preparation.
            if (!old.resolve) onTimingBusy?.(false,false)
            old.worker.terminate()
            old.resolve?.(undefined)
        }
    }
    function cancel() {
        stop()
        latest=anchor=ready=previousOrder=undefined
        entries=[]
        paths=[]
        announced=false
    }
    function publish() {
        if (!latest || !ready) return
        const reached=due(ready.timing.best,latest.farm)
        const bell=reached && !announced
        if (reached) announced=true
        onUpdate(snapshot({stage:'timing',timing:ready.timing,elapsed:ready.elapsed,bank:latest.bank,reached,bell}))
    }
    function schedule(reprice=false) {
        if (!latest) return
        if (Number.isFinite(ready?.timing.best.goal) && latest.bank>=ready.timing.best.goal) {
            stop()
            anchor={bank:latest.bank,next:Infinity}
            if (ready.timing.best.kind!=='finish' && ready.timing.finish) {
                ready={elapsed:latest.farm.elapsed,timing:{...ready.timing,best:{...ready.timing.finish,wait:0}}}
                publish()
            }
            return
        }
        if (job || !shouldRefresh(anchor,latest.bank)) return
        const {s,bank,farm}=latest
        const worker=spawn('adaptive-planner',{s,bank,pending:farm.pending,workers,timingMode,step,spendingLoadout})
        const task=job={worker,timing:true}
        onTimingBusy?.(true,false)
        const fail=err=>{
            if (task!==job) return
            stop()
            if (latest) anchor={bank:latest.bank,next:latest.bank*(1+step)}
            onError(err)
        }
        worker.on('error',fail)
        worker.on('exit',code=>fail(Error('Preparation stopped before completion ('+code+')')))
        worker.on('message',msg=>{
            if (task!==job) return
            try {
                if (msg.stage==='path') {
                    paths=[msg.path,...paths.filter(p=>p.stock!==msg.path.stock)].slice(0,6)
                } else if (msg.stage==='timing') {
                    const {targets}=msg
                    const timing=currentTiming(msg.timing,farm,latest.farm)
                    if (task.timing && timing.policy==='hybrid') {
                        task.timing=false
                        onTimingBusy?.(false,true)
                    }
                    const next=refreshAt(bank,targets,step)
                    anchor={bank,next}
                    // A sheet row can be affordable even when the full search
                    // prefers waiting. Never replace a live countdown with it.
                    // Keep the recipe for settlement and a sheet-only finish.
                    if (task.timing && timing.policy==='sheet') {
                        task.provisional={timing,elapsed:farm.elapsed}
                        if (reprice || ready) return
                        const best=timing.best
                        if (best.kind==='reset' && !best.bonus && best.reason!=='peak' &&
                            best.reason!=='resume' && best.reason!=='materials') {
                            ready={timing:{...timing,best:{...best,confirming:true}},elapsed:farm.elapsed}
                            publish()
                            return
                        }
                    }
                    // Preserve the bell on an earned target during this
                    // calculation. A subsequent refresh can advise waiting.
                    if (!ready || !due(ready.timing.best,latest.farm) || due(ready.timing.best,farm)) {
                        ready={timing,elapsed:farm.elapsed}
                        publish()
                    }
                } else if (msg.stage==='budget') {
                    const {entry}=msg
                    entries=[entry,...entries.filter(a=>a.stock!==entry.stock)].slice(0,6)
                    onUpdate(snapshot({stage:'budget',stock:entry.stock,preview:entry.preview}))
                    // Finish the first candidate before catching up. Do not
                    // spend minutes pricing several obsolete future budgets.
                    if (task===job && latest && shouldRefresh(anchor,latest.bank) &&
                        (entry.preview.policy==='hybrid' || latest.bank>entry.stock*1.35)) {
                        stop()
                        schedule()
                    }
                } else if (msg.stage==='done') {
                    if (task.timing && (reprice || task.provisional)) {
                        if (!task.provisional) return fail(Error('Timing comparison returned no result.'))
                        ready=task.provisional
                        publish()
                    }
                    stop()
                    if (latest && shouldRefresh(anchor,latest.bank)) schedule()
                }
            } catch (e) {fail(e)}
        })
    }
    function observe(s,pending,revision=0) {
        if (job?.resolve && !s.challengecompletions[10] && !s.currentChallenge.ascension &&
            farmingMode(s) && job.key===fingerprint(s,revision)) return
        if (!s.challengecompletions[10] || s.currentChallenge.ascension || !farmingMode(s)) {
            cancel()
            return
        }
        const stock=s.wowAbyssals
        const elapsed=farmElapsed(s)
        if (![pending,stock,elapsed].every(x=>Number.isFinite(x) && x>=0)) throw Error('Invalid live payout')
        const key=fingerprint(s,revision)
        if (latest && (latest.key!==key || elapsed<latest.farm.elapsed || stock!==latest.farm.stock ||
            latest.count!==s.ascensionCount || latest.level!==s.corruptions.used)) cancel()
        const bank=Math.min(1e300,stock+pending)
        const farm={stock,pending,elapsed,cleared:true,now:s.hsBonusClock?.origin}
        const previous=latest
        // A first payout (notably EX10's first red bar) can be too
        // small to move the bank at all. It still ends the wait.
        const firstCredit=previous?.farm.pending===0 && pending>0
        const staleIncome=ready?.timing.reviewAfter>0 && elapsed-ready.elapsed>=ready.timing.reviewAfter
        const reprice=bank>0 && !job?.resolve &&
            (staleIncome || firstCredit || creditedTime(previous?.s,s) || refreshPlatonic(previous?.s,s))
        // A cube-only opening can lose to waiting as an expiry enters the
        // comparison. Preserve a specific cash-in cue that's already due.
        const target=ready?.timing.best
        const roll=bank>0 && !job?.resolve && refreshBonus(previous?.s,s) &&
            (!target || !due(target,farm) || target.reason==='opening' && !target.bonus)
        if (reprice) {
            // Preserve compatible recipes and prepared budgets for a
            // manual reset while the new timing search is running.
            previousOrder=ready?.timing.best??job?.provisional?.timing.best??previousOrder
            stop()
            anchor=ready=undefined
            announced=false
            onUpdate({stage:'repriceTiming'})
        } else if (roll) {
            // Retain the prior notice until the comparison is ready.
            stop()
            anchor=undefined
        }
        latest={s:snapshot(s),bank,key,farm,count:s.ascensionCount,level:s.corruptions.used,next:s.corruptions.next}
        const best=ready?.timing.best
        if (fallingReward(previous,latest) && best?.kind!=='funded' && !(best?.goal!=null && bank>=best.goal)) {
            latest.falling=true
            if (!previous.falling) {
                stop()
                const peak={kind:'reset',reason:'peak',wait:0,targetStock:bank,goal:best?.goal,level:best?.level}
                ready={elapsed,timing:{best:peak}}
                publish()
            }
            return {bank,reached:true,preparing:false}
        }
        if (previous?.falling) anchor=undefined
        // An opening-only reset may expire after its answer was published,
        // including while the player was away. Reuse the late-reply check
        // against the same snapshot time, without starting another search.
        if (best?.reason==='opening' && bank<best.goal && !limitedTimeClock(s)) {
            const timing=currentTiming(ready.timing,ready,farm)
            if (timing!==ready.timing) {
                ready={timing,elapsed:ready.elapsed}
                publish()
            }
        }
        if (ready && !announced && due(ready.timing.best,farm)) publish()
        if (bank>0 || !s.corruptions.used) schedule(reprice || roll)
        return {bank,reached:!!ready && due(ready.timing.best,farm),next:anchor?.next,preparing:!!job}
    }
    function settle(s,revision=0,followUp=false) {
        const {warmed,budgets=[],preparation='fresh'}=settlementInputs(latest,entries,s,revision,paths)
        const preview=warmed && (ready?postPreview(s,ready.timing.best):
            postPreview(s,job?.provisional?.timing.best)??postPreview(s,previousOrder))
        if (preview) warmed.previewSteps=preview
        cancel()
        if (s.challengecompletions[10] || s.currentChallenge.ascension || !farmingMode(s))
            return Promise.reject(Error('Expected a fresh ordinary wallet'))
        return new Promise((resolve,reject)=>{
            const worker=spawn('adaptive-planner',{s,workers,settle:true,followUp,warmed,spendingLoadout})
            const task=job={worker,resolve,key:fingerprint(s,revision)}
            function finish(result,error) {
                if (job!==task) return
                job=undefined
                worker.terminate()
                if (error) reject(error)
                else resolve({...result,budgets,preparation:result.blocked?'blocked':result.best.seconds===0?'funded':preparation})
            }
            worker.once('message',result=>finish(result))
            worker.once('error',e=>finish(undefined,e))
            worker.once('exit',code=>finish(undefined,Error('Wallet search stopped ('+code+')')))
        })
    }
    return {observe,settle,cancel}
}

async function run({s,bank,pending,workers,timingMode,step,settle,followUp,warmed,spendingLoadout},parentPort) {
    const {planAscensions,withWalletPlanner}=require('./plan-ascensions.cjs')
    const send=message=>parentPort.postMessage(message)
    const mode={autoCraft:s.hsAutoCraft===true,assumePlatonicMaterials:s.hsAssumePlatonicMaterials===true}
    if (followUp) return send(await planAscensions(s,{oneWallet:true,policy:'hybrid',walletWorkers:workers,followUp:true,...mode}))
    if (settle) {
        const args={oneWallet:true,policy:'hybrid',spendingLoadout,...mode}
        // A fresh rebuild needs the farm workers anyway. For compatible
        // farms, avoid launching a pool for just one small C15 batch.
        const walletWorkers=!(s.runeLevels?.[6]>0) && warmed?.refs && (warmed.path?.length??0)<=8?1:workers
        return send(await planAscensions(s,{...args,walletWorkers,adaptive:warmed??{}}))
    }
    const onPath=path=>send({stage:'path',path})
    let forecast
    const update=({timing,blocked,warnings},targets=[])=>send({stage:'timing',timing:{...timing,blocked,warnings},targets})
    const result=await planAscensions(s,{policy:'hybrid',nextFarm:true,timingMode,timingWorkers:workers,spendingLoadout,...mode,
        livePending:pending,onPath,
        onSheet:r=>update(r,[r.timing.best.targetStock]),onForecast:f=>forecast=f})
    if (!forecast) {
        // Banked or within one rebuild of the Abyss bill. No further
        // investment search is needed while this recommendation holds.
        update(result)
        send({stage:'done'})
        return
    }
    const {wallet,goal,targets,atBudget}=forecast
    const best=result.timing.best
    const limits=[...targets,...boundaries(wallet,bank),goal,best.targetStock].filter(Number.isFinite)
    update(result,limits)
    if (bank<goal) {
        // Projecting a bank settles cubes and prices the remaining upgrades.
        // Reuse it for the first order. EX7 decay can make a budget unreachable.
        const first=atBudget(bank)
        const next=first && refreshAt(first.wowAbyssals,limits,step)
        const prepare=new Set([bank,best.stock,next])
        await withWalletPlanner(workers,async plan=>{
            const seen=new Set()
            for (const budget of prepare) {
                if (!(budget>0 && budget<goal)) continue
                const projected=budget===bank?first:atBudget(budget)
                if (!projected || seen.has(projected.wowAbyssals) || projected.wowAbyssals>=goal) continue
                seen.add(projected.wowAbyssals)
                let refs,w
                const publish=result=>{
                    if (!w) return
                    const orders=[result.best,result.later,result.fewer]
                        .filter(r=>r?.actions[0]?.action==='buy').map(r=>recipe(r.actions[0].steps,w))
                    // An indicative target only. The projected offering
                    // balance may be higher than the player actually earns.
                    const actions=require('./challenge-plans.cjs').immediateActions(result.best.actions)
                    const first=actions[0]?.action==='buy'?orders[0]:undefined
                    const push=actions.find(a=>a.action==='push')
                    const preview={targets:actions[0]?.forgeTargets,upgrades:first?.upgrades,challenges:actions.find(a=>a.action==='challenges'),
                        orbs:first?.orbs,push:!!push,afterPushLevel:push?.afterPushLevel,estimated:true,policy:result.policy}
                    send({stage:'budget',entry:{stock:w.stock,level:projected.corruptions.used,refs,orders,preview}})
                }
                // Only the settlement search prices the final daily Orb purchase.
                // Do not publish a preliminary recipe that ignores that purchase.
                const search=s.hsLastAscension?{adaptive:{}}:{onSheet:publish}
                const result=await plan(projected,{policy:'hybrid',spendingLoadout,...mode,onPath,onPrepared:(x,y)=>{refs=x;w=y},...search})
                publish(result)
            }
        })
    }
    send({stage:'done'})
}

listen(module,'adaptive-planner',run)
module.exports={createAdaptivePlanner,settlementInputs,postPreview,refreshPlatonic,refreshBonus,creditedTime,neighbours,refreshAt,shouldRefresh,fingerprint,fallingReward}
