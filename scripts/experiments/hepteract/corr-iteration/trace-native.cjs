const fs=require('node:fs'),Module=require('node:module')
const file=require.resolve('./native.cjs')
const mod=new Module(file,module)
mod.filename=file
mod.paths=module.paths
const original=fs.readFileSync(file,'utf8')
const source=original.replace('let elapsed=0,stages=[]','let elapsed=0,stages=[],samples=[]')
    .replace('if(p.currentChallenge[k]===c)native.settleLower(c)',`
        if(c>=8 && p.currentChallenge[k]===c && level>0) samples.push({elapsed,c,data:copy(p)})
        if(p.currentChallenge[k]===c)native.settleLower(c)`)
    .replace('return {initial,stages,payout','return {samples,initial,stages,payout')
    .replace("levelString,style].join", "levelString,style,'trace'].join")
if(!source.includes('samples.push') || !source.includes("'trace'"))throw Error('Replay changed')
mod._compile(source,file)
