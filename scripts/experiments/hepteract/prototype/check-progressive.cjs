// A fresh pre-AOAG wallet and one cleared farm. Exercise actual workers
// and replace a pending wallet calculation from its first callback.
const assert=require('node:assert/strict')
const {readPlayer}=require('../estimate-fast-c15.cjs')
const {createProgressivePlanner}=require('../progressive-planner.cjs')

async function check() {
    const [walletFile,farmFile]=process.argv.slice(2)
    if (!farmFile) throw Error('Supply a fresh wallet and a cleared farm snapshot.')
    const wallet=readPlayer(walletFile),farm=readPlayer(farmFile)
    const original=structuredClone(wallet)
    const planner=createProgressivePlanner({readFarm:()=>({
        cleared:true,elapsed:Math.max(60,farm.ascensionCounterReal),stock:farm.wowAbyssals,pending:1e300
    })})
    // Clone inputs at submission. A later change must not alter an in-flight
    // calculation, and its result is discarded once the next job is posted.
    const stages=[]
    let next
    let stale
    const old=planner.run(wallet,{},(event,accept)=>{
        stale=accept
        stages.push(event.stage)
        next=planner.run(farm,{nextFarm:true,timingMode:'purchases'},update=>{
            assert.equal(update.result.timing.mode,'purchases')
            stages.push(update.stage)
        })
    })
    wallet.wowAbyssals=1e300
    assert.equal(await old,undefined)
    assert.equal(stale(),false)
    const settled=await next
    assert.equal(settled.stage,'sheet')
    assert.deepEqual(stages,['sheet','sheet'])
    const accepted=await planner.run(original,{},(event,accept)=>{
        assert.equal(event.stage,'sheet')
        assert.equal(accept(),true)
        assert.equal(accept(),false)
        event.result.best.actions.length=0
    })
    assert.equal(accepted.stage,'sheet')
    assert.ok(accepted.result.best.actions.length)
    const cancelled=planner.run(original,{},()=>assert.fail('cancelled callback'))
    planner.cancel()
    assert.equal(await cancelled,undefined)
    await assert.rejects(planner.run(original,{walletWorkers:13}),/farm workers/)
    console.log('Replaced a pending search, kept an earned payout and cancelled a fresh search.')
}
check().catch(error=>{console.error(error);process.exitCode=1})
