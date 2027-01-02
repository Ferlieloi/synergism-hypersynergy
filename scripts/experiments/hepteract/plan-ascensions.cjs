// Snapshot experiment. No host, live player, account or native replay is read by the search.
const {farBehind,rebuildWallet,shardOrders,missingDirectFarm,postPushLeaders}=require('./wallet-finalists.cjs')
const {sheetOrders,sheetOptions,sheetProbes,challengeProbe,repeatProbes}=require('./sheet-policy.cjs')
const {greedyPlans,distributions} = require('./purchase-seeds.cjs')
const {optimiseDistribution,describeDistribution,combineQuotes}=require('./marginal-distribution.cjs')
const {orbCost,orbOrder,withOrbs,orbAlternatives,distributorQuote,blessingAlternatives}=require('./orb-purchases.cjs')
const {build,readPlayer,yieldTurn}=require('./planner-platform.cjs')
const {productionOrders,productionWinner,productionScore,reserveFor}=require('./post-production.cjs')
const {MAX_WORKERS}=require('./timing-workers.cjs')
const {plannerAPI}=require('./planner-api.cjs')
const {bonusClock,period,earned,collection,deadlines,powderPrices}=require('./bonus-clock.cjs')
const {mixedPurchases}=require('./mixed-purchases.cjs')
const {fillBudgets} = require('./adaptive-purchases.cjs')
const {purchasePrices,checkPrices}=require('./spending-loadout.cjs')
const {minimum,when,settle,search,payout,durationFactor,incomeAtDeadline,peakWait} = require('./ascension-search.cjs')
const {limitedTimeClock}=require('../../../src/mod/class/hs-core/gds/hs-limited-time.cjs')
const {barClockRate,farmElapsed,farmingMode}=require('../../../src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-exalt.cjs')
const {nextMilestone,remainingBill,netAt}=require('./planning-horizon.cjs')
const {rememberBank,purchaseBalances,paidCubes,missingCube,materialTarget}=require('./cube-wallet.cjs')
const revisits=require('./challenge-plans.cjs')
const unavailable = /^(Unavailable PU|PU\d+ needs more |Locked forge )/
const inventory=s=>({wowCubes:s.wowCubes,wowTesseracts:s.wowTesseracts,wowHypercubes:s.wowHypercubes,
    wowPlatonicCubes:s.wowPlatonicCubes,cubeBlessings:s.cubeBlessings,tesseractBlessings:s.tesseractBlessings,
    hypercubeBlessings:s.hypercubeBlessings,platonicBlessings:s.platonicBlessings})
const blessingKey=s=>[s.cubeBlessings,s.tesseractBlessings,s.hypercubeBlessings,s.platonicBlessings]
const effects = s=>({...inventory(s),wowAbyssals:s.wowAbyssals,overfluxOrbs:s.overfluxOrbs,overfluxPowder:s.overfluxPowder,hepteracts:s.hepteracts,platonicUpgrades:s.platonicUpgrades,
    challenge15Exponent:s.challenge15Exponent,ascensionCount:s.ascensionCount})
const action = (at,quote)=>({action:'buy',at,spent:quote.spent,remaining:quote.remaining,steps:quote.steps,
    forgeTargets:Object.fromEntries(Object.keys(quote.spentByType).map(k=>[k,quote.entry.hepteracts[k].BAL]))})
const apply = (s,q)=>paidCubes(s,{...s,overfluxOrbs:q.entry.overfluxOrbs,overfluxPowder:q.entry.overfluxPowder,...q.decimal,hepteracts:q.entry.hepteracts,
    platonicUpgrades:q.entry.platonicUpgrades,wowAbyssals:q.remaining},q.cubes)
const manual = (t,api,s,wallet=t.readC15Wallet(api,s,t.forgePrice))=>t.prepareC15Forges(api,purchaseBalances(s),{...s,currentChallenge:{...s.currentChallenge,ascension:15},
    autoPlatonicUpgradesToggle:false},wallet,t.platonicPrice,t.autoCraft,t.assumePlatonicMaterials)

// The last leg uses the same expansion losses as the Platonic tooltip.
// A paid quote, including the first actual rune level, is a separate check.
function target(t,api,s,wallet,exact=false) {
    if (s.platonicUpgrades[20]) return 0
    const a=wallet.forge.abyss
    if (!a.unlocked) return Infinity
    const penalty=t.platonicPrice ?? api.createCalculationSnapshot(s).calculateSingularityDebuff('Platonic Costs')
    const cost=t.manualPlatonicPrice(20,0,penalty)
    const estimate=t.hepteractUnitsToReach({...a,finalCapacity:a.capacity},cost.abyss)*a.unit
    return exact && t.autoCraft?t.autoAbyssBill(a,cost.abyss,estimate):estimate
}

// Funding the Abyss bill does not necessarily fund the other materials.
// Do not spend the reserve or report a zero-second finish until both
// the upgrade and the first rune level actually pass their resource checks.
function fundedWallet(s,now,settings) {
    const {actions,blocked,needsOfferings}=now
    const cube=missingCube(blocked)
    const reason=cube?'Save for AOAG · Need more '+cube:blocked==='PU20 needs more Abyss' && Number(s.wowCubes)===0
        ?'Keep some cubes unopened to craft Abyss for PU20.'
        :blocked??'PU20 and the first AOAG level are affordable now.'
    const result={objective:'AOAG',best:actions?{seconds:0,actions}:{actions:[]}}
    if (blocked) result.blocked=reason
    if (cube) result.cubeShortage=true
    if (needsOfferings) result.needsOfferings=true
    if (settings.nextFarm) {
        const best={kind:blocked?'hold':'funded',goal:null,reason,needsOfferings}
        const purchase=actions?.find(a=>a.action==='buy')
        if (purchase) best.steps=purchase.steps
        result.elapsed=farmElapsed(s)
        result.timing={mode:settings.timingMode??'active',best,options:[best],modes:{active:best,purchases:best}}
    }
    return result
}

function buyRune(t,api,s,at) {
    const actions=[]
    if (!s.platonicUpgrades[20]) {
        let q
        try { q=manual(t,api,s)({upgrades:[20],fundAbyss:true}) }
        catch (e) { if (unavailable.test(e.message)) return {blocked:e.message}; throw e }
        actions.push(action(at,q))
        s=apply(s,q)
    }
    const rune=api.createCalculationSnapshot(s).rune
    const exp=t.parseGameDataDecimal(10**(1/rune.getLevelsPerOOM('antiquities'))).minus(1).times(1e206)
    const price=exp.minus(t.getRuneEXP(s,'antiquities')).div(rune.universalRuneEXPMult(0)).ceil()
    const offerings=price.gt(1)?price:t.parseGameDataDecimal(1)
    if (t.parseGameDataDecimal(s.offerings).lt(offerings)) {
        // Funding PU20 is still an immediate order. Leave the rune itself to the player.
        if (t.assumePlatonicMaterials && actions.length) return {actions,needsOfferings:true}
        return {blocked:'First AOAG level needs more offerings'}
    }
    return {actions:[...actions,{action:'buy AOAG',at,offerings:offerings.toString()}]}
}

// Generate only bounded first-pass quotes at each time. Reuse the same
// paid steps and exact resource debits as the standalone allocation search.
function* investments(wallet,s,quote) {
    const {stock,forge}=wallet
    yield {}
    for (const [k,f] of Object.entries(forge)) {
        if (!f.unlocked || stock<f.unit) continue
        yield {spend:{[k]:stock}}
        if (k==='chronos') {
            for (const budget of [...fillBudgets(f,stock),stock/2,stock/4]) yield {spend:{chronos:budget}}
        }
    }
    for (const upgrades of [[15],[17],[18],[19],[19,19],[19,17]]) {
        const plan={upgrades,fundAbyss:true}
        let cost
        try {cost=quote(plan).spent} catch(e) {if(unavailable.test(e.message)) continue; throw e}
        yield plan
        if (cost<stock) yield {...plan,spend:{chronos:(stock-cost)*(1-4*Number.EPSILON)}}
    }
    yield* mixedPurchases({initial:wallet,start:s},quote)
}

async function planAscensions(input,settings={},batch,runtime) {
    const workers=settings.walletWorkers??1
    if (!Number.isInteger(workers) || workers<1 || workers>MAX_WORKERS || (workers>1 && (!settings.oneWallet || settings.nextFarm)))
        throw Error(`Use 1 to ${MAX_WORKERS} farm workers with --one-wallet.`)
    if (workers>1) return withWalletPlanner(workers,plan=>plan(input,settings))
    // A timing search also needs the ordinary and post-C15 rebuilds before
    // the first sheet result. Keep those workers for pricing the wait grid.
    // A batch already runs in the pool and must never start another one.
    if (!batch && settings.nextFarm && settings.timingWorkers>1)
        return require('./farm-workers.cjs').withFarmWorkers(settings.timingWorkers,
            (forSnapshot,t)=>planSnapshot(input,settings,undefined,forSnapshot(input),t))
    return planSnapshot(input,settings,batch,undefined,runtime)
}
// Start while farming and keep this scope across successive resets.
// Never carry balances, candidate scores or game APIs to the next call.
async function withWalletPlanner(count,work) {
    return require('./farm-workers.cjs').withFarmWorkers(count,async (forSnapshot,runtime)=>{
        const checkResources=(input,current,result)=>{
            const order=result.best.actions[0]
            if (order?.action!=='buy' || order.at!==0) return
            const api=plannerAPI(runtime,input)
            const prices=result.spendingPrices??purchasePrices(api,input)
            const mismatch=checkPrices(prices,purchasePrices(api,current))
            return mismatch??runtime.orderShortfall(input,current,order.steps,prices.forge,prices.platonic,result.autoCraft)
        }
        return work((input,settings={})=>{
            if (settings.nextFarm || settings.oneWallet===false ||
                (settings.walletWorkers!==undefined && settings.walletWorkers!==count))
                throw Error('Use the prepared planner only for actual wallets with its configured worker count.')
            return planSnapshot(input,{...settings,oneWallet:true},undefined,forSnapshot(input),runtime)
        },checkResources)
    })
}
// A wallet is already inside an ascension. A forecast for a higher level
// can only be used after another reset, even when the order is affordable.
function lockedFarm(state,warm,observed,clock) {
    const level=state.corruptions.used
    const usable=f=>f && f.corruptions.used===level && f.challengecompletions[10]>0 &&
        !f.currentChallenge.ascension && f.platonicUpgrades[15]===state.platonicUpgrades[15]
    if (warm?.ordinaryRef.level===level && usable(warm.ordinaryRef.farm)) {
        const predicted=warm.ordinaryRef.farm.challengecompletions
        // At the same level a completed sweep is evidence that the forecast
        // missed attainable challenges. An unfinished sweep is not a ceiling.
        if (!usable(observed)) return warm.ordinaryRef
        const actual=observed.challengecompletions
        let stronger=false
        for (let i=1;i<=10;i++) {
            if ((actual[i]??0)<(predicted[i]??0)) return warm.ordinaryRef
            if ((actual[i]??0)>(predicted[i]??0)) stronger=true
        }
        if (!stronger) return warm.ordinaryRef
    }
    if (!usable(observed)) return
    const speed=clock(observed)
    return {farm:observed,level,clock:speed,counter:60*speed,growth:1}
}

// Preserve the usual rounding for close bids. Late post-AOAG rates can
// overflow the product even when both rates and the multiplier are finite.
// On a fresh reset, an infinite rate would turn zero pending into NaN.
function repriceFarmRate(observed,before,after) {
    const product=observed*after
    return product===Infinity?observed*(after/before):product/before
}

// If the control push could not set a record, the quick comparison has
// priced every push at the ordinary corruption. Check the strongest paid
// alternative if it would win before charging the time spent in C15.
function closePush(pool,best,finish,pushSeconds) {
    if (!Number.isFinite(best.seconds) || best.actions.some(a=>a.action==='push')) return
    let choice,limit=best.seconds+pushSeconds
    for (const row of pool) {
        if (!row.exit || !row.actions.some(a=>a.action==='buy')) continue
        const seconds=finish(row)?.seconds
        if (seconds<limit) {
            choice=row
            limit=seconds
        }
    }
    return choice
}

// Offline sheet replay only. Keep the heavy projected state out of worker
// messages and reuse the compiled game formulas, never the player's data.
async function projectSheetTurn(runtime,input,settings,project) {
    return planSnapshot(input,{...settings,oneWallet:true,policy:'sheet'},undefined,undefined,runtime,project)
}

