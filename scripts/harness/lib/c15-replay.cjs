// Deterministic play-window scheduling and candidate handling. These functions are also run
// inside the game's isolated browser context, with the installed game's own functions supplied.

function advanceC15Simulation(startMilliseconds, endMilliseconds, actions, tickMilliseconds = 5) {
    if (!Number.isFinite(startMilliseconds) || !Number.isFinite(endMilliseconds)
        || startMilliseconds < 0 || endMilliseconds < startMilliseconds) {
        throw new RangeError('The replay window must use finite, increasing elapsed times.')
    }
    if (!Number.isSafeInteger(tickMilliseconds) || tickMilliseconds < 1) {
        throw new RangeError('The tick duration must be a positive whole number of milliseconds.')
    }

    let elapsed = startMilliseconds
    let lastTick = startMilliseconds
    const nextAt = period => (Math.floor(elapsed / period) + 1) * period
    while (elapsed < endMilliseconds) {
        const next = Math.min(endMilliseconds, nextAt(tickMilliseconds), nextAt(50), nextAt(200), nextAt(250), nextAt(30_000))
        actions.setElapsed(next)
        if (next % tickMilliseconds === 0 || next === endMilliseconds) {
            actions.tick((next - lastTick) / 1000)
            lastTick = next
        }
        if (next % 30_000 === 0) actions.daily?.()
        if (next % 200 === 0) actions.slow()
        if (next % 50 === 0) actions.fast()
        if (next % 250 === 0) actions.talismans()
        actions.afterTick?.(next)
        elapsed = next
    }
}

function advanceC15Trace(trace, startIndex, endMilliseconds, actions) {
    let index = startIndex
    while (index < trace.length && trace[index].atMilliseconds <= endMilliseconds) {
        const { atMilliseconds } = trace[index]
        actions.setElapsed(atMilliseconds)
        do {
            const event = trace[index++]
            if (event.kind === 'tick') actions.tick(event.dtMilliseconds / 1000)
            else actions[event.kind]?.()
        } while (trace[index]?.atMilliseconds === atMilliseconds)
        actions.afterTick?.(atMilliseconds)
    }
    actions.setElapsed(endMilliseconds)
    return index
}

function installC15ReplayClock({ nativePerformance = false } = {}) {
    const NativeDate = globalThis.Date
    const realDateNow = NativeDate.now.bind(NativeDate)
    const realPerformanceNow = performance.now.bind(performance)
    const realRandom = Math.random
    let baseTime
    let basePerformanceTime
    let elapsed = 0
    let liveStart
    let state = 0
    const elapsedTime = () => liveStart === undefined ? elapsed : elapsed + realPerformanceNow() - liveStart
    const now = () => baseTime === undefined ? realDateNow() : Math.floor(baseTime + elapsedTime())
    const ReplayDate = new Proxy(NativeDate, {
        apply: () => new NativeDate(now()).toString(),
        construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
        get: (target, key) => key === 'now' ? now : Reflect.get(target, key)
    })
    globalThis.Date = ReplayDate
    // The browser's timer worker compares its real performance clock to the page's.
    // Leave those clocks aligned when recording the native scheduling cadence.
    if (!nativePerformance) {
        Object.defineProperty(performance, 'now', {
            value: () => baseTime === undefined ? realPerformanceNow() : basePerformanceTime + elapsedTime()
        })
    }
    Math.random = () => {
        if (baseTime === undefined) return realRandom()
        // Mulberry32. Native game save-seeded streams still use their own generators.
        state = (state + 0x6D2B79F5) >>> 0
        let value = Math.imul(state ^ state >>> 15, state | 1)
        value ^= value + Math.imul(value ^ value >>> 7, value | 61)
        return ((value ^ value >>> 14) >>> 0) / 4294967296
    }
    return {
        now,
        start(time, seed) {
            baseTime = time
            basePerformanceTime = realPerformanceNow()
            state = seed
        },
        runLive() { liveStart ??= realPerformanceNow() },
        setElapsed(milliseconds) {
            elapsed = milliseconds
            liveStart = undefined
        }
    }
}

