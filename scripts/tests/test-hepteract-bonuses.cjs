const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const file = path.resolve(__dirname, '../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-bonuses.ts')
const runtime = new Module(file)
runtime._compile(require('esbuild').buildSync({
    entryPoints:[file], bundle:true, platform:'node', format:'cjs', write:false
}).outputFiles[0].text, file)
const {bonusSnapshot} = runtime.exports
const {bonusClock,earned,period,deadlines} = require('../experiments/hepteract/bonus-clock.cjs')
const {payout,when,peakWait} = require('../experiments/hepteract/ascension-search.cjs')
const {due,nextFarm,priceWaits} = require('../experiments/hepteract/next-farm.cjs')
const close = (x,y) => assert.ok(Math.abs(x-y) <= 1e-10*Math.max(1,y), x+' vs '+y)
const base = {isEvent:false,vanillaGlobalEvent:null}
const make = (ends,extra={},pages,now=10000) => bonusSnapshot({...base,...extra},now,{amount:81,ends},pages)
assert.equal(bonusSnapshot(base,10000).hsPlannerContext,base)
const empty = {...base,eventData:{}}
assert.equal(bonusSnapshot(empty,10000).hsPlannerContext,empty)
const stale = make([NaN,9999,10000], {isEvent:true,eventData:{HAPPY_HOUR_BELL:{amount:4,ends:[]}}})
assert.equal(stale.hsPlannerContext.isEvent,false)
assert.equal(stale.hsPlannerContext.eventData.HAPPY_HOUR_BELL.amount,0)
assert.equal(stale.hsBonusClock,undefined)
const ten = Array(10).fill(70000)
const now = make(ten)
const later = make(ten,{},undefined,12345)
assert.equal(later.hsBonusClock.key,now.hsBonusClock.key)
assert.notEqual(make(ten.slice(1)).hsBonusClock.key,now.hsBonusClock.key)
assert.notEqual(make(ten.with(3,70001)).hsBonusClock.key,now.hsBonusClock.key)
assert.equal(now.hsPlannerContext.eventData.HAPPY_HOUR_BELL.amount,10)
assert.equal(now.hsBonusClock.stages.length,2)
assert.equal(now.hsBonusClock.stages[0].cubes,1.95)
const global = {end:99999,cubes:.3,ascensionSpeed:.5,powderConversion:1}
const pages = {now:80000,pageBuffs:[{end:89999,cubes:.2},{end:79999,cubes:1}]}
const mixed = make([15000],{vanillaGlobalEvent:global},pages)
assert.equal(mixed.hsPlannerContext.vanillaGlobalEvent.cubes,.5)
assert.equal(global.cubes,.3)
assert.deepEqual(mixed.hsBonusClock.stages.map(s=>[s.at,s.cubes,s.active]),[
    [0,2,true],[5,1.5,true],[10,1.3,true],[20,1,false]])
const api = {calculateAscensionSpread:()=>.1,calculateRawAscensionSpeedMult:()=>1.2,
    constructor:{fromCalculationContext:()=>({ambrosia:{getAmbrosiaUpgradeEffects:()=>({cubes:1})}})},
    purple:{getPurpleAmbrosiaUpgradeEffects:()=>.05}}
