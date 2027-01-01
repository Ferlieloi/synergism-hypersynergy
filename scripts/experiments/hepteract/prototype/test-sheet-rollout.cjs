const assert=require('node:assert/strict')
const {nextWait,simulateSheet,terminalOrder}=require('../sheet-rollout.cjs')
const {routeTime}=require('../aoag-forecast.cjs')
{
    const {advanceWallet}=require('../rollout-clock.cjs')
    const event={end:31000,cubes:.3}
    const source={hsBonusClock:{origin:1000,stages:[
        {at:0,active:true,event,bells:2},{at:5,active:true,event,bells:1},
        {at:14,active:true,event,bells:0},{at:30.001,active:false,event:null,bells:0}]},
        hsPlannerContext:{isEvent:true,vanillaGlobalEvent:event,eventData:{HAPPY_HOUR_BELL:{amount:2,ends:[6000,15000]}}},
        hsDailySeconds:17,hsBarTree:{idle:true},singularityChallenges:{barDependence:{enabled:true}}}
    const t={HSGameDataAPI:{fromCalculationContext(s,ctx){
        assert.ok(s.ambrosiaUpgrades.idle)
        const n=ctx.eventData.HAPPY_HOUR_BELL.amount
        return {ambrosia:{calculateBarChargingIncome:()=>({redRewardPerSecond:1+n,blueRewardPerSecond:3+n})}}
    }}}
    const first=advanceWallet(t,source,4)
    assert.equal(first.hsBonusClock.stages[1].at,1)
    assert.equal(first.hsPlannerContext,source.hsPlannerContext)
    const second=advanceWallet(t,first,1)
    assert.equal(second.hsBonusClock.origin,6000)
    assert.equal(second.hsBonusClock.stages[1].at,9)
    assert.equal(second.hsDailySeconds,12)
    assert.deepEqual(second.hsPlannerContext.eventData.HAPPY_HOUR_BELL,{amount:1,ends:[15000]})
    assert.deepEqual(second.hsBarRates,{redRewardPerSecond:2,blueRewardPerSecond:4})
    const final=advanceWallet(t,second,26)
    assert.equal(final.hsDailySeconds,undefined)
    assert.equal(final.hsBonusClock,undefined)
    assert.equal(final.hsPlannerContext.isEvent,false)
    assert.equal(final.hsPlannerContext.vanillaGlobalEvent,null)
    assert.equal(final.hsBarRates.redRewardPerSecond,1)
    assert.deepEqual(final,advanceWallet(t,source,31))
    assert.equal(source.hsPlannerContext.eventData.HAPPY_HOUR_BELL.amount,2)
}

assert.deepEqual(routeTime(12,{complete:true,seconds:18}),{seconds:30,complete:true})
assert.deepEqual(routeTime(12,{complete:false,seconds:90,pu20Seconds:35}),{seconds:47,complete:false})
assert.equal(routeTime(0,{complete:false,seconds:3600}),undefined)
assert.equal(routeTime(0,{complete:true,seconds:Infinity}),undefined)

// An ETA quote can afford the rune only because the projected wallet has
// speculative offerings. Check the actual settlement window once, without
// counting past farms again, and keep the PU20 time if production falls short.
const projected={platonicUpgrades:{20:0},offerings:'1e400'}
const unlock={action:'buy',steps:[{craft:'abyss',units:3},{upgrade:20}]}
const quote={best:{actions:[unlock,{action:'buy AOAG'}]}}
const short=terminalOrder(quote,projected,15,true,delay=>{
    assert.equal(delay,4.2)
    return {complete:false,offeringsLog10:134.5}
})
assert.equal(short.offeringsLog10,134.5)
assert.equal(short.pu20Seconds,19.2)
assert.deepEqual(routeTime(12,short),{seconds:31.2,complete:false})
assert.equal(terminalOrder(quote,projected,0,true,()=>({complete:true})).complete,true)
// Normal sheet comparisons retain their funded quote. An explicitly
// missing balance still requires verification even outside an ETA.
const unexpected=()=>assert.fail('Unexpected rune simulation')
assert.equal(terminalOrder(quote,projected,0,false,unexpected).complete,true)
const unpaid={needsOfferings:true,best:{actions:[unlock]}}
assert.equal(terminalOrder(unpaid,projected,0,false,()=>({complete:true})).complete,true)
const blocked=terminalOrder({best:{actions:[]}},projected,15,true,unexpected)
assert.equal(routeTime(12,blocked),undefined)

// A reducer build may differ from the farming build even at PU20.
const {paymentTerms}=require('../rollout-rune.cjs')
const discounted={hsAutoCraft:true,hsAssumePlatonicMaterials:true,hsSpendingPrices:{forge:2,platonic:8}}
assert.deepEqual(paymentTerms({createCalculationSnapshot:unexpected},discounted),
    {autoCraft:true,assumePlatonicMaterials:true,forgePrice:2,platonicPrice:8})
