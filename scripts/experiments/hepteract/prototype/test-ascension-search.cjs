const assert=require('node:assert/strict')
const {incomeAtDeadline,minimum,payout,when,settle,search,timings}=require('../ascension-search.cjs')
const current={rate:10,tau:1,elapsed:50,stock:100,pending:500,cleared:true,at:0,level:33,actions:[]}
assert.equal(minimum(current),0)
assert.throws(()=>settle({...current,rebuild:10},9),/Premature/)
assert.equal(when(current,600),0)
assert.equal(when(current,600,true),0)
assert.equal(when(current,650,true),5)
assert.equal(when({...current,cleared:false,rebuild:10},650,true),10)
assert.equal(when(current,700.5),11)
assert.equal(when(current,900),30)
assert.equal(settle(current,10).stock,700)
assert.equal(settle(current,5,true).stock,650)
assert.equal(current.stock,100)
assert.equal(current.actions.length,0)
assert.ok(timings(current,[900,900],100).includes(30))
assert.equal(timings(current,[900,900],100).filter(x=>x===30).length,1)
assert.ok(!timings(current,[900],30).includes(30))
assert.equal(minimum({...current,elapsed:90,rebuild:60}),60)
const fresh={...current,tau:1.01,rate:1e9,elapsed:0,pending:0}
assert.ok(Math.abs(payout(fresh,300)/(5*payout(fresh,60))-5**.01)<1e-9)
const afterPush={...fresh,at:30,rebuild:60}
assert.equal(incomeAtDeadline(afterPush,90),payout(fresh,60))
assert.equal(incomeAtDeadline({...afterPush,at:30.025},90),null)
assert.equal(incomeAtDeadline({...afterPush,at:14.5},90),payout(fresh,75.5))
assert.equal(incomeAtDeadline({...afterPush,at:14.5},300),payout(fresh,285.5))
const growing={...fresh,growth:1.04}
for (const elapsed of [0,90,218,300]) {
    const saved={...growing,elapsed,pending:payout(growing,elapsed)}
    for (const wait of [60,120,219,300]) {
        const due=saved.stock+payout(saved,wait)
        assert.equal(when(saved,due),wait)
        assert.equal(when(saved,due+1),wait+1)
        assert.ok(Math.abs(payout(saved,wait)-payout(growing,elapsed+wait))<=2)
    }
}
const tau={...current,tau:1.01}
assert.equal(payout(tau,0),500)
for (const seconds of [11,60,3600,86400]) {
    const n=payout(tau,seconds)
    assert.equal(when(tau,n+tau.stock),seconds)
    assert.ok(n>500+seconds*10)
}

// A rounded inverse can land one second late. A fractional shortfall
// still needs a whole payout, even after an event has expired.
{
    const paid={...current,stock:0,rate:4281874404964.899,tau:1.01,pending:29101137714017,elapsed:5}
    const amount=64529288375794
    assert.ok(payout(paid,5)<amount && payout(paid,6)>=amount)
    assert.equal(when(paid,amount),6)
    assert.equal(when({...paid,rebuild:7},amount),7)
    const late={...current,stock:0,rate:1e10,pending:2.6e12,elapsed:260,growth:1.2}
    assert.equal(when(late,2.672e12),6)
    const edge=(at,factor)=>({windows:[{at:0,rate:1,factor:1,offset:0},{at,rate:1,factor,offset:0}]})
    const slow={...current,rate:.125,stock:0,pending:0}
    assert.equal(when(slow,.5),8)
    assert.equal(when({...slow,bonus:edge(1,.5)},.5),16)
    // The final legal second before an expiry can hit the actual cap.
    const cap={...slow,rate:1e299}
    assert.equal(when({...cap,bonus:edge(10.001,.25)},1e300),10)
    assert.equal(when({...cap,bonus:edge(10,.25)},1e300),40)
    assert.equal(when({...cap,stock:5e299},1.1e300),Infinity)
    const cliff={...cap,at:28.7,rate:1.25e299,bonus:edge(37.7,.25)}
    assert.equal(when(cliff,1e300),8)
    assert.equal(when({...cliff,rebuild:9},1e300),32)
    const held={...cliff,s:{overfluxPowder:0,overfluxOrbs:1}}
    assert.equal(require('../daily-powder.cjs').dailyHold(held,{delay:37.7,horizon:60,perOrb:1}).rebuild,9)
}

