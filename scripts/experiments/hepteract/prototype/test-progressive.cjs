const assert=require('node:assert/strict')
const {replaceDecision}=require('../progressive-planner.cjs')
const {rebuildWallet}=require('../wallet-finalists.cjs')

const timed=seconds=>({objective:'AOAG',best:{seconds}})
const income=(net,horizon=86400)=>({objective:'net hepteracts',horizon,best:{net}})
assert.ok(replaceDecision(undefined,timed(90)))
assert.ok(replaceDecision(timed(90),timed(89)))
assert.ok(replaceDecision(income(-10),income(-5)))
for (const [a,b] of [
    [timed(90),timed(90)], [timed(90),timed(100)],
    [income(9),income(8)], [income(9),income(9)],
    [income(9),income(10,3600)], [timed(90),income(1e40)]
]) assert.equal(replaceDecision(a,b),false)

// The first trigger stays armed if the actual farm already reached it.
const preview=(targetStock,mode='active')=>({timing:{mode,best:{kind:'reset',targetStock,goal:500}}})
const farm={cleared:true,elapsed:60,stock:10,pending:90}
assert.equal(replaceDecision(preview(100),preview(110),farm),false)
assert.equal(replaceDecision(preview(100),preview(110),{...farm,pending:89}),true)
assert.equal(replaceDecision(preview(100),preview(100)),false)
assert.equal(replaceDecision(preview(100),preview(110,'purchases')),false)

async function checkOptionalSheet() {
    // When the rune cannot actually be bought on any sheet path, keep
    // searching instead of promoting a provisional finish or aborting.
    const hold={actions:[],s:{platonicUpgrades:[]},loss:100}
    const opts={finish:r=>r,recheck:r=>r,verify:r=>r.loss<100?r:undefined}
    assert.equal(await rebuildWallet([hold],{...opts,optional:true}),undefined)
    const paid={...hold,loss:50,actions:[{action:'buy',seed:'marginal'}]}
    const full=await rebuildWallet([hold,paid],{...opts,sheet:[hold]})
    assert.equal(full.result.best,paid)
}
checkOptionalSheet().then(()=>console.log('Progressive ranking, active triggers and unpaid sheet fallback passed.'))
    .catch(e=>{console.error(e);process.exitCode=1})
