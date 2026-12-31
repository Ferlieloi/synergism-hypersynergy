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
    idle(80,counts)
    // The predictor pads every slot to the visit length plus a 100 ms gap.
    // The benchmark spends those four gap ticks only on real attempts.
    const visits=[22,50,50,164],gap=4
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
                if (pass<3) {
                    idle(40,c,true)
                    idle(28,c)
                }
                pass++
                if (pass===4 || (c[9]>=model.caps[9] && (pass>=3 || c[10]>=model.caps[10]))) finished=true
                challenge=1
            }
            if (!finished) remaining=visits[pass]+gap
        }
    }
    t.predictCorruptionLevel({...model,observed:undefined,createDetailedProductionRun:()=>tracker},
        level,1,true,visits.map(n=>n/40),.025)
    return ticks/40
}
module.exports={rebuildTime}
