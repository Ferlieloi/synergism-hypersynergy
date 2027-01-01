// Projected wallets restart their local clock at zero after every turn.
// Keep the remaining stages and the API's price basis in sync.
const {plannerAPI}=require('./planner-api.cjs')

function advanceWallet(t,s,seconds) {
    const clock=s.hsBonusClock
    const limited=s.singularityChallenges?.limitedTime?.enabled
    if (!clock && !limited && s.hsDailySeconds==null) return s
    const next={...s}
    if (limited) next.singChallengeTimer=(s.singChallengeTimer??0)+seconds
    if (s.hsDailySeconds!=null) {
        next.hsDailySeconds=s.hsDailySeconds>seconds?s.hsDailySeconds-seconds:undefined
        if (!next.hsDailySeconds) next.hsLastAscension=undefined
    }
    if (!clock) return next
    const {stages}=clock
    const i=stages.findLastIndex(w=>w.at<=seconds)
    const base=stages[i]
    const origin=clock.origin+seconds*1000
    const future=stages.slice(i+1).map(w=>({...w,at:w.at-seconds}))
    next.hsBonusClock=future.length?{origin,stages:[{...base,at:0},...future]}:undefined
    if (i===0) return next

    const previous=s.hsPlannerContext
    const bell=previous.eventData?.HAPPY_HOUR_BELL
    next.hsPlannerContext={...previous,isEvent:base.active,vanillaGlobalEvent:base.event,
        eventData:bell?{HAPPY_HOUR_BELL:{...bell,amount:base.bells,ends:bell.ends.filter(end=>end>origin)}}:undefined}
    if (s.singularityChallenges?.barDependence?.enabled && s.hsBarTree) {
        const idle={...next,hsBarRates:undefined,ambrosiaUpgrades:s.hsBarTree}
        const bars=plannerAPI(t,idle).ambrosia.calculateBarChargingIncome()
        if (!bars) throw Error('Missing EX10 bar income after an event change')
        next.hsBarRates={redRewardPerSecond:bars.redRewardPerSecond,blueRewardPerSecond:bars.blueRewardPerSecond}
    }
    return next
}

module.exports={advanceWallet}
