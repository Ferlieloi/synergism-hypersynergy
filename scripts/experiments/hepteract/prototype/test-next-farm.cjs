const assert=require('node:assert/strict')
const {nextFarm,incomeReview,imminentFinish,due,boundaries,nextSheetOrder,needsQuote,priceWaits,omegaOutOfReach}=require('../next-farm.cjs')
const {splitWaits,priceBatches}=require('../timing-workers.cjs')
const {payout}=require('../ascension-search.cjs')
const farm={cleared:true,elapsed:20,stock:100,rate:10,pending:200,tau:1}
{
    const horizon=86400
    const base=payout(farm,horizon)
    const timing=output=>nextFarm(farm,{incomeHorizon:horizon,compareIncome:true,waits:[0],
        preview:()=>[{spent:200,net:base-100,output,delay:1,steps:[{craft:'chronos',units:1}]}]})
    assert.equal(timing().best.kind,'hold')
    assert.equal(timing(NaN).best.kind,'hold')
    assert.equal(timing(base).best.kind,'hold')
    const result=timing(base+100)
    assert.equal(result.best.reason,'purchase')
    assert.equal(result.best.net,base-100)
    assert.equal(result.best.targetStock,200)
    assert.equal(result.modes.purchases.wait,0)
}
{
    // A profitable opening can expire without crossing a budget threshold.
    const incomeHorizon=86400
    for (const tau of [1.01,1.03,1.1]) for (const age of [20,5582,96000]) {
        const run={...farm,tau,stock:1e167,elapsed:age,rate:1e120,pending:(age*1e120)**tau}
        const gain=t=>payout(run,t+incomeHorizon)-payout(run,t)
        const best={kind:'reset',reason:'opening',wait:0}
        for (const threshold of [5,60,61,3212,24551,86399,92000]) {
            const net=run.pending+(gain(threshold-1)+gain(threshold))/2
            assert.equal(incomeReview(run,{incomeHorizon,best:{...best,net}}),
                Math.min(incomeHorizon,Math.max(60,threshold)))
        }
        const quote={incomeHorizon,best:{...best,net:run.pending+(gain(449)+gain(450))/2}}
        for (const patch of [{wait:10},{reason:'purchase'},{reason:'C15'}])
            assert.equal(incomeReview(run,{...quote,best:{...quote.best,...patch}}),undefined)
        assert.equal(incomeReview(run,{incomeHorizon,best:{kind:'hold'}}),incomeHorizon)
        assert.equal(incomeReview({...run,tau:1},quote),incomeHorizon)
        const event=seconds=>({...run,at:12,bonus:{windows:[
            {at:0,factor:1,rate:1},{at:seconds+12,factor:.4,rate:.9}
        ]}})
        assert.equal(incomeReview(event(3600),quote),undefined)
        assert.equal(incomeReview(event(incomeHorizon+450),quote),undefined)
        assert.equal(incomeReview(event(incomeHorizon+450.1),quote),450)
        assert.equal(incomeReview(event(incomeHorizon*3),quote),450)
        assert.equal(incomeReview(event(incomeHorizon*3),{incomeHorizon,best:{kind:'hold'}}),incomeHorizon)
        assert.equal(incomeReview({...run,decay:{}},quote),undefined)
        assert.equal(incomeReview(run,{best}),undefined)
    }
}
{
    const {currentTiming}=require('../next-farm.cjs')
    const finish={kind:'finish',wait:13,goal:430}
    const best={kind:'reset',reason:'opening',stock:300,delay:5,rebuild:6,wait:0}
    const timing={best,finish}
    assert.equal(currentTiming(timing,farm,{...farm,elapsed:22,pending:220}).best,finish)
    for (const late of [{elapsed:21,pending:225},{elapsed:23,pending:210}])
        assert.equal(currentTiming(timing,farm,{...farm,...late}),timing)
    const release={...best,stock:300,wait:0,fundedIn:15}
    const opening={best:release,finish:{kind:'finish',wait:16,goal:620}}
    const arrived={...farm,elapsed:farm.elapsed+1.5,stock:100,pending:230}
    assert.equal(currentTiming(opening,farm,arrived).best,opening.finish)
    for (const change of [{elapsed:farm.elapsed+.5},{pending:217}])
        assert.equal(currentTiming(opening,farm,{...arrived,...change}),opening)
    for (const change of [{reason:'purchase'},{fundedIn:14}]) {
        const original={...opening,best:{...release,...change}}
        assert.equal(currentTiming(original,farm,arrived),original)
    }
    const paid={kind:'reset',reason:'purchase',wait:6,stock:300}
    const early={best:paid,finish:{kind:'finish',wait:15,goal:600},earliestReturn:11}
    assert.equal(currentTiming(early,farm,farm).best,early.finish)
    const longer={...early,finish:{...early.finish,wait:22}}
    assert.equal(currentTiming(longer,farm,farm),longer)
    const late={...farm,elapsed:farm.elapsed+12,stock:280,pending:140}
    assert.equal(currentTiming(longer,farm,late).best,longer.finish)
    assert.equal(currentTiming({...longer,earliestReturn:undefined},farm,late).best,paid)
    for (const reason of ['purchase','C15','challenges']) {
        const plan={...timing,best:{...best,reason}}
        assert.equal(currentTiming(plan,farm,{...farm,elapsed:23,pending:228}),plan)
    }
}
const skip=()=>{throw Error('No reset should precede the finish')}
const last=imminentFinish(farm,350,5,'purchases')
assert.equal(last.best.kind,'finish')
assert.equal(last.best.wait,5)
assert.equal(due(last.best,{...farm,pending:249.99}),false)
assert.equal(due(last.best,{...farm,pending:250}),true)
assert.equal(imminentFinish(farm,300,5).best.wait,0)
assert.equal(imminentFinish(farm,351,5),undefined)
assert.equal(imminentFinish(farm,Infinity,5),undefined)
assert.equal(imminentFinish({...farm,cleared:false},300,5),undefined)
assert.equal(imminentFinish({...farm,tau:2,rate:1,pending:100},221,5).best.wait,1)
const early=nextFarm(farm,{goal:350,preview:()=>[]})
assert.equal(early.best.wait,5)
assert.equal(early.best.requiredPayout,250)
assert.equal(early.best.stock,350)
assert.equal(nextFarm(farm,{goal:300,preview:skip}).best.wait,0)
assert.throws(()=>nextFarm({...farm,cleared:false},{goal:350,preview:skip}),/cleared/)

