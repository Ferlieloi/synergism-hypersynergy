const assert = require('node:assert/strict')
const test = require('node:test')
const { advanceC15Simulation, advanceC15Trace } = require('../harness/lib/c15-replay.cjs')

function recordReplay(ranges, tickMilliseconds) {
    let elapsed = ranges[0][0]
    let simulatedSeconds = 0
    const ticks = []
    const callbacks = []
    const actions = {
        setElapsed(milliseconds) { elapsed = milliseconds },
        tick(seconds) {
            simulatedSeconds += seconds
            ticks.push([elapsed, seconds])
        },
        slow() { callbacks.push([elapsed, 'slow', ticks.length]) },
        fast() { callbacks.push([elapsed, 'fast', ticks.length]) },
        talismans() { callbacks.push([elapsed, 'talismans', ticks.length]) },
    }
    for (const [start, end] of ranges) advanceC15Simulation(start, end, actions, tickMilliseconds)
    return { ticks, callbacks, simulatedSeconds }
}

test('replays 5 ms game ticks and uses native callback order at shared deadlines', () => {
    const result = recordReplay([[0, 1000]])
    assert.equal(result.ticks.length, 200)
    assert.ok(result.ticks.every(([elapsed, seconds], index) => elapsed === (index + 1) * 5 && seconds === 0.005))
    assert.ok(Math.abs(result.simulatedSeconds - 1) < 1e-12)
    assert.deepEqual(result.callbacks.filter(([, name]) => name === 'slow').map(([elapsed]) => elapsed),
        [200, 400, 600, 800, 1000])
    assert.deepEqual(result.callbacks.filter(([, name]) => name === 'fast').map(([elapsed]) => elapsed),
        Array.from({ length: 20 }, (_, index) => 50 * (index + 1)))
    assert.deepEqual(result.callbacks.filter(([, name]) => name === 'talismans').map(([elapsed]) => elapsed),
        [250, 500, 750, 1000])
    assert.deepEqual(result.callbacks.filter(([elapsed]) => elapsed === 1000),
        [[1000, 'slow', 200], [1000, 'fast', 200], [1000, 'talismans', 200]])
})

test('replaying successive chunks preserves native deadlines and accounts for a final partial tick', () => {
    const end = 251.25
    const uninterrupted = recordReplay([[0, end]])
    const chunked = recordReplay([[0, 50], [50, 200], [200, 250], [250, 250], [250, end]])
    assert.deepEqual(chunked, uninterrupted)
    assert.deepEqual(chunked.ticks.slice(-2), [[250, 0.005], [end, 0.00125]])
    assert.deepEqual(chunked.callbacks.slice(-2), [[250, 'fast', 50], [250, 'talismans', 50]])
    assert.ok(Math.abs(chunked.simulatedSeconds - end / 1000) < 1e-12)
})

test('daily rollover and periodic updates run before the active push policy observes the tick', () => {
    const calls = []
    advanceC15Simulation(29_995, 30_000, {
        setElapsed: time => calls.push(['clock', time]),
        tick: seconds => calls.push(['tick', seconds]),
        daily: () => calls.push(['daily']),
        slow: () => calls.push(['slow']),
        fast: () => calls.push(['fast']),
        talismans: () => calls.push(['talismans']),
        afterTick: time => calls.push(['policy', time])
    })
    assert.deepEqual(calls, [
        ['clock', 30_000], ['tick', 0.005], ['daily'], ['slow'], ['fast'], ['talismans'], ['policy', 30_000]
    ])
})

test('calendar builds use native midnight instead of the 30 s poll and update ledgers before the policy', () => {
    let elapsed = 29_995
    const calls = []
    const record = kind => () => calls.push([elapsed, kind])
    const actions = {
        setElapsed: time => { elapsed = time },
        tick() {}, slow() {}, fast() {},
        dailyDelay: () => (elapsed < 30_003 ? 30_003 : 86_430_003) - elapsed,
        daily: record('daily'),
        talismans: record('talismans'),
        quarks: record('quarks'),
        afterTick: record('policy')
    }
    advanceC15Simulation(elapsed, 30_000, actions)
    advanceC15Simulation(elapsed, 31_000, actions)
    assert.deepEqual(calls.slice(0, 5), [
        [30_000, 'talismans'], [30_000, 'quarks'], [30_000, 'policy'], [30_003, 'daily'], [30_003, 'policy']
    ])
    assert.deepEqual(calls.filter(([, name]) => name === 'daily' || name === 'quarks'),
        [[30_000, 'quarks'], [30_003, 'daily'], [31_000, 'quarks']])
    for (const delay of [0, -1, NaN, Infinity]) {
        assert.throws(() => advanceC15Simulation(0, 1000, { dailyDelay: () => delay }), /daily reset deadline/)
    }
})

test('handles a zero-length replay and rejects invalid time ranges', () => {
    assert.deepEqual(recordReplay([[0, 0], [200, 200]]), { ticks: [], callbacks: [], simulatedSeconds: 0 })
    for (const range of [[-1, 0], [5, 0], [NaN, 0], [0, NaN], [0, Infinity], [Infinity, Infinity]]) {
        assert.throws(() => recordReplay([range]))
    }
})

test('a slower cadence keeps native update deadlines and aligned batches preserve tick durations', () => {
    const seven = recordReplay([[0, 58]], 7)
    assert.deepEqual(seven.ticks.slice(-3), [[49, 0.007], [56, 0.007], [58, 0.002]])
    assert.deepEqual(seven.callbacks, [[50, 'fast', 7]])
    const thirtyThree = recordReplay([[0, 1712.5]], 33)
    assert.deepEqual(recordReplay([[0, 990], [990, 1712.5]], 33), thirtyThree)
    assert.deepEqual(thirtyThree.ticks.slice(-2), [[1683, 0.033], [1712.5, 0.0295]])
    for (const tick of [0, -1, 0.5, Infinity, NaN]) assert.throws(() => recordReplay([[0, 58]], tick))
})

test('a trace keeps real callback order and does not synthesize ticks at batch boundaries', () => {
    const trace = [
        { atMilliseconds: 12, kind: 'slow' },
        { atMilliseconds: 12, kind: 'tick', dtMilliseconds: 2.5 },
        { atMilliseconds: 12, kind: 'fast' },
        { atMilliseconds: 19, kind: 'tick', dtMilliseconds: 9.5 },
        { atMilliseconds: 20, kind: 'talismans' },
        { atMilliseconds: 20, kind: 'quarks' }
    ]
    const calls = []
    const actions = {
        setElapsed: time => calls.push(['clock', time]),
        tick: seconds => calls.push(['tick', seconds]),
        quarks: () => calls.push(['quarks']),
        slow: () => calls.push(['slow']),
        fast: () => calls.push(['fast']),
        talismans: () => calls.push(['talismans']),
        afterTick: time => calls.push(['policy', time])
    }
    const next = advanceC15Trace(trace, 0, 15, actions)
    assert.equal(next, 3)
    assert.deepEqual(calls, [
        ['clock', 12], ['slow'], ['tick', 0.0025], ['fast'], ['policy', 12], ['clock', 15]
    ])
    calls.length = 0
    assert.equal(advanceC15Trace(trace, next, 21, actions), trace.length)
    assert.deepEqual(calls, [
        ['clock', 19], ['tick', 0.0095], ['policy', 19], ['clock', 20], ['talismans'], ['quarks'], ['policy', 20], ['clock', 21]
    ])
})
