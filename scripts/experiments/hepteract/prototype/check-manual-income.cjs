const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const build = require('./test-c15-production.cjs')
const {source,folder} = require('../c15-manual-reference.cjs')
const read = file=>JSON.parse(fs.readFileSync(file))
const cases = read(path.join(folder,'manual-checks.json'))
const pct = (a,b)=>100*(a/b-1)
async function main(){
    const {HSGameDataAPI,prepareManualC15} = await build()
    const summaries = []
    for(const [id,plans] of Object.entries(Object.groupBy(cases,r=>r.id))){
        const file = source(id,30).file
        const base = read(file)
        const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
        api._updateGameData(base.start)
        const solve = prepareManualC15(api,base,3600)
        const rows = []
        assert.throws(()=>prepareManualC15(api,base,base.seconds),/horizon/)
        const supported=base.farm.c10>0 && base.farm.rate>0 && base.exitPayout===0
        for (const {name,plan,file:target} of [{name:'hold',plan:{},file:path.basename(file)},...plans]){
            const native = read(path.join(folder,target))
            const row = {name,native:native.native}
            rows.push(row)
            const began = performance.now()
            let result
            try {result=solve(plan)}
            catch(e){
                if (!e.message.includes('Different progression')) throw e
                assert.ok(id==='bcb2aba' && ['15','20'].includes(name))
                row.refused=e.message
                console.log(id,name,'native required')
                continue
            }
            const {prediction,income,spent} = result
            Object.assign(row,{ms:performance.now()-began,spent,fast:prediction.score,errorPct:pct(prediction.score,native.native)})
            assert.deepEqual(result.steps,native.steps)
            assert.equal(result.remaining,native.after.wowAbyssals)
            assert.equal(!!income,supported)
            assert.ok(prediction.record>=base.entry.challenge15Exponent)
            if (income) {
                if (name==='hold') assert.equal(income.gain,0)
                assert.equal(income.gain,(income.payout-base.entryPayout)-spent+(income.rate-base.farm.rate)*3570)
                row.c10=native.farm.c10
                row.oneLevelPerSecond=income.oneLevelIncome/3570
                assert.ok(native.farm.rate>0 && native.farm.c10>0)
                Object.assign(row,{entry:income.payout,nativeEntry:native.entryPayout,exit:native.exitPayout,
                    rate:income.rate,nativeRate:native.farm.rate,rateError:pct(income.rate,native.farm.rate)})
            }
            console.log(id,name,row.errorPct.toPrecision(4),row.rateError?.toPrecision(4)??'no rate',
                row.entry && pct(row.entry,row.nativeEntry).toPrecision(3))
        }
        const horizons = []
        if (rows.every(x=>x.rate)){
            for(const seconds of [300,900,1800,3600,14400,86400]){
                const values=rows.map(x=>({name:x.name,
                    native:(x.nativeEntry-base.entryPayout)+x.exit-x.spent+(x.nativeRate-base.farm.rate)*(seconds-30),
                    fast:(x.entry-base.entryPayout)-x.spent+(x.rate-base.farm.rate)*(seconds-30)}))
                const best = k=>values.reduce((a,b)=>a[k]>=b[k]?a:b)
                const n=best('native'), f=best('fast')
                const full=base.entryPayout+base.farm.rate*(seconds-30)+n.native
                const loss=100*(n.native-f.native)/full
                const sensitivity = Math.max(...rows.filter(x=>x.name===f.name || x.name===n.name)
                    .map(x=>x.oneLevelPerSecond))*(seconds-30)
                const close = f.fast-n.fast <= sensitivity
                horizons.push({seconds,fast:f.name,native:n.name,loss,close,values})
            }
            console.log(id,horizons.map(x=>x.native+'/'+x.fast).join(' '),'max loss',Math.max(...horizons.map(x=>x.loss)))
        }
        assert.equal(JSON.stringify(base),JSON.stringify(read(file)))
        summaries.push({id,rows,horizons,aoag:!!base.entry.runeLevels[6],singularity:base.start.singularityCount})
    }
    fs.writeFileSync(path.join(folder,'income-checks.json'),JSON.stringify(summaries,null,2))
    const checks=summaries.flatMap(x=>x.horizons)
    const misses=checks.filter(x=>x.native!==x.fast)
    const paid=summaries.flatMap(x=>x.rows.filter(r=>r.name!=='hold'))
    console.log(paid.length,'manual plans,',checks.length,'comparisons,',misses.length,'disagreements,',
        misses.filter(x=>x.close).length,'within one level')
    assert.equal(new Set(cases.map(x=>x.file)).size,43)
    assert.equal(paid.filter(x=>x.refused).length,2)
    assert.ok(paid.every(x=>x.refused || Math.abs(x.errorPct)<2))
    assert.equal(checks.length,48)
    assert.ok(misses.length<=4)
    for (const m of misses) {
        assert.ok(m.loss<.16,'Material change in net income at '+m.seconds)
        assert.ok(m.close,'Miss outside the one-level sensitivity at '+m.seconds)
    }
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
