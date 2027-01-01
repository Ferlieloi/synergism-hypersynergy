const assert=require('node:assert/strict')
const {recipe,repriceOrders,quickOrders,quickFills}=require('../budget-orders.cjs')
const {lockedFarm,fundedWallet,closePush,repriceFarmRate}=require('../plan-ascensions.cjs')
const {captureSpendingLoadout,purchasePrices,checkPrices}=require('../spending-loadout.cjs')
const {createAdaptivePlanner,neighbours,refreshAt,shouldRefresh,refreshBonus,creditedTime,fingerprint,settlementInputs,postPreview}=require('../adaptive-planner.cjs')
const {postPushLeaders}=require('../wallet-finalists.cjs')
const {due}=require('../next-farm.cjs')

{
    const active=(at,rune=1)=>({hsBonusClock:{stages:[{at:0},{at:at/2},{at}]},runeLevels:{6:rune}})
    assert.equal(refreshBonus(active(121),active(120)),false) // second drop, after the next expiry
    for (const t of [240,86400,172800]) {
        assert.equal(refreshBonus(active(t+1),active(t)),true)
        assert.equal(refreshBonus(active(t),active(t-1)),false)
        assert.equal(refreshBonus(active(t+1),active(t,0)),false)
        assert.equal(refreshBonus(undefined,active(t)),false)
        assert.equal(refreshBonus(active(t),{}),false)
    }
}
for (let workers=2;workers<=12;workers++) createAdaptivePlanner({workers}).cancel()
for (const workers of [1,2.5,13,NaN]) assert.throws(()=>createAdaptivePlanner({workers}),/workers/)

// A fresh high-singularity wallet must keep both holding and buying viable
// even when multiplying rates first would overflow.
assert.equal(repriceFarmRate(2e165,3e165,3e165),2e165)
assert.equal(repriceFarmRate(2e165,3e165,6e165),4e165)
assert.equal(repriceFarmRate(7,3,5),7*5/3)

// A close paid push may earn a higher corruption even though a push
// without the purchase cannot set a new record.
const paid={exit:{},actions:[{action:'buy'},{action:'push'}],seconds:286}
const winner={actions:[{action:'buy'}],seconds:282}
const rows=[winner,{...paid,seconds:301},paid,{...paid,actions:[{action:'push'}],seconds:284}]
assert.equal(closePush(rows,winner,r=>r,30),paid)
assert.equal(closePush(rows,paid,r=>r,30),undefined)
assert.equal(closePush(rows,{...winner,seconds:256},r=>r,30),undefined)
assert.equal(closePush(rows,{...winner,seconds:undefined},r=>r,30),undefined)

const samples=[80,90,120,130,300].map(stock=>({stock}))
assert.deepEqual(neighbours(samples,100).map(e=>e.stock),[90,120])
assert.deepEqual(neighbours(samples,83).map(e=>e.stock),[80,90])
assert.equal(neighbours(samples,1e9).length,0)
assert.equal(neighbours(samples,0).length,0)
{
    const before={ascensionCounterReal:3200,ascensionCounterRealReal:1400}
    const after={ascensionCounterReal:3200+7200,ascensionCounterRealReal:1401}
    assert.ok(creditedTime(before,after))
    assert.ok(!creditedTime(before,{...after,ascensionCounterRealReal:1400+7200}))
    assert.ok(!creditedTime(before,{...after,ascensionCounterReal:3201.00001}))
    assert.ok(!creditedTime(before,{...after,singularityChallenges:{barDependence:{enabled:true}}}))
    assert.ok(!creditedTime(before,{}))
    assert.ok(!creditedTime(undefined,after))
}
assert.equal(refreshAt(100,[0,100,101,110,Infinity],.15),101)
const empty={bank:0,next:refreshAt(0,[],.15)}
assert.ok(!shouldRefresh(empty,0))
assert.ok(shouldRefresh(empty,1))
assert.equal(refreshAt(100,[0,90,200],.15),100*1.15)
assert.ok(!shouldRefresh({bank:100,next:110},101))
assert.ok(shouldRefresh({bank:100,next:110},111))
assert.ok(shouldRefresh({bank:100,next:110},80))
const s={ants:{toggles:{}},singularityCount:20,ambrosiaUpgrades:[0],wowAbyssals:0}
assert.equal(fingerprint(s,1),fingerprint({...s,ascensionCounterReal:150},1))
// AOAG changes the goal and both prices, further rune levels keep the same objective.
const withRune=n=>({...s,runeLevels:[0,0,0,0,0,0,n]})
// Timing may finish before a budget has been prepared. Preserve only a
// nearby recipe to be re-quoted. A previously earned level never transfers.
const postWallet={...withRune(1),wowAbyssals:100}
const preview={kind:'reset',stock:113,level:95,steps:[{craft:'chronos',units:3}]}
const copy=postPreview(postWallet,preview)
assert.deepEqual(copy,preview.steps)
assert.equal(postPreview(postWallet,{...preview,purchase:'focused'}),undefined)
assert.equal(postPreview(postWallet,{...preview,purchase:'marginal'}),undefined)
copy[0].units=5
assert.equal(preview.steps[0].units,3)
assert.equal(postPreview({...withRune(0),wowAbyssals:100},preview),undefined)
assert.equal(postPreview({...postWallet,insideSingularityChallenge:true},preview),undefined)
assert.equal(postPreview(postWallet,{...preview,kind:'hold'}),undefined)
assert.equal(postPreview(postWallet,{...preview,stock:136}),undefined)
assert.equal(postPreview(postWallet,{...preview,stock:74}),undefined)
assert.equal(postPreview(postWallet,{...preview,steps:[]}),undefined)
assert.equal(postPreview(postWallet,undefined),undefined)