const clock = (snapshot,one=false) => bonusClock({...snapshot,cubeUpgrades:{58:1}},api,one)
const bonus = clock(now)
const run = {at:0,stock:100,pending:5000,rate:20,tau:1,elapsed:100,cleared:true,bonus}
assert.equal(payout(run,59),6180)
assert.equal(payout(run,60),Math.floor(6200/(1.95*1.25)))
assert.equal(when(run,6280),59)
assert.equal(when(run,6281),Math.ceil(((6281-100)*1.95*1.25-5000)/20))
assert.equal(when({...run,at:60},5100),Math.ceil((5000*1.95*1.25-5000)/20))
close(period(clock(mixed),5).factor,1.5/2)
close(period(clock(mixed),15).factor,1.3/2)
close(period(clock(mixed),20).factor,1/(2*1.25))
close(period(clock(mixed),20).powder,.5)
const speed=.8**.9/1.2**1.1
close(earned(clock(mixed),0,100),20+80*speed)
close(earned(clock(mixed),19,3),1+2*speed)
close(earned(clock(mixed),25,3),3*speed)
close(earned(clock(mixed,true),0,100),100)
close(period(clock(mixed),20).count,1)
close(period(clock(mixed,true),19).count,1)
close(period(clock(mixed,true),20).count,speed)
close(period(clock(mixed,true),20).factor,.8**.9/1.2**(1.1*1.05)/(2*1.25))
assert.deepEqual(priceWaits(run,[],100),[0,45])
const edge=deadlines(run)[0]
assert.equal(edge.bells,10)
assert.equal(edge.until,70000)
const opts={goal:undefined,compareIncome:true,incomeHorizon:3600,
    preview:wait=>[{spent:0,steps:[],delay:1,net:wait===45?1e7:10}]}
const timing=nextFarm(run,opts)
assert.equal(timing.best.reason,'opening')
assert.equal(timing.best.wait,45)
assert.equal(timing.modes.purchases.kind,'hold')
assert.equal(due(timing.best,{...run,now:10001}),false)
assert.equal(due(timing.best,{...run,now:55000}),true)
assert.equal(due(timing.best,{...run,now:70000}),false)
assert.equal(nextFarm(run,{...opts,preview:()=>[{spent:0,steps:[],delay:1,net:1}]}).best.kind,'hold')

// A near-tied, immediate no-spend claim can be described as a window.
// Only the precise optimum is allowed to ring or satisfy the live target.
const flexible=(ratio,earlier={},later={},options={},farm=run)=>nextFarm(farm,{...opts,
    preview:wait=>[{spent:0,steps:[],delay:1,net:wait?1e7:1e7*ratio,...(wait?later:earlier)}],
    ...options}).best
const windowed=flexible(.993)
assert.equal(windowed.bonus.flexible,true)
assert.equal(windowed.wait,45)
assert.equal(due(windowed,{...run,now:10001}),false)
assert.equal(due(windowed,{...run,now:55000}),true)
assert.equal(flexible(.989).bonus.flexible,undefined)
assert.equal(flexible(.999,{push:true}).bonus.flexible,undefined)
assert.equal(flexible(.999,{spent:1}).bonus.flexible,undefined)
assert.equal(flexible(.999,{},{push:true}).bonus.flexible,undefined)
assert.equal(flexible(.999,{},{},{goal:null}).bonus.flexible,undefined)
assert.equal(flexible(.999,{},{},{waits:[45]}).bonus.flexible,undefined)
const splitClock=clock(make([50000,70000]))
const splitFarm={...run,bonus:splitClock}
const laterDrop=flexible(.999,{},{},{waits:[0,45]},splitFarm)
assert.equal(laterDrop.bonus.wait,45)
assert.equal(laterDrop.bonus.flexible,undefined)

// Compare every turnover to an independent whole-second scan, including
// a rebuild spanning an expiry and falling EX7 overtime tails.
for (const decay of [undefined,{remaining:30,divisor:1.04},{remaining:78,divisor:1.003}])
for (const at of [0,9.25,25,60]) for (const growth of [1,1.25]) for (const rebuild of [0,11]) {
    const r={...run,bonus:clock(mixed),decay,at,growth,rebuild,tau:1.018,elapsed:50}
    const values=Array.from({length:501},(_,n)=>payout(r,n)+r.stock)
    const best=Math.max(...values.slice(rebuild))
    if (decay) assert.equal(values[peakWait(r,500)],best)
    for (const target of [best,...values.filter((_,i)=>!(i%7))]) {
        const first=values.findIndex((v,i)=>i>=rebuild && v>=target)
        if (first>=0) assert.equal(when(r,target),first)
    }
}
console.log('Hepteract timed event snapshots, collection, speed and expiry checks passed.')
