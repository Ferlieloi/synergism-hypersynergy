const assert=require('node:assert/strict')
const {infrequentScore}=require('../infrequent.cjs')
const {payout}=require('../ascension-search.cjs')
const {netAt}=require('../planning-horizon.cjs')
const {fingerprint}=require('../adaptive-planner.cjs')

const farm={at:0,elapsed:0,pending:0,stock:0,rate:1,tau:1,actions:[]}
const score=infrequentScore(farm,100,Infinity)
assert.equal(score(farm,100),100)
const priced={...farm,rate:2,actions:[{action:'buy',spent:120}]}
assert.equal(netAt(priced,100),80)
assert.equal(score(priced,80),(80+140+170)/3)
const fixed=infrequentScore(farm,100,400,{fundedIn:25,wait:60})
assert.ok(fixed(priced,80)<100)
assert.equal(fixed(farm,100),100)
const capped=infrequentScore(farm,100,144)
assert.ok(Math.abs(capped(priced,80)-(80+100+168*100/144)/3)<1e-9)
const push={...farm,at:40,rate:4,rebuild:12}
assert.ok(Math.abs(fixed(push,240)-(100+100+240)/3)<1e-9)
for(const tau of [1,1.02,1.5]){
    const observed={...farm,tau,pending:433,elapsed:88,growth:1.04}
    const compare=infrequentScore(observed,100,400)
    const hold=payout(observed,100)
    assert.equal(compare(observed,hold),hold)
    const run={...priced,tau,at:25,pending:133,actions:[{payout:433},{spent:120}]}
    const reference=[100,200,400].reduce((v,h)=>v+netAt(run,h,20)*hold/payout(observed,h),0)/3
    assert.ok(Math.abs(compare(run,netAt(run,100,20))-reference)<1e-8)
}
assert.equal(infrequentScore(farm,100,100),undefined)
assert.equal(infrequentScore({...farm,rate:0},100,Infinity),undefined)
const state={ants:{toggles:{}},currentChallenge:{ascension:0},singularityCount:20,challengecompletions:{10:1}}
assert.equal(fingerprint(state),fingerprint({...state,hsInfrequent:false}))
assert.notEqual(fingerprint(state),fingerprint({...state,hsInfrequent:true}))
console.log('Playstyle scoring, horizon bounds, holding, recovery and cache identity passed.')