// Holding through midnight converts owned Orbs without a fresh reset.
{
    const {dailyHold}=require('../daily-powder.cjs')
    const live={...farm,s:{overfluxPowder:0,overfluxOrbs:10000},at:0}
    const day={delay:100.25,horizon:150,perOrb:1}
    const holding=dailyHold(live,day)
    const preview=()=>[{spent:0,steps:[],delay:5,remaining:130,net:3300}]
    const goal=3100
    assert.equal(nextFarm(live,{goal,preview}).best.kind,'reset')
    const finish=nextFarm(live,{goal,preview,holding}).best
    assert.equal(finish.kind,'finish')
    assert.equal(finish.wait,130)
    assert.equal(due(finish,{...live,pending:2999}),false)
    assert.equal(due(finish,{...live,pending:3000}),true)
    assert.equal(nextFarm(live,{goal:1600,preview:()=>[],holding}).best.wait,101)
    const income={goal:1e6,preview,compareIncome:true,incomeHorizon:day.horizon}
    assert.equal(nextFarm(live,income).best.kind,'reset')
    const keep=nextFarm(live,{...income,holding}).best
    assert.equal(keep.kind,'hold')
    assert.equal(keep.net,3400)
    // A genuinely better offer still uses the unconverted payment clock.
    const winner=nextFarm(live,{...income,holding,targets:[700],preview:()=>[
        {spent:700,steps:[{orbs:1}],delay:5,net:3500}]}).best
    assert.equal(winner.kind,'reset')
    assert.equal(winner.wait,40)
    assert.equal(winner.expectedPayout,600)
    assert.equal(due(winner,{...live,pending:599}),false)
    assert.equal(due(winner,{...live,pending:600}),true)
    const empty={...live,s:{...live.s,overfluxOrbs:0}}
    assert.equal(dailyHold(empty,day),empty)
    assert.equal(dailyHold(live,{...day,delay:151}),live)
    assert.equal(live.pending,200)
}

