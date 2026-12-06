// Replay a timed C15 visit on a copy of a save. JSON on stdout can be consumed by other tools.
const fs = require('node:fs')
const { readSaveFile } = require('./lib/game.cjs')

const usage = [
    'Usage: node scripts/harness/c15-push.cjs <game save or HS backup> <seconds> [candidates.json] [--strategy=staged|saved-auto] [--tick-ms=N | --trace=file.json] [--no-final-sac]',
    'The default staged push controls lower challenges and ant sacrifices. saved-auto follows the save settings.',
    'Without a candidates file, runs the hold baseline.',
    'Use --tick-ms to change the game tick duration, or --trace to replay captured native callback timing.',
    'Use --no-final-sac to repeat the staged push with the same preparation and no final score sacrifices.',
    'A candidates file contains an array of plans. Each spend amount is a raw hepteract budget.',
    'Example: [{"name":"Accelerator and Challenge","spend":{"accelerator":1e12,"challenge":1e12}}]',
    'Prepare the matching offline assets with: node scripts/tools/update-game.cjs --replay-assets',
].join('\n')

async function main(args) {
    if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
        console.log(usage)
        return
    }
    const positional = args.filter(arg => !arg.startsWith('--'))
    const flags = args.filter(arg => arg.startsWith('--'))
    if (positional.length < 2 || positional.length > 3) throw new Error(usage)
    const [saveFile, duration, candidatesFile] = positional
    const options = {}
    let traceFile
    const seen = new Set()
    for (const flag of flags) {
        const [key] = flag.split('=')
        if (seen.has(key)) throw new Error('Duplicate option: ' + key)
        seen.add(key)
        if (/^--strategy=(staged|saved-auto)$/.test(flag)) options.strategy = flag.slice('--strategy='.length)
        else if (/^--tick-ms=\d+(?:\.\d+)?$/.test(flag)) options.tickMilliseconds = Number(flag.slice('--tick-ms='.length))
        else if (key === '--trace' && flag.startsWith('--trace=') && flag.length > '--trace='.length) traceFile = flag.slice('--trace='.length)
        else if (flag === '--no-final-sac') options.policyOptions = { finalSacrifices: false }
        else throw new Error(usage)
    }
    if (options.strategy === 'saved-auto' && options.policyOptions) {
        throw new Error('--no-final-sac applies to the staged strategy.')
    }
    const seconds = Number(duration)
    if (!duration.trim() || !Number.isFinite(seconds) || seconds <= 0) {
        throw new Error('Enter a positive, finite duration in real seconds.')
    }
    if (traceFile) {
        if (options.tickMilliseconds !== undefined) throw new Error('Choose either --tick-ms or --trace.')
        const captured = JSON.parse(fs.readFileSync(traceFile, 'utf8'))
        if (captured?.seconds !== undefined && captured.seconds !== seconds) {
            throw new Error('The trace duration must match the requested push duration.')
        }
        options.trace = Array.isArray(captured) ? captured : captured?.trace
        if (!Array.isArray(options.trace)) throw new Error('Expected a JSON trace or a capture containing a trace array.')
    }
    const { save } = readSaveFile(saveFile)
    if (typeof save !== 'string' || !save.trim()) throw new Error('Expected a game export or an HS backup containing a save.')
    const candidates = candidatesFile ? JSON.parse(fs.readFileSync(candidatesFile, 'utf8')) : []
    if (!Array.isArray(candidates)) throw new Error('The candidates file must contain a JSON array.')
    const { simulateC15Push } = require('./lib/c15-simulator.cjs')
    const results = await simulateC15Push({ save, seconds, candidates, ...options })
    console.log(JSON.stringify(results, null, 2))
}

main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
