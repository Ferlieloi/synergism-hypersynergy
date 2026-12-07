// This function runs inside the same disposable game realm as the replay bridge.
function createC15Capture(replay, clock, resetScheduler) {
    let started = false
    let active
    let result

    function record(kind, fields = {}, final = false) {
        const wallMilliseconds = performance.now() - active.wallStart
        const atMilliseconds = final ? active.end : Math.min(active.end, wallMilliseconds)
        const previous = active.trace.at(-1)
        // Replay runs the staged policy once after each group with the same timestamp.
        if (previous && previous.atMilliseconds !== atMilliseconds) replay.capturePolicy(previous.atMilliseconds)
        active.trace.push({ atMilliseconds, kind, ...fields })
        return wallMilliseconds
    }

    function finish(end, trace, wallMilliseconds) {
        active = undefined
        replay.captureElapsed(end)
        replay.finish().then(
            value => { result = { value: { wallMilliseconds, trace, ...value } } },
            error => { result = { error: error.message } }
        )
    }

    return {
        begin(seconds) {
            if (started) throw new Error('This game context already started a Challenge 15 capture.')
            started = true
            clock.runLive()
            resetScheduler()
            active = { end: seconds * 1000, elapsed: 0, wallStart: performance.now(), trace: [] }
        },
        tick(seconds, nativeTick) {
            if (!active) return
            const remaining = active.end - active.elapsed
            const milliseconds = Math.min(remaining, seconds * 1000)
            active.elapsed = milliseconds === remaining ? active.end : active.elapsed + milliseconds
            try {
                const final = active.elapsed === active.end
                const wallMilliseconds = record('tick', { dtMilliseconds: milliseconds }, final)
                nativeTick(milliseconds / 1000)
                if (final) finish(active.end, active.trace, wallMilliseconds)
            } catch (error) {
                active = undefined
                result = { error: error.message }
            }
        },
        interval(kind, callback) {
            if (!active) return
            try {
                record(kind)
                callback()
            } catch (error) {
                active = undefined
                result = { error: error.message }
            }
        },
        result: () => result
    }
}

module.exports = { createC15Capture }
