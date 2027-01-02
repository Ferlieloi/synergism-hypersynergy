const assert=require('node:assert/strict')
const {compareReinvestment,compareIntermediate,packInvestments,restoreInvestments}=require('../reinvestment.cjs')
const {nextFarm}=require('../next-farm.cjs')

const farm={cleared:true,elapsed:20,pending:200,stock:100,rate:10,tau:1}
const steps=[{craft:'chronos',units:1}]
const offer={spent:250,steps,delay:35,push:true,net:2500}
const later={spent:1300,steps:[{craft:'challenge',units:4}],delay:5,net:3000}
const timing=nextFarm(farm,{mode:'active',goal:5000,compareIncome:true,incomeHorizon:200,
    waits:[0,100],preview:wait=>[wait?later:offer]})
assert.equal(timing.best.wait,100)
const run={at:35,stock:50,pending:0,elapsed:0,rate:25,tau:1}
const first={steps,run}
const model={minimumRebuild:6,rebuild:()=>15,value:x=>x.net,reinvest(r,wait){
    assert.equal(r,run)
    assert.equal(wait,65)
    return [{net:NaN},{net:2800},{net:3200}]
}}
const result=compareReinvestment(timing,first,model)
assert.equal(result.best.wait,0)
assert.equal(result.best.stock,300)
assert.equal(result.best.targetStock,250)
assert.equal(result.best.steps,steps)
assert.equal(result.best.net,2500)
assert.equal(result.modes.purchases,result.best)
assert.equal(result.modes.active,result.best)
assert.equal(timing.best.wait,100)
assert.equal(result.finish,timing.finish)
const keep={kind:'hold'}
assert.equal(compareReinvestment({...timing,modes:{...timing.modes,purchases:keep}},first,model).modes.purchases,keep)
const unused=()=>assert.fail('Unnecessary second search')
const skip={...model,reinvest:unused}
for (const patch of [{wait:0},{wait:40},{goal:1600},{steps:[]},{challenges:{}},{bonus:{}},{reason:'opening'}]) {
    assert.equal(compareReinvestment({...timing,best:{...timing.best,...patch}},first,skip),undefined)
}
for (const patch of [{requiredPayout:0},{reason:'challenges'},{challenges:{}},{steps:[...steps]}]) {
    const options=timing.options.map(x=>x.wait===0?{...x,...patch}:x)
    assert.equal(compareReinvestment({...timing,options},first,skip),undefined)
}
assert.equal(compareReinvestment(timing,{steps,run:{...run,rate:1}},{...skip,rebuild:unused}),undefined)
for (const seconds of [16,66,NaN]) assert.equal(compareReinvestment(timing,first,{...skip,rebuild:()=>seconds}),undefined)
for (const net of [undefined,Infinity,2999,3000,3000.0000001])
    assert.equal(compareReinvestment(timing,first,{...model,reinvest:()=>[{net}]}),undefined)
// An upgrade between now and expiry. Its first purchase leaves less
// money at the deadline, but the investment is already producing.
const early={...timing.options.find(x=>x.wait===0),wait:20,spent:450,stock:500,
    requiredPayout:350,targetStock:450}
const edge={...timing.best,bonus:{wait:100}}
const clock={...timing,best:edge,options:[early,edge],modes:{active:edge,purchases:edge}}
const visit={targets:[{id:11,target:12}]}
const base={unchanged:[1,2],ascensionCount:1}
const branch={...run,at:55,rate:20,actions:[{payout:400},{spent:450}],
    s:{...base,ascensionCount:2,hsVisit:visit},exit:{heavy:true}}
const rows=new Map([[20,{steps,net:early.net,run:branch}]])
const forecast={...model,goal:()=>5000,reinvest(r,wait){
    assert.equal(r.at,55)
    assert.equal(wait,45)
    assert.ok(r.stock+r.rate*wait<edge.stock)
    return [{net:3210}]
}}
assert.equal(compareIntermediate(clock,rows,forecast).best.wait,20)
assert.equal(compareIntermediate(clock,rows,{...forecast,reinvest:()=>[{net:3000}]}),undefined)
assert.equal(compareIntermediate(clock,rows,{...forecast,rebuild:()=>46,reinvest:unused}),undefined)
assert.equal(compareIntermediate({...clock,best:{...edge,kind:'finish'}},rows,forecast),undefined)
const finishEarly=compareIntermediate(clock,rows,{...forecast,goal:()=>900,reinvest:unused})
assert.equal(finishEarly.best.steps,steps)
assert.equal(finishEarly.best.bonus,undefined)
assert.equal(finishEarly.best.net,early.net)
assert.equal(finishEarly.finish,clock.finish)

