// A run stores nominal, snapshot-priced income. Event expiration can
// change either the timer earned per second, the value of the *whole*
// timer when collected, or both. Shifting a run never resets this clock.
const {barClockRate}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-exalt.cjs')

function bonusClock(input,api,oneMind) {
    const clock=input.hsBonusClock
    if (!clock?.stages?.length) return
    const base=clock.stages[0]
    const ex10=input.singularityChallenges?.barDependence?.enabled
    const spread=api.calculateAscensionSpread()
    const speed=api.calculateRawAscensionSpeedMult(true)
    const power=oneMind?1+api.purple.getPurpleAmbrosiaUpgradeEffects('aquarius','infiniteTranscriptionExponent'):1
    const multiplier=(raw,exponent)=>raw**(raw>=1?(1+spread)*exponent:1-spread)
    const eventBoost=1+.25*(input.cubeUpgrades[58]??0)
    const measure=stage=>{
        const context={...input.hsPlannerContext,vanillaGlobalEvent:stage.event,isEvent:stage.active,
            eventData:{HAPPY_HOUR_BELL:{amount:stage.bells,ends:[],displayName:''}}}
        // Bonus luck feeds back into the shared cube multiplier. Measure
        // once per distinct stack on the configured Ascension loadout.
        const cube=api.constructor.fromCalculationContext(input,context)
        const luck=cube.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaLuckCube1').cubes
        if (!ex10) return {luck,bars:1}
        // EX10 credits time via red rewards. Use the idle tree here.
        const s={...input,hsBarRates:undefined,ambrosiaUpgrades:input.hsBarTree??input.ambrosiaUpgrades}
        return {luck,bars:barClockRate(api.constructor.fromCalculationContext(s,context),s)}
    }
    const original=measure(base)
    const windows=[]
    for (const stage of clock.stages) {
        const previous=windows.at(-1)
        const scaled=speed*stage.speed/base.speed
        const relative=stage.speed===base.speed?1:multiplier(scaled,power)/multiplier(speed,power)
        // One Mind reprices outgoing count at settlement too, without
        // the additional Aquarius exponent applied to cube income.
        const count=oneMind && stage.speed!==base.speed?multiplier(scaled,1)/multiplier(speed,1):1
        const projected=previous?measure(stage):original
        const award=projected.bars/original.bars
        const rate=(oneMind?1:relative)*award
        const factor=(stage.cubes/base.cubes)*(stage.score/base.score)**.4
            *(stage.active?1:1/eventBoost)*(oneMind?relative:1)*(projected.luck/original.luck)
        const powder=stage.powder/base.powder
        if (![rate,factor,award,powder,count].every(n=>Number.isFinite(n) && n>0)) return
        const at=stage.at
        windows.push({at,factor,rate,powder,award,count,bells:stage.bells,
            offset:previous?previous.offset+at*(previous.rate-rate):0,
            rewardOffset:previous?previous.rewardOffset+at*(previous.award-award):0})
    }
    return {origin:clock.origin,windows}
}

function period(clock,at) {
    // At most a handful of overlapping bonuses. Usually either the first
    // window (immediate settlement) or the last (long-range comparison).
    const a=clock.windows
    if (at<a[1].at) return a[0]
    let i=a.length-1
    while (i && at<a[i].at) i--
    return a[i]
}

function earned(clock,at,seconds,real=false) {
    if (!clock || !seconds) return seconds
    const before=period(clock,at)
    const after=period(clock,at+seconds)
    if (before===after) return seconds*(real?before.award:before.rate)
    return real ? (at+seconds)*after.award+after.rewardOffset-(at*before.award+before.rewardOffset)
        : (at+seconds)*after.rate+after.offset-(at*before.rate+before.offset)
}

function collection(run,wait) {
    return run.bonus ? period(run.bonus,(run.at??0)+wait).factor : 1
}

// The last mathematical second is too late for a manual reset. Offer a
// short lead for bonus collection. Ordinary price and final-PU thresholds
// still use the exact clock. No lead time ever delays an immediate action.
const lead=15
function deadlines(run) {
    if (!run.bonus) return []
    const {windows,origin}=run.bonus
    const result=[]
    let previousDrop=0
    for (let i=1;i<windows.length;i++) {
        const before=windows[i-1],after=windows[i]
        const remaining=after.at-(run.at??0)
        if (!(remaining>0 && after.factor<before.factor)) continue
        const wait=Math.max(run.rebuild??0,Math.floor(remaining-lead))
        // A later deadline still priced before the preceding drop
        // cannot offer a full manual lead. Retain the earlier cue.
        // Price thresholds are generated independently of these cues.
        const shadowed=wait<previousDrop
        previousDrop=remaining
        if (shadowed || wait>=remaining || result.at(-1)?.wait===wait) continue
        // A page and a bell can expire one millisecond apart. The
        // display reports the combined loss, pricing keeps both instants.
        let end=i
        while (end+1<windows.length && windows[end+1].at-after.at<1) end++
        result.push({wait,until:origin+1000*after.at,bells:before.bells-windows[end].bells,
            drop:1-(windows[end].factor/before.factor)**(run.tau??1)})
    }
    return result
}

// A reset earns cubes on collection. Orb purchases use the conversion
// at the end of settlement. Keep it on this plan's projected wallets so
// all prefixes of one purchase use the same event, even after a PU debit.
function powderPrices(clock,quote) {
    if (!clock) return {perOrb:quote}
    const scale=Symbol('Powder conversion')
    return {
        perOrb:s=>quote(s)*(s[scale]??1),
        at:time=>({[scale]:period(clock,time).powder})
    }
}

module.exports={bonusClock,period,earned,collection,deadlines,powderPrices}
