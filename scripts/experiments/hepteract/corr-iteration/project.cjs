// Compare a second search on a projected end state vs a new recommendation
// on a real ordinary run. Never give synthetic completions observed status in the final score.
const {build,read,dir}=require('./predict.cjs'),fs=require('fs'),path=require('path')
const expose={name:'project',setup(b){
 b.onLoad({filter:/hs-corruption-growth\.ts$/},args=>{
 const s=fs.readFileSync(args.path,'utf8')
 const tag='const snapshot = api.createCalculationSnapshot(stage);'
 if(!s.includes(tag))throw Error('growth stage changed')
 return {loader:'ts',contents:s.replace(tag,'globalThis.__projectedFarm = stage; '+tag)}
 })
}}
async function main(){
 const x=await build(expose)
 for(const key of process.argv.slice(2)){
 const p=read(key).stages.at(-1).data
 const original=read(key+'.prediction')
 const m=x.model(p)
 const pathTaken=[original.best.level]
 for(let pass=0;pass<4;pass++){
 const r=x.predictCorruptionLevel(m,pathTaken.at(-1),1,true)
 const z=globalThis.__projectedFarm
 if(z.corruptions.used!==r.level)throw Error('wrong simulated stage')
 // Hold every other factor fixed. Copy only fields touched by growth.
 const candidate={...p,corruptions:z.corruptions,runeEXP:z.runeEXP,blessingEXP:z.blessingEXP,
 spiritEXP:z.spiritEXP,ants:z.ants,currentChallenge:{ascension:0,reincarnation:0,transcension:0},
 challengecompletions:[...r.completions.slice(0,11),...p.challengecompletions.slice(11)]}
 const result=await x.predict(candidate)
 const best=x.predictCorruptionLevel(m,result.best.level,1,true)
 console.log(key,'original',original.best.level,'projected',result.best.level,'scan',result.scan.map(q=>q.level),'original state C10',best.completions[10])
 if(!pass)fs.writeFileSync(path.join(dir,key+'.project.json'),JSON.stringify({result,best}))
 const stop=pathTaken.includes(best.level)
 pathTaken.push(best.level)
 if(stop)break
 }
 fs.writeFileSync(path.join(dir,key+'.iterations.json'),JSON.stringify(pathTaken))
 }
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
