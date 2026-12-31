// One independent control and scratch API per environment and wallet.
// The farm workers and the final sheet must solve the same C15 problem.
function pushEstimator(t,api,base,reuse) {
    const scratch=reuse?api.createCalculationSnapshot(base.entry):undefined
    let control
    return entry=>{
        try {return t.estimateC15Push(api,entry,control,scratch)}
        catch(e) {
            if (control || !e.message.includes('no-purchase control')) throw e
            control=t.prepareC15Control(api,base.entry,{hold:t.sampleC15Growth(base.hold)})
            return t.estimateC15Push(api,entry,control,scratch)
        }
    }
}

module.exports={pushEstimator}