// S193. A lower-ranked ratio at 85 earned level 86 on exit. The old
// leader, a ratio and one preview can each compete for this level.
const candidate=(seed,net,level=85)=>({level,net,exit:{},actions:[{action:'buy',seed},{action:'push'}]})
const solo=candidate('solo',53),ratio=candidate('community',51),ready=candidate('preview',54)
const cohort=[candidate(undefined,45),solo,ratio,candidate('community',50),ready,candidate('preview',53),
    {...candidate('prepared',60),exit:undefined},candidate('quick',80,86),
    {...candidate('solo',70),actions:[{action:'push'}]}]
assert.deepEqual(postPushLeaders(cohort,r=>r,86),[solo,ratio,ready])
assert.deepEqual(postPushLeaders(cohort,r=>r,85),[])
assert.deepEqual(postPushLeaders(cohort,()=>undefined,86),[])
assert.deepEqual(postPushLeaders([solo,candidate('solo',53)],r=>r,86),[solo])
const full=candidate('complete',55),withFull=[...cohort,full]
const direct={actions:[full.actions[0],{action:'ascend'}]}
assert.deepEqual(postPushLeaders(withFull,r=>r,86,ready),[solo,ratio,ready])
assert.deepEqual(postPushLeaders(withFull,r=>r,86,direct),[solo,ratio,ready])
assert.deepEqual(postPushLeaders(withFull,r=>r,86,full),[solo,ratio,ready,full])
assert.deepEqual(postPushLeaders(withFull,r=>r,85,full),[])
assert.notEqual(fingerprint(withRune(0)),fingerprint(withRune(1)))
assert.equal(fingerprint(withRune(1)),fingerprint(withRune(2)))
assert.notEqual(fingerprint(s,1),fingerprint({...s,ambrosiaUpgrades:[1]},1))
assert.notEqual(fingerprint(s,1),fingerprint(s,2))
assert.notEqual(fingerprint(s,1),fingerprint({...s,hsAutoCraft:true},1))
assert.notEqual(fingerprint(s,1),fingerprint({...s,hsLastAscension:123},1))
assert.equal(fingerprint({...s,hsLastAscension:123,hsDailySeconds:90},1),
    fingerprint({...s,hsLastAscension:123,hsDailySeconds:89},1))
