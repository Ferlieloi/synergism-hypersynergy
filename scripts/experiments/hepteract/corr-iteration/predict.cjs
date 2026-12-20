const fs=require('node:fs'),path=require('node:path'),Module=require('node:module')
const {PRESETS,loadStubs}=require('../../../harness/lib/node-stubs.cjs')
const dir=path.resolve(__dirname,'../../../../local/harness-out/corr-iteration')
const read=key=>JSON.parse(fs.readFileSync(path.join(dir,key+'.json')))
async function build(plugin){
 const root=path.resolve(__dirname,'../../../..'),base='./src/mod/class/hs-modules/hs-corruption-predictor/'
 const result=await require('esbuild').build({stdin:{resolveDir:root,loader:'ts',contents:`
 export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';
 export * from '${base}hs-corruption-prediction-model';
 export * from '${base}hs-corruption-prediction';
 export * from '${base}hs-corruption-adaptive-scan';
 `},bundle:true,write:false,platform:'node',format:'cjs',define:{HS_DEV_BUILD:'true',HS_BUILD_VERSION:'"test"'},
 banner:{js:PRESETS.gds.banner},plugins:[{name:'gds',setup:b=>loadStubs(b,PRESETS.gds.stubs)},...(plugin?[plugin]:[])]})
 const m=new Module(path.join(root,'local/test-iteration.cjs'),module)
 m.paths=module.paths
 m._compile(result.outputFiles[0].text,m.id)
 const x=m.exports
 const model=(p,target='hepteracts')=>{
   const a=new x.HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
   a._updateGameData(p)
   const m=x.buildCorruptionPredictionModel(a,p,target)
   x.validateCorruptionModel(m)
   return m
 }
 async function predict(p,options={}){
   const m=model(p,options.target)
   if(options.noObs)m.observed=undefined
   if(options.observed)m.observed=options.observed
   const sim={...m,observed:undefined}
   const ceilings=x.corruptionCompletionCeilings(m.caps,m.startingCompletions)
   const bounds=Array.from({length:m.maxLevel+1},(_,l)=>m.rewardLog10(l,ceilings))
   const o=m.observed
   const observed=o&&{...o,scoreLog10:m.rewardLog10(o.level,o.completions),observed:true}
   const ranked=await x.scanCorruptionAdaptively(m.maxLevel,bounds,observed,async ls=>x.scoreCorruptionLevels(sim,ls,false))
   if(!ranked.length)throw Error('No viable levels')
   const levels=x.shortlistCorruptionLevels(ranked,m.maxLevel,observed?.level)
   const details=x.scoreCorruptionLevels(m,levels,true)
   const best=x.rankCorruptionResults(details)[0]??ranked[0]
   return {best,details,scan:ranked.slice(0,3),max:m.maxLevel}
 }
 return {...x,model,predict}
}
module.exports={build,dir,read}
if(require.main===module)build().then(async x=>{
 for(const key of process.argv.slice(2)){
  const b=read(key),p=b.stages.at(-1).data
  const t=Date.now(),res=await x.predict(p)
  console.log(key,p.corruptions.used,'best',res.best.level,'scan',res.scan.map(r=>r.level),'detail',res.details.map(r=>r.level+'='+r.completions[10]).join(' '),'ms',Date.now()-t)
  fs.writeFileSync(path.join(dir,key+'.prediction.json'),JSON.stringify(res))
 }
}).then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
