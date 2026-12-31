// Isolated ordinary ascensions. Replace only the policy in the existing offline replay host.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {source}=require('../c15-manual-reference.cjs')
const replay=require('../../../harness/lib/c15-replay.cjs')
const dir=path.resolve(__dirname,'../../../../local/harness-out/corr-iteration')
fs.mkdirSync(dir,{recursive:true})
function ordinary(native,clock,advance){
    let elapsed=0,stages=[],initial,signature
    function copy(x){return JSON.parse(JSON.stringify(x,function(k,v){
        const n=this[k]
        return n && typeof n.mantissa==='number' && typeof n.exponent==='number'
            ? {mantissa:n.mantissa,exponent:n.exponent}:v
    }))}
    const protectedState=p=>JSON.stringify([p.cubeBlessings,p.tesseractBlessings,p.hypercubeBlessings,p.platonicBlessings,
        p.cubeUpgrades,p.platonicUpgrades,p.hepteracts,p.overfluxOrbs,p.challenge15Exponent,p.challengecompletions.slice(11)])
    function check(p){if(protectedState(p)!==signature) throw Error('Protected progression changed')}
    function ascend(p,level){
        p.corruptions.next=level
        const owned=p.wowAbyssals
        const payout=native.ascend()
        check(p)
        if(p.corruptions.used!==level || p.wowAbyssals!==Math.min(1e300,owned+payout))throw Error('Incorrect reset or spending '+[level,p.corruptions.used,owned,payout,p.wowAbyssals])
        return payout
    }
    function run(p,level) {
        const prior=ascend(p,level)
        const passes=[]
        const step=ms=>{
            advance(elapsed,elapsed+ms,{...native,setElapsed:clock.setElapsed},25)
            elapsed+=ms
        }
        for(const ms of SWEEP){
            for(let c=1;c<=10;c++){
                const k=c<=5?'transcension':'reincarnation'
                if(p.challengecompletions[c]<native.maxChallenge(c)){
                    native.enterLower(c)
                    if(p.currentChallenge[k]!==c && p.challengecompletions[c]<native.maxChallenge(c))throw Error('Entry failed C'+c)
                    let used=0
                    while(used<ms && p.currentChallenge[k]===c && p.challengecompletions[c]<native.maxChallenge(c)){
                        step(25);used+=25
                    }
                    if(p.currentChallenge[k]===c)native.settleLower(c)
                    if(p.currentChallenge[k])throw Error('Exit failed C'+c)
                    step(ms-used+100)
                } else step(ms+100)
            }
            check(p)
            passes.push(p.challengecompletions.slice(1,11))
        }
        stages.push({level,prior,passes,elapsed,data:copy(p)})
    }
    return {
        async load(save,time,seed){
            const d=native.normalizeSave(save,time)
            clock.start(d.timestamp,seed)
            await native.load(d.save)
        },
        prepare(){
            const p=native.player()
            if(p.currentChallenge.ascension)throw Error('Not ordinary')
            p.autoAscend=p.autoChallengeRunning=p.corruptions.autoIncrease=false
            p.autoOpenCubes=p.autoOpenTesseracts=p.autoOpenHypercubes=p.autoOpenPlatonicsCubes=false
            p.autoPlatonicUpgradesToggle=p.autoCubeUpgradesToggle=p.tesseractAutoBuyerToggle=p.overfluxOrbsAutoBuy=false
            for(const h of Object.values(p.hepteracts))h.AUTO=false
            p.retrychallenges=true
            signature=protectedState(p)
            initial=copy(p)
            return {ready:true}
        },
        async finish(){
            const p=native.player()
            for(const level of LEVELS)run(p,level)
            const payout=ascend(p,p.corruptions.used)
            return {initial,stages,payout,end:true,exit:true}
        }
    }
}
const [id,levelString,style='full']=process.argv.slice(2)
const levels=levelString.split(',').map(Number)
if(!levels.every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('invalid levels')
const sweep=style==='full'?[500,500,500,20000]:style==='short'?[500,500,500,2500]:[500,500,500,Number(style)]
const {save}=source(id,30)
const file=path.join(dir,[id,levelString,style].join('-')+'.json')
replay.createC15Replay=Function('return ('+ordinary.toString().replace('LEVELS',JSON.stringify(levels)).replace('SWEEP',JSON.stringify(sweep))+')')()
const lib=require.resolve('../../../harness/lib/c15-simulator.cjs')
const Module=require('node:module')
const host=new Module(lib,module)
host.filename=lib
host.paths=Module._nodeModulePaths(path.dirname(lib))
host._compile(fs.readFileSync(lib,'utf8').replace("until: '!!window.__HS_C15_FINISH', ms: 10000","until: '!!window.__HS_C15_FINISH', ms: 180000"),lib)
const {simulateC15Push}=host.exports
async function main(){
    const t=Date.now()
    const {baseline:b,bundleSha256}=await simulateC15Push({save,seconds:0,tickMilliseconds:25})
    const meta={bundleSha256,id,levels,sweep,script:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex')}
    fs.writeFileSync(file,JSON.stringify({...meta,...b}))
    console.log(id,levels,b.stages.map(x=>x.passes.at(-1)),b.payout,(Date.now()-t)/1000)
}
main().catch(e=>{console.error(e);process.exitCode=1})