// A 25 ms game tick can land between the integer preview points.
const fractional={...farm,actions:[],at:0,elapsed:8.525,pending:85.25}
const instant=nextFarm(fractional,{goal:10000,preview:()=>[{spent:0,delay:5,remaining:100}]})
assert.equal(instant.best.wait,0)
assert.equal(instant.best.stock,185.25)
const {settle}=require('../ascension-search.cjs')
assert.equal(settle(fractional,0).stock,instant.best.stock)
assert.ok(due(instant.best,fractional))
assert.throws(()=>settle({...fractional,rebuild:5},4),/Premature/)

// A paid threshold can be better than the first possible ascension.
// A paid target is ready as soon as the payout covers it.
assert.ok(needsQuote(farm,40,700))
assert.ok(needsQuote(farm,43,725))
assert.ok(!needsQuote(farm,43,700))
assert.ok(needsQuote(farm,43,100))

// Price each affordable wallet once. Include the current payout and
// exclude the final payout even if a purchase lands exactly on it.
const waits=priceWaits(fractional,[50,700,721,725,791,900],72)
assert.deepEqual(waits,[0,52,54,61])
// The last threshold is 791 but the actual settlement reaches 795.
// Fully funded, near-equal, or unknown bills always retain Omega visits.
assert.equal(settle(fractional,61).stock,795)
for (const bill of [0,792,795,795*(1+1e-10),Infinity,NaN])
    assert.equal(omegaOutOfReach(fractional,waits,bill),false)
assert.equal(omegaOutOfReach(fractional,waits,796),true)
assert.equal(omegaOutOfReach(fractional,[0],185.25),false)
assert.equal(omegaOutOfReach(fractional,[0],186),true)
// Timing, worker dispatch and visit eligibility must share one grid.
const fullGrid={goal:900,targets:[50,700,721,725,791,900],preview:wait=>[
    {spent:settle(fractional,wait).stock,delay:1,remaining:wait===61?2:100,steps:[{upgrade:15}]}]}
const pricedGrid=nextFarm(fractional,{...fullGrid,targets:[],waits})
assert.equal(pricedGrid.best.wait,61)
assert.deepEqual(pricedGrid,nextFarm(fractional,fullGrid))
assert.equal(nextFarm(fractional,{goal:185.25,waits:[],preview:skip}).best.wait,0)
assert.deepEqual(splitWaits(waits,2),[[0,54],[52,61]])
assert.deepEqual(splitWaits(waits,4),[[0],[52],[54],[61]])
assert.deepEqual(splitWaits([],4),[])
// The wait grid can be smaller than the worker pool or span several rounds.
// Each wait goes to exactly one non-empty batch, in increasing order.
for (let workers=2;workers<=12;workers++) {
    for (const size of [1,workers-1,workers,2*workers+1]) {
        const grid=Array.from({length:size},(_,i)=>i)
        const groups=splitWaits(grid,workers)
        assert.equal(groups.length,Math.min(size,workers))
        groups.forEach((g,i)=>assert.deepEqual(g,grid.filter(w=>w%workers===i)))
    }
}
// The coordinator and the farm pool must each price their own waits once.
async function checkBatches(){
    const ref={base:{rate:11}}
    const batches=await priceBatches(waits,3,{original:ref},w=>[w+1],async job=>{
        assert.equal(job.original,ref)
        return {prices:job.waits.map(w=>[w,[w+2]])}
    })
    assert.deepEqual(batches.flatMap(b=>b.prices).sort(([a],[b])=>a-b),
        [[0,[1]],[52,[54]],[54,[56]],[61,[62]]])
    await assert.rejects(priceBatches(waits,2,{},()=>[],async()=>{throw Error('pricing failed')}),/pricing failed/)
}
checkBatches().catch(error=>{console.error(error);process.exitCode=1})
assert.deepEqual(priceWaits(farm,[50,600,1000],40),[0,30])
assert.ok(needsQuote(farm,43,0))
assert.ok(!needsQuote(farm,43,735))
// Opening cubes saves three seconds on paper. Discarding four seconds
// of EX10 bar progress would make the uninterrupted farm faster.
const marginal={goal:1300,preview:()=>[{spent:0,delay:5,remaining:92}]}
assert.equal(nextFarm(farm,marginal).best.reason,'opening')
assert.equal(nextFarm(farm,{...marginal,switchLoss:4}).best.reason,'AOAG')
assert.equal(nextFarm(farm,{...marginal,switchLoss:2}).best.fundedIn,99)
const seen=[]
const threshold=nextFarm(farm,{goal:5000,targets:[310,725,725],preview:wait=>{
    seen.push(wait)
    return [{spent:725,delay:5,remaining:wait===43?20:70},{spent:0,delay:75,remaining:10}]
}})
assert.equal(seen[0],0)
assert.equal(seen.filter(t=>t===43).length,1)
assert.equal(threshold.best.wait,43)
assert.equal(threshold.best.stock,730)
assert.equal(threshold.best.expectedPayout,630)
assert.equal(threshold.best.fundedIn,68)
assert.equal(threshold.finish.wait,470)
assert.equal(threshold.convenient,undefined)
const close=nextFarm(farm,{goal:800,preview:()=>[{spent:0,delay:5,remaining:30}]})
assert.equal(close.secondsSaved,15)
assert.equal(close.convenient,close.finish)
assert.equal(close.best.kind,'reset')

