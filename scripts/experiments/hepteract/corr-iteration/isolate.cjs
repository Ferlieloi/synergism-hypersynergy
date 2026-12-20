const {read,build,dir}=require('./predict.cjs'),fs=require('fs'),path=require('path')
const assert=require('node:assert/strict')
async function main(){
 const x=await build()
 const base=read('2aca985-0-full').stages[0].data
 const z=read('2aca985-0,62-full').stages[1].data
 const real=x.model(z).observed
 const tests=[['zero plus observation of 62',base,{observed:real}],['rebuilt 62 without observation',z,{noObs:true}]]
 const output=[]
 for(const [name,p,options] of tests){
   const r=await x.predict(p,options)
   console.log(name,r.best.level,r.scan.map(x=>x.level))
   output.push({name,best:r.best.level,quick:r.scan.map(x=>x.level)})
 }
 fs.writeFileSync(path.join(dir,'ablation.json'),JSON.stringify(output))
 assert.deepEqual(output.map(x=>x.best),[63,55])
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
