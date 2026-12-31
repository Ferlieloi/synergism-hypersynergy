const {settleConstants}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-constants.cjs')

// Distribute a finite budget across enabled buildings by next-unit price.
// The cost of the nth unit in tier i is 10^i n^3 (zero-based i).
function allocate(owned,budget,enabled) {
    const result=owned.slice()
    if (!(budget>0) || !enabled.some(Boolean)) return {owned:result,spent:0}
    const total=(i,n)=>10**i*(n*(n+1)/2)**2
    const cost=price=>{
        let sum=0
        for(let i=0;i<5;i++) if (enabled[i]) {
            result[i]=Math.max(owned[i],Math.floor(Math.cbrt(price/10**i)))
            sum+=total(i,result[i])-total(i,owned[i])
        }
        return sum
    }
    let lo=0,hi=Math.min(...owned.map((n,i)=>enabled[i]?10**i*(n+1)**3:Infinity))
    while (cost(hi)<=budget && Number.isFinite(hi)) {lo=hi;hi*=2}
    for (let i=0;i<60;i++) {
        const mid=lo+(hi-lo)/2
        if (mid===lo || mid===hi) break
        if (cost(mid)<=budget) lo=mid
        else hi=mid
    }
    let spent=cost(lo)
    for(let n=0;n<5;n++) {
        const next=result.map((q,i)=>enabled[i]?10**i*(q+1)**3:Infinity)
        const price=Math.min(...next)
        if (price>budget-spent) break
        const i=next.lastIndexOf(price)
        if (result[i]+1===result[i]) break
        result[i]++
        spent+=price
    }
    return {owned:result,spent}
}

function bankBuildings(t,api,state,reward) {
    const amount=Math.min(1e300,Number(state.wowTesseracts)+reward)
    const free=api.quarkShop.getShopLevel('shopMindPalace')>0
    const keys=Array.from({length:5},(_,i)=>'ascendBuilding'+(i+1))
    const counts=keys.map((k,i)=>t.tesseractOwned(state[k],i))
    const percentage=state.resetToggleModes.ascension===1
    const budget=!state.researches[190] || !state.tesseractAutoBuyerToggle?0:
        percentage?amount*(100-Math.min(100,state.tesseractAutoBuyerAmount))/100:amount-state.tesseractAutoBuyerAmount
    const {owned,spent}=free?{owned:counts.map((n,i)=>Math.max(n,t.tesseractOwned({paid:amount},i))),spent:0}:
        allocate(counts,budget,state.autoTesseracts.slice(1,6))
    const buildings=Object.fromEntries(keys.map((k,i)=>[k,{...state[k],owned:owned[i]}]))
    return {buildings,spent}
}
module.exports={settleConstants,allocate,bankBuildings}
