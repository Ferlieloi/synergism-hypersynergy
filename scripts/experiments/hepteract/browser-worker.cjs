// The outer worker owns a single session. Only it sees live observations.
// The pricing workers only receive isolated inputs and return proposals.
const {start,report}=require('./browser-platform.cjs')
const {createAdaptivePlanner}=require('./adaptive-planner.cjs')
const {workerOptions}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-workers.cjs')
require('./farm-workers.cjs')

self.onmessageerror=()=>report(Error('Could not read optimiser request.'))
self.addEventListener('unhandledrejection',event=>{
    event.preventDefault()
    report(event.reason)
})
if (self.name==='hs-aoag-forecast') {
    // A single disposable worker. It never uses the pricing pool or sends
    // purchases. Yield between projected ascensions to new timing searches.
    const {estimateRoute}=require('./aoag-forecast.cjs')
    let busy=false,resume
    const background=async ()=>{
        if (self.scheduler?.postTask)
            await self.scheduler.postTask(()=>{},{priority:'background'})
        else await new Promise(resolve=>setTimeout(resolve,0))
        if (busy) await new Promise(resolve=>{resume=resolve})
    }
    self.onmessage=({data})=>{
        if ('busy' in data) {
            busy=data.busy
            if (!busy) {resume?.();resume=undefined}
            return
        }
        background().then(()=>estimateRoute(data,background))
            .then(result=>self.postMessage(result??null)).catch(report)
    }
} else if (self.name!=='hs-hepteract-advisor') {
    self.onmessage=({data})=>Promise.resolve(start(data)).catch(report)
} else {
    let epoch,settling=false,latest
    const send=message=>self.postMessage({...message,epoch})
    const error=e=>send({stage:'error',message:e.message})
    let planner
    const makePlanner=workers=>createAdaptivePlanner({
        workers,
        isolatedMessages:true,
        onTimingBusy:(busy,preparing)=>send({stage:'priority',busy,preparing}),
        onUpdate:update=>{
            if (update.stage==='timing') {
                const {best,policy,blocked,warnings,tips}=update.timing
                send({stage:'timing',best,policy,blocked,warnings,tips,elapsed:update.elapsed})
            } else send(update)
        },
        onError:error
    })
    function observe() {
        if (!latest || settling) return
        const {s,pending}=latest
        if (!s.challengecompletions[10]) return
        planner.observe(s,pending)
    }
    async function sample({data}) {
        const {s,pending,reset}=data
        planner??=makePlanner(workerOptions(navigator,data.workers).count)
        if (epoch!==data.epoch) {
            if (!reset) planner.cancel()
            epoch=data.epoch
            settling=false
        }
        latest={s,pending}
        if (data.followUp) {
            const result=await planner.settle(s,0,true)
            if (data.epoch===epoch && result)
                send({stage:'followUp',actions:require('./challenge-plans.cjs').followUpActions(result.best.actions)})
            return
        }
        if (reset) {
            settling=true
            const result=await planner.settle(s)
            if (data.epoch!==epoch || !result) return
            settling=false
            const actions=require('./challenge-plans.cjs').immediateActions(result.best.actions)
            send({stage:'wallet',stock:s.wowAbyssals,actions,blocked:result.blocked,cubeShortage:result.cubeShortage,warnings:result.warnings,
                needsOfferings:result.needsOfferings,autoCraft:result.autoCraft,forgePrice:result.spendingPrices?.forge,platonicPrice:result.spendingPrices?.platonic})
        }
        observe()
    }
    self.onmessage=event=>sample(event).catch(e=>{
        if (event.data.epoch===epoch) {
            settling=false
            if (event.data.followUp) send({stage:'followUp',actions:[],error:e.message})
            else error(e)
        }
    })
}
