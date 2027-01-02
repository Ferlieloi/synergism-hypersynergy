const assert=require('node:assert/strict')
const {reserveOrders,choosePreReserve}=require('../reserve-orders.cjs')

const s={wowAbyssals:1e25,overfluxOrbs:400,overfluxPowder:20}
const craft={craft:'chronos',units:3}
const q={steps:[{orbs:2e18},craft,{orbs:6e18}],spent:1e25,remaining:0,entry:{hepteracts:{}}}
const orders=[...reserveOrders(s,q,.25)]
assert.deepEqual(orders.map(r=>r.reserve),[1e24,1e23,1e22])
for (const r of orders) {
    const [{craft:key},{orbs}]=r.steps
    assert.equal(key,'chronos')
    assert.ok(Number.isInteger(orbs) && orbs<8e18)
    assert.ok(Math.abs(r.spent-(8e24+250000*orbs))<=s.wowAbyssals*Number.EPSILON)
    assert.equal(r.remaining,s.wowAbyssals-r.spent)
    assert.ok(r.remaining>=r.reserve && r.remaining<r.reserve*1.00001)
    assert.equal(r.entry.overfluxPowder,20+.25*orbs)
    assert.equal(r.entry.overfluxOrbs,400+orbs)
    assert.equal(r.entry.hepteracts,q.entry.hepteracts)
}
assert.equal(q.steps.length,3)
assert.equal(q.remaining,0)
assert.deepEqual([...reserveOrders(s,q,0)],[])
assert.deepEqual([...reserveOrders(s,{...q,steps:[...q.steps,{upgrade:20}]},.25)],[])
assert.deepEqual([...reserveOrders(s,{...q,steps:[craft]},.25)],[])
const change={...q,spent:8.8e24,remaining:1.2e24}
assert.deepEqual([...reserveOrders(s,change,.25)],[])
assert.ok([...reserveOrders(s,change,.25,true)].some(r=>r.reserve===1e24 && r.spent>change.spent))

// Exact powers can round a step low when divided by ten. The final
// Orb debit leaves room for earlier native percentage rounding.
for (const row of reserveOrders(s,q,.25,true)) {
    assert.equal(row.reserve,Number('1e'+Math.round(Math.log10(row.reserve))))
    assert.ok(row.remaining-row.reserve>=5e-13*s.wowAbyssals)
    assert.deepEqual(row.steps.filter(x=>!x.orbs),[craft])
}
const tight={...q,spent:1e25,remaining:0,steps:[craft,{orbs:4e18}]}
assert.ok(![...reserveOrders(s,tight,.25,true)].some(x=>x.reserve===1e24))

const winner={level:5,loss:20}
const rival={level:5,loss:21}
const options={winner,variants:()=>[rival,{...rival,level:4,loss:1},{...rival,exit:{},loss:1}],
    recovery:5,pushSeconds:30,finish:r=>({limit:100,loss:r.loss}),
    openingRun:r=>({...r,loss:r.loss+3}),push:r=>({...r,loss:r.loss===24?18:22})}
assert.equal(choosePreReserve(options),rival)
assert.equal(choosePreReserve({...options,push:()=>undefined}),undefined)
assert.equal(choosePreReserve({...options,push:()=>({loss:10})}),undefined)
assert.equal(choosePreReserve({...options,finish:()=>({limit:25}),variants:()=>assert.fail()}),undefined)
// A pre-rune investment after opening can reverse the order. Reprice the
// community continuation for each wallet, even when neither can push.
const openings=[]
const reinvest=opening=>{
    openings.push(opening.loss)
    return [{loss:opening.loss===24?17:23}]
}
assert.equal(choosePreReserve({...options,push:()=>undefined,reinvest}),rival)
assert.deepEqual(openings,[23,24])
assert.equal(choosePreReserve({...options,singleBank:true,openingRun:()=>assert.fail()}),undefined)
assert.equal(choosePreReserve({...options,singleBank:true,variants:()=>[{...rival,loss:12}]}).loss,12)
assert.equal(choosePreReserve({...options,finish:r=>({limit:r.loss>22?30:100,loss:r.loss}),
    reinvest:()=>assert.fail('Insufficient time to reinvest')}),undefined)
console.log('Reserve pricing and continuation checks passed')
