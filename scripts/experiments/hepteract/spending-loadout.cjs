// Capture a loadout while it is actually equipped. Saved blueberry slots
// encode requested levels, which may exceed the player's available resources.
function captureSpendingLoadout(s) {
    const {singularityCount,highestSingularityCount,ambrosiaUpgrades}=s
    if (s.insideSingularityChallenge || !Number.isInteger(singularityCount) ||
        !Number.isInteger(highestSingularityCount) ||
        !Number.isFinite(ambrosiaUpgrades?.ambrosiaSingReduction1?.ambrosiaInvested))
        throw Error('Capture the equipped spending loadout in an ordinary singularity.')
    return {singularityCount,highestSingularityCount,ambrosiaUpgrades:structuredClone(ambrosiaUpgrades)}
}

// Keep the real wallet, farming loadout, push, Orb conversion and rune
// redemption separate. Only manual crafting and Platonic prices switch.
function purchasePrices(api,s,loadout) {
    if (loadout && (s.insideSingularityChallenge || loadout.singularityCount!==s.singularityCount ||
        loadout.highestSingularityCount!==s.highestSingularityCount ||
        !Number.isFinite(loadout.ambrosiaUpgrades?.ambrosiaSingReduction1?.ambrosiaInvested)))
        throw Error('Capture the spending loadout again in this singularity.')
    const ctx=api.createCalculationSnapshot(loadout?{...s,ambrosiaUpgrades:loadout.ambrosiaUpgrades}:s)
    return {forge:ctx.calculateSingularityDebuff('Hepteract Costs'),
        platonic:ctx.calculateSingularityDebuff('Platonic Costs')}
}

function checkPrices(expected,current) {
    if (expected.forge!==current.forge || expected.platonic!==current.platonic)
        return {index:0,resource:'spending loadout'}
}

module.exports={captureSpendingLoadout,purchasePrices,checkPrices}
