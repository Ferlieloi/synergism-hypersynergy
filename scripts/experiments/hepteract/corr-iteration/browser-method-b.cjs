// Compare the previous and current search functions in actual browser workers.
// Use the same frozen offline game checkpoint each time. No game page or server needed.
const {launchChrome}=require('../../../harness/lib/chrome.cjs')
const {connectCdp}=require('../../../harness/lib/cdp.cjs')
const {build,dir,read}=require('./predict.cjs')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../../../..')
const plugin=require('../../../corruption-worker-plugin.cjs')
async function bundle(previous){
 const src='src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search.ts'
 const plugins=[plugin({minify:true})]
 if(previous)plugins.push({name:'prior',setup(b){
    b.onLoad({filter:/hs-corruption-search\.ts$/},()=>({loader:'ts',contents:require('node:child_process')
      .execFileSync('git',['show','c785ae5:'+src],{cwd:root,encoding:'utf8'})}))
 }})
 const b=await require('esbuild').build({absWorkingDir:root,stdin:{contents:"export {searchCorruption} from './"+src+"'",resolveDir:root},
     bundle:true,write:false,platform:'browser',format:'iife',globalName:previous?'prior':'updated',plugins})
 return b.outputFiles[0].text
}
async function main(){
 const x=await build()
 const chrome=await launchChrome({port:9476,profile:fs.mkdtempSync(path.join(dir,'method-b-')),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']})
 let cdp
 try{
    cdp=await connectCdp(chrome.port)
    for(const old of [true,false])await cdp.evaluate(await bundle(old)+'\n;true')
    for(const [key,expected] of [['2aca985-0-full',63],['483d704-0-short',60]]){
       const data=read(key).stages.at(-1).data
       const a=new x.HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
       a._updateGameData(data)
       const context=a.getCalculationContext()
       context.talismanUnlocks={exemption:data.unlocks.talismans,wowSquare:data.ascensionCount>=100}
       await cdp.evaluate('window.snapshot='+JSON.stringify({data,context,target:'hepteracts'})+';true')
       for(const [name,page,lanes] of [['prior',true,2],['updated',true,2],['updated',false,2],['updated',false,1]]){
          const result=await cdp.evaluate(`(async()=>{
             const original=JSON.stringify(snapshot), t=performance.now()
             const {best,current,warnAntTimer}=await ${name}.searchCorruption(snapshot,${page},${lanes})
             return {warnAntTimer,level:best.level, c10:best.completions[10], current:current?.level, ms:Math.round(performance.now()-t), intact:original===JSON.stringify(snapshot)}
          })()`)
          console.log(key,name,page?'page':'quickbar',lanes,JSON.stringify(result))
          assert.equal(result.level,name==='prior'?read(key+'.prediction').best.level:expected)
          assert.equal(result.current,page?0:undefined)
          assert.ok(result.intact)
          if(name==='updated')assert.equal(result.warnAntTimer,key==='2aca985-0-full')
       }
    }
 }finally{cdp?.close();chrome.kill()}
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