// If a push cannot repay the lost time, keep farming. A reset without
// a purchase still competes through the benefits of the opening itself.
const tie=nextFarm(farm,{goal:800,preview:()=>[{spent:0,delay:35,remaining:15}]})
assert.equal(tie.best.kind,'finish')
const opening=nextFarm(farm,{goal:1200,preview:()=>[{spent:0,delay:5,remaining:15,steps:[]}]})
assert.equal(opening.best.kind,'reset')
assert.deepEqual(opening.best.steps,[])
assert.equal(opening.best.reason,'opening')
assert.equal(nextFarm(farm,{goal:1200,preview:()=>[{spent:0,delay:35,push:true,remaining:9}]}).best.reason,'C15')
const late={...farm,elapsed:61,pending:610,tau:1.04}
const now=nextFarm(late,{goal:50000,preview:()=>[{spent:0,delay:5,remaining:200}]})
assert.equal(now.best.wait,0)
assert.equal(now.best.stock,710)
assert.equal(now.finish.stock,100+payout(late,now.finish.wait))

// Distant farm estimates are discounted only between winning investments.
// A slightly faster finish still beats the option of holding.
const options={goal:20000,targets:[700,1000],preview:wait=>[{spent:wait===40?700:1000,delay:5,remaining:wait===40?1000:800}]}
assert.equal(nextFarm(farm,options).best.wait,40)
assert.equal(nextFarm(farm,{...options,window:Infinity}).best.wait,70)
assert.equal(nextFarm(farm,{goal:10300,preview:()=>[{spent:0,delay:5,remaining:950}]}).best.kind,'reset')

// Opening benefits can justify an early reset even when every purchase
// at that wallet loses to holding. Reuse the same quotes in both modes.
const paidPlan=(spent,remaining)=>({spent,remaining,delay:5,steps:[{craft:'challenge',units:3}]})
const preview=wait=>wait===0
    ?[{spent:0,delay:5,remaining:21},paidPlan(700,22)]
    :[{spent:0,delay:5,remaining:22},paidPlan(725,20)]
