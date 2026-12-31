// Fast path through the growth tests without the full worker comparison.
const fs=require('node:fs'),Module=require('node:module')
const file=require.resolve('../../../tests/test-corruption-prediction.cjs')
const mod=new Module(file,module)
mod.filename=file
mod.paths=Module._nodeModulePaths(require('path').dirname(file))
const original=fs.readFileSync(file,'utf8')
const source=original.slice(0,original.indexOf('    const n = Math.floor(275')).split('    for (const tax of [0.1')[0] +
original.slice(original.indexOf('    const reference = require'),original.indexOf('    const coinInput = buildCorruptionCoinInput'))+
original.slice(original.indexOf('    const finite = {...normal'),original.indexOf('    const finiteAPI ='))+
original.slice(original.indexOf('    function growthSample'),original.indexOf('    const targetData =')).replace('const reset = sampled;', 'const reset = sampled;').replace('return { reset, after: sampled };','console.log(reset,sampled);return { reset, after: sampled };')+
'\n} main().then(()=>process.exit()).catch(err=>{console.error(err);process.exit(1)})'
mod._compile(source,file)