assert.notEqual(fingerprint(s,1),fingerprint({...s,hsChallengeCubes:false},1))
const earned=Array(15).fill(1)
assert.notEqual(fingerprint({...s,challengecompletions:earned}),fingerprint({...s,challengecompletions:earned.with(13,2)}))
assert.equal(fingerprint({...s,challengecompletions:earned}),fingerprint({...s,challengecompletions:earned.with(10,2)}))
assert.notEqual(fingerprint(s,1),fingerprint({...s,hsAssumePlatonicMaterials:true},1))
// S203: the incoming reset was at 44. A prepared farm at 53 could be
// reached after C15 but must not price an uninterrupted run at 44.
const wallet={...s,wowAbyssals:100,corruptions:{used:44},platonicUpgrades:{15:1}}
const observed={...wallet,challengecompletions:{10:143},currentChallenge:{ascension:0}}
const higher={...observed,corruptions:{used:53}}
const ref={level:53,farm:higher}
const warm={ordinaryRef:ref,pushedRef:ref}
const latest={key:fingerprint(wallet,0),s:observed,level:44,next:44}
const entries=[{stock:95,refs:{original:warm},orders:[{orbs:3}]}]
const inExalt=(key,completions)=>({...wallet,insideSingularityChallenge:true,
    singularityChallenges:{[key]:{enabled:true,completions}}})
// EX3 prepares the next reward count. Only the matching post-reset farm may reuse it.
const third={...inExalt('limitedAscensions',8),ascensionCount:11,challengecompletions:{10:100}}
const reset={...third,ascensionCount:12,challengecompletions:{10:0}}
const ex3Latest={...latest,key:fingerprint(third,0)}
assert.equal(settlementInputs(ex3Latest,entries,reset).preparation,'budget')
assert.deepEqual(settlementInputs(ex3Latest,entries,{...reset,ascensionCount:13}),{})
const fourth=inExalt('noQuarkUpgrades',6)
const ex4Latest={...latest,key:fingerprint(fourth,0)}
assert.equal(settlementInputs(ex4Latest,entries,fourth).preparation,'budget')
assert.deepEqual(settlementInputs(ex4Latest,entries,inExalt('noQuarkUpgrades',7)),{})
assert.deepEqual(settlementInputs(ex4Latest,entries,inExalt('oneChallengeCap',6)),{})
const fifth=inExalt('noOcteracts',3)
const ex5Latest={...latest,key:fingerprint(fifth,0)}
assert.equal(settlementInputs(ex5Latest,entries,fifth).preparation,'budget')
assert.deepEqual(settlementInputs(ex5Latest,entries,inExalt('noOcteracts',4)),{})
assert.deepEqual(settlementInputs(ex5Latest,entries,inExalt('noQuarkUpgrades',3)),{})
for (const key of ['noAmbrosiaUpgrades','limitedTime','sadisticPrequel','taxmanLastStand','barDependence']) {
    const active=inExalt(key,3)
    const prepared={...latest,key:fingerprint(active,0)}
    assert.deepEqual(settlementInputs(prepared,entries,inExalt(key,4)),{})
    assert.deepEqual(settlementInputs(prepared,entries,fifth),{})
    assert.deepEqual(settlementInputs(latest,entries,active),{})
}
const second=inExalt('oneChallengeCap',13)
const bars={...inExalt('barDependence',4),purpleReactor:{redAmbrosiaBarPointPercentage:10}}
const barKey=fingerprint(bars,0)
assert.equal(barKey,fingerprint({...bars,purpleReactor:{...bars.purpleReactor,storedRedAmbrosiaBarPoints:999}},0))
assert.notEqual(barKey,fingerprint({...bars,purpleReactor:{redAmbrosiaBarPointPercentage:75}},0))
assert.notEqual(barKey,fingerprint({...bars,encabulatorOvercapToggle:true},0))
const ex2Latest={...latest,key:fingerprint(second,0)}
assert.deepEqual(settlementInputs(latest,entries,second),{})
assert.deepEqual(settlementInputs(ex2Latest,entries,inExalt('noSingularityUpgrades',13)),{})
assert.deepEqual(settlementInputs(ex2Latest,entries,inExalt('oneChallengeCap',14)),{})
assert.equal(settlementInputs(ex2Latest,entries,second).preparation,'budget')
const input=settlementInputs(latest,entries,wallet)
assert.equal(input.preparation,'budget')
assert.deepEqual(input.warmed.orders,entries[0].orders)
assert.equal(input.warmed.observed,observed)
// Never retain a farm after changing how a C15 sacrifice funds talismans.
for (const key of ['autoFortifyToggle','autoBuyFragment','buyTalismanShardPercent','autoSacrificeToggle'])
    assert.deepEqual(settlementInputs(latest,entries,{...wallet,[key]:key==='buyTalismanShardPercent'?20:true}),{})