const menu={goal:5000,targets:[725],preview}
const both=nextFarm(farm,menu)
assert.equal(both.best.reason,'opening')
assert.equal(both.modes.purchases.wait,43)
assert.equal(both.modes.purchases.requiredPayout,625)
const strict=nextFarm(farm,{...menu,mode:'purchases'})
assert.deepEqual(strict.best,both.modes.purchases)
assert.deepEqual(strict.modes.active,both.best)
assert.ok(strict.options.every(x=>x.kind==='finish'||x.requiredPayout>0))
assert.throws(()=>nextFarm(farm,{...menu,mode:'other'}),/timing/)
// Reject ties, C15 alone, existing stock and a nominal offer which
// loses to opening alone even at a later target.
const hold={spent:0,delay:5,remaining:20}
for(const plans of [
    [hold,paidPlan(700,19)], [{...hold,walletWait:55},{...paidPlan(700,10),walletWait:55}],
    [hold,paidPlan(700,20)], [hold,paidPlan(725,21)], [paidPlan(80,10)],
    [{spent:0,delay:35,push:true,remaining:10}], [paidPlan(0,20)]
]) {
    const x=nextFarm(farm,{...menu,mode:'purchases',preview:()=>plans})
    assert.equal(x.best,x.finish)
    assert.equal(x.best.reason,'AOAG')
}
assert.equal(nextFarm(farm,{goal:350,mode:'purchases',preview:()=>[]}).best.wait,5)

// Before Abyss unlocks there is no final price. Compare equal-duration
// net income and keep the live trigger disarmed for a hold.
const locked={goal:null,incomeHorizon:120,targets:[725],preview:wait=>[
    {spent:0,net:1450},{...paidPlan(725,0),net:wait===43?1700:900}
]}
const earlyIncome=nextFarm(farm,locked)
assert.equal(earlyIncome.finish.net,1400)
assert.equal(earlyIncome.best.wait,43)
assert.equal(earlyIncome.modes.purchases.wait,43)
assert.equal(earlyIncome.best.reason,'purchase')
assert.equal(earlyIncome.best.fundedIn,undefined)
assert.equal(earlyIncome.secondsSaved,undefined)
assert.equal(due(earlyIncome.best,{...farm,pending:1e6}),true)
assert.equal(due(earlyIncome.best,{...farm,elapsed:63,pending:625}),true)
const noDeal=nextFarm(farm,{...locked,preview:()=>[{spent:0,net:1400}]})
assert.equal(noDeal.best.kind,'hold')
assert.equal(due(noDeal.best,{...farm,elapsed:600,pending:1e6}),false)
assert.equal(nextFarm(farm,{...locked,firstRow:()=>({name:'chronos',need:725})}).best.wait,43)
assert.throws(()=>nextFarm(farm,{goal:null,preview:skip}),/reachable/)

// Ordinary post-AOAG runs have an income comparison but no rune target.
// The end of the rolling day must never itself become a reset alarm.
const postDay={compareIncome:true,incomeHorizon:86400}
const bankedNextDay=payout(farm,86400)
const postHold=nextFarm(farm,{...postDay,preview:()=>[{spent:0,net:bankedNextDay}]})
assert.equal(postHold.best.kind,'hold')
assert.equal(postHold.best.reason,'Keep farming')
assert.equal(postHold.finish.goal,undefined)
assert.equal(due(postHold.best,{...farm,pending:1e170}),false)
// Ignore near ties only for cube-only visits. A real purchase, challenge
// or bonus must remain available, even when it wins by a tiny amount.
const tiny={spent:0,net:bankedNextDay*1.0001,delay:5,steps:[]}
const compareOpen=(patch,settings)=>nextFarm(farm,{...postDay,waits:[0],preview:()=>[{...tiny,...patch}],...settings}).best
assert.equal(compareOpen({}).kind,'hold')
assert.equal(nextFarm(farm,{...postDay,waits:[0],preview:()=>[
    {...paidPlan(250,0),net:tiny.net-1},tiny
]}).best.kind,'hold')
assert.equal(compareOpen({push:true}).reason,'C15')
assert.equal(compareOpen({challenges:{targets:[]}}).reason,'challenges')
assert.equal(compareOpen({net:bankedNextDay*1.002}).reason,'opening')
assert.equal(compareOpen({net:bankedNextDay*1.002},{openingReference:{...farm,rate:farm.rate*1.003}}).kind,'hold')
const postBuy=nextFarm(farm,{...postDay,targets:[725],
    preview:wait=>wait===43?[{...paidPlan(725,0),net:bankedNextDay+1}]:[]})
assert.equal(postBuy.best.kind,'reset')
assert.equal(postBuy.best.wait,43)
assert.equal(postBuy.best.goal,undefined)
assert.equal(due(postBuy.best,{...farm,pending:624}),false)
assert.equal(due(postBuy.best,{...farm,pending:625}),true)

