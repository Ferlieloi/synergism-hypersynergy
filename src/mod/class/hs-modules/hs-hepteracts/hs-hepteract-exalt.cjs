// Shared by the panel, the worker and the offline planner. Reject partially
// loaded saves too, including a stale enabled flag after leaving an Exalt.
function farmingMode(player) {
    const active = Object.entries(player.singularityChallenges ?? {}).filter(([, state]) => state?.enabled)
    if (!player.insideSingularityChallenge) return active.length ? undefined : 'ordinary'
    if (active.length !== 1) return
    const [[key, { completions }]] = active
    if (!['noSingularityUpgrades', 'oneChallengeCap', 'limitedAscensions', 'noQuarkUpgrades', 'noOcteracts',
        'noAmbrosiaUpgrades', 'limitedTime', 'sadisticPrequel', 'taxmanLastStand', 'barDependence'].includes(key)) return
    if (Number.isSafeInteger(completions) && completions >= 0) return key + '/' + completions
}

// The game's Platonic auto checks PU15 before the later Abyss purchases.
// Restoring it after a craft can buy Omega even when the order omitted it.
function risksAutoOmega(player) {
    return !!(player.singularityChallenges?.oneChallengeCap?.enabled && !player.platonicUpgrades[15]
        && player.highestSingularityCount >= 50 && player.autoPlatonicUpgradesToggle)
}

// Helper.ts awards 0.05 ascension seconds per red reward in EX10.
// Only the RealReal timer advances at wall speed, even with One Mind.
function farmElapsed(player) {
    return player.singularityChallenges?.barDependence?.enabled ? player.ascensionCounterRealReal : player.ascensionCounterReal
}

function barClockRate(api, player) {
    if (!player.singularityChallenges?.barDependence?.enabled) return 1
    return 0.05 * (player.hsBarRates?.redRewardPerSecond ?? api.ambrosia.calculateBarChargingIncome()?.redRewardPerSecond ?? 0)
}

// Changing the routing changes projected time, while partial fills and
// stored points fluctuate during normal play with the same long-run rate.
function barRouting(player) {
    if (!player.singularityChallenges?.barDependence?.enabled) return
    const reactor = player.purpleReactor
    return [reactor?.ambrosiaBarPointPercentage, reactor?.redAmbrosiaBarPointPercentage, !!player.encabulatorOvercapToggle]
}

module.exports = { farmingMode, risksAutoOmega, farmElapsed, barClockRate, barRouting }
