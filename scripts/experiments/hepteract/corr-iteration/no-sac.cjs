// Reuse the ordinary replay policy with one setting overridden before its first reset.
// Store the outputs separately so baseline captures and provenance stay intact.
const fs=require('node:fs'),Module=require('node:module')
const file=require.resolve('./native.cjs')
const mod=new Module(file,module)
mod.filename=file
mod.paths=module.paths
const original=fs.readFileSync(file,'utf8')
const source=original.replace('signature=protectedState(p)',`
    if(!p.ants.toggles.autoSacrificeEnabled || p.ants.toggles.autoSacrificeThreshold!==0) throw Error('Expected zero timer')
    p.ants.toggles.autoSacrificeEnabled=false
    signature=protectedState(p)`)
    .replace("levelString,style].join", "levelString,style,'no-sac'].join")
    .replace("const meta={bundleSha256","const meta={autoSacrifice:false,bundleSha256")
if(!source.includes('autoSacrificeEnabled=false') || !source.includes("'no-sac'"))throw Error('Replay changed')
mod._compile(source,file)