// An extreme EX10 Abyss price can put the finish outside safe seconds.
// An unaffordable first row should hold, while a reachable one still signals.
const distant={goal:1e40,compareIncome:true,incomeHorizon:86400}
const held=nextFarm(farm,{...distant,firstRow:()=>({name:'chronos',need:1e35})})
assert.equal(held.best.kind,'hold')
assert.equal(due(held.best,{...farm,pending:1e40}),true)
assert.equal(nextFarm(farm,{...distant,firstRow:()=>({name:'chronos',need:725})}).best.wait,43)

const keys=['chronos','hyperrealism','challenge','abyss','accelerator','acceleratorBoost','multiplier']
const wallet={stock:1e8,forge:Object.fromEntries(keys.map(k=>[k,{
    unit:10,baseCapacity:10,capacity:20,balance:k==='abyss'?20:10,unlocked:true
}]))}
assert.deepEqual(boundaries(wallet),[100,100,100,300,100,100,100])
assert.deepEqual(boundaries(wallet,400),[1000,1000,1000,900,1000,1000,1000])
assert.deepEqual(seen,[0,1,43])
assert.equal(threshold.best.targetStock,725)
assert.equal(threshold.best.reason,'purchase')
assert.equal(threshold.best.requiredPayout,625)
// A 725 order can trigger early or late, regardless of the ETA.
assert.equal(due(threshold.best,{...farm,elapsed:60,pending:625}),true)
assert.equal(due(threshold.best,{...farm,elapsed:5,pending:628}),true)
assert.equal(due(threshold.best,{...farm,elapsed:100,pending:624}),false)
assert.equal(due(threshold.best,{...farm,elapsed:100,stock:101,pending:624}),true)
assert.equal(due(threshold.best,{...farm,elapsed:100,cleared:false,pending:1e6}),false)
assert.equal(due(threshold.best,{...farm,pending:4900}),true)
assert.equal(due(threshold.finish,{...farm,elapsed:100,pending:4899}),false)

// The first unpaid sheet recommendation includes its Orb prefix.
// Other purchase thresholds cannot pull it forward.
const sheet=firstRow=>nextFarm(farm,{goal:5000,targets:[725],firstRow,preview:skip})
const row=sheet(wait=>{
    assert.equal(wait,0)
    return {name:'challenge',need:1500,orbs:2}
})
assert.equal(row.best.wait,120)
assert.equal(row.modes.active,row.modes.purchases)
assert.equal(row.best.requiredPayout,1400)
assert.equal(row.best.purchase,'challenge')
assert.equal(row.best.orbs,2)
assert.equal(sheet(()=>({name:'PU19',q:{spent:480}})).best.wait,18)
const paid=[{name:'PU17',q:{spent:0}},{name:'chronos',q:{spent:80}}]
assert.equal(nextSheetOrder(paid,100),undefined)
const prefix=sheet(()=>nextSheetOrder([...paid,{name:'PU19',need:945}],100))
assert.deepEqual(prefix.best.rows,['PU17','chronos','PU19'])
assert.equal(prefix.best.targetStock,1025)
assert.equal(prefix.best.requiredPayout,925)
assert.equal(prefix.best.wait,73)
assert.equal(nextSheetOrder([...paid,{name:'challenge',q:{spent:110}}],100).q.spent,110)
assert.equal(sheet(()=>({name:'chronos',need:5001})).best.kind,'finish')
assert.equal(sheet(()=>undefined).best.kind,'finish')
assert.equal(sheet(()=>({name:'challenge',q:{spent:90}})).best.reason,'AOAG')
assert.equal(nextFarm(farm,{goal:350,firstRow:()=>undefined}).best.wait,5)

// Do not price early purchases using later openings, or pay for a
// more expensive order with a payout that the player cannot yet claim.
const invalid=nextFarm(farm,{goal:5000,targets:[725],preview:wait=>[
    {spent:wait===40?701:700,delay:5,remaining:10}
]})
assert.equal(invalid.best.kind,'finish')

