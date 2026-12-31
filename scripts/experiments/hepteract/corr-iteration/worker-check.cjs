// Run the actual Live search and worker in Node. Optional test refinement is injected
// after the shipped ranking so both runs use the exact same initial shortlist.
const path=require('path'),fs=require('fs'),assert=require('node:assert/strict')
const {read,dir,build}=require('./predict.cjs')
const workerPlugin=require('../../../corruption-worker-plugin.cjs')
const root=path.resolve(__dirname,'../../../..')
const extra=`
        const first=best
        const seen=new Map(details.map(x=>[x.level,x]))
        const added=[]
        // Keep the original snapshot. A higher neighbour excluded by the quick pass
        // must have a chance to win if the detailed winner sits on an open edge.
        for(let i=0;i<12 && best.level<max;i++){
            const l=best.level+1
            if (prepared.capScores[l]<=best.scoreLog10)break
            let next=seen.get(l)
            if(!next){
                next=(await score([l],'detailed'))[0]
                seen.set(l,next)
                added.push(next)
            }
            if(next.scoreLog10<=best.scoreLog10)break
            best=next
        }
        globalThis.report={first,best,added,shortlist}
`
async function main(){
 const x=await build()
 const src='./src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search'
 const b=await require('esbuild').build({absWorkingDir:root,stdin:{contents:"export {searchCorruption} from '"+src+"'",resolveDir:root},
 bundle:true,write:false,platform:'node',format:'cjs',plugins:[workerPlugin({minify:true}),{name:'study',setup(b){
 b.onLoad({filter:/hs-corruption-search\.ts$/},args=>{
 const s=fs.readFileSync(args.path,'utf8').replace('const best = rankCorruptionResults','let best = rankCorruptionResults')
 return {loader:'ts',contents:s.replace('if (!compareCurrent)',extra+'if (!compareCurrent)')}
 })
 }}]})
 class LocalWorker {
    constructor(url){
        this.self={postMessage:data=>this.onmessage({data:structuredClone(data)})}
        Function('self','MessageChannel',url)(this.self,class {port1={};port2={}})
    }
    postMessage(data){this.self.onmessage({data:structuredClone(data)})}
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
    const {best}=await out.exports.searchCorruption(input,true,2)
    assert.equal(JSON.stringify(input),initial)
    const {first,added}=globalThis.report
    console.log(key,first.level,'->',best.level,'extra',added.map(x=>x.level+'='+x.completions[10]).join(' '),'ms',Date.now()-t)
    fs.writeFileSync(path.join(dir,key+'.worker.json'),JSON.stringify(globalThis.report))
    assert.equal(first.level,read(key+'.prediction').best.level)
 }
}
main().then(()=>process.exit()).catch(e=>{console.error(e);process.exit(1)})
