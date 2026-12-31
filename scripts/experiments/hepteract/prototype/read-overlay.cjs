const fs = require('node:fs')
const path = require('node:path')

// Add the C15 declarations to the actual Live predictor so the two searches
// always share the same ranking logic, interfaces and simulation tick length.
module.exports = file => {
    const name = path.basename(file)
    const source = fs.readFileSync(path.join(__dirname, name), 'utf8')
    if (name !== 'hs-corruption-prediction.ts') return source
    // Allow a shorter final visit in the private farm simulation. Default searches stay unchanged.
    const live = fs.readFileSync(file, 'utf8')
    const signature = 'detailed = false): CorruptionPrediction {'
    const loop = 'for (const duration of sweep)'
    const step = 'STARTUP_TICK_SECONDS : 0.25'
    const idle = 'Math.min(remaining, 0.25 / resolution)'
    if (![signature,loop,step,idle].every(k=>live.includes(k))) throw Error('Review farm sweep overlay')
    return live.replace(signature, 'detailed = false, visits?: readonly number[], interval = 0.25): CorruptionPrediction {')
        .replace(step, 'STARTUP_TICK_SECONDS : interval')
        .replace(idle, 'Math.min(remaining, interval / resolution)')
        .replace(loop, 'for (const duration of visits ?? sweep)') + '\n' + source
}