// The effective payback window shrinks as the next major upgrade
// approaches. Its bank target remains distinct from the final rune.
const {nextMilestone,remainingBill,netAt}=require('../planning-horizon.cjs')
// A 24-second checkpoint window can expire well before the target.
// The first bonus bank settles exactly on the horizon. Keep that one.
{
    const active={...farm,bonus:{origin:0,windows:[
        {at:0,factor:1,rate:1,offset:0,bells:2},
        {at:34,factor:.9,rate:1,offset:0,bells:1},
        {at:35,factor:.8,rate:1,offset:0,bells:0}]}}
    // A second expiry cue one second later would leave only 14s to
    // catch both. A purchase first funded then remains a distinct quote.
    assert.deepEqual(priceWaits(active,[600],80),[0,19,30])
    const horizon=24,recovery=5,targets=[500,600]
    const all=priceWaits(active,targets,80)
    const waits=priceWaits(active,targets,80,horizon-recovery)
    assert.deepEqual(all,[0,19,20,30])
    assert.deepEqual(waits,[0,19])
    assert.deepEqual(priceWaits(active,targets,80,-1),[])
    const preview=wait=>{
        const net=netAt({...farm,at:wait+recovery,elapsed:5,pending:300,rate:1,
            actions:[{payout:payout(active,wait)}]},horizon)
        return net==null?[]:[{delay:recovery,spent:0,net,steps:[]}]
    }
    const terms={goal:5000,compareIncome:true,incomeHorizon:horizon,
        milestone:{wait:80,stock:1100,horizon},preview}
    const result=nextFarm(active,{...terms,waits})
    assert.equal(result.best.wait,19)
    assert.deepEqual(result,nextFarm(active,{...terms,waits:all}))
}
const levels=Array(21).fill(0)
const model={levels,goal:100000,limit:86400,forge:{unlocked:true,balance:2,unit:10,capacity:128},
    price:(id,n)=>n===0?112:null,units:(f,amount)=>amount-f.balance,
    rate:ls=>ls[15]?5:1}
const omega=nextMilestone(farm,model)
assert.deepEqual(omega,{id:15,level:1,stock:1100,wait:80,gain:5,horizon:100})
// The milestone payout is banked outside the grid. Test a later
// comparison as well, where a real order can fund the extra challenges.
const omegaCost=remainingBill(omega,0,model.forge,model.price,model.units)
assert.equal(omegaCost,omega.stock)
const omegaGrid=deadline=>priceWaits(farm,[1080,1100,1120],deadline)
assert.equal(omegaOutOfReach(farm,omegaGrid(omega.wait),omegaCost),true)
assert.equal(omegaOutOfReach(farm,omegaGrid(omega.wait+1),omegaCost),false)
assert.equal(omegaOutOfReach(farm,omegaGrid(omega.wait),remainingBill(omega,0,
    {...model.forge,balance:model.forge.balance+2},model.price,model.units)),false)
assert.equal(nextMilestone({...farm,pending:600},model).horizon,50)
assert.equal(nextMilestone({...farm,stock:1100},model),undefined)
assert.equal(nextMilestone(farm,{...model,goal:900}),undefined)
assert.equal(nextMilestone(farm,{...model,forge:{unlocked:false}}),undefined)
assert.equal(nextMilestone(farm,{...model,rate:()=>1.01}),undefined)
assert.equal(nextMilestone(farm,{...model,limit:60}),undefined)
const group={...model,levels:levels.map((_,i)=>+(i===15)),
    price:(id,n)=>n===2?null:id===17?30:20,rate:ls=>1+.6*(ls[17]+ls[19])}
