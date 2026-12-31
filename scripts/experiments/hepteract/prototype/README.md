# Fast C15 score predictor

Start with the [hepteract optimiser handoff](../hepteract-optimiser.md) for the agreed objectives, player strategies and open questions. This prototype compares net hepteracts over a common time horizon. The [timing planner](../README.md#ascension-timing) uses these projections to search across ascensions and compare paths to AOAG. It uses Live 2.15.2a calculations. Independent checks use offline Synergism 4.4.2. It is separate from Heater.

## Manual purchases followed by C15

Run from the repository root. These examples use a 30 s push and a one-hour horizon including the push. The optional JSON file replaces the built-in candidate list. Holding and pushing stays in every comparison.

```
node scripts/experiments/hepteract/estimate-fast-c15.cjs player.json 30 - 3600
node scripts/experiments/hepteract/estimate-fast-c15.cjs ccf9a65 30 - 3600
node scripts/experiments/hepteract/estimate-fast-c15.cjs 483d704 30 scripts/experiments/hepteract/paid-pre-c15.json 3600
```

[The runner](../estimate-fast-c15.cjs) accepts a GDS player JSON file, game export, backup with a base64 save, or private indexed ID. Use an ordinary farming snapshot with hepteracts unlocked outside an ascension challenge or Exalt. It runs locally with no game bundle, browser or recorded visit. Use a current snapshot where possible. Legacy conversions only cover the formats encountered in this experiment. The optional --fixed benchmark and native validation still use the [replay harness](../c15-manual-reference.cjs) with an indexed save.

[Manual purchases](hs-c15-forges.ts) pay from the original wallet, including secondary materials, forge expansions and each Platonic level. Automatic forge and Platonic spending and Max Platonic are disabled. The steps show the actual manual order. The player can set budgets in raw hepteracts for the seven non-Quark forges. Crafting precedes the ordered list of upgrades. With fundAbyss enabled the model also crafts the shortfall immediately before each listed upgrade.

```json
[
  {"name":"Keep some Abyss","spend":{"abyss":5.13e31},"upgrades":[17]},
  {"name":"Fund PU17 after Challenge","spend":{"challenge":1e32},"upgrades":[17],"fundAbyss":true},
  {"name":"PU18 from existing stock","upgrades":[18]}
]
```

The initial search tries 25%, 50% and 100% budgets for each forge. It considers the Abyss costs for PU15 and PU20, singles and ordered pairs of PU17–19, and using remaining funds for another forge. The 1% and 10% reserves refer to a share of the wallet left after funding the minimum Abyss purchase. That share buys additional Abyss to retain salvage. Duplicate click sequences are skipped. The snapshot search adds up to twelve mixed plans. Allocate 1% to Abyss when unlocked. Try 0.01%, 1% and 5% for Challenge and, separately, that same share for each unlocked production forge (Accelerator, Accelerator Boost and Multiplier) alongside Challenge. Allocate the remaining budget to Chronos. Try each with and without spending the available Abyss on PU19, then PU17, then PU18. Each level must still fit all secondary resources after crafting. The generator samples splits and a single longer upgrade order. There is no guarantee of optimality.

Plan names describe budgets. Use the actual steps, spent and remaining fields to report purchases. For example, the S51 Chronos 50% budget actually spent 32.45% of the wallet, the same purchase as a 100% budget. Quote the action count too. The horizon currently omits all clicking time.

## Adaptive allocation and purchase power

The default active search keeps the original finalists and [refines allocations](../adaptive-purchases.cjs) from actual spending. It checks the first and last two reachable fill boundaries per forge, including the balance lost on expansion. Then it moves up to 12.5%, 3.125%, 0.78125% and 0.1953125% of the wallet between forges or back into savings. Each round starts from the best estimated gain and highest record, and can add a PU17–19 level or drop the last upgrade. At most twelve new distinct paid plans per round enter screening. The two leading additions and a new record leader can receive their own corruption searches. Use `--baseline` for the old shortlist. Explicit lists bypass refinement.

```sh
node scripts/experiments/hepteract/estimate-fast-c15.cjs PLAYER_FILE_OR_ID 30 - 90 --power
```

This compares holding, each non-Quark forge separately with the starting budget, and the next level of PU17–19 including any needed Abyss craft. Check skipped actions and real debits. For equal-cost comparisons or further levels supply explicit plans instead. On every active plan, `farmPowerPercent` measures the next farm's percentage change versus holding. The `netGainPercent` denominator is the sum of holding's entry and farm payouts. Its numerator includes changes to both payouts and subtracts raw hepteracts spent. A zero denominator returns null. Neither measure prices the future value of already held Abyss. The [controlled comparisons](../README.md#isolating-platonic-power) hold resources constant to isolate upgrade effects.

## Active income

By default the [runner](../estimate-fast-c15.cjs) uses [prepareActiveIncome](hs-c15-income.ts). The horizon includes C15 and must leave at least 60 seconds for the ordinary run. The purchase uses the existing wallet before entering C15. The gain relative to holding is the difference in entry payouts plus the difference in next-farm payouts minus the amount actually spent. This comparison assumes a zero payout on exiting C15. No passive-rate extrapolation is added to the active result.

- Before the first singularity, approximate research recovery and [talisman fortification](hs-c15-talismans.ts) from available fragments and an initial push projection. When C10 has no completions the game carries the previous timers through the reset. Keep those timers when comparing plans, including Chronos purchases.
- [Project the no-purchase push](hs-c15-control.ts) once from the ordinary player. Estimate recovered research from the current save. Simulate C10 through C6 then C1 through C5, warm-up sacrifices, and retries of incomplete challenges. Only pre-AOAG pushes include a late sacrifice for score. The projected growth sample replaces the historical replay input for pricing each plan.
- Rebuild the no-purchase farm first. Use its active level and projected state to price many manual options cheaply. Each finalist gets an independent adaptive scan and Method B refinement after applying the purchased levels, predicted C15 record, lower completions and ascension count earned on entry. The farm restores the original ant policy, accounts for the exit reset once and reprices the remaining time. It reuses the control's other C15 growth, including shards and rune XP. Both the projection and the protected comparison assume no automatic cube opening.
- Automatic selection keeps holding, leading gains, a low-cost choice, a high-record choice, a Platonic alternative and the leading plan that actually crafts both Chronos and a production forge. The reported winner is best among tested plans. An explicit plan list checks every distinct supported sequence. The output names unresolved purchases and reports the corruption for each result. A different level can win after buying. This is a fixed-horizon experiment, with extrapolation beyond 219 seconds and no time cost yet for executing long manual sequences.
- Project ordinary completions from the fresh farm. For a maxed R200 save with active cheapest-first research and automatic Obtainium, estimate the research the autobuyer recovers after reset. Rebuild Obtainium during the detailed simulation, including its corruption penalty and its effect on the Superior Intellect blessing. Manual challenge exits award particles after clearing the challenge. Neither observed completions nor C15 challenge counts supply a lower bound. Generated coin buildings can unlock upgrades during short visits, especially in C9 and C10.
- Run node scripts/experiments/hepteract/prototype/check-active-income.cjs after creating the manual controls and check-forges inputs. It uses [protected independent replays](../active-reference.cjs), opening an isolated offline game for missing cases. The 30 s C15 plus 60 s ordinary tests include holding, a Challenge purchase, PU17, PU18, PU19, Chronos and two Chronos/PU19 splits. On S250 the original passive farm failed C10. The active search found level 51, which beat both 50 and 52 in native controls. The 1% Abyss reserve split beat 10% for the tested double PU19 + Chronos plan. This comparison makes no claim about unexplored splits. See the [handoff](../README.md) for known precision limits.

## Validating the purchase search

[check-purchase-search.cjs](check-purchase-search.cjs) reads the completed snapshot CLI output for an indexed save. It checks that the imported game quotes the same steps, runs each finalist at its own predicted corruption and compares realised net gains against holding. It reports lost hepteracts and their share of the best tested net income. Ties lose zero. Supply a 60–219 second farm and an existing no-buy input for that save and push length. Missing paid game runs require the isolated harness. The checker cannot find a plan missing from the shortlist. Use explicit alternatives and neighbouring levels as independent challenges to the search.

```sh
node scripts/experiments/hepteract/estimate-fast-c15.cjs bcb2aba 30 - 90 > local/harness-out/selection.json
node scripts/experiments/hepteract/prototype/check-purchase-search.cjs local/harness-out/selection.json
```

See the [comparison results](../README.md#purchase-search-validation) for coverage and limitations.

## Historical fixed-level income

With --fixed, [income](hs-c15-income.ts) compares the entry payout plus the projected farm rate times the remaining seconds, less actual spending. The same calculation for holding is subtracted to get the gain. This assumes zero exit payout. The estimated record has the old record as a floor. The rate uses the measured control farm, changes to C15 rewards, corruption, Platonic levels and ascension speed. Fractional farm cycles and constant rates are assumed. The projection holds other farm progress fixed. It approximates the expected change in Infinite Ascent levels from offering and salvage changes. Whole-level rounding can reverse a close result. The output lists alternatives within the income effect of one such level.

## Fixed-level validation on offline 4.4.2

[Purchase checks](check-forges.cjs) verified 43 distinct manual sequences across ten saves. [Income checks](check-manual-income.cjs) used only the no-purchase input to predict each alternative. See measurements (local output c15-validation/manual442/income-checks.json). All 43 sequences matched native wallet balances, costs, expansions and Platonic levels. PU15 and PU20 transitions require native progression checks. The other 41 visits were scored. Two pre-AOAG controls (S250 and S290) did not complete C10 on the ordinary farm. The historical --fixed mode withholds an income ranking there. The active search now handles S250. S290 is an Exalt and remains outside its scope.

| At entry | Saves with farm | Plans compared with holding | Worst score error across scored plans | Worst farm rate error | Exact winning plan |
|---|---:|---:|---:|---:|---:|
| Before AOAG | 5 | 31 | 1.370% | 0.755% | 26/30 |
| After AOAG | 3 | 8 | 0.0465% | 0.0638% | 18/18 |

The six horizons per save are 5, 15, 30 and 60 minutes and 4 and 24 hours. They reuse the measured rates. Each comparison is among the manually replayed plans for that save. The default search may include additional unverified allocations. Holding won every post-AOAG comparison, so these saves provide little evidence for choosing between two profitable post-AOAG purchases.

- At S289 before AOAG, Challenge was recommended too early at 15 minutes. Its farm had one fewer Infinite Ascent level than holding. The loss was 0.1561% of the best projected net income.
- At S293 before AOAG, the 1, 4 and 24 hour choices agreed on Challenge plus Abyss for PU17. The predicted split kept less Abyss and earned one fewer Infinite Ascent level. The largest loss was 0.1159%. At one hour the native projection gained 4.735e32 hepteracts over holding with the best tested split and 4.537e32 with the predicted split. Challenge alone gained 2.405e32.
- At S291 before AOAG, Chronos won at all six horizons. These measurements describe the specific saves and controls. They do not establish a general buying order.

Run the manual checks after preparing the cached no-buy controls. Pass --capture to check-forges only to populate missing paid replays.

```
node scripts/experiments/hepteract/prototype/check-forges.cjs
node scripts/experiments/hepteract/prototype/check-manual-income.cjs
```

For a manual retest load a copy of S293 pre-AOAG (483d704) in offline 4.4.2. Turn off automatic ascension, forge spending, Platonic purchases and Max Platonic. Under Cubes, open Platonic Upgrades and click PU18 once. The level should move from 2 to 3, Abyss from 541405104372416 to 296213378467405, and raw hepteracts should stay at 2.5654585518472516e32. A second level, a different debit or an automatic craft is a failure. Reload before testing another branch.

## P4x4 and Hyperflux

The income calculation now includes the effective Hyperflux factor from each payout's calculation snapshot. The separate [paired replay check](../c15-hyperflux-check.cjs) uses S250 with automatic challenge cycling enabled for a positive ordinary farm, cube opening disabled, and either the original Hyperflux investment or a test copy with that investment zeroed. Each pair compares holding with funding one P4x4 level via manual Abyss crafting. At 120 C10 completions, measured farm income rose 14.15% with Hyperflux and 6.61% without. The model predicted 14.00% and 6.55%. These four branches are separate from the 43-plan benchmark.

Run `node scripts/experiments/hepteract/c15-hyperflux-check.cjs` to check the cached results. If a capture is missing, `--capture-one` runs one missing branch in its own offline process. The C15 prediction overlay appends its extra exports to the Live prediction module through read-overlay.cjs so that the ranking code remains shared.

## Earlier score and automatic purchase benchmarks

The remaining sections describe the earlier experiments. Their purchase order, per-plan native entries and optional no-push comparison differ from the manual runner above.

### Direct C15 reward

The native comparisons (local output c15-validation/sweep442/summary.json) cover 54 distinct save files at 14 singularities. The game used 25 ms ticks and 30 s pushes. Each set compares no purchase with the available purchases among Challenge and an equal budget split between Accelerator, Accelerator Boost and Multiplier. The budget was 75% of the indexed wallet, except for an initial S288 post-AOAG pilot at 90%. Two very small wallets were used for the no-purchase test only. Of 104 attempts, 67 spent hepteracts. The 37 zero-spend attempts were excluded. The game can fill only part of a budget.

- The fast score gave a top direct hepteract multiplier in all 39 sets with a purchase. 28 sets had both purchases. In six sets the existing record held for every option. In three others no purchase and the production trio earned identical scores.
- The model ordered 94 of 95 pairs correctly, counting equal rewards as ties within 1e-12 relative precision. On S293 pre-AOAG the production trio and no purchase swapped places. The native difference was 0.00121% of the direct multiplier. Challenge still led that set.
- These comparisons use the existing record as a floor before calculating the reward. They exclude purchase costs and other sources of income. The native income check below addresses those separately.

### Net hepteracts

Two S293 saves, one before and one after AOAG, had a separate test of all seven individual forges. Each branch used the same maximum budget on that save. Chronos spent zero on both, leaving six distinct paid alternatives each. Compare buying and holding with or without a 30 s push. Use the actual cost and payouts, followed by the measured rate of a 30 s farm under that branch's conditions. Holding and farming immediately is always eligible.

The direct multiplier test (local output c15-validation/sweep442/rankings.json) held every other farming factor fixed. On the pre-AOAG save, the winner changed for seven one-second horizons near break-even points. The largest loss was 0.00490% of projected native income. Post-AOAG decisions agreed throughout.

The second test substitutes the predicted coin total just before manual exit. It restores the original record and lets the game recalculate rewards and run the subsequent farm. The checks require matching initial visits, unchanged farming controls, correct purchased amounts and the predicted reward on exit. Each time horizon extrapolates the same measured rates. Adjacent seconds are not independent game tests.

The native farming replays using predicted scores (local output c15-validation/sweep442/rankings-predicted.json) agreed at 5, 15, 30 and 60 minutes and at 4 and 24 hours on both saves. Pre-AOAG the selected action changed at 800–801 s, 1782–1790 s and 1890–1891 s. The largest loss was **0.00937% of projected net income** at 1782 s. The predicted score favoured buying Abyss and pushing. Native preferred pushing without purchasing. Post-AOAG there was no change anywhere from 60 s through 86400 s.

| Horizon | Pre-AOAG decision | Post-AOAG decision |
|---|---|---|
| 5 min | Farm immediately | Farm immediately |
| 15 min | Push without spending | Farm immediately |
| 30 min | Buy Abyss and push | Farm immediately |
| 1 h | Buy Challenge and push | Farm immediately |
| 4 and 24 h | Buy Challenge and push | Push without spending |

This tests whether the C15 estimate alone changes the purchase decision. The farming replays still use native progression, and the income calculation assumes constant rates and fractional farm cycles. The two example budgets were 2.5e32 before and 8e167 after AOAG. Check more income scenarios at other singularities and budgets before treating these examples as general recommendations.

## Raw visit score accuracy

| AOAG at entry | Saves | No purchase | Challenge | Trio | Median absolute error | Worst absolute error |
|---|---:|---:|---:|---:|---:|---:|
| Before | 29 | 29 | 17 | 17 | 0.0515% | 1.376% |
| After | 25 | 25 | 14 | 19 | 0.00000082% | 0.0465% |

All 121 scores converged. The largest error in the direct multiplier was 0.1431% before and 0.00247% after AOAG. C3 and C10 counts matched in every case. The 2% score check is a regression test for these captures. Ranking and the income lost by picking an alternative are the decision criteria.

| Singularity | Pre-AOAG saves | Post-AOAG saves |
|---|---:|---:|
| 51 | 0 | 1 |
| 250 | 1 | 0 |
| 257 | 1 | 0 |
| 272 | 0 | 1 |
| 275 | 1 | 0 |
| 280 | 0 | 1 |
| 284 | 1 | 0 |
| 285 | 0 | 1 |
| 288 | 4 | 1 |
| 289 | 2 | 4 |
| 290 | 6 | 4 |
| 291 | 6 | 4 |
| 292 | 3 | 4 |
| 293 | 4 | 4 |

The sample includes all indexed pre-AOAG saves and up to four post-AOAG saves per singularity, ordered by score. One save already inside C15 was excluded. Save files may be related and most are late game. Development included investigating outliers in this set. Results are descriptive, without a guarantee for other saves, strategies, game versions or budgets.

## Historical score model and limits

[estimateC15Push](hs-c15-settled.ts) starts with the candidate's actual C15 entry. The capped path assumes cheapest-first automatic research, capped lower challenges and settled production. It used entry alone for 55 of 58 post-AOAG comparisons. The other three came from S51.

Before AOAG and for uncapped production, prepare one no-purchase control for that save, duration and policy. The growth sample includes research, ants, fragments, rune investment, lower completions and the stats around the final sacrifice. It omits the native score, record, coins, buildings, forge balances and production rates. Rebuilding the no-buy score is a reconstruction check. The paid estimates use only their own entries plus the shared control.

The push does C10 through C6, then C1 through C5, warm-up sacrifices, and retries unfinished challenges after gains. A late sacrifice for score is reserved for pre-AOAG. A C6 retry can beat the final hold. The reported final completion counts stay separate from the counts at peak score.

The model projects additional C3 and C10 completions, approximates C4 and C5, and recalculates ant speed, free upgrades and worker purchases. Reborn ELO can unlock masteries during a long ant run before the next sacrifice erases them. The last offering reward pays for whole blessing levels before spirits. Very large changes receive another pass through reward feedback. Automatic recording follows earned scores before extrapolating near convergence, which avoids skipping a reachable plateau. This reduced the S289 Challenge error from 7.86% to 0.06% and the large S250 Challenge error from 12.62% to 0.25%.

A candidate that changes unsupported platonic progression still needs a native run. PU17 and PU18 are handled because ordinary corruption is overridden inside C15 and the candidate's PU18 is used for shard production. The additional regression cases (local output c15-validation/growth-comparison.json) include 120 s pushes and two plans refused after PU20 changed. For the current standalone farm see [active income](#active-income). Significant changes to the build, automation or farming duration need new measurements.

## Reproduction

Run from the repository root. Inputs and captures stay private. The native scripts depend on the existing local 4.4.2 replay harness and cached bundle. The first command resumes missing captures. The ranking scripts reuse existing captures.

```
node scripts/experiments/hepteract/c15-sweep.cjs --all
node scripts/experiments/hepteract/prototype/typecheck.cjs
node scripts/experiments/hepteract/prototype/test-c15-production.cjs
node scripts/experiments/hepteract/prototype/compare-c15.cjs
node scripts/experiments/hepteract/prototype/check-sweep.cjs
node scripts/experiments/hepteract/c15-ranking.cjs
node scripts/experiments/hepteract/prototype/check-rankings.cjs
node scripts/experiments/hepteract/c15-ranking.cjs --predicted
node scripts/experiments/hepteract/prototype/check-rankings.cjs --predicted
```

For a manual retest load a copy of the corresponding S293 save in an offline 4.4.2 game. Disable automatic ascension and automatic forge spending. Open Challenges and enter C15. Follow the push order above and check the score before exit separately from the credited record afterward. Manual timing varies. For exact values use a 30 s native replay at 25 ms. Without purchases the pre-AOAG visit reaches 6.426082414545066e33 and the post-AOAG visit reaches 2.369078372245564e129. The post-AOAG record must remain 2.3690783826032494e129. A lower record on exit or a sacrifice for score with AOAG is a bug.

## Ordinary farming

The private [farm calculator](hs-c15-farm.ts) takes a normalised player and the game calculation context. No native replay, farm rate or C15 control is needed. The standalone command reads a current GDS snapshot or the initial player in a saved ordinary replay. Old saves need migration by the game first. The command uses the offline account context. Durations and levels here are experimental controls for validation.

```
node scripts/experiments/hepteract/estimate-farm.cjs local/harness-out/corr-iteration/2aca985-63-4100.json 60 63
node scripts/experiments/hepteract/estimate-farm.cjs local/harness-out/corr-iteration/722e093-45-4100.json 60 current
node scripts/experiments/hepteract/prototype/check-farm.cjs --search
```

- `farmPayout` prices the current timer including the raw corruption unlock, C10 gate, cube bank, shared cube effects, rewards, One Mind, Tau, cap and rounding. Missing GDS cube effects use game formulas and adjusted levels. The 10 manual-control saves and 43 purchase branches give 106 checks across entry and ordinary farming, including 10 zero payouts. Relative differences were below 2e-15.
- `forecastFarm` projects one separate active run. It preserves current loadout and spending, credits ascension count, recomputes campaign tokens from C10, and never adds the prior hepteract payout to the new one. It assumes no cube opening, spending, or change in C11–15. Exalt forecasts are blocked. The search uses the Live adaptive scan and Method B with the private production overlay. By default the standalone command excludes observed completions. Three half-second visits per challenge and a longer fourth pass include 0.1 s gaps. The private overlay exposes the visit schedule and projected growth state. Above 219 seconds the model holds stats and speed constant and extends the timer. This is unverified for long runs.
- Four pre-AOAG saves at 60 and 219 s gave a worst absolute payout error of 0.11% at the selected levels. S250 got C10 to 120 with active loops. Three post-AOAG saves stored Infinity for ascension shards. Their six forecasts assumed a repeat at the same capped level and had up to 1.25% error. They cannot establish accuracy for harder levels or uncapped starts. The CLI labels these estimates and refuses a level search. Tests use actual resets in the offline 4.4.2 game with purchases and cube opening disabled.
- The farm adviser and mod share the [timer policy](../../../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-sacrifices.ts). The adviser compares the saved timer and two early manual sacrifices at the same level. No-sacrifice controls remain available for old replay checks. On S291 a 0.1 s timer warranted advice, while 0.5 s and 1 s did not. The capped repeat fallback can only approximate immediate sacrifice effects.

- Starting from S291 at level 0, the search selected 63, the best native result across levels 55–65. Relative payouts from 55–65 matched within 0.01 percentage points. The old level 64 estimate was 74.62% of the winning payout. Both the new model and game give 28.92% and 109 C10 completions. At 65 both give zero with no C10. The remaining C8 and C9 misses there do not affect that payout. The two S293 runs one level above their respective optima both differed by one C9 completion and matched C10. The level 61 payout was 0.57% low and the level 59 payout 0.44% high.

The main causes were buying ant upgrades with crumbs the game had already sacrificed and carrying talisman materials and Constant Upgrade 9 shard credit through an ascension. Resetting those stocks requires simulating their new supply from auto-potions, automatic purchases and ant sacrifices. See the [growth model](../../../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-growth.ts). On S291 a direct 60 s run at level 64 yielded C10 109 with immediate sacrifices and 130 with them off. The simulator got both counts, with respective payout errors of −0.01% and +1.76%. Compare switches at the intended level because the improvement can be much larger at a challenge cutoff. The full search takes seconds and should be reused across candidates. The manual C15 runner uses that search for its finalists.
