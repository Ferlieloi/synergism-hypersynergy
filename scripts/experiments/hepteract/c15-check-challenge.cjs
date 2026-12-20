const fs=require('node:fs'),path=require('node:path')
process.env.HS_GAME_BUNDLE=path.join(__dirname,'../../../local','game/out.js')
const folder=path.join(__dirname,'../../../local','harness-out','c15-validation')
const saves=fs.readFileSync(path.join(__dirname,'../../../local','c15-save-index.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
const {readSaveFile}=require('../../harness/lib/game.cjs')
const policy=require('../../harness/lib/c15-push-policy.cjs')
const [hash,dur='30',ticks='25',mode='base']=process.argv.slice(2)
const {save}=readSaveFile(saves.find(r=>r.hash===hash).file)
const sampler=`
const frames=[], snapshots=[]
function update(elapsed) {
    if(!frames.length || elapsed>frames.at(-1).ms) {
        const p=native.player(),stats=En(),tax=ws(stats)
        const val=n=>n.add(1).log10()
        const state={ms:elapsed,phase,challenge:p.currentChallenge.reincarnation||p.currentChallenge.transcension,log:val(p.coinsThisAscension),
            gross:val(tax.produceTotal),cap:tax.maxexponent-tax.taxdivisorcheck.log10(),tax:xw(),flat:tax.flatMaxExponentIncrease,
            a:stats.totalAccelerator,m:stats.totalMultiplier,b:stats.totalAcceleratorBoost,ae:val(stats.acceleratorEffect),me:val(stats.multiplierEffect),
            ant:val(Ie(1).coinMultiplier),building:val(ja()),shards:val(p.ascendShards),rare:val(p.rareFragments),elo:p.ants.immortalELO,runes:p.runeLevels.slice(0,7),
            buildings:p.coinBuildings.reduce((a,b)=>a+b),research:p.researches[159],up125:p.upgrades[125],up121:p.upgrades[121],c:p.challengecompletions.slice(1,11),
            multiplier:native.scoreMultiplier(),record:p.challenge15Exponent}
        frames.push(state)
        if((phase==='revisit' && state.challenge===6 && frames.at(-2)?.challenge!==6) || [0,50,100,250,500,1000,2000,3000,4000,5000,10000,15000,20000,25000,28000,29000,30000,60000,120000,endMilliseconds].includes(elapsed)){
            snapshots.push({ms:elapsed,player:JSON.parse(JSON.stringify(p,function(k,v){const n=this[k];return n&&typeof n==='object'&&typeof n.mantissa==='number'&&typeof n.exponent==='number'?{mantissa:n.mantissa,exponent:n.exponent}:v}))})
        }
    }
`
let code=policy.createC15PushPolicy.toString().replace('function update(elapsed) {',sampler).replace('summary: () => ({ challenges,','summary: () => ({ frames,snapshots,challenges,')
policy.createC15PushPolicy=Function('return ('+code+')')()
const {simulateC15Push}=require('../../harness/lib/c15-simulator.cjs')
const plans=mode.startsWith('challenge')?[{name:'Challenge',spend:{challenge:+process.argv[6]}}]:mode==='check'?[{name:'Challenge',spend:{challenge:+process.argv[6]}},{name:'Trio',spend:Object.fromEntries(['accelerator','acceleratorBoost','multiplier'].map(k=>[k,+process.argv[6]/3]))}]:mode==='scale'? [1e30,1e39,1e45].map(n=>({name:'Trio '+n,spend:{accelerator:n,acceleratorBoost:n,multiplier:n}})):mode==='trio'?[{name:'Production trio',spend:{accelerator:+process.argv[6],acceleratorBoost:+process.argv[6],multiplier:+process.argv[6]}}]:mode==='paid'?JSON.parse(fs.readFileSync(path.join(__dirname,hash==='483d704'?'paid-pre-c15.json':hash==='ccf9a65'?'paid-post-c15.json':'c15-check-plans442.json'))):[]
;(async()=>{
 const output=await simulateC15Push({save,seconds:+dur,tickMilliseconds:+ticks,candidates:plans,policyOptions:{finalSacrifices:mode!=='off'}})
 for(const [idx,b] of [output.baseline,...output.candidates].entries()){
     const name=['diag',hash,dur,ticks,mode,idx].join('-')
     fs.writeFileSync(path.join(folder,name+'.json'),JSON.stringify(b))
     console.log(name,b.end.score,b.push.frames.length,b.push.frames.at(-1).cap,b.push.frames.at(-1).gross)
 }
})().catch(err=>{console.error(err);process.exitCode=1})
