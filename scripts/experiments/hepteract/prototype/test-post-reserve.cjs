const assert=require('node:assert/strict')
const {choosePostReserve}=require('../post-reserve.cjs')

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
