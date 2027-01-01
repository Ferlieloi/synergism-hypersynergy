// Reference simulator. Start at a rewarded, unspent wallet.
// A payment is followed by a fresh timing decision, never the wallet planner’s
// hypothetical no-more-investments finish.
const {projectSheetTurn,target}=require('./plan-ascensions.cjs')
const {sheetOrders,sheetOptions}=require('./sheet-policy.cjs')
const {nextSheetOrder}=require('./next-farm.cjs')
const {settle,when}=require('./ascension-search.cjs')
const {earned,period:bonusPeriod}=require('./bonus-clock.cjs')
const {advanceWallet}=require('./rollout-clock.cjs')
const {rebuildTime}=require('./rollout-rebuild.cjs')
const {settleConstants,bankBuildings}=require('./rollout-growth.cjs')
const {build}=require('./planner-platform.cjs')
const {barClockRate}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-exalt.cjs')

function nextWait(run,goal,{period,stopAtGoal=true,need}) {
    const finish=when(run,goal)
    const scheduled=period===undefined?when(run,need??goal):Math.max(run.rebuild,period-run.elapsed)
    const wait=stopAtGoal?Math.min(finish,scheduled):scheduled
    if (!Number.isFinite(wait) || wait<run.rebuild) throw Error('Unreachable sheet target')
    return wait
}

function costs(actions) {
    // Harness settlement allowance. Every clicked Platonic level may
    // need a further 200 ms to collect its secondary materials.
    const buy=actions.find(a=>a.action==='buy')
    return 4+.2*(buy?.steps.filter(s=>s.upgrade).length??0)
}

// Forecast wallets can contain speculative offerings for quoting upgrades.
// Verify the rune against production during this order, even when the quote
// already includes it. PU20 remains a useful endpoint if the rune falls short.
function terminalOrder(step,wallet,elapsed,verifyRune,check) {
    const actions=step.best.actions
    const delay=actions.length?costs(actions):0
    const seconds=elapsed+delay
    const funded=actions.some(a=>a.steps?.some(b=>b.upgrade===20)) || !!wallet.platonicUpgrades[20]
    const verify=step.needsOfferings || (verifyRune && funded)
    const rune=verify?check(delay):undefined
    const complete=verify?rune.complete:actions.some(a=>a.action==='buy AOAG')
    return {seconds,delay,complete,pu20Seconds:funded?seconds:undefined,offeringsLog10:rune?.offeringsLog10}
}

function bankCubes(t,api,source,rewards,manage=false) {
    const {buildings,spent}=bankBuildings(t,api,source,rewards.wowTesseracts)
    const state={...source,wowTesseracts:Math.max(0,Number(source.wowTesseracts)+rewards.wowTesseracts-spent)}
    const {next}=t.settleCubes(state,{...rewards,wowTesseracts:0},true,manage,manage?t.cubeDigitGain(api):0)
    return {...next,...buildings}
}

function visit(t,api,direct,grown,run,manage,delay) {
    // The policy has already committed the time. Rebuild once from the
    // paid inventory, even if the actual push sets no new record.
    const entry=t.settleCubes(grown,undefined,true,manage,manage?t.cubeDigitGain(api):0).next
    const {control,record}=t.projectC15Visit(api,entry,run.at)
    if (!Number.isFinite(record)) throw Error('Missing C15 exit record')
    const exit={...control.hold,challenge15Exponent:Math.max(entry.challenge15Exponent,record)}
    if (run.decay) exit.singChallengeTimer+=delay
    const clock=run.bonus
    const window=clock && bonusPeriod(clock,delay+run.at)
    if (clock) {
        // The visit includes the old timer. Adjust only its new units,
        // keeping the order delay before the visit and the payment after.
        const timer=(held,total,rate,real=false)=>held+rate*earned(clock,0,delay,real)
            +(total-held)*earned(clock,delay,run.at,real)/run.at
        exit.ascensionCounter=timer(entry.ascensionCounter,exit.ascensionCounter,direct.speed)
        exit.ascensionCounterReal=timer(entry.ascensionCounterReal,exit.ascensionCounterReal,barClockRate(api,entry),true)
        if (!exit.challengecompletions[10]) run={...run,counter:exit.ascensionCounter,awarded:exit.ascensionCounterReal}
    }
    const scratch=api.createCalculationSnapshot(exit)
    const rewards=t.cubePayouts(scratch,exit,window?.factor)
    const ascensionCount=entry.ascensionCount+t.outgoingCount(scratch,exit,window?.count)
    const next=bankCubes(t,api,{...entry,ascensionCount,challenge15Exponent:exit.challenge15Exponent},rewards,manage)
    const s=settleConstants(t,api,next)
    return {...run,s,exit,stock:direct.stock}
}

