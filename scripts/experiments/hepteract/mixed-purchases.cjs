const platonicCaps = [0,30,30,30,30,1,10,10,5,1,1,1,10,1,1,1,100,20,40,50,1]
const expected = /^(Unavailable PU|PU\d+ needs more |Locked forge )/

// The value of faster production can be invisible at the current corruption.
// Keep these as a bounded supplement to singles and ordered pairs. Use actual
// quotes, including secondary materials, to find how many levels fit.
function* mixedPurchases(base,quote) {
    const {stock,forge} = base.initial
    if (!(stock>0 && forge.chronos.unlocked && forge.challenge.unlocked)) return
    const production = ['accelerator','acceleratorBoost','multiplier'].filter(key=>forge[key].unlocked)
    for (const fraction of [.0001,.01,.05]) {
        const part = stock*fraction
        const abyss = forge.abyss.unlocked ? stock*.01 : 0
        for (const extra of production.length ? [[],production] : [[]]) {
            const spend = {challenge:part,chronos:(stock-abyss-part*(1+extra.length))*(1-4*Number.EPSILON)}
            if (abyss) spend.abyss = abyss
            for (const key of extra) spend[key] = part
            const name = 'Chronos + '+[...extra,'challenge'].join(' + ')+' ('+(100*fraction)+'% each)'
            yield {name,spend}
            if (!forge.abyss.unlocked) continue
            // Spend only the Abyss already held or explicitly budgeted here.
            // Try the Chronos upgrade first. Other orders remain possible.
            const upgrades = []
            for (const id of [19,17,18]) {
                let low = 0, high = 1+platonicCaps[id]-base.start.platonicUpgrades[id]
                const affordable = n=>{
                    try { quote({spend,upgrades:upgrades.concat(Array(n).fill(id))}); return true }
                    catch (e) { if (expected.test(e.message)) return false; throw e }
                }
                while (high-low>1) {
                    const mid = Math.floor((high+low)/2)
                    if (affordable(mid)) low=mid
                    else high=mid
                }
                upgrades.push(...Array(low).fill(id))
            }
            if (upgrades.length) yield {name:name+' + '+upgrades.length+' Platonic levels',spend,upgrades}
        }
    }
}

module.exports={mixedPurchases,platonicCaps,expected}
