// Test the adviser handoff without starting a game or worker pool.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const file=require.resolve('../adaptive-planner.cjs')
const localRequire=require('node:module').createRequire(file)
const source=fs.readFileSync(file,'utf8')
function load(platform,planner) {
    const mod={exports:{}}
    vm.runInNewContext(source,{module:mod,console,structuredClone,require:name=>{
        if (name==='./planner-platform.cjs') return platform
        if (name==='./plan-ascensions.cjs') return planner
        return localRequire(name)
    }})
    return mod.exports
}

function handoff(isolatedMessages) {
    const updates=[],jobs=[]
    let reply
    const {createAdaptivePlanner}=load({listen(){},spawn(_,data){
        jobs.push(structuredClone(data))
        return {terminate(){},once(){},on(name,fn){if (name==='message') reply=fn}}
    }})
    const planner=createAdaptivePlanner({isolatedMessages,
        onTimingBusy:busy=>updates.push({busy}),
        onUpdate:update=>updates.push(isolatedMessages?structuredClone(update):update)})
    const s={ants:{toggles:{}},singularityCount:20,ascensionCounterReal:60,
        currentChallenge:{ascension:0},challengecompletions:{10:1},corruptions:{used:4},wowAbyssals:0}
    const wallet={...structuredClone(s),challengecompletions:{10:0},wowAbyssals:100}
    planner.observe(isolatedMessages?structuredClone(s):s,100)
    s.ants.toggles.changed=true
    for (const policy of ['sheet','hybrid']) {
        reply({stage:'timing',timing:{policy,best:{kind:'reset',targetStock:100}},targets:[100]})
        updates.at(-1).timing.best.targetStock=999
    }
    reply({stage:'budget',entry:{stock:100,preview:{push:true},orders:[{orbs:2}]}})
    planner.settle(wallet)
    planner.cancel()
    assert.equal(jobs[1].warmed.observed.ants.toggles.changed,undefined)
    assert.deepEqual(jobs[1].warmed.orders,[{orbs:2}])
    return structuredClone({jobs,updates})
}
assert.deepEqual(handoff(true),handoff(false))

function verifyPlatonic(isolatedMessages,outcome) {
    const updates=[],jobs=[]
    let reply,fail,busy,error
    const {createAdaptivePlanner,refreshPlatonic}=load({listen(){},spawn(_,data){
        const job={data,stopped:false}
        jobs.push(job)
        return {terminate(){job.stopped=true},once(){},on(name,fn){
            if (name==='message') reply=fn
            if (name==='error') fail=fn
        }}
    }})
    const planner=createAdaptivePlanner({isolatedMessages,onUpdate:x=>updates.push(x),
        onTimingBusy:x=>{busy=x},onError:e=>{error=e}})
    const farm={ants:{toggles:{}},singularityCount:20,highestSingularityCount:20,
        ascensionCounterReal:60,currentChallenge:{ascension:0},challengecompletions:{10:1,14:1},
        corruptions:{used:4},wowAbyssals:0,runeLevels:{6:1},hsManageCubes:true,
        wowPlatonicCubes:100,hsPendingPlatonic:898}
    const after={...farm,hsPendingPlatonic:900}
    assert.ok(refreshPlatonic(farm,after))
    assert.ok(refreshPlatonic(after,farm))
    assert.ok(!refreshPlatonic(farm,{...after,hsPendingPlatonic:899}))
    for (const patch of [{runeLevels:{}},{insideSingularityChallenge:true},{hsManageCubes:false},
        {highestSingularityCount:9},{challengecompletions:{10:1}},{hsPendingPlatonic:NaN},
        {hsPendingPlatonic:undefined},{hsPendingPlatonic:Infinity},{wowPlatonicCubes:-1}])
        assert.ok(!refreshPlatonic(farm,{...after,...patch}))
    const huge={...farm,wowPlatonicCubes:1e100}
    assert.ok(refreshPlatonic({...huge,hsPendingPlatonic:9.77e101},{...huge,hsPendingPlatonic:9.92e101}))
    assert.ok(!refreshPlatonic({...huge,hsPendingPlatonic:1e300},{...huge,hsPendingPlatonic:2e300}))
    planner.observe(farm,100)
    const best={kind:'reset',stock:100,targetStock:100,steps:[{orbs:2}]}
    reply({stage:'timing',timing:{policy:'hybrid',best},targets:[100]})
    reply({stage:'budget',entry:{stock:100,preview:{push:true},orders:[{orbs:3}]}})
    reply({stage:'path',path:{stock:100,rows:[{name:'chronos'}]}})
    const stale=reply
    planner.observe({...farm,hsPendingPlatonic:899},100)
    assert.equal(jobs.length,1)
    planner.observe(after,100)
    assert.ok(jobs[0].stopped)
    assert.equal(jobs.length,2)
    assert.equal(updates.at(-1).stage,'repriceTiming')
    stale({stage:'timing',timing:{policy:'hybrid',best},targets:[100]})
    assert.equal(updates.at(-1).stage,'repriceTiming')
    planner.observe({...after,hsPendingPlatonic:901},100)
    assert.equal(jobs.length,2)
    if (outcome==='error' || outcome==='empty') {
        if (outcome==='error') fail(Error('stopped'))
        else reply({stage:'done'})
        assert.ok(error && jobs[1].stopped && !busy)
        return
    }
    const early={...best,stock:outcome==='distant'?150:100,steps:[{orbs:4}]}
    if (outcome!=='immediate') reply({stage:'timing',timing:{policy:'sheet',best:early},targets:[]})
    assert.equal(updates.at(-1).stage,'repriceTiming')
    assert.ok(busy)
    if (outcome==='sheetOnly' || outcome==='hybrid') {
        if (outcome==='hybrid') reply({stage:'timing',timing:{policy:'hybrid',best:{kind:'hold'}},targets:[]})
        reply({stage:'done'})
        assert.equal(updates.at(-1).timing.best.kind,outcome==='hybrid'?'hold':'reset')
        assert.ok(!busy)
        // A subsequent ordinary refresh still publishes its sheet promptly.
        planner.observe(after,120)
        const count=updates.length
        reply({stage:'timing',timing:{policy:'sheet',best:early},targets:[]})
        assert.equal(updates.length,count+1)
        assert.equal(updates.at(-1).timing.policy,'sheet')
        planner.cancel()
        return
    }
    const wallet={...after,wowAbyssals:100,challengecompletions:{10:0,14:1},hsPendingPlatonic:undefined}
    planner.settle(wallet)
    assert.equal(jobs.length,3)
    const {warmed}=jobs[2].data
    assert.deepEqual(structuredClone(warmed.previewSteps),outcome==='interim'?early.steps:best.steps)
    assert.deepEqual(structuredClone(warmed.orders),[{orbs:3}])
    assert.deepEqual(structuredClone(warmed.path),[{name:'chronos'}])
    planner.observe(wallet,0)
    assert.ok(!jobs[2].stopped)
    planner.cancel()
}
for (const outcome of ['immediate','interim','distant','sheetOnly','hybrid','error','empty']) {
    verifyPlatonic(false,outcome)
    verifyPlatonic(true,outcome)
}

