// Read-only full-run estimate, independent of wallet ranking and its worker pool.
const {planAscensions}=require('./plan-ascensions.cjs')
const {simulateSheet}=require('./sheet-rollout.cjs')

function routeTime(wait,result) {
    // A funded PU20 can still be a long way from sufficient rune offerings.
    const seconds=result.complete?result.seconds:result.pu20Seconds
    if (!(Number.isFinite(seconds) && seconds>=0 && Number.isFinite(wait) && wait>=0)) return
    return {seconds:wait+seconds,complete:!!result.complete}
}

async function estimateRoute({s,pending},beforeOrder) {
    if (s.currentChallenge.ascension || s.platonicUpgrades[20] || s.runeLevels?.[6]) return
    let wait=0, wallet=s
    if (s.challengecompletions[10]) {
        // Use the ordinary timing projection for the first bank. It accounts
        // for the pending payout, opening and ascension count exactly once.
        let forecast
        // Pre-AOAG sheet timing returns the first payable row before any
        // challenge previews. Skip their unused farm and C15 simulations.
        const quote=await planAscensions(s,{nextFarm:true,policy:'sheet',livePending:pending,revisits:false,
            autoCraft:!!s.hsAutoCraft,assumePlatonicMaterials:!!s.hsAssumePlatonicMaterials,
            onForecast:f=>{forecast=f}})
        const best=quote.timing?.best
        if (!best || quote.blocked || best.kind==='hold') return
        wait=best.wait??0
        if (!Number.isSafeInteger(wait) || wait<0) return
        if (!forecast) {
            if (best.kind==='finish' || best.kind==='funded') return {seconds:wait,complete:false}
            return
        }
        const target=Math.max(s.wowAbyssals+pending,best.targetStock??0)
        const bank=forecast.atBudget(target)
        if (!bank) return
        const level=best.level??bank.corruptions.used
        wallet={...bank,corruptions:{...bank.corruptions,used:level,next:level},hsOpenBanked:false}
    }
    // atBudget may supply speculative offerings to quote Platonic purchases.
    // Only offerings earned after the final reset can fund the rune.
    return routeTime(wait,await simulateSheet(wallet,{beforeOrder,verifyRune:true}))
}
module.exports={estimateRoute,routeTime}
