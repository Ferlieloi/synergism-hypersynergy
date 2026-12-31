// Validate a saved snapshot-mode CLI result against protected game runs.
// The prediction must already exist, so the oracle cannot supply any input.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {promisify} = require('node:util')
const execFile = promisify(require('node:child_process').execFile)
const {source} = require('../c15-manual-reference.cjs')
const build = require('./test-c15-production.cjs')

async function check(file,api,prepareC15Forges) {
    const {id,mode,seconds,horizonSeconds,plans,bestTested} = JSON.parse(fs.readFileSync(file,'utf8'))
    const farmSeconds = horizonSeconds-seconds
    assert.ok(mode==='snapshot' && /^[a-f0-9]{7}$/.test(id) && Number.isInteger(farmSeconds)
        && farmSeconds>=60 && farmSeconds<=219,'Use an indexed snapshot with a 60–219 second farm.')
    const start = require(source(id,seconds).file)
    api._updateGameData(start.start)
    const quote = prepareC15Forges(api,start.start,start.entry,start.initial)
    assert.equal(bestTested,plans[0].name)
    const rows = []
    for (const p of plans) {
        const {steps,spent} = quote(p.plan)
        assert.deepEqual(steps,p.steps,'Manual steps changed on import for '+p.name)
        assert.equal(spent,p.spent)
        const level = p.active.farm.level
        const args = [require.resolve('../active-reference.cjs'),id,String(level),String(farmSeconds),JSON.stringify(p.plan),String(seconds)]
        const {stdout} = await execFile(process.execPath,args,{timeout:150000})
        const actual = JSON.parse(stdout)
        assert.equal(actual.exit,0)
        assert.equal(actual.spent,spent)
        rows.push({name:p.name,level,actual,spent,expected:p.active.gain,hold:!steps.length})
    }
    const control = rows.find(row=>row.hold).actual
    for (const row of rows) {
        // Cancel common terms before subtracting spending from large incomes.
        row.gain = (row.actual.entry-control.entry)+(row.actual.payout-control.payout)-row.spent
        console.log(id,row.name,row.level,'predicted',row.expected,'actual',row.gain)
    }
    const winner = rows.reduce((a,b)=>a.gain>=b.gain?a:b)
    const lost = winner.gain-rows[0].gain
    const net = control.entry+control.payout+winner.gain
    console.log(id,'plans',rows.length,'game winner',winner.name,'lost',lost,'share of net',net>0?lost/net:null)
    return lost
}

async function main() {
    const files = process.argv.slice(2)
    if (!files.length) throw Error('Pass snapshot-mode output JSON files to check.')
    const {HSGameDataAPI,prepareC15Forges} = await build()
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    let misses = 0
    for (const file of files) if (await check(file,api,prepareC15Forges)>0) misses++
    if (misses) throw Error('Missed the best tested plan in '+misses+' comparisons.')
}
main().then(()=>process.exit()).catch(err=>{console.error(err.message);process.exit(1)})
