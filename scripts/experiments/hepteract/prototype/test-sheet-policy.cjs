const assert=require('node:assert/strict')
const {nextFill,cheapFills,orbTarget,powderCost,sheetOrders,sheetOptions,sheetProbes,challengeProbe,repeatProbes}=require('../sheet-policy.cjs')
const forge={balance:10,capacity:10,baseCapacity:5,unit:2,unlocked:true}
assert.equal(nextFill(forge),30)
assert.equal(nextFill({...forge,balance:4}),12)
assert.equal(nextFill({...forge,baseCapacity:10}),40)
const wallet={stock:100000,forge:{chronos:forge,challenge:forge,abyss:forge,hyperrealism:{...forge,unlocked:false}}}
// Chronos costs 30 then 60. With 100 total, the next 30 does not fit.
assert.deepEqual(cheapFills(wallet,100),{chronos:90})
assert.deepEqual(cheapFills(wallet,60),{chronos:30,challenge:30})
assert.deepEqual(cheapFills(wallet,29),{})
assert.deepEqual(cheapFills(wallet,0),{})
assert.equal(orbTarget(0,0,1,1e15),0)
assert.equal(orbTarget(20,.5,1,powderCost(120,.5,1)),200)
assert.equal(orbTarget(9999,1,1,6e9),1)
assert.equal(orbTarget(10000,1,1,6e9),0)
assert.equal(orbTarget(1e40,.25,1.01,Infinity),0)
for (const powder of [1e6,1e30,1e90,1e175]) {
    const ce=powderCost(powder,.125,1.01)
    const n=orbTarget(powder/2,.125,1.01,ce)
    assert.ok(Math.abs((powder/2+n*.125)/powder-1)<1e-10)
    assert.equal(orbTarget(powder,.125,1.01,ce),0)
}

// Fixed levels isolate the ordering from the game formulas. Crafting
// consumes the shared wallet and a second currency in the same quote.
const model={
    wallet:s=>({stock:s.stock,forge:s.forge}),
    apply:(_,q)=>q.entry,
    tau:1,
    perOrb:()=>0,
    goal:()=>1000,
    rate:(s,kind)=>s.direct*(kind==='push'?s.c15:1),
    quote:(s,w)=>({spend={},upgrades=[]})=>{
        if (upgrades.length) return
        const forge={...s.forge},steps=[],spentByType={}
        let {direct,c15,material}=s
        let spent=0
        for (const [k,v] of Object.entries(spend)) {
            const f=forge[k],cost=nextFill(f)
            if (v<cost || !material) continue
            assert.ok(spent+cost<=w.stock)
            material--
            spent+=cost
            spentByType[k]=cost
            steps.push({craft:k,units:cost/f.unit})
            forge[k]={...f,unlocked:false}
            if (k==='chronos') direct*=1.1
            if (k==='challenge') c15*=2
            if (k==='multiplier') c15*=4
        }
        const remaining=w.stock-spent
        return {spent,spentByType,steps,remaining,entry:{...s,direct,c15,material,stock:remaining,forge}}
    }
}
const s={...wallet,material:2,direct:1,c15:1,forge:{...wallet.forge,multiplier:forge}}
const orders=(state=s,opts={},override={})=>[...sheetOrders(state,{...model,...override},opts)]
// An unaffordable winner is a savings target and cannot be spent.
assert.deepEqual(orders({...s,stock:20}).map(r=>[r.name,r.need,r.q]),[['challenge',30,undefined]])
const paid=orders({...s,stock:60})
assert.deepEqual(paid.map(r=>r.name),['challenge','chronos'])
assert.equal(paid[1].q.spent,60)
assert.equal(paid[1].q.remaining,0)
assert.deepEqual(paid[1].q.steps.map(r=>r.craft),['challenge','chronos'])
assert.equal(s.material,2)
assert.equal(orders({...s,stock:60},{extended:true})[0].name,'multiplier')
assert.deepEqual(orders(s,{extended:true,cheapFraction:.001}),[]) // AOAG already affordable
assert.deepEqual(orders({...s,stock:60},{},{goal:()=>61}).map(r=>r.name),['challenge'])
assert.deepEqual(orders({...s,stock:59},{},{goal:()=>60}),[]) // AOAG wins CE tie
// The pre-AOAG sheet and Hybrid start from identical paid prefixes.
// Chronos and Challenge cannot crowd the secondary forges out of the allowance.
const shared={...s,stock:30000}
const noRune={goal:()=>Infinity}
const base=orders(shared,sheetOptions('sheet',false),noRune)
assert.deepEqual(base,orders(shared,sheetOptions('hybrid',false),noRune))
assert.deepEqual(base.map(x=>x.name),['cheap','challenge'])
assert.deepEqual(base[0].q.spentByType,{multiplier:30})
assert.equal(base[1].q.remaining,29940)
// The sequence is a hint only. Reprice the cheap bundle and each fill
// against the new wallet, including secondary material limits.
const hints=[{name:'challenge',orbs:0},{name:'chronos',orbs:0}]
const replay=state=>[...sheetProbes(state,model,hints,sheetOptions('sheet',false))]
const planned=replay(shared)
assert.equal(planned[0].material,1)
// A concurrent marginal comparison may include an unaffordable fill,
// but must use this row's stock, material and remaining unlocks.
const probeModel={...model,apply:(_,q)=>({...q.entry,stock:q.remaining})}
const short={...s,stock:20}
const probe=challengeProbe(short,probeModel)
assert.equal(probe.stock,0)
assert.equal(probe.c15,2)
assert.equal(short.stock,20)
assert.equal(challengeProbe(probe,probeModel),undefined)
assert.equal(challengeProbe({...short,material:0},probeModel),undefined)
assert.deepEqual(challengeProbe(planned[0],model),planned[1])
// Reprice each level from the last paid prefix. The marginal Challenge
// quote can exceed that wallet and must never fund the following level.
const repeatModel={...probeModel,quote:(state,w)=>plan=>{
    if (!plan.upgrades) return model.quote(state,w)(plan)
    assert.ok(plan.fundAbyss)
    const level=(state.level??0)+1,spent=level*10
    if (spent>w.stock) return
    return {entry:{...state,level},steps:[{upgrade:plan.upgrades[0]}],remaining:w.stock-spent}
}}
const repeats=(name,wide,stock=30)=>[...repeatProbes({...s,stock},repeatModel,name,wide)]
    .map(x=>[x.level,x.stock,x.c15])