const equipped={createCalculationSnapshot:()=>({calculateSingularityDebuff:k=>k==='Hepteract Costs'?3:12})}
assert.deepEqual(paymentTerms(equipped,{}),
    {autoCraft:false,assumePlatonicMaterials:false,forgePrice:3,platonicPrice:12})
const {allocate,bankBuildings,settleConstants}=require('../rollout-growth.cjs')
const {rebuildTime}=require('../rollout-rebuild.cjs')
const {fundingCheckpoints,referenceTargets,checkpointWindow,checkpointMilestone}=require('../rollout-checkpoints.cjs')

// Each target is independent. A paid push costs time, pending income is
// counted once, and the next reward still needs a challenge rebuild.
const fresh={stock:20,pending:40,rate:10,rebuild:7,elapsed:4,at:30}
const setup={levels:Array(21).fill(0),forge:{unlocked:true,balance:10,unit:2,capacity:100},
    price:()=>30,units:(f,n)=>n-f.balance,delay:4,goal:210}
assert.deepEqual(fundingCheckpoints(fresh,setup),[
    {id:15,level:1,bill:40,seconds:41},
    {id:20,level:1,bill:210,seconds:49}
])
setup.levels[15]=1
setup.levels[17]=20
setup.levels[19]=47
assert.deepEqual(fundingCheckpoints({...fresh,stock:40},setup),[
    {id:19,level:48,bill:40,seconds:34},
    {id:19,level:49,bill:100,seconds:41},
    {id:19,level:50,bill:160,seconds:42},
    {id:20,level:1,bill:210,seconds:47}
])
assert.deepEqual(fundingCheckpoints(fresh,{...setup,goal:Infinity}),[])
// Variable bills reuse one expansion. The scan must agree with the
// per-candidate calculation without repricing earlier levels.
const {remainingBill}=require('../planning-horizon.cjs')
const price=(_id,i)=>[15,75,120][i-47]
const units=(f,n)=>n-f.balance+(n>f.capacity?100:0)
const priced=[]
const rows=fundingCheckpoints(fresh,{...setup,units,goal:1000,price:(id,i)=>{
    priced.push(i)
    return price(id,i)
}})
assert.deepEqual(priced,[47,48,49])
assert.deepEqual(rows.slice(0,-1).map(r=>r.bill),[48,49,50].map(level=>
    remainingBill({id:19,level},47,setup.forge,price,units)))
// The first affordable purchase already triples the rate. Only count
// further gains when choosing a common target for competing orders.
const reference={stock:40,tau:1}
const testLine=values=>referenceTargets(reference,{...setup,rate:l=>values[l[19]-47]})
assert.deepEqual(testLine([1,3,4,7]),[{id:19,level:50,affordable:48,bill:160,gain:7/3,rateRatio:3}])
assert.deepEqual(testLine([1,3,6,7]),[{id:19,level:49,affordable:48,bill:100,gain:2,rateRatio:3}])
assert.deepEqual(testLine([1,3,3,4]),[{id:19,level:50,affordable:48,bill:160,gain:4/3,rateRatio:3}])
assert.deepEqual(testLine([1,3,3,3]),[])
assert.equal(setup.levels[19],47)
const [point]=testLine([1,3,6,7])
const bank={...reference,rate:2,pending:0,elapsed:0,rebuild:1}
assert.deepEqual(checkpointWindow(bank,point,86400),{wait:30,fundedIn:10,horizon:20})
assert.deepEqual(checkpointWindow(bank,point,15),{wait:30,fundedIn:10,horizon:15})
assert.equal(checkpointWindow(bank,point,10),undefined)
assert.throws(()=>checkpointWindow({...bank,cleared:true},point,120),/banked/)

// Before the reset the same 40 is split 10 held / 30 pending. The old
// level can fund the next purchase in six seconds, while the rebuilt
// farm needs ten at its affordable rate. Never bank the payout twice.
const pricing={...setup,rate:l=>[2,6,12,14][l[19]-47],limit:86400,settlement:5}
const live={...bank,stock:10,pending:30,rate:10,elapsed:3,cleared:true,rebuild:0}
const timing=checkpointMilestone(live,pricing)
const paid=checkpointMilestone(bank,pricing)
assert.deepEqual(paid,{id:19,level:49,stock:100,wait:30,gain:2,horizon:20,affordable:48,fundedIn:10})
assert.deepEqual(timing,{...paid,wait:6,horizon:25})
assert.equal(live.pending,30)
assert.equal(checkpointMilestone({...live,pending:200},pricing),undefined)
assert.equal(checkpointMilestone({...live,decay:{remaining:10}},pricing),undefined)
assert.equal(checkpointMilestone(live,{...pricing,limit:6}),undefined)
assert.equal(checkpointMilestone(live,{...pricing,rate:l=>[2,6,7,8][l[19]-47]}).level,50)

