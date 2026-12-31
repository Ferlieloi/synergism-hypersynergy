const MAX_WORKERS = 12

// Count simulators only. Leave room for the coordinator and the game.
// Device memory, when exposed, is a coarse capacity hint, never free RAM.
function workerOptions({ hardwareConcurrency, deviceMemory }, requested) {
    const threads = Number.isSafeInteger(hardwareConcurrency) && hardwareConcurrency > 0 ? hardwareConcurrency : 4
    const memoryLimit = deviceMemory > 0 && deviceMemory <= 4 ? (deviceMemory <= 2 ? 2 : 4) : MAX_WORKERS
    const maximum = Math.min(memoryLimit, Math.max(2, threads - 2))
    const automatic = Math.min(maximum, 6, Math.max(2, Math.ceil(threads / 2)))
    // A preference imported from a different PC may no longer fit.
    const selected = Number.isInteger(requested) && requested >= 2 && requested <= maximum ? requested : 0
    return { maximum, automatic, selected, count: selected || automatic }
}

module.exports = { MAX_WORKERS, workerOptions }
