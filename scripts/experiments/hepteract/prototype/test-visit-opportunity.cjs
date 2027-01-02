// Both comparisons rank an existing no-push branch. Neither can replace
// the player's paid order or insert the second purchase in the result.
const assert=require('node:assert/strict')
const {visitOpportunity}=require('../optional-investment.cjs')

async function test() {
    const s={hsVisit:{instant:true},retrychallenges:true,hsManageCubes:true,
        hsCheckCubeWindow:true,platonicUpgrades:{15:1,17:18,19:5}}
    const actions=[{action:'buy'},{action:'challenges'}]
    const visit={s,actions,at:0,level:37,pending:0,rate:2,speed:1,elapsed:0,tau:1}
    const push={...visit,exit:true,actions:[...actions,{action:'push'}],at:30}
    const direct={
        project:()=>({seconds:10,limit:10}),pushSeconds:30,recovery:4,
        verify:q=>({actions:[{action:'ascend',cubePayout:{wowCubes:q.limit*2}}]}),
        price:()=>({cubes:[7]}),cubeShare:(data,low,high,cost)=>{
            assert.equal(data,s)
            assert.deepEqual([low,high,cost],[20,50,7])
            return .08
        }}
    const select=(context={},changes={})=>{
        const state=Object.keys(changes).length?{...s,...changes}:s
        return visitOpportunity({...push,s:state},[{...visit,s:state},push],{...direct,...context})
    }
    const choice=await select()
    assert.equal(choice.direct,true)
    assert.equal(choice.visit.actions,actions)
    assert.equal(await select({cubeShare:()=>1/15}),undefined)
    assert.equal(await visitOpportunity(push,[{...visit,actions:[{},actions[1]]}],direct),undefined)
    assert.equal(await visitOpportunity(push,[{...visit,s:{...s,hsVisit:{instant:true}}}],direct),undefined)
    for (const change of [{hsCheckCubeWindow:false},{autoAscend:true},{autoChallengeRunning:true},
        {hsManageCubes:false},{hsChallengeCubes:false},{retrychallenges:false},{hsVisit:{instant:false}}])
        assert.equal(await select({},change),undefined)

    const calls=[]
    const second={
        openingRun:(run,wait)=>{
            assert.equal(wait,15)
            return {...run,s:{...run.s,wallet:10}}
        },
        model:{
            wallet:data=>({stock:data.wallet}),goal:()=>100,
            quote:()=>order=>{
                assert.deepEqual(order,{fundAbyss:true,upgrades:[17,17]})
                return {remaining:4}
            },
            apply:(data,q)=>({...data,wallet:q.remaining})
        },
        communityOrder:(_,wallet)=>wallet.stock===4?{remaining:1}:undefined,
        farmStats:data=>({rate:data.wallet===1?4:0,speed:1}),
        recheck:async (run,level,full)=>{
            assert.equal(level,visit.level)
            assert.equal(full,true)
            assert.equal(run.stock,1)
            assert.equal(run.rate,4)
            calls.push(!!run.exit)
            return run
        },
        project:run=>({seconds:run.rate===4?(run.exit?55:53):70}),
        verify:q=>q
    }
    assert.equal(await select({...second,singleBank:true}),undefined)
    const gain=await select(second)
    assert.equal(gain.direct,false)
    assert.equal(gain.visit.actions,actions)
    assert.deepEqual(calls,[false,true])
    assert.equal(await select({...second,verify:()=>undefined}),undefined)
    assert.equal(await select({...second,project:run=>({seconds:run.rate===4?(run.exit?54:53):70})}),undefined)
    assert.equal(await select({...second,project:run=>({seconds:run.rate===4?54:45})}),undefined)
    assert.equal(await select({...second,model:{...second.model,goal:()=>10}}),undefined)
    assert.equal(await select({...second,communityOrder:()=>undefined}),undefined)
    assert.equal(await select({...second,recheck:async()=>undefined}),undefined)
    assert.equal(await select(second,{platonicUpgrades:{15:1,17:20,19:50}}),undefined)
    console.log('After-visit cube windows, paired continuation and eligibility checks passed.')
}
test().catch(error=>{console.error(error);process.exitCode=1})
