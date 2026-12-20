// Offline comparison cohort. Capture each no-buy control and only entry inputs for purchases.
const path = require('node:path')
const fs = require('node:fs')
const crypto = require('node:crypto')
const folder = path.join(__dirname,'../../../local', 'harness-out/c15-validation/sweep442')
fs.mkdirSync(folder,{recursive:true})
process.env.HS_GAME_BUNDLE = path.join(__dirname,'../../../local','game/out.js')
const gameHash = '79f17eb136fdfc72f6de23f511a657a49b7f6602b4bb0d38263d4c3a94dfb25f'
const hash = data => crypto.createHash('sha256').update(data).digest('hex')
if (hash(fs.readFileSync(process.env.HS_GAME_BUNDLE)) !== gameHash) throw Error('Expected game 4.4.2')
const {readSaveFile} = require('../../harness/lib/game.cjs')
const policy = require('../../harness/lib/c15-push-policy.cjs')
const source = policy.createC15PushPolicy.toString()
    .replace('function update(elapsed) {', `
        let entry, hold, beforeScore, revisit
        function snapshot() {
            return JSON.parse(JSON.stringify(native.player(),function(k,v) {
                const n=this[k]
                return n && typeof n.mantissa==='number' && typeof n.exponent==='number'
                    ? {mantissa:n.mantissa,exponent:n.exponent} : v
            }))
        }
        function update(elapsed) {
            if (elapsed === 0) entry = snapshot()
            if (elapsed === endMilliseconds) hold = snapshot()
            if (phase === 'revisit' && native.player().currentChallenge.reincarnation === 6) revisit = snapshot()
    `).replace('native.sacrificeAnts()', "if (stage === 'score') beforeScore = snapshot()\n        native.sacrificeAnts()")
    .replace('summary: () => ({ challenges,','summary: () => ({ entry,hold,beforeScore,revisit,challenges,')
if (!source.includes('entry,hold,beforeScore,revisit,challenges') || !source.includes('beforeScore = snapshot()')) throw Error('Capture hook missing')
policy.createC15PushPolicy = Function('return ('+source+')')()
const {simulateC15Push} = require('../../harness/lib/c15-simulator.cjs')
const rows = fs.readFileSync(path.join(__dirname,'../../../local','c15-save-index.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
const cohort = rows.filter(r=>!r.aoag && !r.chal)
for (const saves of Object.values(Object.groupBy(rows.filter(r=>r.aoag && !r.chal),r=>r.sing))) {
    saves.sort((a,b)=>a.c15-b.c15)
    for (const i of new Set([0,Math.floor(saves.length/3),Math.floor(2*saves.length/3),saves.length-1])) cohort.push(saves[i])
}
const plans = r => {
    if (!r.hepts || r.hepts < 1e20) return []
    const n = r.hepts * 0.75
    return [{name:'challenge',spend:{challenge:n}},
        {name:'trio',spend:{accelerator:n/3, acceleratorBoost:n/3, multiplier:n/3}}]
}
const queue = cohort.filter(r=>!fs.existsSync(path.join(folder,r.hash+'.json')) || JSON.parse(fs.readFileSync(path.join(folder,r.hash+'.json'))).skipped)
console.log(cohort.length,'saves,',queue.length,'remaining,',queue.reduce((n,r)=>n+1+plans(r).length,0),'runs remaining')
async function worker() {
    while (queue.length) {
        const r = queue.shift()
        try {
            const {save} = readSaveFile(r.file)
            if (!hash(save).startsWith(r.hash)) throw Error('Save changed')
            const input = {save,seconds:30,tickMilliseconds:25}
            let result, skipped
            try { result = await simulateC15Push({...input,candidates:plans(r)}) }
            catch (err) {
                if (!/locked .*forge|exceeds the available/.test(err.message)) throw err
                skipped = err.message.split('\n')[0]
                result = await simulateC15Push(input)
            }
            const runs = [result.baseline,...result.candidates].map(({name,spent,spentByType,push,end},i)=>{
                const {entry,hold,beforeScore,revisit} = push
                if (!entry || !hold || end.elapsedSeconds!==30) throw Error('Incomplete capture')
                return {name,spent,spentByType,entry,score:end.score,finalRune:hold.runeLevels[6],
                    finalCounts:hold.challengecompletions, ...(i ? {} : {hold,beforeScore,revisit})}
            })
            fs.writeFileSync(path.join(folder,r.hash+'.json'),JSON.stringify({hash:r.hash,gameHash,skipped,runs}))
            console.log(r.hash,r.sing,runs[0].entry.runeLevels[6],runs.map(x=>x.spent.toPrecision(2)).join(),skipped||'')
        } catch (e) { console.error(r.hash,e.message.slice(0,200));process.exitCode=1 }
    }
}
const args = process.argv.slice(2)
if (!args.includes('--all')) queue.splice(0,queue.length,...queue.filter(r=>args.includes(r.hash)))
Promise.all(Array.from({length:3},worker)).catch(err=>{console.error(err);process.exitCode=1})
