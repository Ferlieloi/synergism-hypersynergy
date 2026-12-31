const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const build = require('./test-c15-production.cjs')
const dir = path.resolve(__dirname,'../../../../local/harness-out/c15-validation/sweep442')
const tolerance = 2
const pct = (a,b) => 100*(a/b-1)
async function main() {
    const {HSGameDataAPI,estimateC15Push,sampleC15Growth,prepareC15Control} = await build()
    const rows = [], skipped = []
    const files = fs.readdirSync(dir).filter(x=>/^[a-f0-9]{7}\.json$/.test(x))
    for (const file of files) {
        const {hash,runs,skipped:reason,gameHash} = JSON.parse(fs.readFileSync(path.join(dir,file)))
        assert.equal(gameHash,'79f17eb136fdfc72f6de23f511a657a49b7f6602b4bb0d38263d4c3a94dfb25f')
        const baseline = runs[0]
        if (reason) skipped.push({hash,reason})
        const original = JSON.stringify(runs)
        const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
        api._updateGameData(baseline.entry)
        let control, baselineScore
        function predict(entry) {
            api._updateGameData(entry)
            if (!control) {
                try { return estimateC15Push(api,entry) }
                catch (err) {
                    if (!err.message.includes('no-purchase control')) throw err
                    const {hold,beforeScore,revisit} = baseline
                    control = prepareC15Control(api, baseline.entry, {hold:sampleC15Growth(hold,beforeScore),
                        revisit:revisit && sampleC15Growth(revisit)})
                }
            }
            return estimateC15Push(api,entry,control)
        }
        for (const run of runs) {
            const {entry,score:native,name,spent} = run
            assert.ok(native > 0 && Number.isFinite(native))
            if (run !== baseline && !spent) {
                skipped.push({hash,name,reason:'zero spend'})
                continue
            }
            const row = {hash,sing:entry.singularityCount,phase:entry.runeLevels[6]?'post':'pre',name,spent,native,
                rune:[entry.runeLevels[6],run.finalRune]}
            rows.push(row)
            try {
                const start = performance.now()
                const result = predict(entry)
                const ms = Math.round(performance.now()-start)
                if (run === baseline) baselineScore = result.score
                assert.ok(Number.isFinite(result.score) && result.score>0)
                const multiplier = score => api.createCalculationSnapshot({...entry,
                    challenge15Exponent:Math.max(entry.challenge15Exponent,score)}).calculateChallenge15Reward('wowHepteracts')
                row.fastReward = multiplier(result.score)
                row.nativeReward = multiplier(native)
                row.rewardErrorPct = pct(row.fastReward, row.nativeReward)
                Object.assign(row,{ms,mode:result.mode,fast:result.score,errorPct:pct(result.score,native),
                    incomplete:result.incomplete,converged:result.converged,peak:result.lower,
                    predicted:[result.completions[3],result.completions[10]],actual:[run.finalCounts[3],run.finalCounts[10]]})
                if (spent && baselineScore) {
                    row.nativeGain = pct(native,baseline.score)
                    row.fastGain = pct(result.score,baselineScore)
                    row.relativeGainError = pct(result.score/baselineScore,native/baseline.score)
                }
            } catch (e) {
                if (e.code === 'ERR_ASSERTION') throw e
                row.reason = e.message
            }
        }
        if (baselineScore && runs.length>1) assert.equal(predict(baseline.entry).score,baselineScore,hash+' control drifted')
        assert.equal(JSON.stringify(runs),original,hash+' mutated')
    }
    const isMiss = x=>!x.converged || !(Math.abs(x.errorPct)<=tolerance)
    const summary = []
    for (const phase of ['pre','post']) for (const name of ['hold','challenge','trio']) {
        const group = rows.filter(x=>x.phase===phase && x.name===name)
        if (!group.length) continue
        const errors = group.filter(x=>x.fast).map(x=>Math.abs(x.errorPct)).sort((a,b)=>a-b)
        summary.push({phase,name,n:group.length,passed:group.filter(x=>!isMiss(x)).length,
            median:errors[Math.floor(errors.length/2)],worst:errors.at(-1),sings:[...new Set(group.map(x=>x.sing))].sort((a,b)=>a-b)})
    }
    console.log(files.length,'saves', rows.length,'comparisons',skipped.length,'skipped')
    for (const s of summary) console.log(s.phase,s.name,s.passed+'/'+s.n,s.median?.toPrecision(3),s.worst?.toPrecision(3),s.sings.join())
    for (const x of rows.filter(isMiss)) console.log(x.hash,x.sing,x.phase,x.name,x.errorPct?.toPrecision(5),x.reason??'',x.rune.join('->'))
    const rankings = [], pairs = []
    for (const [hash,group] of Object.entries(Object.groupBy(rows,x=>x.hash))) {
        if (group.length<2 || group.some(x=>!x.converged)) continue
        for (const [i,a] of group.entries()) for (const b of group.slice(i+1)) {
            const relative = (x,y) => Math.abs(x/y-1)<1e-12 ? 0 : Math.sign(x-y)
            const disagreement = relative(a.fastReward,b.fastReward)!==relative(a.nativeReward,b.nativeReward)
            pairs.push({hash,phase:a.phase,options:[a.name,b.name],disagreement,
                spread:100*Math.abs(a.nativeReward-b.nativeReward)/Math.max(a.nativeReward,b.nativeReward)})
        }
        const winner = field => group.reduce((a,b)=>a[field]>=b[field]?a:b)
        const best = winner('nativeReward'), predicted = winner('fastReward')
        const raw = winner('fast'), native = winner('native')
        rankings.push({hash,phase:group[0].phase,n:group.length,rawChoice:raw.name,rawBest:native.name,
            scoreLoss:100*(1-raw.native/native.native),choice:predicted.name,best:best.name,
            rewardLoss:100*(1-predicted.nativeReward/best.nativeReward),
            allTied:group.every(x=>x.nativeReward===best.nativeReward)})
    }
    for (const phase of ['pre','post']) {
        const r = rankings.filter(x=>x.phase===phase)
        console.log(phase,r.length,'sets',r.filter(x=>x.n===3).length,'both bought',
            r.filter(x=>x.allTied).length,'ties',r.filter(x=>x.scoreLoss>0).length,'raw misses',
            Math.max(0,...r.map(x=>x.scoreLoss)),'worst score loss',
            r.filter(x=>x.rewardLoss>0).length,'reward misses',Math.max(0,...r.map(x=>x.rewardLoss)),'worst reward loss')
    }
    fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify({summary,rows,rankings,pairs,skipped},null,2))
    if (!process.argv.includes('--partial')) {
        assert.equal(files.length,54,'Incomplete native replay set')
        assert.ok(!rows.some(isMiss),'Out-of-tolerance predictions or unresolved cases')
        assert.equal(rows.length,121,'Changed spending or missing candidate')
        assert.equal(rankings.length,39)
        for (const r of rankings) assert.ok(r.rewardLoss < 1e-9, r.hash+' downgraded the top reward')
        for (const p of pairs) assert.ok(!p.disagreement || p.spread < 0.01,p.hash+' changed a separated pair')
    }
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