const locked=lockedFarm(wallet,input.warmed.refs.original,input.warmed.observed,()=>2)
assert.equal(locked.farm,observed)
assert.equal(locked.counter,120)
assert.equal(locked.level,44)
assert.equal(warm.pushedRef.level,53)
assert.equal(lockedFarm(wallet,warm,undefined),undefined)
assert.equal(lockedFarm(wallet,warm,higher),undefined)
assert.equal(lockedFarm(wallet,warm,{...observed,platonicUpgrades:{15:0}}),undefined)
assert.equal(lockedFarm(wallet,warm,{...observed,challengecompletions:{10:0}}),undefined)
assert.equal(lockedFarm(wallet,warm,{...observed,currentChallenge:{ascension:15}}),undefined)
const changed=settlementInputs({...latest,next:53},entries,higher)
assert.equal(changed.preparation,'budget')
assert.equal(changed.warmed.observed,undefined)
assert.equal(lockedFarm(higher,warm,undefined),ref)
// S203, corruption 51. The game reached 143 in C8 and C9 on both
// adjacent farms. A prepared 60-second rebuild only predicted 132 and 94.
const sweep={...observed,challengecompletions:[0,400,400,400,400,400,143,143,143,143,143]}
const simulated={...sweep,challengecompletions:[0,400,400,400,398,398,143,143,132,94,143]}
const prepared={level:44,farm:simulated}
assert.equal(lockedFarm(wallet,{ordinaryRef:prepared},sweep,()=>2).farm,sweep)
assert.equal(lockedFarm(wallet,{ordinaryRef:prepared},simulated),prepared)
const incomplete={...sweep,challengecompletions:[0,400,400,400,400,400,143,143,143,143,140]}
assert.equal(lockedFarm(wallet,{ordinaryRef:prepared},incomplete),prepared)
assert.equal(lockedFarm(wallet,{ordinaryRef:prepared},{...sweep,corruptions:{used:51}}),prepared)
assert.equal(settlementInputs(latest,[],wallet).preparation,'farm')
// The destination was changed after the final observation. Reuse the
// purchase recipe, but neither a stale rate nor a stale post-push estimate.
const surprise=settlementInputs(latest,entries,higher)
assert.equal(surprise.preparation,'budget')
assert.deepEqual(surprise.warmed.orders,entries[0].orders)
assert.equal(surprise.warmed.observed,undefined)
assert.equal(surprise.warmed.refs,undefined)
// A path may arrive before the first finished order. Never relabel it
// as a completed budget or let it bypass save and revision checks.
const paths=[{stock:95,rows:[{name:'challenge',orbs:2}]}]
// A price change can make even a nearby sequence expensive to replay.
const changedPrice={...higher,hsSpendingPrices:{forge:1.00019,platonic:1.00019}}
assert.deepEqual(settlementInputs(latest,entries,changedPrice,0,paths),{})
const hinted=settlementInputs(latest,[],higher,0,paths)
assert.equal(hinted.preparation,'fresh')
assert.deepEqual(hinted.warmed.path,paths[0].rows)
assert.equal(hinted.warmed.refs,undefined)
assert.deepEqual(hinted.warmed.orders,[])
assert.equal(settlementInputs(latest,[],{...higher,wowAbyssals:500},0,paths).warmed.path,undefined)
assert.equal(settlementInputs(latest,[],higher,1,paths).warmed,undefined)
const noOrders=settlementInputs(latest,[],higher)
assert.equal(noOrders.preparation,'fresh')
assert.deepEqual(noOrders.warmed.orders,[])
assert.equal(noOrders.warmed.observed,undefined)
// A next-level edit while a worker is running cannot relabel its output.
const switched=settlementInputs({...latest,next:53},[{...entries[0],level:44}],higher)
assert.deepEqual(switched.warmed,surprise.warmed)
const mixed=settlementInputs(latest,[{...entries[0],level:44},
    {stock:110,refs:{original:warm},level:53,orders:[{orbs:2}]}],higher)
