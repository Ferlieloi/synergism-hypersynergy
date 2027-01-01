const assert = require('node:assert/strict')
const { test } = require('node:test')
const { requiredC10, capForC10, earned, menu, options, immediateActions } =
    require('../experiments/hepteract/challenge-plans.cjs')

function player(omega = false) {
    const challengecompletions = [...Array(11).fill(0),45,45,16,50,0]
    return {
        challengecompletions,highestchallengecompletions:[...challengecompletions],
        platonicUpgrades:{5:1,10:1,15:+omega},
        singularityChallenges:{oneChallengeCap:{enabled:false},limitedTime:{enabled:false}}
    }
}

test('C10 requirement inversion and the independent ascension cap', () => {
    for (let n=1;n<=100;n++) {
        assert.equal(capForC10(100,requiredC10(n)),n)
        assert.equal(capForC10(100,requiredC10(n)-1),n-1)
        assert.equal(capForC10(n,requiredC10(n)+2),n)
    }
    assert.equal(capForC10(60,109),59)
    assert.equal(capForC10(70,130),70)
})

test('revisits preserve earned counts, skip capped challenges and leave the save intact', () => {
    const p=player(), before=structuredClone(p)
    const plans=options(p.challengecompletions,50,true)
    const full=plans[0]
    assert.deepEqual(full.targets,[{id:11,target:50},{id:12,target:50},{id:13,target:50}])
    assert.equal(full.resets,3)
    const projected=earned(p,full.targets)
    assert.deepEqual(projected.challengecompletions.slice(11,15),[50,50,50,50])
    assert.deepEqual(projected.highestchallengecompletions,projected.challengecompletions)
    assert.deepEqual(options(projected.challengecompletions,50,true),[])
    assert.deepEqual(p,before)
    assert.equal(new Set(plans.map(plan=>JSON.stringify(plan.targets))).size,plans.length)
})

test('early players may stop at a partial C13 or C14 target and pay per clear', () => {
    const counts=[...Array(11).fill(0),51,51,22,48]
    const slow=options(counts,60,false)
    const fast=options(counts,60,true)
    assert.ok(slow.some(x=>x.targets.length===1 && x.targets[0].id===14 && x.targets[0].target===54))
    assert.ok(slow.some(x=>x.targets.length===1 && x.targets[0].id===13 && x.targets[0].target===41))
    assert.equal(slow[0].resets,68)
    assert.equal(fast[0].resets,4)
    assert.ok(slow[0].seconds>fast[0].seconds)
    assert.deepEqual(slow[0].targets.map(x=>x.id),[11,12,14,13])
})

test('Omega changes both caps, single-clear and time exalts cannot suggest a sweep', () => {
    const t={corruptionChallengeCaps:(_,p)=>({10:p.platonicUpgrades[15]?143:113})}
    const api={createCalculationSnapshot:()=>({
        goldenQuark:{getGQUpgradeEffect:()=>3},
        quarkShop:{getShopUpgradeEffects:()=>true},
        getSingularityChallengeEffect:()=>1
    })}
    assert.equal(menu(t,api,player())[0].targets[0].target,50)
    assert.equal(menu(t,api,player(true))[0].targets[0].target,70)
    const paid=player(true)
    paid.retrychallenges=true
    for (const name of ['limitedAscensions','barDependence'])
        paid.singularityChallenges[name]={enabled:false}
    const cap=menu(t,api,paid)
    assert.equal(cap[0].finalSeconds,4.75)
    assert.equal(cap[1].finalSeconds,2)
    assert.equal(cap[2].finalSeconds,4.75)
    const limited={corruptionChallengeCaps:()=>({10:110})}
    assert.ok(menu(limited,api,paid).every(p=>!p.finalSeconds))
    for (const change of [{autoAscend:true},{autoChallengeRunning:true},{retrychallenges:false}])
        assert.ok(menu(t,api,{...paid,...change}).every(p=>!p.finalSeconds))
    for (const name of ['limitedAscensions','barDependence']) {
        const challenges={...paid.singularityChallenges,[name]:{enabled:true}}
        assert.ok(menu(t,api,{...paid,singularityChallenges:challenges}).every(p=>!p.finalSeconds))
    }
    for(const key of ['oneChallengeCap','limitedTime']) {
        const p=player()
        p.singularityChallenges[key].enabled=true
        assert.deepEqual(menu(t,api,p),[])
    }
})

test('keep a delayed C15 instruction but never carry a later purchase back across a reward', () => {
    const buy={action:'buy',at:0}
    const visit={action:'challenges',at:0,seconds:11}
    const push={action:'push',at:11}
    for(const action of ['ascend','value pending payout']) {
        assert.deepEqual(immediateActions([buy,visit,push,{action},buy,visit,push]),[buy,visit,push])
        assert.deepEqual(immediateActions([visit,push,{action},buy]),[visit,push])
    }
    assert.deepEqual(immediateActions([{action:'buy',at:10}]),[])
})
