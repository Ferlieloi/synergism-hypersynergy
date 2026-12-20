// Offline calculator. The only required input is a current-format GDS player
// snapshot. Accept the initial player in a replay file for reproducible checks.
const fs=require('node:fs')
const build=require('./prototype/test-c15-production.cjs')
async function main(){
    const [file,duration='219',choice='auto']=process.argv.slice(2)
    if (!file) throw Error('Expected player JSON, optional seconds, then auto, current or a level.')
    const snapshot=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    const player=snapshot.initial ?? snapshot
    if (!Number.isInteger(player?.corruptions?.used) || !Array.isArray(player.corruptions.tokenCompletions))
        throw Error('Use a current-format GDS player snapshot. Older saves require game migration first.')
    const {HSGameDataAPI,adviseFarm}=await build()
    const api=new HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    api._updateGameData(player)
    const level=choice==='auto'?undefined:choice==='current'?player.corruptions.used:Number(choice)
    const {currentPayout,farm,withoutSacrifices,warning}=await adviseFarm(api,player,Number(duration),level)
    const fmt=n=>n.toExponential(5)
    console.log('Current ascension payout',fmt(currentPayout),'hepteracts')
    console.log('Next ascension',farm.seconds+'s','at corruption',farm.level,'with',farm.completions[9],'C10 completions')
    if(farm.mode==='repeat-capped') console.log('Assumes the same capped challenges. Missing shard precision prevents a corruption search.')
    if(farm.seconds>219) console.log('Assumes constant stats after 219 seconds.')
    console.log('Estimated payout',fmt(farm.payout),'hepteracts, averaging',fmt(farm.rate),'per second')
    if(warning) console.log(warning,'Estimated gain',((withoutSacrifices.payout/farm.payout-1)*100).toFixed(1)+'%')
}
main().then(()=>process.exit()).catch(err=>{console.error(err.message);process.exit(1)})
