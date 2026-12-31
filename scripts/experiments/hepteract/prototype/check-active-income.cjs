// Explicit plan comparisons against independent, protected 60 s rebuilds.
// Each fresh browser replay runs in its own child so the replay hooks cannot
// leak into a later plan or into the predictor.
const assert = require('node:assert/strict')
const path = require('node:path')
const {promisify} = require('node:util')
const execFile = promisify(require('node:child_process').execFile)
const {source,folder} = require('../c15-manual-reference.cjs')
const build = require('./test-c15-production.cjs')
const cases = require(path.join(folder,'manual-checks.json'))
const checks = [
    ['ccf9a65',135,['challenge']],
    ['bcb2aba',51,['19']],
    ['483d704',60,['17','18','challenge']],
    ['2aca985',63,['chronos']],
    ['10ee527',47,['chronos']],
    ['312b0bf',47,['challenge']],
    ['722e093',47,['acceleratorBoost']]
]

async function main() {
    const {HSGameDataAPI,prepareActiveIncome,projectC15Control,forecastFarm} = await build()
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    const selected = process.argv.slice(2)
    if (selected.some(id=>!checks.some(([known])=>known===id))) throw Error('Unknown save ID')
    for (const [id,level,names] of checks) {
        if (selected.length && !selected.includes(id)) continue
        const start = require(source(id,30).file).start
        const original = JSON.stringify(start)
        api._updateGameData(start)
        const base = projectC15Control(api,start,30)
        assert.equal(base.farm,undefined)
        assert.equal(base.beforeScore,undefined)
        await assert.rejects(prepareActiveIncome(api,base,89),/60 seconds/)
        await assert.rejects(prepareActiveIncome(api,{...base,exitPayout:10},90),/zero C15 exit/)
        const {solve,evaluate} = await prepareActiveIncome(api,base,90)
        const rows = []
        const plans = names.map(name=>cases.find(r=>r.id===id && r.name===name))
        if (id==='bcb2aba') for (const reserve of [.01,.1]) {
            const abyss = base.initial.stock*reserve
            plans.push({name:'Chronos and two PU19 '+reserve,plan:{upgrades:[19,19],fundAbyss:true,
                spend:{abyss,chronos:(base.initial.stock-abyss)*(1-4*Number.EPSILON)}}})
        }
        for (const {name,plan} of [{name:'hold',plan:{}},...plans]) {
            const candidate = solve(plan)
            const projected = await evaluate(candidate)
            assert.equal(projected.holdLevel,level)
            assert.equal(projected.farm.seconds,60)
            assert.equal(projected.farm.mode,'simulation')
            const args = [require.resolve('../active-reference.cjs'),id,String(projected.farm.level),'60',JSON.stringify(plan)]
            const {stdout} = await execFile(process.execPath,args,{timeout:150000})
            const native = JSON.parse(stdout)
            assert.equal(native.spent,candidate.spent)
            assert.ok(projected.entryAscensionCount>=base.start.ascensionCount)
            if (id==='bcb2aba' && plan.spend?.chronos) {
                assert.ok(projected.entryAscensionCount>base.hold.ascensionCount*1e4)
            }
            assert.equal(native.exit,0)
            const error = projected.farm.payout/native.payout-1
            console.log(id,name,'C9/C10',projected.farm.completions.slice(8),native.completions.slice(8),
                'record ratio', (candidate.prediction.record/native.record).toFixed(4))
            assert.equal(projected.farm.completions[9],native.completions[9])
            assert.ok(Math.abs(projected.farm.completions[8]-native.completions[8])<=1)
            assert.ok(Math.abs(error)<.03,id+' '+name+' farm error '+error)
            // Two difficult neighbours expose failures that a capped winner hides.
            if (name==='hold' && (id==='ccf9a65' || id==='bcb2aba')) {
                const state = {...base.hold,challenge15Exponent:candidate.prediction.record,
                    currentChallenge:{ascension:0,transcension:0,reincarnation:0},
                    ants:{...base.hold.ants,toggles:start.ants.toggles}}
                const next = await forecastFarm(api,state,60,level+1)
                const comparison = await execFile(process.execPath,[args[0],id,String(level+1),'60','{}'],{timeout:150000})
                const actual = JSON.parse(comparison.stdout)
                assert.deepEqual(next.completions.slice(8),actual.completions.slice(8))
                assert.ok(actual.payout<native.payout && next.payout<projected.farm.payout)
                console.log(id,'next level',next.level,'C9/C10',next.completions.slice(8))
            }
            const control = rows[0]?.native ?? native
            const gain = (native.entry-control.entry)+(native.payout-control.payout)-native.spent
            if (name==='hold') assert.equal(projected.gain,0)
            assert.equal(Math.sign(projected.gain),Math.sign(gain))
            rows.push({name,native,projected,gain})
            console.log(id,name,projected.farm.level,'farm error %',(100*error).toFixed(3),'gain',projected.gain,gain)
        }
        assert.equal(JSON.stringify(start),original)
        const best = key=>[...rows].sort((a,b)=>key(b)-key(a))[0].name
        assert.equal(best(r=>r.projected.gain),best(r=>r.gain))
        console.log(id,'matched',best(r=>r.gain))
    }
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