for (const name of ['PU17','PU19']) {
    const one=[[1,20,1],[1,0,2]]
    assert.deepEqual(repeats(name,false),one)
    assert.deepEqual(repeats(name,true),[...one,[2,0,1],[2,0,2]])
    assert.deepEqual(repeats(name,true,29),[[1,19,1],[1,0,2]])
    assert.deepEqual(repeats(name,true,100).map(row=>row[0]),[1,1,2,2])
}
assert.deepEqual(repeats('abyss',false),[])
assert.deepEqual(repeats('abyss',true,29),[])
assert.deepEqual(repeats('abyss',true),[[undefined,0,1],[undefined,0,2]])
for (const name of ['PU15','PU18','chronos','challenge',undefined]) assert.deepEqual(repeats(name,true),[])
assert.equal(planned.at(-1).stock,29940)
const smaller=replay({...shared,stock:29999})
assert.equal(smaller[0].material,2)
assert.equal(smaller.at(-1).stock,29939)
assert.deepEqual(smaller.at(-1),orders({...shared,stock:29999},sheetOptions('sheet',false),noRune).at(-1).q.entry)
assert.equal(replay({...shared,material:0}).length,1)
assert.equal(shared.material,2)
assert.equal(orders({...shared,stock:29999},sheetOptions('sheet',false),noRune)[0].name,'challenge')
assert.equal(orders(shared,sheetOptions('sheet',true),noRune)[0].name,'challenge')
assert.equal(orders(shared,sheetOptions('sheet',false,0),noRune)[0].name,'challenge')
assert.deepEqual(orders(shared,sheetOptions('sheet',false)),[])
const cheap=orders({...s,stock:60000},{extended:true,cheapFraction:.001},{goal:()=>Infinity})
assert.equal(cheap[0].name,'cheap')
assert.equal(cheap[0].q.spent,60)
assert.equal(cheap[0].q.entry.material,0)
assert.equal(orders({...s,stock:60000,material:1},{extended:true,cheapFraction:.001},{goal:()=>Infinity})[0].name,'multiplier')
assert.throws(()=>orders(s,{cheapFraction:2}))
// A more attractive row can force saving even when a weaker one fits.
const discounted={...s,stock:20,forge:{...s.forge,chronos:{...forge,unit:1}}}
assert.deepEqual(orders(discounted).map(r=>[r.name,r.need]),[['challenge',30]])
// A Powder target is charged before the row. The same money cannot
// pay both the forge and the Orbs, even when each fits separately.
const flex={...s,stock:1e10,overfluxPowder:0,overfluxOrbs:0,
    forge:{challenge:{...forge,unit:2e8}}}
