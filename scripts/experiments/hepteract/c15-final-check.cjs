const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSaveFile } = require('../../harness/lib/game.cjs')
const { captureC15Trace, simulateC15Push } = require('../../harness/lib/c15-simulator.cjs')

async function main() {
    const entries = fs.readFileSync(path.join(__dirname,'../../../local', 'c15-save-index.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse)
    for (const hash of process.argv.slice(2)) {
        const { save } = readSaveFile(entries.find(row => row.hash === hash).file)
        const base = { save, seconds: 30, strategy: 'staged' }
        const capture = await captureC15Trace(base)
        const replay = (await simulateC15Push({ ...base, trace: capture.trace })).baseline
        const isPre = capture.start.antiquitiesRuneLevel === 0
        const control = isPre ? (await simulateC15Push({ ...base, trace: capture.trace, policyOptions: { finalSacrifices: false } })).baseline : null
        const result = { hash, capture, replay, control }
        fs.writeFileSync(path.join(__dirname,'../../../local', 'harness-out/c15-validation', 'final-' + hash + '.json'), JSON.stringify(result))
        const summarize = row => ({ score: row.end.score, record: row.exit.recordedScore, reward: row.exit.hepteractRewardMultiplier,
            sacs: row.push.sacrifices.map(sac => [sac.phase, sac.elapsedMilliseconds]) })
        console.log(JSON.stringify({ hash, events: capture.trace.length, capture: summarize(capture), replay: summarize(replay),
            control: control && summarize(control) }))
        assert.deepEqual(replay.start, capture.start)
        assert.deepEqual(replay.exit, capture.exit)
        assert.deepEqual(replay.push, capture.push)
        assert.equal(replay.end.score, capture.end.score)
        if (control) assert.deepEqual(control.push.challenges, capture.push.challenges)
    }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