// EX2 can target a later group with no Omega. The ordinary horizon is unchanged.
const capped={...group,levels,rate:ls=>(ls[15] ? .505 : 1)*(1+.6*(ls[17]+ls[19]))}
assert.equal(nextMilestone(farm,capped),undefined)
assert.equal(nextMilestone(farm,{...capped,oneChallengeCap:true}).id,19)
assert.equal(nextMilestone(farm,{...model,oneChallengeCap:true}).id,15)
assert.equal(nextMilestone(farm,group).id,19)
assert.equal(nextMilestone(farm,group).stock,380)
assert.equal(nextMilestone(farm,{...group,price:()=>null}),undefined)
assert.equal(nextMilestone(farm,{...group,forge:{...model.forge,balance:28}}).stock,120)
// Buying the first of a block of upgrades reduces the next bill.
// The wallet and the timing control should charge only unrelated spend.
const block=nextMilestone(farm,group)
const bill=(owned,forge)=>remainingBill(block,owned,forge,group.price,group.units)
assert.equal(bill(0,group.forge),block.stock)
assert.equal(bill(1,{...group.forge,balance:0}),200)
assert.equal(bill(0,{...group.forge,balance:12}),280)
assert.equal(bill(2,{...group.forge,balance:0}),0)
assert.equal(remainingBill(block,0,group.forge,group.price,(f,n)=>n+30-f.balance),680)
const earlier={...farm,at:0,elapsed:0,pending:0,actions:[{payout:200},{spent:200}]}
const partial={...earlier,actions:[{spent:180}]}
assert.equal(netAt(partial,90,block.stock-bill(1,{...group.forge,balance:0})),900)
assert.equal(netAt(partial,90),720)
const prices={goal:model.goal,milestone:omega,compareIncome:true,incomeHorizon:omega.horizon}
for (const rate of [11,14]) {
    const buy={...earlier,rate}
    const net=netAt(buy,omega.horizon)
    const hold=netAt({...earlier,actions:[{payout:200}]},omega.horizon)
    const pick=nextFarm(farm,{...prices,preview:()=>[{spent:200,net,steps:[{orbs:1}]},{spent:0,net:hold}]})
    assert.equal(pick.best.targetStock,net>hold?200:1100)
    assert.equal(pick.modes.purchases.targetStock,pick.best.targetStock)
    assert.equal(pick.finish.targetStock,model.goal)
    assert.equal(due(pick.best,farm),net>hold)
    assert.equal(netAt({...buy,rebuild:5,at:96},omega.horizon),undefined)
}
const funded=nextMilestone({...farm,pending:1000},model)
assert.equal(funded.wait,0)
assert.equal(nextFarm({...farm,pending:1000},{...prices,milestone:funded,incomeHorizon:funded.horizon,preview:skip}).best.wait,0)

// In an ordinary preview Omega already covered by the payout belongs in
// the purchase menu. It must not produce a one-second comparison window.
const {checkpointMilestone}=require('../rollout-checkpoints.cjs')
assert.equal(checkpointMilestone({...farm,pending:1000},model),undefined)
assert.equal(checkpointMilestone({...farm,stock:1100,pending:0,cleared:false},model),undefined)

// The payout can pay for a doubling in either line. Measure the next
// improvement independently in each line and keep the cheaper target.
const pair={...group,price:(id,n)=>n<2?(id===17?30:20):null,
    rate:ls=>10*2**(ls[17]+ls[19]),settlement:5}
const unused=()=>assert.fail('Unnecessary checkpoint projection')
const checkpointCaps=pair.levels.slice()
checkpointCaps[17]=20
checkpointCaps[19]=50
assert.equal(checkpointMilestone(farm,{...pair,levels:checkpointCaps,rate:unused}),undefined)
assert.equal(checkpointMilestone(farm,{...pair,goal:300,rate:unused}),undefined)
const predictedCheckpoint=checkpointMilestone(farm,pair)
assert.deepEqual(predictedCheckpoint,{id:19,level:2,affordable:1,stock:380,gain:2,wait:8,fundedIn:4,horizon:13})
const banked={...farm,stock:300,pending:0,cleared:false,elapsed:0,rebuild:1}
assert.deepEqual(checkpointMilestone(banked,pair),{...predictedCheckpoint,horizon:8})
assert.equal(checkpointMilestone({...farm,pending:480},pair),undefined)
assert.equal(checkpointMilestone(farm,{...pair,goal:380}),undefined)
assert.equal(checkpointMilestone(farm,{...pair,limit:8}),undefined)
assert.equal(checkpointMilestone(farm,{...pair,limit:9}).horizon,9)
console.log('Adaptive payback, live Omega and grouped P4 prices, hold and buy decisions passed.')

console.log('Both timing modes, locked Abyss, purchase targets, live payouts and seven forge boundaries passed.')