function createC15Replay(native, clock, advance, followTrace, forgeKeys, createPolicy) {
    let elapsedMilliseconds = 0
    let tickMilliseconds
    let trace
    let traceIndex = 0
    let policy

    function snapshot() {
        const player = native.player()
        const coins = player.coinsThisAscension
        const coinLog10 = coins.log10()
        const score = native.score()
        if (!(Number.isFinite(coinLog10) || coins.eq(0)) || !Number.isFinite(score)) {
            throw new RangeError('The game returned an invalid Challenge 15 coin total or score.')
        }
        return {
            elapsedSeconds: elapsedMilliseconds / 1000,
            coinsThisAscensionLog10: coins.eq(0) ? null : coinLog10,
            scoreMultiplier: native.scoreMultiplier(),
            score,
            recordedScore: player.challenge15Exponent,
            hepteractRewardMultiplier: native.reward(),
            hepteractsUnlocked: player.unlocks.hepteracts,
            autoRecord: native.autoRecord(),
            ascensionChallenge: player.currentChallenge.ascension,
            transcensionChallenge: player.currentChallenge.transcension,
            reincarnationChallenge: player.currentChallenge.reincarnation,
            ascensionCounter: player.ascensionCounter,
            corruption: player.corruptions.used,
            stock: player.wowAbyssals,
            antiquitiesRuneLevel: player.runeLevels[6],
            hepteractCostMultiplier: native.craftPenalty(),
            forge: Object.fromEntries(forgeKeys.map(key => [key, {
                unlocked: native.unlocked(key),
                balance: player.hepteracts[key].BAL,
                capacity: native.capacity(key),
                expansions: player.hepteracts[key].TIMES_CAP_EXTENDED
            }]))
        }
    }

    function applyCandidate(candidate) {
        const player = native.player()
        const available = player.wowAbyssals
        const spending = candidate.spend ?? {}
        const balances = candidate.balances ?? {}
        const budgets = Object.values(spending)
        const total = budgets.reduce((sum, budget) => sum + budget, 0)
        // Balance edits are useful for sensitivity checks. Spending always goes through native auto-craft.
        if (total > available) throw new RangeError(`Candidate "${candidate.name}" exceeds the available hepteract stock (${available}).`)
        if (total > 0 && player.highestSingularityCount < 1) {
            throw new RangeError(`Candidate "${candidate.name}" requires forge Auto Craft, unlocked after the first singularity.`)
        }

        const spentByType = {}
        for (const key of forgeKeys) {
            if (spending[key] > 0 || Object.hasOwn(balances, key)) {
                if (!native.unlocked(key)) throw new RangeError(`Candidate "${candidate.name}" uses the locked ${key} forge.`)
            }
            if (spending[key] > 0) {
                spentByType[key] = native.craft(key, Math.min(spending[key], player.wowAbyssals))
            }
            if (Object.hasOwn(balances, key)) {
                const forge = player.hepteracts[key]
                const capacity = native.capacity(key)
                if (balances[key] > capacity) {
                    // Set the minimum capacity that could hold this hypothetical balance.
                    const expansions = Math.ceil(Math.log2(balances[key] / capacity))
                    forge.TIMES_CAP_EXTENDED += expansions
                    if (balances[key] > native.capacity(key)) forge.TIMES_CAP_EXTENDED += 1
                    if (!Number.isFinite(native.capacity(key))) throw new RangeError(`The hypothetical ${key} capacity is too large.`)
                }
                forge.BAL = balances[key]
            }
        }
        const spent = Object.values(spentByType).reduce((sum, debit) => sum + debit, 0)
        return { available, spent, remaining: player.wowAbyssals, spentByType }
    }

    function requireC15() {
        if (native.player().currentChallenge.ascension !== 15) {
            throw new Error('The game did not stay in Challenge 15. Check that it is unlocked in the starting save.')
        }
    }

    return {
        async load(save, timestamp, seed) {
            const decoded = native.normalizeSave(save, timestamp)
            clock.start(decoded.timestamp, seed)
            await native.load(decoded.save)
        },
        prepare(candidate, configuration) {
            const { endMilliseconds, strategy, policyOptions } = configuration
            tickMilliseconds = configuration.tickMilliseconds
            trace = configuration.trace
            const player = native.player()
            const initial = snapshot()
            // Keep a single push without letting old rules spend or restart it. All lower reset automation stays enabled.
            player.autoAscend = false
            for (const craft of Object.values(player.hepteracts)) craft.AUTO = false
            player.overfluxOrbsAutoBuy = false
            const purchase = applyCandidate(candidate)
            if (player.currentChallenge.ascension !== 15) {
                const confirmation = player.toggles[31]
                player.toggles[31] = false
                try {
                    native.enter()
                } finally {
                    player.toggles[31] = confirmation
                }
            }
            requireC15()
            const start = snapshot()
            if (strategy === 'staged') {
                policy = createPolicy(native, endMilliseconds, policyOptions)
                policy.update(0)
            }
            return { ...purchase, initial, start }
        },
        advance(endMilliseconds) {
            const actions = {
                tick: native.tick,
                slow: native.slow,
                fast: native.fast,
                talismans: native.talismans,
                daily: native.daily,
                setElapsed: clock.setElapsed,
                afterTick: policy?.update
            }
            if (trace) traceIndex = followTrace(trace, traceIndex, endMilliseconds, actions)
            else advance(elapsedMilliseconds, endMilliseconds, actions, tickMilliseconds)
            elapsedMilliseconds = endMilliseconds
            requireC15()
        },
        captureElapsed(milliseconds) {
            elapsedMilliseconds = milliseconds
            clock.setElapsed(milliseconds)
            requireC15()
        },
        capturePolicy(milliseconds) {
            policy?.update(milliseconds)
        },
        async finish() {
            requireC15()
            policy?.update(elapsedMilliseconds)
            const end = snapshot()
            // A native manual exit records the score even without the Auto shop upgrade and
            // also applies the game's own reset and payout where the player qualifies.
            const hepteractsEarned = await native.submit()
            const player = native.player()
            if (player.currentChallenge.ascension !== 0) throw new Error('The game did not exit Challenge 15.')
            return {
                end,
                push: policy?.summary() ?? null,
                exit: {
                    recordedScore: player.challenge15Exponent,
                    hepteractRewardMultiplier: native.reward(),
                    hepteractsUnlocked: player.unlocks.hepteracts,
                    hepteractsEarned,
                    stock: player.wowAbyssals
                }
            }
        }
    }
}

module.exports = { advanceC15Simulation, advanceC15Trace, installC15ReplayClock, createC15Replay }
