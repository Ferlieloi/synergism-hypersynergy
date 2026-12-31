// One-off reproducibility check against a real save in independently seeded Chrome realms.
const assert = require('node:assert/strict')
const { decodeSave, readSaveFile } = require('../../harness/lib/game.cjs')

const seconds = Number(process.argv[3] || 0.25125)

function comparable(result) {
    const { initial, start, end, exit, available, remaining, spent, spentByType, push } = result
    return { initial, start, end, exit, available, remaining, spent, spentByType, push }
}

async function main() {
    const { simulateC15Push } = require('../../harness/lib/c15-simulator.cjs')
    const { save } = readSaveFile(process.argv[2])
    const player = decodeSave(save)
    const stock = player.wowAbyssals
    const candidates = [
        { name: 'identical' },
        { name: 'challenge', spend: { challenge: stock / 10 } },
        { name: 'accelerator', spend: { accelerator: stock / 10 } },
    ]
    const pairs = [candidates, [...candidates].reverse()]
    const runs = []
    for (const plans of pairs) {
        runs.push(await simulateC15Push({ save, seconds, candidates: plans }))
    }

    const [first, second] = runs
    assert.deepEqual(comparable(first.baseline), comparable(second.baseline), 'restarted baseline matches exactly')
    for (const [index, plan] of candidates.entries()) {
        const row = first.candidates[index]
        assert.deepEqual(comparable(row), comparable(second.candidates[candidates.length - index - 1]),
            `${plan.name}: reversing the order preserves all snapshots and spend accounting`)
        assert.deepEqual(row.initial, first.baseline.initial, `${plan.name}: initial state matches the baseline`)
        assert.equal(row.start.ascensionChallenge, 15, `${plan.name}: entered C15`)
        assert.equal(row.end.ascensionChallenge, 15, `${plan.name}: stayed in C15`)
        assert.equal(row.end.elapsedSeconds, seconds, `${plan.name}: all elapsed time replayed`)
    }
    assert.deepEqual(comparable(first.candidates[0]), comparable(first.baseline), 'hold matches baseline')
    assert.ok(first.candidates[1].spent > 0 && first.candidates[2].spent > 0, 'both funded plans spent resources')
    assert.ok(first.candidates[1].start.scoreMultiplier > first.baseline.start.scoreMultiplier,
        'the Challenge purchase altered the simulated starting score multiplier')
    console.log(JSON.stringify({
        singularity: player.singularityCount,
        saveAoag: player.runeLevels?.[6],
        elapsed: seconds,
        rows: [first.baseline, ...first.candidates].map(row => ({
            name: row.name,
            spent: row.spent,
            start: row.start.scoreMultiplier,
            score: row.end.score,
            record: row.exit.recordedScore,
            reward: row.exit.hepteractRewardMultiplier,
            antiquitiesRuneLevel: row.end.antiquitiesRuneLevel,
            hepteractCostMultiplier: row.end.hepteractCostMultiplier,
            policy: { attempts: row.push?.challenges.length, sacrifices: row.push?.sacrifices.length,
                stoppingReason: row.push?.finalSacrificeStop }
        }))
    }))
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
