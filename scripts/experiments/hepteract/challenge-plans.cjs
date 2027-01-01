// Persistent ascension challenges. Rebuild the earning state once per
// distinct set of targets. Never modify a source wallet or its controls.
const ids=[11,12,14,13]
function capForC10(cap,c10) {
    return Math.min(cap,c10<=10?c10:5+Math.floor(c10/2))
}
function requiredC10(n) {return n<=10?n:2*n-10}
function instantTime(id,clears,target) {
    return 1.5+.025*(id===13?requiredC10(target):clears)
}

function options(counts,cap,instant) {
    const remaining=ids.filter(i=>counts[i]<cap)
    if (!remaining.length) return []
    const plans=new Map()
    const add=(group,partial=false)=>{
        const targets=remaining.filter(i=>group.includes(i)).map(id=>({
            id,target:partial?Math.ceil((counts[id]+cap)/2):cap
        }))
        if (!targets.length) return
        let duration=0,resets=0
        for (const {id,target} of targets) {
            const clears=target-counts[id]
            // C13 limits C10 to one clear per tick. Other instant clears
            // reuse C10. Allow two 750 ms input gaps per challenge.
            if (instant) duration+=instantTime(id,clears,target)
            else {
                duration+=1.5
                for(let n=counts[id]+1;n<=target;n++)
                    duration+=.75+(id===13 ? .025*requiredC10(n) : .3)
            }
            resets+=instant?1:clears
        }
        plans.set(JSON.stringify(targets),{targets,seconds:Math.ceil(duration),resets,instant})
    }
    add(ids)
    add([11,12,14])
    add([13])
    if (!instant) {
        add([14])
        add([14,13])
        add([14],true)
        add([13],true)
    }
    return [...plans.values()]
}
function earned(s,targets) {
    const challengecompletions=[...s.challengecompletions]
    const highestchallengecompletions=[...s.highestchallengecompletions]
    for (const {id,target} of targets) {
        challengecompletions[id]=Math.max(challengecompletions[id],target)
        highestchallengecompletions[id]=Math.max(highestchallengecompletions[id],target)
    }
    return {...s,challengecompletions,highestchallengecompletions}
}
function menu(t,api,s) {
    if (s.singularityChallenges.oneChallengeCap.enabled || s.singularityChallenges.limitedTime.enabled) return []
    const ctx=api.createCalculationSnapshot(s)
    const u=s.platonicUpgrades
    let cap=30+5*+(u[5]>0)+5*+(u[10]>0)+20*+(u[15]>0)
    for (const key of ['singChallengeExtension','singChallengeExtension2','singChallengeExtension3'])
        cap+=ctx.goldenQuark.getGQUpgradeEffect(key,'ascensionCapIncrease')
    cap+=Number(ctx.getSingularityChallengeEffect('oneChallengeCap','ascCapIncrease2')??0)
    const limit=capForC10(cap,t.corruptionChallengeCaps(ctx,s)[10])
    if (!(limit>0) || !Number.isSafeInteger(limit)) return []
    const instant=ctx.quarkShop.getShopUpgradeEffects('instantChallenge2','unlocked')
    const plans=options(s.challengecompletions,limit,instant)
    // An automatic exit at the actual cap skips the reset with Instant
    // Challenge 2. A manual exit or running Auto Ascend resets instead.
    if (instant && limit===cap && s.retrychallenges && !s.autoAscend && !s.autoChallengeRunning &&
        !s.singularityChallenges.limitedAscensions.enabled && !s.singularityChallenges.barDependence.enabled) {
        for (const plan of plans) {
            const {id,target}=plan.targets.at(-1)
            plan.finalSeconds=instantTime(id,target-s.challengecompletions[id],target)
        }
    }
    return plans
}

// A push can start after several seconds of challenge play. Keep the
// complete first order, but never execute any subsequent ascension's buys.
function immediateActions(actions) {
    const end=actions.findIndex(a=>a.action==='ascend' || a.action==='value pending payout')
    return actions.slice(0,end<0?undefined:end).filter(a=>
        a.action==='push' || a.action==='challenges' || (a.at===0 && ['buy','buy AOAG'].includes(a.action)))
}
// Recovery has no purchase authority. A route relying on a hypothetical
// purchase cannot explain what to push with the actual inventory.
function followUpActions(actions) {
    const now=immediateActions(actions)
    return now.every(a=>a.action==='push' || a.action==='challenges')?now:[]
}
module.exports={menu,options,earned,capForC10,requiredC10,immediateActions,followUpActions}
