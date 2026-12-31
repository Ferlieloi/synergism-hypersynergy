const assert=require('node:assert/strict')
const {limitedTimeClock}=require('../../../../src/mod/class/hs-core/gds/hs-limited-time.cjs')
const {peakWait,when,payout}=require('../ascension-search.cjs')
const {netAt}=require('../planning-horizon.cjs')
const {nextFarm}=require('../next-farm.cjs')
const {fallingReward}=require('../adaptive-planner.cjs')

const clock=(completions,singChallengeTimer)=>limitedTimeClock({
    singularityChallenges:{limitedTime:{enabled:true,completions}},singChallengeTimer
})
const overtime=clock(0,720)
const point=(pending,time,falling=false)=>({s:{singularityChallenges:{limitedTime:{enabled:true,completions:0}},
    singChallengeTimer:time},farm:{pending},falling})
assert.ok(!fallingReward(point(110,599),point(100,600)))
assert.ok(fallingReward(point(110,700),point(100,701)))
assert.ok(fallingReward(point(100,701,true),point(100,702)))
assert.ok(!fallingReward(point(100,702,true),point(101,703)))
assert.ok(!fallingReward(point(1,720,true),point(0,721)))
const start={rate:1000,elapsed:0,at:0,actions:[],tau:1,stock:100,pending:0,cleared:true,decay:overtime}
assert.equal(limitedTimeClock({}),undefined)
assert.equal(overtime.remaining,-60)
assert.equal(clock(9,120).remaining,0)
assert.equal(clock(10,114).remaining,0)
assert.equal(clock(14,90).remaining,0)
assert.equal(peakWait(start),26)
assert.equal(when(start,10000),Infinity)
assert.equal(netAt(start,86400),payout(start,26))
assert.equal(peakWait({...start,elapsed:80,pending:80000}),0)
const fallback=nextFarm(start,{goal:10000,incomeHorizon:86400,compareIncome:true,preview:()=>[]})
assert.equal(fallback.best.reason,'peak')
assert.equal(fallback.best.wait,26)
assert.equal(fallback.best.targetStock,100+payout(start,26))
const full={...start,elapsed:35,pending:35000,decay:clock(0,650)}
assert.equal(when(full,45100),10)
assert.equal(when(full,45101),Infinity)
assert.equal(payout(full,10),45000)
// Compare with every second, including carried timer units after a push,
// fractional remaining time, rising growth, Tau and the second tier rule.
for (const n of [0,9,10,14]) for (const remaining of [87.6,10.5,0,-12])
for (const elapsed of [0,43.25,200]) for (const growth of [1,1.3,25]) {
    const run={...start,tau:1.04,pending:Math.floor((elapsed*start.rate)**1.04),
        decay:{...clock(n,0),remaining},at:n===9?30:0,growth,elapsed}
    const credit=Array.from({length:300},(_,i)=>payout(run,i))
    const max=Math.max(...credit)
    assert.equal(payout(run,peakWait(run)),max)
    for (const cost of [max+1,max,max*.7]) {
        const first=credit.findIndex(value=>value>=cost)
        assert.equal(when(run,start.stock+cost),first<0?Infinity:first)
    }
}

async function checkFarm() {
    const t=await require('./test-c15-production.cjs')()
    const fixture=structuredClone(require('../../../fixtures/gds-reference.json').base)
    fixture.insideSingularityChallenge=true
    for (const [k,v] of Object.entries(fixture.singularityChallenges)) v.enabled=k==='limitedTime'
    fixture.singularityChallenges.limitedTime.completions=10
    const farm={...fixture,ascendShards:'1e1000',overfluxPowder:0,ascensionCounter:120,ascensionCounterReal:60,singChallengeTimer:114}
    const api=require('../planner-api.cjs').plannerAPI(t,farm)
    const tau=api.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower')
    const after={...farm,singChallengeTimer:174}
    const rewards=s=>({...t.cubePayouts(api,s),hept:t.farmPayout(api,s)})
    const full=rewards(farm),reduced=rewards(after)
    for (const [name,n] of Object.entries(full)) {
        assert.ok(n>0 && n<1e300,name)
        assert.ok(Math.abs(reduced[name]/(n/60**tau)-1)<1e-10,name)
    }
    assert.equal(t.farmTimers(farm,90,30).singChallengeTimer,144)
    const expired={...farm,singChallengeTimer:1e6,wowAbyssals:0,
        runeEXP:farm.runeEXP.map((n,i)=>i===6?'0':n),
        platonicUpgrades:farm.platonicUpgrades.map((n,i)=>i>=15?0:n),
        hepteracts:{...farm.hepteracts,abyss:{...farm.hepteracts.abyss,BAL:0}}}
    const quote=livePending=>require('../plan-ascensions.cjs').planAscensions(expired,
        {nextFarm:true,policy:'hybrid',livePending,assumePlatonicMaterials:true})
    const zero=await quote(0)
    assert.equal(zero.timing.best.kind,'hold')
    assert.ok(zero.blocked)
    assert.equal((await quote(1)).timing.best.reason,'peak')
    farm.challengecompletions[10]=0
    assert.equal(t.farmTimers(farm,90,30).singChallengeTimer,144)
}
checkFarm().then(()=>{console.log('EX7 timer, payouts, peak and affordability passed.'); process.exit(0)},
    error=>{console.error(error);process.exit(1)})