// An immediately profitable 700 purchase loses to waiting 20 seconds longer
// to buy a stronger 900 upgrade. Give neither branch the old payout twice.
function finish(r) {
    const wait=200-r.at
    if (wait<minimum(r)) return
    const end=settle(r,wait)
    return {loss:-end.stock,actions:end.actions,limit:wait-60}
}
const model={finish,thresholds:()=>[700,900],expand(run,reset) {
    if (run.actions.length) return []
    return [700,900].filter(cost=>cost<=reset.stock).map(cost=>({
        ...reset,stock:reset.stock-cost,pending:0,elapsed:0,cleared:false,level:33,
        rate:cost===700?16:25,actions:[...reset.actions,{action:'buy',steps:[{craft:'chronos'}],spent:cost}]
    }))
}}
const result=search([current],model)
assert.equal(result.best.actions[0].at,30)
const fixedFirst=search([{...current,initialRun:true}],model,{firstWait:10,depth:1})
assert.equal(fixedFirst.best.actions[0].at,10)
assert.equal(fixedFirst.best.actions[1].spent,700)
assert.equal(fixedFirst.fewer.actions[0].at,200)
assert.equal(result.best.actions[1].spent,900)
assert.equal(-result.best.loss,4250)
assert.equal(result.later.actions[0].at,200)
assert.equal(-result.later.loss,2600)
const rejected=search([current],{...model,verify:r=>r.actions[1]?.spent===900?undefined:r})
assert.equal(rejected.best.actions[1].spent,700)
const keep=search([{...current,rate:30}],model)
assert.equal(keep.best.actions.length,1)
assert.equal(keep.best.actions[0].at,200)
// A second purchase can reverse the one-step ranking.
const chain={...model,thresholds:()=>[700,900,950],expand(run,reset) {
    if (!run.actions.length) return model.expand(run,reset)
    if (run.actions[1].spent!==700 || run.actions.length>2 || reset.stock<950) return []
    return [{...reset,level:33,pending:0,elapsed:0,stock:reset.stock-950,rate:60,
        actions:[...reset.actions,{action:'buy',steps:[{craft:'challenge'}],spent:950}]}]
}}
const second=search([current],chain,{depth:2})
assert.equal(second.best.actions[1].spent,700)
assert.equal(second.best.actions[2].stock,960)
assert.equal(second.best.actions[3].spent,950)
assert.equal(-second.best.loss,7810)
const {breakEvenCost,greedyPlans}=require('../purchase-seeds.cjs')
assert.equal(breakEvenCost(100,1.25),500)
assert.equal(breakEvenCost(1,1),Infinity)
assert.equal(breakEvenCost(1,.9),Infinity)
assert.equal(breakEvenCost(0,2),0)
const forge={balance:0,expansions:0,capacity:10,baseCapacity:10,unit:1,unlocked:true}
const wallet={stock:30,forge:{chronos:forge,challenge:forge}}
// A full Abyss budget may leave a remainder smaller than one Abyss
// unit. Reusing that remainder for Chronos double-books the same cash.
{
    const stock=1.822416833748447e26
    const unit=9.21181464968961e11
    const large={stock,forge:{abyss:{...forge,unit,capacity:1e16},chronos:{...forge,unit:1e4,capacity:1e12}}}
    const price=({spend,upgrades})=>{
        if (upgrades.length) throw Error('Unavailable PU')
        assert.ok((spend.abyss??0)+(spend.chronos??0)<=stock,'the complete greedy plan must fit')
        const paid=Math.floor((spend.abyss??0)/unit)*unit
        return {spent:paid,remaining:stock-paid,spentByType:{abyss:paid},
            entry:{hepteracts:{abyss:{BAL:paid/unit,TIMES_CAP_EXTENDED:0},chronos:{BAL:0,TIMES_CAP_EXTENDED:0}}}}
    }
    const rows=[...greedyPlans(large,price,q=>q.spent?2:1,1,()=>0,/Unavailable/)]
    assert.equal(rows.length,1)
    assert.equal(rows[0].spend.abyss,stock)
}
function quote({spend={},upgrades=[]}) {
    if(upgrades.length) throw Error('Unavailable PU')
    const spent=Object.values(spend).reduce((a,b)=>a+b,0)
    assert.ok(spent<=wallet.stock)
    const hepteracts={}
    for (const k in wallet.forge) {
        const amount=Math.round(spend[k]||0)
        hepteracts[k]={BAL:amount>10?amount-10:amount,TIMES_CAP_EXTENDED:+(amount>10)}
    }
    return {entry:{hepteracts},spent,spentByType:spend,remaining:wallet.stock-spent}
}
// With one strong first level and diminishing returns, reranking must
// switch forges even while one more expansion remains affordable.
const plans=[...greedyPlans(wallet,quote,q=>1+Number(q.entry.hepteracts.chronos.BAL>0)
    +q.entry.hepteracts.challenge.BAL/100,1,()=>0,/Unavailable/)]
