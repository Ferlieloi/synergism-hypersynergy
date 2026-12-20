// Replay a timed C15 visit on a copy of a save. JSON on stdout can be consumed by other tools.
const fs = require('node:fs')
const { readSaveFile } = require('./lib/game.cjs')

const usage = [
    'Usage: node scripts/harness/c15-push.cjs <game save or HS backup> <seconds> [candidates.json] [--strategy=staged|saved-auto] [--tick-ms=N | --trace=file.json] [--no-final-sac]',
    'The default staged push controls lower challenges and ant sacrifices. saved-auto follows the save settings.',
    'Without a candidates file, runs the hold baseline.',
    'Use --tick-ms to change the game tick duration, or --trace to replay captured native callback timing.',
    'Staged pushes use one late score sacrifice before AOAG. Set --score-sac-ms=N for repeated sacrifices or --no-final-sac for none.',
    'Use --stop-at-plateau with fixed timing to end a capped post-AOAG push once the score stabilizes.',
    'Add --farm-seconds=N --horizon-seconds=N to compare one ordinary farming sample per branch, including skipping C15.',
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
        else if (flag === '--stop-at-plateau') options.stopAtPlateau = true
        else if (/^--score-sac-ms=\d+$/.test(flag)) options.policyOptions = { scoreSacrificeMilliseconds: Number(flag.split('=')[1]) }
        else if (/^--farm-seconds=\d+(?:\.\d+)?$/.test(flag)) options.farmSeconds = Number(flag.split('=')[1])
        else if (/^--horizon-seconds=\d+(?:\.\d+)?$/.test(flag)) options.horizonSeconds = Number(flag.split('=')[1])
        else throw new Error(usage)
    }
    if (seen.has('--no-final-sac') && seen.has('--score-sac-ms')) throw new Error('Choose a single score sacrifice option.')
    if (options.strategy === 'saved-auto' && options.policyOptions) {
        throw new Error('Score sacrifice options apply to the staged strategy.')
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
        options.traceBundleSha256 = captured?.bundleSha256
        if (!Array.isArray(options.trace)) throw new Error('Expected a JSON trace or a capture containing a trace array.')
    }
    const { save } = readSaveFile(saveFile)
    if (typeof save !== 'string' || !save.trim()) throw new Error('Expected a game export or an HS backup containing a save.')
    const candidates = candidatesFile ? JSON.parse(fs.readFileSync(candidatesFile, 'utf8')) : []
    if (!Array.isArray(candidates)) throw new Error('The candidates file must contain a JSON array.')
    const { simulateC15Push } = require('./lib/c15-simulator.cjs')
    const results = await simulateC15Push({ save, seconds, candidates, ...options })
    for (const candidate of results.candidates) {
        if (candidate.zeroSpendForges.length) {
            console.error(`${candidate.name} spent zero hepteracts on ${candidate.zeroSpendForges.join(', ')}. Check the budget and forge capacity.`)
        }
    }
    console.log(JSON.stringify(results, null, 2))
}

main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
