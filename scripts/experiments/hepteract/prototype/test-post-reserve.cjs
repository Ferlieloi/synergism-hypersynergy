const assert=require('node:assert/strict')
const {choosePostReserve,focusedOrder}=require('../post-reserve.cjs')

const {meterBudget,marginalOrders}=require('../post-marginal.cjs')
const meter={balance:100,capacity:100,baseCapacity:50,unit:1,unlocked:true}
assert.equal(meterBudget({...meter,unlocked:false},500),0)
assert.equal(meterBudget({...meter,balance:60},85),25)
assert.equal(meterBudget(meter,210),0) // expansion cannot pay for itself
assert.equal(meterBudget(meter,230),150)
assert.equal(meterBudget(meter,500),450)
assert.equal(meterBudget({...meter,baseCapacity:100},230),0)
const state={platonicUpgrades:{19:50,20:1},overfluxPowder:1e12}
const wallet={stock:1e18,forge:{chronos:{...meter,unit:1e12}}}
const model={tau:1.01,perOrb:()=>.1,quote:()=>({spend})=>{
    if (!spend.chronos) return
    return {steps:[{craft:'chronos',units:spend.chronos/1e12}],spent:spend.chronos,
        remaining:wallet.stock-spend.chronos,entry:{overfluxPowder:1e12,overfluxOrbs:0}}
}}
assert.deepEqual(marginalOrders({...state,hsLastAscension:true},wallet,model,1e18),[])
assert.deepEqual(marginalOrders(state,wallet,{...model,perOrb:()=>0},1e18),[])
assert.deepEqual(marginalOrders(state,wallet,{...model,quote:()=>()=>undefined},1e18),[])
assert.deepEqual(marginalOrders(state,wallet,model,1e20),[]) // no scaling down a short bank
const offers=marginalOrders(state,wallet,model,1e18)
assert.ok(offers.length>0 && offers.length<=2)
assert.equal(new Set(offers.map(q=>JSON.stringify(q.steps))).size,offers.length)
for (const q of offers) {
    assert.equal(q.reserve,1e15)
    assert.ok(q.spent>0 && q.remaining>=q.reserve+wallet.stock*1e-12)
    assert.ok(Math.abs(q.spent+q.remaining-wallet.stock)<wallet.stock*1e-12)
}

{
    const {productionWinner,productionOrders,productionScore}=require('../post-production.cjs')
    const stock=6.4e175
    const hold={level:137,actions:[],gross:5.3e174}
    const bid=(seed,spent,gross)=>({level:137,actions:[{action:'buy',seed,spent,remaining:stock-spent}],gross})
    const first=bid('sheet',2.83e175,6.34e174)
    const second=bid('marginal',6.39e175,6.97e174)
    const finish=r=>({actions:[...r.actions,{payout:r.gross}],net:r.gross-(r.actions[0]?.spent??0)})
    const pick=(pool,extra=[],base=hold)=>productionWinner(base,pool,finish,stock,extra)
    assert.ok(finish(first).net<0)
    assert.equal(pick([hold,first]),first)
    assert.equal(pick([first],[second]),second)
    assert.equal(pick([first],[{...second,level:138},{...second,exit:{}}]),first)
    assert.equal(pick([first],[bid('community',stock,8e174)]),first)
    const cheap=bid('community',stock*.2,6.339e174)
    assert.equal(pick([first,cheap]),cheap)
    assert.equal(pick([cheap,first]),cheap)
    assert.equal(pick([bid('community',stock*.8,hold.gross*1.0001)]),hold)
    assert.equal(pick([bid('solo',stock*.8,hold.gross*1.01)]).actions[0].seed,'solo')
    assert.equal(productionScore(1e175,0,0),1e175)
    const reserve=1e15
    const extra=[...productionOrders(state,wallet,model,1e18)]
    assert.ok(extra.length>2)
    assert.equal(new Set(extra.map(q=>JSON.stringify(q.steps))).size,extra.length)
    assert.ok(extra.every(q=>q.remaining>=reserve && q.reserve===reserve))
    assert.ok(extra.some(q=>q.spent>wallet.stock*.99))
    assert.deepEqual([...productionOrders({...state,hsLastAscension:true},wallet,model,1e18)],[])
    const mix={steps:[{orbs:1.2e11},{craft:'chronos',units:970000}],spent:1e18,remaining:0,entry:{}}
    const s={...state,wowAbyssals:wallet.stock,overfluxOrbs:0}
    const preview=[...productionOrders(s,wallet,model,1e18,{community:mix,preview:true})]
    const adjusted=preview.find(q=>q.steps.some(x=>x.orbs))
    assert.ok(adjusted.remaining>=reserve && adjusted.remaining<=reserve*1.0001)
    assert.deepEqual(adjusted.steps[0],mix.steps[1])
    assert.equal(mix.steps[0].orbs,1.2e11)
    assert.equal(adjusted.steps[1].orbs*250000+9.7e17,adjusted.spent)
}
const stock={wowAbyssals:1e25,overfluxOrbs:400,overfluxPowder:20}
const baselineMix={spentByType:{chronos:10,challenge:5}}
const mixed={steps:[{orbs:2e18},{craft:'chronos',units:3},{orbs:6e18}],
    spentByType:{chronos:10,multiplier:1},spent:1e25,remaining:0,entry:{hepteracts:{}}}
