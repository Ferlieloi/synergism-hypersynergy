// Sensitivity test. Keep actual costs, entry and exit payouts, and farming
// conditions fixed. Replace only the direct C15 factor in the farming rate.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const build = require('./test-c15-production.cjs')
const {compareC15Branches} = require('../../../harness/lib/c15-income.cjs')
const folder = path.resolve(__dirname,'../../../../local/harness-out/c15-validation/sweep442')
const read = file => JSON.parse(fs.readFileSync(path.join(folder,file+'.json')))
const action = plan => plan ? plan.id+(plan.push?' + C15':'') : 'hold'
async function main() {
    const {HSGameDataAPI,estimateC15Push,prepareC15Control,sampleC15Growth} = await build()
    const substitute = process.argv.includes('--predicted')
    const reports = []
    for (const hash of ['483d704','ccf9a65']) {
        const native = read('farm-'+hash)
        const {runs:[baseline],gameHash} = read(hash)
        assert.equal(gameHash,native.bundleSha256)
        assert.equal(native.baseline.end.score,baseline.score)
        const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
        api._updateGameData(baseline.entry)
        const control = baseline.entry.runeLevels[6]?undefined:prepareC15Control(api,baseline.entry,{
            hold:sampleC15Growth(baseline.hold,baseline.beforeScore),
            revisit:baseline.revisit && sampleC15Growth(baseline.revisit)})
        const fast = substitute ? read('predicted-'+hash) : structuredClone(native)
        assert.equal(fast.bundleSha256,native.bundleSha256)
        assert.deepEqual(fast.farmOnly.map(x=>[x.name,x.spent,x.farm]),native.farmOnly.map(x=>[x.name,x.spent,x.farm]))
        const plans = []
        assert.equal(fast.candidates.length,7)
        for (const [i,row] of [fast.baseline,...fast.candidates].entries()) {
            assert.equal(row.spent,fast.farmOnly[i].spent)
            assert.equal(row.exit.hepteractsEarned,0)
            const entry = row.push.entry
            api._updateGameData(entry)
            const estimate = estimateC15Push(api,entry,control)
            assert.ok(estimate.converged)
            const reward = score => api.createCalculationSnapshot({...entry,challenge15Exponent:score})
                .calculateChallenge15Reward('wowHepteracts')
            const reference = [native.baseline,...native.candidates][i]
            assert.equal(row.name,reference.name)
            assert.equal(row.spent,reference.spent)
            assert.equal(row.end.score,reference.end.score)
            const actual = reference.exit.hepteractRewardMultiplier
            assert.ok(Math.abs(reward(reference.exit.recordedScore)/actual-1)<1e-10)
            const predicted = reward(estimate.record)
            if (substitute) {
                assert.ok(Math.abs(row.exit.recordedScore/estimate.record-1)<1e-10, row.name+' incorrect record')
                assert.ok(Math.abs(row.exit.hepteractRewardMultiplier/predicted-1)<1e-10, row.name+' stale reward')
            } else row.farm.rate *= predicted/actual
            plans.push({name:row.name,spent:row.spent,native:row.end.score,fast:estimate.score,
                errorPct:100*(estimate.score/row.end.score-1),actual,predicted,
                nativeRate:reference.farm.rate,fastRate:row.farm.rate})
        }
        console.log(hash,plans.map(x=>[x.name,x.spent.toPrecision(3),x.errorPct.toPrecision(4)]))
        function rank(seconds) {
            const truth = compareC15Branches(native,seconds)
            const test = compareC15Branches(fast,seconds)
            assert.ok(!truth.incomplete && !test.incomplete)
            const picked = test.bestPlan
            const actual = picked ? truth.rankedPlans.find(p=>p.id===picked.id&&p.push===picked.push).netGain : 0
            const best = truth.bestPlan?.netGain ?? 0
            const income = truth.baselineIncome + best
            return {seconds,native:action(truth.bestPlan),fast:action(picked),
                lossPct:100*Math.max(0,best-actual)/income,netGainPct:100*best/truth.baselineIncome}
        }
        const samples = [300,900,1800,3600,14400,86400].map(rank)
        // Also check every second near a change of winner. The sample cost is
        // tiny compared with producing another pair of native farm traces.
        const windows = []
        let mismatches = 0, worst = null
        for (let seconds=60;seconds<=86400;seconds++) {
            const record = rank(seconds)
            if (record.native===record.fast) continue
            const tail = windows.at(-1)
            if (tail && tail.end+1===seconds && tail.fast===record.fast && tail.native===record.native) tail.end++
            else windows.push({start:seconds,end:seconds,native:record.native,fast:record.fast})
            mismatches++
            if (!worst || record.lossPct>worst.lossPct) worst = record
        }
        console.log(hash,samples.map(x=>[x.seconds,x.native,x.fast]),mismatches,worst)
        // A wrong winner at the reference horizons or a material loss around
        // a price crossover should fail even if the raw scores are close.
        for (const sample of samples) assert.equal(sample.fast,sample.native,hash+' at '+sample.seconds+' seconds')
        assert.ok(!worst || worst.lossPct<0.01,hash+' exceeded the observed income-loss tolerance')
        reports.push({hash,plans,samples,mismatches,worst,windows})
    }
    fs.writeFileSync(path.join(folder,substitute?'rankings-predicted.json':'rankings.json'),JSON.stringify(reports,null,2))
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
