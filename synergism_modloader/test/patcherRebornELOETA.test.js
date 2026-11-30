const test = require('node:test')
const assert = require('node:assert/strict')
const { patchBundle } = require('../lib/patcher.js')

const run = (source, hook) => {
    const window = { __HS_updateRebornELOETA: hook }
    const warnings = []
    const patched = patchBundle(source, {
        log() {},
        warn: (...args) => warnings.push(args.join(' '))
    })
    return {
        game: new Function('window', patched)(window),
        report: window.__HS_PATCH_REPORT,
        warnings: warnings.filter(message => message.includes('Reborn ELO ETA')),
        window
    }
}

const altarSource = `"use strict";
    let calls=0,calc=()=>{calls++;return(125-25)/2},timer={};
    let dom=id=>id==="rebornELOTimeRemaining"?timer:{},format=e=>e+" seconds",translate=(key,value)=>value.x;
    let show=lotus=>{let rate=dom("rebornELOPerSecond"),time=dom("rebornELOTimeRemaining");
        lotus?(rate.innerHTML="Lotus",time.innerHTML="<br>"):
            (rate.innerHTML="Normal",time.innerHTML=translate("ants.rebornELOTimeToMax",{x:format(calc(),0,!0)}))};
    return {calc,show,timer,calls:()=>calls}`

test('Reborn ELO ETA: notifies only from the renderer and leaves the original text and calculator intact', () => {
    const seen = []
    const { game, report, warnings } = run(altarSource, seconds => {
        seen.push([seconds, game.timer.innerHTML])
        return 99
    })

    assert.equal(report.rebornELOETA, true)
    assert.deepEqual(warnings, [])
    assert.equal(game.calc(), 50)
    assert.deepEqual(seen, [])
    game.show(false)
    game.show(true)
    assert.equal(game.calls(), 2)
    assert.deepEqual(seen, [[50, '50 seconds'], [undefined, '<br>']])
})

test('Reborn ELO ETA: preserves the game value without a hook and if the hook throws', () => {
    const noHook = run(altarSource).game
    noHook.show(false)
    assert.equal(noHook.timer.innerHTML, '50 seconds')

    const throwing = run(altarSource, () => { throw new Error('bad projection') }).game
    throwing.show(false)
    assert.equal(throwing.timer.innerHTML, '50 seconds')
})

test('Reborn ELO ETA: supplies native rates and stage cost lazily', () => {
    const source = altarSource
        .replace('calc=()=>{calls++;return(125-25)/2}', `player={ants:{rebornELO:25,immortalELO:125}},
            required=e=>2*e,calc=()=>{calls++;return(required(player.ants.immortalELO)-required(player.ants.rebornELO))/4}`)
        .replace('let show=', `let rateCalls=0,speed=()=>2,production=(tier,mult)=>{
            rateCalls++;return {ln:()=>Math.log((tier+1)*mult)}};
            let ants=()=>{let sp=speed(),first=production(0,sp);
                dom("crumbsPerSecond").textContent=translate("ants.crumbsPerSecond",{x:format(first,2,true,false)});
                dom("crumbCoinMultiplier").textContent="coin"};
            let multiplier=()=>1.5,worker=()=>translate("ants.producers.0.eloInformation",{x:format(multiplier(),2,true)});
            let show=`)
        .replace('let rate=dom', `let elo=100;dom("ELO").innerHTML=translate("ants.yourAntELO",{x:format(elo,2,true)});
            let rate=dom`)
        .replace('return {calc,show,timer,calls:()=>calls}', 'return {calc,show,timer,rateCalls:()=>rateCalls}')
    let snapshot
    const { game } = run(source, (_seconds, readAntInputs) => { snapshot = readAntInputs })
    game.show(false)
    assert.equal(game.rateCalls(), 0)
    const inputs = snapshot([0, 1])
    assert.deepEqual(inputs.logProduction, [Math.log(2), Math.log(4)])
    assert.equal(inputs.eloPerWorker, 1.5)
    assert.equal(inputs.effectiveELO, 100)
    assert.equal(inputs.requiredProduction(30), 60)
    assert.equal(game.rateCalls(), 2)
    assert.equal(game.timer.innerHTML, '50 seconds')
})

test('Reborn ELO ETA: does not guess when the translated value is not the calculator call', () => {
    const source = altarSource.replace('format(calc(),0,!0)', '12')
    const { report, warnings } = run(source, () => assert.fail('unexpected hook call'))
    assert.equal(report.rebornELOETA, false)
    assert.equal(warnings.length, 1)
})
