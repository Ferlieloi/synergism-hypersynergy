// Keep only the compiled simulator warm. A new search, even on the
// same player object, supplies fresh game data and calculation contexts.
const {spawn,listen,build}=require('./planner-platform.cjs')
const {plannerAPI}=require('./planner-api.cjs')
const {MAX_WORKERS}=require('./timing-workers.cjs')

async function withFarmWorkers(count,plan) {
    if (!Number.isInteger(count) || count<2 || count>MAX_WORKERS) throw Error(`Use 2 to ${MAX_WORKERS} farm workers.`)
    const source=await build.bundle()
    const runtime=build.instantiate(source)
    const slots=Array.from({length:count},(_,index)=>({index})),queue=[],speculative=[]
    let stopped
    function fail(error) {
        stopped=error
        for (const slot of slots) slot.pending?.reject(error)
        for (const job of [...queue.splice(0),...speculative.splice(0)]) job.reject(error)
    }
    // A funded wallet or an immediate finish has no simulation work.
    // Only create each slot when there is a real job for it.
    function start(slot) {
        const worker=slot.worker=spawn('farm-workers',source,slot.index)
        worker.on('message',reply=>{
            slot.pending.resolve(reply)
            slot.pending=undefined
            dispatch(slot)
        })
        worker.on('error',fail)
        worker.on('exit',code=>{
            if (!stopped) fail(Error('Farm worker exited unexpectedly ('+code+')'))
        })
    }
    function dispatch(slot) {
        if (stopped || slot.pending) return
        slot.pending=queue.shift()??speculative.shift()
        if (!slot.pending) return
        const {request,session,input}=slot.pending
        try {
            if (!slot.worker) start(slot)
            // The entry and hold include a full save. Transfer them
            // once per distinct control on each worker for this wallet.
            const fresh=slot.session!==session
            if (fresh) {
                slot.controls=new Set()
                slot.sweep=undefined
            }
            let message=request
            // A level scan refines the same model in several batches.
            // The worker retains only the last sweep for this snapshot.
            if (request.levels) {
                if (slot.sweep===request.id)
                    message={id:request.id,levels:request.levels,detailed:request.detailed}
                slot.sweep=request.id
            }
            if (request.probes) {
                if (slot.controls.has(request.id)) message={id:request.id,probes:request.probes}
                else slot.controls.add(request.id)
            }
            slot.worker.postMessage(fresh?{...message,input}:message)
            slot.session=session
        }
        catch (error) {fail(error)}
    }
    const forSnapshot=input=>{
        const session={},controls=new Map()
        const enqueue=request=>new Promise((resolve,reject)=>{
            if (stopped) return reject(stopped)
            const job={session,input,request,resolve,reject}
            if (request.probes) speculative.push(job)
            else queue.push(job)
            slots.forEach(dispatch)
        })
        let sweepId=0
        const forecast=async (api,state,seconds,level,options={})=>{
            // A new C15 record can move the best corruption. Evaluate each
            // independent batch in the existing pool, preserving level order.
            // Single-level rebuilds already run alongside the C15 control.
            if (level===undefined) {
                const id=++sweepId
                const scoreBatch=async (data,levels,detailed)=>{
                    const width=Math.ceil(levels.length/count)
                    const jobs=[]
                    for (let i=0;i<levels.length;i+=width)
                        jobs.push(enqueue({id,state:data,seconds,levels:levels.slice(i,i+width),
                            detailed,manual:options.manualSacrifices}))
                    return (await Promise.all(jobs)).flat()
                }
                return runtime.forecastFarm(api,state,seconds,level,{...options,scoreBatch})
            }
            const {onFarm,...settings}=options
            const {result,farm}=await enqueue({state,seconds,level,settings})
            onFarm?.(farm)
            return result
        }
        forecast.workerCount=count
        forecast.idleWorkers=()=>stopped?0:slots.reduce((n,slot)=>slot.pending?n:n+1,0)
        forecast.control=(state,seconds)=>enqueue({state,seconds,control:true})
        forecast.price=timing=>enqueue({timing})
        // Give farm rebuilds priority between short batches of C15 solves.
        forecast.prime=async (base,rows,accept)=>{
            if (!controls.has(base)) controls.set(base,controls.size)
            const id=controls.get(base)
            const work=async ()=>{
                while (rows.length) {
                    const probes=rows.splice(0,8)
                    const results=await enqueue({id,base,probes})
                    for (const [key,result] of results) accept(key,result)
                }
            }
            await Promise.all(Array.from({length:count},work))
        }
        return forecast
    }
    try {
        return await plan(forSnapshot,runtime)
    } finally {
        fail(Error('Farm pool closed'))
        await Promise.all(slots.map(slot=>slot.worker?.terminate()))
    }
}

listen(module,'farm-workers',(workerData,parentPort)=>{
    const t=build.instantiate(workerData)
    let api,sweep,snapshot
    const estimators=new Map()
    parentPort.on('message',async ({input,state,seconds,level,settings,control,id,base,probes,levels,detailed,manual,timing})=>{
        if (input) {
            snapshot=input
            api=plannerAPI(t,input)
            estimators.clear()
            sweep=undefined
        }
        if (timing) {
            const {planAscensions}=require('./plan-ascensions.cjs')
            return parentPort.postMessage(await planAscensions(snapshot,timing.settings,timing,t))
        }
        if (levels) {
            if (sweep?.id!==id) {
                const ctx=api.createCalculationSnapshot(state)
                ctx._updateGameData(state)
                sweep={id,...t.createFarmSweep(ctx,state,seconds,manual)}
            }
            return parentPort.postMessage(sweep.batch(levels,detailed))
        }
        if (control) return parentPort.postMessage(t.projectC15Control(api,state,seconds))
        if (probes) {
            if (base) estimators.set(id,{
                entry:base.entry,solve:require('./push-estimator.cjs').pushEstimator(t,api,base,true)
            })
            const {entry,solve}=estimators.get(id)
            const results=[]
            for (const [key,changes] of probes) {
                // Ignore failed predictions. If the real search needs
                // this state, its normal solve will surface any error.
                try {results.push([key,solve({...entry,...changes})])}
                catch {break}
            }
            return parentPort.postMessage(results)
        }
        let farm
        const result=await t.forecastFarm(api,state,seconds,level,{...settings,onFarm:s=>{farm=s}})
        parentPort.postMessage({result,farm})
    })
})
module.exports={withFarmWorkers}
