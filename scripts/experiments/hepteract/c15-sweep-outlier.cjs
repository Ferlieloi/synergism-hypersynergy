const build=require('./prototype/test-c15-production.cjs')
const f='./harness-out/c15-validation/'
const hash=process.argv[2]||'027416c'
const index=+(process.argv[3]||1)
const {runs}=require(f+'sweep442/'+hash+'.json')
const native=require(f+'diag-'+hash+'-30-25-'+(process.argv[4]||'check')+'-'+index+'.json')
const [b]=runs, entry=runs[index].entry, final=native.push.snapshots.at(-1).player
const log=x=>x?.mantissa? Math.log10(x.mantissa)+x.exponent:x?.m? Math.log10(x.m)+x.e:0
const numbers=p=>[log(p.blessingEXP[2]),log(p.spiritEXP[2]),log(p.legendaryFragments),log(p.runeEXP[2]),p.ants.upgrades[1],p.ants.immortalELO,p.ants.upgrades[6],p.currentChallenge.reincarnation]
build().then(({computeFreeAntUpgradeLevels,buildC15ProductionModel,HSGameDataAPI,estimateC15Hold,sampleC15Growth,projectGrowth,estimateC15Push,prepareC15Control})=>{
 const api=new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
 api._updateGameData(entry)
 const g=sampleC15Growth(b.hold,b.beforeScore), c=prepareC15Control(api,b.entry,{hold:g})
 const plan=estimateC15Hold(api,entry,g)
 const ad=projectGrowth(api,g,c.reference,plan.projection)
 const t=sampleC15Growth(final)
 console.log('native',native.end.score,'control',b.score,'fast',estimateC15Push(api,entry,c).score)
 console.log('native timings',native.push.sacrifices.map(x=>x.waitedSeconds))
 for(const [name,v] of Object.entries({control:g,adjusted:ad,native:t})){
    const h=estimateC15Hold(api,entry,v)
    console.log(name,h.score/native.end.score,computeFreeAntUpgradeLevels(h.projection.scratch),computeFreeAntUpgradeLevels(c.reference.scratch),c.reference.scratch.corruption.getChallenge15CorruptionEffect("extinction"),numbers(h.projection.data).map(x=>+x.toFixed(3)),h.projection.data.challenge15Exponent)
 }
 let it=plan
 for (let i=0;i<5;i++){
    const adjusted=projectGrowth(api,g,c.reference,it.projection)
    adjusted.fields.challengecompletions[4]=400
    adjusted.fields.challengecompletions[5]=400
    it=estimateC15Hold(api,entry,adjusted,0,it.record)
    console.log('iteration',i,it.score/native.end.score,adjusted.fields.challengecompletions.slice(1,11).join(),numbers(it.projection.data).map(x=>+x.toFixed(2)).join())
 }
 const data=estimateC15Hold(api,entry,t).projection.data
 for (const x of [0.85,0.93,0.98,1,1.005,1.01,1.02,1.04,1.06,1.08]){
    const model=buildC15ProductionModel(api,{...data,challenge15Exponent:x*native.end.score})
    const run=model.createProductionRun()
    const trace=[]
    for(let i=1;i<=360;i++){run.advance(.025,model.completions);if([20,40,60,80,100,200,360].includes(i))trace.push(+(run.score().score/native.end.score).toFixed(5))}
    console.log(x,trace.join(),run.score().score/run.score().coinsThisAscensionLog10)
 }
 for(const [name,list] of Object.entries({ants:['ants'],rune:['runeEXP','runeLevels'],bless:['blessingEXP'],spirits:['spiritEXP'],fragments:['legendaryFragments','epicFragments','rareFragments','mythicalFragments','commonFragments','uncommonFragments','talismanShards','talismans'],counts:['challengecompletions','highestchallengecompletions']})){
    const hybrid={...ad,fields:{...ad.fields}}
    for (const k of list) hybrid.fields[k]=t.fields[k]
    if(name==='fragments')hybrid.talismanShardsThisAscension=t.talismanShardsThisAscension
    console.log(name,estimateC15Hold(api,entry,hybrid).score/native.end.score)
 }
 process.exit()
})
