// All game invocations use isolated offline Chrome profiles. The default check only reads captures.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {promisify} = require('node:util')
const execFile = promisify(require('node:child_process').execFile)
const build = require('./test-c15-production.cjs')
const {source,folder} = require('../c15-manual-reference.cjs')
const reference = require.resolve('../c15-manual-reference.cjs')
async function main(){
    const {HSGameDataAPI,prepareC15Forges} = await build()
    const rows = [], queue = []
    const additional={
        '312b0bf':['challenge','accelerator','acceleratorBoost'],
        '0722844':['abyss','challenge','accelerator'],
        '21d5b8d':['abyss','challenge'],
        '10ee527':['chronos','multiplier','hyperrealism'],
        '722e093':['abyss','hyperrealism','acceleratorBoost']
    }
    for (const id of ['483d704','ccf9a65','e633503','2aca985','bcb2aba',...Object.keys(additional)]) {
        const base = JSON.parse(fs.readFileSync(source(id,30).file))
        const original = JSON.stringify(base)
        const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
        api._updateGameData(base.start)
        const craft = prepareC15Forges(api,base.start,base.entry,base.initial)
        const stock=base.start.wowAbyssals
        const minimum=id==='483d704'?craft({upgrades:[17],fundAbyss:true}).spent:0
        const reserve=f=>minimum+(stock-minimum)*f
        const mixed=f=>({upgrades:[17],fundAbyss:true,spend:{abyss:reserve(f),challenge:(stock-reserve(f))*(1-4*Number.EPSILON)}})
        const combos={
            'minMix17':{upgrades:[17],fundAbyss:true,spend:{challenge:(stock-minimum)*(1-4*Number.EPSILON)}},
            'oneMix17':mixed(.01),
            'tenMix17':mixed(.1),
            'oneBuffer17':{upgrades:[17],spend:{abyss:reserve(.01)}},
            'tenBuffer17':{upgrades:[17],spend:{abyss:reserve(.1)}},
            'buffer17':{spend:{abyss:stock*.2},upgrades:[17]},
            'mix17':{spend:{abyss:stock*.2,challenge:stock*.79},upgrades:[17]},
            'mix18':{spend:{challenge:stock*.98},upgrades:[18]},
            'mixBoth':{spend:{abyss:stock*.5,challenge:stock*.5},upgrades:[17,18]},
            'halfChallenge':{spend:{challenge:stock*.5}},
        }
        const options = additional[id] ?? (id==='483d704'?[...Object.keys(combos),'17','18','17,18','18,17','challenge','abyss','accelerator','acceleratorBoost','multiplier','hyperrealism']
            :id==='ccf9a65'?['challenge','multiplier']:id==='e633503'?['18']:id==='bcb2aba'?['15','19','20']:['chronos','abyss','challenge'])
        if (id==='2aca985') assert.deepEqual(craft({spend:{chronos:stock}}).steps,
            craft({spend:{chronos:.98*stock}}).steps)
        assert.throws(()=>craft({balances:{challenge:1}}),/Invalid manual plan/)
        assert.throws(()=>craft({spend:{quark:1}}),/Invalid forge budget/)
        assert.throws(()=>craft({spend:{challenge:2*stock}}),/Insufficient starting wallet/)
        assert.throws(()=>prepareC15Forges(api,base.start,{...base.entry,autoPlatonicUpgradesToggle:true},base.initial),/automatic Platonic/)
        if (id==='483d704') assert.throws(()=>craft({upgrades:[17]}),/needs more Abyss/)
        for (const name of options) {
            const plan = combos[name] ?? (/^\d/.test(name)?{upgrades:name.split(',').map(Number),fundAbyss:true}
                :{spend:{[name]:base.start.wowAbyssals*.98}})
            const manual = craft(plan)
            assert.ok(manual.steps.length,name)
            const file = source(id,30,manual.steps).file
            queue.push({id,name,plan,manual,file})
        }
        assert.equal(JSON.stringify(base),original)
    }
    console.log(queue.length,'manual cases',queue.filter(q=>!fs.existsSync(q.file)).length,'not yet captured')
    async function worker(){
        while(queue.length) {
            const {id,name,plan,manual:m,file} = queue.shift()
            if(!fs.existsSync(file) && process.argv.includes('--capture')) {
                await execFile(process.execPath,[reference,id,'30',JSON.stringify(m.steps)],{timeout:120000})
            }
            const n = JSON.parse(fs.readFileSync(file))
            const label = id+' '+name
            assert.deepEqual(m.entry.platonicUpgrades,n.after.platonicUpgrades,label+' upgrades')
            assert.deepEqual(m.entry.platonicUpgrades,n.entry.platonicUpgrades,label+' auto spent during entry')
            assert.equal(m.remaining,n.after.wowAbyssals,label+' wallet')
            for (const key of Object.keys(m.entry.hepteracts)) {
                assert.equal(m.entry.hepteracts[key].BAL,n.after.hepteracts[key].BAL,label+' '+key)
                assert.equal(m.entry.hepteracts[key].TIMES_CAP_EXTENDED,n.after.hepteracts[key].TIMES_CAP_EXTENDED,label+' cap '+key)
            }
            for(const k in m.cubes) assert.equal(m.cubes[k],n.after[k],label+' '+k)
            for(const k in m.decimal) {
                const v = n.after[k]
                assert.ok(Math.abs(m.decimal[k].mantissa-v.mantissa)<1e-10 && m.decimal[k].exponent===v.exponent,label+' '+k)
            }
            rows.push({id,name,plan,file:path.basename(file),spent:m.spent,steps:m.steps.length})
            console.log(label,'manual costs match')
        }
    }
    await Promise.all([worker(),worker(),worker()])
    fs.writeFileSync(path.join(folder,'manual-checks.json'),JSON.stringify(rows.sort((a,b)=>(a.id+a.name).localeCompare(b.id+b.name)),null,2))
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