// A first red reward must displace the wait state even when its value is
// too small to change the bank. Later ticks use the usual thresholds.
for (const early of [false,true]) {
    const jobs=[],updates=[]
    const {createAdaptivePlanner}=load({listen(){},spawn(_,data){
        const job={data,terminate(){this.stopped=true},once(){},on(name,fn){if (name==='message') this.reply=fn}}
        jobs.push(job)
        return job
    }})
    const planner=createAdaptivePlanner({onUpdate:q=>updates.push(q)})
    const s={ants:{toggles:{}},singularityCount:289,ascensionCounterReal:0,ascensionCounterRealReal:5,
        insideSingularityChallenge:true,singularityChallenges:{barDependence:{enabled:true,completions:2}},
        currentChallenge:{ascension:0},challengecompletions:{10:120},corruptions:{used:55},wowAbyssals:1e30}
    planner.observe(s,0)
    const wait={stage:'timing',timing:{policy:'hybrid',best:{kind:'hold'}},targets:[]}
    if (!early) {
        jobs[0].reply(wait)
        jobs[0].reply({stage:'done'})
    }
    planner.observe(s,0)
    assert.equal(jobs.length,1)
    planner.observe(s,1)
    assert.equal(jobs.length,2)
    assert.equal(jobs[1].data.pending,1)
    assert.equal(updates.at(-1).stage,'repriceTiming')
    const n=updates.length
    if (early) jobs[0].reply(wait)
    assert.equal(updates.length,n)
    jobs[1].reply({stage:'timing',timing:{policy:'hybrid',best:{kind:'reset',wait:0,targetStock:1e30}},targets:[]})
    jobs[1].reply({stage:'done'})
    planner.observe(s,2)
    assert.equal(jobs.length,2)
    assert.equal(updates.at(-1).timing.best.kind,'reset')
    planner.cancel()
}

async function projections(reachable) {
    let run
    const projected=[],priced=[]
    load({listen(_,role,fn){run=fn}},{
        async planAscensions(s,{onForecast}) {
            onForecast({wallet:{forge:{}},goal:200,targets:[110],atBudget:stock=>{
                projected.push(stock)
                if (reachable || stock!==100) return {wowAbyssals:stock}
            }})
            return {timing:{best:{stock:120,targetStock:120}}}
        },
        withWalletPlanner:(_,work)=>work(s=>{priced.push(s.wowAbyssals)})
    })
    await run({s:{},bank:100,step:.15},{postMessage(){}})
    assert.deepEqual(projected,reachable?[100,120,110]:[100,120])
    assert.deepEqual(priced,reachable?[100,120,110]:[120])
}
Promise.all([projections(true),projections(false)]).then(()=>{
    console.log('Isolated planner messages and bank projection reuse passed.')
}).catch(e=>{console.error(e);process.exitCode=1})
