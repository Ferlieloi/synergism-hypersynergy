// Matched-time diagnostic on a copy of the recorded run. Keep the warm-up slots and challenge retry;
// omit only the actual warm-up sacrifices, so the retry observes what waiting alone would have done.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSaveFile } = require('../../harness/lib/game.cjs')
const policyModule = require('../../harness/lib/c15-push-policy.cjs')
const realSource = policyModule.createC15PushPolicy.toString()
const hook = "warmupImproved = sacrifice(elapsed, 'warmup') || warmupImproved"
assert.equal(realSource.split(hook).length, 2)
const controlSource = realSource.replace(hook, 'warmupImproved = true')
policyModule.createC15PushPolicy = Function('return (' + controlSource + ')')()
const { simulateC15Push } = require('../../harness/lib/c15-simulator.cjs')

async function main() {
    const hash = process.argv[2]
    const folder = path.join(__dirname,'../../../local', 'harness-out', 'c15-validation')
    const recorded = JSON.parse(fs.readFileSync(path.join(folder, 'final-' + hash + '.json'), 'utf8')).capture
    const saves = fs.readFileSync(path.join(__dirname,'../../../local', 'c15-save-index.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse)
    const { save } = readSaveFile(saves.find(entry => entry.hash === hash).file)
    const result = await simulateC15Push({ save, seconds: recorded.seconds, trace: recorded.trace, strategy: 'staged' })
    const ctrl = result.baseline
    const initial = row => row.push.challenges.filter(c => c.pass === 'initial')
    assert.deepEqual(initial(recorded), initial(ctrl))
    const revisits = row => row.push.challenges.filter(c => c.pass === 'revisit').map(c => [c.index, c.completed])
    fs.writeFileSync(path.join(folder, 'warmup-control-' + hash + '.json'), JSON.stringify(ctrl))
    console.log(JSON.stringify({hash, actual: revisits(recorded), waiting: revisits(ctrl), gain: recorded.exit.hepteractRewardMultiplier/ctrl.exit.hepteractRewardMultiplier}))
}
main().catch(error => {console.error(error); process.exitCode=1})
