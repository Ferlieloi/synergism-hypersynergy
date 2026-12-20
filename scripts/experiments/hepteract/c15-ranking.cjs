// Isolate the C15 score contribution to the seven individual forge decisions.
const fs = require('node:fs')
const path = require('node:path')
const folder = path.join(__dirname,'../../../local','harness-out/c15-validation/sweep442')
process.env.HS_GAME_BUNDLE = path.join(__dirname,'../../../local','game/out.js')
const {readSaveFile} = require('../../harness/lib/game.cjs')
const policy = require('../../harness/lib/c15-push-policy.cjs')
const code = policy.createC15PushPolicy.toString()
    .replace('function update(elapsed) {', `let entry
    function update(elapsed) {
        if (elapsed===0) entry=JSON.parse(JSON.stringify(native.player(),function(k,v) {
            const n=this[k]
            return n && typeof n.mantissa==='number' && typeof n.exponent==='number'
                ? {mantissa:n.mantissa,exponent:n.exponent} : v
        }))
    `).replace('summary: () => ({ challenges,','summary: () => ({ entry,challenges,')
if (!code.includes('entry,challenges,')) throw Error('Missing capture hook')
policy.createC15PushPolicy = Function('return ('+code+')')()
const substitute = process.argv.includes('--predicted')
if (substitute) {
    // Change only the terminal visit score in copies of the game. Allow manual exit
    // to apply the old record floor and recalculate rewards by the native rules.
    const replay = require('../../harness/lib/c15-replay.cjs')
    const reports = JSON.parse(fs.readFileSync(path.join(folder,'rankings.json')))
    const targets = reports.map(r=>Object.fromEntries(r.plans.map(p=>[p.name,p.fast])))
    const override = replay.createC15Replay.toString()
        .replace('let farmSettings','let farmSettings, originalRecord, targetScore')
        .replace('const initial = snapshot()', `
            const initial = snapshot()
            originalRecord = player.challenge15Exponent
            targetScore = ${JSON.stringify(targets)}[player.runeLevels[6] ? 1 : 0][candidate.name]
            if (!(targetScore>0)) throw new Error('Missing fast prediction')`)
        .replace('const hepteractsEarned = await native.submit()', `
            const state = native.player()
            state.challenge15Exponent = originalRecord
            state.coinsThisAscension = state.coinsThisAscension.constructor.pow(10,targetScore / native.scoreMultiplier())
            const hepteractsEarned = await native.submit()`)
    if (!override.includes('targetScore =') || !override.includes('constructor.pow(')) throw Error('Missing exit hook')
    replay.createC15Replay = Function('return ('+override+')')()
}
const {simulateC15Push,C15_FORGE_KEYS} = require('../../harness/lib/c15-simulator.cjs')
const saves = fs.readFileSync(path.join(__dirname,'../../../local','c15-save-index.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
async function capture(hash,budget) {
    const {save} = readSaveFile(saves.find(r=>r.hash===hash).file)
    const candidates = C15_FORGE_KEYS.map(name=>({name,spend:{[name]:budget}}))
    const file = path.join(folder,(substitute?'predicted-':'farm-')+hash+'.json')
    if (fs.existsSync(file)) return
    const result = await simulateC15Push({save,seconds:30,tickMilliseconds:25,farmSeconds:30,horizonSeconds:3600,
        candidates,onProgress:({name,index,total})=>console.log(hash,index+1,total,name)})
    fs.writeFileSync(file,JSON.stringify(result))
}
Promise.all([capture('483d704',2.5e32),capture('ccf9a65',8e167)]).catch(e=>{console.error(e);process.exitCode=1})