async function simulateSheet(initial,options={}) {
    const {periods,resetAtOmega=false,stopAtGoal=true,
        maxOrders=64,onOrder,repeat=false}=options
    if (!Number.isSafeInteger(maxOrders) || maxOrders<1) throw Error('Expected a positive order limit')
    if (initial.challengecompletions[10] || initial.currentChallenge.ascension)
        throw Error('Start immediately after banking, outside a challenge')
    if (periods && (!periods.length || !periods.every(v=>Number.isFinite(v) && v>0)))
        throw Error('Expected positive check-in periods')
    const runtime=options.runtime??await build()
    const {plannerAPI}=require('./planner-api.cjs')
    const context=plannerAPI(runtime,initial)
    if (context.rune.getRuneLevelFromEXP('antiquities',runtime.getRuneEXP(initial,'antiquities'))>0)
        throw Error('Use a pre-AOAG wallet')
    const settings={autoCraft:!!initial.hsAutoCraft,assumePlatonicMaterials:!!initial.hsAssumePlatonicMaterials}
    let s=initial,stage=0,seconds=0
    const history=[]
    const record=row=>{history.push(row);onOrder?.(row)}
    for (let i=0;i<maxOrders;i++) {
        if (options.beforeOrder) await options.beforeOrder()
        const bank=s.wowAbyssals
        const at=seconds
        const step=await projectSheetTurn(runtime,s,settings,async ({t,api,run,direct,afterReset,sheetModel,recheck})=>{
            // The chosen order was priced from the untouched wallet. Buildings
            // granted on banking can increase shard income before the push.
            const grown=settleConstants(t,api,direct.s)
            const delay=costs(run.actions)
            if (run.exit) {
                run=await recheck(visit(t,api,direct,grown,run,!!initial.hsManageCubes && initial.hsChallengeCubes!==false,delay))
                if (!run) throw Error('Could not rebuild after the selected C15 push')
            }
            const {farm}=run.rebuiltFarm
            if (resetAtOmega && !s.platonicUpgrades[15] && run.s.platonicUpgrades[15]) stage=0
            const push=!!run.exit
            const rebuild=rebuildTime(t,api,run.s,run.level)
            // Without a C15 reset the new ascension also earns during
            // settlement. A C15 clear resets both counters.
            const credit=push?0:delay
            const units=earned(run.bonus,run.at,credit)
            const active={...run,at:run.at+delay,rebuild,elapsed:run.elapsed+credit,counter:run.counter+units*run.speed,
                awarded:credit?run.s.ascensionCounterReal+earned(run.bonus,run.at,credit,true)*barClockRate(api,s):run.awarded,
                pending:Math.floor((run.pending**(1/run.tau)+run.rate*units)**run.tau)}
            const wallet=sheetModel.wallet(run.s)
            const goal=target(t,api,run.s,wallet)
            if (options.onCheckpoints && !initial.insideSingularityChallenge) {
                const {fundingCheckpoints,referenceTargets}=require('./rollout-checkpoints.cjs')
                const before=sheetModel.wallet(s)
                const pricing={
                    price:(id,level)=>t.manualPlatonicPrice(id,level,t.platonicPrice).abyss,
                    units:t.hepteractUnitsToReach
                }
                const targets=referenceTargets({stock:bank,tau:active.tau},{
                    ...pricing,levels:s.platonicUpgrades,forge:before.forge.abyss,
                    goal:target(t,api,s,before),rate:platonicUpgrades=>sheetModel.rate({...s,platonicUpgrades},'direct')
                })
                const rows=fundingCheckpoints(active,{
                    ...pricing,levels:run.s.platonicUpgrades,forge:wallet.forge.abyss,delay,goal
                })
                options.onCheckpoints(rows,i+1,targets)
            }
            const period=periods?.[repeat?stage%periods.length:Math.min(stage,periods.length-1)]
            stage++
            let need
            if (period===undefined && when(active,goal)>rebuild) {
                const reset=settle(active,rebuild)
                const first=afterReset(active,reset,rebuild)
                const row=nextSheetOrder(sheetOrders(first,sheetModel,sheetOptions('sheet',false)),run.stock)
                need=row?.need??row?.q?.spent
            }
            const wait=nextWait(active,goal,{need,period,stopAtGoal})
            const payment=settle(active,wait)
            const next=afterReset(active,payment,wait)
            const rewards=payment.actions.at(-1).cubePayout
            const settled=bankCubes(t,api,run.exit?run.s:grown,rewards,!!initial.hsManageCubes)
            // Persist inventory and the newly credited corruption rewards.
            // Never import a reference farm's clock or credit its payout.
            const outgoing=advanceWallet(t,{...settled,wowAbyssals:payment.stock,ascensionCount:next.ascensionCount,
                corruptions:farm.corruptions,ascensionCounter:0,ascensionCounterReal:0,ascensionCounterRealReal:0},payment.at)
            // The new buildings start producing on the following tick.
            const fresh=outgoing.hsPlannerContext===s.hsPlannerContext?api:plannerAPI(t,outgoing)
            const forecast=await t.forecastFarm(fresh,{...outgoing,ascendShards:
                t.shardFloor(fresh.createCalculationSnapshot(outgoing),outgoing)},60)
            outgoing.corruptions={...farm.corruptions,used:forecast.level,next:forecast.level}
            seconds+=payment.at
            options.onState?.(outgoing,i+1)
            record({order:i+1,at,bank,delay,push,rebuild,wait:wait-rebuild,level:run.level,
                c10:farm.challengecompletions[10],levels:run.s.platonicUpgrades.slice(15,21),
                remaining:run.stock,payout:payment.actions.at(-1).payout,goal,need,record:run.s.challenge15Exponent,
                steps:direct.actions.find(a=>a.action==='buy')?.steps??[]})
            return {next:outgoing}
        })
        if (step.next) {s=step.next;continue}
        const end=terminalOrder(step,s,seconds,options.verifyRune,
            // If settlement outlasts a bonus, require the final rate.
            delay=>require('./rollout-rune.cjs').checkRune(runtime,advanceWallet(runtime,s,delay),delay))
        const {delay,complete,offeringsLog10,pu20Seconds}=end
        record({order:i+1,at,bank,delay,push:false,complete,offeringsLog10,
            steps:step.best.actions.find(a=>a.action==='buy')?.steps??[]})
        return {seconds:end.seconds,complete,history,pu20Seconds,
            blocked:step.blocked??(!complete?'Rune offerings required':undefined)}
    }
    return {seconds,complete:false,history,blocked:'Order limit'}
}
module.exports={simulateSheet,nextWait,terminalOrder}

if (typeof process!=='undefined' && require.main===module) {
    const [file,...args]=process.argv.slice(2)
    if (!file) throw Error('Supply a JSON snapshot of the unspent post-ascension wallet')
    const data=require('./planner-platform.cjs').readSnapshot(file)
    const periods=args.find(x=>x.startsWith('--periods='))?.slice(10).split(',').map(Number)
    const checkpoints=args.includes('--checkpoints')?[]:undefined
    const start=performance.now()
    simulateSheet(data.s??data,{periods,resetAtOmega:args.includes('--reset-at-omega'),
        onCheckpoints:checkpoints && ((rows,order,targets)=>checkpoints.push({order,targets,rows})),
        repeat:args.includes('--repeat'),stopAtGoal:!args.includes('--scheduled-only')})
        .then(result=>{
            const output=JSON.stringify({...result,checkpoints,ms:performance.now()-start},null,2)
            process.stdout.write(output+'\n',()=>process.exit(0))
        }).catch(e=>{console.error(e);process.exit(1)})
}
