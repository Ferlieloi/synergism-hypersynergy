# Hepteract optimiser handoff · 21 December 2026

Start on `codex/hepteract-optimiser-handoff` in Ferlieloi/synergism-hypersynergy. The base is Live master `c785ae5` (package 2.15.2a). Compare with current Live before editing and preserve the branch changes. Nothing was released. The developer requested a checkpoint push only. Future commits, merges and releases need separate instructions. Keep the release bundle untouched.

Read [the design and player strategies](hepteract-optimiser.md), [C15 and farm measurements](prototype/README.md), [the controlled corruption study](corr-iteration/README.md), [the mod predictor rules](../../../docs/features/corruption-predictor.md) and [the offline harness guide](../../harness/README.md). This handoff supersedes older “where to resume” notes. The original workspace had two nested Live checkouts plus ignored research scripts. This branch consolidates the C15 harness changes and predictor changes into a single checkout. The experiment files here run directly from Git. No other worktree is required. Input paths now refer to this checkout. The [Forge adviser](../../../docs/features/hepteract-distributor.md#pre-aoag-optimiser) now bundles the adaptive planner and simulator from this directory. The offline comparison scripts still run in Node, independently of Heater.

## Standalone sheet simulation

[Sheet rollout](sheet-rollout.cjs) is an offline reference for evaluating future decisions. Start from the first **unspent wallet immediately after a reward ascension**, with C10 at zero, outside C15 and Exalts, before AOAG. Supply the worker snapshot as JSON, either the player object or a message containing it in `s`. Preserve the exact large decimals, `hsPlannerContext`, `hsAutoCraft` and `hsAssumePlatonicMaterials` from the worker. A saved game taken in the middle of a farm does not represent that decision.

```sh
node scripts/experiments/hepteract/sheet-rollout.cjs WALLET.json
node scripts/experiments/hepteract/sheet-rollout.cjs WALLET.json --checkpoints
node scripts/experiments/hepteract/sheet-rollout.cjs WALLET.json --periods=45,120,75,180,60,90,150,30 --repeat --scheduled-only
node scripts/experiments/hepteract/sheet-rollout.cjs WALLET.json --periods=120,300,600,1200,2400,4800,9600,19200,38400 --reset-at-omega
node scripts/experiments/hepteract/prototype/test-sheet-rollout.cjs
```

By default the next sheet purchase or AOAG sets the payout target. A period is the desired age of the run in game seconds, subject to a challenge rebuild. A schedule repeats its last period unless `--repeat` cycles the list. The Omega option restarts the schedule on buying Omega. Early AOAG funding ends a scheduled wait unless `--scheduled-only` is set.

The simulator runs the existing sheet selection on each new wallet. It charges four seconds per order plus 0.2 per Platonic level, plays the selected C15 visits for 30 seconds, projects rebuilding and credits a single payout. It estimates the growth of tesseract buildings and constant upgrades, and models talisman recovery during the selected push. Clocks, challenge sweeps, expected cube openings, shard growth, subsequent resources and available offerings are approximations. It does not import later observations, reload a browser or spend real currency.

The output includes the purchase steps, C15 choices, rebuild and wait times, corruption and wallets. `ms` is computation time. `seconds` is elapsed game time through the last simulated action. Only treat it as an AOAG time when `complete` is true. `pu20Seconds` tracks the prerequisite separately. If offerings still fall short after the final order, the simulation ends there. It does not force an extra C15 visit. Use `simulateSheet(initial,options)` with a shared Node runtime to compare snapshots. This reference is too expensive for interactive candidate ranking.

For ordinary runs, the optional `onCheckpoints(rows, order, targets)` callback compares funding times independently of the simulated check-in schedule. Each row gives seconds from the current wallet through settlement, any selected push and the uninterrupted farm needed to afford one target. No intermediate purchases are assumed. The common targets use the unspent wallet. Within each major upgrade line, look for a doubling beyond the level already affordable, or the final level if less improvement remains. Compare only matching targets on identical starting states. A funded PU20 can still need rune offerings. These diagnostics leave the live horizon and the simulated buying policy unchanged.

### Incremental checkpoint horizon

The hybrid policy uses incremental checkpoints for ordinary pre-AOAG runs. Exalts, the sheet control and explicit fixed horizons keep their existing rules. For a comparison with the previous horizon, pass `checkpointHorizon:false` to `planAscensions` in Node or set `HS_CHECKPOINT_HORIZON=0` for a development build. Restart a running watcher after changing the variable. The worker and its nested jobs share the build setting. Release builds always use incremental checkpoints for eligible runs.

Both the timing preview and the banked search use the [checkpoint calculation](rollout-checkpoints.cjs). At preview time, apply the projected reset and expected openings once. Use held plus collectible hepteracts for the comparison, a fresh farm clock and the rebuilt rate. For the actual order, use the observed wallet. In each eligible Platonic line, measure the next doubling from the level affordable now. If the remaining gain is smaller and positive, consider the final level. Pick the cheaper reachable target. Estimate the unfunded gap at the faster rate from buying the affordable levels, then apply the same break-even factor as the default planner. The preview includes settlement time. Only the untouched farm determines when the player can actually collect the target. Re-evaluate after a reset.

This estimates a useful comparison window. It does not simulate all subsequent purchases, prescribe the upgrade line or predict the next player check-in.

### Hepteract reserves

For the experimental pre-AOAG comparison, set `HS_RESERVE_CANDIDATES=1` for a development build, or pass `reserveCandidates:true` to an adaptive hybrid wallet in Node. This switch is independent of the checkpoint horizon. It refines the actual order on ordinary reward resets. The switch has no effect after AOAG. Both reserve paths skip sheet-only comparisons, timing previews and Exalts.

[Reserve orders](reserve-orders.cjs) preserve the winning forge and Platonic quantities. Cookie 13 rewards the number of digits held when ordinary cubes are earned. With eligible openings, compare leaving the largest attainable power of ten from the Orb budget and change, the next two smaller powers, and the bottom of the current held decade. Reprice whole Orbs and their immediate Powder. Leave a small rounding margin on huge wallets. Always keep the unmodified order available.

Before AOAG, trim Orbs only to gain a digit. Compare the same immediate push choice and corruption. Price a common check-in up to 60 seconds later. Each alternative can also keep farming, open without investment or reinvest via a distributor order. Charge the full time of any extra C15 visit. When the initial purchase brings AOAG within the comparison window, use remaining time to AOAG. Only the first order can execute.

[After AOAG](post-reserve.cjs), use only the winning paid order and current income window. A higher paid corruption needs matching rebuilds. Preserve reliable digits and require a net gain above 0.2% of projected gross to spend more. When the original order leaves only rounding dust, a tie may keep some change if the current projected payout would increase total ordinary cube blessings by at least 25%. Limit a tie to 0.01% of net and a tenth of the lead over the best hold, including a possible C15 push. Prefer the smallest change within that single band. No future order or push earns credit.

The banked post-AOAG wallet also tests complete community fills at double the usual Orb share when the original 3% proposal exhausts the stock. This can avoid an expensive partial expansion even if a timing preview is unavailable. Append it after challenge visit probes and preserve the original higher-corruption comparisons. Only a leading complete-fill push adds a rebuild.

## What is already working

- The mod's [corruption search](../../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search.ts) uses Method B. From the best detailed candidate it checks higher levels while they improve, respecting the bound and maximum. Starting at corruption 0 on S291 the old search chose 55. The new one chose the native winner 63. Keep both page and quickbar paths. Do not silently change a player's settings.
- High corruption overestimation was traced to spending crumbs after the game would have sacrificed them, and carrying talisman materials and Constant Upgrade 9 credit across resets. The shared growth model now models that ordering, resets, potions and replenishment. On the controlled 219 s S291 run at 64 the predicted payout relative to 63 changed from 74.62% to 28.92%, matching the game. Level 65 paid zero. Details and limits are in the linked studies.
- The [fast C15 prototype](prototype/hs-c15-settled.ts) uses a [projected no-buy push](prototype/hs-c15-control.ts) from an ordinary player snapshot. The default recommendation needs no game host, imported player, native control or observed farm completions. Distinguish the visit score from the credited record. C1–10 loops and warm-up sacrifices precede long score sacrifices pre-AOAG. No score sacrifices post-AOAG. AOAG is never bought inside C15. Judge purchase rankings and lost income, especially around cutoffs. The suggested 2% score error was a rough guide.
- [Manual purchases](prototype/hs-c15-forges.ts) cover the seven non-Quark forges, expansion costs, secondary resources and ordered Platonic steps including Abyss funding. Prior checks matched 43 manual sequences on 10 saves. The [runner](estimate-fast-c15.cjs) now uses [active income](prototype/hs-c15-income.ts). It rebuilds an ordinary farm and selects a corruption level per finalist. Use --fixed for the older passive reference. PU15 and PU20 transitions require special verification. Earlier post-AOAG controls mostly favoured holding.
- The experiment builds via [test-c15-production.cjs](prototype/test-c15-production.cjs) and [read-overlay.cjs](prototype/read-overlay.cjs). The overlay combines the real prediction loop with experimental files, including its own production and prediction-model variants. The shared predictor accepts custom visit lengths and tick intervals directly. Default corruption searches use their usual schedule. The native harness and a few research probes also insert hooks using exact source text.

## Current status and next work

The mod's page and quickbar now show conditional ant-timer advice. Both use the saved policy for ranking. Auto off models two early manual attempts. See [the predictor rules](../../../docs/features/corruption-predictor.md). The snapshot purchase comparison works even with a zero passive payout. See [active income](prototype/README.md#active-income) for the calculation and its limits.

1. Keep S250 as a regression for purchases that change the best level. Look for practical examples before AOAG is affordable, including cases with lower C10 but better total payout. Compare neighbours from identical protected starting states. Quantify lost income from shortlisting. Avoid running a full search per cheap first-pass candidate.
2. Check residual differences on incomplete C9 and C10, automatic research recovery and small purchase gains. Keep the 60 s controls at 135 and 136 as regression cases. Missing generated coin buildings could block U13 and U14 at these levels. Check other starting levels and durations.
3. Validate [multi-ascension timing](#ascension-timing) near purchase thresholds. Improve the post-push rate, model secondary recovery and investigate horizon sensitivity before adding an advisory UI.
4. The final goal before AOAG is shortest real time to acquire the rune. After AOAG maximise long-term hepteract production. C15 is instrumental. Include waiting, holding, no push, partial fills, saving for thresholds, manual upgrades and loadout swaps. Recommend the next ascension time passively, at least 60 seconds total except the final AOAG reset. Recompute on actual ascension. Use event-based refreshes and optional alerts. Exalts come later. See the design for details on Omega, P4x2–4, Hyperflux, reserves and orbs.

## Ascension timing

### Adaptive timing and actual wallet pricing

Two bounded comparisons affect live hybrid advice. [Daily Powder](daily-powder.cjs) prices one known conversion, including the Orbs already held. [Late investments](optional-investment.cjs) compares the cost of a C15 push with reinvesting before the final reset. Both operate on forecasts. Only the current wallet can produce a payable order. The [Distributor rules](../../../docs/features/hepteract-distributor.md) specify eligibility and reset permissions. The independent sheet and fixed-window studies retain their original immediate-Powder assumptions.

[adaptive-planner.cjs](adaptive-planner.cjs) is an advisory Node experiment for pre-AOAG runs in ordinary singularities and EX1–EX10. The mod uses manual advice only in EX7. No UI, game listeners or purchases are installed. One caller owns the session and supplies immutable copies of the game data.

```js
const {createAdaptivePlanner}=require('./adaptive-planner.cjs')
const planner=createAdaptivePlanner({onUpdate:showPreview,onError:reportError})
// During a cleared farm, supply the unrounded payout excluding held stock.
const status=planner.observe(farmingSnapshot,pending,loadoutRevision)
// Once after a real reset, with the exact stock and recovered resources.
const result=await planner.settle(newWallet,loadoutRevision)
planner.cancel()
```

- Timing events include a one-shot bell and updated timing. Budget events give an estimated target for the specified stock. A new recommendation after a missed target may advise waiting again. A C10 clear can be banked immediately. Reprice every manual payout. Reaching the final Abyss budget takes priority.
- The worker compares present and prospective budgets. It refreshes timing at 15% growth by default or an earlier known forge, sheet (including its Orb cost) or Platonic threshold. While busy it retains only the latest observation. The session keeps up to six completed budgets. The projected inventory includes expected openings. To explore upgrades that an ant sacrifice might unlock, only the speculative search can assume enough offerings for the remaining PU15/17/18/19 levels. Its steps cannot be executed as a quote.
- As soon as a projected budget has a sheet sequence, keep its row names and Orb counts separately from the finished orders. At reset, use the nearest sequence within a factor of 1.35 to predict which C15 calculations to run in parallel. Price each step again from the real wallet. Recompute the sheet ranking in full and use a speculative score only for a matching request within that same reset and Omega state. A missed prediction adds work but cannot add a candidate or change tie priority. With compatible farm estimates, sequences of eight rows or fewer stay on one thread to avoid worker startup.
- The wallet workers reuse the simulator bundle. Send each C15 control once per worker per wallet and discard it on a wallet change. Start the 60 s and 219 s rebuilds together at a locked corruption. A free search first determines its level at 60 s. Run the opening C15 push in parallel and let the coordinator help with predicted scores until the farms are ready.
- In the browser the adviser owns the farm workers. A disposable coordinator gets new MessagePorts for its farm batches. A real reset can terminate the timing coordinator immediately and reconnect the existing workers without accepting old replies. Close ports on release and expire idle workers after 60 seconds. Keep Node's worker transport independent. Discard even the row hints on a price change because the resulting C15 requests can differ all the way down the sequence. Recompute quotes at actual prices, and share the queue with the repriced wallet candidates. Candidates still enter the ranking in their original order.
- Price each sheet row in order. With no matching forecast, calculate the next marginal Challenge quote alongside the paid prefix. For PU17 and PU19, workers can also test one more level because consecutive purchases are common. These calculations only supply scores under the normal lookup key. A missing result gets a normal solve and the final ranking waits for late farm growth.
- On settlement, take the nearest budgets on either side within a factor of 1.35. Rebuild the upgrade orders with the real materials, truncate unpaid prefixes and compare absolute and scaled fills, Orb alternatives, P4x3 deferral, extra levels, saving and solo purchases. Future challenge rebuilds are approximations. The actual C15 calculation starts from the new snapshot. The result is marked `approximate`. An early reset can use the last compatible farm when no nearby budget has finished. Every fast decision includes the improved sheet prefixes, holding, Quick's mixed orders, solo purchases, and near the rune, fill thresholds with and without Orbs. Prepared orders compete alongside these choices. `menu` counts the sheet, Quick and prepared alternatives, including their push variants. The full standalone sheet also rechecks finalists, so the common menu alone cannot guarantee the same finish time. All paths check an already payable AOAG first.
- The result's `preparation` field identifies `budget`, `farm`, `fresh`, `funded` or `blocked`. For the first three, use the immediate action as a recommendation. `fresh` means no compatible farm or nearby budget was available. `budget` means a nearby budget was considered. Check the winning purchase's `seed` for `prepared` to tell whether a repriced order won. Treat the displayed net income, remaining time and later actions as rough ranking estimates. They do not include a fresh challenge simulation for the chosen order. In particular a farm from before Omega can undervalue purchases that change challenge caps. A daily warp that spends less than 0.1% of Powder can preserve the candidate list. Pricing always uses the new balance.
- Pass a different revision for an external loadout or settings change, and cancel on imports or leaving the planner. Starting a new settlement cancels its predecessor. Discard a result when cancelled or if purchases or loadouts have changed. Check volatile offerings and obtainium at payment time. A settlement never adds a previous pending payout.
- Run `node scripts/experiments/hepteract/prototype/test-adaptive.cjs` for the budget and requoting checks. For a real farm and its post-reset wallet, run `node scripts/experiments/hepteract/prototype/check-adaptive.cjs CAPTURE.json`. The capture format is described at the top of the script. The destination corruption may differ from the outgoing or intended level. It prepares the earliest budget before reading the banked stock for selection. It measures the fallback, compatible prepared quote and full Hybrid reference on the same wallet. When a sequence is available it compares the complete decision against the same search without speculative scoring. The extra audit rebuilds the chosen order and is timed separately from interactive pricing.

#### Protect the final purchase

Once held stock can fund Abyss, check both PU20 and the rune. `funded` means both are payable immediately. If other materials are missing, `blocked` gives the reason, the order is empty and the result has no finish time. Keep the reserve and check again when resources recover. A cleared-farm preview in either state has no reset target. In particular, opening every cube can leave a player unable to craft Abyss despite having enough hepteracts.

#### Corruption after a reset

The current ascension is locked to the actual wallet's `corruptions.used`. Changing the intended next level keeps the purchase recipes. Each finished budget records its projected destination, even if the player changes it mid-calculation. When the destination differs from the actual level, reuse the recipes with current prices and discard that budget's ordinary and post-C15 farm estimates. A corruption change can affect challenge completions and ascension count gains as well as the direct reward multiplier. For direct purchases and holding, use a matching prepared farm or the last compatible clear. If neither matches the level and Omega state, rebuild at the locked level. Only a separate push may use the prepared post-C15 reference. A push action and its budget preview carry `afterPushLevel`. The time estimate assumes the player actually switches to that corruption. The next observed clear supersedes the projection.

#### Separate spending prices

The default is to keep the current loadout. For ordinary pre-AOAG planning an explicit second snapshot can supply the prices for manual crafting and Abyss-funded Platonic upgrades. Capture it with the intended Ambrosia loadout equipped. Use the same player's current singularity. Saved slot numbers and unsatisfied requests for upgrade levels are not active investments.

```js
const {captureSpendingLoadout}=require('./spending-loadout.cjs')
const spendingLoadout=captureSpendingLoadout(equippedSpendingSnapshot)
const planner=createAdaptivePlanner({spendingLoadout,onUpdate:showPreview})
```

Pass `spendingLoadout` to `planAscensions` with `oneWallet` or `nextFarm`, or use `--spending-save=FILE` for the CLI. Keep the primary snapshots in the farming loadout. The simulator carries over only the captured Ambrosia investments for the two price multipliers. It uses the actual wallet's resources and the farming loadout for production, C15, Orbs and redeeming the rune. `checkResources` compares the quoted multipliers with the equipped prices before checking volatile resources. A mismatch returns `spending loadout`. Recreate the session if the intended spending loadout changes.

This is conditional manual advice. The prototype does not equip a loadout, select the best loadout, validate every prerequisite of a stored slot, or charge time for switching. Check the real price and inventory before applying a recommendation. Ordinary singularities use the levels of `ambrosiaSingReduction1`. The separate `ambrosiaSingReduction2` upgrade applies inside Exalts.

### Sheet first, then background refinement

The Node experiment in [progressive-planner.cjs](progressive-planner.cjs) publishes an actionable sheet recommendation first. It continues the Hybrid search off the caller's thread. It never makes a purchase. Run either command with an ordinary pre-AOAG snapshot. The first takes an actual wallet after ascension, the second a cleared farm.

```sh
node scripts/experiments/hepteract/progressive-planner.cjs PLAYER_FILE_OR_ID
node scripts/experiments/hepteract/progressive-planner.cjs PLAYER_FILE_OR_ID --next-farm --timing-mode=purchases
```

Each output line is a decision with `stage`, `result` and wall time `elapsedMs`. All stages share the same initial wallet, farm projections and C15 controls. A wallet result includes the order, push decision and projected corruption. A timing result supplies a payout target. Wait for the first line only if the player needs to act immediately. An already funded wallet can finish directly at `funded`. An unpayable sheet route is skipped.

```js
const {createProgressivePlanner} = require('./progressive-planner.cjs')
const planner = createProgressivePlanner({readFarm})
const final = await planner.run(snapshot, {nextFarm: false}, (update, accept) => {
    showDecision(update.result, accept)
})
```

- Use one planner per panel. Start `run` without blocking the display. Each call snapshots the input and supersedes its predecessor. Call the update's `accept()` when the player chooses it to stop searching and resolve with that answer. It has no effect after a replacement and never executes an order. Use `planner.cancel()` when changing loadout or leaving. Cancelled searches resolve to `undefined`. A new ascension needs a new request with the actual wallet. The planner owns no game listeners.
- The callback is synchronous and receives a copy. Handle errors on the returned promise. Check the current offerings and obtainium before paying, as described below. A forecast is never a substitute for checking the new wallet.
- For an actual wallet the first answer includes the sheet finalists' challenge rebuilds and matching no-push checks. The next pass checks individual forge boundaries, mixed purchases and a few Orb orders, both independently and after the leading sheet order's eligible Platonic upgrades. It also checks the P4x3 alternatives. The full Hybrid search then explores finer allocations and additional Orb and blessing orders. The passes share rebuilt runs and matching controls. Only a strictly shorter projected time to AOAG, or strictly higher net earnings over the same early-game horizon, replaces the displayed answer. A tie keeps the earlier order.
- Updates can come from `sheet`, `shortlist` and `hybrid`. A stage without an improvement sends no update. Await the job for the retained decision. `shortlist:false` skips the intermediate pass for comparisons.
- Use `nextFarm:true` with `timingMode:'active'` or `'purchases'` for timing. Hybrid evaluates the sheet price alongside alternative targets and saving. The sheet trigger has no independent AOAG time score. A different winning trigger can replace it until it is due. The optional synchronous `readFarm()` returns `{cleared, elapsed, stock, pending}` at each update. Also monitor the displayed trigger with `due` from [next-farm.cjs](next-farm.cjs) between updates and cancel when it fires. The CLI has only the original snapshot.
- The background coordinator defaults to four wallet workers or four timing threads. `walletWorkers` and `timingWorkers` can reduce those counts. The lower-level `planAscensions` API supports a synchronous `onSheet` callback with a pre-AOAG Hybrid search on a fresh wallet or a cleared farm. On a fresh wallet, supply `onShortlist` alongside `onSheet` to receive intermediate improvements. The lower-level call returns the full search independently. Use the planner above to keep the best result across all stages.
- Check ordering with `node scripts/experiments/hepteract/prototype/test-progressive.cjs`. For a cancellation and replacement check use `node scripts/experiments/hepteract/prototype/check-progressive.cjs WALLET_FILE CLEARED_FARM_FILE` with a payable pre-AOAG wallet and a farm that has a positive payout target.

### Purchase-based timing preview

Run `node scripts/experiments/hepteract/plan-ascensions.cjs PLAYER_FILE_OR_ID --next-farm --policy=sheet` on a cleared pre-AOAG farm. The equivalent call is `planAscensions(input,{nextFarm:true,policy:'sheet'})`. Use the same purchase policy for the new `--one-wallet` search after the player actually ascends. Run `node scripts/experiments/hepteract/prototype/test-next-farm.cjs` for the timing checks.

For expensive forecasts, add `--timing-workers=4` or pass `timingWorkers:4` with `nextFarm:true`. The Node experiment defaults to serial and accepts one to four. The live adviser chooses a limit based on available cores. A parallel search starts workers on demand for the farm rebuilds and reuses them to price independent payout amounts. The caller prices one group, so at most three workers price other groups. Ranking still runs in ascending order of wait time. Parallel pricing can do extra work on late targets that serial ranking would skip. Use one thread on a busy machine or for small searches.

For a fresh wallet, use `--one-wallet --wallet-workers=4` or `planAscensions(input,{oneWallet:true,policy:'hybrid',walletWorkers:4})`. This is a separate setting from timing. The default is serial. With two to four workers the planner builds independent farm references and rebuilds the finalists concurrently. It keeps sheet priority on ties, checks the matching direct purchase when a push wins, and verifies the final order. The marginal allocation search runs on the caller. For adaptive settlement, a worker can also project the separate Omega control. Independent C15 scores for Quick and prepared orders overlap the initial farm simulations. The 219 s post-push forecasts overlap sheet pricing. The planner waits for those forecasts before comparing times and retains the original candidate order on ties.

For repeated decisions the Node experiment also exports `withWalletPlanner(count,work)`. Invoke it during farming to start the workers and compile the simulator ahead of time. The callback receives an async planner for fresh snapshots and can await several successive wallet decisions. Supply an immutable snapshot taken after each ascension. Worker lifetime ends when the callback completes or throws.

```js
await withWalletPlanner(4, async (plan, checkResources) => {
    for await (const snapshot of freshWallets) {
        const result = await plan(snapshot, {policy:'hybrid'})
        const missing = checkResources(snapshot, readCurrentPlayer(), result)
        if (missing) showShortfall(missing)
        else showRecommendation(result)
    }
})
```

For a regression check run `node scripts/experiments/hepteract/prototype/check-wallet-workers.cjs lite FIRST_PLAYER_FILE SECOND_PLAYER_FILE` with different fresh pre-AOAG snapshots. Replace `lite` with `adaptive` to check fresh settlements, ideally starting with a wallet before Omega. It compares all reported decisions with serial searches, checks that the inputs are unchanged and returns to the first wallet after switching saves.

Call `checkResources` before showing an immediate purchase. It checks the current offerings and obtainium against the original sequence of crafts and Platonic upgrades. On a shortage it returns the first zero-based step index and resource. Recheck after recovery, such as a manual ant sacrifice for offerings. A change to held hepteracts, crafts, upgrade levels or loadout requires a fresh quote.

Only the compiled code stays warm across decisions. Every wallet gets new calculation contexts, reference farms, balances and candidate scores. The earlier preview supplies an ascension target. Its order can differ from the final recommendation even if the anticipated payout was accurate. Do not execute it as a substitute for checking the actual wallet.

The timing preview calculates both modes from the same quotes. `timing.modes.active` and `timing.modes.purchases` always contain the two recommendations. `timing.best`, `options` and the optional convenience comparison follow the selected mode. Changing modes requires no second simulation.

- **Active** is the default (`--timing-mode=active`). It can recommend a reset for openings or C15 alone if the estimated gain repays the lost time.
- **Purchases only** (`--timing-mode=purchases` or `timingMode:'purchases'`) requires an order that needs fresh hepteracts. At each price it checks the purchase against keeping the funds after the same reset, including the value of pushing without buying. The order must improve the ranking and beat the fresh wallet's projected funding time by more than one second, since the planner rounds to seconds. The actual wallet may still favour saving. Never force a purchase to match an earlier estimate.
- In live hybrid mode the preliminary timing pass scores the first sheet price and an early reset against banking under the [same adaptive horizon as the final wallet](../../../docs/features/hepteract-distributor.md#pre-aoag-optimiser). The optional `milestone` identifies the upgrade group, estimated multiplier, price, wait and comparison duration. With a milestone, `net` includes the reduction in that bill and is a ranking value, not spendable cash. A milestone trigger is a reset. Only `finish` is the final AOAG target.
- The **sheet benchmark** always follows the next unpaid row. Both modes return the same sheet target. The two-mode comparison applies to the optimising policies.
- **Before Abyss unlocks**, the optimiser compares net earnings over the same duration (default one day) as in the early wallet search. It counts the pending payout once and charges for the order and any push. The deadline is for comparison only. A `hold` result has no spending trigger. Recheck when the forge unlocks. The sheet still uses its own row ordering.

[Next farm](next-farm.cjs) freezes a purchase target for this farm. Use `due(timing.best,{cleared,stock,pending})` with the current C10 clear, held hepteracts and payout at full precision. Check the actual PU20 and rune requirements before spending. Replan on changes to purchases or the farming setup.

- `timing.best.targetStock` is the minimum combined wallet. `requiredPayout` subtracts held stock once. `wait` estimates additional seconds and `stock` estimates the resulting wallet, which may exceed the target. Use the live balance for the alert. Rounding and changing production can move the actual reset in either direction.
- **Sheet** uses the first sheet-style order that requires a new payout. It prices the rows on the projected earliest legal wallet, including any earlier unbought rows and the Orb order. If no such row remains before PU20, farm directly for AOAG. An already affordable but deliberately skipped order cannot keep triggering resets. The sheet rule does not compare the value of extra openings or a new C15 push while saving.
- **Simple, Lite, Hybrid and search** try the earliest legal wallet and purchase prices. These include the next fill above that wallet for every unlocked forge and the raw Abyss cost of the next PU15, 17, 18 and 19. Lite and Hybrid also consider the sheet target. Each method quotes its own orders with projected openings. Hybrid tests sheet and P4x3 alternatives alongside search candidates. The expensive distribution refinement and individual rebuilds remain in the actual wallet search. A projected purchase only competes at its first affordable time. This bounded search can miss combinations between the sampled prices. In active mode, an opening or C15 opportunity without spending can win at the earliest legal reset.
- Once Abyss unlocks, `fundedIn` estimates time to the last required payout assuming no more investment after this one. Only resets beating uninterrupted farming on this measure can win. The ranking includes recovery and the 30-second push cost when applicable. It discounts further farming logarithmically beyond `timingWindow` (default 60 seconds). This parameter only controls ranking. `timing.convenient` gives the uninterrupted option if the suggested investment saves at most 30 projected seconds. That comparison is local to one decision. Repeated small gains can add up.

### Multi-reset search

Run the [experimental planner](plan-ascensions.cjs) on one ordinary snapshot, including a fresh snapshot after the player actually resets. No browser or ascension duration is required.

```sh
node scripts/experiments/hepteract/plan-ascensions.cjs PLAYER_FILE_OR_ID
node scripts/experiments/hepteract/prototype/test-ascension-search.cjs
```

All times are real seconds from the snapshot. Read the first action and recalculate after a reset or purchase. Later actions are conditional forecasts. Each ascension has its outgoing level and the next farm's level where relevant. The required payout covers the next quoted purchase after applying existing funds. Recheck the live amounts, including secondary resources. A valuation of pending income at the comparison horizon is not a proposed reset. The later route is a comparison with a longer first wait. Improvement over holding is in seconds saved for AOAG and net raw hepteracts for income.

- [Search](ascension-search.cjs) compares finishing without another investment at each step. It examines the remaining minimum time, a range of longer waits, fill and expansion boundaries, and Abyss costs for upgrades. It retains three original schedules and separate continuations from the [purchase seeds](#starting-allocations) per round for up to three investment resets, plus the final wait. This bounded search can miss a better combination or timing. It samples a smaller menu of purchases than the standalone allocation search.
- A cleared farm has no minimum duration. Simulated branches still budget time to rebuild. The 60 s and 219 s calibration farms are reference measurements. When ready with the current wallet no reset is required. The search uses the Platonic timer's expansion helper, then verifies manual crafting and pricing, remaining resources, rune EXP and the cost in offerings on the resulting state. The previous payout is credited once. If C10 has not yet cleared the starting wallet is available now, but no forecast payout can fund a purchase until a projected reset.
- The ordinary farm is projected from the save. When a no-buy push improves the record a second farm projection prices the changed starting point. Selected candidates also test a 30 s C15 push with their own upgrades, record floor and elapsed time. When Omega is available the planner builds separate ordinary and C15 references with its higher C6–10 caps. Every purchase still requires a fully funded quote. C11–14 stay at their earned counts. Later investments reuse reference challenge counts and corruption. Chronos changes future timer speed. One Mind changes the value of previously accumulated time. Tau applies to the combined unrounded base before flooring the payout.
- After AOAG the live hybrid timing and adaptive wallet compare production over a common 24 h period. The offline standalone comparisons and the explicit midnight order retain net accounting. Before AOAG net income is a fallback when the direct wait exceeds a week or the current secondary balances cannot support a complete quote and no earlier milestone applies. These are experimental defaults, especially for a player who ascends only every few days. It can miss routes that reach AOAG quickly from a very slow starting rate.
- Replays protect the manual wallet. Disable automatic crafting, orb buying and upgrade spending. Match the opening settings to the replay. The planner assumes a fixed loadout and estimates that the remaining offerings and obtainium budget is available again 5 s after a reset. Each ordinary reset credits the four cube currencies and uses saved automatic openings unless the live planner requests Smart open. C15 entry and exit can open held balances even without a C10 payout. Free lower-tier openings add blessings without spending stock. The forecast uses expected drops for random remainders. Use `--no-opening` for controls that bank all cubes. Missing secondary resources, Omega's new C11–14 caps, changed loadouts, bells, long-run progression and click time can change the result. No live controls or alerts are installed.

For an actual post-reset wallet, use `--policy=hybrid --one-wallet`. The [finalists](wallet-finalists.cjs) include the best sheet and allocation orders, holding, and P4x3 alternatives, separated by Omega ownership and whether the plan pushes C15. The second pass rebuilds C1–10 using each finalist's paid balances, opened cubes and projected C15 record. A direct purchase keeps the current corruption. After a push it searches corruption again. It compares all finalists under the same time and resource rules. If the leader pushes C15 and the shortlist omitted the identical order without a push, the planner rebuilds that direct farm too and reranks. This checks the 30 s time cost against keeping the current corruption and farming immediately. A different push duration or an order omitted during screening could still win.

`best.projectedFarm` reports the predicted C1–10 completions and the pending payout after another 60 s, including carried timer units. A post-rune no-spend push that needs more time on C9 instead reports `settledAfter` and `settledPayout` at 259 s. That clock includes a 60 s final C9 attempt. No additional passive growth is applied to an already settled farm. Both estimates assume the player retries unfinished challenges even after maxing C10. `references` describes the shared screening estimates. `stats.rebuilt` counts the reranked finalists. On a cleared farm `--one-wallet` permits one investment reset. Full multi-ascension timing uses the cheaper shared projections until the player resets and requests a fresh wallet quote.

### Screening and C15 duration checks

- Add `--screen` to `--policy=hybrid --one-wallet` on a fresh pre-AOAG wallet to try faster screening. It applies only when comparing net income, never when the planner can time the rune purchase. If the leading order buys Omega, the search can stop refining the alternative without it after testing boundaries and mixed allocations. Every sampled alternative must earn less than a third of the leader's projected net income. The final farm comparison uses the same cutoff for purchases without Omega. Holding and the paired direct check remain eligible. On a fresh pre-AOAG wallet the hybrid also rebuilds the sheet shortlist without this cutoff and checks the sheet winner's own direct farm if it pushes. Those results stay in the final ranking. This protects the sheet's projected outcome for the same wallet and objective. Later outcomes still depend on forecast accuracy. The cutoff is a heuristic and can miss a strong combination. Omit the flag for the full comparison.
- Add `--push-times` to a one-wallet check after resetting for a timing experiment. When the winner pushes C15 and the matching direct farm earns hepteracts, `pushTimes` reports pending income after 90 and 300 seconds. Each duration uses the same purchases. The direct farm keeps the starting corruption and every push returns to the level selected for the 30 s run. A 60 s push leaves too little time for a legal reset at 90 s, so its early payout is null. A push that fails to improve the record or clear the following farm is omitted. These diagnostics leave the recommendation unchanged. Short pushes can overestimate the score before the player finishes rebuilding.
- Add `--push-passes` to the same one-wallet check to test active C15 play on the winning paid order. It also needs a winning push and a matching direct farm. This diagnostic uses production at the actual exit tick, without the settled score approximation. It tries up to two or three passes in C10–6 then C1–5 order, allowing 300 ms per uncapped challenge. It stops retrying once all challenges cap. Each retry allows time for ant growth, one sacrifice if ready and 250 ms to recover. Only pre-AOAG trials include a final score sacrifice. The immediate option requests a sacrifice on the first 25 ms recovery tick.
- In `pushTimes`, the zero-second row farms directly. Rows with `plan` give the requested pass limit, seconds before each retry sacrifice, seconds before the optional final sacrifice and recovery seconds. `passes` shows actual pass endpoints and C1–10 completions. Times include every wait, even when skipping the final sacrifice for comparison. Compare payout columns within the same horizon. A higher record alone does not establish a faster route. Each plan keeps the original pushed corruption, so a change in ordinary C9 completions can reverse the ranking. The experiment is separate from the recommendation and does not search for a different purchase order at each duration.
- A detailed corruption search reuses its selected farm and completions together. Saves needing 50 ms ant checks replay the selected level at that interval because the level search uses 250 ms.

### Comparing long and short runs

For a fixed clock speed and bonuses, Platonic Tau raises the combined base to the power τ. Splitting the same time into N equal resets therefore favours one long run by a factor of N^(τ−1) before rounding and caps. This advantage disappears at τ = 1. Apply it once to the whole timer, including time earned before a purchase. The planner also compares the 60 s and 219 s rebuilds at the same corruption with clocks equalised. Only non-decreasing changes at matching challenge counts enter the interpolation. Hold that extra factor constant beyond 219 s. Ant progress, challenge changes and other passive gains over hours remain uncertain. The rebuilds use different final challenge visit lengths, so the residual cannot be attributed solely to ants.

`planAscensions(input,{open:true,farmCheck:{seconds:300,parts:5,level}})` compares a single run to equal shorter runs after a common reset, excluding that reset's payout. Both keep purchases off. The following offline 4.4.2 checks used 25 ms ticks with the same early challenge sweep. Positive differences favour the single run. All three saves had τ = 1.01.

| Save | Level | Openings | Game, 300 s vs 5 × 60 s | Forecast |
|---|---:|---|---:|---:|
| S291 before AOAG | 63 | Off | +1.623% | +1.622% |
| S293 before AOAG | 60 | Off | +1.627% | +1.623% |
| S293 before AOAG | 60 | Saved | +0.277% | +0.294% |
| S193 after AOAG | 84 | Off | +1.634% | +1.622% |

At S293 with the saved 30% openings, one uninterrupted run led by 0.023% after ten minutes but trailed by 0.033% at eleven. At twenty minutes it trailed by 0.562% (forecast 0.536%). The two forecasts of total income were within 0.1% of the respective replays. The control explicitly tests twenty resets. The default purchase search only explores three investment resets, so this crossover is evidence for comparing longer schedules separately. These comparisons assume instant clicks and immediate challenge restarts.

On S291 the ant contribution to ascension score stayed zero while the 3D cube rate rose 2.34% between minutes one and five. The hepteract rate rose 1.62%. On S193 the planner understated both totals by about 1.4% even after sampling automatic maximum-ELO sacrifices every 50 ms at the selected level. Agreement on the relative advantage can hide common errors.

### Comparing purchase policies

[Sheet policy](sheet-policy.cjs) ranks whole fills and funded Platonic levels using cost × multiplier / (multiplier − 1). The next row competes even if unaffordable. The planner records the required stock, can stop at an earlier prefix and always retains the wait-to-finish alternative. Every payable prefix uses the real shared wallet. The 128-row limit is per wallet. It is an adaptation of the [Hept Optimisation tab](https://docs.google.com/spreadsheets/d/1v02fjAeAHtLBMB5-7Spz5OHVb-eEDg7m5ISi5Mk0YAY/edit) to current formulas. The game model supplies the prices, current balances, C15 record floor, saved openings and timing.

| `--policy=` | Purchasing method |
|---|---|
| `sheet` | Before AOAG, first offer cheap secondary fills. Rank Omega, P4x2, P4x4, Chronos, Challenge, Abyss and the AOAG target. Rerank after each row and on every investment reset. |
| `extended` | Also allow P4x3, Hyperrealism, Multiplier, Accelerator and Accelerator Boost. |
| `cheap` | Same as extended, first grouping complete inexpensive fills within 0.1% of the starting spendable stock. |
| `search` | Existing broad menu and distribution search, still the default for reproducibility. |
| `hybrid` | Retain the sheet outcomes and refine the best first wallet with the existing allocation search, including the option to preserve its Platonic order. Subsequent investment resets use the sheet rows. |
| `compare` | Run all five on the same initial state. Return the best projected route and each policy's result and gap. Shared caches make per-policy counts of new C15 solves order-dependent. |

Each row compares the immediate Powder return on a whole Orb with the next purchase, using the logarithmic derivative of the piecewise current Powder multiplier including Tau. A static percentage or the original Lambert W formula would use different marginal returns. Only immediate Powder counts. Compare both sides of a Challenge or support purchase after the same projected push. Price a Hyperrealism fill from the change after a matched 60 s reset with openings. Those previews only rank rows. Executed routes charge the actual push duration and apply rewards on their own timeline. The method is greedy, so it can overlook synergistic purchases, smaller partial fills and delayed effects. The active loadout stays fixed. The hybrid also tries paid P4x3 blocks of one, five and the largest affordable number of levels after the leading sheet order. These can cross a shard production threshold even if a single level does little.

The pre-AOAG sheet allowance is 0.1% of the opening wallet in total, shared in order across Hyperrealism, Accelerator, Accelerator Boost and Multiplier. This same prefix is used in timing, Hybrid, Quick and Adaptive. The separate `cheap` diagnostic applies its allowance to all non-Abyss forges. Exclude Platonic purchases, count expansion losses and require a complete manual quote with sufficient secondary resources. Skip the shortcut if AOAG can already be funded. The experiment keeps an unbundled policy for comparison. No player action is automated. Buy Max on Platonic upgrades can buy unintended additional levels when Abyss is already held, so the comparisons use single-level purchases.

Run `node scripts/experiments/hepteract/prototype/test-sheet-policy.cjs` for the ordering, budget and Orb checks. For a paired first-wallet comparison, append `--policy=compare --one-wallet --first-wait=0` to the planner command above, changing the wait in seconds when appropriate. This diagnostic restricts the first investment time on a cleared farm. Waiting to the finish remains eligible. Omit both timing flags for normal scheduling. Use the same duration, depth, opening policy and save for all candidates. Comparisons can take minutes.

#### Pre-AOAG wallet study

Use an ordinary snapshot just after banking an ascension, with C10 still empty. The standalone `simple` and `lite` policies accept `--one-wallet` on these snapshots. To compare all four methods at once, use the unmodified hybrid search with the study flag.

```sh
node scripts/experiments/hepteract/plan-ascensions.cjs PLAYER_FILE_OR_ID --policy=hybrid --one-wallet --study
node scripts/experiments/hepteract/prototype/test-wallet-study.cjs
```

[Wallet study](wallet-study.cjs) reports `study.methods` alongside the ordinary hybrid result. A payable immediate rune bypasses the study. The methods share the purchase quotes, C15 estimator, ordinary farm rebuild and objective. Only the purchase menus change. Simple tests holding, the first and last two reachable fill boundaries per unlocked forge, the full wallet in each, individual PU15/17/18/19 purchases and the example Distributor with 3% Orbs before or after a single upgrade. Lite adds sheet prefixes, half budgets, Distributor weights tilted toward each affordable forge and alternative Orb amounts. Hybrid uses its usual independent allocation search.

- `compared` counts distinct paid orders and push decisions. `pushes` counts distinct orders that returned an improved push. Neither measures CPU time. The study shares identical rebuilds and keeps the original hybrid counters separate. `origins` lists matching final proposals within each menu. A label describes the last step of generation and may depend on earlier stages.
- `coverage` separates pure forge orders from orders combining the forge with other actions. `unitAffordable` tests raw hepteracts only. Zero payable orders can reflect the expansion replacement rule or missing secondary materials. The checked counts are successful detailed rebuilds.
- `soloCheck` adds the highest preliminary standalone order per forge to the hybrid finalists. `independentMix` tries 32 reproducible splits of the wallet including cash, and a second set after Omega when affordable. `withoutOrbRefinement` reranks without the final Orb and dependent opening variants. It keeps sheet and preset Orbs. These diagnostics test a subset of alternatives. They cannot certify an optimum.
- Compare `best.seconds` only for an AOAG objective. For the production objective compare the final pending payout at the same horizon. `best.net` is the projection after purchase costs and `net300` a short diagnostic. A full race to the rune must be measured independently.

#### Paired results in offline 4.4.2

For S293 before AOAG, advance the two ascension clocks to reproduce the projected four-hour wallet of 6.77815e34 on identical copies. The initial four hours were not replayed. For S193 after AOAG, use the actual immediate reset. Execute manual purchases, a 30 s C15 push and the first 60 s farm at 60 and 84 respectively. The table gives measured gross hepteracts in that minute. Identical orders or identical final inventories share the measurement.

| Save | Sheet | Extended / cheap | Existing search | Hybrid |
|---|---:|---:|---:|---:|
| S293 | 6.42121e33 | 6.42121e33 | 1.28429e33 | 6.46154e33 |
| S193 | 2.53571e73 | 2.63721e73 | 2.90490e73 | 2.90490e73 |

On S293 the existing search chose five P4x4 levels and the sheet and hybrid chose 21. The hybrid earned 0.63% more in the first minute than the sheet but also spent about 6.75e32 more. The sheet's simulated C15 record was 1.418e34 versus 1.712e34 measured. On S193 the broad allocation earned 14.56% more than the sheet but spent about 1.245e75 more. A higher gross rate alone cannot demonstrate a shorter AOAG time or a better day of net earnings. The S293 comparison uses the one-day fallback because the direct AOAG wait exceeded a week.

At the paired first wallets (also S291 before AOAG, immediate reset), the 0.1% rule changed only S193, front-loading a Multiplier fill. All three final allocations matched the unbundled extended policy. These checks do not establish an optimal threshold or a speedup.

For the multi-reset S291 case the sheet, hybrid and original broad search reached AOAG at 849, 834 and 831 s respectively with the quoted schedules. These are feasible times. None establishes the earliest possible purchase. The sheet comparison includes our timing engine, so it measures the purchasing method under a shared execution policy.

### Starting allocations in the existing search

The original menu still competes in full. Two deterministic [starting methods](purchase-seeds.cjs) screen the first purchase at each candidate time.

- The [Hept Optimisation sheet](https://docs.google.com/spreadsheets/d/1v02fjAeAHtLBMB5-7Spz5OHVb-eEDg7m5ISi5Mk0YAY/edit) selects the smallest cost-effectiveness factor and updates the next row. For cost C and income multiplier m > 1, the factor C × m / (m − 1) is the amount the old rate produces by break-even starting from zero with constant rates. Here, quote up to eight successive improvements, recalculating after each. When timing AOAG, include the change in raw hepteracts needed for the remaining Abyss. This ranking uses direct farm gains. Selected mixed purchases get separate C15 simulations, so indirect effects can still win in the full search.
- The Distributor's pure allocation function proposes final balance values with the example weights 80/4/20/4/4/4/4 in forge order, with partial fills allowed. Multiply or divide one weight by four and try again. This first screen omits Orbs. The separate community control spends 3% on Orbs first and uses the unmodified ratios. The real manual quote handles secondary costs. The ratio is a starting point for the search, not a prescribed allocation.

The [independent allocation search](marginal-distribution.cjs) then takes one wallet. After an actual reset use current stock. Otherwise use the leading schedule's first investment time, falling back to the earliest legal reset when the leading schedule saves. The initial screen can influence timing. The split itself starts from hold, individual forges, fill boundaries and joint purchases, with no imported weights. Each distinct sequence is quoted manually and tested with the saved C15 record and a simulated push when it can raise the record. Move spending in steps from 1/8 down to 1/2048 of the wallet, testing a second source of funds when the largest allocation sits at a cap. Also test exact Abyss expansion costs because the achievement rewards expansion count. When the leading first purchase includes P4x2–4, pay that order separately and repeat the allocation search on the remaining resources.

- `allocation.estimate` maximises projected farming income at that budget. `farm60` is the rate expressed as a 60 s payout, excluding push time and transition effects. `budgetShare` uses actual debits over the initial wallet. The unallocated fraction is cash. `balanceShare` normalises final balances valued at forge prices, including prior holdings and excluding expansion losses. Neither is a permanent ratio. `community` applies the unmodified example to the same wallet. `afterUpgrades` uses the smaller post-upgrade wallet throughout.
- `includingOrbs` compares the forge estimate against [Orb purchases](orb-purchases.cjs) at this wallet, including after any selected P4 purchases. Charge 250,000 per whole Orb and return rounding change to the wallet. Test leftover cash, Orb-only and partial substitutions for the two largest debits. Carry immediate Powder into the farm rate, ascension count and later resets. Daily conversion, quarks and future Orb purchases beyond this first decision are outside this model. A zero Powder Auto effect leaves only the explicit community control buying Orbs.
- `best` ranks schedules by time to AOAG or net earnings. Every paid allocation competes, including skipped pushes and partial fills. The sheet-style greedy proposal has its own continuation when distinct. It is a starting sequence, not a separate full-horizon sheet implementation. The independent split and post-upgrade split each get one separate continuation at the same reset depth. Orb alternatives and the community control share one further continuation. With automatic Hypercube opening enabled, also try replacing some of the largest debit with Hyperrealism at fill boundaries and 1%, 3%, 5% and 10% of the post-Orb wallet. Rank these alternatives after previewing the next reset and retain a separate continuation. Only actual resets credit the route. `gapToBest` compares evaluated routes in seconds or net hepteracts. A tie can represent identical purchases. These bounded searches do not establish a global optimum.

Use `--baseline` for the original menu, `--no-marginal` for the earlier two proposals plus that menu and `--manual-ants` to project ordinary farming with early manual sacrifices. Otherwise the saved ant policy is restored after each push. When the short timer warning appears, compare both separately. The output includes a route with fewer investment resets when available.

Earlier checks without opening showed sensitivity to the horizon. On S193 and S220 the best first waits moved from zero to one hour and from four hours to about 17 hours respectively when the comparison window grew from one day to three. On S291 a fourth investment reset did not improve the predicted finish. On S293 deeper search still improved projected net income. Check more horizons and compare the same search width before attributing a gain to a particular starting allocation.

### Timing replay evidence

With saved openings on S291 the search projected AOAG in 831 s. Offline 4.4.2 bought PU20 and the rune at 831 s with ascensions at 0, 95, 314 and 826 s. The 314 s reset opened cubes without another purchase. After the C15 push the three actual payouts were about 2% higher than forecast. This confirms affordability at those times, leaving room for earlier purchases. The old eight-step greedy seed is not the sheet benchmark. See the [paired comparison](#comparing-purchase-policies).

On post-AOAG S193 the selected first wallet moved some Chronos spending into Hyperrealism. Matched native replays with and without that substitution gave the same C15 record. The first regular Hypercube payout increased by 9.94%, while combined hepteracts over two 60 s farms fell by 0.060%. The full day forecast favoured the delayed route by 0.033% over the best Orb proposal. The day was not replayed. Treat this as a close call.

The S193 comparison exposed a C15 error. Ascension clears eight talisman investments. Automatic fragment buying is part of the automatic rune sacrifice routine, which this save had disabled. The capped push had no ant sacrifices either. Post-AOAG and S0 controls now reset those investments and project the fragments available to rebuild them. The identical S193 purchase list then predicted 4.823e71 against 4.816e71 in the game, down from 7.773e71. Higher-singularity pre-AOAG pushes still approximate the rebuilt levels using the previous farm. In separate no-purchase checks S291 and S293 before AOAG understated the recorded scores by 6.15% and 2.15%.

The older controls below disabled openings.

In offline 4.4.2, S291 started at corruption 53 with the zero-second auto-sacrifice timer enabled. C15 turns off auto-sacrifice temporarily. The first replay left it off afterwards, while the forecast restored the saved policy. Changing only the ant state explained the apparent 10% discrepancy. With matching settings the original plan predicted 3.30969e38 for the first 60 s farm at 63 and the game paid 3.30478e38, within 0.15%. Its 978 s finish was just short of PU20. Waiting one more second bought the rune at 979 s. The earlier purchase at 890 s was a separate run with manual sacrifices after C15.

Check the actual payout before resetting and replan against actual stock. All replay times assume instantaneous clicks. A previous 973 s route and the old comparisons against a purported community baseline used swapped Challenge and Abyss weights without Orbs. Those comparisons are invalid.

The forge-only search at S291 found a faster route. From 5.14613e38, put 75.80% into Chronos and 22.82% into Challenge and keep 1.38%. Push C15, then ascend after 66 s of farming at 63, buy the next Chronos expansion and refill. With resets at 0, 101 and 916 s, offline 4.4.2 paid PU20 and the rune at 921 s. The separate maximum-income forge allocation invested the remaining 1.38% as well and earned 3.62301e38 over 60 s. Spending the last fraction for a small rate gain can postpone the next expansion.

The corrected preset checks use the Distributor's partial-fill plan with manual purchases, a 30 s C15 push and 60 s of farming. They test one wallet each, with no automatic purchases or cube opening. S291 uses the actual initial payout. S293 uses the projected one-hour budget of 1.69886e34. The zero Hyperrealism weight in these controls excludes its delayed benefit from opening Hypercubes. It is unsuitable as a general recommendation. They assume Abyss needed for Platonic upgrades is handled separately.

| Orb percentage and forge weights | S291 at 63 | S293 at 60 |
|---|---:|---:|
| 3% with 80/4/20/4/4/4/4 | 3.62731e38 | 4.06293e32 |
| 3% with 80/0/20/4/1/1/1 | 3.68457e38 | 4.06068e32 |
| 10% with 80/0/20/4/1/1/1 | 3.71321e38 | 4.21007e32 |
| 15% with 80/0/20/4/1/1/1 | 3.70069e38 | 4.26310e32 |

Use `planAscensions(input, {compare:{stock,presets}})` for the forecast. Each preset has a name, percent and optional weights keyed by forge. Omitting stock uses the projected wallet after the specified wait in seconds. These are gross production comparisons. They exclude the costs of delaying a milestone and do not establish an optimal repeating split.

At S293 a one-day *income proxy* favoured a sequence of three P4x2 and five P4x4 levels over the original combination of Chronos and two P4x4. To isolate the purchase, give each offline branch the same projected wallet of 1.69886e34 after reset. With a five-second recovery and 55 more seconds of farming at 60, the sequence spent 6.14598e33 and paid 5.03860e32, versus 1.69886e34 spent and 4.30215e32 earned with the original. Holding paid 2.66066e32 and left more total raw hepteracts at 60 s. With both branches instead pushing C15 then farming for 60 s, the same upgrades alone paid 5.14011e32. Trying additional purchases with the 1.08426e34 remaining gave a route spending 82.36% of that remainder on Chronos, 15.01% on Challenge and 1.04% on Abyss. The offline game paid 6.98150e32, up 35.8%. Its one-day projected net grew from 1.88747e36 to 2.15139e36. The test verifies spending and one farm. Neither the preceding hour of accumulation nor the full day was replayed.

With [Orb alternatives](orb-purchases.cjs), the S291 planner spent 10% of the first wallet on Orbs. In offline 4.4.2 the full manual sequence reached AOAG at 901 s with resets at 0, 95, 155 and 896 s. This is a separate strategy from applying the fixed preset every time. For S293, after the three P4x2 and five P4x4 levels the search allocated 10% of the remainder (6.38% of the original wallet) to Orbs. Offline replay paid 7.49269e32 after the push and 60 s farm. The new one-day projected net was 2.38658e36 under the same fixed-window assumptions.

A short comparison on the pre-AOAG S0 save found a 20 million Chronos refill at 5 s. At 60 s this trailed an otherwise identical hold by 808,307. After another 60 s farm it led by 20,174,659. With one 120 s farm the refill led by 20,687,374 versus resetting and holding and 68,600,919 versus continuing the original run. The two-minute search picked that refill but projected 99,696,248 over continuing. This short control uses a different horizon from the one-day fallback.

On post-AOAG S193 and S220 the short controls both preferred a reset and holding to investing for only two minutes. After the reset at 84 and 93 respectively, the 120 s farm projections were low by 4.94% and 0.78%. A separate S193 replay executed the longer plan's first Chronos and Abyss purchase. Full one-day outcomes and all alternative routes remain unverified.

## Adaptive search checks

The [active runner](prototype/README.md#adaptive-allocation-and-purchase-power) now tests fill boundaries and refines the original allocations. Six additional ordinary states gave the same best action as the offline game among 34 finalists combined. These comprised four supplied saves and two snapshots derived from the first. Each replay used 30 s in C15 then 60 s of farming at the candidate's projected corruption. This tests the shortlist at those levels, not global optimality or ideal timing.

| State | Result | Corruption |
|---|---|---:|
| S0 before AOAG, original | Hold, no viable purchase | 33 |
| Same, immediately after a protected ascension | Hold | 33 |
| Same, five seconds later | Expand and refill Chronos to 2,000 | 33 |
| S0 after AOAG | Hold | 43 |
| S193 after AOAG | Chronos, full budget | 84 |
| S220 after AOAG | Hold | 93 |

On the five-second snapshot the original 24 plans missed the exact 20 million Chronos refill. The 47-plan search estimated 11.04 million extra hepteracts after costs. The game gave 10.73 million (+1.53%). S193 also had a profitable purchase (+5.99%). The other supplied states were before the hepteract unlock at S150 and in an Exalt at S65. Both are outside the ordinary search.

The offline game is pinned to 4.4.2. Five inputs state 4.4.3-2 and one states 4.0.2. Three private replay copies used a large numeric rune purchase amount for unsupported max selectors. The S0 pre-AOAG replay preserved the save's day to avoid converting orbs on import. Check version parity before extrapolating these figures.

## Isolating Platonic power

For each pre-AOAG control, change only the indicated level on a fresh game copy, keep forge balances and resources identical, then repeat the same 30 s push and 60 s farm at fixed corruption. Values below are percentage changes in farm hepteracts relative to the original. These hypothetical upgrades ignore affordability.

| State | Next P4x2 | Next P4x3 | Next P4x4 | P4x3 to level 40 |
|---|---:|---:|---:|---:|
| S0 | +1.9245% | 0% | 0% | +0.2460% |
| S250 | +1.9439% | +0.00663% | +7.0724% | +0.8598% |
| S293 | +1.9439% | +0.00204% | +12.2343% | +0.4090% |

S293 starts at 16/2/0, the other two at 0/0/0. C9 and C10 counts stayed unchanged. Even level 40 was worth less than one P4x2 here. Check threshold crossings and Abyss opportunity cost before generalising. At S293 paying for P4x3 from existing Abyss changed the farm by −0.0040% including the loss of salvage. At S250 the paid sequence gained about 6.15% including the Abyss expansions, which can add cube bank. Compare expansion alone before crediting an upgrade.

## Purchase search validation

Six ordinary saves cover pre-AOAG S250, S291, S293 and post-AOAG S51, S289, S291. All comparisons use a 30 s C15 push with manual purchases from the starting wallet, no cube opening and protected farming. Count the payout at entry plus the farm less the actual spend. Exalts, early singularities, no-push alternatives and time to AOAG remain untested here.

- Explicit controls used 36 plans including holding at 60 s and 8 at 219 s on two of those saves. The model chose the same winner in all eight groups. At the predicted levels the gain signs matched for all 44, C10 matched in all 44 and C9 matched in 39. The largest farm payout error was 13.9% in the S250 stress test. The next worst save was S51 at 3.17%. The checks compared actual forge balances, expansions, Platonic levels and wallet debits with the manual quotes.
- The [automatic search check](prototype/check-purchase-search.cjs) tests the finalists separately. The same six saves produced 422 screened plans at 60 s. Of 35 finalists replayed, the best tested plan matched the game in all six sets. Results overlap the explicit controls. This does not measure losses across every discarded split.
- S51 (ddc9d3f) gained 2.79% net over holding with Chronos at level 47. S291 (2aca985) gained 19.62% with Chronos at 63. Holding won on S293 (483d704) at 60 and post-AOAG S289 (da00eab) and S291 (f692487) at 135. The latter two have huge starting wallets compared with a 60 s farm. Do not extrapolate these choices to multi-day farming.
- S250 (bcb2aba) starts with empty forges and enough to afford PU20. Holding pays zero at 59 and works at 51. The old 235-plan search omitted combinations of Chronos, Challenge and production forges and stopped at two Abyss-funded upgrades. The new 247-plan search picked a combination with 110 Platonic levels and 1,560 manual actions. At this same purchase the game paid 1.576e64 at 51, 3.097e64 at 58, 3.408e64 at 59 and 2.065e64 at 60. C10 dropped from 120 to 97 at 60. Keeping the original level would lose 53.8% of the next farm. This tests the interaction between production and corruption. The real pre-AOAG planner must evaluate buying AOAG immediately and account for execution time before recommending such a sequence.

## Active farm comparisons

[check-active-income.cjs](prototype/check-active-income.cjs) compares explicit manual plans to holding after a 30 s push and a 60 s farm. The predictor receives only the initial player. The test checks each plan at its own predicted corruption against an independent game run with cube opening disabled. The best plan among the small tested sets agreed on all seven saves. These 18 branches do not validate the full allocation search. None of the tested purchases changed the predicted best level relative to holding.

| Save | AOAG | Level | Branches including hold | Winner in this set | Largest farm error |
|---|---|---:|---:|---|---:|
| S250 bcb2aba | before | 51 | 4 | Two PU19 plus Chronos, 1% reserve | 2.25% |
| S289 312b0bf | before | 47 | 2 | Hold | 1.73% |
| S291 2aca985 | before | 63 | 2 | Chronos | 0.16% |
| S293 483d704 | before | 60 | 4 | Hold | 0.97% |
| S280 10ee527 | after | 47 | 2 | Hold | 1.23% |
| S288 722e093 | after | 47 | 2 | Hold | 0.01% |
| S293 ccf9a65 | after | 135 | 2 | Hold | 0.01% |

The error column gives conservative bounds rounded up from the logged relative payout errors. All 18 ordinary C10 counts agreed. The two S250 Chronos splits predicted 104 C9 instead of 105. The other 16 C9 counts agreed. Chronos can change the ascension count credited on entry, so recompute it after each purchase.

The S293 post-AOAG farm now predicts 150/150 C9/C10 at 135 and 150/133 at 136 without an observed floor. S250 predicts 104/120 at 51 and 84/87 at 52. All four pairs match the protected game runs. The harder neighbours on S291 and pre-AOAG S293 still missed by up to two completions.

In a separate raw-export check, seven saves with large differences from older automated runs were replayed with cube opening disabled. These are selected hold-only cases, partly overlapping the table. The legacy importer now accounts for one automatic fortification pass from the shared fragment wallet after the level caps change. The largest absolute C15 record error dropped from 14.05% to 5.31%. All seven C9/C10 pairs inside the push agreed, including S290 at 150/149 and S51 at 143/143. These counts do not test the following ordinary farm. The remaining pre-AOAG underestimate needs investigation before relying on close splits.

## Latest native evidence

The 60 s ordinary sweep uses 25 ms ticks and three 500 ms passes followed by 4100 ms per challenge, plus 100 ms gaps. Manual sacrifices were at 6 and 12 seconds. All runs used isolated copies and protected progression, with no cube opening or hepteract buying. These are independent runs from the same starting save per comparison.

| Save | Level | Sacrifice policy | C10 | Hepteracts |
|---|---:|---|---:|---:|
| S291 2aca985 | 63 | 0 s | 150 | 6.35735e37 |
| same | 63 | 0.1 s | 150 | 6.66758e37 |
| same | 63 | 0.5 s | 150 | 6.89724e37 |
| same | 63 | 1 s | 150 | 6.91102e37 |
| same | 63 | manual | 150 | 6.91098e37 |
| same | 64 | 0 s | 109 | 1.81969e37 |
| same | 64 | manual | 137 | 4.78525e37 |
| S293 483d704 | 61 | manual | 132 | 1.66212e32 |
| S293 9a08e30 | 59 | manual | 91 | 1.06753e30 |

The manual policy beat 0.1 s by about 3.65% at 63. The 0.5 s timer was within 0.2%. Seven new comparisons (four manual runs plus three nonzero timers) matched C10 and had at most about 1.54% payout error before packaging. Recheck after finishing the worker and overlay changes. Previous browser checks expected 63, 60 and 58 from the three saves above. These checks exercise worker searches, not UI clicks.

## Reproducing on a different device

Run the default optimiser with Node and npm dependencies installed. Supply a player JSON, game export, HS backup or a private save ID. Only native validation and the historical --fixed benchmark need game assets and Chrome. Read the harness guide first. No game network or GitHub API calls during tests. Never work on a live player's tab. The following focused checks need no private saves and passed on the consolidated branch before push.

```sh
node scripts/experiments/hepteract/prototype/typecheck.cjs
node scripts/experiments/hepteract/prototype/test-c15-production.cjs
node scripts/experiments/hepteract/corr-iteration/unit.cjs
node scripts/tests/test-c15-candidates.cjs
node scripts/tests/test-c15-income.cjs
node scripts/tests/test-c15-push-policy.cjs
node scripts/tests/test-c15-replay.cjs
```

The mod type check, development build and 85 tests passed with the ant-timer warning. For future changes run `npx tsc --noEmit`, `npm run build` and `npm test`. Check the changed files and leave compiled bundles out. No manual in-game test checklist is requested.

**Private inputs stay off Git.** To reproduce the original benchmarks, transfer the selected original saves privately and the matching offline game assets if available. The old outer checkout held `local/game/out.js` and `local/game/replay-assets/<bundle hash>/`. The manual reference pins Synergism 4.4.2 with SHA-256 `79f17eb136fdfc72f6de23f511a657a49b7f6602b4bb0d38263d4c3a94dfb25f`. A current download may differ. Never bypass the hash check to claim comparable results. Regenerate the private index using the actual save locations, since paths can change. IDs are seven-character SHA-256 prefixes of decoded save text as read by the harness. Useful pre-AOAG cases are 2aca985, 483d704 and bcb2aba. Try ccf9a65 after AOAG. S290 was an Exalt. Earlier ordinary saves are still welcome.

Example commands below assume matching inputs. Use UTF-8 without a BOM for the redirected index. Optional existing native outputs belong under `local/harness-out/corr-iteration/` and `local/harness-out/c15-validation/`. Captures may contain whole saves. Keep them private. Source hashes changed during relocation so expect to regenerate manual caches. Probe one case before a large batch.

```sh
node scripts/experiments/hepteract/list-c15-saves.cjs local/saves > local/c15-save-index.jsonl
node scripts/experiments/hepteract/corr-iteration/native.cjs 2aca985 63 4100
node scripts/experiments/hepteract/corr-iteration/manual-ants.cjs 2aca985 63 4100 manual
node scripts/experiments/hepteract/corr-iteration/manual-ants.cjs 2aca985 63 4100 0.1
node scripts/experiments/hepteract/estimate-farm.cjs local/harness-out/corr-iteration/2aca985-63-4100.json 60 63
node scripts/experiments/hepteract/estimate-fast-c15.cjs 483d704 30 scripts/experiments/hepteract/paid-pre-c15.json 3600
node scripts/experiments/hepteract/estimate-fast-c15.cjs ccf9a65 30 scripts/experiments/hepteract/paid-post-c15.json 3600
```

For the wider tests, inspect inputs in `prototype/check-farm.cjs --search`, `check-forges.cjs`, `check-manual-income.cjs`, `check-sweep.cjs`, `c15-hyperflux-check.cjs` and `corr-iteration/browser-growth.cjs` before running. They rely on specific captures. The browser check needs 2aca985-0-full, 483d704-0-short and 9a08e30-0-short. The older ablation and historical worker comparisons can depend on pre-change source. If inputs are missing, continue with the pure checks and implementation, clearly separate new evidence from historical numbers and request only the missing private inputs needed for native validation.
