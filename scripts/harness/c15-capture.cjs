// Capture the real browser timer cadence on a fresh isolated copy of a save.
const { readSaveFile } = require('./lib/game.cjs')

const usage = [
    'Usage: node scripts/harness/c15-capture.cjs <game save or HS backup> <seconds> [--strategy=staged|saved-auto]',
    'Runs the original adaptive browser tick, using the save’s lower-challenge and ant automation by default.',
    'Writes JSON containing the normalized timer trace, starting and ending state, and native C15 exit result.',
    'Prepare the matching offline assets with: node scripts/tools/update-game.cjs --replay-assets'
].join('\n')

async function main(args) {
    if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
        console.log(usage)
        return
    }
    if (args.length < 2 || args.length > 3) throw new Error(usage)
    const [saveFile, duration, strategyFlag] = args
    if (strategyFlag !== undefined && !/^--strategy=(staged|saved-auto)$/.test(strategyFlag)) throw new Error(usage)
    const strategy = strategyFlag?.slice('--strategy='.length)
    const seconds = Number(duration)
    if (!duration.trim() || !Number.isFinite(seconds) || seconds <= 0) {
        throw new Error('Enter a positive, finite duration in real seconds.')
    }
    const { save } = readSaveFile(saveFile)
    const { captureC15Trace } = require('./lib/c15-simulator.cjs')
    console.log(JSON.stringify(await captureC15Trace({ save, seconds, strategy }), null, 2))
}

main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
