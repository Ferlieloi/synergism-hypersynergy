const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const file = path.resolve(__dirname, '../../src/mod/class/hs-modules/hs-hepteracts/hs-cube-reserve.ts')
const runtime = new Module(file)
runtime._compile(require('esbuild').buildSync({
    entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text, file)
const { cubeSurplus, cubeDigitGain, smartCubeCount, OPENABLE_CUBES } = runtime.exports
const p = { highestSingularityCount: 10, challengecompletions: { 11: 1, 13: 1, 14: 1 } }
for (const key of OPENABLE_CUBES) {
    for (const bad of [0, -1, 1, Infinity, NaN, 10, 100, 1e30, 1e300]) assert.equal(cubeSurplus(key, bad, p), 0)
    assert.equal(cubeSurplus(key, 999, p), 899)
    assert.equal(cubeSurplus(key, 1234.5, p), 234)
    assert.equal(cubeSurplus(key, 999, {...p, highestSingularityCount: 9}), 0)
    if (key !== 'wowCubes') assert.equal(cubeSurplus(key, 999, {...p, challengecompletions: {}}), 0)
    for (let e = 0; e < 300; e++) {
        const base = 10 ** e
        for (const ratio of [1, 1 + Number.EPSILON, 1.1, 3.75, 7.4, 9.9999, 10 - 2e-15]) {
            const stock = base * ratio
            const n = cubeSurplus(key, stock, p)
            const leftover = stock - n
            assert.ok(Number.isInteger(n) && n >= 0)
            assert.equal(Math.floor(Math.log10(leftover)), Math.floor(Math.log10(stock)))
            assert.ok(leftover - base < Math.max(1, stock * 1e-14) || Math.floor(Math.log10(stock)) > e)
        }
    }
}
const gain=cubeDigitGain({
    calculateTotalCubesExp:()=>1000,
    ambrosia:{getAmbrosiaUpgradeEffects:key=>key==='ambrosiaCubeLuck1'?{ambrosiaLuck:40}:{quarks:2}},
    luck:{calculateLuck:()=>({luckBase:1000})}
})
assert.equal(gain,.0005)
const farm={...p, researches:Array(200).fill(0),cubeUpgrades:[],
    cubeBlessings:{accelerator:1e90},tesseractBlessings:{accelerator:1e90},
    hypercubeBlessings:{accelerator:1e90},platonicBlessings:{scoreBonus:1e90}}
// S193. The same reserve protects different digits on either side of the payout.
const { platonicOpeningThreshold } = runtime.exports
const near = {...farm,wowPlatonicCubes:1e100,platonicBlessings:{scoreBonus:1.636e100}}
assert.equal(platonicOpeningThreshold(near,9.885933e101),102)
assert.equal(platonicOpeningThreshold(near,9.914126e101),undefined)
assert.equal(platonicOpeningThreshold(near,9.7e101),undefined)
assert.equal(platonicOpeningThreshold({...near,challengecompletions:{}},9.885933e101),undefined)
assert.equal(platonicOpeningThreshold({...near,platonicBlessings:{scoreBonus:2e102}},9.885933e101),undefined)
for (const missing of [0,undefined,NaN,Infinity,-1,1e300]) assert.equal(platonicOpeningThreshold(near,missing),undefined)
for (const key of OPENABLE_CUBES) {
    const stock=9e75
    // Same stock and rewards. Tiny additions favour a future digit only
    // when the relevant Ambrosia hybrid is active.
    assert.equal(smartCubeCount(key,stock,farm,gain),0)
    assert.equal(smartCubeCount(key,stock,farm,0),cubeSurplus(key,stock,p))
    assert.equal(smartCubeCount(key,9e90,farm,gain),cubeSurplus(key,9e90,p))
    assert.equal(smartCubeCount(key,1e76,farm,gain),0)
}
// Accumulating five rewards reaches the next decade on a mature farm.
let saved=1e75,alwaysOpen=saved
for(let i=0;i<5;i++){
    saved+=2e75
    alwaysOpen+=2e75
    saved-=smartCubeCount('wowCubes',saved,farm,gain)
    alwaysOpen-=cubeSurplus('wowCubes',alwaysOpen,p)
}
assert.ok(saved>=1e76 && alwaysOpen<1e76)
// Free openings can still be worthwhile when this tier is saturated.
farm.cubeBlessings.accelerator=1e72
farm.researches[153]=1
farm.researches[183]=1
assert.equal(smartCubeCount('wowHypercubes',9e75,farm,gain),cubeSurplus('wowHypercubes',9e75,p))
console.log('Smart opening preserves current digits and weighs the next digit against blessing growth.')
