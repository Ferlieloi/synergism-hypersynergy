const assert = require('node:assert/strict')
const test = require('node:test')
const { createC15PushPolicy } = require('../harness/lib/c15-push-policy.cjs')

function runPolicy({ end = 2_000, aoagAt = Infinity, postAoag = false, atCaps = false, antGain = true,
    score = time => time, ...options } = {}) {
    const decimal = value => ({ value, gt: other => value > other.value })
    const player = {
        currentChallenge: { ascension: 15, transcension: 0, reincarnation: 0 },
        challengecompletions: Array(16).fill(atCaps ? 2 : 0),
        autoChallengeRunning: true,
        retrychallenges: false,
        ants: { toggles: { autoSacrificeEnabled: true }, immortalELO: 0 },
        runeLevels: { 6: Number(postAoag) },
        // The platonic upgrade owns the unlock, but the effective rune can still be level zero.
        platonicUpgrades: { 20: 1 },
        offerings: decimal(0),
        obtainium: decimal(0),
        rareFragments: decimal(0),
        talismanShards: decimal(0),
        antSacrificeTimerReal: 0
    }
    let elapsed = 0
    let challengeEnteredAt
    const tier = index => index <= 5 ? 'transcension' : 'reincarnation'
    const native = {
        player: () => player,
        score: () => score(elapsed),
        lowerChallengeUnlocked: index => index === 10 || index === 2,
        maxChallenge: () => 2,
        enterLower(index) {
            if (index >= 6) player.challengecompletions.fill(0, 1, 6)
            player.currentChallenge[tier(index)] = index
            challengeEnteredAt = elapsed
        },
        settleLower(index) { player.currentChallenge[tier(index)] = 0 },
        antReady: () => player.antSacrificeTimerReal >= 0.05,
        sacrificeAnts() {
            if (antGain) player.offerings = decimal(player.offerings.value + 1)
            player.antSacrificeTimerReal = 0
        }
    }
    const policy = createC15PushPolicy(native, end, {
        lowerChallengeMilliseconds: 30,
        warmupSacrificeMilliseconds: 50,
        scoreSacrificeMilliseconds: 300,
        ...options
    })
    policy.update(0)
    while (elapsed < end) {
        const previous = elapsed
        elapsed = Math.min(end, elapsed + 5)
        player.antSacrificeTimerReal += (elapsed - previous) / 1000
        if (elapsed >= aoagAt) player.runeLevels[6] = 1
        const lower = player.currentChallenge.reincarnation || player.currentChallenge.transcension
        if (elapsed - challengeEnteredAt >= 10 && (lower === 2 || lower === 10 && player.offerings.value > 0)) {
            player.challengecompletions[lower] = 2
        }
        policy.update(elapsed)
        assert.equal(player.currentChallenge.ascension, 15, 'all scheduled actions preserve C15')
    }
    return { player, ...policy.summary() }
}

test('after all challenges cap, only a pre-AOAG score sacrifice has a purpose', () => {
    const post = runPolicy({ atCaps: true, postAoag: true })
    assert.deepEqual(post.sacrifices, [])
    assert.equal(post.finalSacrificeStop, 'aoag-active')
    const pre = runPolicy({ atCaps: true })
    assert.ok(pre.sacrifices.length > 0)
    assert.ok(pre.sacrifices.every(sac => sac.phase === 'score'))
})

test('default pre-AOAG scoring leaves recovery after one long sacrifice and respects mid-push acquisition', () => {
    const options = { atCaps: true, end: 30_000, scoreSacrificeMilliseconds: undefined }
    const pre = runPolicy(options)
    assert.deepEqual(pre.sacrifices.map(sac => sac.elapsedMilliseconds), [27_000])
    assert.equal(pre.finalSacrificeStop, 'late-sacrifice')
    const post = runPolicy({ ...options, aoagAt: 25_000 })
    assert.equal(post.sacrifices.length, 0)
    assert.equal(post.finalSacrificeStop, 'aoag-active')
    assert.equal(post.checkpoints.at(-1).score, 30_000)
    assert.equal(post.checkpoints.at(-1).antiquitiesRuneLevel, 1)
    assert.deepEqual(runPolicy({ ...options, end: 900 }).sacrifices, [])
})

test('a plateau needs capped challenges, an active rune and three stable visit scores', () => {
    const options = { atCaps: true, end: 5000, postAoag: true, score: time => time < 2000 ? 50 : 100 }
    assert.equal(runPolicy(options).plateauAt, 4000)
    assert.equal(runPolicy({ ...options, postAoag: false }).plateauAt, undefined)
    assert.equal(runPolicy({ ...options, atCaps: false, antGain: false }).plateauAt, undefined)
    assert.equal(runPolicy({ ...options, score: time => 100 + time * 1e-8 }).plateauAt, undefined)
    assert.equal(runPolicy({ ...options, postAoag: false, aoagAt: 4000 }).plateauAt, undefined)
})

