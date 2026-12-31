// Optional active play inside an already-entered C15. The native game determines
// affordability, completion counts and sacrifice rewards.
function createC15PushPolicy(native, endMilliseconds, options = {}) {
    const {
        lowerChallengeMilliseconds = 1_200,
        warmupSacrificeMilliseconds = 4_500,
        scoreSacrificeMilliseconds,
        finalSacrifices = true
    } = options
    const positive = value => Number.isFinite(value) && value > 0
    if (!positive(lowerChallengeMilliseconds) || !positive(warmupSacrificeMilliseconds)
        || (scoreSacrificeMilliseconds !== undefined && !positive(scoreSacrificeMilliseconds))
        || typeof finalSacrifices !== 'boolean') {
        throw new RangeError('C15 push timings must be positive finite milliseconds, and finalSacrifices must be a boolean.')
    }

    // Entering a reincarnation challenge resets C1–C5, so finish the reincarnation pass first.
    const challengeOrder = [10, 9, 8, 7, 6, 1, 2, 3, 4, 5]
    const maxWarmupSacrifices = 2
    const scoreRecoveryMilliseconds = 250
    const challenges = []
    const sacrifices = []
    const checkpoints = []
    let nextCheckpoint = 1000
    let scoreStarted
    let plateauAt
    let phase = 'start'
    let pass
    let remainingChallenges
    let attempt
    let deadline
    let nextSacrifice
    let warmupSpacing
    let warmupCount = 0
    let warmupImproved = false
    let finalSacrificeStop

    const completions = index => native.player().challengecompletions[index]
    const activeChallenge = index => native.player().currentChallenge[index <= 5 ? 'transcension' : 'reincarnation']
    const available = index => (native.lowerChallengeUnlocked?.(index) ?? true) && completions(index) < native.maxChallenge(index)

    function finishChallenge(elapsed) {
        const { index, started, before, cap } = attempt
        let completed = completions(index)
        if (activeChallenge(index) === index) {
            native.settleLower(index)
            if (activeChallenge(index) === index) throw new Error(`The game did not leave C${index} in the C15 push.`)
            completed = Math.max(completed, completions(index))
        }
        challenges.push({ pass, index, started, finished: elapsed, before, completed, cap })
        attempt = undefined
    }

    function beginPass(name, cutoff) {
        pass = name
        deadline = cutoff
        // Keep all pending transcensions in the queue. An intervening reincarnation entry can reset them.
        remainingChallenges = [...challengeOrder]
    }

    function challengePassComplete(elapsed) {
        if (attempt) {
            const { index, cap, cutoff } = attempt
            if (activeChallenge(index) === index && completions(index) < cap && elapsed < cutoff) return false
            finishChallenge(elapsed)
        }
        if (elapsed < deadline) {
            const eligible = remainingChallenges.filter(available)
            while (remainingChallenges.length > 0) {
                const index = remainingChallenges.shift()
                if (!available(index)) continue
                const cap = native.maxChallenge(index)
                // Share the remaining pass time so a single expensive challenge cannot consume it all.
                const fairShare = Math.max(5, Math.floor((deadline - elapsed) / eligible.length / 5) * 5)
                attempt = { index, started: elapsed, before: completions(index), cap,
                    cutoff: Math.min(deadline, elapsed + lowerChallengeMilliseconds, elapsed + fairShare) }
                native.enterLower(index)
                if (activeChallenge(index) !== index) throw new Error(`The game did not enter C${index} in the C15 push.`)
                return false
            }
        }
        return true
    }

    function beginWarmup(elapsed) {
        phase = 'warmup'
        deadline = Math.min(endMilliseconds * 0.5, elapsed + warmupSacrificeMilliseconds * 3)
        warmupSpacing = Math.max(50, Math.min(warmupSacrificeMilliseconds, (deadline - elapsed) / maxWarmupSacrifices))
        nextSacrifice = elapsed + warmupSpacing
    }

    function beginScore(elapsed) {
        phase = 'score'
        scoreStarted = elapsed
        // One late sacrifice gives the ants time to build up. Leave time for
        // post-sacrifice production to recover. An explicit interval repeats instead.
        const recovery = Math.min(10_000, Math.max(1000, (endMilliseconds - elapsed) * 0.1))
        nextSacrifice = scoreSacrificeMilliseconds === undefined
            ? Math.max(elapsed + 1000, endMilliseconds - recovery)
            : elapsed + scoreSacrificeMilliseconds
    }

    function sacrifice(elapsed, stage) {
        const before = native.player()
        const { offerings, obtainium, rareFragments, talismanShards, antSacrificeTimerReal } = before
        const immortalELO = before.ants.immortalELO
        native.sacrificeAnts()
        const after = native.player()
        if (after.antSacrificeTimerReal >= antSacrificeTimerReal) {
            throw new Error('The game refused a ready ant sacrifice in the C15 push.')
        }
        const improved = after.offerings.gt(offerings) || after.obtainium.gt(obtainium)
            || after.rareFragments.gt(rareFragments) || after.talismanShards.gt(talismanShards)
            || after.ants.immortalELO > immortalELO
        sacrifices.push({
            phase: stage,
            elapsedMilliseconds: elapsed,
            waitedSeconds: antSacrificeTimerReal,
            antiquitiesRuneLevel: after.runeLevels[6] ?? 0,
            improved
        })
        return improved
    }

    function warmupComplete(elapsed) {
        // A real browser tick can cross the halfway mark. Honor a sacrifice due at that mark
        // on the first callback that can perform it, while there is still time to retry challenges.
        if (elapsed >= nextSacrifice && nextSacrifice <= deadline && elapsed < endMilliseconds * 0.65 && native.antReady()) {
            warmupImproved = sacrifice(elapsed, 'warmup') || warmupImproved
            warmupCount++
            // Keep the second deadline even if the first fell between two game ticks.
            nextSacrifice = Math.min(deadline, nextSacrifice + warmupSpacing)
        }
        return elapsed >= deadline || warmupCount >= maxWarmupSacrifices
    }

    function update(elapsed) {
        // Keep observing after active play stops. A flat record can hide a rising visit score.
        if (native.score && elapsed >= nextCheckpoint) {
            const player = native.player()
            const checkpoint = {
                elapsedMilliseconds: elapsed, score: native.score(), recordedScore: player.challenge15Exponent,
                antiquitiesRuneLevel: player.runeLevels[6], completions: player.challengecompletions.slice(1, 11),
                capped: phase === 'done' && !challengeOrder.some(available)
            }
            checkpoints.push(checkpoint)
            // Three settled observations, with the same rune level, within one part per billion.
            // This is a practical stopping rule, not a mathematical ceiling.
            const recent = checkpoints.slice(-3)
            if (recent.length === 3 && checkpoint.antiquitiesRuneLevel > 0 && checkpoint.score > 0
                && recent.every(point => point.capped && point.antiquitiesRuneLevel === checkpoint.antiquitiesRuneLevel
                    && Math.abs(point.score / checkpoint.score - 1) <= 1e-9)) {
                plateauAt ??= elapsed
            }
            const step = elapsed < 5000 ? 1000 : elapsed < 30_000 ? 5000 : elapsed < 120_000 ? 15_000 : 60_000
            nextCheckpoint = (Math.floor(elapsed / step) + 1) * step
        }
        if (phase === 'done') return
        if (elapsed >= endMilliseconds) {
            if (attempt) finishChallenge(elapsed)
            phase = 'done'
            finalSacrificeStop ??= 'push-ended'
            return
        }
        if (phase === 'start') {
            const player = native.player()
            player.autoChallengeRunning = false
            player.retrychallenges = true
            player.ants.toggles.autoSacrificeEnabled = false
            beginPass('initial', endMilliseconds * 0.3)
            for (const index of [player.currentChallenge.transcension, player.currentChallenge.reincarnation]) {
                if (index > 0 && activeChallenge(index) === index) {
                    attempt = { index, started: elapsed, before: completions(index), cap: native.maxChallenge(index) }
                    finishChallenge(elapsed)
                }
            }
            phase = 'challenges'
        }
        if (phase === 'challenges') {
            if (!challengePassComplete(elapsed)) return
            if (challengeOrder.some(available)) beginWarmup(elapsed)
            else beginScore(elapsed)
        }
        if (phase === 'warmup') {
            if (!warmupComplete(elapsed)) return
            beginPass('revisit', endMilliseconds * 0.65)
            phase = 'revisit'
        }
        if (phase === 'revisit') {
            if (warmupImproved && !challengePassComplete(elapsed)) return
            beginScore(elapsed)
        }
        if (phase === 'score') {
            // Owning an unlock does not confer the rune's effects. Check the actual level each tick,
            // including when the player's native rune automation buys it during this visit.
            if (!finalSacrifices || native.player().runeLevels[6] > 0 || elapsed > endMilliseconds - scoreRecoveryMilliseconds) {
                finalSacrificeStop = !finalSacrifices ? 'disabled' : native.player().runeLevels[6] > 0
                    ? 'aoag-active' : 'score-recovery'
                phase = 'done'
            } else if (elapsed >= nextSacrifice && native.antReady()) {
                sacrifice(elapsed, 'score')
                if (scoreSacrificeMilliseconds === undefined) {
                    finalSacrificeStop = 'late-sacrifice'
                    phase = 'done'
                } else nextSacrifice = elapsed + scoreSacrificeMilliseconds
            }
        }
    }

    return {
        update,
        plateauReached: () => plateauAt !== undefined,
        summary: () => ({ challenges, sacrifices, scoreStarted, finalSacrificeStop, checkpoints, plateauAt })
    }
}

module.exports = { createC15PushPolicy }
