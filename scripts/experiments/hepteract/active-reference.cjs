// Run one independent manual plan and C15 push, then select the next
// corruption before leaving C15. Replace only the passive farm in the replay.
const fs = require('node:fs')
const Module = require('node:module')
const crypto = require('node:crypto')
const build = require('./prototype/test-c15-production.cjs')
const ref = require.resolve('./c15-manual-reference.cjs')

function activeFarm(native, clock, advance, start, level, seconds) {
    const p = native.player()
    if (p.corruptions.used !== level) throw Error('Wrong corruption after C15')
    p.autoChallengeRunning = false
    p.retrychallenges = true
    let elapsed = start
    const step = ms => {
        advance(elapsed,elapsed+ms,{...native,setElapsed:clock.setElapsed},25)
        elapsed += ms
    }
    const manual = []
    const before = JSON.stringify([p.hepteracts,p.platonicUpgrades,p.cubeBlessings,p.challenge15Exponent])
    for (const ms of [500,500,500,(seconds-19)*100]) {
        for (let c=1;c<=10;c++) {
            const k = c<=5?'transcension':'reincarnation'
            let used = 0
            if (p.challengecompletions[c]<native.maxChallenge(c)) {
                native.enterLower(c)
                if (p.currentChallenge[k]!==c && p.challengecompletions[c]<native.maxChallenge(c)) throw Error('Entry failed C'+c)
                while (used<ms && p.currentChallenge[k]===c && p.challengecompletions[c]<native.maxChallenge(c)) {
                    step(25)
                    used+=25
                }
                if (p.currentChallenge[k]===c) native.settleLower(c)
                if (p.currentChallenge[k]) throw Error('Exit failed C'+c)
            }
            step(ms-used+100)
        }
        if (elapsed-start<=12000 && !p.ants.toggles.autoSacrificeEnabled && native.antReady()) {
            native.sacrificeAnts()
            manual.push(elapsed-start)
        }
    }
    if (elapsed-start!==seconds*1000 || before!==JSON.stringify([p.hepteracts,p.platonicUpgrades,p.cubeBlessings,p.challenge15Exponent]))
        throw Error('Unexpected farming progression or timing')
    return manual
}

// The replay host serializes its policy into an offline browser. Keep active
// validation separate from the calibration cache used by the predictor.
function variant(level, seconds) {
    if (!Number.isSafeInteger(level) || level<0 || !Number.isSafeInteger(seconds) || seconds<60 || seconds>219)
        throw Error('Expected a level and an integer duration of 60–219 seconds')
    const mod = new Module(ref,module)
    mod.filename = ref
    mod.paths = module.paths
    const digest = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex').slice(0,12)
    const source = fs.readFileSync(ref,'utf8')
        .replace('manual442','active442-'+level+'-'+seconds+'-'+digest)
        .replace('this.farm(30000)','this.farm('+seconds*1000+')')
        .replace('player.autoPlatonicUpgradesToggle=false',`
            player.autoOpenCubes=player.autoOpenTesseracts=player.autoOpenHypercubes=player.autoOpenPlatonicsCubes=false
            player.autoCubeUpgradesToggle=player.tesseractAutoBuyerToggle=player.corruptions.autoIncrease=false
            player.autoPlatonicUpgradesToggle=false`)
        .replace('const input = replay.createC15Replay.toString()',`const input = replay.createC15Replay.toString()
            .replace('const hepteractsEarned = await native.submit()', 'native.player().corruptions.next=${level}; const hepteractsEarned = await native.submit()')
            .replace('advance(start, start + milliseconds, { ...native, setElapsed: clock.setElapsed }, tickMilliseconds)',
                ${JSON.stringify('const manual = ('+activeFarm.toString()+')(native,clock,advance,start,'+level+','+seconds+')')})`)
        .replace("'return { snapshot, seconds: milliseconds'","'return { snapshot, manual, seconds: milliseconds'")
        .replace('if (!input.includes(', "if (!input.includes('const manual = (function activeFarm') || !input.includes('corruptions.next=') || !input.includes(")
    mod._compile(source,ref)
    return mod.exports
}

async function run(id,level,seconds,plan={},push=30) {
    const {HSGameDataAPI,prepareC15Forges} = await build()
    const base = require(require(ref).source(id,push).file)
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    api._updateGameData(base.start)
    const m = prepareC15Forges(api,base.start,base.entry,base.initial)(plan)
    const raw = await variant(level,seconds).reference(id,push,m.steps)
    if (raw.after.wowAbyssals!==m.remaining || raw.farm.corruption!==level || raw.farm.seconds!==seconds)
        throw Error('Paid wallet or farm mismatch')
    return {id,level,seconds,plan,spent:m.spent,record:raw.record,entry:raw.entryPayout,exit:raw.exitPayout,
        payout:raw.farm.payout,completions:raw.farm.snapshot.challengecompletions.slice(1,11),manual:raw.farm.manual}
}
module.exports = {run}
if (require.main===module) {
    const [id,level,seconds='60',plan='{}',push='30'] = process.argv.slice(2)
    run(id,+level,+seconds,JSON.parse(plan),+push).then(r=>{console.log(JSON.stringify(r));process.exit()})
        .catch(e=>{console.error(e);process.exit(1)})
}
