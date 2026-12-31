// Run the current browser worker against native winners, skipping the old scan.
const fs=require('node:fs'),Module=require('node:module')
const file=require.resolve('./browser-method-b.cjs')
const mod=new Module(file,module)
mod.filename=file
mod.paths=module.paths
const original=fs.readFileSync(file,'utf8')
const source=original.replace('of [true,false]', 'of [false]')
    .replace("[['prior',true,2],['updated',true,2],['updated',false,2],['updated',false,1]]","[['updated',true,2],['updated',false,2],['updated',false,1]]")
    .replace("['483d704-0-short',60]","['483d704-0-short',60],['9a08e30-0-short',58]")
mod._compile(source,file)
