// Project from a single snapshot. Only --fixed loads the replay harness.
const fs = require('node:fs')
const path = require('node:path')
const {mixedPurchases,platonicCaps,expected}=require('./mixed-purchases.cjs')

function readPlayer(input) {
    let file = input
    if (/^[a-f0-9]{7}$/.test(input)) {
        const index = path.join(__dirname,'../../../local/c15-save-index.jsonl')
        const row = fs.readFileSync(index,'utf8').trim().split(/\r?\n/).map(JSON.parse).find(r=>r.hash===input)
        if (!row) throw Error('Unknown save ID. Supply a snapshot or game export.')
        file = row.file
    }
    const text = fs.readFileSync(file,'utf8').trim()
    const parsed = text.startsWith('{') ? JSON.parse(text) : {save:text}
    const data = typeof parsed.save==='string' ? JSON.parse(Buffer.from(parsed.save,'base64').toString('utf8')) : parsed
    if (!data.currentChallenge || !data.ants || !data.hepteracts) throw Error('Expected a current game export or GDS player.')
    // PlayerSchema and the 4.4.1 corruption migration for legacy exports in
    // this experiment's progression range. Start with a fresh token ledger.
    if (typeof data.firstOwnedCoin==='number' && typeof data.corruptions?.used==='object'
        && data.highestSingularityCount>=20 && data.challengecompletions[11]>0) {
        data.corruptions = {used:45,next:45,ascensionLevel:45,highestCleared:45,tokenCompletions:[0],
            ascensionStartTokens:0,autoIncrease:false,cleanseToHighest:false,showRealTime:false,loadouts:[]}
        data.challengecompletions[10] = Math.max(1,data.challengecompletions[10])
    }
    // Platonic.ts clamps upgraded saves to the current level caps. In
    // particular, old PU7 could otherwise change the C15 slowdown exponent.
    data.platonicUpgrades = data.platonicUpgrades.map((n,i)=>Math.min(n,platonicCaps[i]??n))
    // The game restores the Decimal serialization ceiling on import. The
    // projection rebuilds the shard floor from the tesseract buildings.
    if (data.ascendShards==='Infinity') data.ascendShards = {mantissa:1,exponent:9e15}
    return data
}
const build = require('./prototype/test-c15-production.cjs')
const forges = ['challenge','chronos','hyperrealism','accelerator','acceleratorBoost','multiplier','abyss']
function* generate(base, quote, active) {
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
    if (active) yield* mixedPurchases(base,quote)
}

// Gross farm power is the percentage change in the next farm, including
// the choice of corruption. Net return also prices the outgoing payout and
// the actual debits. Existing Abyss has an opportunity cost outside this window.
function powerValues(result) {
    const {gain,holdEntryPayout,holdFarmPayout,farm} = result
    const netBase = holdEntryPayout + holdFarmPayout
    return {
        farmPowerPercent:holdFarmPayout>0 ? 100*((farm.payout-holdFarmPayout)/holdFarmPayout) : null,
        netGainPercent:netBase>0 ? 100*(gain/netBase) : null
    }
}

function singlePurchases(base) {
    return [
        ...forges.map(key=>({name:key,spend:{[key]:base.initial.stock}})),
        ...[17,18,19].map(id=>({name:'P4x'+(id-15)+' level '+(base.start.platonicUpgrades[id]+1),
            upgrades:[id],fundAbyss:true}))
    ]
}