assert.equal(plans.length,2)
assert.deepEqual(Object.keys(plans[0].spend),['chronos'])
assert.deepEqual(Object.keys(plans[1].spend),['chronos','challenge'])
// Additional candidates cannot evict the earlier optimum, even with width 1.
const seeded=search([current],{...chain,expand(run,reset) {
    const normal=chain.expand(run,reset)
    if(run.actions.length) return normal
    return [...normal.filter(r=>r.actions[1].spent===700),{...reset,actions:[...reset.actions,{action:'buy',seed:'distribution',steps:[],spent:1}],
        level:33,stock:reset.stock-1,elapsed:0,pending:0,rate:24}]
}},{depth:2,width:1})
assert.equal(seeded.comparisons.original,0)
assert.ok(seeded.comparisons.distribution>0)
assert.ok(seeded.fewer.actions.length<seeded.best.actions.length)
// An independently estimated allocation may take the lead, but must
// consume the same investment ascension as the existing menu.
const refined=depth=>search([current],{...chain,refine() {
    const row=chain.expand(current,settle(current,10))[0]
    row.actions[1].seed='marginal'
    return {starts:[{...row,rate:20}],used:1}
}},{depth})
assert.equal(refined(1).best.actions[1].spent,900)
assert.equal(refined(2).comparisons.marginal,0)
assert.ok(refined(2).comparisons.original>0)

const {optimiseDistribution,describeDistribution,combineQuotes}=require('../marginal-distribution.cjs')
const meter={...forge,capacity:128,baseCapacity:128}
const budget={stock:64,forge:{chronos:meter,challenge:meter,abyss:meter,locked:{...meter,unlocked:false}}}
const priced=({spend})=>{
    assert.equal(spend.locked,undefined)
    assert.ok(Object.values(spend).every(n=>Number.isFinite(n) && n>=0))
    assert.ok(Object.values(spend).reduce((a,b)=>a+b,0)<=budget.stock)
    const steps=[],spentByType={},hepteracts={}
    let remaining=budget.stock
    for (const k of Object.keys(budget.forge)) {
        const n=Math.min(Math.floor(spend[k]||0),k==='chronos'?40:64)
        if (n) {
            steps.push({craft:k,units:n})
            spentByType[k]=n
            remaining-=n
        }
        hepteracts[k]={BAL:n+(k==='abyss'?8:0)}
    }
    return {steps,spentByType,remaining,spent:64-remaining,entry:{hepteracts}}
}
// Compare against every integer allocation. Chronos is material-limited,
// Challenge and Abyss only pay together, and old balances are not refundable.
const utility=({chronos:c=0,challenge:h=0,abyss:a=0})=>1+10*c+Math.min(h,2*a)
let optimum=0
for(let c=0;c<=40;c++) for(let h=0;h<=64-c;h++) for(let a=0;a<=64-c-h;a++)
    optimum=Math.max(optimum,utility({chronos:c,challenge:h,abyss:a}))
