const visits=[22,50,50,164],gap=4,startup=80,preSac=40,postSac=28
// Even a full sweep cannot use more than the allotted visit ticks,
// one gap on exit and the padding gap per slot. Include every idle.
const maxRebuild=(startup+(visits.length-1)*(preSac+postSac)
    +10*visits.reduce((ticks,n)=>ticks+n+2*gap,0))/40

// Estimate when the benchmark player checks the adviser, separately from
// the 60-second run used to select corruption and price a cleared farm.
function rebuildTime(t,api,input,level) {
    const s={...input,researches:t.recoveredResearch(input)}
    const model=t.buildCorruptionPredictionModel(api.createCalculationSnapshot(s),s)
    const production=model.createDetailedProductionRun(level)
    const counts=model.startingCompletions.slice()
    let ticks=0,active=false
    const idle=(n,c,sac=false)=>{
        for(let i=0;i<n;i++) production.advance(.025,c,sac && i===n-1)
        ticks+=n
    }
    idle(startup,counts)
    // The predictor pads every slot to the visit length plus a 100 ms gap.
    // The benchmark spends those four gap ticks only on real attempts.
    let pass=0,challenge=1,remaining=visits[0]+gap,finished=false
    const tracker={
        amount:production.amount,
        enter(i) {
            if (finished) return
            production.enter(i)
            if (active && !i) ticks+=gap
            active=!!i
        },
        advance(dt,c) {
            if (finished) return
            if (active) ticks+=Math.round(dt*40)
            production.advance(dt,c)
            remaining-=Math.round(dt*40)
            if (remaining>0) return
            if (++challenge>10) {
                if (pass<visits.length-1) {
                    idle(preSac,c,true)
                    idle(postSac,c)
                }
                pass++
                if (pass===visits.length || (c[9]>=model.caps[9] && (pass>=3 || c[10]>=model.caps[10]))) finished=true
                challenge=1
            }
            if (!finished) remaining=visits[pass]+gap
        }
    }
    t.predictCorruptionLevel({...model,observed:undefined,createDetailedProductionRun:()=>tracker},
        level,1,true,visits.map(n=>n/40),.025)
    return ticks/40
}
module.exports={rebuildTime,maxRebuild}
