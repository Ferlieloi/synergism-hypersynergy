// Exercise the browser protocol with real transferable ports. No timer
// races or game bundle needed. A cancelled search can finish out of order.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {MessageChannel,receiveMessageOnPort}=require('node:worker_threads')
const source=fs.readFileSync(require.resolve('../browser-platform.cjs'),'utf8')
function platform(self,Worker) {
    const module={exports:{}}
    const channels=[]
    class TestChannel extends MessageChannel {
        constructor() {super();channels.push(this)}
    }
    vm.runInNewContext(source,{module,self,Worker,MessageChannel:TestChannel,setTimeout:()=>0,clearTimeout:()=>{},
        require:name=>{assert.equal(name,'hs-wallet-simulator');return {}}})
    // The browser's task scheduler normally lives until worker termination.
    for (const {port1,port2} of channels) {port1.close();port2.close()}
    return module.exports
}

const replies=[]
const threads=[]
const farm=platform({})
farm.listen(null,'farm-workers',(_,connection)=>replies.push(connection.postMessage))
class Thread {
    constructor(url,{name}) {
        this.name=name
        threads.push(this)
    }
    postMessage(data,transfer=[]) {
        if (this.name==='farm-workers') farm.start(structuredClone(data,{transfer}))
    }
    terminate() {this.stopped=true}
}
const advisor=platform({location:{href:'test'}},Thread)
function begin() {
    const task=advisor.spawn('adaptive-planner',{})
    const coordinator=threads.at(-1)
    const {port1,port2}=new MessageChannel()
    coordinator.onmessage({data:{farm:0,port:port2}})
    return {task,port:port1}
}
const first=begin()
replies[0]('first')
assert.equal(receiveMessageOnPort(first.port).message,'first')
first.task.terminate()
const second=begin()
assert.equal(threads.filter(t=>t.name==='farm-workers').length,1)
replies[0]('late')
replies[1]('second')
assert.equal(receiveMessageOnPort(first.port),undefined)
assert.equal(receiveMessageOnPort(second.port).message,'second')
assert.equal(receiveMessageOnPort(second.port),undefined)
second.task.terminate()
first.port.close()
second.port.close()
console.log('Reused farm worker with isolated, revocable reply ports passed.')
