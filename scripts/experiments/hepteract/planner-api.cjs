// Browser snapshots include the live event, campaign and account bonuses.
function plannerAPI(t,input) {
    if (input.hsPlannerContext) return t.HSGameDataAPI.fromCalculationContext(input,input.hsPlannerContext)
    const api=new t.HSGameDataAPI({moduleName:'HSGameDataAPI',context:'HSGameDataAPI'})
    api._updateGameData(input)
    return api
}
module.exports={plannerAPI}