const skip=()=>assert.fail('Unneeded extra quote')
assert.equal(focusedOrder(stock,undefined,skip,.25,true),undefined)
assert.equal(focusedOrder(stock,{spentByType:{chronos:100}},skip,.25,true),undefined)
assert.equal(focusedOrder({...stock,hsLastAscension:true},baselineMix,skip,.25,true),undefined)
assert.equal(focusedOrder(stock,baselineMix,skip,0,true),undefined)
assert.equal(focusedOrder(stock,baselineMix,()=>undefined,.25,true),undefined)
assert.equal(focusedOrder(stock,baselineMix,()=>baselineMix,.25,true),undefined)
assert.equal(focusedOrder(stock,baselineMix,()=>mixed,.25,false),mixed)
const room={...mixed,remaining:1e19}
assert.equal(focusedOrder(stock,baselineMix,()=>room,.25,true),room)
const reduced=focusedOrder(stock,baselineMix,weights=>{
    assert.equal(weights.chronos/weights.challenge,20)
    assert.ok(!weights.abyss && !weights.quark)
    return mixed
},.25,true)
assert.equal(reduced.reserve,1e22)
assert.ok(reduced.remaining-reduced.reserve>=5e-13*stock.wowAbyssals)
assert.deepEqual(reduced.steps.filter(s=>s.craft),[mixed.steps[1]])
assert.equal(reduced.steps.length,2)
assert.equal(mixed.remaining,0)

function run(stock,delta=0,blessings=100,push=true) {
    const buy={action:'buy',spent:1000-stock,reserve:stock,steps:[{orbs:1}]}
    return {actions:push?[buy,{action:'push'}]:[buy],stock,s:{wowAbyssals:stock},
        level:40,rate:1,tau:1,at:0,elapsed:0,pending:0,exit:push?{}:undefined,delta,blessings}
}
const finish=r=>({net:10000+r.delta,actions:[...r.actions,
    {action:'ascend',payout:10000+r.delta+(r.actions[0]?.spent??0)}]})
