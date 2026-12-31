const {read,build}=require('./predict.cjs'),fs=require('fs'),path=require('path')
const overlay=require('../prototype/read-overlay.cjs')
const args=process.argv.slice(2)
const opt=key=>args.includes(key)
const plugin={name:'trace',setup(b){
 b.onLoad({filter:/hs-corruption-(prediction(-model)?|production|growth)\.ts$/},a=>{
  let s=opt('--live')||a.path.endsWith('growth.ts')?fs.readFileSync(a.path,'utf8'):overlay(a.path)
  s=s.replace('const snapshot = api.createCalculationSnapshot(stage);','globalThis.stage=stage; const snapshot = api.createCalculationSnapshot(stage);')
   .replace('const scoreLog10 = completions[10]', 'const scoreLog10 = completions[10]')
   .replace('let remaining = duration - elapsed','globalThis.steps.push([challenge,...completions.slice(1,11)]);let remaining = duration - elapsed')
   .replace('const gain = gross < -3','if(challenge>=8)globalThis.trace[challenge]={tax,gross,buildingMult,ant:s.antCoinsLog,speed,coin:currency[0],crystal,mythos,ac:stage.ants.upgrades[1],at:stage.ants.upgrades[2],ah:stage.ants.upgrades[14],elo:stage.ants.immortalELO,c:c[challenge]};const gain = gross < -3')
   .replace('if(challenge>=8)globalThis.trace','if(challenge>=8)globalThis.trace').replaceAll(':stage.ants',':globalThis.stage.ants')
  if(opt('--stats'))s=s.replace('tax,gross,buildingMult,ant:s.antCoinsLog,speed,coin:currency[0],crystal,mythos,ac:globalThis.stage.ants.upgrades[1],at:globalThis.stage.ants.upgrades[2],ah:globalThis.stage.ants.upgrades[14],elo:globalThis.stage.ants.immortalELO,c:c[challenge]', 'gross,buildings,freeAccel,accelerators,freeBoosts,acceleratorBoosts,crystal,mythos,dup:s.freeAcceleratorMultiplier,fb:s.freeBoostMultiplier,runelvl:s.totalRuneLevels')
  if(opt('--ratios')){
    s=s.replace('export function corruptionProductionStats(', 'export function corruptionProductionStats(').replace('return stats;', 'return stats;')
    if(a.path.endsWith('production.ts'))s+='\\n'.replace('\\n','\n')+'globalThis.statsFrom=corruptionProductionStats;'
    s=s.replace('gross,buildings,freeAccel,','gross,s,buildings,freeAccel,')
  }
  if(opt('--order') && a.path.endsWith('growth.ts')){
   const start=s.indexOf('            if (antTimer >= ANT_UPDATE')
   const end=s.indexOf('            const rebornMax',start)
   const autobuy=s.slice(start,end)
   s=(s.slice(0,start)+s.slice(end)).replace('            if (autoRune &&',autobuy+'            if (autoRune &&')
    .replace('antTimer %= ANT_UPDATE;', 'antTimer = (antTimer+1e-9) % ANT_UPDATE - 1e-9;')
  }
  if(opt('--budget'))s=s.replace('function awardOfferings(gain: number): void {','function awardOfferings(gain: number): void {globalThis.tot=addProductionLogs(globalThis.tot??-Infinity,gain);').replace('const base = sum(ctx.allBaseOfferingStats', 'const base = sum(ctx.allBaseOfferingStats')
  if(opt('--log'))s=s.replace('if (antToggles.autobuyMasteries)', 'if(clock<0.7||(!globalThis.once && crumbs>300)){console.log({clock,seconds,antTimer,antReal,crumbs,crumbsThisSacrifice}); if(crumbs>300)globalThis.once=true} if (antToggles.autobuyMasteries)')
  if(opt('--epsilon'))s=s.replace('antReal >= ANT_UPDATE','antReal >= ANT_UPDATE - 1e-9')
  if(opt('--ticks'))s=s.replace('0.25 / resolution','0.025 / resolution').replace('STARTUP_TICK_SECONDS : 0.25','STARTUP_TICK_SECONDS : 0.025')
  if(opt('--freeze'))s=s.replace('snapshot.calculateSynergismLevel =','snapshot.calculateSynergismLevel =').replace('stage.upgrades = [...upgrades];','stage.upgrades = [...upgrades]; Object.assign(stage.ants.upgrades,globalThis.frozen);')
  return {contents:s,loader:'ts'}
 })
}}
async function main(){
 const x=await build(plugin)
 for(const key of args.filter(k=>!k.startsWith('--'))){
  const b=read(key),p=b.stages.at(-2)?.data??b.initial,q=b.stages.at(-1),level=b.levels.at(-1)
  globalThis.tot=-Infinity;globalThis.trace={};globalThis.steps=[];globalThis.frozen=q.data.ants.upgrades
  const m=x.model(p)
  m.observed=undefined
  const r=x.predictCorruptionLevel(m,level,1,true,b.sweep.map(n=>n/1000))
  console.log(key,'native',q.passes.at(-1).join(),'model',r.completions.slice(1).join(),'native ants',q.data.ants.upgrades[2],'model',globalThis.stage.ants.upgrades[2])
  if(opt('--budget')){
   const z=globalThis.stage
   console.log('gain',globalThis.tot,'actual offerings/shards',q.data.offerings.exponent,q.data.stats.talismanShardsThisAscension.exponent,'projected/actual rune exp',z.runeEXP[0].exponent,q.data.runeEXP[0].exponent,'initial shards',p.stats.talismanShardsThisAscension.exponent,'auto',p.buyTalismanShardPercent,p.toggles[35])
  }
  if(opt('--stats')){
    const real=read(key+'-trace')
    for(const [ch,z] of Object.entries(trace)){
     const n=real.samples.findLast(v=>v.c==ch)?.data
     if(n && opt('--ratios')){
       const a=new x.HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
       a._updateGameData(n)
       const ns=statsFrom(a,n)
       console.log('model/native',ch,JSON.stringify(Object.fromEntries(Object.entries(ns).filter(([k,v])=>v && Math.abs(z.s[k]/v-1)>.0001).map(([k,v])=>[k,+((z.s[k]/v).toFixed(5))]))))
     }
     if(n)console.log(ch,'actual/model logs',...[n.coins.exponent,Object.values(n.coinBuildings).reduce((x,y)=>x+y),n.accelerators,n.acceleratorBoosts,n.prestigeShards.exponent,n.transcendShards.exponent].map((v,i)=>[v,[z.gross,z.buildings,z.accelerators,z.acceleratorBoosts,z.crystal,z.mythos][i]].map(a=>a.toExponential(3)).join('/')), 'runes',n.runeLevels.slice(0,6).join(),z.runelvl)
    }
  }
  if(opt('--detail'))console.log(steps.filter(s=>s[0]===10).map(s=>s.slice(1).join()),trace)
 }
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
