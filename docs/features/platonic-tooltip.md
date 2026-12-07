# Platonic upgrade time (`HSPlatonicUpgradeTime`, `hs-modules/hs-hepteracts/hs-platonic-upgrade-time.ts`)

Created by `HSHepteracts`. Adds "[HS] Time until next level" and the longest requirement to the hovered Platonic
upgrade's description: the cube costs (plus the Wow! Cubes and Hepteracts that the Abyss hepteracts still to craft
cost) against the owned amounts and the ascension income (`HSAscensionIncome`).

- **The time follows the cubes only.** Offerings and Obtainium are reported when short.
  The timer shows a duration, "ready now", "ready after ascending" when the pending ascension covers the cubes,
  or "unknown" when only Offerings or Obtainium are short.
- **Abyss crafting and expansion are explicit steps.** The ETA counts raw Hepteracts and Wow! Cubes needed to craft
  the missing units, including any capacity consumed by expansions. Once the inputs are owned, readiness says
  "ready after crafting Abyss Hepteracts" or "ready after expanding and crafting Abyss Hepteracts".
- **The patched game supplies the exact price and affordability.** The tooltip reads the game quote alongside the
  refreshed balance. Older loaders and bookmarklets use the rounded display and game cost colours.
- **Exalt 7 overtime is warned about, never modelled**: "(Exalt 7 overtime: will take longer)", only after a finite
  duration. Being in Exalt 7 past its time limit is rare, and Exalt 7 is a speedrun with no time to read tooltips.
- **Exalt 10 uses the observed pace of the ascension clock.** The current-loadout rate multiplies the usual rate by red-bar time earned divided by elapsed real time. The forecast needs some earned time and uses the average across the current ascension, including any earlier loadout changes.
- **Time with Exalt 10 loadouts** appears when the required slots are selected in Mod Settings → QoL → Hepteracts. The Bar fills slot supplies the expected ascension time per real second. The Cubes slot values both earned and future ascension time. The ESR2 slot prices the next Platonic level and any Abyss crafting. A Cubes slot with ESR2 also prices the purchase, and disables the separate ESR2 selector. Hovering evaluates calculation snapshots and leaves the active tree and bars alone.
- The second estimate uses the native single-level quote with the selected loadout's Platonic cost penalty. Its cube forecast starts from the current payout and models the change from the Cubes loadout, with Platonic Tau when unlocked. It assumes the same challenge completions and account state throughout. A loader without the projected quote still shows the current-loadout estimate.
- **Exalt 3 needs no fix**: late-game ascension rewards grow linearly with ascension time and its penalty only changes
  at an ascension, so "stay in this ascension, then ascend once" is exact.
- Built and reverted for the simpler version: an "Abyss crafting locked" case
  (`challenge15Exponent` < 1e16, never shown to be reachable), and "unknown (income not read)" instead of ∞ (only when
  header elements are missing, which is already logged). Merging every short-but-untimed cost into one list was
  offered and not taken.
