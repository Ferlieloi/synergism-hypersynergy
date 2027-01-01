// The adviser owns the long-lived farm threads. Timing and actual-wallet
// coordinators are disposable, so an ascension can interrupt a search.
// Each calculation gets a new port, save and private simulator context.
const runtime=require('hs-wallet-simulator')
const build=Object.assign(async ()=>runtime,{bundle:()=>null,instantiate:()=>runtime})
const roles=new Map()
const listen=(_,role,run)=>roles.set(role,run)
const report=error=>self.postMessage({plannerError:error?.message??String(error)})
let activePort
function start({role,data,port,release}) {
    if (release || port) {
        activePort?.close()
        activePort=port
        if (release) return
    }
    const run=roles.get(role)
    if (!run) throw Error('Unknown optimiser worker')
    return run(data,{
        postMessage:msg=>(port??self).postMessage(msg),
        on:(_,handler)=>{
            const fail=error=>{
                if (activePort===port) port.postMessage({plannerError:error?.message??String(error)})
            }
            port.onmessageerror=()=>fail(Error('Could not read farm request.'))
            port.onmessage=event=>Promise.resolve(handler(event.data)).catch(fail)
        }
    })
}

const farms=[]
let expiry
function releaseFarms() {
    for (const worker of farms) {
        if (!worker) continue
        worker.onerror=worker.onmessage=worker.onmessageerror=null
        worker.postMessage({release:true})
    }
    clearTimeout(expiry)
    if (farms.length) expiry=setTimeout(()=>{
        for (const worker of farms.splice(0)) worker?.terminate()
    },60000)
}

function spawn(role,data,index) {
    const handlers={}
    const listen=(name,fn)=>{handlers[name]=fn}
    if (role==='farm-workers') {
        const {port1,port2}=new MessageChannel()
        port1.onmessageerror=()=>handlers.error?.(Error('Could not read farm reply.'))
        port1.onmessage=({data})=>{
            if (data?.plannerError) handlers.error?.(Error(data.plannerError))
            else handlers.message?.(data)
        }
        self.postMessage({farm:index,port:port2},[port2])
        return {on:listen,postMessage:msg=>port1.postMessage(msg),terminate:()=>port1.close()}
    }
    const worker=new Worker(self.location.href,{name:role})
    const fail=event=>{
        event.preventDefault()
        handlers.error?.(Error(event.message || 'Optimiser worker unavailable'))
    }
    worker.onmessage=({data})=>{
        if (data?.port) {
            clearTimeout(expiry)
            let lane
            const broken=()=>{
                lane?.terminate()
                farms[data.farm]=undefined
            }
            try {
                lane=farms[data.farm]??=new Worker(self.location.href,{name:'farm-workers'})
                lane.onerror=lane.onmessageerror=event=>{broken();fail(event)}
                lane.onmessage=event=>{broken();handlers.error?.(Error(event.data.plannerError))}
                lane.postMessage({role:'farm-workers',port:data.port},[data.port])
            } catch(error) {
                broken()
                handlers.error?.(error)
            }
        } else if (data?.plannerError) handlers.error?.(Error(data.plannerError))
        else handlers.message?.(data)
    }
    worker.onerror=worker.onmessageerror=fail
    worker.postMessage({role,data})
    return {
        on:listen,
        once:(name,fn)=>{handlers[name]=value=>{delete handlers[name];fn(value)}},
        postMessage:msg=>worker.postMessage(msg),
        terminate:()=>{
            worker.onmessage=worker.onerror=worker.onmessageerror=null
            worker.terminate()
            releaseFarms()
        }
    }
}

// Allow pending replies to run without the nested setTimeout delay.
const turns=new MessageChannel(),waiting=[]
turns.port1.onmessage=()=>waiting.shift()()
const yieldTurn=()=>new Promise(resolve=>{waiting.push(resolve);turns.port2.postMessage(null)})
module.exports={build,spawn,listen,start,yieldTurn,report}