// A remote branch and its offer share the exact same step array after
// being cloned together. The challenge reference belongs to the receiver.
const packed=packInvestments(rows,base,[visit])
assert.equal(packed[0].fields.unchanged,undefined)
assert.equal(packed[0].farm.exit,undefined)
const msg=structuredClone({clock,packed})
const restored=new Map()
restoreInvestments(restored,msg.packed,base,undefined,[visit])
const restoredRun=restored.get(20).run
assert.equal(restoredRun.s.hsVisit,visit)
assert.equal(restoredRun.s.unchanged,base.unchanged)
assert.equal(restoredRun.s.ascensionCount,2)
assert.equal(compareIntermediate(msg.clock,restored,forecast).best.wait,20)
assert.equal(compareIntermediate(clock,restored,forecast),undefined)

// The original target is after expiry. Only the combination of all
// three banks wins. Neither follow-up can leak into the first order.
const middle={...early,wait:65,steps:[{orbs:2}],bonus:{wait:65}}
const route={...timing,options:[early,middle,timing.best]}
const all=new Map([...rows,[65,{steps:middle.steps,net:middle.net,run:{...run,at:70}}]])
let continued=0
const triple=compareIntermediate(route,all,{...forecast,rebuild:()=>8,reinvest(r,d){
    if (r.at===55 && d===10) return [{...run,at:75,net:2900}]
    if (r.at===75 && d===25) {continued++;return [{net:3500}]}
    return [{net:2950}]
}})
assert.equal(continued,1)
assert.equal(triple.best.wait,20)
assert.equal(triple.best.steps,steps)
assert.equal(triple.best.stock,500)
// No-spend alternatives can lose the single-wallet comparison but
// recover more by the target. Keep the purchases-only decision intact.
const opening={wait:0,kind:'reset',stock:300,spent:0,steps:[],targetStock:0,
    requiredPayout:0,reason:'opening',delay:5,net:1900}
const openRun={...run,at:5,stock:300,rate:15}
const only=(opening,run)=>new Map([['opening:'+opening.wait+':'+opening.push,{opening,run}]])
const save=only(opening,openRun)
const atExpiry={...clock,options:[edge]}
const afterOpen={...forecast,reinvest(r,wait){
    assert.equal(r,openRun)
    assert.equal(wait,95)
    return [{net:3210}]
}}
const bankNow=compareIntermediate(atExpiry,save,afterOpen)
assert.equal(bankNow.best.wait,0)
assert.deepEqual(bankNow.best.steps,[])
assert.equal(bankNow.best.reason,'opening')
assert.equal(bankNow.best.stock,300)
assert.equal(bankNow.modes.active,bankNow.best)
assert.equal(bankNow.modes.purchases,edge)
assert.equal(bankNow.finish,clock.finish)
assert.equal(bankNow.best.bonus,undefined)
const noSearch={...afterOpen,reinvest:unused}
assert.equal(compareIntermediate({...atExpiry,mode:'purchases'},save,noSearch),undefined)
assert.equal(compareIntermediate(atExpiry,save,{...noSearch,rebuild:()=>96}),undefined)
assert.equal(compareIntermediate(atExpiry,only(opening,{...openRun,rate:10}),noSearch),undefined)
assert.equal(compareIntermediate({...atExpiry,options:[{...opening,steps,net:2500},edge]},save,noSearch),undefined)
assert.equal(compareIntermediate(atExpiry,save,{...afterOpen,reinvest:()=>[{net:3000}]}),undefined)
assert.equal(compareIntermediate(atExpiry,save,{...afterOpen,reinvest:()=>[{net:3000.3}]}),undefined)
assert.equal(compareIntermediate(atExpiry,save,{...noSearch,openingReference:{...openRun,rate:16}}),undefined)
assert.equal(compareIntermediate(atExpiry,save,{...afterOpen,reinvest:()=>[{net:3000.3},{net:3005}]}).best.reason,'opening')
const plusPush={...opening,push:true,reason:'C15',delay:35}
assert.equal(compareIntermediate(atExpiry,only(plusPush,{...openRun,at:35,rate:20}),
    {...afterOpen,reinvest:()=>[{net:3100}]}).best.reason,'C15')