const powder={goal:()=>Infinity,perOrb:()=>1}
const row=orders(flex,{},powder)[0]
assert.equal(row.orbs,10000)
assert.equal(row.q.remaining,4.5e9)
assert.equal(row.q.entry.overfluxPowder,10000)
assert.equal(row.q.spent,5.5e9)
assert.equal(orders({...flex,stock:4e9},{},powder)[0].need,5.5e9)
assert.equal(orders({...flex,stock:4e9},{},powder)[0].q,undefined)
// A shard purchase can improve a push without affecting the current farm.
// The basic sheet keeps its original menu.
const shardModel={quote:(s,w)=>({upgrades})=>{
    if (upgrades?.[0]!==18 || s.paid || w.stock<10) return
    return {entry:{...s,paid:true,stock:w.stock-10,c15:10,hepteracts:{abyss:{BAL:10}}},spent:10,remaining:w.stock-10,
        steps:[{upgrade:18}],spentByType:{}}
}}
assert.equal(orders({...s,stock:60},{},shardModel).length,0)
assert.equal(orders({...s,stock:60},{extended:true},shardModel)[0].name,'PU18')
const {shardOrders,walletFinalists,missingDirectFarm,farBehind}=require('../wallet-finalists.cjs')
assert.ok(farBehind(300,[1,99]))
assert.ok(!farBehind(300,[99,100]))
assert.ok(!farBehind(300,[]))
assert.ok(!farBehind(300,[NaN]))
assert.ok(!farBehind(-30,[-300]))
for (const cap of [0,1,3,5,21,39,40]) {
    const blocks=[...shardOrders(({upgrades,fundAbyss})=>{
        assert.ok(fundAbyss && upgrades.every(id=>id===18))
        if (upgrades.length<=cap) return {n:upgrades.length}
    })]
    assert.deepEqual(blocks.map(q=>q.n),[...new Set([1,5,cap].filter(n=>n>0 && n<=cap))])
}
const run=(loss,omega=0,seed,push=false,hold=false)=>({
    loss,s:{platonicUpgrades:{15:omega}},
    actions:[...hold?[]:[{action:'buy',seed,steps:[]}],...push?[{action:'push'}]:[]]
})
const rows=[run(40),run(20),run(25,1),run(23,1,'orbs'),run(15,1,'marginal'),
    run(22,1,'p4x3'),run(13,1,'orbs',true),run(35,0,undefined,false,true),run(Infinity,0,'orbs')]
assert.deepEqual(walletFinalists(rows,r=>r).map(r=>r.loss),[20,25,15,22,13,35])
// Never screen a close alternative, a hold, or either side of the
// comparison when the leader doesn't actually own Omega.
const screenRows=[run(-300,1),run(-99),run(-100,0,'orbs'),run(10,0,undefined,false,true)]
assert.deepEqual(walletFinalists(screenRows,r=>r,true).map(r=>r.loss),[-300,-100,10])
assert.deepEqual(walletFinalists([run(-50,1),run(-300)],r=>r,true).map(r=>r.loss),[-50,-300])
const paidDirect=rows[3]
const winner={actions:[...paidDirect.actions,{action:'push'},{action:'ascend'}]}
assert.equal(missingDirectFarm(winner,rows,[rows[4]]),paidDirect)
assert.equal(missingDirectFarm(winner,rows,[paidDirect]),undefined)
assert.equal(missingDirectFarm(paidDirect,rows,[]),undefined)
assert.equal(missingDirectFarm({actions:[{action:'push'}]},rows,[]),rows[7])
async function checkSheetFloor() {
    const {rebuildWallet}=require('../wallet-finalists.cjs')
    const direct=run(-10),push={...run(-20),actions:[...direct.actions,{action:'push'}]}
    const other=run(-15),allocation=run(-300,1,'orbs')
    for (const screen of [false,true]) for (const parallel of [false,true]) {
        const calls=new Set()
        const sheet=[other,direct,push]
        const {result}=await rebuildWallet([...sheet,allocation],{
            screen,sheet,parallel,finish:r=>r,
            recheck:r=>{
                assert.ok(!calls.has(r))
                calls.add(r)
                return {...r,loss:r===direct?-400:r===allocation?-50:r.loss}
            }
        })
        assert.equal(result.best.loss,-400)
        assert.equal(result.best.actions[0],direct.actions[0])
        assert.equal(calls.size,4)
    }
    const {result}=await rebuildWallet([other,allocation],{
        sheet:[other],finish:r=>r,verify:r=>r.loss<-20?r:undefined,recheck:r=>r
    })
    assert.equal(result.best.loss,-300)

    // Complete the allocation before the identically priced sheet order.
    // The sheet must retain priority, even when both lists share a finalist.
    const completed=[]
    const reverse=await rebuildWallet([other,allocation],{
        parallel:true,sheet:[other],finish:r=>r,
        recheck:async r=>{
            if (r===other) await Promise.resolve()
            completed.push(r)
            return {...r,loss:12}
        }
    })
    assert.deepEqual(completed,[allocation,other])
    assert.deepEqual(reverse.checked.map(r=>r.actions),[other.actions,allocation.actions])
    assert.equal(reverse.result.best.actions[0],other.actions[0])
    await assert.rejects(rebuildWallet([other,allocation],{
        parallel:true,finish:r=>r,recheck:async r=>{if(r===allocation)throw Error('rebuild failed')}
    }),/rebuild failed/)
}
checkSheetFloor().then(()=>console.log('Sheet order, protected sheet finalist, C15, Orb targets, shared prices, saving and cheap fills passed.'))
    .catch(e=>{console.error(e);process.exitCode=1})
