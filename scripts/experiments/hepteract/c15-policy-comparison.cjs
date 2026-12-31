const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { readSaveFile } = require('../../harness/lib/game.cjs')
const { simulateC15Push } = require('../../harness/lib/c15-simulator.cjs')

async function main() {
    const [hash, duration, mode, tick] = process.argv.slice(2)
    const saves = fs.readFileSync(path.join(__dirname,'../../../local', 'c15-save-index.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse)
    const entry = saves.find(row => row.hash === hash)
    assert.ok(entry)
    const { save } = readSaveFile(entry.file)
    const output = path.join(__dirname,'../../../local', 'harness-out', 'c15-validation', ['policy', hash, duration, mode, tick].filter(Boolean).join('-') + '.json')
    const result = await simulateC15Push({save, seconds: Number(duration), strategy: mode === 'saved-auto' ? mode : 'staged',
        policyOptions: {finalSacrifices: mode !== 'no-final'}, tickMilliseconds: tick ? Number(tick) : undefined, candidates: []})
    fs.writeFileSync(output, JSON.stringify(result))
    const { initial, end, exit } = result.baseline
    console.log(JSON.stringify({ hash, mode, duration, initial:initial.recordedScore, score:end.score, exit, report:output }))
}

main().catch(error => { console.error(error); process.exitCode = 1 })
