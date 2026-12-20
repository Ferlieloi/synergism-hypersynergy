// Private paired S250 replays. Use the existing manual harness without touching its benchmark cache.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module')
const assert=require('node:assert/strict')
const build=require('./prototype/test-c15-production.cjs')
const ref=require.resolve('./c15-manual-reference.cjs')
const id='bcb2aba'
function variant(active){
 const mod=new Module(ref,module)
 mod.filename=ref
 mod.paths=module.paths
 const script=fs.readFileSync(ref,'utf8').replace('manual442','hyperflux442-'+Number(active))
   .replace('return {save,key,file}',`
      const p=JSON.parse(Buffer.from(save,'base64').toString('utf8'))
      p.autoChallengeRunning=true
      p.autoOpenCubes=p.autoOpenTesseracts=p.autoOpenHypercubes=p.autoOpenPlatonicsCubes=false
      p.autoCubeUpgradesToggle=p.tesseractAutoBuyerToggle=false
      if(!${active}){
        p.ambrosiaUpgrades.ambrosiaHyperflux.ambrosiaInvested=0
        p.ambrosiaUpgrades.ambrosiaHyperflux.blueberriesInvested=0
      }
      return {save:Buffer.from(JSON.stringify(p)).toString('base64'),key,file}`)
 mod._compile(script,ref)
 return mod.exports
}
async function run(){
 const {prepareManualC15,HSGameDataAPI}=await build()
 const plan={upgrades:[19],fundAbyss:true}
 for(const active of [true,false]){
  const v=variant(active)
  async function replay(steps=[]){
   const {file}=v.source(id,30,steps)
   if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file))
   if(process.argv.includes('--capture-one')){
      const result=await v.reference(id,30,steps)
      console.log('capture',active,result.after.platonicUpgrades[19],result.farm.c10,result.farm.rate)
      process.exit(0)
   }
   throw Error('Replay missing')
  }
  const b=await replay()
  const api=new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
  api._updateGameData(b.start)
  const solve=prepareManualC15(api,b,3600)
  const result=solve(plan),n=await replay(result.steps)
  assert.ok(result.income&&b.farm.c10>0&&n.farm.c10>0)
  assert.equal(n.start.platonicUpgrades[19],0)
  assert.equal(n.after.platonicUpgrades[19],1)
  assert.equal(n.after.wowAbyssals,result.remaining)
  assert.equal(n.after.hepteracts.abyss.BAL,result.entry.hepteracts.abyss.BAL)
  assert.deepEqual(n.after.platonicUpgrades,result.entry.platonicUpgrades)
  const effect=p=>api.createCalculationSnapshot(p).ambrosia.getAmbrosiaUpgradeEffects('ambrosiaHyperflux').hyperFlux
  assert.equal(effect(n.after),active?1.07:1)
  const native=n.farm.rate/b.farm.rate, predicted=result.income.rate/b.farm.rate
  const factor=result.income.payout/n.entryPayout
  console.log({active,native,predicted,entryError:factor-1,farmError:predicted/native-1})
  if(!process.argv.includes('--capture-one')){
    assert.ok(Math.abs(predicted/native-1)<.01)
    assert.ok(Math.abs(factor-1)<.01)
  }
 }
}
run().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
