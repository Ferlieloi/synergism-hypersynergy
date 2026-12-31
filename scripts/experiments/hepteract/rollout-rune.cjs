const {buyRune}=require('./plan-ascensions.cjs')
const {plannerAPI}=require('./planner-api.cjs')
const {purchasePrices}=require('./spending-loadout.cjs')
const {settleConstants}=require('./rollout-growth.cjs')

// PU20 and its Abyss crafts use the same spending tree as the quoted
// order. Keep the equipped tree for earning offerings and redeeming them.
function paymentTerms(api,wallet) {
    const prices=wallet.hsSpendingPrices??purchasePrices(api,wallet)
    return {autoCraft:!!wallet.hsAutoCraft,assumePlatonicMaterials:!!wallet.hsAssumePlatonicMaterials,
        forgePrice:prices.forge,platonicPrice:prices.platonic}
}

// A freshly reset wallet usually has no offerings yet. The benchmark attempts
// ant sacrifices during order settlement, before the final upgrade and rune.
function checkRune(runtime,wallet,delay) {
    const api=plannerAPI(runtime,wallet)
    const s=settleConstants(runtime,api,{...wallet,researches:runtime.recoveredResearch(wallet)})
    const ctx=api.createCalculationSnapshot(s)
    let stage,balance
    const model=runtime.buildCorruptionPredictionModel(ctx,s,'hepteracts',undefined,
        p=>{stage=p},read=>{balance=read})
    const farm=model.createDetailedProductionRun(s.corruptions.used)
    for (let tick=1;tick<=Math.round(delay*40);tick++) {
        farm.advance(.025,model.startingCompletions,tick>=8 && tick%4===0)
    }
    const log=balance()
    const earned=log===-Infinity?runtime.parseGameDataDecimal(0):runtime.parseGameDataDecimal({mantissa:1,exponent:Math.floor(log)}).times(10**(log-Math.floor(log)))
    const t={...runtime,...paymentTerms(api,wallet)}
    const paid=buyRune(t,api,{...s,runeEXP:stage.runeEXP,offerings:earned},delay)
    return {offeringsLog10:log,complete:!!paid.actions?.some(a=>a.action==='buy AOAG')}
}
module.exports={checkRune,paymentTerms}