assert.equal(mixed.warmed.refs.original,warm)
assert.deepEqual(mixed.warmed.orders,[{orbs:3},{orbs:2}])
assert.equal(settlementInputs(latest,entries,{...higher,wowAbyssals:500}).preparation,'fresh')
assert.equal(settlementInputs(latest,entries,{...higher,challenge15Exponent:123}).warmed,undefined)
assert.equal(settlementInputs(latest,entries,{...wallet,ambrosiaUpgrades:[1]}).warmed,undefined)
assert.equal(settlementInputs(latest,entries,{...wallet,hsSpendingPrices:{forge:1,platonic:2}}).warmed,undefined)
assert.equal(settlementInputs(latest,entries,{...wallet,hsBarTree:{ambrosiaLuck1:1}}).warmed,undefined)
assert.equal(settlementInputs(latest,entries,wallet,1).warmed,undefined)
// S54 opened 100% of its cubes. Cash was sufficient for PU20, so
// neither buying other upgrades nor announcing a reset was appropriate.
const blocked=fundedWallet({wowCubes:0},{blocked:'PU20 needs more Abyss'},{nextFarm:true})
assert.match(blocked.blocked,/cubes unopened/)
assert.equal(blocked.best.seconds,undefined)
assert.deepEqual(blocked.best.actions,[])
assert.equal(due(blocked.timing.best,{cleared:true,elapsed:100,stock:1e60,pending:1e60}),false)
const shortage=fundedWallet(wallet,{blocked:'First AOAG level needs more offerings'},{})
assert.match(shortage.blocked,/offerings/)
assert.equal(shortage.best.seconds,undefined)
const funded=fundedWallet(wallet,{actions:[{action:'buy AOAG'}]},{nextFarm:true})
assert.equal(funded.best.seconds,0)
assert.equal(funded.timing.best.kind,'funded')
const stepsForRune=[{craft:'abyss',units:300},{upgrade:20}]
const needsUnlock=fundedWallet(wallet,{actions:[{action:'buy',steps:stepsForRune},{action:'buy AOAG'}]},{nextFarm:true})
assert.deepEqual(needsUnlock.timing.best.steps,stepsForRune)
assert.equal(due(funded.timing.best,{cleared:true,elapsed:100,stock:1e60,pending:1e60}),false)

// A separate spending snapshot must supply only the loadout. Its stock
// and progression cannot leak into the current wallet or future farming.
const equipped={singularityCount:20,highestSingularityCount:30,wowAbyssals:500,
    ambrosiaUpgrades:{ambrosiaSingReduction1:{ambrosiaInvested:1e7}}}
const spending=captureSpendingLoadout(equipped)
equipped.ambrosiaUpgrades.ambrosiaSingReduction1.ambrosiaInvested=1e5
const live={...equipped,wowAbyssals:100}
const api={createCalculationSnapshot:state=>{
    assert.equal(state.wowAbyssals,100)
    const penalty=state.ambrosiaUpgrades.ambrosiaSingReduction1.ambrosiaInvested===1e7?2:3
    return {calculateSingularityDebuff:key=>key==='Hepteract Costs'?penalty:penalty*4}
}}
const planned=purchasePrices(api,live,spending)
assert.deepEqual(planned,{forge:2,platonic:8})
const actual=purchasePrices(api,live)
assert.deepEqual(actual,{forge:3,platonic:12})
assert.equal(checkPrices(planned,actual).resource,'spending loadout')
assert.ok(checkPrices(planned,{...planned,platonic:12}))
assert.equal(checkPrices(planned,planned),undefined)
assert.throws(()=>purchasePrices(api,{...live,singularityCount:21},spending),/singularity/)
assert.throws(()=>captureSpendingLoadout({...live,insideSingularityChallenge:true}),/ordinary/)
assert.throws(()=>captureSpendingLoadout({...live,ambrosiaUpgrades:{ambrosiaSingReduction1:2}}),/equipped/)
const warp=(overfluxPowder,dailyWarpActive)=>fingerprint({...s,overfluxPowder,dailyWarpActive},1)
assert.equal(warp(1e6,false),warp(1e6-25,true))
assert.notEqual(warp(1e6,false),warp(1e6-26,true))
assert.notEqual(warp(100,false),warp(75,true))
const farm={cleared:true,stock:5,pending:95,elapsed:59}
assert.equal(due({kind:'reset',targetStock:100},farm),true)
assert.equal(due({kind:'reset',targetStock:100,goal:100},farm),true)