const run={rate:10,stock:20,pending:40,rebuild:7,elapsed:4}
assert.equal(nextWait(run,1000,{need:110}),7)
assert.equal(nextWait(run,1000,{need:160}),10)
assert.equal(nextWait(run,1000,{period:30}),26)
assert.equal(nextWait(run,1000,{period:5}),7)
assert.equal(nextWait(run,180,{period:30}),12)
assert.equal(nextWait(run,180,{period:30,stopAtGoal:false}),26)
assert.equal(nextWait(run,180,{need:300}),12)
assert.throws(()=>nextWait(run,Infinity,{}),/Unreachable/)

// Check the bulk calculation against individual cheapest building purchases.
function slow(owned,budget,enabled) {
    owned=owned.slice()
    let spent=0
    for (;;) {
        const prices=owned.map((n,i)=>enabled[i]?10**i*(n+1)**3:Infinity)
        const price=Math.min(...prices)
        if (spent+price>budget) return {owned,spent}
        owned[prices.lastIndexOf(price)]++
        spent+=price
    }
}
for(const stock of [[0,0,0,0,0],[4,2,7,1,1],[9,0,0,0,4]])
    for (const mask of [0,1,10,19,30,31])
        for (const budget of [0,1,9,10,11,100,1000,12345,1e6]) {
            const enabled=stock.map((_,i)=>!!(mask&(1<<i)))
            assert.deepEqual(allocate(stock,budget,enabled),slow(stock,budget,enabled))
        }

const state={wowTesseracts:50,resetToggleModes:{ascension:1},researches:{190:1},
    tesseractAutoBuyerToggle:true,tesseractAutoBuyerAmount:50,autoTesseracts:[false,true,true,true,true,true]}
for(let i=1;i<=5;i++) state['ascendBuilding'+i]={owned:0}
const t={tesseractOwned:b=>b.owned??b.paid}
const api=free=>({quarkShop:{getShopLevel:()=>Number(free)}})
const free=bankBuildings(t,api(true),state,50)
assert.equal(free.buildings.ascendBuilding1.owned,100)
assert.equal(free.spent,0)
assert.equal(bankBuildings(t,api(false),state,50).spent,allocate([0,0,0,0,0],50,state.autoTesseracts.slice(1)).spent)
assert.equal(state.ascendBuilding1.owned,0)
const wallet={constantUpgrades:Array(9).fill(0),ascendShards:1,researches:{175:1}}
const growth=settleConstants({shardFloor:()=>1000,parseGameDataDecimal:n=>({log10:()=>Math.log10(n)})},
    {createCalculationSnapshot:s=>s},wallet)
assert.equal(growth.constantUpgrades[1],4)
assert.equal(wallet.constantUpgrades[1],0)
assert.equal(growth.constantUpgrades[3],2)
assert.equal(growth.constantUpgrades[8],0)
const disabled=settleConstants({shardFloor:()=>1000},{createCalculationSnapshot:s=>s},
    {...wallet,researches:{175:0}})
assert.deepEqual(disabled.constantUpgrades,wallet.constantUpgrades)
const funded={...wallet,constantUpgrades:wallet.constantUpgrades.slice()}
funded.constantUpgrades[8]=16
const feedback=settleConstants({shardFloor:(_,s)=>s.constantUpgrades[1]>=4?1e6:1e3,
    parseGameDataDecimal:n=>({log10:()=>Math.log10(n)})},{createCalculationSnapshot:s=>s},funded)
assert.equal(feedback.constantUpgrades[1],7)
assert.equal(feedback.constantUpgrades[8],16)
assert.equal(funded.constantUpgrades[1],0)

// The predictor emits a padded visit plus 100 ms even for capped challenges.
// Check the end of each pass after C10 has had its turn.
function timeToRebuild(clearPass) {
    const counts=Array(11).fill(1)
    if (clearPass) counts[10]=0
    const farm={startingCompletions:counts,caps:Array(11).fill(1),
        createDetailedProductionRun:()=>({advance(){},enter(){},amount(){return 0}})}
    return rebuildTime({recoveredResearch:()=>[],buildCorruptionPredictionModel:()=>farm,
        predictCorruptionLevel(model,level,resolution,detailed,visits,step) {
            const tracker=model.createDetailedProductionRun(level)
            const advance=n=>{for(let i=0;i<n;i++) tracker.advance(step,counts)}
            for (const [i,seconds] of visits.entries()) {
                const ticks=Math.round(seconds/step)
                advance(9*(ticks+4))
                if (!counts[10]) tracker.enter(10)
                advance(ticks)
                if (!counts[10]) tracker.enter(0)
                if (i+1===clearPass) counts[10]=1
                advance(4)
            }
        }},{createCalculationSnapshot:x=>x},{},1)
}
assert.equal(timeToRebuild(0),3.7)  // setup and recovery only
assert.equal(timeToRebuild(1),4.35) // one 550 ms visit and one gap
assert.equal(timeToRebuild(2),7.4)  // another 1.25 s visit, gap and recovery
;(async()=>{
    await assert.rejects(simulateSheet({challengecompletions:{10:1}}),/banking/)
    await assert.rejects(simulateSheet({},{maxOrders:0}),/order limit/)
    console.log('Sheet rollout checks passed')
})().catch(e=>{console.error(e);process.exitCode=1})
