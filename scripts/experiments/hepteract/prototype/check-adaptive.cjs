// Compare an actual post-reset wallet with and without preparation.
// Each input contains start:{s,pending}, wallet:{s} and optionally
// before:{s,pending}. Only start is available during budget preparation.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {planAscensions,withWalletPlanner}=require('../plan-ascensions.cjs')
const {settlementInputs,fingerprint}=require('../adaptive-planner.cjs')
const {recipe}=require('../budget-orders.cjs')

async function check(files) {
    if (!files.length) throw Error('Supply paired farm and wallet captures.')
    await withWalletPlanner(4,async (plan,shortfall)=>{
        for (const file of files) {
            const data=JSON.parse(fs.readFileSync(file,'utf8'))
            const original=structuredClone(data)
            const {start:{s:farm,pending},wallet:{s},before}=data
            assert.equal(fingerprint(farm,0),fingerprint(s,0),'State or spending settings changed')
            assert.ok(farm.challengecompletions[10] && !s.challengecompletions[10])
            if (before) assert.ok(Math.abs((before.s.wowAbyssals+before.pending)/s.wowAbyssals-1)<1e-10)
            const observed=before?.s??farm
            assert.equal(fingerprint(observed,0),fingerprint(s,0))
            const latest={s:observed,key:fingerprint(observed,0),level:observed.corruptions.used,next:observed.corruptions.next}
            const start=performance.now()
            let forecast,wallet,refs
            await planAscensions(farm,{policy:'hybrid',nextFarm:true,timingWorkers:4,livePending:pending,
                onForecast:f=>{forecast=f}})
            const projected=forecast?.atBudget(farm.wowAbyssals+pending)
            const entries=[],paths=[]
            if (projected && projected.wowAbyssals<forecast.goal) {
                const out=await plan(projected,{policy:'hybrid',onPath:path=>paths.push(path),onPrepared:(x,w)=>{refs=x;wallet=w}})
                if (wallet) {
                    const orders=[out.best,out.later,out.fewer].filter(r=>r?.actions[0]?.action==='buy')
                        .map(r=>recipe(r.actions[0].steps,wallet))
                    entries.push({stock:wallet.stock,level:projected.corruptions.used,refs,orders})
                }
            }
            const ms=()=>performance.now()-start
            const preparation=ms()
            // The post-rune strategy runs on the reward wallet. Compare a
            // cold settlement against the warmed one on the same objective.
            const full=await plan(s,{policy:'hybrid',adaptive:s.runeLevels?.[6]>0?{orders:[]}:undefined})
            const fullMs=ms()-preparation
            const prepared=settlementInputs(latest,entries,s,0,paths)
            const controls=[settlementInputs(latest,[],s)]
            if (prepared.preparation==='budget') controls.push(prepared)
            let baseline
            for (const {warmed:adaptive,preparation:source} of controls) {
                let audit,probes
                const begin=ms()
                const pick=await plan(s,{policy:'hybrid',adaptive:{...adaptive,audit:f=>{audit=f},onProbes:p=>{probes=p}}})
                const pricing=ms()-begin
                if (adaptive.path) {
                    const ordinary=await plan(s,{policy:'hybrid',adaptive:{...adaptive,path:undefined}})
                    assert.deepEqual(pick,ordinary,'Speculative C15 work changed the reported decision')
                }
                if (pick.references) {
                    assert.ok(pick.menu.sheet>0)
                    // Prepared orders only extend the same candidate set. Compare
                    // scores when no prepared projections were reused.
                    if (!adaptive.refs && pick.objective!=='hepteract production') {
                        const value=pick.objective==='AOAG'?-pick.best.seconds:pick.best.net
                        if (baseline!==undefined) assert.ok(value>=baseline)
                        baseline=value
                    }
                    assert.equal(pick.references.initial.ordinary.level,s.corruptions.used)
                    if (pick.references.omega) assert.equal(pick.references.omega.ordinary.level,s.corruptions.used)
                }
                const push=pick.best.actions.find(a=>a.action==='push')
                const payout=pick.best.actions.find(a=>a.action==='ascend'||a.action==='value pending payout')
                if (payout) assert.equal(payout.level,push?push.afterPushLevel:s.corruptions.used)
                assert.equal(pick.objective,full.objective)
                assert.equal(pick.horizon,full.horizon)
                assert.ok(!shortfall(s,s,pick))
                assert.equal(pick.blocked,full.blocked)
                if (pick.blocked) {
                    assert.deepEqual(pick.best.actions,[])
                    assert.equal(pick.best.seconds,undefined)
                    console.log(JSON.stringify({singularity:s.singularityCount,blocked:pick.blocked}))
                    continue
                }
                const checked=audit?await audit():pick.best
                const auditMs=ms()-begin-pricing
                const value=decision=>full.objective==='hepteract production'
                    ? decision.output??decision.actions.at(-1).payout
                    : full.objective==='net hepteracts'?decision.net:decision.seconds
                const control=value(full.best)
                const achieved=value(checked)
                assert.ok(Number.isFinite(achieved))
                console.log(JSON.stringify({singularity:s.singularityCount,source,menu:pick.menu,probes,
                    objective:full.objective,control,achieved,fullMs,preparationMs:source==='budget'?preparation:0,
                    pricingMs:pricing,auditMs}))
            }
            assert.deepEqual(data,original)
        }
    })
}
check(process.argv.slice(2)).then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
