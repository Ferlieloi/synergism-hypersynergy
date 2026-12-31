const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const build = require('./test-c15-production.cjs')
const folder = process.argv[2] || path.resolve(__dirname, '../../../../local/harness-out/c15-validation')
const read = file => JSON.parse(fs.readFileSync(path.join(folder, file)))
async function main() {
    const { estimateC15Push, sampleC15Growth, HSGameDataAPI, prepareC15Control } = await build()
    const files = fs.readdirSync(folder).filter(x => /^diag-.*-(30|120)-25-(base-0|paid-\d+|trio-1|scale-[123]|check-\d+).json$/.test(x))
    const rows = []
    for (const file of files) {
        const control = file.match(/-(scale|check)-/) ? file.replace(/-\d+\.json$/, '-0.json') : file.replace(/(trio|paid)-\d+/, 'base-0')
        if (file.endsWith('paid-0.json') && files.includes(control)) continue
        const sampleFile = file.replace(/(base|paid|trio|scale|check)-\d+/, 'trio-0')
        const base = read(fs.existsSync(path.join(folder, sampleFile)) ? sampleFile :
            fs.existsSync(path.join(folder, control)) ? control : file.replace(/paid-\d+/, 'paid-0'))
        const actual = read(file)
        if (/check-[12]/.test(file) && !actual.spent) {
            assert.equal(actual.end.score,base.end.score, 'An unfilled plan should reproduce the baseline')
            continue
        }
        const entry = actual.push.snapshots[0].player
        const original = JSON.stringify(entry)
        assert.equal(base.spent, 0)
        assert.equal(actual.end.elapsedSeconds, base.end.elapsedSeconds)
        const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
        api._updateGameData(entry)
        let started = performance.now()
        const controlGrowth = base.push.snapshots.at(-1).player
        const sacrifice = base.push.sacrifices.findLast(x => x.phase === 'score')
        const before = sacrifice && base.push.snapshots.findLast(x => x.ms <= sacrifice.elapsedMilliseconds)?.player
        const samples = {hold:sampleC15Growth(controlGrowth,before)}
        const revisit = base.push.challenges.find(x => x.pass === 'revisit' && x.index === 6)
        if (revisit) {
            const sample = base.push.snapshots.filter(x => x.ms <= revisit.started + 25).at(-1).player
            const c6 = sampleC15Growth(sample)
            // Use the control's recovered C1–5 counts before C6 exits, not the zeros just after entry.
            const counts = base.push.frames.findLast(f => f.challenge === 6 && f.ms <= revisit.finished).c
            c6.fields.challengecompletions = [0, ...counts, ...sample.challengecompletions.slice(11)]
            samples.revisit = c6
        }
        let result
        try {
            // Test the independent estimate without making any control data available.
            try {
                result = estimateC15Push(api, entry)
            } catch (error) {
                if (!error.message.includes('no-purchase control')) throw error
                const calibrated = prepareC15Control(api, base.push.snapshots[0].player, samples)
                started = performance.now()
                result = estimateC15Push(api, entry, calibrated)
            }
        } catch (error) {
            if (!error.message.startsWith('Different progression')) throw error
            const row = {file, mode:'native-required', native:actual.end.score, fast:null, errorPct:null,
                aoag:[entry.runeLevels[6],actual.push.snapshots.at(-1).player.runeLevels[6]]}
            rows.push(row)
            console.log(file,row.mode,row.aoag.join('->'))
            continue
        }
        const ms = Math.round(performance.now()-started)
        assert.equal(JSON.stringify(entry),original)
        const relative = result.score / actual.end.score - 1
        const final = actual.push.snapshots.at(-1).player
        const row = {file, spent:actual.spent, mode:result.mode, native:actual.end.score, fast:result.score, errorPct:100*relative, ms,
            predicted:[result.completions[3],result.completions[10]],actual:[final.challengecompletions[3],final.challengecompletions[10]],incomplete:result.incomplete, iterations:result.iteration, converged:result.converged, peak:result.lower, aoag:[entry.runeLevels[6],final.runeLevels[6]]}
        rows.push(row)
        console.log(file,row.mode,row.errorPct.toPrecision(5)+'%',ms+'ms',row.predicted.join('/'),row.actual.join('/'))
    }
    assert.ok(rows.length, 'No native comparisons were found')
    fs.writeFileSync(path.join(folder,'growth-comparison.json'),JSON.stringify(rows,null,2))
    // These limits are regression checks on the measured saves, not confidence bounds for other players.
    for (const row of rows) {
        if (row.mode === 'native-required') {
            assert.ok(/bcb2aba-30-25-paid-[13]/.test(row.file), row.file)
            continue
        }
        assert.ok(row.converged && Number.isFinite(row.fast), row.file)
        assert.deepEqual(row.predicted, row.actual, row.file + ' C3/C10 count mismatch')
        const limit = row.mode === 'entry' ? 0.05 : 1.1
        assert.ok(Math.abs(row.errorPct) <= limit, row.file + ' exceeds its regression tolerance')
        if (row.file.includes('e633503')) assert.equal(row.peak, 6)
    }
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
