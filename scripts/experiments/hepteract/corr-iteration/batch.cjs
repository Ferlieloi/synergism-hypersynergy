const {promisify}=require('node:util'),exec=promisify(require('node:child_process').execFile)
const path=require('node:path')
const tasks=process.argv.slice(2)
async function worker(){
 while(tasks.length){
    const work=tasks.shift()
    const [id,levels,style='full',predict]=work.split(':')
    try{
       const run=async (tool,args)=>{const a=await exec(process.execPath,[path.join(__dirname,tool+'.cjs'),...args],{timeout:240000});console.log(a.stdout.trim().replace(/\s+/g,' '))}
       await run('native',[id,levels,style])
       if(predict)await run('predict',[id+'-'+levels+'-'+style])
    }catch(e){console.error(work,e.message.slice(0,500));process.exitCode=1}
 }
}
Promise.all([worker(),worker(),worker()])