const allocation=optimiseDistribution(budget,priced,q=>({rate:utility(q.spentByType)}))
assert.equal(allocation.best.rate,optimum)
const full=optimiseDistribution(budget,priced,q=>({rate:utility(q.spentByType)}),()=>false)
assert.deepEqual(full,allocation)
const initialOnly=optimiseDistribution(budget,priced,q=>({rate:utility(q.spentByType)}),()=>true)
assert.ok(initialOnly.screened && initialOnly.samples.length<allocation.samples.length)
assert.ok(initialOnly.samples.some(r=>Object.keys(r.q.spentByType).length===3))
assert.equal(initialOnly.hold.q.spent,0)
const details=describeDistribution(budget,allocation.best,1)
assert.equal(details.budgetShare.abyss,8/64)
assert.equal(details.balanceShare.abyss,16/72)
assert.equal(details.balanceShare.locked,undefined)
assert.equal(optimiseDistribution(budget,priced,()=>({rate:1})).best.q.spent,0)
const threshold=optimiseDistribution(budget,priced,q=>({rate:(q.spentByType.challenge||0)
    + (q.spentByType.abyss>=13?100:0)}))
assert.equal(threshold.best.rate,151)
// The upgrade and the extra craft both use Abyss. The player paid once
// for each, and remaining resources are those of the second quote.
const prefix={spent:8,remaining:56,spentByType:{abyss:8},cubes:{wowCubes:100},
    steps:[{craft:'abyss',units:8},{upgrade:17}]}
const extra={spent:10,remaining:46,spentByType:{abyss:3,chronos:7},cubes:{wowCubes:70},
    steps:[{craft:'abyss',units:3},{craft:'chronos',units:7}]}
assert.deepEqual(combineQuotes(prefix,extra),{...extra,spent:18,spentByType:{abyss:11,chronos:7},
    steps:[...prefix.steps,...extra.steps]})
assert.equal(prefix.spentByType.abyss,8)
const {orbOrder,withOrbs,distributorQuote,orbAlternatives}=require('../orb-purchases.cjs')
const {example}=require('../purchase-seeds.cjs')
assert.deepEqual(example,{chronos:80,hyperrealism:4,challenge:20,abyss:4,
    accelerator:4,acceleratorBoost:4,multiplier:4})
assert.equal(orbOrder(249999,100).orbs,0)
assert.equal(orbOrder(250000,100).orbs,1)
assert.throws(()=>orbOrder(1e6,101))
const orbWallet={stock:1e7,forge:{chronos:meter,challenge:meter,abyss:meter}}
const orbQuote=({spend})=>{
    const spent=spend.chronos??0
    return {entry:{overfluxPowder:20,overfluxOrbs:100},remaining:1e7-spent,spent,
        spentByType:spend,steps:spent?[{craft:'chronos',units:spent}]:[]}
}
// A 3% budget buys one whole Orb. The unused 50k goes back to the forges.
const community=distributorQuote(orbWallet,({hepteracts,types})=>{
    assert.equal(hepteracts,9750000)
    assert.deepEqual(types.map(t=>t.ratio),[80,20,4])
    return {targets:[{key:'chronos',units:hepteracts}]}
},orbQuote,.125)
assert.equal(community.entry.overfluxPowder,20.125)
assert.equal(community.entry.overfluxOrbs,101)
assert.equal(community.remaining,0)
assert.equal(community.spent,1e7)
assert.equal(community.steps[0].orbs,1)
const fixed=orbQuote({spend:{chronos:9e6}})
const sample={q:fixed,rate:2}
const proposals={best:sample,hold:{q:orbQuote({spend:{}})},samples:[sample]}
assert.deepEqual([...orbAlternatives(orbWallet,orbQuote,proposals,0)],[])
const offers=[...orbAlternatives(orbWallet,orbQuote,proposals,.12)]
const earlyOrbs=[...orbAlternatives(orbWallet,orbQuote,proposals,.12,true)]
assert.ok(earlyOrbs.length<offers.length)
assert.ok(earlyOrbs.some(q=>q.steps[0].orbs===40 && !q.spentByType.chronos))
assert.ok(earlyOrbs.some(q=>q.steps[0].orbs===4 && q.spentByType.chronos===9e6))
assert.ok(earlyOrbs.every(q=>offers.some(other=>JSON.stringify(other)===JSON.stringify(q))))
assert.ok(offers.some(q=>q.steps[0].orbs===4 && q.remaining===0 && q.spentByType.chronos===9e6))
assert.ok(offers.every(q=>q.remaining>=0 && Math.abs(q.spent+q.remaining-1e7)<1e-6))
assert.equal(fixed.entry.overfluxPowder,20)
assert.throws(()=>withOrbs(fixed,orbOrder(1e7,50),.12))
{
    const {surplusOrbs}=require('../orb-purchases.cjs')
    // A near-total Orb allocation can leave less than a quoted forge
    // because subtraction rounds at the scale of the opening wallet.
    const bank=2.6724506753381664e39
    for (const spent of [3.4652786476372e24,2.0043380065036247e34,1e15,1e21,1e28,1e38,bank]) {
        const q={...fixed,spent,remaining:bank-spent}
        const before=orbOrder(q.remaining,100)
        const order=surplusOrbs(bank,q)
        assert.ok(order.stock>=spent && order.orbs<=before.orbs && Number.isInteger(order.orbs))
        assert.ok(before.spent-order.spent<=4*Number.EPSILON*bank)
        assert.ok(withOrbs(q,order,.12).spent<=bank)
    }
    assert.deepEqual(surplusOrbs(1e7,{spent:9e6,remaining:1e6}),orbOrder(1e7,10))
    assert.deepEqual(surplusOrbs(1e7,{spent:9e6,remaining:1250000}),orbOrder(1e7,10))
}
const {blessingAlternatives}=require('../orb-purchases.cjs')
const mixed=({spend})=>({...orbQuote({spend}),spent:spend.chronos+spend.hyperrealism,
    steps:Object.entries(spend).map(([craft,units])=>({craft,units}))})
