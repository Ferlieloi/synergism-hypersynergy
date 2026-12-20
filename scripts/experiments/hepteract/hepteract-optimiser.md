# Hepteract optimiser handoff

Working design, 20 December 2026. Start here for the intended player experience. See the [C15 prototype and validation notes](prototype/README.md) for what runs today. The prototype uses Live 2.15.2a and offline Synergism 4.4.2. It lives outside the shipped mod. Save data and native captures stay local and git-ignored.

## What the optimiser should decide

**Before AOAG, minimise real time to the first level of Antiquities of the Ant God.** P4x5 unlocks the rune. Check that the player can actually purchase its first level. After AOAG, maximise long-term hepteracts net of spending. C15 score only matters through its consequences. Start with ordinary singularities. Special Exalt rules, particularly Limited Ascensions, come later.

1. While farming, passively recommend when to ascend and what the expected payout would buy. Use current stock plus the pending reward once, accounting for any spending on reset. Never ask the player to pick an ascension length. Keep the target time stable between meaningful state changes.
2. After an actual ascension, search again from the resources and upgrades really present. Players may ascend much earlier or later than predicted. Give precise manual steps, including crafts, expansions, Platonic purchases, any loadout changes and whether to push C15. The optimiser is advisory.
3. Consider continuing the current run, ascending and holding everything, partial spending and saving for a later threshold. Compare complete sequences. An affordable purchase can delay a better one. Charge for the balance consumed by expansion and the refill needed to make it worthwhile.
4. Require at least 60 seconds of total real time per recommended farming ascension. At 50 seconds elapsed that leaves 10 seconds. Allow an earlier final ascension that reaches AOAG. Always show the mathematical optimum and offer a less frequent alternative when the time lost is negligible. Determine the tolerance experimentally.
5. If repeated investment in one forge wins, give a **target balance, additional amount and estimated time**. The target can be below capacity. Explain what changes there and let the player choose the cadence. If repeated early purchases accelerate filling, distinguish a single wait from the faster repeated-purchase estimate.
6. Compare pushing C15 now, after several purchases, or skipping it. Include the real time taken, earned record floor and actual payouts. AOAG is never bought inside C15. Allow a push even without spending.
7. Prefer a worker and event-driven recalculation. Refresh on ascension, material production changes, purchases, record improvements, affordability thresholds, loadout changes and **bell activation or expiry**. A countdown alone should not restart the search.

## How players approach the grind

These are experienced-player observations. Use them to construct realistic alternatives and test them against the game. They are not proofs of optimal play.

- **Ordinary farming** typically takes one to three passes through C1–10. Earlier saves may need ant runs for offerings, rune growth, talisman shards and their bonuses, followed by another challenge pass. Offerings often constrain shard purchases. Research is usually maxed by this stage. Check the actual state before assuming caps. C11–14 usually stay capped until a milestone raises them.
- **Corruption** usually starts at the hardest level that still caps C10. Test harder levels even if C10 loses completions. Compare actual hepteract income after rebuilding challenges, research and runes. The [corruption predictor](../../../docs/features/corruption-predictor.md) can recommend 30 from level 0 and then 32 from a developed level-30 state. See the [controlled S291 study](corr-iteration/README.md) for a reproduced shortlist error and two tested approaches. Re-evaluate neighbours under matched progression before attributing the difference to purchases.
- **Ascension timing** often follows a Chronos refill or expansion, another expansion, or an affordable Abyss-funded Platonic level. Pre-AOAG runs range from hours to roughly a week. Cadence can slow from minutes to days, including a long final push. After AOAG, intense early activity often gives way to days between ascensions. These are useful test cases, never imposed intervals.
- **C15** is commonly pushed after buying Challenge. The value of Accelerator, Accelerator Boost and Multiplier is uncertain. Test them individually and in combinations. In C15 use lower challenge passes, warm-up ant sacrifices and retries. Reserve long sacrifices for score for pre-AOAG. Keep this policy separate from the ordinary farming loop.
- **AOAG** is reported to be limited by raw hepteracts for Abyss in ordinary play. Use this as a testable shortcut. Verify every requirement and secondary cost. Compare maximising early income then switching to AOAG timing against longer searches, particularly around the final purchase. Measure time lost to AOAG, including waiting, instead of judging by score error alone.

## Platonic milestones

Assume affordable non-Abyss levels are taken as they become available. Players often disable the Platonic autobuyer after Omega and choose the Abyss purchases manually. This is a planning policy. The game's actual autobuyer scans all eligible levels in order and can spend Abyss. Manual and automatic prices differ for Offerings and Obtainium. Inspect actual post-reset holdings before pricing more steps.