async function main() {
    const args = process.argv.slice(2)
    const active = !args.includes('--fixed')
    const power = args.includes('--power')
    const adaptive = active && !args.includes('--baseline') && !power
    const [id,duration='30',input='-',window='3600'] = args.filter(x=>x!=='--fixed' && x!=='--baseline' && x!=='--power')
    if (!id || !(+window>+duration && Number.isFinite(+window)))
        throw Error('Usage: node scripts/experiments/hepteract/estimate-fast-c15.cjs PLAYER_FILE_OR_ID PUSH_SECONDS [plans.json|-] [HORIZON_SECONDS] [--fixed|--baseline|--power]')
    if (power && (!active || input!=='-' || args.includes('--baseline')))
        throw Error('Use --power alone with the built-in list. Explicit plans already include power values.')
    let custom = input==='-' ? null : JSON.parse(fs.readFileSync(input))
    if (input!=='-' && !Array.isArray(custom)) throw Error('Expected an array of manual plans.')
    const {HSGameDataAPI,prepareManualC15,prepareActiveIncome,prepareC15Forges,projectC15Control} = await build()
    const api = new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    const base = active ? projectC15Control(api,readPlayer(id),+duration)
        : await require('./c15-manual-reference.cjs').reference(id,+duration)
    if (power) custom = singlePurchases(base)
    api._updateGameData(base.start)
    const quote = prepareC15Forges(api,base.start,base.entry,base.initial)
    const search = active ? await prepareActiveIncome(api,base,+window) : undefined
    const solve = search?.solve ?? prepareManualC15(api,base,+window)
    const options = custom ?? (active || (base.farm.c10>0 && base.farm.rate>0 && base.exitPayout===0) ? generate(base,quote,active) : [])
    const ranked = [], skipped = [], unresolved = [], seen = new Set()
    function consider(item,refined=false) {
        const {name='Manual plan',...plan}=item
        try {
            const {steps,spentByType} = quote(plan)
            const key = JSON.stringify(steps)
            if (seen.has(key)) {
                if (custom) skipped.push({name,reason:steps.length?'Duplicate steps':'No purchase possible'})
                return false
            }
            seen.add(key)
            const {prediction,income,spent,remaining}=solve(plan)
            const label = refined ? 'Plan '+(ranked.length+1)+' · '+[...Object.keys(spentByType),
                ...(plan.upgrades?.length?[plan.upgrades.length+' Platonic levels']:[])].join(' + ') : name
            ranked.push({name:label,plan,steps,spent,spentByType,remaining,score:prediction.score,record:prediction.record,
                incomplete:prediction.incomplete, income})
            return true
        } catch(e) {
            if (expected.test(e.message)) {
                if (custom) skipped.push({name,reason:e.message})
            } else if (/^(Different progression|Unsettled C15 prediction)/.test(e.message)) {
                unresolved.push({name,reason:e.message})
            } else throw e
        }
    }
    for (const item of [{name:'Hold'},...options]) consider(item)
    if (search) {
        const hold = ranked.find(r=>!r.steps.length)
        if (!hold) throw Error('A comparable hold control is required.')
        // Screen cheaply, then let each finalist choose its own level. Include
        // the strongest score, a low-cost choice and a Platonic alternative
        // alongside the leading estimates at the active control level.
        const paid = ranked.filter(r=>r.steps.length)
        const cheap = [...paid].sort((a,b)=>a.spent-b.spent)
        const byRecord = [...paid].sort((a,b)=>b.record-a.record || a.spent-b.spent)
        const byGain = paid.filter(r=>r.income).sort((a,b)=>b.income.gain-a.income.gain)
        const finalists = custom ? ranked : [...new Set([hold,...byGain.slice(0,3),cheap[0],byRecord[0],
            (byGain.length?byGain:cheap).find(r=>r.plan.upgrades?.length),
            byGain.find(r=>r.steps.some(s=>s.craft==='chronos') && r.steps.some(s=>
                ['accelerator','acceleratorBoost','multiplier'].includes(s.craft))),
            ...(!byGain.length ? byRecord.slice(0,3) : [])].filter(Boolean))]
        // Keep the entire original shortlist so a bad first-pass estimate
        // cannot displace an existing winner before rechecking corruption.
        const initial = ranked.length
        if (adaptive && !custom) {
            require('./adaptive-purchases.cjs').refineAllocations(base.initial,ranked,plan=>consider(plan,true))
            const added = ranked.slice(initial).filter(r=>r.income).sort((a,b)=>b.income.gain-a.income.gain)
            const record = [...added].sort((a,b)=>b.record-a.record)[0]
            finalists.push(...added.slice(0,2))
            if (record && record.record>Math.max(hold.record,byRecord[0]?.record??0)
                && !finalists.includes(record)) finalists.push(record)
        }
        const plans = []
        for (const r of finalists) {
            const {income,...rest} = r
            const result = await search.evaluate(solve(r.plan))
            plans.push({...rest,active:result,...powerValues(result)})
        }
        plans.sort((a,b)=>b.active.gain-a.active.gain)
        const warnings = []
        if (power) warnings.push('Separate purchases with the same starting wallet. Net gain uses actual costs.')
        if (base.start.highestSingularityCount===0) warnings.push('First-run research and talisman recovery are estimates.')
        if (ranked.length>plans.length) warnings.push('Only shortlisted plans received a corruption search.')
        if (unresolved.length) warnings.push('Some purchases require native verification.')
        if (plans[0].steps.length) warnings.push('Assumes '+plans[0].steps.length+' manual actions take no time.')
        if (plans.some(r=>r.incomplete)) warnings.push('Incomplete lower challenges. Verify natively.')
        if (!base.entry.runeLevels?.[6]) warnings.push('Pre-AOAG push scores are approximate. Small income differences may reverse.')
        if (+window-Number(duration)>219) warnings.push('Assumes constant stats after 219 seconds of farming.')
        const output = {id,seconds:+duration,horizonSeconds:+window,stock:base.initial.stock,
            mode:'snapshot',refinedCount:ranked.length-initial,screenedCount:ranked.length,bestTested:plans[0].name,warnings,unresolved,skipped,plans}
        fs.writeFileSync(1,JSON.stringify(output,null,2)+'\n')
        return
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
module.exports = {readPlayer,mixedPurchases,powerValues,singlePurchases}
if (require.main===module) main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})