const anchor=withOrbs(fixed,orbOrder(1e7,10),.12)
const delayed=[...blessingAlternatives({stock:1e7,forge:{hyperrealism:meter}},mixed,anchor,.12)]
assert.ok(delayed.some(q=>q.spentByType.hyperrealism===90000))
assert.ok(delayed.every(q=>q.steps[0].orbs===4 && q.remaining>=0 && Math.abs(q.spent-1e7)<1e-6))
assert.deepEqual(anchor.spentByType,{chronos:9e6})
// Compare daily Orb counts against every affordable integer, including
// the kink at 10k Powder and the cases where zero or all Orbs are best.
{
    const {priceConversion,dailyProjection,finalOpportunity,dailyRecheck,dailyHold,reachesAfterConversion}=require('../daily-powder.cjs')
    const last={hsLastAscension:123,hsDailySeconds:500}
    assert.ok(finalOpportunity(last,Infinity,0,false))
    assert.ok(finalOpportunity({...last,hsDailySeconds:25*3600},Infinity,0,false))
    for (const change of [{hsLastAscension:undefined},{hsDailySeconds:30},{hsDailySeconds:NaN},
        {hsDailySeconds:25*3600+1},{autoWarpCheck:true}])
        assert.equal(finalOpportunity({...last,...change},Infinity,0,false),false)
    assert.equal(finalOpportunity(last,499,0,false),false)
    assert.equal(finalOpportunity(last,Infinity,.01,false),false)
    assert.equal(finalOpportunity(last,Infinity,0,true),false)
    const {orbCost}=require('../orb-purchases.cjs')
    const multiplier=p=>p<=10000?1+p/10000:1+Math.log10(p)**2/16
    const stock=100*orbCost+19
    for (const tau of [1,1.1,1.3]) for (const held of [0,3,2000]) {
        for (const perOrb of [.2,10,1000,100000]) for (const powder of [0,9999,10000,1e9]) {
            for (const gross of [1e4,5e6,1e9,1e11]) {
                const quote=priceConversion({tau,held,powder,perOrb,gross,stock})
                const net=n=>gross*(multiplier(powder+(held+n)*perOrb)/multiplier(powder))**tau-n*orbCost
                assert.ok(Number.isInteger(quote.orbs) && quote.orbs>=0 && quote.orbs<=100)
                assert.equal(quote.net,net(quote.orbs))
                for (let n=0;n<=100;n++) assert.ok(net(n)-quote.net<Math.max(1e-4,1e-12*quote.net))
            }
        }
    }
    const buy={action:'buy',steps:[{craft:'chronos',units:3}],spent:6,remaining:stock}
    const run={s:{overfluxPowder:250,overfluxOrbs:3,wowAbyssals:stock},at:0,stock,actions:[buy],
        pending:0,rate:100000,tau:1,rebuild:1,elapsed:0}
    const config={horizon:86400,delay:500,perOrb:1000,goal:stock+payout(run,1000)}
    const projected=dailyProjection(run,config)
    assert.equal(projected.actions[0].dailyOrbs,true)
    assert.equal(run.actions[0].dailyOrbs,undefined)
    const n=projected.actions[0].steps[1].orbs
    const funded=k=>payout(run,500)*multiplier(250+(3+k)*1000)/multiplier(250)-k*orbCost>=config.goal-stock
    assert.ok(n>0 && funded(n) && !funded(n-1))
    assert.equal(projected.s.overfluxPowder,250)
    assert.equal(projected.dailyPowder,250+(3+n)*1000)
    assert.equal(dailyRecheck({...projected,rate:run.rate*2}).rate,projected.rate*2)
    assert.equal(dailyRecheck(run),run)
    const held=dailyHold(run,config)
    assert.equal(held.dailyPowder,3250)
    const paid=(candidate,seconds)=>{
        assert.ok(seconds>=config.delay && candidate.stock+payout(candidate,seconds)>=config.goal)
        return {actions:[{action:'buy'}]}
    }
    const edge={...config,horizon:when(held,config.goal)}
    assert.ok(edge.horizon<when(run,config.goal))
    assert.equal(reachesAfterConversion(run,edge,config.goal,paid),true)
    assert.equal(reachesAfterConversion(run,edge,config.goal,()=>({blocked:'Missing cubes'})),false)
    assert.equal(reachesAfterConversion(run,{...edge,horizon:edge.horizon-1},config.goal,assert.fail),false)
    assert.equal(reachesAfterConversion(run,{...edge,perOrb:0},config.goal,assert.fail),false)
    assert.equal(reachesAfterConversion(run,{...edge,delay:edge.horizon},config.goal,assert.fail),false)
    assert.equal(run.dailyPowder,undefined)
    assert.equal(when(projected,config.goal),500)
    assert.equal(projected.actions[0].remaining,stock-n*orbCost)
    assert.equal(projected.actions[0].spent,6+n*orbCost)
    assert.equal(run.s.overfluxOrbs,3)
    assert.equal(buy.steps.length,1)
    for (const bounds of [{delay:1},{horizon:499},{goal:stock+payout(run,500)}])
        assert.equal(dailyProjection(run,{...config,...bounds}),run)
    assert.equal(dailyProjection({...run,s:{...run.s,overfluxOrbs:2000}},config).stock,stock)
    // A long push starts after the order. The deadline protects the
    // payment, not the end of the optional challenge sequence.
    const afterVisit={...run,at:600,actions:[{...buy,at:10},{action:'challenges',at:10,seconds:590}]}
    const crossed=dailyProjection(afterVisit,config)
    assert.equal(crossed.actions[0].dailyOrbs,true)
    const paidOrbs=crossed.actions[0].steps.at(-1).orbs
    assert.ok(paidOrbs>0)
    assert.equal(crossed.dailyPowder,250+(3+paidOrbs)*1000)
    assert.equal(crossed.rebuild,run.rebuild)
    assert.equal(crossed.actions[1],afterVisit.actions[1])
    assert.equal(crossed.actions[0].at,10)
    assert.equal(afterVisit.actions[0].steps.length,1)
    assert.equal(dailyProjection(afterVisit,{...config,delay:40}),afterVisit)
    assert.equal(dailyProjection(afterVisit,{...config,horizon:600}),afterVisit)
    assert.equal(dailyProjection({...afterVisit,at:450},config).rebuild,50)
    assert.equal(dailyProjection({...afterVisit,at:500},config).rebuild,run.rebuild)
    const waiting={...afterVisit,actions:[{action:'ascend',at:6},afterVisit.actions[1]]}
    const onlyOrbs=dailyProjection(waiting,config)
    assert.deepEqual(onlyOrbs.actions.map(a=>a.action),['ascend','buy','challenges'])
    assert.equal(onlyOrbs.actions[1].at,10)
    assert.deepEqual(onlyOrbs.actions[1].steps,[{orbs:paidOrbs}])
    assert.equal(onlyOrbs.dailyPowder,crossed.dailyPowder)
    assert.equal(dailyProjection(waiting,{...config,delay:40}),waiting)
    const owned={...waiting,s:{...run.s,overfluxOrbs:2000}}
    const convert=dailyProjection(owned,config)
    assert.equal(convert.dailyPowder,250+2000*1000)
    assert.equal(convert.actions,owned.actions)
    // A completed C15 improves the conversion of both held and paid Orbs.
    // A simultaneous exit and a push crossing midnight keep the original price.
    const pushed={...run,exit:true,s:{...run.s,challenge15Exponent:7e15},
        actions:[{...buy,at:0},{action:'push',at:0,seconds:30}],at:30}
    const updated=dailyProjection(pushed,{...config,conversion:s=>{
        assert.equal(s,pushed.s)
        return 1100
    }})
    assert.ok(updated.s.overfluxOrbs>3)
    assert.equal(updated.dailyPowder,250+updated.s.overfluxOrbs*1100)
    for (const at of [499,500,501]) {
        const branch={...pushed,at,actions:[pushed.actions[0],{action:'push',at:0,seconds:at}]}
        const before=at<config.delay
        const quote=dailyProjection(branch,{...config,conversion:before?()=>1100:assert.fail})
        assert.equal(quote.dailyPowder,250+quote.s.overfluxOrbs*(before?1100:1000))
    }
    assert.equal(dailyProjection({...owned,at:30},{...config,conversion:assert.fail}).dailyPowder,convert.dailyPowder)
}
// Ten bells and CU58 expire between midnight and the end of the quote.
// The cheapest order funding the later crossing can miss an earlier one.
{
    const {dailyProjection,dailyHold,dailyRecheck}=require('../daily-powder.cjs')
    const {powderPrices}=require('../bonus-clock.cjs')
    const bonus={windows:[{at:0,factor:1,rate:1,offset:0,powder:1},
        {at:100,factor:1/(1.95*1.25),rate:1,offset:0,powder:.5}]}
    const stock=1e10
    const run={s:{overfluxPowder:0,overfluxOrbs:0,wowAbyssals:stock},at:0,stock,actions:[],
        pending:0,rate:3e8,tau:1,rebuild:1,elapsed:0,bonus}
    const day={delay:60,horizon:86400,perOrb:.1,goal:4.153e10}
    const result=dailyProjection(run,day)
    assert.equal(when(result,day.goal),99)
    assert.ok(result.stock+payout(result,99)>=day.goal)
    assert.ok(result.stock+payout(result,100)<day.goal)
    assert.equal(when(dailyProjection(run,{...day,horizon:120}),day.goal),99)
    // Another paid branch can finish before midnight, then fall below its goal.
    const earlier={...day,delay:120,goal:stock+payout(run,99)}
    assert.equal(dailyProjection(run,earlier),run)
    const held=dailyHold({...run,s:{...run.s,overfluxOrbs:40000}},day)
    assert.equal(when(held,day.goal+stock),99)
    assert.equal(when(dailyRecheck({...held,rate:run.rate}),day.goal+stock),99)
    const instant=powderPrices(bonus,s=>s.base)
    const wallet={base:2}
    const before={...wallet,...instant.at(99.5)}
    const after={...before,...instant.at(100)}
    assert.equal(instant.perOrb(wallet),2)
    assert.equal(instant.perOrb(before),2)
    assert.equal(instant.perOrb(after),1)
    assert.equal(instant.perOrb({...after,base:4}),2)
    assert.equal(instant.perOrb({...after,...instant.at(105)}),1)
    assert.equal(powderPrices(undefined,s=>s.base).perOrb(after),2)
}
// Give both a direct farm and the matched push a chance to reinvest.
{
    const {withoutPush}=require('../optional-investment.cjs')
    const buy={action:'buy',steps:[{orbs:2}]}
    const direct={actions:[buy],at:0,stock:100,rate:10,tau:1,pending:0,elapsed:0,level:42,
        s:{platonicUpgrades:{15:1,17:20,19:50}}}
    const push={...direct,at:30,exit:true,actions:[buy,{action:'push'}]}
    const pool=[direct,push]
    const next=(run,wait,rate=30)=>({s:{},at:run.at+wait+5,elapsed:5,pending:5*rate,speed:1,rate})
    const context={pushSeconds:30,recovery:5,rebuild:6,model:{wallet:()=>({stock:100,forge:{}}),goal:()=>1000},
        finish:run=>({seconds:run.exit?98:102}),verify:x=>x,openingRun:next}
    assert.equal(withoutPush(push,pool,context),direct)
    assert.equal(withoutPush(push,pool,{...context,verify:()=>undefined}),undefined)
    assert.equal(withoutPush(push,pool,{...context,openingRun:(r,w)=>next(r,w,r.exit?900:20)}),undefined)
    assert.equal(withoutPush(push,pool,{...context,finish:run=>({seconds:run.exit?50:102})}),undefined)
    for (const other of [{level:41},{actions:[{...buy}]}])
        assert.equal(withoutPush(push,[{...direct,...other},push],context),undefined)
    for (const other of [{rebuiltFarm:{}},{s:{...push.s,hsVisit:true}},{s:{...push.s,insideSingularityChallenge:true}}])
        assert.equal(withoutPush({...push,...other},pool,context),undefined)
}
{
    // A recovered Polymath inscription can change the late farm, but
    // cannot add any clock units to the first measured minute.
    const {fortificationGrowth,durationFactor}=require('../ascension-search.cjs')
    const sample={clock:135,counter:60*104}
    const growth=fortificationGrowth(sample,60,()=>[1.04,1.35])
    assert.equal(growth,1.35/1.04)
    assert.equal(durationFactor(60,growth),1)
    assert.equal(durationFactor(219,growth),growth)
    assert.equal(fortificationGrowth(sample,60,()=>[1,1]),1)
    assert.equal(fortificationGrowth(sample,60,()=>[1,1.2]),1.2)
    assert.equal(fortificationGrowth({clock:104,counter:60*104},60,()=>assert.fail()),1)
}
{
    // The following purchase earns five timer units during settlement.
    // A faster clock cannot accelerate those units retroactively. A higher
    // cube multiplier can reprice them, including with One Mind.
    const {continuation}=require('../optional-investment.cjs')
    const clock=(speed,goal=45,rate=2.5)=>continuation(
        {rate:1,tau:1,elapsed:0,at:0,pending:0},50,{
            recovery:5,rebuild:6,pushSeconds:30,
            openingRun:(_,wait)=>({s:{},at:wait+5,elapsed:5,pending:5,speed:1,rate:1}),
            model:{wallet:()=>({stock:15,forge:{chronos:{unlocked:true}}}),
                goal:()=>goal,perOrb:()=>0,quote:()=>()=>({spent:15,remaining:0}),apply:()=>({})},
            farmStats:()=>({rate,speed})
        })
    assert.equal(clock(2.5),41)
    assert.equal(clock(1),39)
    assert.equal(clock(1,45,10),31)
}
{
    // Match the exact paid visit plan. Having enough hepts for PU20 can
    // still leave the wallet short after the game's cube-upgrade Auto.
    const {afterVisits}=require('../optional-investment.cjs')
    const visit={s:{autoCubeUpgradesToggle:true,highestSingularityCount:220,hsVisit:{}},
        actions:[{action:'buy'},{action:'challenges'}]}
    const pushed={...visit,actions:[...visit.actions,{action:'push'}],at:41,exit:true}
    const choice=(cubes,seconds=21,candidate=visit)=>afterVisits(pushed,[candidate,pushed],{
        price:()=>({cubes:[1e47]}),project:()=>({seconds}),
        verify:()=>({actions:[{action:'ascend',cubePayout:{wowCubes:cubes}}]})})
    assert.equal(choice(7e52),visit)
    assert.equal(choice(2e48),undefined)
    assert.equal(choice(7e52,40),undefined)
    assert.equal(choice(7e52,21,{...visit,actions:[...visit.actions.slice(0,1),{action:'challenges'}]}),undefined)
}
console.log('Timing, greedy, marginal distribution, Orb and delayed opening comparisons passed.')
