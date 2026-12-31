// Shared by the adaptive session, the timing grid and the wallet pool.
const {MAX_WORKERS}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-workers.cjs')

// Distribute alternating waits so the most expensive budgets are spread
// across the existing pool. The coordinator prices the first group.

function splitWaits(waits,count) {
    const groups=Array.from({length:Math.min(count,waits.length)},()=>[])
    waits.forEach((wait,i)=>groups[i%groups.length].push(wait))
    return groups
}

async function priceBatches(waits,count,job,preview,price) {
    const [local,...remote]=splitWaits(waits,count)
    const jobs=remote.map(batch=>price({...job,waits:batch}))
    jobs.push(Promise.resolve().then(()=>({prices:local.map(wait=>[wait,[...preview(wait)]])})))
    return Promise.all(jobs)
}
module.exports={MAX_WORKERS,priceBatches,splitWaits}