test('rounding the first warm-up to a game tick still allows the second sacrifice at halfway', () => {
    const result = runPolicy({ lowerChallengeMilliseconds: 35, warmupSacrificeMilliseconds: 4500 })
    const warmups = result.sacrifices.filter(sacrifice => sacrifice.phase === 'warmup')
    assert.deepEqual(warmups.map(sacrifice => sacrifice.elapsedMilliseconds), [525, 1000])
})

test('honors a warm-up deadline between native ticks on the next callback', () => {
    const result = runPolicy({ end: 2014, lowerChallengeMilliseconds: 35, warmupSacrificeMilliseconds: 4500 })
    const warmups = result.sacrifices.filter(sacrifice => sacrifice.phase === 'warmup')
    assert.equal(warmups.length, 2)
    assert.equal(warmups[1].elapsedMilliseconds, 1010)
})

test('completes lower challenges first, warms up ants, and retries unfinished progress after real gains', () => {
    const result = runPolicy()
    assert.deepEqual(result.challenges.map(({ pass, index, completed }) => [pass, index, completed]),
        [['initial', 10, 0], ['initial', 2, 2], ['revisit', 10, 2], ['revisit', 2, 2]])
    const [initialReincarnation, initialTranscension, revisitReincarnation, revisitTranscension] = result.challenges
    const warmups = result.sacrifices.filter(sacrifice => sacrifice.phase === 'warmup')
    const score = result.sacrifices.filter(sacrifice => sacrifice.phase === 'score')
    assert.equal(warmups.length, 2)
    assert.equal(initialReincarnation.finished - initialReincarnation.started, 30)
    assert.ok(initialTranscension.finished < warmups[0].elapsedMilliseconds)
    assert.ok(revisitReincarnation.started >= warmups[1].elapsedMilliseconds)
    assert.ok(revisitTranscension.finished < score[0].elapsedMilliseconds)
    assert.ok(score.every(sacrifice => sacrifice.elapsedMilliseconds <= 1_750))
    assert.equal(result.player.currentChallenge.reincarnation, 0)
    assert.equal(result.player.currentChallenge.transcension, 0)
    assert.equal(result.player.autoChallengeRunning, false)
    assert.equal(result.player.ants.toggles.autoSacrificeEnabled, false)
})

test('skips a second challenge pass when warmup sacrifices do not improve the account', () => {
    const result = runPolicy({ antGain: false })
    assert.deepEqual(result.challenges.map(challenge => challenge.pass), ['initial', 'initial'])
    assert.ok(result.sacrifices.some(sacrifice => sacrifice.phase === 'warmup' && !sacrifice.improved))
})

test('effective rune level gates the long sacrifice phase, including acquisition mid-push', () => {
    const pre = runPolicy()
    const post = runPolicy({ postAoag: true })
    const acquired = runPolicy({ aoagAt: 600 })
    const isScore = sacrifice => sacrifice.phase === 'score'
    assert.ok(pre.sacrifices.filter(isScore).length > 1, 'owning the unlock with rune level zero is still pre-AoAG')
    assert.equal(post.sacrifices.filter(isScore).length, 0)
    assert.equal(post.sacrifices.filter(sacrifice => sacrifice.phase === 'warmup').length, 2)
    assert.equal(post.finalSacrificeStop, 'aoag-active')
    assert.equal(acquired.sacrifices.filter(isScore).length, 1)
    assert.equal(acquired.finalSacrificeStop, 'aoag-active')
})

test('the long-sacrifice counterfactual keeps the same preparations, and short runs honor their time limit', () => {
    const normal = runPolicy()
    const disabled = runPolicy({ finalSacrifices: false })
    assert.deepEqual(disabled.challenges, normal.challenges)
    assert.deepEqual(disabled.sacrifices, normal.sacrifices.filter(sacrifice => sacrifice.phase === 'warmup'))
    assert.equal(disabled.finalSacrificeStop, 'disabled')

    const short = runPolicy({ end: 15.25 })
    assert.ok(short.challenges.every(challenge => challenge.finished <= 15.25))
    assert.equal(short.sacrifices.length, 0)
    assert.equal(short.player.currentChallenge.reincarnation, 0)
    assert.equal(short.player.currentChallenge.transcension, 0)
})
