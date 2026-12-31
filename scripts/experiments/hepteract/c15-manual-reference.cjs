// Offline 4.4.2 only. One native run with automatic forge and Platonic spending off.
// In validation mode, replay explicit clicks before the C15 reset.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const hash = data => crypto.createHash('sha256').update(data).digest('hex')
const folder = path.join(__dirname,'../../../local','harness-out/c15-validation/manual442')
const bundle = path.join(__dirname,'../../../local','game/out.js')
const gameHash = '79f17eb136fdfc72f6de23f511a657a49b7f6602b4bb0d38263d4c3a94dfb25f'
process.env.HS_GAME_BUNDLE = bundle
const {readSaveFile} = require('../../harness/lib/game.cjs')
const saves = fs.readFileSync(path.join(__dirname,'../../../local','c15-save-index.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
function source(id,seconds,steps=[]) {
    const row = saves.find(r=>r.hash===id)
    if (!row || row.chal) throw Error('Select an indexed save outside ascension challenges.')
    const {save} = readSaveFile(row.file)
    const digest = hash(save)
    if (!digest.startsWith(id) || hash(fs.readFileSync(bundle))!==gameHash) throw Error('Save or offline game changed')
    if (!(Number.isFinite(seconds)&&seconds>0&&Number.isInteger(seconds*40))) throw Error('Expected a positive duration in 25 ms steps.')
    const version = hash([__filename,...['c15-replay','c15-push-policy','c15-simulator'].map(name=>
        path.join(__dirname,'../../harness/lib',name+'.cjs'))].map(file=>fs.readFileSync(file,'utf8')).join('\n'))
    const key = hash(JSON.stringify({version,gameHash,digest,seconds,steps}))
    const file = path.join(folder,id+'-'+seconds+'-'+key.slice(0,20)+'.json')
    return {save,key,file}
}
async function reference(id,seconds,steps=[]) {
    const {save,key,file} = source(id,seconds,steps)
    if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file))
        if (data.key===key) return data
    }
    const replay = require('../../harness/lib/c15-replay.cjs')
    const policy = require('../../harness/lib/c15-push-policy.cjs')
    const copy = `function copy(p) {
        return JSON.parse(JSON.stringify(p,function(k,v){
            const n=this[k]
            return n && typeof n.mantissa==='number' && typeof n.exponent==='number'
                ? {mantissa:n.mantissa,exponent:n.exponent} : v
        }))
    }`
    const input = replay.createC15Replay.toString()
        .replace('let farmSettings', 'let farmSettings, manualStart, manualEnd; '+copy)
        .replace('if (farmMilliseconds) {','if (true) {')
        .replace('const payout = native.ascend()', 'const snapshot = copy(player); const payout = native.ascend()')
        .replace('return { seconds: milliseconds', 'return { snapshot, seconds: milliseconds')
        .replace('stock: player.wowAbyssals\n                }','stock: player.wowAbyssals\n                }, farmSample:this.farm(30000)')
        .replace('await native.load(decoded.save)',`await native.load(decoded.save)
            const player=native.player()
            player.autoPlatonicUpgradesToggle=false
            player.maxPlatToggle=false
            player.toggles[35]=false
            manualStart=copy(player)
            for (const step of ${JSON.stringify(steps)}) {
                if (step.upgrade) {
                    RC(step.upgrade,false)
                } else {
                    const prompt=Vr, confirm=Ve
                    try {
                        Vr=async()=>String(step.units)
                        Ve=async()=>true
                        if (step.expand) await C_(step.expand)
                        else await pw(step.craft,false)
                    } finally { Vr=prompt; Ve=confirm }
                }
            }
            manualEnd=copy(player)`)
        .replace('return { ...purchase, initial, entryHepteractsEarned, start }',
            'return { ...purchase, initial, entryHepteractsEarned, start, manualStart, manualEnd }')
    const sampler = policy.createC15PushPolicy.toString()
        .replace('function update(elapsed) {', `let entry,hold,beforeScore,revisit
            ${copy}
            function update(elapsed) {
                if (!elapsed) entry=copy(native.player())
                if (elapsed===endMilliseconds) hold=copy(native.player())
                if (phase==='revisit' && native.player().currentChallenge.reincarnation===6) revisit=copy(native.player())`)
        .replace('native.sacrificeAnts()', "if (stage==='score') beforeScore=copy(native.player())\n        native.sacrificeAnts()")
        .replace('summary: () => ({ challenges,','summary: () => ({ entry,hold,beforeScore,revisit,challenges,')
    if (!input.includes('start, manualStart, manualEnd') || !sampler.includes('entry,hold,beforeScore,revisit,challenges'))
        throw Error('C15 capture hook missing')
    replay.createC15Replay = Function('return ('+input+')')()
    policy.createC15PushPolicy = Function('return ('+sampler+')')()
    const {simulateC15Push} = require('../../harness/lib/c15-simulator.cjs')
    const {baseline:b} = await simulateC15Push({save,seconds,tickMilliseconds:25})
    const data = {id,key,seconds,steps,start:b.manualStart,after:b.manualEnd,initial:b.initial,
        entry:b.push.entry,hold:b.push.hold,beforeScore:b.push.beforeScore,revisit:b.push.revisit,
        native:b.end.score,record:b.exit.recordedScore,entryPayout:b.entryHepteractsEarned,exitPayout:b.exit.hepteractsEarned,farm:b.farmSample}
    if (!data.farm?.snapshot || !data.start || !data.hold || data.entry.autoPlatonicUpgradesToggle || b.end.elapsedSeconds!==seconds)
        throw Error('Manual control failed')
    fs.mkdirSync(folder,{recursive:true})
    fs.writeFileSync(file,JSON.stringify(data))
    return data
}
module.exports = {reference,source,folder}
if (require.main===module) {
    const [id,seconds='30',steps] = process.argv.slice(2)
    reference(id,+seconds,steps?JSON.parse(steps):[]).then(r=>console.log(id,r.native,r.after.platonicUpgrades.slice(15),
        r.after.hepteracts.abyss.BAL)).catch(e=>{console.error(e);process.exitCode=1})
}
