// Same protected ordinary replay, with either two manual sacrifices or a real-time timer.
const fs=require('node:fs'),Module=require('node:module')
const file=require.resolve('./native.cjs')
const mod=new Module(file,module)
mod.filename=file
mod.paths=module.paths
const policy=process.argv[5]||'manual'
if(policy!=='manual' && !(Number.isFinite(+policy) && +policy>=0)) throw Error('Invalid timer')
const source=fs.readFileSync(file,'utf8').replace('signature=protectedState(p)',`
    Object.assign(p.ants.toggles,{autoSacrificeEnabled:${policy!=='manual'},autoSacrificeMode:1,autoSacrificeThreshold:${Number(policy)||0}})
    signature=protectedState(p)`)
    .replace('const passes=[]','const passes=[],manual=[]')
    .replace('passes.push(p.challengecompletions.slice(1,11))',`
      passes.push(p.challengecompletions.slice(1,11))
      if(!p.ants.toggles.autoSacrificeEnabled && passes.length<=2 && native.antReady()){
        native.sacrificeAnts()
        if(p.antSacrificeTimerReal!==0) throw Error('Sacrifice failed')
        manual.push(elapsed)
      }`)
    .replace('prior,passes,elapsed','prior,passes,manual,elapsed')
    .replace("levelString,style].join", "levelString,style,'ants-"+policy+"'].join")
    .replace("const meta={bundleSha256","const meta={antPolicy:'"+policy+"',bundleSha256")
if(!source.includes('manual.push(') || !source.includes("'ants-'".slice(0,-1)))throw Error('Replay changed')
mod._compile(source,file)
