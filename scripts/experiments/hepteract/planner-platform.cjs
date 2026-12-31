// Node entry points. The mod provides a browser transport at bundle time.
const {Worker,workerData,parentPort}=require('node:worker_threads')
const spawn=(role,data)=>new Worker(require.resolve('./'+role+'.cjs'),{workerData:data})
function listen(owner,role,run) {
    if (require.main===owner && parentPort) Promise.resolve(run(workerData,parentPort)).catch(e=>{throw e})
}
module.exports={spawn,listen,readPlayer:require('./estimate-fast-c15.cjs').readPlayer,
    readSnapshot:file=>JSON.parse(require('node:fs').readFileSync(file,'utf8')),
    build:require('./prototype/test-c15-production.cjs'),yieldTurn:()=>new Promise(resolve=>setImmediate(resolve))}
