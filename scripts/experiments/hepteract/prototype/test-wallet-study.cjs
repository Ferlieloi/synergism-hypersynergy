const assert=require('node:assert/strict')
const {coverage,source,key,proposals,mixedProbes}=require('../wallet-study.cjs')
const types=['chronos','hyperrealism','challenge','abyss','accelerator','acceleratorBoost','multiplier']
const stock=1e8
const wallet={stock,forge:Object.fromEntries(types.map(k=>[k,{
    unit:1,baseCapacity:100,capacity:100,balance:0,unlocked:true
}]))}
const model={wallet:()=>wallet,perOrb:()=>1,quote:()=>({spend={},upgrades})=>{
    if (upgrades) return
    const steps=Object.entries(spend).filter(([,v])=>v>=1).map(([craft,v])=>({craft,units:Math.floor(v)}))
    const spent=steps.reduce((n,a)=>n+a.units,0)
    assert.ok(spent<=stock)
    return {steps,spent,remaining:stock-spent,entry:{overfluxOrbs:0,overfluxPowder:0}}
}}
const add=(q,seed)=>[{actions:[{action:'buy',steps:q.steps,seed}]}]
const distribute=({types,hepteracts})=>({targets:types.map(t=>({key:t.key,units:Math.floor(hepteracts/types.length)}))})
const args={model,start:{},add,distribute}
const {simple,extra}=proposals(args)
assert.deepEqual(proposals(args,false),{simple,extra:[]})
const sampled=mixedProbes(args)
assert.deepEqual(sampled,mixedProbes(args))
assert.equal(sampled.length,32)
for (const r of sampled)
    assert.ok(r.actions[0].steps.reduce((n,s)=>n+(s.units??250000*s.orbs),0)<=stock)
const pool=[...simple,...extra,...sampled]
const seen=coverage(wallet,pool,[])
for (const k of types) {
    assert.ok(seen[k].solo>0 && seen[k].mixed>0)
    assert.equal(seen[k].soloChecked,0)
}
const direct=simple[0]
const pushed={actions:[...direct.actions,{action:'push'}]}
const duplicate={actions:[{...direct.actions[0],seed:'sheet'}]}
assert.equal(key(direct),key(duplicate))
assert.notEqual(key(direct),key(pushed))
const k=direct.actions[0].steps[0].craft
const report=coverage(wallet,[direct,duplicate,pushed],[direct])
assert.equal(report[k].solo,2)
assert.equal(report[k].soloChecked,1)
assert.equal(source(add({steps:[{upgrade:15},{orbs:2}]},'orbs')[0]),'orbsAfterUpgrades')
assert.equal(source({actions:[{action:'ascend'},{action:'buy',steps:[{upgrade:20}]}]}),'hold')
wallet.forge[k].unlocked=false
const limited=proposals(args)
assert.equal(coverage(wallet,[...limited.simple,...limited.extra],[])[k].solo,0)
console.log('All seven forge probes, split budgets, order deduplication and source attribution passed.')
