const {read,build}=require('./predict.cjs')
async function run(){
 const x=await build()
 for(const key of process.argv.slice(2)){
    const p=read(key).stages.at(-1).data
    const m=x.model(p), base=read(key+'.prediction')
    const rows=[...base.details]
    let best=base.best
    console.log(key,'base',best.level,'c10',best.completions[10])
    for(let i=0;i<12;i++){
      const l=best.level+1
      if(l>m.maxLevel)break
      const r=rows.find(x=>x.level===l)??x.predictCorruptionLevel(m,l,1,true)
      console.log(l,r.completions.slice(6).join(),r.scoreLog10)
      if(r.scoreLog10<=best.scoreLog10)break
      best=r
    }
 }
}
run().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