// Keep paid Abyss purchases separate from discretionary crafts. The
// previous price of the upgrade must never get charged a second time.
const forge={abyss:{unit:2,unlocked:true},challenge:{unit:10,unlocked:true}}
const hint=recipe([{craft:'abyss',units:3},{upgrade:17},{orbs:2},
    {craft:'abyss',units:5},{craft:'challenge',units:10},{expand:'challenge'},{craft:'challenge',units:1}],{forge})
assert.deepEqual(hint,{spend:{abyss:10,challenge:110},upgrades:[17],orbs:2})
const model={
    wallet:s=>({stock:s.stock,forge}),
    apply:(s,q)=>({...s,stock:q.remaining}),
    perOrb:()=>.1,
    quote:state=>({upgrades=[],spend={}})=>{
        if (upgrades.length>1) return
        const spent=upgrades.length*250000+Object.values(spend).reduce((a,b)=>a+b,0)
        if (spent>state.stock) return
        return {spent,remaining:state.stock-spent,spentByType:spend,
            entry:{overfluxOrbs:0,overfluxPowder:0},
            steps:[...upgrades.map(upgrade=>({upgrade})),...Object.keys(spend).map(craft=>({craft,units:spend[craft]}))]}
    }
}
const order={...hint,upgrades:[17,18],spend:{challenge:500000}}
const earlier={...preview,stock:1200000,steps:[{orbs:2},{craft:'challenge',units:70000}]}
const smaller={...postWallet,stock:1000000,wowAbyssals:1000000}
const prices=recipe(postPreview(smaller,earlier),{forge})
const fresh=[...repriceOrders(smaller,model,[prices])]
assert.ok(fresh.length && fresh.every(q=>q.spent<=smaller.stock))
assert.ok(fresh.some(q=>q.orbSpend && q.remaining===0))
assert.equal(earlier.steps[1].units,70000)
assert.equal(smaller.wowAbyssals,1000000)
for(const stock of [100,249999,250000,750000,1250000,1e7]) {
    const rows=[...repriceOrders({stock},model,[order,order])]
    assert.ok(rows.length)
    assert.equal(new Set(rows.map(q=>JSON.stringify(q.steps))).size,rows.length)
    for (const q of rows) {
        assert.ok(q.spent<=stock && q.remaining>=0)
        assert.ok(Math.abs(q.spent+q.remaining-stock)<stock*1e-12)
        assert.ok(!q.steps.some(step=>step.upgrade===18))
        if (stock<250000) assert.ok(!q.steps.some(step=>step.upgrade || step.orbs))
    }
    if (stock===1250000) {
        assert.ok(rows.some(q=>q.steps[0].upgrade===17 && q.steps[1]?.orbs===2 && q.remaining===0))
        assert.ok(rows.some(q=>q.steps[1]?.orbs===1))
        assert.ok(rows.some(q=>!q.orbSpend && q.remaining===0))
    }
}
// Early resets can use a bounded menu without a prepared budget. A
// locked forge must not consume any of the sample weights.
const quick={...model,quote:s=>plan=>{
    const amount=plan.spend?.challenge
    return model.quote(s)(amount?{spend:{challenge:Math.floor(amount/10)*10}}:plan)
},wallet:s=>({stock:s.stock,forge:{
    challenge:{unit:10,balance:0,capacity:50000,baseCapacity:50000,unlocked:true},
    chronos:{unlocked:false}
}})}
const snapshot={stock:1000000}
const seeds=[...quickOrders(snapshot,quick)]
assert.equal(seeds.length,2)
assert.ok(seeds.every(r=>!r.spend.chronos && r.spend.challenge>0))
const fills=[...quickFills(snapshot,quick)]
assert.equal(fills.length,2)
assert.equal(fills[0].remaining,500000)
assert.equal(fills[1].steps[0].orbs,2)
assert.equal(fills[1].remaining,0)
assert.deepEqual([...quickOrders({stock:0},quick)],[])
console.log('Adaptive prices, locked corruption, loadouts, budget neighbours, thresholds, paid prefixes and Orb alternatives passed.')
