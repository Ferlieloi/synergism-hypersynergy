const assert = require('node:assert/strict')
const path = require('node:path')
const {read} = require('../corr-iteration/predict.cjs')
const {folder,source} = require('../c15-manual-reference.cjs')
const build = require('./test-c15-production.cjs')

async function main(){
    const {HSGameDataAPI, farmPayout, forecastFarm, adviseFarm, outgoingCount, sacrificeWarning} = await build()
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    const rows = require(path.join(folder,'manual-checks.json'))
    let count=0, zero=0, worst=0
    function quote(p,actual,label) {
        const estimate=farmPayout(api,p)
        const error=actual ? Math.abs(estimate/actual-1) : estimate
        assert.ok(error < 1e-10,label+' '+estimate+' vs '+actual)
        count++
        if(!actual) zero++
        worst=Math.max(worst,error)
    }
    const ids=[...new Set(rows.map(r=>r.id))]
    for (const file of [...ids.map(id=>source(id,30).file),...rows.map(r=>path.join(folder,r.file))]) {
        const b=require(file)
        quote(b.after,b.entryPayout,b.id+' entrance')
        quote(b.farm.snapshot,b.farm.payout,b.id+' ordinary')
    }
    console.log({ids:ids.length,count,zero,worst})
    const keys=['bcb2aba-50','2aca985-63','483d704-60','9a08e30-58','10ee527-45','722e093-45','ccf9a65-135']
    for (const seconds of [60,219]) for(const key of keys) {
        const name = key+(seconds===60?'-4100':'-full')
        const b=read(name)
        const p=b.initial, before=JSON.stringify(p)
        const real=b.stages[0].data
        const level=b.levels[0]
        api._updateGameData(p)
        const advice=await adviseFarm(api,p,seconds,level)
        assert.equal(JSON.stringify(p),before)
        assert.ok(Math.abs((p.ascensionCount+outgoingCount(api,p))/real.ascensionCount-1)<1e-12)
        quote(p,b.stages[0].prior,key+' current')
        quote(real,b.payout,key+' farm')
        const farm=advice.farm
        const diff=farm.payout/b.payout-1
        console.log(key,seconds,farm.mode,'C10',farm.completions[9],real.challengecompletions[10],'error %',(100*diff).toFixed(4))
        assert.ok(Math.abs(diff)<.015)
        assert.equal(farm.completions[9],real.challengecompletions[10])
        assert.equal(farm.counter,seconds*1e6)
        assert.equal(advice.currentPayout,farmPayout(api,p))
        if (key==='2aca985-63' || key==='722e093-45') {
            const alt=read(name+'-no-sac')
            assert.equal(alt.bundleSha256,b.bundleSha256)
            assert.equal(alt.stages[0].prior,b.stages[0].prior)
            assert.deepEqual(alt.stages[0].passes.at(-1),b.stages[0].passes.at(-1))
            assert.ok(alt.payout>b.payout)
            assert.ok(advice.warning)
            assert.ok(advice.manualFarm.payout > farm.payout)
            // The older off captures made no manual sacrifices.
            const off=await forecastFarm(api,alt.initial,seconds,level,{manualSacrifices:false})
            console.log('  Auto-sacrifice off, predicted/native %',((off.payout/farm.payout-1)*100).toFixed(3),((alt.payout/b.payout-1)*100).toFixed(3))
            assert.ok(Math.abs(off.payout/alt.payout-1)<.04)
            assert.equal(sacrificeWarning(farm,{...off,payout:farm.payout*1.001}),undefined)
            assert.equal(sacrificeWarning(farm,{...off,completions:[...farm.completions.slice(0,9),0]}),undefined)
            assert.equal(sacrificeWarning(farm,{...off,payout:farm.payout*.9}),undefined)
        } else assert.equal(advice.warning,undefined)
    }
    for (const [prefix,policies] of [
        ['2aca985-63',['manual','0.1','0.5','1']],['2aca985-64',['manual']],
        ['483d704-61',['manual']],['9a08e30-59',['manual']]
    ]) for (const policy of policies) {
        const b=read(prefix+'-4100-ants-'+policy)
        const advice=await adviseFarm(api,b.initial,60,b.levels[0])
        const error=advice.farm.payout/b.payout-1
        console.log(prefix,policy,'error %',(100*error).toFixed(3),'warning',!!advice.warning)
        assert.equal(advice.farm.completions[9],b.stages[0].data.challengecompletions[10])
        assert.ok(Math.abs(error)<.02)
        assert.equal(!!advice.warning,policy==='0.1')
    }
    const post=read('722e093-45-full').initial
    await assert.rejects(forecastFarm(api,post,60,46),/precision/)
    await assert.rejects(forecastFarm(api,post,59,45),/60 seconds/)
    await assert.rejects(forecastFarm(api,read('21d5b8d-59-full').initial,60,59),/Exalt/)
    const zeroLevel=read('2aca985-0,63-full').stages[0].data
    assert.equal(farmPayout(api,zeroLevel),0)
    if(process.argv.includes('--search')){
        const actual=Array.from({length:11},(_,i)=>read('2aca985-0,'+(55+i)+'-full')).sort((a,b)=>b.payout-a.payout)
        const winner=await forecastFarm(api,zeroLevel,219)
        console.log('From level 0, predicted/observed winner',winner.level,actual[0].levels[1])
        assert.equal(winner.level,actual[0].levels[1])
        assert.ok(Math.abs(winner.payout/actual[0].payout-1)<.005)
        for(const b of actual.slice(1)){
            const level=b.levels[1]
            const other=await forecastFarm(api,zeroLevel,219,level)
            assert.ok(other.payout < winner.payout,'forecast prefers '+level)
            assert.equal(other.completions[9],b.stages[1].data.challengecompletions[10])
            if (b.payout===0) assert.equal(other.payout,0)
            else assert.ok(Math.abs(other.payout/b.payout-1)<.005,'wrong relative payout at '+level)
            console.log(level,'predicted/actual % of winner',(100*other.payout/winner.payout).toFixed(2),(100*b.payout/actual[0].payout).toFixed(2))
        }
    }
    for (const key of ['483d704-0,61-full','9a08e30-0,59-full','2aca985-64-4100','2aca985-64-4100-no-sac']){
        const b=read(key)
        const start=b.stages.at(-2)?.data??b.initial
        const seconds=b.sweep.reduce((n,visit)=>n+visit+100,0)/100
        const forecast=await forecastFarm(api,start,seconds,b.levels.at(-1),{manualSacrifices:false})
        const observed=b.stages.at(-1).data.challengecompletions
        assert.equal(forecast.completions[9],observed[10])
        assert.ok(Math.abs(forecast.completions[8]-observed[9])<=1)
        assert.ok(Math.abs(forecast.payout/b.payout-1)<.02)
        console.log(key,'C10',observed[10],'payout error %',(100*(forecast.payout/b.payout-1)).toFixed(4))
    }
    console.log('Farm checks passed')
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
