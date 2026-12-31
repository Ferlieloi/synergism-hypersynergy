// Compare complete serial and prepared recommendations across real wallets.
// Include two different fresh saves to exercise a change of player context.
const assert=require('node:assert/strict')
const {readPlayer}=require('../estimate-fast-c15.cjs')
const {planAscensions,withWalletPlanner}=require('../plan-ascensions.cjs')

async function check() {
    const [policy,...files]=process.argv.slice(2)
    if (!policy || files.length<2) throw Error('Supply a policy and at least two fresh wallet snapshots.')
    const options=policy==='adaptive'?{policy:'hybrid',adaptive:{}}:{policy}
    const player={}
    await withWalletPlanner(4,async plan=>{
        // Reuse a single object like the live game. Return to the first
        // wallet to detect lingering caches after a different save.
        const controls=new Map()
        for (const file of [...files,files[0]]) {
            const snapshot=readPlayer(file)
            if (!controls.has(file)) {
                const reference=await planAscensions(structuredClone(snapshot),{oneWallet:true,...options})
                controls.set(file,reference)
            }
            for (const k of Object.keys(player)) delete player[k]
            Object.assign(player,structuredClone(snapshot))
            const prepared=await plan(player,options)
            assert.deepEqual(player,snapshot)
            // Reduced C15 keys and task scheduling can change counters.
            const decision=({stats,...rest})=>JSON.parse(JSON.stringify(rest))
            assert.deepEqual(decision(prepared),decision(controls.get(file)))
            console.log('Verified',policy,'S'+snapshot.singularityCount,prepared.objective)
        }
    })
}
check().then(()=>process.exit()).catch(error=>{console.error(error);process.exit(1)})
