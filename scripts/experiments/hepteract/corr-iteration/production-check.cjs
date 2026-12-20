// Check the shipped worker and search directly against the cached replay set.
const path=require('path'),fs=require('fs'),assert=require('node:assert/strict')
const {read,dir,build}=require('./predict.cjs')
const workerPlugin=require('../../../corruption-worker-plugin.cjs')
const root=path.resolve(__dirname,'../../../..')
let requested=[]
async function main(){
 const x=await build()
 const src='./src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search'
 const b=await require('esbuild').build({absWorkingDir:root,stdin:{contents:"export {searchCorruption} from '"+src+"'",resolveDir:root},
 bundle:true,write:false,platform:'node',format:'cjs',plugins:[workerPlugin({minify:true})]})
 class LocalWorker {
    constructor(url){
        this.self={postMessage:data=>this.onmessage({data:structuredClone(data)})}
        Function('self','MessageChannel',url)(this.self,class {port1={};port2={}})
    }
    postMessage(data){if(data.phase==="detailed") requested.push(...data.levels);this.self.onmessage({data:structuredClone(data)})}
    terminate(){}
 }
 const out={exports:{}}
 Function('module','Worker','Blob','URL',b.outputFiles[0].text)(out,LocalWorker,class{constructor([s]){this.s=s}},{createObjectURL:x=>x.s,revokeObjectURL(){}})
 for(const key of process.argv.slice(2)){
    const p=read(key).stages.at(-1).data
    const a=new x.HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    a._updateGameData(p)
    const context=a.getCalculationContext()
    context.talismanUnlocks={exemption:p.unlocks.talismans,wowSquare:p.ascensionCount>=100}
    const input={data:p,target:'hepteracts',context}
    const initial=JSON.stringify(input)
    const t=Date.now()

    const page=process.env.MENU!=='1'
    requested=[]
    const {best,current}=await out.exports.searchCorruption(input,page,Number(process.env.LANES||2))
    const {first,best:expected}=read(key+'.worker')
    console.log(key,first.level,'->',best.level,'expected',expected.level,'probes',requested.join(','),'ms',Date.now()-t)
    assert.equal(best.level,expected.level)
    assert.equal(best.scoreLog10,expected.scoreLog10)
    assert.equal(new Set(requested).size,requested.length)
    assert.equal(current?.level,page?p.corruptions.used:undefined)
    assert.equal(JSON.stringify(input),initial)
 }
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
