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
- **Exalt 3 needs no fix**: late-game ascension rewards grow linearly with ascension time and its penalty only changes
  at an ascension, so "stay in this ascension, then ascend once" is exact.
- Built and reverted for the simpler version: an "Abyss crafting locked" case
  (`challenge15Exponent` < 1e16, never shown to be reachable), and "unknown (income not read)" instead of ∞ (only when
  header elements are missing, which is already logged). Merging every short-but-untimed cost into one list was
  offered and not taken.