// A free bell collection can run on a pricing worker. Keep the actual
// deadline on the winning visit and never signal it immediately.
const bellOpen={...opening,bonus:{wait:20,at:20000,until:35000},wait:20,stock:500}
const bellRun={...openRun,stock:500,at:25,actions:[{payout:400}],s:base}
const remote=new Map()
restoreInvestments(remote,structuredClone(packInvestments(only(bellOpen,bellRun),base,[])),base,undefined,[])
const firstBell=compareIntermediate(atExpiry,remote,{...afterOpen,reinvest:()=>[{net:3111}]}).best
assert.equal(compareIntermediate(atExpiry,remote,{...afterOpen,reinvest:()=>[{net:3000.3}]}).best.wait,20)
assert.equal(firstBell.wait,20)
assert.equal(firstBell.bonus.at,20000)
assert.equal(firstBell.requiredPayout,0)
// A last candidate must beat the best prior continuation, not just
// the original deadline. Once it does, later quotes cannot alter the cue.
let priced=0
const both=new Map([...save,...only(plusPush,{...openRun,at:35,rate:20})])
assert.equal(compareIntermediate(atExpiry,both,{...afterOpen,*reinvest(r){
    if (r.at===5) {yield {net:3400};return}
    for (const net of [3150,3500,3700]) {priced++;yield {net}}
}}).best.reason,'C15')
assert.equal(priced,2)
// An ample wait can skip the detailed rebuild. A close call still
// checks the real duration, even when the headline bank is large.
const windows=[{at:0,factor:1,rate:1,offset:0},{at:200,factor:.9,rate:1,offset:0}]
const timed=only(opening,{...openRun,bonus:{windows}})
const fast={...afterOpen,maxRebuild:90,rebuild:unused,reinvest:()=>[{net:3210}]}
assert.equal(compareIntermediate(atExpiry,timed,fast).best.reason,'opening')
assert.equal(compareIntermediate(atExpiry,timed,{...fast,maxRebuild:100,rebuild:()=>96,reinvest:unused}),undefined)
assert.equal(compareIntermediate(atExpiry,timed,{...fast,minimumRebuild:100,reinvest:unused}),undefined)
// The purchase is affordable only before the drop. A long wait to the
// later goal does not guarantee that the earlier clear is possible.
const drop=only(opening,{...openRun,rate:100,bonus:{windows:[windows[0],{...windows[1],at:30,factor:.15}]}})
const peak={...fast,goal:()=>2300,reinvest:()=>[]}
assert.equal(compareIntermediate(atExpiry,drop,{...peak,rebuild:()=>27}),undefined)
assert.equal(compareIntermediate(atExpiry,drop,{...peak,rebuild:()=>15}).best.reason,'opening')

// At two distinct drops, a second collection can beat either bank
// alone. The projected second reset must never replace the first cue.
const secondBell={...bellOpen,wait:60,bonus:{wait:60,at:60000},stock:1300}
const staggered=new Map([...only(bellOpen,bellRun),...only(secondBell,{...openRun,stock:1300,at:65})])
const double={
    ...forecast,rebuild:()=>10,
    bank(r,d) {
        assert.equal(r,bellRun)
        assert.equal(d,35)
        return {...openRun,stock:1025,rate:30,at:65}
    },
    reinvest(r,d) {
        assert.equal(d,35)
        return [{net:r.rate===30?3300:3200}]
    }
}
const twice=compareIntermediate(atExpiry,staggered,double)
assert.equal(twice.best.bonus.at,20000)
assert.equal(twice.best.stock,500)
assert.equal(twice.modes.purchases,edge)
assert.equal(compareIntermediate(atExpiry,staggered,{...double,bank:undefined}).best.wait,60)
assert.equal(compareIntermediate(atExpiry,staggered,{...double,bank:()=>({...openRun,stock:1025,at:65})}).best.wait,60)
assert.equal(compareIntermediate({...atExpiry,mode:'purchases'},staggered,{...double,bank:unused}),undefined)
assert.equal(compareIntermediate(atExpiry,staggered,{...double,rebuild:()=>36,bank:unused}),undefined)

async function concurrent() {
    for (const net of [3500,3400,3300,NaN,Infinity,-Infinity]) {
        const revised=await compareIntermediate(atExpiry,both,{
            ...afterOpen,reinvest:()=>[{net:3400}],
            async parallel(run,wait) {
                assert.equal(run.at,35)
                assert.equal(wait,65)
                return net
            }
        })
        assert.equal(revised.best.reason,net===3500?'C15':'opening')
        assert.equal(revised.modes.purchases,edge)
    }
    await assert.rejects(compareIntermediate(atExpiry,both,{
        ...afterOpen,parallel:async()=>{throw Error('offline')}
    }),/offline/)
}
concurrent().then(()=>console.log('Intermediate investments, bonus collection, timing modes, recovery and worker isolation passed.'))
    .catch(error=>{console.error(error);process.exitCode=1})
