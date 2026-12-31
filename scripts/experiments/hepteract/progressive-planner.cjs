// Run the entire search off the caller's thread, including the synchronous
// allocation refinement. One owner per recommendation panel.
const {parentPort,Worker,workerData}=require('node:worker_threads')
const {due}=require('./next-farm.cjs')

function replaceDecision(previous,next,farm) {
    if (!previous) return true
    if (previous.timing) {
        const a=previous.timing,b=next.timing
        if (!b || a.mode!==b.mode || a.best.goal!==b.best.goal || a.incomeHorizon!==b.incomeHorizon) return false
        // A timing preview chooses a payout trigger. The hybrid ranking
        // includes the first sheet price and a no-reset alternative.
        if (farm && due(a.best,farm)) return false
        return a.best.kind!==b.best.kind || a.best.targetStock!==b.best.targetStock
    }
    if (next.objective!==previous.objective || previous.horizon!==next.horizon) return false
    return next.objective==='AOAG' ? next.best.seconds<previous.best.seconds
        : next.objective==='net hepteracts' && next.best.net>previous.best.net
}

function createProgressivePlanner({readFarm}={}) {
    let current
    function cancel() {
        current?.finish()
    }
    function run(input,settings={},onUpdate=()=>{}) {
        cancel()
        const start=performance.now()
        const job={}
        return new Promise((resolve,reject)=>{
            // Worker construction takes an immutable copy of the input.
            const worker=new Worker(__filename,{workerData:{input,settings}})
            let best
            job.finish=(value,error)=>{
                if (job!==current) return
                current=undefined
                worker.terminate().then(()=>error?reject(error):resolve(value),reject)
            }
            current=job
            worker.on('message',({stage,result,complete})=>{
                if (job!==current) return
                try {
                    const farm=result.timing && readFarm?.()
                    if (farm && (!farm.cleared || farm.elapsed+1e-6<result.elapsed)) {
                        job.finish()
                        return
                    }
                    if (replaceDecision(best?.result,result,farm)) {
                        const decision={stage,result,elapsedMs:performance.now()-start}
                        best=decision
                        // A button from an older price or wallet cannot
                        // accidentally stop the current refinement.
                        onUpdate(structuredClone(decision),()=>{
                            if (current!==job || best!==decision) return false
                            job.finish(decision)
                            return true
                        })
                    }
                    // If the sheet target is already reached, keep the prompt
                    // stable and leave the CPU available for the next wallet.
                    if (complete || (farm && due(best.result.timing.best,farm))) job.finish(best)
                } catch (error) {job.finish(undefined,error)}
            })
            worker.once('error',error=>job.finish(undefined,error))
            worker.once('exit',code=>job.finish(undefined,Error('Planner stopped before completion ('+code+')')))
        })
    }
    return {run,cancel}
}

if (require.main===module && parentPort) {
    const {planAscensions}=require('./plan-ascensions.cjs')
    const {input,settings}=workerData
    const nextFarm=settings.nextFarm??false
    const options={policy:'hybrid',nextFarm,oneWallet:!nextFarm,manualAnts:settings.manualAnts,
        open:settings.open,spendingLoadout:settings.spendingLoadout,horizon:settings.horizon,timingMode:settings.timingMode,timingWindow:settings.timingWindow,
        timingWorkers:nextFarm?settings.timingWorkers??4:1,walletWorkers:nextFarm?1:settings.walletWorkers??4,
        onSheet:result=>parentPort.postMessage({stage:'sheet',result})}
    if (!nextFarm && settings.shortlist!==false)
        options.onShortlist=result=>parentPort.postMessage({stage:'shortlist',result})
    planAscensions(input,options).then(result=>{
        const stage=result.blocked?'blocked':result.best?.seconds===0?'funded':'hybrid'
        parentPort.postMessage({stage,result,complete:true})
    })
} else if (require.main===module) {
    const {readPlayer}=require('./estimate-fast-c15.cjs')
    const planner=createProgressivePlanner()
    const flags=process.argv.slice(3)
    const nextFarm=flags.includes('--next-farm')
    const timingMode=flags.find(x=>x.startsWith('--timing-mode='))?.split('=')[1]
    planner.run(readPlayer(process.argv[2]),{nextFarm,timingMode},
        update=>console.log(JSON.stringify(update))).catch(error=>{console.error(error);process.exitCode=1})
}
module.exports={createProgressivePlanner,replaceDecision}
