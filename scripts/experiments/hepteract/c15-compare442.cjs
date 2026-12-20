const fs=require('node:fs')
const path=require('node:path')
const { pathToFileURL }=require('node:url')
const output=path.resolve(process.argv[2])
process.env.HS_GAME_BUNDLE=path.resolve(__dirname,'../../../local','game/out.js')
const {simulateC15Push}=require('../../harness/lib/c15-simulator.cjs')
const {readSaveFile}=require('../../harness/lib/game.cjs')
const index=fs.readFileSync(path.resolve(__dirname,'../../../local','c15-save-index.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
const read=()=>fs.readFileSync(output,'utf8').trim().split(/\r?\n/).map(JSON.parse)
const extract=(result)=>({
    cost:result.initial.hepteractCostMultiplier,
    spent:result.spentByType,
    wallet:result.remaining,
    balances:Object.fromEntries(Object.entries(result.start.forge).map(([k,v])=>[k,v.balance])),
    score:result.end.score,record:result.exit.recordedScore,
    reward:result.exit.hepteractRewardMultiplier,payout:result.exit.hepteractsEarned,
})
async function run(){
    const rows=read().filter(row=>!process.argv[3] || row.hash===process.argv[3])
    for(const row of rows){
        const {save}=readSaveFile(index.find(item=>item.hash===row.hash).file)
        const {duration,spend,timestamp}=row.run
        const options={save,seconds:duration/1000,strategy:'saved-auto',timestamp,trace:row.events,
            candidates:row.name==='paid'?[{name:row.name,spend}]:[]}
        const results=await simulateC15Push(options)
        const sim=extract(results.candidates[0]??results.baseline)
        const truth={cost:row.before.cost,spent:row.debits,wallet:row.purchased.stock,balances:row.start.balances,
            score:row.end.score,record:row.exit.recordedScore,reward:row.exit.reward,payout:row.nativePayout}
        const metrics=Object.fromEntries(['cost','wallet','score','record','reward','payout'].map(key=>{
            const same=Math.abs(truth[key]-sim[key])<=Math.abs(truth[key])*1e-10
            return [key,same?'same':[truth[key],sim[key]]]
        }))
        metrics.spent=JSON.stringify(sim.spent)===JSON.stringify(truth.spent)?'same':[truth.spent,sim.spent]
        metrics.balances=Object.keys(sim.balances).every(key=>truth.balances[key]===sim.balances[key])
            ?'same':[truth.balances,sim.balances]
        fs.appendFileSync(path.join(path.dirname(output),'compare.jsonl'),JSON.stringify({hash:row.hash,name:row.name,metrics,truth,sim})+'\n')
        console.log(JSON.stringify({hash:row.hash,name:row.name,metrics}))
    }
}
run().catch(e=>{console.error(e);process.exitCode=1})