async function planSnapshot(input,settings,batch,forecast,runtime,project) {
    // Callbacks stay on the coordinator, never in the pricing worker payload.
    const {onSheet,onShortlist,onForecast,onPrepared,onPath,adaptive,...options}=settings
    if (onShortlist && (!onSheet || settings.nextFarm))
        throw Error('A shortlist needs a sheet-first wallet search.')
    settings=options
    const parallelism=settings.timingWorkers??1
    if (!Number.isInteger(parallelism) || parallelism<1 || parallelism>MAX_WORKERS || (!settings.nextFarm && parallelism!==1))
        throw Error(`Use 1 to ${MAX_WORKERS} pricing threads with --next-farm.`)
    const methods=['sheet','extended','cheap','search','hybrid']
    const requested=settings.policy??'search'
    const limited=requested==='simple' || requested==='lite'
    if (!limited && requested!=='compare' && !methods.includes(requested)) throw Error('Unknown purchase policy')
    if (settings.timingMode!==undefined && (!settings.nextFarm || !['active','purchases'].includes(settings.timingMode)))
        throw Error('Use --timing-mode=active or --timing-mode=purchases with --next-farm.')
    const t={...(runtime??await build())}
    if (forecast) t.forecastFarm=forecast
    const api=plannerAPI(t,input)
    const digitGain=input.hsManageCubes?t.cubeDigitGain(api):0
    // A confirmed reward reset deferred opening until after the order.
    // Model the hold once and re-open any paid orders after cube debits.
    const banked=input.hsOpenBanked && input.hsManageCubes && settings.oneWallet
        ?t.settleCubes(input,undefined,true,true,digitGain).next:input
    const source=t.fortifyLegacyPlayer(api,banked)
    const start=settings.manualAnts?t.manualAntSettings(source):source
    if (banked!==input) rememberBank(start,input,t.settleCubes,digitGain)
    if (start.currentChallenge.ascension || !farmingMode(start) || !start.challengecompletions[11]
        || !api.calculateChallenge15Reward('hepteractsUnlocked')) throw Error('Use a hepteract farm in an ordinary run or EX1–EX10.')
    const post=api.rune.getRuneLevelFromEXP('antiquities',t.getRuneEXP(start,'antiquities'))>0
    if (post && start.insideSingularityChallenge) throw Error('Post-AOAG optimisation is for ordinary runs.')
    if (onSheet && (requested!=='hybrid' || settings.study || settings.compare || settings.farmCheck ||
        settings.screen || settings.rebuild===false || (!settings.nextFarm && (!settings.oneWallet || start.challengecompletions[10]))))
        throw Error('Sheet-first search requires a hybrid wallet or farm preview.')
    if (limited && !settings.nextFarm && (post || start.challengecompletions[10] || !settings.oneWallet))
        throw Error('Simple and lite are for a fresh pre-AOAG wallet with --one-wallet.')
    if (settings.study && (post || start.challengecompletions[10] || requested!=='hybrid' || !settings.oneWallet
        || settings.screen || settings.rebuild===false || settings.marginal===false || settings.seeds===false))
        throw Error('Use a fresh pre-AOAG wallet with --policy=hybrid --one-wallet for a study.')
    if (settings.nextFarm && (requested==='compare' || !start.challengecompletions[10] || settings.oneWallet || settings.study))
        throw Error('Use a single policy on a cleared farm for the timing preview.')
    if ((adaptive || onPrepared) && (!settings.oneWallet || start.challengecompletions[10] ||
        requested!=='hybrid' || (adaptive && onSheet) || settings.study || settings.compare || settings.nextFarm))
        throw Error('Adaptive pricing requires a fresh Hybrid wallet.')
    const autoOpen=settings.open!==false
    const challengeCubes=(s,rewards)=>t.settleCubes(s,rewards,autoOpen,
        !!input.hsManageCubes && input.hsChallengeCubes!==false,digitGain).next
    const reserveTrial=typeof HS_RESERVE_CANDIDATES==='undefined'?settings.reserveCandidates===true:HS_RESERVE_CANDIDATES
    const keepDigits=(post || reserveTrial) && !start.insideSingularityChallenge && autoOpen &&
        start.cubeUpgrades[63]>0 && start.highestSingularityCount>=10 &&
        (input.hsManageCubes || start.autoOpenCubes && start.openCubes>0)
    const reserveQuotes=keepDigits && adaptive?new WeakMap():null
    const different=settings.spendingLoadout!=null
    if (different && (post || !settings.nextFarm && !settings.oneWallet))
        throw Error('A spending loadout requires pre-AOAG timing or one-wallet planning.')
    const warnings=new Set([different
        ?'Use the captured loadout for manual crafts and Platonic upgrades. Return to the farming loadout for Orbs, AOAG and C15. Disable automatic purchases.'
        :settings.autoCraft?'Uses crafting ascensions and manual Platonic prices.':'Assumes manual spending, no automatic purchases and the current loadout.',
        autoOpen && input.hsManageCubes?'Estimates surplus openings after Platonic debits on manual reward resets.':
        autoOpen?'Uses saved auto-opening percentages and expected random drops.':'Auto-opening disabled for comparison.'])
    const stats={quotes:0,pushes:0,greedy:0,distribution:0,rows:0,bundles:0}
    const prices=input.hsSpendingPrices??purchasePrices(api,start,settings.spendingLoadout)
    if (![prices.forge,prices.platonic].every(x=>Number.isFinite(x) && x>0)) throw Error('Invalid spending prices.')
    t.assumePlatonicMaterials=settings.assumePlatonicMaterials===true
    t.autoCraft=settings.autoCraft===true
    if (t.autoCraft && !(start.highestSingularityCount>=1)) throw Error('Auto craft requires the first singularity.')
    const pricing={...(different || input.hsSpendingPrices || t.autoCraft?{spendingPrices:prices}:{}),...(t.autoCraft?{autoCraft:true}:{})}
    t.forgePrice=prices.forge
    t.platonicPrice=prices.platonic
    const initial=t.readC15Wallet(api,start,t.forgePrice)
    // After AOAG there is no remaining rune bill. Keep preparing budgets
    // without arming a zero-cost finish or converting the horizon into a target.
    const cost=post?Infinity:target(t,api,start,initial,true)
    if (!post && initial.stock>=cost) {
        if (settings.followUp) return {best:{actions:[]}}
        const result=fundedWallet(start,buyRune(t,api,start,0),settings)
        if (result.cubeShortage && settings.nextFarm) {
            const rewards=t.cubePayouts(api,start)
            const pending=settings.livePending??t.farmPayout(api,start)
            const tau=api.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower')
            const best=materialTarget(start,t.manualPlatonicPrice(20,0,t.platonicPrice),rewards,pending,tau,farmElapsed(start))
            if (best) return {...pricing,elapsed:farmElapsed(start),pending,tau,stats,
                timing:{mode:settings.timingMode??'active',policy:requested,best,options:[best],modes:{active:best,purchases:best}},
                warnings:[...warnings]}
        }
        if (result.blocked) warnings.add('Reserve the hepteracts for AOAG. '+result.blocked)
        return {...pricing,...result,warnings:[...warnings]}
    }
    const pushSeconds=30
    // Measure rates at one EX7 timer so a 60 s reference or a C15 control
    // cannot charge overtime twice. Only payout() prices the chosen wait.
    const decay=limitedTimeClock(start)
    const timerAt=at=>decay?{singChallengeTimer:(start.singChallengeTimer??0)+at}:undefined
    const referencePayout=(farm,payout)=>decay?t.farmPayout(api,{...farm,...timerAt(0)}):payout
    const oneMind=api.goldenQuark.getGQUpgradeEffect('oneMind','unlocked')
    const bonus=input.hsBonusClock?bonusClock(input,api.createCalculationSnapshot(start),oneMind):undefined
    const tau=api.goldenQuark.getGQUpgradeEffect('platonicTau','tauPower')
    // EX10 gives red-bar time in bursts. Use the idle tree's expected
    // rate for future seconds only. Never reprice time already collected.
    const awardedRate=barClockRate(api,start)
    if (!(awardedRate>0 && Number.isFinite(awardedRate))) throw Error('No red bar income. Check your EX10 loadout and reactor routing.')
    const clock=s=>awardedRate*(oneMind?1e6:api.createCalculationSnapshot(s).calculateAscensionSpeedMult())
    const cleared=start.challengecompletions[10]>0
    // At zero corruption a fresh wallet has no farming rate to price.
    // Keep an already funded PU20 above, otherwise save until C10 can
    // provide a destination. A purchase follow-up has its own recovery.
    if (settings.oneWallet && !settings.followUp && !cleared && !start.corruptions.used)
        return {...pricing,best:{actions:[]},warnings:[...warnings]}
    const recovery=5, rebuild=recovery+1
    if (settings.livePending!==undefined && (!settings.nextFarm || !Number.isFinite(settings.livePending) || settings.livePending<0))
        throw Error('A live payout requires a cleared timing snapshot.')
    const startSpeed=clock(start)
    const liveRate=cleared ? t.farmPayout(api,{...start,ascensionCounter:startSpeed*60})**(1/tau)/60 : undefined
    // EX10 can clear C10 before the first red bar credits the clock.
    // A wallet can have funds before a collectible payout. Funded
    // upgrades were handled above. Wait for the first actual reward.
    if (settings.nextFarm && cleared && start.corruptions.used && start.singularityChallenges?.barDependence?.enabled &&
        (settings.livePending??t.farmPayout(api,start))===0) {
        const best={kind:'hold'}
        return {...pricing,best:{actions:[]},elapsed:farmElapsed(start),pending:0,tau,
            timing:{mode:settings.timingMode??'active',policy:requested,best,options:[best],modes:{active:best,purchases:best}},
            blocked:'Waiting for red bar time.',warnings:[...warnings]}
    }
    // In deep EX7 overtime the game can round a whole farm down to zero.
    // A small positive carry can still be collected even when no further
    // farm can be priced. Never propose a reset with a zero reward.
    const overtime=decay?.remaining<0
    const lastPayout=overtime && cleared?(settings.livePending??t.farmPayout(api,start)):0
    const overtimeFallback=()=>{
        const stock=Math.min(1e300,initial.stock+lastPayout)
        const goal=Number.isFinite(cost)?cost:null
        const best=lastPayout>0
            ?{kind:'reset',reason:'peak',goal,targetStock:stock,stock,wait:0}
            :{kind:'hold',goal}
        return {...pricing,best:{actions:[]},elapsed:farmElapsed(start),pending:lastPayout,tau,
            timing:{mode:settings.timingMode??'active',best,options:[best],modes:{active:best,purchases:best}},
            blocked:lastPayout>0?undefined:'No projected hepteract payout in EX7 overtime.',warnings:[...warnings]}
    }
    if (overtime && settings.nextFarm && (!lastPayout || !liveRate)) return overtimeFallback()
    if (settings.livePending>0 && Number.isFinite(cost)) {
        const run={stock:initial.stock,pending:settings.livePending,elapsed:farmElapsed(start),cleared,tau,rate:liveRate,decay,bonus}
        // Any intermediate investment first pays settlement and then
        // needs a new clear. Don't issue a provisional buy in that window.
        const earliest=requested==='hybrid' && !start.insideSingularityChallenge ? recovery+rebuild : recovery
        const timing=require('./next-farm.cjs').imminentFinish(run,cost,earliest,settings.timingMode)
        if (timing) return {...pricing,timing:{...timing,policy:requested},stats,elapsed:run.elapsed,pending:run.pending,tau,
            warnings:[...warnings,'Recheck PU20 and rune requirements after banking.']}
    }
    if (settings.oneWallet) settings={...settings,depth:cleared?1:0}
    // Restore the production floor from buildings for an export that replaced
    // the shard balance with Infinity. Do not treat 9e15 as a measured value.
    let rebuilt=start
    if (t.parseGameDataDecimal(start.ascendShards).exponent===9e15) {
        rebuilt={...start,ascendShards:t.shardFloor(api,{...start,ascendShards:'0'})}
        warnings.add('Shard precision lost on export. Reconstructed the production floor.')
    }
    const farmSeconds=60
    // At zero corruption C10 can be clear for an entire offering farm
    // with nothing to collect. Do not treat held stock as a new reward.
    // Elsewhere wait for a positive quote before pricing any reward reset.
    if (settings.nextFarm && settings.livePending===0) {
        let best={kind:'hold'}
        if (!start.corruptions.used) {
            const {level,payout:gross}=await t.forecastFarm(api,rebuilt,farmSeconds)
            if (gross>0 && level>0)
                best={kind:'reset',reason:'resume',level,wait:0,targetStock:initial.stock,stock:initial.stock}
        }
        return {...pricing,best:{actions:[]},elapsed:farmElapsed(start),pending:0,tau,
            timing:{mode:settings.timingMode??'active',best,options:[best],modes:{active:best,purchases:best}},
            blocked:best.kind==='hold'?(start.corruptions.used?'Waiting for a hepteract payout.':'Rebuild challenges to resume farming.'):undefined,
            warnings:[...warnings]}
    }
    // Compare the same corruption, stripping the ascension timer and Tau.
    // Avoid treating a different challenge sweep as passive growth.
    const laterFarm=async (source,level)=>{
        let late
        await t.forecastFarm(api,source,219,level,{onFarm:s=>{late=s}})
        return late
    }
    const calibrate=async (ref,source,late)=>{
        late??=await laterFarm(source,ref.level)
        const early=ref.farm
        // Use the ordinary build-up curve only for new farms. A live
        // timer already includes the player's current Polymath effect.
        let recovery=1
        if (!oneMind && !post && !source.insideSingularityChallenge && source.autoFortifyToggle) {
            recovery=require('./ascension-search.cjs').fortificationGrowth(ref,farmSeconds,()=>{
                const bonus=s=>api.createCalculationSnapshot(s).talisman.getTalismanEffects('polymath').ascensionSpeedBonus
                return [bonus(source),bonus(early)]
            })
        }
        ref.growth=recovery
        if (recovery>1) ref.observedGrowth=1
        if (late.challengecompletions.some((n,i)=>n!==early.challengecompletions[i])) return
        const fixed={...late,ascensionCounter:early.ascensionCounter,ascensionCounterReal:early.ascensionCounterReal}
        const ratio=(t.farmPayout(api,{...fixed,...timerAt(0)})/t.farmPayout(api,{...early,...timerAt(0)}))**(1/tau)
        if (ratio>=1 && Number.isFinite(ratio)) {
            ref.growth=ratio*recovery
            if (recovery>1) ref.observedGrowth=ratio
            ref.late=late
        }
    }

    const createScorer=base=>{
        const scores=new Map()
        const reuse=settings.nextFarm || (settings.oneWallet && !post)
        const solve=require('./push-estimator.cjs').pushEstimator(t,api,base,reuse)
        const guesses=new Map()
        let planned
        // Chronos affects the farm timer. The settled score key retains
        // the growth correction flag and all C15-relevant balances.
        const keyFor=s=>JSON.stringify([s.challenge15Exponent,s.platonicUpgrades,blessingKey(s),
            (reuse || post && adaptive)?t.settledForgeKey(s,base.entry):
                Object.values(s.hepteracts).map(x=>[x.BAL,x.TIMES_CAP_EXTENDED])])
        const score=s=>{
            const key=keyFor(s)
            if (!scores.has(key)) {
                if (guesses.has(key) && planned?.has(key)) probes.hits++
                scores.set(key,guesses.get(key)??solve({...base.entry,...effects(s)}))
                stats.pushes++
            }
            return scores.get(key)
        }
        // A missing or failed worker estimate falls back to solve() above.
        const inFlight=new Map()
        const request=score.request=state=>{
            if (!state) return
            const entry=challengeCubes(state)
            const key=keyFor(entry)
            if (scores.has(key) || guesses.has(key) || planned?.has(key)) return
            if (!inFlight.has(key)) {
                const done=forecast.prime(base,[[key,effects(entry)]],(k,result)=>guesses.set(k,result))
                    .catch(()=>{}).finally(()=>inFlight.delete(key))
                inFlight.set(key,done)
            }
            return inFlight.get(key)
        }
        // Through intervening Chronos and Challenge fills, spare workers
        // can prepare the next paid upgrade and its Challenge comparison.
        // Small pools keep the single immediate PU17/PU19 repeat.
        const wide=forecast?.workerCount>=4
        let repeatName
        score.compare=(s,name)=>{
            if (wide && (name==='PU17' || name==='PU19' || name==='abyss')) repeatName=name
            const key=keyFor(challengeCubes(s))
            if (planned?.has(key) || (!wide && scores.has(key))) return
            const current=inFlight.get(key)
            const marginal=request(challengeProbe(s,pricesOnly))
            if (wide?forecast.idleWorkers()>0:inFlight.size<3) {
                for (const probe of repeatProbes(s,pricesOnly,wide?repeatName:name,wide)) {
                    request(probe)
                    if (wide && !forecast.idleWorkers()) break
                }
            }
            return {current,marginal}
        }
        score.prime=states=>{
            const unique=new Map()
            for (const state of states) {
                const key=keyFor(state)
                if (!scores.has(key)) unique.set(key,effects(state))
            }
            planned=new Set(unique.keys())
            const pending=[...unique]
            const accept=(key,result)=>{
                guesses.set(key,result)
                probes.tried++
            }
            const help=()=>{
                const job=pending.shift()
                if (!job) return false
                const [key,changes]=job
                if (!scores.has(key)) {
                    try {accept(key,solve({...base.entry,...changes}))}
                    catch {return false}
                }
                return true
            }
            // Workers take batches from the front. Until the farm is
            // ready the coordinator can take a single remaining job.
            const done=forecast.prime(base,pending,accept)
            return {done,help}
        }
        return score
    }

    // The row ordering and the existing search share the same manual
    // prices, reference farms, C15 estimator, clocks and terminal checks.
    // Adaptive rows all start with the same record, PU16 and Orb
    // conversion upgrades. Price other contexts from their own snapshots.
    const powder=adaptive && t.immediatePowder(api.createCalculationSnapshot(start),start)
    const instant=powderPrices(bonus,s=>adaptive && s.challenge15Exponent===start.challenge15Exponent
        ?powder:t.immediatePowder(api.createCalculationSnapshot(s),s))
    const pricesOnly={
        apply,tau,
        wallet:s=>t.readC15Wallet(api,s,t.forgePrice),
        goal:(s,w)=>post?Infinity:target(t,api,s,w),
        perOrb:instant.perOrb,
        quote:(s,w)=>{
            const price=manual(t,api,s,w)
            return plan=>{
                try {return price(plan)}
                catch(e) {if (!unavailable.test(e.message)) throw e}
            }
        },
    }

    // The pre-rune reserve continuation needs just the community order.
    const communityOrder=(s,w,full=false,weights,price,perOrb)=>{
        if (!(w.stock>0)) return
        try {
            const plan=full?state=>t.planHepteractDistribution(state,false):t.planHepteractDistribution
            const q=distributorQuote(w,plan,price??manual(t,api,s,w),perOrb??pricesOnly.perOrb(s),full?6:3,weights)
            if (q.steps.length) return q
        } catch (e) {if (!unavailable.test(e.message)) throw e}
    }

    // Price both mixes against the same wallet, Powder and forge prices.
    // Use this for each timing preview and again with the real reward.
    const postOrders=(s,w,settling=false)=>{
        if (!(w.stock>0)) return {}
        const price=manual(t,api,s,w),perOrb=pricesOnly.perOrb(s)
        const quote=(weights,full=false)=>communityOrder(s,w,full,weights,price,perOrb)
        const community=quote()
        const focused=require('./post-reserve.cjs').focusedOrder(s,community,quote,perOrb,keepDigits)
        // A partial expansion can spend much of the wallet restoring
        // a previously full meter. Compare complete fills when settling.
        let complete
        if (settling && community && community.remaining<=w.stock*1e-12) {
            const full=quote(undefined,true)
            if (full?.steps.some(x=>x.craft)) complete=full
        }
        return {community,focused,complete}
    }

    // These orders need the actual wallet and price loadout, but no
    // farming estimate. The sheet still waits for the measured rates.
    const walletOrders=()=>{
        const {community,complete,focused}=post?postOrders(start,initial,true):{}
        const {repriceOrders,quickOrders}=require('./budget-orders.cjs')
        const price=pricesOnly.quote(start,initial)
        const quick=[]
        for (const q of repriceOrders(start,pricesOnly,quickOrders(start,pricesOnly)))
            quick.push([q,'quick'])
        // Always include newly affordable upgrades, solo fills and Orbs,
        // even when both neighbouring searches recommended saving.
        for (const id of [15,17,18,19]) {
            const q=price({upgrades:[id],fundAbyss:true})
            if (q) quick.push([q,'upgrade'])
        }
        for (const [k,f] of Object.entries(initial.forge)) if (f.unlocked && initial.stock>=f.unit)
            quick.push([price({spend:{[k]:initial.stock}}),'solo'])
        if (initial.stock>=orbCost) quick.push([withOrbs(price({}),orbOrder(initial.stock,100),pricesOnly.perOrb(start)),'orbs'])
        if (post) {
            if (community) quick.push([community,'community'])
            if (adaptive.previewSteps?.length) {
                const hint=require('./budget-orders.cjs').recipe(adaptive.previewSteps,initial)
                for (const q of repriceOrders(start,pricesOnly,[hint])) quick.push([q,'preview'])
            }
        }
        return {quick,community,complete,focused,prepared:[...repriceOrders(start,pricesOnly,adaptive.orders??[])]}
    }
    const orders=adaptive && walletOrders()
    const probes={tried:0,hits:0}
    const hints=adaptive && forecast && (adaptive.path?.length || !post)
        ?[...sheetProbes(start,pricesOnly,adaptive.path??[],sheetOptions('sheet',post,settings.cheapFraction))]
        :[]
    const usesOmega=s=>Boolean(omegaState && s.platonicUpgrades[15])
    // Both the quick orders and the sheet path describe independent
    // questions. Price each from the banked state once. Spare workers
    // can help while the new farm and the push are being simulated.
    if (orders && forecast) {
        for (const [q] of orders.quick) hints.push(apply(start,q))
        for (const q of orders.prepared) hints.push(apply(start,q))
        if (orders.complete) hints.push(apply(start,orders.complete))
        if (orders.focused) hints.push(apply(start,orders.focused))
    }

    // Omega changes both the ordinary challenge caps and the C15 control.
    // Rebuild each environment once, never debit or credit its template wallet.
    let tips
    const latePushes=[],prefetch=[]
    const buildReferences=async (state,original,control)=>{
        // Each batch owns its calculation snapshots. The reference farms
        // and C15 control were projected once on the parent thread.
        if (batch) {
            const ref=original?batch.original:batch.omega
            return {...ref,score:createScorer(ref.base)}
        }
        const ordinaryFarm=async (level=settings.farmCheck?.level)=>{
            let farm
            // A locked level lets both durations start from the same
            // untouched entry. A free search must pick its level first.
            const [ordinary,late]=await Promise.all([
                t.forecastFarm(api,state,60,level,{onFarm:s=>{farm=s}}),
                adaptive && forecast && level!==undefined?laterFarm(state,level):undefined
            ])
            const short=original && t.checkAntTimer(state)
            if (original && settings.nextFarm && requested==='hybrid' && cleared && !overtime &&
                ordinary.mode==='simulation' && ordinary.payout>0) {
                // Optional matched controls only. Never feed their production
                // back into the reference used to time or settle a purchase.
                const probe=(s,level)=>t.forecastFarm(api,s,ordinary.seconds,level).catch(()=>undefined)
                const here=state.corruptions.used
                const [current,slower]=await Promise.all([
                    here && here!==ordinary.level?probe(state,here):undefined,
                    short && !state.ants.toggles.alwaysSacrificeMaxRebornELO
                        ?probe({...state,ants:{...state.ants,toggles:{...state.ants.toggles,
                            autoSacrificeMode:1,autoSacrificeThreshold:5}}},ordinary.level):undefined
                ])
                const manual=short && (!slower || slower.payout<ordinary.payout*1.01 ||
                    ordinary.completions.some((n,i)=>n>slower.completions[i]))
                    ?await probe(t.manualAntSettings(state),ordinary.level):undefined
                tips=t.farmingTips(ordinary,current,slower,manual)
            } else if (short) {
                const off=await t.forecastFarm(api,t.manualAntSettings(state),60,ordinary.level)
                const warning=t.sacrificeWarning(ordinary,off)
                if (warning) warnings.add(warning)
            }
            if (!overtime && (!referencePayout(farm,ordinary.payout) || !farm.challengecompletions[10])) {
                if (original && t.checkAntTimer(state) && !farm.challengecompletions[10])
                    throw Error('No C10 clear predicted. Try a longer ant sacrifice timer or lower corruption.')
                throw Error('No positive ordinary farming reference.')
            }
            const ordinaryRef={farm,level:ordinary.level,clock:clock(farm),
                counter:farm.ascensionCounter-(cleared?0:start.ascensionCounter)}
            await calibrate(ordinaryRef,state,late)
            return {ordinary,ordinaryRef}
        }
        const warm=original?adaptive?.refs?.original:adaptive?.refs?.omega
        const known=adaptive && lockedFarm(state,warm,adaptive.observed,clock)
        // A push permits a different level. Never extend the measured
        // farm to a new level by scaling its payout alone.
        const direct=()=>known??ordinaryFarm(state.corruptions.used).then(x=>x.ordinaryRef)
        // Run the locked rebuild alongside the independent opening push.
        const ordinaryJob=adaptive && forecast && Promise.resolve(direct())
        // The Omega control may still be in flight. Observe an early
        // failure immediately and propagate it when the two farms join.
        if (ordinaryJob) ordinaryJob.catch(()=>{})
        const base=control?await control:t.projectC15Control(api,original?start:state,pushSeconds)
        // A materially better record can change not only the multiplier but also
        // the next rebuild's production, ant levels and best corruption.
        const score=createScorer(base)
        const projection=score(state)
        const pushFarm=async ()=>{
            if (!projection.converged || !(projection.record>start.challenge15Exponent)) return
            const exit={...base.hold,challenge15Exponent:projection.record,
                challengecompletions:[...projection.completions.slice(0,11),...base.hold.challengecompletions.slice(11)],
                ascensionCounter:0,ascensionCounterReal:0,ascensionCounterRealReal:0,
                currentChallenge:{ascension:0,transcension:0,reincarnation:0},
                ants:{...base.hold.ants,toggles:start.ants.toggles}}
            let farm
            await t.forecastFarm(api,exit,60,undefined,{onFarm:s=>{farm=s}})
            const ref={farm,source:exit,level:farm.corruptions.used,clock:clock(farm),counter:farm.ascensionCounter}
            // Late growth affects the final comparison, never the sheet
            // ordering. Run these late forecasts alongside that ordering.
            if (adaptive && forecast && !onPrepared && !settings.farmCheck) {
                const growth=calibrate(ref,exit)
                // Observe early errors until the join before ranking.
                growth.catch(()=>{})
                latePushes.push(growth)
            } else await calibrate(ref,exit)
            return ref
        }
        if (adaptive) {
            // A shared reference means the no-purchase push set no record.
            // Keep the same corrected baseline for both sides in this case.
            const afterPush=()=>warm && warm.pushedRef===warm.ordinaryRef && known
                ?known:warm?.pushedRef??pushFarm()
            const states=hints.filter(s=>usesOmega(s)!==original).map(s=>challengeCubes(s))
            const parallel=async ()=>{
                let waiting=true
                const farms=Promise.all([ordinaryJob,afterPush()]).finally(()=>{waiting=false})
                const prepare=async ()=>{
                    const job=states.length?score.prime(states):undefined
                    // A missing hint is recomputed on demand. Keep the
                    // workers alive until the pending batches settle.
                    if (job) prefetch.push(job.done.catch(()=>{}))
                    while (waiting && job?.help()) await yieldTurn()
                }
                const [refs]=await Promise.all([farms,prepare()])
                return refs
            }
            const [ordinaryRef,pushed]=forecast?await parallel():[await direct(),await afterPush()]
            return {ordinary:{level:ordinaryRef.level},ordinaryRef,pushedRef:pushed??ordinaryRef,base,score,projection}
        }
        const [{ordinary,ordinaryRef},pushed]=forecast
            ?await Promise.all([ordinaryFarm(),pushFarm()])
            :[await ordinaryFarm(),await pushFarm()]
        const pushedRef=pushed??ordinaryRef
        return {ordinary,ordinaryRef,pushedRef,score,base,projection}
    }
    let omegaState
    if (!settings.followUp && !start.platonicUpgrades[15] && initial.forge.abyss.unlocked && !settings.compare && !settings.farmCheck) {
        // The sheet also prices future rows before they become affordable.
        // Availability and the complete Abyss cost are enforced by the real quote.
        const platonicUpgrades=[...rebuilt.platonicUpgrades]
        platonicUpgrades[15]=1
        omegaState={...rebuilt,platonicUpgrades}
    }
    // Run Omega recovery alongside the original control on both projected
    // budgets and banked wallets. Reuse the farm pool when it already exists.
    const omegaControl=forecast && omegaState && forecast.control(omegaState,pushSeconds)
    const [original,omega]=forecast
        ?await Promise.all([buildReferences(rebuilt,true),omegaState && buildReferences(omegaState,false,omegaControl)])
        :[await buildReferences(rebuilt,true),omegaState && await buildReferences(omegaState,false)]
    // Prepare each distinct recovery once. A replay has its own persistent
    // counts, talisman recovery, C15 production and ordinary farm. Changing
    // only the counts on the old C15 control misses the benefit of C13.
    const challengeRefs=new Map()
    const withRevisits=!project && !settings.study && !settings.compare && !settings.farmCheck
        && !settings.pushPasses && !settings.pushTimes && settings.revisits!==false
        && (settings.nextFarm || settings.oneWallet && !cleared) && ['sheet','hybrid'].includes(requested)
    const prepareChallenges=async (state,ref,isUpgrade)=>{
        if (!ref || !withRevisits) return
        const key=isUpgrade?'omega':'original'
        const saved=batch?.[key]?.visits??adaptive?.refs?.[key]?.visits
        if (saved && saved.every(x=>x.ordinaryRef.level===ref.ordinaryRef.level)) {
            ref.visits=saved.map(x=>({...x,score:createScorer(x.base)}))
        } else {
            // Only banked wallets must be able to pay for Omega immediately.
            if (isUpgrade && !cleared && !pricesOnly.quote(start,initial)({upgrades:[15],fundAbyss:true})) return
            const choices=revisits.menu(t,api,state)
            if (!choices.length) return
            const build=async plan=>{
                const next=revisits.earned(state,plan.targets)
                const control=forecast?forecast.control(next,pushSeconds):t.projectC15Control(api,next,pushSeconds)
                const base=await control
                const score=createScorer(base)
                const projection=score(next)
                const fixed=async (source,prior,level=prior.level)=>{
                    let farm
                    const result=await t.forecastFarm(api,source,60,level,{onFarm:x=>{farm=x}})
                    if (!(result.payout>0 && farm.challengecompletions[10])) return
                    return {farm,level,clock:clock(farm),growth:prior.growth,payout:result.payout,
                        counter:farm.ascensionCounter-(source.challengecompletions[10]?0:source.ascensionCounter)}
                }
                const exit=projection.converged && projection.record>next.challenge15Exponent
                    ?{...base.hold,challenge15Exponent:projection.record,ascensionCounter:0,
                        ascensionCounterReal:0,ascensionCounterRealReal:0,
                        currentChallenge:{ascension:0,transcension:0,reincarnation:0},
                        ants:{...base.hold.ants,toggles:start.ants.toggles},
                        challengecompletions:[...projection.completions.slice(0,11),...next.challengecompletions.slice(11)]}:null
                const [ordinaryRef,pushed,higher]=await Promise.all([fixed(next,ref.ordinaryRef),exit && fixed(exit,ref.pushedRef),
                    exit && plan===choices[0] && ref.pushedRef.level<t.corruptionMaxLevel(next)
                        ?fixed(exit,ref.pushedRef,ref.pushedRef.level+1):undefined])
                if (!ordinaryRef) return
                return {plan,base,score,ordinaryRef,pushedRef:higher && higher.payout>(pushed?.payout??0)?higher:pushed||ordinaryRef}
            }
            const rows=await Promise.all(choices.map(build))
            ref.visits=rows.filter(Boolean)
        }
        for(const visit of ref.visits) challengeRefs.set(visit.plan,visit)
    }
    const visitSnapshots=r=>r.visits?.map(({plan,base,ordinaryRef,pushedRef})=>({plan,base,ordinaryRef,pushedRef}))
    const {ordinary,ordinaryRef,pushedRef}=original
    const models=()=>{
        const refs=r=>r && ({ordinary:r.ordinary,ordinaryRef:r.ordinaryRef,pushedRef:r.pushedRef,visits:visitSnapshots(r)})
        return {original:refs(original),omega:refs(omega)}
    }
    const prepareVisits=async (skipOmega=false)=>{
        // An empty snapshot tells pricing workers that this reference
        // needs no visits. An absent one asks them to build their own.
        if (skipOmega) omega.visits=[]
        await Promise.all([prepareChallenges(rebuilt,original,false),!skipOmega && prepareChallenges(omegaState,omega,true)])
        if (onPrepared) onPrepared(models(),initial)
    }
    if (!settings.nextFarm) await prepareVisits()
    const {farm}=ordinaryRef
    const context=s=>challengeRefs.get(s.hsVisit)??(usesOmega(s)?omega:original)
    const score=s=>context(s).score(s)
    const reference=s=>s.challenge15Exponent>start.challenge15Exponent?context(s).pushedRef:context(s).ordinaryRef
    // Cache the unchanged production and ant/talisman factors. In ordinary
    // farming Chronos changes raw speed before the fixed exponent spread.
    // Other purchases can affect cube bank, so key on expansion counts too.
    // Reusing calculation contexts preserves the GDS talisman replay cache.
    // _updateGameData clears the derived values at every transition.
    const farmApi=api.createCalculationSnapshot(farm)
    const resetApi=api.createCalculationSnapshot(start)
    const rates=new Map(),chronos=new Map()
    const spread=api.calculateAscensionSpread()
    const transcription=oneMind?1+api.purple.getPurpleAmbrosiaUpgradeEffects('aquarius','infiniteTranscriptionExponent'):1
    const farmStats=s=>{
        // EX3 halves raw speed at every count past the limit, including within a single decade.
        const countKey=s.singularityChallenges.limitedAscensions.enabled?s.ascensionCount:s.ascensionCount<1?0:1+Math.floor(Math.log10(s.ascensionCount))
        const key=JSON.stringify([countKey,s.challenge15Exponent,s.hsVisit?.targets,
            s.platonicUpgrades,s.hepteracts.abyss.TIMES_CAP_EXTENDED,s.overfluxPowder,blessingKey(s)])
        // For a fixed save, only the balance and PU19 change the Chronos
        // softcap. Reuse it across purchases in the other six forges.
        const pair=s.hepteracts.chronos.BAL+'/'+s.platonicUpgrades[19]
        if (!chronos.has(pair)) {
            farmApi._updateGameData(s)
            chronos.set(pair,1+.0006*farmApi.calculateHepteractEffective('chronos'))
        }
        const chrono=chronos.get(pair)
        const cached=rates.get(key)
        if (cached) {
            const above=cached.rawSpeed>=1
            const ratio=(chrono/cached.chrono)**(above?1+spread:1-spread)
            if ((cached.rawSpeed*ratio>=1)===above)
                return {rate:cached.rate*ratio**(above?transcription:1),speed:oneMind?cached.speed:cached.speed*ratio}
        }
        const ref=reference(s)
        const state={...ref.farm,...effects(s),...timerAt(0)}
        if (s.platonicUpgrades[18]>start.platonicUpgrades[18]) {
            farmApi._updateGameData(state)
            state.ascendShards=t.shardFloor(farmApi,state)
        }
        farmApi._updateGameData(state)
        const rawSpeed=farmApi.calculateAscensionSpeedMult()
        const speed=awardedRate*(oneMind?1e6:rawSpeed)
        const counter=ref.counter*speed/ref.clock
        const rate=t.snapshotPayout(farmApi,counter)**(1/tau)/farmSeconds
        const measured={rate,chrono,speed,rawSpeed}
        if (rawSpeed>0) rates.set(key,measured)
        return measured
    }
    const farmRate=s=>farmStats(s).rate
    if (overtime && !(farmRate(start)>0)) return overtimeFallback()
    // A settled farm supplies timers, completions and research. Keep the
    // purchase wallet separate so no reference payout leaks into a branch.
    const rate=liveRate??farmRate(start)
    const pending=cleared?(settings.livePending??t.farmPayout(api,start)):Math.floor((rate*start.ascensionCounter/startSpeed)**tau)
    const current={initialRun:true,at:0,tau,decay,bonus,elapsed:farmElapsed(start),awarded:start.ascensionCounterReal,cleared,stock:start.wowAbyssals,pending,
        level:start.corruptions.used,rebuild:cleared?0:1,rate,s:start,actions:[],speed:startSpeed,counter:start.ascensionCounter}
    if (current.level===ordinaryRef.level && (!cleared ||
        farm.challengecompletions.every((n,i)=>n===start.challengecompletions[i]))) {
        current.growth=cleared?(ordinaryRef.observedGrowth??ordinaryRef.growth):ordinaryRef.growth
        // Observed rates already include any growth up to the saved timer.
        if (cleared) current.rate/=durationFactor(current.elapsed,current.growth)
    }
    if (!cleared) {
        // This is an actual post-ascension decision. No previous payout is owed.
        // Price the unfinished run at its selected level, never at the next one.
        if (ordinary.level!==current.level) {
            let local
            const here=await t.forecastFarm(api,rebuilt,60,current.level,{onFarm:s=>{local=s}})
            current.rate=referencePayout(local,here.payout)**(1/tau)/(60+start.ascensionCounter/startSpeed)
            current.pending=Math.floor((current.rate*start.ascensionCounter/startSpeed)**tau)
        }
        if (!(current.rate>0) && overtime) return overtimeFallback()
        // A stopped purchase can leave the new farm too weak for C10.
        // A visit or C15 exit can still rebuild at a viable corruption.
        if (!(current.rate>0) && !settings.followUp) throw Error('Cannot yet project a C10 clear at this level. Recheck after rebuilding.')
    }
    // Compare the same future duration, including push time. Before AOAG,
    // a missing secondary reference cannot justify an early final reset.
    const cap=settings.horizon??86400
    if (!(Number.isSafeInteger(cap)&&cap>=120)) throw Error('Invalid comparison window')
    const recovered=(s,stock,at=0)=>({...s,wowAbyssals:stock,ascensionCounter:earned(bonus,at,recovery)*farmStats(s).speed,
        ascensionCounterReal:earned(bonus,at,recovery,true)*awardedRate,ascensionCounterRealReal:recovery})
    const advancedTimers=(run,seconds)=>({...timerAt(run.at+seconds),ascensionCounter:run.counter+earned(bonus,run.at,seconds)*run.speed,
        ascensionCounterReal:(run.awarded??run.elapsed*awardedRate)+earned(bonus,run.at,seconds,true)*awardedRate,ascensionCounterRealReal:run.elapsed+seconds})
    const outgoing=(s,at)=>t.outgoingCount(resetApi,s,bonus?period(bonus,at).count:1)
    const afterReset=(run,reset,wait)=>{
        const ref=run.rebuiltFarm??reference(run.s)
        const template=run.initialRun && cleared?rebuilt:run.elapsed+wait>=219 && ref.late?ref.late:ref.farm
        const state={...template,...effects(run.s),
            ...advancedTimers(run,wait)}
        // The same conversion improves this terminal cube payout and the
        // ascension count. It is not part of today's spending inventory.
        if (run.dailyPowder!=null && wait>=minimum(run)) state.overfluxPowder=run.dailyPowder
        const rewards=t.cubePayouts(resetApi,state,collection(run,wait))
        const {next,opened}=t.settleCubes(state,rewards,autoOpen,!!input.hsManageCubes,digitGain)
        const payment=reset.actions.at(-1)
        payment.cubePayout=rewards
        payment.opened=opened
        const at=reset.at+recovery
        const after=recovered({...run.s,...inventory(next),...timerAt(at),...instant.at?.(at),
            ascensionCount:run.s.ascensionCount+outgoing(state,run.at+wait)},reset.stock,reset.at)
        if (autoOpen && input.hsManageCubes) rememberBank(after,t.settleCubes(state,rewards,false).next,t.settleCubes,digitGain)
        return after
    }
    // A matched no-purchase experiment, separate from the legal timing
    // menu. Force the same initial reset as the replay and exclude its payout.
    if (settings.farmCheck) {
        const {seconds,parts}=settings.farmCheck
        if (!cleared || !Number.isSafeInteger(parts) || parts<1 || !Number.isSafeInteger(seconds) || seconds<parts)
            throw Error('Use an outgoing C10 clear and positive time per farm.')
        const initialReset=settle(current,0,true)
        const fresh=afterReset(current,initialReset,0)
        const repeat=count=>{
            let s=fresh,net=0
            const farms=[]
            for (let i=0;i<count;i++) {
                const length=Math.floor(seconds*(i+1)/count)-Math.floor(seconds*i/count)
                const {rate,speed}=farmStats(s)
                const run={s,speed,rate,decay,bonus,counter:0,tau,pending:0,stock:s.wowAbyssals,at:decay || bonus?Math.floor(seconds*i/count):0,elapsed:0,
                    level:ordinaryRef.level,growth:ordinaryRef.growth,actions:[]}
                const reset=settle(run,length)
                s=afterReset(run,reset,length)
                net+=reset.actions[0].payout
                farms.push(reset.actions[0])
            }
            return {net,farms}
        }
        const single=repeat(1),split=repeat(parts)
        return {tau,level:ordinaryRef.level,growth:ordinaryRef.growth,single,split,
            advantage:single.net/split.net-1}
    }
    const last=(run,wait)=>{
        const end=settle(run,wait,true)
        const ready=buyRune(t,api,afterReset(run,end,wait),end.at+recovery)
        return {...ready,end}
    }
    let trial=post||!Number.isFinite(cost)?null:buyRune(t,api,recovered(start,Math.max(initial.stock,cost*(1+1e-12))),0)
    // An isolated late investment followed by years of unchanged production
    // is not a credible AOAG route. Replan as the target comes into range.
    const direct=when(current,cost,true)
    const week=7*86400
    const distant=Number.isFinite(cost) && direct>week
    // The last reset pays cubes as well as hepteracts. Check that real
    // projected bank before giving up on a direct rune comparison.
    if (missingCube(trial?.blocked) && !distant && Number.isSafeInteger(direct) && payout(current,direct)>0)
        trial=last(current,direct)
    // Keep the standalone sheet control and explicit fixed-window studies
    // reproducible. Live timing (including its first preview) and settlement
    // both enter as hybrid and reprice from their own observed state.
    const adaptiveWindow=!post && requested==='hybrid' && settings.horizon==null
    const price=(id,level)=>t.manualPlatonicPrice(id,level,t.platonicPrice).abyss
    // Ordinary pre-AOAG runs compare gains beyond what the wallet covers.
    // The adviser and all its workers share a build flag. Node comparisons
    // can still select the previous policy for a single call.
    const checkpoints=adaptiveWindow && !start.insideSingularityChallenge && !decay &&
        (typeof HS_CHECKPOINT_HORIZON==='undefined'?settings.checkpointHorizon!==false:HS_CHECKPOINT_HORIZON)
    const milestoneFor=checkpoints?require('./rollout-checkpoints.cjs').checkpointMilestone:nextMilestone
    // The player has ruled out another purchase before the reset. A nearby
    // checkpoint cannot be cashed in sooner. Keep direct AOAG finishes.
    const lastDay=input.hsLastAscension && requested==='hybrid' && !settings.followUp &&
        require('./daily-powder.cjs').finalOpportunity(input,direct,
            t.immediatePowder(api.createCalculationSnapshot(start),start),decay)
    // Keep the payout on the outgoing farm for timing. Only the reference
    // rates use the blessings and count expected immediately after banking.
    let basis=checkpoints && cleared && pending>0 && direct>0?undefined:start
    const milestone=adaptiveWindow && !lastDay?milestoneFor(current,{
        oneChallengeCap:start.singularityChallenges.oneChallengeCap.enabled,
        levels:start.platonicUpgrades,forge:initial.forge.abyss,units:t.hepteractUnitsToReach,
        goal:cost,limit:Math.min(cap,direct),rate:platonicUpgrades=>{
            basis??=afterReset(current,settle(current,0,true),0)
            return farmRate({...basis,platonicUpgrades})
        },
        growth:ordinaryRef.growth,settlement:recovery,
        price:(id,level)=>{
            try {return price(id,level)}
            catch(e) {if(!unavailable.test(e.message)) throw e}
        }
    }):undefined
    const horizon=lastDay?Math.max(cap,Math.ceil(input.hsDailySeconds)+1):milestone?.horizon??cap
    const bills=new Map()
    // Retain the net estimate as a seed and an accounting result. Compare
    // production over equal time, except for an explicit midnight order.
    const production=post && requested==='hybrid' && !lastDay && !!(adaptive || settings.nextFarm)
    const milestoneBill=run=>{
        const owned=run.s.platonicUpgrades[milestone.id]
        const a=run.s.hepteracts.abyss
        const key=owned+'/'+a.BAL+'/'+a.TIMES_CAP_EXTENDED
        if (!bills.has(key)) {
            const forge=t.readC15Wallet(api,run.s,t.forgePrice).forge.abyss
            bills.set(key,remainingBill(milestone,owned,forge,price,t.hepteractUnitsToReach))
        }
        return bills.get(key)
    }
    const valueAtHorizon=run=>netAt(run,horizon,milestone?milestone.stock-milestoneBill(run):0)
    // On ordinary runs without instant Powder, count one conversion
    // only when there is no intervening upgrade checkpoint. Price the
    // same midnight on both sides, including holding through it.
    const daily=(lastDay || checkpoints && !milestone && initial.forge.abyss.unlocked &&
        input.hsDailySeconds>0 && input.hsDailySeconds<Math.min(direct,horizon) &&
        !t.immediatePowder(api.createCalculationSnapshot(start),start)) &&
        {horizon,delay:input.hsDailySeconds}
    if (daily) {
        const scale=bonus?period(bonus,daily.delay).powder:1
        daily.conversion=s=>t.conversionPerOrb(api.createCalculationSnapshot(s),s)*scale
        daily.perOrb=daily.conversion(start)
    }
    let timed=!post && !!trial?.actions && !distant && !milestone
    // At the last checkpoint, check if an affordable distribution followed
    // by one midnight can already reach PU20. This order only establishes
    // feasibility. Every candidate competes on its own time to the bill.
    const levels=start.platonicUpgrades
    if (daily && checkpoints && distant && initial.forge.abyss.unlocked && daily.delay>30 && !input.autoWarpCheck &&
        (!cleared || pending>0) && levels[15] && levels[17]>=20 && levels[19]>=50) {
        const bank=cleared?afterReset(current,settle(current,0,true),0):start
        const quote=communityOrder(bank,pricesOnly.wallet(bank))
        if (quote) {
            const s=pricesOnly.apply(bank,quote)
            // This farm starts after the purchase. No accrued timers,
            // growth curve or cube rewards from the outgoing farm carry over.
            const ref=reference(s)
            const run={s,stock:quote.remaining,tau,bonus,...farmStats(s),level:ref.level,growth:ref.growth,
                actions:[],at:0,pending:0,counter:0,elapsed:0,awarded:0}
            const goal=pricesOnly.goal(s,pricesOnly.wallet(s))
            timed=require('./daily-powder.cjs').reachesAfterConversion(run,{...daily,horizon:week},goal,last)
            if (timed) daily.horizon=week
        }
    }
    if (!post && !timed && !milestone) warnings.add((trial?.blocked??(decay && !Number.isFinite(direct)?'EX7 payout peaks below AOAG':distant?'Direct wait exceeds one week':'Abyss unavailable'))
        +'. Using net income until AOAG can be timed.')
    const inactive=adaptiveWindow && input.hsInfrequent===true && !lastDay && !decay
    // Preserve direct AOAG finishes, countdown bonuses and known conversion
    // events. Never project through an unpriced midnight.
    const delayed=inactive && !timed && !daily && !bonus && initial.forge.abyss.unlocked
        ?require('./infrequent.cjs').infrequentScore(current,horizon,
            Math.min(direct,week,input.hsDailySeconds>0 && !t.immediatePowder(api.createCalculationSnapshot(start),start)
                ?input.hsDailySeconds:Infinity),milestone):undefined
    const projectDaily=run=>require('./daily-powder.cjs').dailyProjection(run,{...daily,
        goal:pricesOnly.goal(run.s,pricesOnly.wallet(run.s))})
    const evaluateFinish=(run,useTime)=>{
        const {at,actions}=run
        const projectedFarm=run.rebuiltFarm && {level:run.level,
            completions:run.rebuiltFarm.farm.challengecompletions.slice(1,11),
            ...(run.rebuiltFarm.settledAfter
                ? {settledAfter:run.rebuiltFarm.settledAfter,settledPayout:payout(run,run.rebuiltFarm.settledAfter)}
                : {payout60:payout(run,60)})}
        if (!useTime) {
            if (horizon-at<minimum(run)) return
            const wait=peakWait(run,horizon-at)
            if ((decay || settings.followUp) && !(payout(run,wait)>0)) return
            const end=settle(run,wait)
            // Measure net earnings separately. Some wallets are many orders
            // of magnitude larger than the earnings over the entire window.
            const net=valueAtHorizon(run)
            return {actions:end.actions,loss:-(delayed?delayed(run,net):net),net,projectedFarm,limit:wait-recovery}
        }
        const amount=target(t,api,run.s,t.readC15Wallet(api,run.s,t.forgePrice))
        const wait=when(run,amount,true)
        if (!Number.isSafeInteger(wait) || payout(run,wait)<=0) return
        const seconds=at+wait+recovery
        return {actions:settle(run,wait,true).actions,loss:seconds,seconds,projectedFarm,limit:wait,run}
    }
    const finish=run=>evaluateFinish(run,timed)
    const verify=r=>{
        if (!r?.run) return r
        const {run,limit:wait,...result}=r
        const ready=last(run,wait)
        if (!ready.blocked) return {...result,actions:[...ready.end.actions,...ready.actions]}
    }
    const thresholds=run=>{
        const w=t.readC15Wallet(api,run.s,t.forgePrice)
        const costs=run.nextCost?[run.nextCost]:[]
        const f=w.forge.chronos
        costs.push(...fillBudgets(f,run.stock+payout(run,Math.min(run.limit,86400))))
        if (f.balance===f.capacity) costs.push((f.baseCapacity+1)*f.unit)
        return costs.concat(platonicTargets(run.s,w.forge.abyss))
    }
    const platonicTargets=(s,a)=>{
        const costs=[]
        if (a.unlocked) for (const id of [15,17,18,19]) {
            try {
                const {abyss}=t.manualPlatonicPrice(id,s.platonicUpgrades[id],t.platonicPrice)
                costs.push(t.hepteractUnitsToReach({...a,finalCapacity:a.capacity},abyss)*a.unit)
            } catch(e) {if(!unavailable.test(e.message)) throw e}
        }
        return costs
    }
    const push=(run,seconds=pushSeconds,control=context(run.s))=>{
        const {s}=run
        const {base,score}=control
        // Entry is a reset with no C10 payout, but still opens held cubes.
        const entry=challengeCubes(s)
        const p=score(entry)
        if (!p.converged || !(p.record>s.challenge15Exponent)) return
        const exit={...base.hold,...effects(entry),challenge15Exponent:p.record,
            challengecompletions:[...p.completions.slice(0,11),...s.challengecompletions.slice(11)],
            ...advancedTimers(run,seconds)}
        const rewards=t.cubePayouts(resetApi,exit,collection(run,seconds))
        const next=challengeCubes(exit,rewards)
        const after={...s,...inventory(next),...timerAt(run.at+seconds),challenge15Exponent:p.record,
            ascensionCount:s.ascensionCount+outgoing(exit,run.at+seconds)}
        const {rate,speed}=farmStats(after)
        // A no-C10 exit preserves earned time. The EX10 wall clock
        // restarts even when no reward was paid on exit.
        const carry=!p.completions[10]
        const elapsed=carry && !s.singularityChallenges.barDependence.enabled ? run.elapsed+seconds : 0
        const counter=carry?run.counter+earned(bonus,run.at,seconds)*speed:0
        return {...run,s:after,exit,rate,growth:reference(after).growth,level:reference(after).level,rebuild:recovery,elapsed,
            awarded:carry?exit.ascensionCounterReal:0,counter,speed,at:run.at+seconds,
            pending:Math.floor((rate*counter/speed)**tau),actions:[...run.actions,
                {action:'push',at:run.at,seconds,record:p.record}]}
    }
    // Keep the skip and direct alternatives. Price visits on the leading
    // purchase for each Omega and C15 choice, including an unspent wallet.
    // This bounds the number of paid C15 solves even for a very large wallet.
    const addVisits=(pool,parallel=false)=>{
        if (!challengeRefs.size) return
        const pending=parallel?[]:undefined
        const append=(revisit,direct)=>{
            // C10 can re-clear before C15 entry, paying and restarting the clock.
            // Don't give the final instant leg to the C15 exit a second time.
            pool.push(direct)
            const pushed=push(revisit)
            if (pushed) pool.push(pushed)
        }
        const leaders=new Map(),directs=new Map()
        for (const run of pool) {
            if (!context(run.s).visits?.length) continue
            const buy=run.actions.find(a=>a.action==='buy')
            if (!run.exit) directs.set(buy,run)
            // Even when neither the control nor the immediate push can
            // farm here, challenge exits can lead to a viable recovery.
            if (settings.followUp) {
                leaders.set('recovery',{buy})
                continue
            }
            const loss=finish(run)?.loss
            if (!Number.isFinite(loss)) continue
            const key=[usesOmega(run.s),!!buy,!!run.exit].join('/')
            if (!(leaders.get(key)?.loss<=loss)) leaders.set(key,{buy,loss})
        }
        for (const buy of new Set([...leaders.values()].map(x=>x.buy))) {
            const run=directs.get(buy)
            if (!run) continue
            for (const {plan} of context(run.s).visits) {
                const {targets,seconds,resets,instant}=plan
                const ex3=run.s.singularityChallenges.limitedAscensions.enabled
                const changed=revisits.earned(run.s,targets)
                // A manual delay can re-clear C10 after an instant exit.
                // In EX3 charge a count per such reset, or per forced clear.
                const s={...challengeCubes(changed),hsVisit:plan,
                    ascensionCount:changed.ascensionCount+(ex3?resets:0),
                    ascensionCounter:0,ascensionCounterReal:0,ascensionCounterRealReal:0}
                const {rate,speed}=farmStats(s)
                if (!(rate>0 && Number.isFinite(rate))) continue
                const ref=reference(s)
                const revisit={...run,s,rate,speed,growth:ref.growth,level:ref.level,
                    at:run.at+seconds,elapsed:0,counter:0,awarded:0,pending:0,rebuild:recovery,
                    actions:[...run.actions,{action:'challenges',targets,instant,seconds,at:run.at,level:ref.level}]}
                // Earlier clears pay on the next entry. A single visit with
                // no C10 on entry also keeps the unclaimed settlement clock.
                let direct=revisit
                const tail=plan.finalSeconds
                if (tail && speed>0) {
                    const carry=targets.length===1 && !run.s.challengecompletions[10]
                    const timers=advancedTimers({at:revisit.at-tail,speed,counter:carry?run.counter:0,
                        elapsed:carry?run.elapsed:0,awarded:carry?run.awarded:0},tail)
                    const {ascensionCounter:counter,ascensionCounterReal:awarded,ascensionCounterRealReal:elapsed}=timers
                    direct={...revisit,s:{...s,...timers},elapsed,awarded,counter,pending:Math.floor((rate*counter/speed)**tau)}
                }
                if (pending) pending.push([revisit,direct,context(s).score.request(s)])
                else append(revisit,direct)
            }
        }
        // Leaders are fixed. Start their independent simulations together
        // and preserve the original direct / pushed order even on ties.
        if (pending?.length) return Promise.all(pending.map(([,,job])=>job)).then(()=>{
            for (const [revisit,direct] of pending) append(revisit,direct)
        })
    }
    // Isolate a preset comparison at a common supplied wallet. Only the
    // initial farm rate matters here. Do not mix it with route timing.
    if (settings.compare) {
        const {presets,wait=0}=settings.compare
        const stock=settings.compare.stock??Math.min(1e300,current.stock+payout(current,wait))
        const s={...start,wowAbyssals:stock}
        const wallet=t.readC15Wallet(api,s,t.forgePrice)
        const quote=manual(t,api,s,wallet)
        const powderPerOrb=t.immediatePowder(api.createCalculationSnapshot(s),s)
        const results=presets.map(({name,percent,weights})=>{
            const q=distributorQuote(wallet,t.planHepteractDistribution,quote,powderPerOrb,percent,weights)
            const next=apply(s,q)
            const p=score(next)
            const direct=farmRate(next)
            const pushed=p.converged && p.record>next.challenge15Exponent
                ?farmRate({...next,challenge15Exponent:p.record}):0
            return {name,percent,...describeDistribution(wallet,{q,rate:Math.max(pushed,direct),pushed:pushed>direct},tau)}
        })
        return {stock,powderPerOrb,powder:s.overfluxPowder,level:ordinary.level,results,stats}
    }
    const sheetModel={
        ...pricesOnly,
        rate:(s,kind)=>{
            if (kind==='push') {
                // Both sides get the same push. Only the improvement over
                // the held record / no-buy push belongs to the purchase.
                const p=score(challengeCubes(s))
                if (p.converged && p.record>s.challenge15Exponent)
                    return farmRate({...s,challenge15Exponent:p.record})
            }
            if (kind==='opening' && autoOpen && (input.hsManageCubes || s.autoOpenHypercubes && s.openHypercubes>0)) {
                const state={...reference(s).farm,...effects(s),ascensionCounter:60*farmStats(s).speed,
                    ascensionCounterReal:60*awardedRate,ascensionCounterRealReal:60}
                const rewards=t.cubePayouts(resetApi,state)
                return farmRate({...s,...inventory(t.settleCubes(state,rewards,true,!!input.hsManageCubes,digitGain).next)})
            }
            return farmRate(s)
        }
    }
    if (settings.firstWait!==undefined && (!cleared || !Number.isSafeInteger(settings.firstWait)
        || settings.firstWait<minimum(current))) throw Error('Invalid first investment time')
    let allocation
    const screen=settings.screen===true && requested==='hybrid' && !cleared && settings.depth===0 && !timed && !post && !!omega
    if (screen) stats.screened=0
    // Only the two allocation passes for this fresh wallet share runs.
    // Reusing the buy action also preserves its matching no-push control.
    const seeds=onShortlist?new Map():undefined
    const buy=(s,reset,prior,tryPush,refinePurchase,policy='search',leader,deferShards)=>{
        const shortlist=policy==='shortlist'
        const wallet=t.readC15Wallet(api,s,t.forgePrice)
        const quote=manual(t,api,s,wallet)
        const seen=new Set(),rows=[]
        const first=prior===current
        const initialStats=farmStats(s)
        const beforeRate=first?prior.rate:initialStats.rate
        const elapsed=first?prior.elapsed:recovery
        const credited=first?0:earned(bonus,reset.at-recovery,recovery)
        const pending=first?prior.pending:(beforeRate*credited)**tau
        const purchase=(q,seed)=>{
            stats.quotes++
            const next=apply(s,q)
            const {rate,speed}=q.steps.length?farmStats(next):initialStats
            const newRate=first?repriceFarmRate(beforeRate,initialStats.rate,rate):rate
            const actions=q.steps.length?[...reset.actions,{...action(reset.at,q),seed}]:reset.actions
            if (reserveQuotes && q.steps.length) {
                reserveQuotes.set(actions.at(-1),q)
                if (q.reserve) actions.at(-1).reserve=q.reserve
            }
            const row={s:next,tau,decay,bonus,at:reset.at,actions,stock:q.remaining,rate:newRate,cleared:false,
                growth:first?prior.growth:reference(next).growth,
                level:first?prior.level:reference(next).level,elapsed,awarded:first?prior.awarded:bonus?s.ascensionCounterReal:undefined,
                speed,rebuild:first?1:0,counter:first?prior.counter:initialStats.speed*credited,
                // Prior timer units keep their original clock speed. At payout
                // all units receive the new cube multiplier, including One Mind.
                pending:Math.floor(pending*(newRate/beforeRate*initialStats.speed/speed)**tau)}
            return row
        }
        if (policy==='study' || limited && policy===requested) {
            const addQuote=(q,seed)=>{
                if (reset.needsQuote && !reset.needsQuote(q.spent)) return []
                const direct=purchase(q,seed)
                return tryPush?[direct,push(direct)].filter(Boolean):[direct]
            }
            if (policy==='study') return addQuote
            const base=policy==='lite'?buy(s,reset,prior,tryPush,undefined,'sheet'):addQuote(quote({}))
            const {simple,extra}=require('./wallet-study.cjs').proposals({
                start:s,model:sheetModel,distribute:t.planHepteractDistribution,add:addQuote},policy==='lite')
            return [...base,...simple,...extra]
        }
        if (policy!=='search' && !shortlist) {
            const hold=purchase(quote({}))
            if (policy==='bank') return [hold]
            rows.push(hold)
            let last=[hold]
            if (tryPush) {
                const pushed=push(hold)
                if (pushed) {rows.push(pushed);last.push(pushed)}
            }
            const chain=[]
            // Timing already ranks the sheet at this payout. Send a hint
            // immediately, even if the player won't wait for full pricing.
            const path=onPath && !reset.speculative && (policy==='hybrid' || (policy==='sheet' && settings.nextFarm))?[]:undefined
            let leading
            const options=sheetOptions(policy,post,settings.cheapFraction)
            const parallelSheet=(adaptive || reset.parallelSheet) && forecast && policy==='sheet'
            function* priceRows() {
                for (const step of sheetOrders(s,sheetModel,options)) {
                    if (step.truncated) {warnings.add('Stopped at 128 purchase rows in one wallet.');break}
                    if (step.need) {
                        for (const run of last) run.nextCost=step.need
                        break
                    }
                    stats.rows++
                    if (step.name==='cheap') stats.bundles++
                    chain.push(step.name)
                    if (path && step.name!=='cheap') path.push({name:step.name,orbs:step.orbs})
                    // Always build the full sheet prefix. Hybrid also uses its
                    // highest-rate row to seed P4x3 orders, even at later prices.
                    if (policy!=='hybrid' && reset.needsQuote && !reset.needsQuote(step.q.spent)) continue
                    const direct=purchase(step.q)
                    direct.actions.at(-1).order=chain.slice()
                    last=[direct]
                    // A push has its real time cost here. The CE used to sort
                    // purchases cannot decide whether to push now or skip it.
                    const comparison=parallelSheet && context(direct.s).score.compare(direct.s,step.name)
                    if (comparison?.current) yield comparison.current
                    const pushed=push(direct)
                    if (pushed) last.push(pushed)
                    rows.push(...last)
                    if (policy==='hybrid' && tryPush) {
                        const gain=Math.max(...last.map(r=>r.rate))
                        if (!leading || gain>leading.gain) leading={gain,q:step.q}
                    }
                    yield comparison?.marginal
                }
                if (path?.length) onPath({stock:wallet.stock,rows:path})
            }
            // Let outstanding C15 results arrive between sheet rows. A
            // missing score is always computed synchronously on demand.
            if (parallelSheet) return (async ()=>{
                for (const comparison of priceRows()) {
                    if (comparison) await comparison
                    else if (prefetch.length) await yieldTurn()
                }
                return rows
            })()
            for (const _ of priceRows()) { /* price synchronously */ }
            const addShards=()=>{
                // Add a paid alternative without displacing any sheet row.
                const next=leading?apply(s,leading.q):s
                const price=sheetModel.quote(next,sheetModel.wallet(next))
                for (const q of shardOrders(price)) {
                    const combined=leading?combineQuotes(leading.q,q):q
                    if (reset.needsQuote && !reset.needsQuote(combined.spent)) continue
                    const direct=purchase(combined,'p4x3')
                    rows.push(direct)
                    const pushed=push(direct)
                    if (pushed) rows.push(pushed)
                }
            }
            if (policy==='hybrid' && tryPush) {
                if (deferShards) deferShards(addShards)
                else addShards()
            }
            return rows
        }
        if (refinePurchase) {
            if (!(wallet.stock>0)) return []
            const evaluate=(q,seed='marginal')=>{
                const key=seeds && JSON.stringify([seed,q.steps,q.spent,q.remaining])
                if (seeds?.has(key)) return seeds.get(key)
                const direct=purchase(q,seed)
                const pushed=push(direct)
                const improve=pushed && pushed.rate>direct.rate
                const row={rate:improve?pushed.rate:direct.rate,pushed:!!improve,
                    runs:pushed?[direct,pushed]:[direct]}
                if (shortlist) seeds.set(key,row)
                return row
            }
            const stop=shortlist?()=>true:undefined
            const screenNoUpgrade=screen && refinePurchase.some(step=>step.upgrade===15)
            const result=optimiseDistribution(wallet,quote,evaluate,screenNoUpgrade
                ? rows=>farBehind(leader?.net,rows.flatMap(row=>row.runs.map(run=>finish(run)?.net)))
                : stop)
            if (result.screened && !shortlist) stats.screened++
            // Score the unmodified example only after the independent search.
            const powderPerOrb=pricesOnly.perOrb(s)
            const example=distributorQuote(wallet,t.planHepteractDistribution,quote,powderPerOrb)
            const describe=r=>describeDistribution(wallet,r,tau)
            const reference=evaluate(example,'community')
            const summary={at:reset.at,stock:wallet.stock,powderPerOrb,probes:result.samples.length,
                hold:describe(result.hold),estimate:describe(result.best),
                community:describe({q:example,...reference})}
            if (!shortlist) allocation=summary
            const runs=result.samples.filter(r=>r.q.steps.length).flatMap(r=>r.runs)
            if (example.steps.length) runs.push(...reference.runs)
            const compareOrbs=(budget,price,forgeSearch,output,prefix)=>{
                let best=forgeSearch.best
                for (const q of orbAlternatives(budget,price,forgeSearch,powderPerOrb,shortlist)) {
                    const row=evaluate(prefix?combineQuotes(prefix,q):q,'orbs')
                    runs.push(...row.runs)
                    if (row.rate>best.rate || row.rate===best.rate && q.spent<best.q.spent)
                        best={q,...row}
                }
                output.includingOrbs=describeDistribution(budget,best,tau)
                if (!shortlist && autoOpen && s.autoOpenHypercubes && s.openHypercubes>0 &&
                    s.highestSingularityCount>=10 && s.challengecompletions[13]>0) {
                    for (const q of blessingAlternatives(budget,price,best.q,powderPerOrb)) {
                        const row=evaluate(prefix?combineQuotes(prefix,q):q,'blessings')
                        runs.push(...row.runs)
                    }
                }
            }
            compareOrbs(wallet,quote,result,summary)
            // Fund the leading upgrade order from scratch. Reusing the
            // original remainder would also debit any other forge purchases.
            const upgrades=refinePurchase.filter(x=>x.upgrade).map(x=>x.upgrade)
            if (upgrades.length && upgrades.every(id=>[15,17,18,19].includes(id))) {
                let prefix
                try {prefix=quote({upgrades,fundAbyss:true})}
                catch(e) {if(unavailable.test(e.message)) return runs; throw e}
                const after=apply(s,prefix)
                const rest=t.readC15Wallet(api,after,t.forgePrice)
                if (rest.stock>=250000 || Object.values(rest.forge).some(f=>f.unlocked && rest.stock>=f.unit)) {
                    const price=manual(t,api,after,rest)
                    const extra=optimiseDistribution(rest,price,
                        q=>evaluate(combineQuotes(prefix,q),'afterUpgrades'),stop)
                    summary.afterUpgrades={upgrades,stock:rest.stock,probes:extra.samples.length,
                        hold:describeDistribution(rest,extra.hold,tau),
                        estimate:describeDistribution(rest,extra.best,tau)}
                    runs.push(...extra.samples.flatMap(r=>r.runs))
                    compareOrbs(rest,price,extra,summary.afterUpgrades,prefix)
                }
            }
            return runs
        }
        const add=(plan,seed)=>{
            let q
            try {q=quote(plan)} catch(e) {if(unavailable.test(e.message)) return; throw e}
            const key=JSON.stringify(q.steps)
            if (seen.has(key)) return
            seen.add(key)
            const row=purchase(q,seed)
            const out=seed?extras:rows
            out.push(row)
            if (seed) stats[seed]++
        }
        const extras=[]
        for (const {name,...plan} of investments(wallet,s,quote)) add(plan)
        // Explore additional starting allocations at each first reset and
        // after a real reset. Do not duplicate the whole search at every node.
        if (settings.seeds!==false && !reset.actions.some(a=>a.action==='buy'||a.action==='push')
            && reset.actions.length<=1 && wallet.stock>0) {
            for (const plan of distributions(wallet,t.planHepteractDistribution)) add(plan,'distribution')
            const required=timed?q=>target(t,api,q.entry,t.readC15Wallet(api,q.entry,t.forgePrice)):()=>0
            for (const plan of greedyPlans(wallet,quote,q=>farmRate(apply(s,q)),tau,required,unavailable))
                add(plan,'greedy')
        }
        // Keep the hold and highest immediate return, plus a C15-oriented
        // allocation even if its benefit is invisible without a push.
        const best=items=>items.reduce((a,b)=>a.rate>=b.rate?a:b)
        const split=rows.filter(r=>r.s.hepteracts.challenge.BAL>s.hepteracts.challenge.BAL)
        const top=best(rows)
        if (tryPush) for (const candidate of new Set([rows[0],top,...(split.length?[best(split)]:[])])) {
            const pushed=push(candidate)
            if (pushed) rows.push(pushed)
        }
        // Dominance is local to this one transition and affects screening
        // only. Keep the unspent branch for the next round.
        const byRate=[...rows].sort((a,b)=>b.rate-a.rate || b.stock-a.stock)
        const keep=new Set([rows[0],top,...rows.filter(r=>r.actions.at(-1)?.action==='push')])
        let stock=-1
        for (const r of byRate) if (r.stock>stock) { keep.add(r);stock=r.stock }
        if (tryPush && extras.length) {
            const c15=extras.filter(r=>r.s.hepteracts.challenge.BAL>s.hepteracts.challenge.BAL)
            if (c15.length) {
                const pushed=push(best(c15))
                if (pushed) extras.push(pushed)
            }
        }
        return [...keep,...extras]
    }
    if (settings.nextFarm) {
        const {nextFarm,incomeReview,boundaries,nextSheetOrder,needsQuote,priceWaits,omegaOutOfReach}=require('./next-farm.cjs')
        const timedFarm=current
        const holding=daily?require('./daily-powder.cjs').dailyHold(timedFarm,daily):timedFarm
        const locked=!initial.forge.abyss.unlocked
        // A low EX10 bar rate can push the stand-alone sheet's direct
        // AOAG wait beyond safe integer seconds. Use the same income
        // fallback as live timing, preserving the real AOAG override.
        const income=locked || !Number.isSafeInteger(direct) || (adaptiveWindow && !timed)
        const deadline=lastDay?input.hsDailySeconds-30:milestone?.wait??(income?horizon:direct)
        // A banked checkpoint can be much sooner than the uninterrupted
        // farm's target. netAt still counts a bank settling on the horizon.
        const grid=costs=>priceWaits(timedFarm,costs,deadline,income?horizon-recovery:undefined)
        const earliest=minimum(timedFarm)
        const compare=!inactive && settings.twoAscensions!==false && checkpoints &&
            income && !daily && !lastDay && !locked && earliest===0
        const investments=compare?new Map():undefined
        // A no-spend visit can be due now or just before a known drop.
        // Never invent a future wallet threshold for an empty order.
        const openingTimes=compare && settings.timingMode!=='purchases'
            ?new Map(deadlines(timedFarm).map(edge=>[edge.wait,{...edge,at:bonus.origin+edge.wait*1000}])):undefined
        const visits=()=>[...(original.visits??[]),...(omega?.visits??[])].map(v=>v.plan)
        const available=initial.stock+payout(timedFarm,earliest)
        const project=wait=>{
            const reset=settle(timedFarm,wait)
            const after=afterReset(timedFarm,reset,wait)
            return {after,ready:{...reset,at:wait+recovery}}
        }
        const baseline=sheetOptions('sheet',post,settings.cheapFraction)
        const firstRow=wait=>nextSheetOrder(sheetOrders(project(wait).after,sheetModel,baseline),initial.stock)
        // A fresh live farm is still building up. For opening alone,
        // let staying reach the same 60 s reference as the reset branch
        // when the level and all completions already match. Keep the
        // actual pending reward and prices for every purchase decision.
        const openingReference=compare && !batch && timedFarm.elapsed<farmSeconds &&
            timedFarm.growth!=null && ordinaryRef.growth===timedFarm.growth
            ?{...timedFarm,rate:Math.max(timedFarm.rate,farmRate(start))}:undefined
        const timingReport=(policy,offerAt,row=firstRow,waits)=>{
            const early=policy==='sheet' && income && (adaptiveWindow || post)
            const first=early?row(earliest):undefined
            const timing=nextFarm(timedFarm,{holding,openingReference,switchLoss:start.singularityChallenges.barDependence.enabled ? input.hsBarLoss : 0,
                goal:post?undefined:locked?null:cost,incomeHorizon:horizon,milestone,
                compareIncome:income,targets,waits:early?grid([first?.need??first?.q?.spent]):waits,
                preview:offerAt??(wait=>preview(wait,'sheet')),mode:settings.timingMode,window:settings.timingWindow,
                firstRow:policy==='sheet' && !early?row:undefined})
            // The outgoing farm is locked. The ordinary search selects the
            // next reset's corruption before any new purchases or C15 push.
            if (timing.best.kind!=='finish') timing.best.level=ordinaryRef.level
            timing.policy=policy
            if (tips?.length && timing.best.kind!=='finish') timing.tips=tips
            if (post && !daily && policy==='hybrid') timing.reviewAfter=incomeReview(timedFarm,timing)
            return {...pricing,timing,stats:{...stats},elapsed:current.elapsed,pending:current.pending,tau,
                warnings:[...warnings,production?`Comparing hepteract production over ${horizon} seconds.`:post?`Comparing net hepteracts over ${horizon} seconds.`:locked?'Abyss locked. Comparing net earnings until the forge unlocks.':
                    'Estimates time to fund Abyss. Recheck PU20 and rune requirements after banking.']}
        }
        const targets=requested==='sheet'?[]:
            boundaries(initial,available).concat(platonicTargets(start,initial.forge.abyss))
        if (!batch && ['lite','hybrid'].includes(requested)) {
            const row=available<cost?firstRow(earliest):undefined
            if (row?.need) targets.push(row.need)
            // The first affordable purchase ignores the following farm's
            // speed penalty. When the next clear incurs it, let the normal
            // comparison with waiting decide before signalling a reset.
            const penalised=start.singularityChallenges.limitedAscensions.enabled &&
                api.createCalculationSnapshot({...start,ascensionCount:start.ascensionCount+1})
                    .calculateLimitedAscensionsDebuff()>1
            // Income previews compare against the hold. A timed sheet
            // preview just takes the first affordable row, ignoring midnight.
            if (onSheet && !penalised && (!daily || income)) {
                // Before pricing the full wait grid, idle farm workers can
                // solve the next Challenge comparison alongside this row.
                // Keep the ordinary order of rows, hints and tie breaks.
                const nextPrice=row?.need??row?.q?.spent
                const nextWait=bonus && nextPrice>current.stock?when(timedFarm,nextPrice):undefined
                const banking=wait=>bonus && wait!==earliest && wait!==nextWait
                // The first reply needs to know whether a free bank beats
                // holding. Price every order at these later bonus windows
                // in the full pass, without blocking on another sheet chain.
                let prepared=bonus?wait=>preview(wait,banking(wait)?'bank':'sheet'):undefined
                if (income && checkpoints && !daily && forecast && parallelism>=4 && available<cost) {
                    const prices=new Map()
                    for (const wait of grid([nextPrice])) {
                        if (banking(wait)) continue
                        const quote=pricePreview(wait,'sheet',true)
                        quote.branches=await quote.branches
                        prices.set(wait,[...preview(wait,'sheet',quote)])
                    }
                    prepared=wait=>prices.get(wait)??preview(wait,banking(wait)?'bank':'sheet')
                }
                const early=timingReport('sheet',prepared,()=>row)
                // A price threshold alone cannot justify a second reset
                // inside the settlement and C10 rebuild window.
                if (!income && requested==='hybrid' && !start.insideSingularityChallenge)
                    early.timing.earliestReturn=recovery+rebuild
                onSheet(early)
            }
        }
        function pricePreview(wait,method,parallelSheet=false) {
            const {after,ready}=project(wait)
            const deadlineWallet=bonus && deadlines(timedFarm).some(edge=>edge.wait===wait)
            ready.needsQuote=spent=>deadlineWallet || needsQuote(timedFarm,wait,spent)
            if (parallelSheet) ready.parallelSheet=true
            return {after,ready,branches:buy(after,ready,null,true,undefined,method)}
        }
        function* preview(wait,method=requested,priced) {
            if (lastDay && wait>=deadline) return
            const {after,ready,branches}=priced??pricePreview(wait,method)
            if (method==='hybrid') branches.push(...buy(after,ready,null,true,undefined,'search'))
            let focused,community
            if (post && method==='hybrid') {
                const mixes=postOrders(after,pricesOnly.wallet(after))
                focused=mixes.focused
                community=mixes.community
                if (mixes.community) branches.push(...buy(after,ready,null,true,undefined,'study')(mixes.community,'community'))
            }
            if (method!=='bank') addVisits(branches)
            if (focused) branches.push(...buy(after,ready,null,true,undefined,'study')(focused,'focused'))
            const bank=ready.stock
            if (production && method==='hybrid' && bank>0) {
                const add=buy(after,ready,null,true,undefined,'study')
                const w=pricesOnly.wallet(after)
                const gross=payout(branches[0],horizon-branches[0].at)
                for (const q of productionOrders(after,w,pricesOnly,gross,{preview:true,community}))
                    branches.push(...add(q,'marginal'))
            }
            for (const branch of daily?branches.map(projectDaily):branches) {
                const order=branch.actions.find(a=>a.action==='buy')
                const offer={delay:branch.at-wait,push:!!branch.exit,spent:order?.spent??0,
                    challenges:branch.actions.find(a=>a.action==='challenges'),
                    steps:order?.steps??[],purchase:order?.seed??order?.order}
                if (income) {
                    const net=valueAtHorizon(branch)
                    if (net==null) continue
                    if (openingTimes && method==='hybrid' && !order && !offer.challenges &&
                        (!wait || openingTimes.has(wait)) && ready.stock>timedFarm.stock) {
                        const key='opening:'+wait+':'+offer.push
                        if (!investments.has(key)) investments.set(key,{run:branch,opening:{
                            ...offer,net,kind:'reset',wait,goal:cost,stock:ready.stock,
                            expectedPayout:ready.actions[0].payout,targetStock:0,requiredPayout:0,
                            bonus:openingTimes.get(wait),reason:offer.push?'C15':'opening'}})
                    }
                    if (investments && method==='hybrid' && offer.spent>timedFarm.stock &&
                        net>(investments.get(wait)?.net??-Infinity) && ready.needsQuote(offer.spent))
                        investments.set(wait,{run:branch,steps:offer.steps,net})
                    if (production) {
                        if (order && order.remaining<reserveFor(bank)) continue
                        // The pending reward belongs to both sides. Only discount
                        // the following farm for a near-tie on spending.
                        const next=payout(branch,horizon-branch.at)
                        const output=ready.actions[0].payout+productionScore(next,offer.spent,bank)
                        yield {...offer,net,output}
                    } else if (delayed) yield {...offer,net,output:delayed(branch,net)}
                    else yield {...offer,net}
                    continue
                }
                const amount=target(t,api,branch.s,t.readC15Wallet(api,branch.s,t.forgePrice))
                // Allow time for C10 to rebuild before crediting a payout.
                // An early crossing can be erased by an expiring event or
                // EX7 overtime. Look within the collectible interval itself.
                const remaining=when({...branch,rebuild:Math.max(rebuild,minimum(branch))},amount)
                yield {...offer,remaining,rebuild,walletWait:when(branch,amount,true)}
            }
        }
        // The sheet can rank future Omega purchases, so it still needs
        // both baseline farms. Only paid orders can lead to new visits.
        // Banking changes cubes, but cannot lower the fixed Abyss bill.
        const checkOmega=!batch && withRevisits && adaptiveWindow && omega && !start.insideSingularityChallenge &&
            !decay && !start.singularityChallenges.oneChallengeCap.enabled
        const waits=!batch && requested!=='sheet' && (income || lastDay || checkOmega || parallelism>1)
            ?grid(targets):undefined
        if (!waits || waits.length) {
            const skipOmega=checkOmega && omegaOutOfReach(timedFarm,waits,
                remainingBill({id:15,level:1},0,initial.forge.abyss,price,t.hepteractUnitsToReach))
            await prepareVisits(skipOmega)
        }
        const reinvestment=require('./reinvestment.cjs')

        const snapshot=ref=>ref && ({base:ref.base,ordinaryRef:ref.ordinaryRef,pushedRef:ref.pushedRef,visits:visitSnapshots(ref)})
        const pricingInput=()=>({settings,original:snapshot(original),omega:snapshot(omega)})
        const collect=(run,wait)=>{
            const reset=settle(run,wait)
            const after=afterReset(run,reset,wait)
            // Price just this bank. Earlier debits are restored for scoring.
            const ready={...reset,actions:reset.actions.slice(-1),at:reset.at+recovery,speculative:true}
            return {after,ready}
        }
        const model={
            goal:run=>target(t,api,run.s,t.readC15Wallet(api,run.s,t.forgePrice),true),
            milestone:milestone && milestoneBill,
            openingReference,
            minimumRebuild:rebuild,
            maxRebuild:require('./rollout-rebuild.cjs').maxRebuild,
            rebuild:run=>require('./rollout-rebuild.cjs').rebuildTime(t,api,run.s,run.level),
            value:valueAtHorizon,
            bank(run,wait) {
                const {after,ready}=collect(run,wait)
                const [hold]=buy(after,ready,null,false,undefined,'bank')
                return {...hold,actions:[...run.actions,...hold.actions]}
            },
            *reinvest(run,wait,includeSheet=false) {
                const {after,ready}=collect(run,wait)
                for (const policy of includeSheet?['search','sheet']:['search']) {
                    for (const next of buy(after,ready,null,true,undefined,policy))
                        yield {...next,actions:[...run.actions,...next.actions]}
                }
            }
        }
        // Use the existing farm pool once the first price grid has drained.
        // Transfer one compact branch. No wallet action crosses back.
        if (batch?.continuation) {
            const {packed,wait}=batch.continuation
            const rows=new Map()
            reinvestment.restoreInvestments(rows,packed,start,bonus,visits())
            const {run}=rows.get(0)
            return reinvestment.priceContinuation(model,run,wait,true).net
        }
        if (batch) {
            const prices=batch.waits.map(wait=>[wait,[...preview(wait)]])
            const packed=investments && reinvestment.packInvestments(investments,start,visits())
            return {prices,packed,stats,warnings:[...warnings]}
        }
        let quoteAt=preview
        if (parallelism>1 && requested!=='sheet') {
            if (waits.length>1) {
                const {priceBatches}=require('./timing-workers.cjs')
                const replies=await priceBatches(waits,parallelism,pricingInput(),preview,forecast.price)
                const prices=new Map()
                for (const reply of replies) {
                    for (const [wait,orders] of reply.prices) prices.set(wait,orders)
                    if (investments && reply.packed)
                        reinvestment.restoreInvestments(investments,reply.packed,start,bonus,visits())
                    for (const [k,v] of Object.entries(reply.stats??{})) stats[k]+=v
                    for (const warning of reply.warnings??[]) warnings.add(warning)
                }
                stats.pricingThreads=replies.length
                quoteAt=wait=>prices.get(wait)
            }
        }
        const report=timingReport(requested,quoteAt,firstRow,waits)
        if (investments?.size && report.timing.best.wait>0) {
            const timing=report.timing
            const immediate=!bonus && reinvestment.compareReinvestment(timing,investments.get(0),model)
            if (bonus && parallelism>1) model.parallel=(run,wait)=>{
                const packed=reinvestment.packInvestments(new Map([[0,{run}]]),start,visits())
                return forecast.price({...pricingInput(),continuation:{packed,wait}})
            }
            const revised=immediate || await reinvestment.compareIntermediate(timing,investments,model)
            if (revised) report.timing=revised
        }
        if (onForecast) {
            // All speculative wallets share the same starting levels and prices.
            let offerings
            const quoteOfferings=()=>{
                // An ant sacrifice just after the reset can fund Platonic
                // levels that are invisible on the outgoing farm. Relax the
                // offering constraint ONLY to generate speculative recipes.
                let ceiling=0
                for (const id of [15,17,18,19]) {
                    for (let level=start.platonicUpgrades[id];;level++) {
                        try {ceiling+=t.manualPlatonicPrice(id,level,t.platonicPrice).offerings}
                        catch (e) {if (unavailable.test(e.message)) break; throw e}
                    }
                }
                return t.parseGameDataDecimal(start.offerings).lt(ceiling)?ceiling:start.offerings
            }
            // Use this farm's payout curve, cube openings and available
            // thresholds. A projected reset is only a source of candidates.
            onForecast({wallet:initial,targets,goal:cost,atBudget:budget=>{
                // A speculative budget increment can exceed the bank cap.
                if (budget>1e300) return
                const wait=when(timedFarm,budget)
                if (!Number.isFinite(wait) && decay) return
                if (!Number.isFinite(wait)) throw Error('Unreachable preparation budget')
                if (lastDay && wait+recovery>=deadline) return
                // A different live bonus set invalidates these references.
                if (bonus && wait+recovery>=bonus.windows[1].at) return
                const {after}=project(wait)
                const entry=original.base.entry
                offerings??=quoteOfferings()
                return {...entry,...effects(after),...timerAt(wait+recovery),ants:start.ants,offerings,
                    ...(inactive?{hsInfrequent:true,hsDailySeconds:input.hsDailySeconds>0
                        ?Math.max(0,input.hsDailySeconds-wait-recovery):undefined}:{}),
                    ...(bonus?{hsBonusClock:{...input.hsBonusClock,origin:bonus.origin+(wait+recovery)*1000,
                        stages:input.hsBonusClock.stages.map(w=>w.at?{...w,at:w.at-wait-recovery}:w)}}:{}),
                    ...(lastDay?{hsLastAscension:input.hsLastAscension,hsDailySeconds:input.hsDailySeconds-wait-recovery}:{}),
                    corruptions:{...entry.corruptions,used:start.corruptions.next??current.level},
                    currentChallenge:{ascension:0,transcension:0,reincarnation:0},
                    ascensionCounter:after.ascensionCounter,ascensionCounterReal:after.ascensionCounterReal,
                    ascensionCounterRealReal:after.ascensionCounterRealReal}
            }})
        }
        return report
    }
    const expand=policy=>(run,reset,wait)=>{
        const after=afterReset(run,reset,wait)
        const tryPush=wait===minimum(run) || (run.initialRun && wait===600)
        return buy(after,{...reset,at:reset.at+recovery},null,tryPush,undefined,policy)
    }
    // Screen delayed investments after one paid reset. Use a copy so
    // ranking a proposal never credits its preview payout to the real path.
    const openingRun=(run,wait)=>{
        const reset=settle(run,wait)
        const s=afterReset(run,reset,wait)
        const {rate,speed}=farmStats(s)
        const credited=earned(bonus,reset.at,recovery)
        return {...reset,s,at:reset.at+recovery,tau,rate,speed,decay,bonus,elapsed:recovery,
            pending:(rate*credited)**tau,counter:credited*speed,awarded:s.ascensionCounterReal,level:reference(s).level,
            growth:reference(s).growth,cleared:false}
    }
    const preview=run=>finish(openingRun(run,minimum(run)))?.loss??Infinity
    const refine=(winner,policy='search')=>{
        const purchase=winner.actions[cleared?1:0]
        const steps=purchase?.action==='buy'?purchase.steps:[]
        if (!cleared) return {starts:buy(start,current,current,true,steps,policy,winner),used:0}
        if (settings.depth===0) return
        const first=winner.actions[0]
        const wait=settings.firstWait??(steps.length && !steps.some(x=>x.upgrade===20)
            ?first.at:minimum(current))
        if (wait>=finish(current)?.limit) return
        const reset=settle(current,wait)
        const starts=buy(afterReset(current,reset,wait),{...reset,at:reset.at+recovery},null,true,steps)
        return {starts,used:1}
    }
    // Once the player has actually reset, the chosen level is locked until
    // a push or another reset. Price the finalists at the level they will play,
    // with the paid balances, opened cubes and actual projected C15 record.
    const recheck=async (run,fixedLevel,reuseGrowth=false,extraC9=0)=>{
        const {s,exit}=run
        const state=exit?{...exit,...effects(s),ascensionCount:exit.ascensionCount,
            currentChallenge:{ascension:0,transcension:0,reincarnation:0},
            ants:{...exit.ants,toggles:start.ants.toggles}}:{...s,ascendShards:rebuilt.ascendShards}
        state.ascendShards=t.shardFloor(api.createCalculationSnapshot(state),state)
        let farm
        // Only a reset can change the active corruption. After a push, let
        // the stronger production compete at higher levels as well.
        const seconds=extraC9?t.SETTLED_FARM_SECONDS+extraC9:farmSeconds
        const result=await t.forecastFarm(api,state,seconds,exit?fixedLevel:run.level,{extraC9,onFarm:x=>{farm=x}})
        const {level}=result
        const gross=referencePayout(farm,result.payout)
        if (!gross || !farm.challengecompletions[10]) return
        const ref={farm,level,clock:clock(farm),counter:farm.ascensionCounter-run.counter}
        // The long sweep already includes the late growth.
        if (extraC9) {
            ref.growth=1
            ref.settledAfter=seconds
        }
        else if (reuseGrowth) ref.growth=run.growth
        else await calibrate(ref,state)
        // The carried clock was earned at the old speed. Keep its exact units.
        const unit=gross**(1/tau)/farm.ascensionCounter
        const rate=unit*ref.counter/seconds
        const checked={...run,level,rebuiltFarm:ref,growth:ref.growth,rate,speed:ref.clock,
            pending:Math.floor((unit*run.counter)**tau)}
        return daily?require('./daily-powder.cjs').dailyRecheck(checked):checked
    }
    // Hold the paid order and outgoing corruption fixed to isolate push time.
    // These matched observations are separate from the long-horizon objective.
    const checkDurations=async (winner,checked)=>{
        const action=winner.actions.find(a=>a.action==='push')
        if (!action) return
        const original=checked.find(r=>r.actions.includes(action))
        const direct=missingDirectFarm(winner,checked,[])
        if (!direct || !original) return
        const trials=[]
        const record=(run,seconds,details)=>{
            trials.push({...details,seconds,level:run.level,record:run.s.challenge15Exponent,
                c9:run.rebuiltFarm.farm.challengecompletions[9],c10:run.rebuiltFarm.farm.challengecompletions[10],
                payout90:incomeAtDeadline(run,90),payout300:incomeAtDeadline(run,300)})
        }
        record(direct,0)
        if (settings.pushPasses) {
            // Only replay the paid finalist. Use its actual gear and a bounded
            // production run rather than the steady-state purchase estimator.
            const paid=challengeCubes(direct.s)
            const standard={passes:3,beforeRetry:1,beforeFinal:post?0:3,finalSacrifice:!post,recovery:3}
            const plans=[standard,{...standard,passes:2}]
            if (!post) plans.push(
                {...standard,finalSacrifice:false},
                ...[.5,2,3].map(beforeRetry=>({...standard,beforeRetry})),
                // Move the sacrifice inside the same six-second finish.
                ...[0,1,5].map(beforeFinal=>({...standard,beforeFinal,recovery:6-beforeFinal})),
                {...standard,beforeFinal:8},
                {...standard,beforeFinal:0},{...standard,beforeFinal:0,passes:2},
                {...standard,beforeFinal:0,recovery:5},{...standard,beforeFinal:0,recovery:5,beforeRetry:0})
            for (const plan of plans) {
                const trial=t.projectC15Passes(api,paid,plan)
                const base=trial.control
                const score=()=>({converged:Number.isFinite(trial.record),record:trial.record,
                    completions:base.hold.challengecompletions})
                const alternative=push(direct,base.seconds,{base,score})
                if (!alternative) continue
                const farm=await recheck(alternative,original.level)
                if (farm) record(farm,base.seconds,{plan,passes:trial.passes})
            }
        }
        if (!settings.pushTimes) return trials
        for (const seconds of [5,10,15,20,25,pushSeconds,60]) {
            if (seconds===pushSeconds) {
                record(original,seconds)
                continue
            }
            const base=t.projectC15Control(api,context(direct.s).base.start,seconds)
            let alternative
            try {
                alternative=push(direct,seconds,{base,score:createScorer(base)})
            } catch (e) {
                if (e.message!=='The control did not converge.') throw e
                warnings.add('Skipped a C15 duration whose projected record did not converge.')
            }
            if (!alternative) continue
            const farm=await recheck(alternative,original.level)
            if (farm) record(farm,seconds)
        }
        return trials
    }
    let studyInputs
    // The order has ended. Compare the actual unspent state with visits,
    // a push, or both, charging the usual time against the same objective.
    // Do not generate any more purchases from this wallet.
    if (settings.followUp) {
        const pool=[current,push(current)].filter(Boolean)
        await addVisits(pool,!!forecast)
        if (!pool.some(run=>finish(run))) return {best:{actions:[]}}
        const result=search(pool,{finish,verify},{depth:0})
        return reportResults([{policy:requested,result}],current,warnings)
    }
    if (adaptive) {
        const {quickFills}=require('./budget-orders.cjs')
        const add=buy(start,current,current,true,undefined,'study')
        // Keep the original ranking and tie order, irrespective of when
        // the independent scores finished.
        const priceWallet=async ()=>{
            const pool=await buy(start,current,current,true,undefined,'sheet')
            const sheetRuns=pool.length
            for (const [q,seed] of orders.quick) pool.push(...add(q,seed))
            if (timed || post)
                for (const q of quickFills(start,sheetModel)) pool.push(...add(q,'fill'))
            const quickRuns=pool.length-sheetRuns
            for (const q of orders.prepared) pool.push(...add(q,'prepared'))
            await addVisits(pool,!!forecast)
            // Preserve all existing visit probes and tie order.
            const full=orders.complete?add(orders.complete,'complete'):[]
            pool.push(...full)
            return {pool,sheetRuns,quickRuns:quickRuns+full.length}
        }
        const [, {pool,sheetRuns,quickRuns}]=await Promise.all([
            Promise.all(latePushes),priceWallet(),Promise.all(prefetch)
        ])
        if (latePushes.length) {
            for (const row of pool) if (row.exit) row.growth=reference(row.s).growth
        }
        if (daily) {
            for (let i=0;i<pool.length;i++) pool[i]=projectDaily(pool[i])
            warnings.add('Counts one daily Orb conversion at local midnight.')
        }
        let result=search(pool,{finish,verify},{depth:0})
        const variants=winner=>{
            const q=reserveQuotes.get(winner.actions[0])
            const alternatives=require('./reserve-orders.cjs').reserveOrders(start,q,powder,post)
            return Array.from(alternatives,quote=>add(quote,'reserve')).flat()
        }
        const focused=orders.focused?add(orders.focused,'focused'):[]
        if (post) {
            // Test the next unlocked level with the actual paid build and
            // C15 score. Keep the existing level and its direct alternative
            // if the neighbour loses. Reuse the shared late-growth estimate
            // to keep this to a single batch of 60-second rebuilds.
            const maxLevel=t.corruptionMaxLevel(start)
            const leaders=postPushLeaders(pool,finish,maxLevel,result.best)
            // Preserve a leading Chronos-heavy mix and its other forge purchases.
            if (keepDigits && !lastDay && powder>0 && !focused.some(run=>finish(run)?.net>result.best.net)) {
                const {marginalOrders}=require('./post-marginal.cjs')
                let best=result.best.net,extra
                for (const q of marginalOrders(start,initial,pricesOnly,result.best.actions.at(-1).payout)) {
                    for (const run of add(q,'marginal')) {
                        const net=finish(run)?.net
                        if (net>best) {best=net;extra=run}
                    }
                }
                if (extra) focused.push(extra)
            }
            for (const run of focused)
                if (run.exit && run.level<maxLevel && finish(run)?.net>result.best.net) leaders.push(run)
            const higher=await Promise.all(leaders.map(run=>recheck(run,run.level+1,true)))
            for (const [i,checked] of higher.entries()) {
                const old=leaders[i]
                if (checked && finish(checked)?.net>finish(old).net) {
                    const rows=focused.includes(old)?focused:pool
                    rows[rows.indexOf(old)]=checked
                }
            }
            if (leaders.length) result=search(pool,{finish,verify},{depth:0})
            result.rebuilt=leaders.length
            if (reserveQuotes && !lastDay) {
                let selected
                try {
                    selected=await require('./post-reserve.cjs').choosePostReserve({
                        pool,result,finish,recheck,variants,start,afterReset,horizon,autoOpen})
                } catch {
                    warnings.add('Kept the original Orb order because the reserve estimate failed.')
                }
                if (selected) {
                    pool.push(selected)
                    result=search([selected],{finish,verify},{depth:0})
                    result.rebuilt=leaders.length
                }
            }
            // Keep the original route through its own reserve decision.
            // A new mix must beat that final net, including the Orb debit.
            for (const run of focused) {
                const value=finish(run)
                if (!(value?.net>result.best.net)) continue
                // A cheaper order can win on a single day but leave a slower farm.
                if (run.actions[0].seed==='marginal' && (result.best.actions[0]?.seed==='focused' ||
                    !(value.actions.at(-1).payout>=result.best.actions.at(-1).payout))) continue
                result=search([run],{finish,verify},{depth:0})
                result.rebuilt=leaders.length
            }
            pool.push(...focused)
        }
        // An observed ordinary sweep remains the control. Only a genuine
        // change of level justifies replacing the estimate for a push.
        if (timed && (start.platonicUpgrades[15] || start.singularityChallenges.oneChallengeCap.enabled) && ordinaryRef.farm===adaptive.observed &&
            pushedRef===ordinaryRef) {
            const candidate=closePush(pool,result.best,finish,pushSeconds)
            if (candidate) {
                const checked=await recheck(candidate)
                if (checked && checked.level>candidate.level && finish(checked)?.seconds<result.best.seconds) {
                    pool[pool.indexOf(candidate)]=checked
                    result=search(pool,{finish,verify},{depth:0})
                }
            }
        }
        adaptive.onProbes?.(probes)
        let winner=pool.find(r=>r.actions.length===result.best.actions.findIndex(a=>a.action==='ascend') &&
            r.actions.every((a,i)=>a===result.best.actions[i]))
        if (!winner) throw Error('Missing adaptive winner')
        // A no-spend push can clear the next level for free if C9 gets
        // enough time to buy U13. Recheck only this recommendation, never
        // use the longer sweep to justify an additional purchase.
        if (post && !daily && !lastDay && !start.hsBonusClock && !start.insideSingularityChallenge &&
            winner.exit && winner.actions.length===1 && winner.actions[0].action==='push' &&
            result.best.net>0 && winner.level<t.corruptionMaxLevel(start)) {
            const higher=await recheck(winner,winner.level+1,false,40)
            const farm=higher?.rebuiltFarm.farm
            const prior=reference(winner.s).farm.challengecompletions
            const runs=(result.rebuilt??0)+1
            if (farm && farm.challengecompletions[9]>=prior[9] && farm.challengecompletions[10]>=prior[10] &&
                finish(higher)?.net>result.best.net*1.001) {
                winner={...higher,actions:[{...winner.actions[0],longC9:true}]}
                result=search([winner],{finish,verify},{depth:0})
            }
            result.rebuilt=runs
        }
        if (production && initial.stock>0) {
            const base=winner.actions.find(a=>a.action==='buy')
            const gross=result.best.actions.at(-1).payout
            function* extra() {
                const price=winner.exit?add:buy(start,current,current,false,undefined,'study')
                for (const q of productionOrders(start,initial,pricesOnly,gross,{base,community:orders.community}))
                    yield* price(q,'marginal')
            }
            const choice=productionWinner(winner,pool,finish,initial.stock,extra())
            if (choice!==winner) {
                winner=choice
                const rebuilt=result.rebuilt
                result=search([winner],{finish,verify},{depth:0})
                result.rebuilt=rebuilt
            }
        }
        // Compare only the Orb part of the winning order. Keep the push
        // decision fixed now. A later push is optional and pays its full
        // time cost in the comparison, never in the executable order.
        if (reserveQuotes && !lastDay && !post && winner.actions[0]?.action==='buy' && !winner.rebuiltFarm && !winner.s.hsVisit) {
            const reinvest=opening=>{
                const {s}=opening
                const wallet=pricesOnly.wallet(s)
                if (wallet.stock>=pricesOnly.goal(s,wallet)) return []
                const q=communityOrder(s,wallet)
                return q?buy(s,opening,null,true,undefined,'study')(q,'continuation'):[]
            }
            // A large order can bring AOAG inside the comparison window.
            // Do not credit another day's income past that finish.
            const goal=pricesOnly.goal(winner.s,pricesOnly.wallet(winner.s))
            const reaches=Number.isFinite(goal) && winner.at+when(winner,goal,true)+recovery<=horizon
            const selected=require('./reserve-orders.cjs').choosePreReserve({
                winner,variants,finish:run=>evaluateFinish(run,timed || reaches),openingRun,push,recovery,pushSeconds,
                singleBank:inactive,reinvest})
            if (selected) {
                winner=selected
                result=search([selected],{finish,verify},{depth:0})
            }
        }
        if (timed && !lastDay && !inactive && winner.exit) {
            const direct=require('./optional-investment.cjs').withoutPush(winner,pool,{
                finish,verify,model:pricesOnly,openingRun,farmStats,recovery,rebuild,pushSeconds})
            if (direct) {
                winner=direct
                result=search([direct],{finish,verify},{depth:0})
            }
        }
        if (!post && !decay && !milestone && !lastDay && winner.exit && winner.s.hsVisit &&
            (timed || missingCube(trial?.blocked))) {
            const {afterVisits,visitOpportunity}=require('./optional-investment.cjs')
            const control={price:()=>t.manualPlatonicPrice(20,0,t.platonicPrice),project:evaluateFinish,verify}
            const direct=!timed && afterVisits(winner,pool,control)
            const option=direct?{visit:direct,direct:true}:await visitOpportunity(winner,pool,{
                ...control,singleBank:inactive,model:sheetModel,openingRun,communityOrder,farmStats,recovery,pushSeconds,recheck,
                cubeShare:(...args)=>api.goldenQuark.actualGQUpgradeTotalLevels('cookies4')>0?t.cubeWindowShare(...args):0})
            if (option) {
                if (option.direct) timed=true
                winner=option.visit
                result=search([winner],{finish,verify},{depth:0})
            }
        }
        if (adaptive.audit) adaptive.audit(async ()=>{
            const checked=await recheck(winner)
            const actual=checked && verify(finish(checked))
            if (!actual) throw Error('Adaptive decision failed the full rebuild')
            return {seconds:actual.seconds,net:actual.net,level:checked.level,
                ...(production?{output:actual.actions.at(-1).payout}:{})}
        })
        warnings.add('Uses approximate farming estimates. Recheck the actual payment resources before spending.')
        const out=await reportResults([{policy:'adaptive',result}],pool[0],warnings)
        const quick=quickRuns+focused.length
        return {...out,approximate:true,menu:{sheet:sheetRuns,quick,prepared:pool.length-sheetRuns-quick}}
    }
    const candidates=[]
    let checkedHold
    for (const method of requested==='compare'?methods:[requested]) {
        const before={...stats}
        const refineWallet=(method==='search' || method==='hybrid') && settings.seeds!==false && settings.marginal!==false
        let addShards
        const roots=cleared?[current]:buy(start,current,current,true,undefined,method,undefined,
            onSheet?fn=>{addShards=fn}:undefined)
        if (!cleared) addVisits(roots)
        let rebuild=recheck
        if (onSheet) {
            // These exact objects remain in the hybrid pool. Cache by run
            // identity, including failed rebuilds, only for this one wallet.
            const rebuiltRuns=new Map()
            rebuild=run=>{
                if (!rebuiltRuns.has(run)) rebuiltRuns.set(run,recheck(run))
                return rebuiltRuns.get(run)
            }
            const early=await rebuildWallet(roots,{finish,verify,recheck:rebuild,parallel:!!forecast,optional:true})
            if (early) {
                const {checked,result}=early
                result.rebuilt=checked.length
                result.compared=roots.filter(run=>Number.isFinite(finish(run)?.loss)).length
                const hold=checked.find(r=>!r.actions.length)
                onSheet(await reportResults([{policy:'sheet',result}],hold,new Set(warnings)))
            }
            const sheet=roots.slice()
            addShards()
            if (onShortlist && early && refineWallet) {
                const quick=roots.concat(refine(early.result.best,'shortlist').starts)
                const pass=await rebuildWallet(quick,{finish,verify,recheck:rebuild,sheet,parallel:!!forecast})
                if (pass.result.best.loss<early.result.best.loss) {
                    const {checked,result}=pass
                    result.rebuilt=checked.length
                    const hold=checked.find(r=>!r.actions.length)
                    onShortlist(await reportResults([{policy:'shortlist',result}],hold,new Set(warnings)))
                }
            }
        }
        const reprice=!cleared && settings.depth===0 && settings.rebuild!==false
        const pool=reprice?roots.slice():[]
        let result=search(roots,{finish,thresholds,expand:expand(method),verify,preview,
            refine:refineWallet?winner=>{
                const branch=refine(winner)
                if (reprice && branch) pool.push(...branch.starts)
                return branch
            }:undefined},settings)
        if (reprice) {
            const sheet=method==='hybrid' && !post?roots.filter(r=>!r.actions[0]?.seed):[]
            const {checked,result:exact}=await rebuildWallet(pool,{finish,verify,recheck:rebuild,sheet,screen,parallel:!!forecast})
            checkedHold=checked.find(r=>!r.actions.length)??checkedHold
            const screened=result.compared
            result=exact
            if (project) {
                // settle() appends an ascension without copying earlier actions.
                // Match the exact checked prefix, including the empty hold.
                const end=result.best.actions.findIndex(a=>a.action==='ascend')
                const run=checked.find(r=>r.actions.length===end &&
                    r.actions.every((a,i)=>a===result.best.actions[i]))
                if (!run) throw Error('Missing checked sheet wallet')
                const direct=run.exit?roots.find(r=>!r.exit && r.actions.length===end-1 &&
                    r.actions.every((a,i)=>a===run.actions[i])):run
                if (!direct) throw Error('Missing pre-push purchase state')
                return project({run,direct,afterReset,sheetModel,t,api,recheck})
            }
            if (settings.study) studyInputs={hybrid:pool,sheet,prior:checked}
            if (settings.pushTimes || settings.pushPasses) result.pushTimes=await checkDurations(result.best,checked)
            result.compared=screened
            result.rebuilt=checked.length
        }
        const counts=Object.fromEntries(Object.keys(stats).map(k=>[k,stats[k]-before[k]]))
        candidates.push({policy:method,result,counts})
    }
    return reportResults(candidates,checkedHold,warnings)

    async function reportResults(candidates,checkedHold,warnings) {
        const {policy,result}=candidates.reduce((a,b)=>a.result.best.loss<=b.result.best.loss?a:b)
        const baseline=verify(finish(checkedHold??current))
        const describe=r=>{
            if (!r) return
            const {limit,loss,...rest}=r
            let held=initial.stock
            const actions=rest.actions.map((a,i)=>{
                if (a.action==='buy') held=a.remaining
                // The following farm may have been rechecked at another
                // level. Announce that level on the push that enables it.
                if (a.action==='push') return {...a,afterPushLevel:rest.actions.slice(i+1).find(x=>x.action==='ascend')?.level}
                if (a.action!=='ascend') return a
                const next=rest.actions.slice(i+1).find(x=>x.action==='ascend')
                if (!next && !timed) return {...a,action:'value pending payout'}
                const purchase=rest.actions[i+1]
                const requiredPayout=purchase?.action==='buy'?Math.max(0,purchase.spent-held):undefined
                held=a.stock
                return {...a,nextLevel:next?.level,requiredPayout}
            })
            const first=actions.find(a=>a.action==='ascend')
            const improvement=production && baseline
                ? actions.at(-1).payout-baseline.actions.at(-1).payout
                : baseline?baseline.loss-loss:undefined
            return {...rest,actions,nextAscension:first?.at??null,improvement}
        }
        if (start.maxPlatToggle && result.best.actions.some(a=>a.steps?.some(step=>step.upgrade)))
            warnings.add('Turn off Buy Max for Platonic upgrades. The quoted steps buy one level each.')
        if (result.pushTimes) warnings.add('Push durations are an experiment. Short pushes can overestimate the record.')
        if (screen) warnings.add('Screening can skip further optimisation of much weaker spending plans without Omega.')
        if (!daily && (allocation || policy==='shortlist')) warnings.add('Only immediate Powder is credited. No daily conversion or Quark income is projected.')
        warnings.add(result.best.projectedFarm?.settledAfter
            ? 'The higher corruption assumes up to 60 s on the final C9 attempt in a 259 s rebuild.'
            : 'Uses Platonic Tau and matched 60–219 s rebuilds. Later non-timer factors are held fixed. Similar runs reuse challenge and corruption estimates.')
        warnings.add('Assumes offerings and obtainium recover to the quoted budget after 5 s.')
        if (challengeRefs.size) warnings.add('Challenge targets assume active C10 attempts. Recheck after each visit.')
        const report=({ordinaryRef,pushedRef,projection})=>{
            const farm=ref=>({level:ref.level,completions:ref.farm.challengecompletions.slice(1,11)})
            return {ordinary:farm(ordinaryRef),afterPush:farm(pushedRef),record:projection.record}
        }
        const mainStats={...stats}
        const study=studyInputs && await require('./wallet-study.cjs').studyWallet({
            ...studyInputs,start,model:sheetModel,distribute:t.planHepteractDistribution,
            add:buy(start,current,current,true,undefined,'study'),finish,verify,recheck,describe})
        return {...pricing,policy,study,milestone,objective:timed?'AOAG':production?'hepteract production':'net hepteracts',horizon:timed?undefined:horizon,
            timingRule:'Check the required payout before resetting. Requote purchases with the actual wallet.',
            antPolicy:start.ants.toggles.autoSacrificeEnabled?'restore saved automation after C15':'manual early sacrifices',
            best:describe(result.best),later:describe(result.later),fewer:describe(result.fewer),hold:describe(baseline),
            duration:{tau,ordinaryGrowth:ordinaryRef.growth,pushedGrowth:pushedRef.growth},
            references:{initial:report(original),omega:omega && report(omega)},
            allocation,pushTimes:result.pushTimes,gapToBest:result.comparisons,
            policies:requested==='compare'?Object.fromEntries(candidates.map(({policy,result:r,counts})=>[policy,
                {best:describe(r.best),gap:r.best.loss-result.best.loss,stats:{...counts,compared:r.compared}}])):undefined,
            stats:{...mainStats,rebuilt:result.rebuilt,compared:candidates.reduce((a,b)=>a+b.result.compared,0)},warnings:[...warnings]}
    }

}
module.exports={planAscensions,projectSheetTurn,withWalletPlanner,target,buyRune,lockedFarm,fundedWallet,closePush,repriceFarmRate}
const option=key=>process.argv.find(x=>x.startsWith('--'+key+'='))?.split('=')[1]
if (require.main===module) planAscensions(readPlayer(process.argv[2]),{
    firstWait:option('first-wait')===undefined?undefined:Number(option('first-wait')),
    pushTimes:process.argv.includes('--push-times'),pushPasses:process.argv.includes('--push-passes'),
    study:process.argv.includes('--study'),oneWallet:process.argv.includes('--one-wallet'),screen:process.argv.includes('--screen'),
    walletWorkers:option('wallet-workers')===undefined?undefined:Number(option('wallet-workers')),
    timingWorkers:option('timing-workers')===undefined?undefined:Number(option('timing-workers')),
    spendingLoadout:option('spending-save')?require('./spending-loadout.cjs').captureSpendingLoadout(readPlayer(option('spending-save'))):undefined,
    policy:option('policy'),timingMode:option('timing-mode'),nextFarm:process.argv.includes('--next-farm'),
    manualAnts:process.argv.includes('--manual-ants'),seeds:!process.argv.includes('--baseline'),
    marginal:!process.argv.includes('--no-marginal'),open:!process.argv.includes('--no-opening')
}).then(result=>{
    console.log(JSON.stringify(result,null,2))
    process.exit()
}).catch(e=>{console.error(e);process.exit(1)})
