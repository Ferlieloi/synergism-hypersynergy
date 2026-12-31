const assert = require('node:assert/strict')
const {fillBudgets} = require('../adaptive-purchases.cjs')
const {repriceOrders} = require('../budget-orders.cjs')

// Match the old full walk, including exact boundaries and rounded duplicates.
function allFills({balance,capacity,baseCapacity,unit},stock) {
    let units=capacity-balance
    const fills=[]
    while (units*unit<=stock) {
        if (units>0) fills.push(Math.min(stock,units*unit*(1+4*Number.EPSILON)))
        units+=baseCapacity+capacity
        baseCapacity*=2
        capacity*=2
    }
    return [...new Set([...fills.slice(0,1),...fills.slice(-2)])]
}
for (const baseCapacity of [1,1000,2**60]) {
    for (const capacity of [baseCapacity,baseCapacity*2]) {
        for (const balance of [0,capacity/3,capacity]) {
            for (const unit of [1,1e5*Math.PI]) {
                const f={balance,capacity,baseCapacity,unit}
                for (const stock of [0,(capacity-balance)*unit,(capacity+baseCapacity)*unit,1e50,1e300]) {
                    assert.deepEqual(fillBudgets(f,stock),allFills(f,stock))
                }
            }
        }
    }
}

function reprice(stock,orders) {
    const counts={wallet:0,quote:0,apply:0,powder:0}
    const forge={challenge:{unit:10,unlocked:true}}
    const model={
        wallet:s=>{counts.wallet++;return {stock:s.stock,forge}},
        apply:(s,q)=>{counts.apply++;return {...s,stock:q.remaining}},
        perOrb:s=>{counts.powder++;return s.stock/1e6},
        quote:state=>({upgrades=[],spend={}})=>{
            counts.quote++
            if (upgrades.length>1) return
            const spent=upgrades.length*250000+(spend.challenge??0)
            if (spent>state.stock) return
            const steps=upgrades.map(upgrade=>({upgrade}))
            if (spend.challenge) steps.push({craft:'challenge',units:spend.challenge/10})
            return {spent,remaining:state.stock-spent,spentByType:spend,steps,
                entry:{overfluxOrbs:0,overfluxPowder:0}}
        }
    }
    return {results:[...repriceOrders({stock},model,orders)],counts}
}
const hint={upgrades:[17,18],spend:{challenge:300000},orbs:2}
const rival={...hint,spend:{challenge:75000},orbs:1}
const stock=2e6
const single=reprice(stock,[hint,rival])
const repeated=reprice(stock,[hint,hint,rival,hint,rival])
assert.deepEqual(repeated,single)
assert.ok(single.results.some(q=>q.steps.some(step=>step.orbs===1)))
assert.ok(single.results.some(q=>q.steps.some(step=>step.orbs===2)))
assert.equal(single.counts.apply,1)
assert.equal(single.counts.wallet,2)
assert.equal(single.counts.powder,1)
assert.ok(reprice(5e5,[hint,rival]).results.every(q=>q.spent<=5e5))
console.log('Forge fill boundaries and repeated wallet recipes passed.')
