// A projected farm needs blessings from the surplus. A purchase from the
// same reset must be priced on the unopened balances, including any earlier
// steps of its order. Keep the two views local to these immutable snapshots.
const deferred=new WeakMap()
const names={wowCubes:'cubes',wowTesseracts:'tesseracts',wowHypercubes:'hypercubes',wowPlatonicCubes:'Platonic cubes'}
const keys=Object.keys(names)

function rememberBank(state,raw,settle,digitGain) {
    deferred.set(state,{raw,settle,digitGain})
    return state
}

function purchaseBalances(s) {
    const bank=deferred.get(s)
    if (!bank) return s
    const b=bank.raw
    return {...s,wowCubes:b.wowCubes,wowTesseracts:b.wowTesseracts,wowHypercubes:b.wowHypercubes,wowPlatonicCubes:b.wowPlatonicCubes}
}

function paidCubes(s,paid,remaining) {
    const bank=deferred.get(s)
    if (!bank) return Object.assign(paid,remaining)
    const {raw,settle,digitGain}=bank
    // The common case spends only hepteracts. Reuse the opening as-is.
    if (keys.every(k=>Number(raw[k])===remaining[k])) {
        deferred.set(paid,bank)
        return paid
    }
    // Re-open from the original blessings, never from a shorter prefix's
    // projected opening. Smart open can cross a digit after a PU debit.
    const before={...raw,...remaining}
    const {next}=settle(before,undefined,true,true,digitGain)
    for (const k of keys) paid[k]=next[k]
    paid.cubeBlessings=next.cubeBlessings
    paid.tesseractBlessings=next.tesseractBlessings
    paid.hypercubeBlessings=next.hypercubeBlessings
    paid.platonicBlessings=next.platonicBlessings
    return rememberBank(paid,before,settle,digitGain)
}

function missingCube(reason) {
    return names[reason?.match(/^PU20 needs more (wow\w+)$/)?.[1]]
}

// Once the Abyss bill is covered, the limiting cube payment can still
// require another bank. Reprice with the actual cubes after the reset.
function materialTarget(s,cost,rewards,pending,tau,elapsed) {
    if (!(pending>0)) return
    let ratio=0
    for (const [i,k] of keys.entries()) {
        const missing=cost.cubes[i]-Number(s[k])
        if (missing<=0) continue
        if (!(rewards[k]>0)) return
        ratio=Math.max(ratio,missing/rewards[k])
    }
    if (!(ratio>0 && Number.isFinite(ratio))) return
    const targetStock=s.wowAbyssals+pending*ratio
    if (!Number.isFinite(targetStock)) return
    const wait=Math.max(0,Math.ceil(elapsed*(ratio**(1/tau)-1)))
    return {kind:'reset',reason:'materials',goal:null,targetStock,wait}
}

module.exports={rememberBank,purchaseBalances,paidCubes,missingCube,materialTarget}