| Upgrade | What to model and test |
|---|---|
| Omega, PU15 | Major transition. In normal play raises C11–14 caps by 20. Retry them, often immediately completable late game. In One Challenge Caps the game returns a cap of one before this increase. The suggestion to skip Omega in that Exalt remains unverified. |
| P4x1, PU16 | No Abyss cost. Include when affordable and account for powder effects. |
| P4x2, PU17 | Adds 0.2 free corruption levels per level. Recompute ordinary farm rewards even if C15 score barely changes. |
| P4x3, PU18 | Affects constant upgrades. Players often buy when cheap. Its marginal value remains an open question. |
| P4x4, PU19 | Improves Chronos scaling and raises the Hyperflux multiplier. Check the effective Ambrosia loadout and whether Hyperflux is disabled. Compare buying several levels with saving for P4x5. |
| P4x5, PU20 | Include the Abyss shortfall, expansion losses, cube costs and the first rune purchase. Avoid consuming saved Abyss if it delays AOAG. |

Use the [Platonic timer](../../../docs/features/platonic-tooltip.md) for its cost and waiting logic. It flags short Offerings and Obtainium without timing them. Its live header reads are unsuitable for evaluating thousands of hypothetical states. The [Distributor](../../../docs/features/hepteract-distributor.md) and shared forge state helpers already handle reserves, capacity and loadout considerations.

## Loadouts, reserves and the screenshot baseline

- Assume a strong cube loadout at payout. Price purchases separately. Compare staying on the same tree with ascending on SR1 + cubes then switching to SR2 to buy upgrades and crafts. SR2 + cubes may already be best when affordable. Account for lost Ambrosia bar progress. Show the assumed strategy and consider an optional switch preference. A cheaper purchase tree must not retroactively improve the previous payout.
- Exclude the Quark forge and passive quark accumulation from the search. Some players keep raw hepteracts and other cube currencies for Ambrosia quark and luck bonuses. Both use the sum of held currency **digit counts**. Test balances immediately around powers of ten. A raw hepteract reserve differs from retaining crafted Abyss for salvage. Keep these separate from strategic saving for a future purchase. No universal reserve size has been agreed.
- The example late-game Distributor screenshot spends **3% of spendable stock on Overflux Orbs first**. Its remaining targets are ratios of final forge balances valued at their conversion costs. They are neither percentages nor a prescribed optimum.

| Chronos | Hyperrealism | Challenge | Abyss | Accelerator | Accelerator Boost | Multiplier |
|---:|---:|---:|---:|---:|---:|---:|
| 80 | 4 | 20 | 4 | 4 | 4 | 4 |

Use that configuration as a comparison strategy. Orb spending is unresolved. Compare zero, the example and other amounts, including powder from purchases where unlocked. Check whether each effect advances the current objective. Do not silently convert the screenshot into defaults.

## Where to resume

1. Method B and P4x4 Hyperflux are in place. The private [standalone farm prototype](prototype/README.md#ordinary-farming) calculates current payout and an active next run. S250 reached 120 C10 with active loops. S290 is an Exalt. When a 0-second auto-sacrifice timer hurts farming, warn the player to turn it off for the farm. Keep the current setting in the baseline. Do not change settings or apply that advice to a C15 push.
2. Before connecting farming to the [manual runner](estimate-fast-c15.cjs), test how changes in the C15 record and purchases shift the farming optimum, especially near the C10 cutoff. Develop a cheap per-candidate comparison for a shortlist. Avoid running the full search for every purchase. Handle post-AOAG shard precision, real campaign progression and active farming under both sacrifice settings. Price the outgoing ascension once, then spend from that wallet. The current manual search spends existing stock before C15 and still uses one native no-buy replay per save and duration.
3. Remove the remaining pre-AOAG native growth dependency, handle Omega and PU20 transitions explicitly, and test the timing search against complete native sequences. The 60-second minimum applies to farming recommendations, distinct from the existing 30-second C15 benchmarks.
4. Seek earlier ordinary pre-AOAG saves when available. Current indexed pre-AOAG examples outside challenges start at S250 and skew late. Test short and long runs, reserve thresholds, partial fills, differing loadouts and profitable post-AOAG purchases. Keep saves private. For the offline harness, check account-dependent bonuses before interpreting absolute timings.

Source checks used the local game source in `game/SynergismOfficial-master/src/`, especially `Challenges.ts`, `Platonic.ts`, `Runes.ts`, `Hepteracts.ts`, `Statistics.ts`, `Calculate.ts`, `BlueberryUpgrades.ts`, `Utility.ts` and `Reset.ts`. Check the deployed bundle when versions differ.