const baseline=run(0)
const rescue=run(1,-.999,125)
const hold={actions:[],delta:-1000}
const control={...hold,actions:[{action:'push'}]}
function options(rows,winner=baseline) {
    return {pool:[winner,hold,control],result:{best:finish(winner)},finish,horizon:86400,
        start:{cubeUpgrades:{63:1},wowAbyssals:1000},autoOpen:true,
        variants:()=>rows,recheck:()=>assert.fail('Unnecessary rebuild'),
        afterReset:(r,x)=>{
            x.actions.at(-1).opened={wowCubes:r.blessings}
            return {cubeBlessings:{accelerator:r.blessings}}
        }}
}
const decide=(rows,winner)=>choosePostReserve(options(rows,winner))
async function check() {
    // At 10,000 net the whole tie budget is 1. No stacked allowances.
    assert.equal(await decide([rescue]),rescue)
    assert.equal(await decide([run(1,-1.001,1000),run(10,-1.99,1000)]),undefined)
    assert.equal(await decide([run(1,-.1,124.99)]),undefined)
    assert.equal(await decide([run(1,-.1,Infinity)]),undefined)
    const top=run(10,.5,200)
    assert.equal(await decide([rescue,top]),top)
    assert.equal(await decide([top,rescue]),top)
    const closer=run(1,-.25,200)
    assert.equal(await decide([top,closer]),closer)
    const narrow=options([rescue])
    narrow.pool=[baseline,hold,{...control,delta:-5}]
    assert.equal(await choosePostReserve(narrow),undefined)
    narrow.pool=[baseline,hold,{...control,delta:0}]
    assert.equal(await choosePostReserve(narrow),undefined)
    // Never spend away a reliable digit. Additional Orb spending must
    // earn more than 0.2% of the gross, even with ample cube openings.
    const paid=run(80),bid=run(10,25)
    assert.equal(await decide([run(1,100,9999)],paid),undefined)
    assert.equal(await decide([run(10,20,9999)],paid),undefined)
    assert.equal(await decide([bid],paid),bid)
    // A native remainder can hit 100 even when the quote is just below it.
    // Extra spending protects that digit only within the rounding margin.
    assert.equal(await decide([bid],run(100-5e-10)),undefined)
    assert.equal(await decide([bid],run(100-2e-9)),bid)
    // The inflated upper bound must not disqualify an empty-wallet tie.
    const keep=run(10,-.25,125)
    const dust=options([keep],run(.0001))
    dust.start.wowAbyssals=1e12
    assert.equal(await choosePostReserve(dust),keep)
    // Preserve the choice of push and selected corruption.
    const wrong=run(1,100,500,false)
    assert.equal(await decide([wrong,{...rescue,level:39}]),undefined)
    const higher=options([rescue,wrong],{...baseline,rebuiltFarm:{}})
    const calls=[]
    higher.recheck=async(r,level,reuse)=>{calls.push([r.stock,level,reuse]);return r}
    assert.equal(await choosePostReserve(higher),rescue)
    assert.deepEqual(calls,[[1,40,true]])
    assert.equal(await choosePostReserve({...higher,recheck:async()=>undefined}),undefined)
    const o=options([rescue])
    const smart={...o,start:{...o.start,hsManageCubes:true}}
    const projected=(r,reset)=>{
        if (!r.stock) assert.equal(r.s.wowAbyssals,1e-9)
        reset.actions.at(-1).opened={wowCubes:r.stock?300:50}
        return {wowCubes:100,cubeBlessings:{accelerator:r.blessings}}
    }
    assert.equal(await choosePostReserve({...smart,afterReset:projected}),undefined)
    assert.equal(await choosePostReserve({...o,afterReset:projected}),rescue)
    assert.equal(await choosePostReserve({...smart,afterReset:(r,x)=>({...projected(r,x),wowCubes:10})}),rescue)
    assert.equal(baseline.s.wowAbyssals,0)
    assert.equal(await choosePostReserve({...o,autoOpen:false}),undefined)
    assert.equal(await choosePostReserve({...o,start:{...o.start,insideSingularityChallenge:true}}),undefined)
    assert.equal(await choosePostReserve({...o,start:{cubeUpgrades:{63:0}}}),undefined)
    assert.equal(await choosePostReserve({...o,afterReset:()=>({})}),undefined)
    assert.equal(await choosePostReserve({...o,result:{best:finish(hold)}}),undefined)
    assert.equal(await decide([rescue],{...baseline,s:{hsVisit:{}}}),undefined)
    const noOrbs=run(0)
    noOrbs.actions[0].steps=[{craft:'chronos',units:3}]
    assert.equal(await decide([rescue],noOrbs),undefined)
    console.log('Post-AOAG same-wallet reserve checks passed')
}
check().catch(error=>{console.error(error);process.exitCode=1})
