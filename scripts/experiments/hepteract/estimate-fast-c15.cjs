// Private offline prototype. The only native input is the no-purchase control.
const fs = require('node:fs')
const {reference} = require('./c15-manual-reference.cjs')
const build = require('./prototype/test-c15-production.cjs')
const forges = ['challenge','chronos','hyperrealism','accelerator','acceleratorBoost','multiplier','abyss']
const expected = /^(Unavailable PU|PU\d+ needs more |Locked forge )/

function* generate(base, quote) {
    const stock = base.initial.stock
    for (const key of forges) {
        for (const fraction of [.25,.5,1])
            yield { name:key+' '+fraction*100+'%', spend:{[key]:stock*fraction} }
    }
    const ids = [17,18,19]
    const choices = [[15],[20],...ids.map(id=>[id]),...ids.flatMap(a=>ids.map(b=>[a,b]))]
    for (const upgrades of choices) {
        const name = 'PU'+upgrades.join('+PU')
        const minimal = {upgrades,fundAbyss:true}
        let cost
        try { cost = quote(minimal).spent }
        catch (e) { if (expected.test(e.message)) continue; throw e }
        yield {name,...minimal}
        if (upgrades.includes(15) || upgrades.includes(20)) continue
        // Compare exhausting the forge with leaving a salvage reserve. Also
        // try investing the balance in each of the other six forges.
        for (const reserve of cost ? [0,.01,.1] : [0]) {
            const abyss = reserve ? cost+(stock-cost)*reserve : 0
            const rest = stock-(abyss || cost)
            if (abyss) yield {name:name+' with reserve '+reserve*100+'%',...minimal,spend:{abyss}}
            if (rest <= 0) continue
            for (const key of forges) {
                if (key==='abyss') continue
                const allocation = rest*(1-4*Number.EPSILON)
                yield {name:name+' + '+key+' (reserve '+reserve*100+'%)',...minimal,
                    spend:{abyss,[key]:allocation}}
            }
        }
    }
}

async function main() {
    const [id,duration='30',input='-',window='3600'] = process.argv.slice(2)
    if (!id || !(+window>+duration && Number.isFinite(+window)))
        throw Error('Usage: node scripts/experiments/hepteract/estimate-fast-c15.cjs SAVE_ID PUSH_SECONDS [plans.json|-] [HORIZON_SECONDS]')
    const custom = input==='-' ? null : JSON.parse(fs.readFileSync(input))
    if (input!=='-' && !Array.isArray(custom)) throw Error('Expected an array of manual plans.')
    const {HSGameDataAPI,prepareManualC15,prepareC15Forges} = await build()
    const base = await reference(id,+duration)
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    api._updateGameData(base.start)
    const quote = prepareC15Forges(api,base.start,base.entry,base.initial)
    const solve = prepareManualC15(api,base,+window)
    // An automatic search needs a valid farm. Explicit plans can still be scored.
    const options = custom ?? (base.farm.c10>0 && base.farm.rate>0 && base.exitPayout===0 ? generate(base,quote) : [])
    const ranked = [], skipped = [], unresolved = [], seen = new Set()
    for (const item of [{name:'Hold'},...options]) {
        const {name='Manual plan',...plan}=item
        try {
            const {steps} = quote(plan)
            const key = JSON.stringify(steps)
            if (seen.has(key)) {
                if (custom) skipped.push({name,reason:steps.length?'Duplicate steps':'No purchase possible'})
                continue
            }
            seen.add(key)
            const {prediction,income,spent,remaining}=solve(plan)
            ranked.push({name,plan,steps,spent,remaining,score:prediction.score,record:prediction.record,
                incomplete:prediction.incomplete, income})
        } catch(e) {
            if (expected.test(e.message)) {
                if (custom) skipped.push({name,reason:e.message})
            } else if (/^(Different progression|Unsettled C15 prediction)/.test(e.message)) {
                unresolved.push({name,reason:e.message})
            } else throw e
        }
    }
    const valid = ranked.every(r=>r.income)
    if (valid) ranked.sort((a,b)=>b.income.gain-a.income.gain)
    const warning = !valid ? 'No comparable farm payout. Scores only.'
        : unresolved.length ? 'Some plans require native verification. Ranking covers supported plans only.'
        : ranked.some(r=>r.incomplete) ? 'Incomplete lower challenges. Verify these estimates natively.' : null
    const closeWithinOneRuneLevel = valid ? ranked.slice(1).filter(r=>
        ranked[0].income.gain-r.income.gain <= Math.max(ranked[0].income.oneLevelIncome,r.income.oneLevelIncome)
    ).map(r=>r.name) : []
    const output = {id,seconds:+duration,horizonSeconds:+window,stock:base.initial.stock,
        warning,bestTested:valid ? ranked[0].name : null,closeWithinOneRuneLevel,unresolved,skipped,plans:ranked}
    fs.writeFileSync(1,JSON.stringify(output,null,2)+'\n')
}
main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
