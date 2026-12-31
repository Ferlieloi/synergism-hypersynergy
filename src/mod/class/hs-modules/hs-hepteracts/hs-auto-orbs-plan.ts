// Vanilla Calculate.ts: generousOrbsLevels and calculateBaseCubeQuarkMultiplier.
const GENEROUS_ORBS_LEVELS = [1, 5, 10, 25, 50, 100, 200];
export const ORB_COST = 250_000;
export const MAX_ORB_SPEND_FRACTION = 0.001;

/** The total Orb balance at which the base cube-to-quark multiplier reaches its cap. */
export function cappedOrbBalance(highestSingularityCount: number): number {
    if (!Number.isFinite(highestSingularityCount) || highestSingularityCount < 0) return 0;
    const cap = 3 + GENEROUS_ORBS_LEVELS.filter(level => highestSingularityCount >= level).length;
    return Number(`1e${10 * (cap - 1.5) + 3}`);
}

/** A whole-number purchase, up to the bonus cap and within 0.1% of the current raw stock. */
export function autoOrbPurchase(highestSingularityCount: number, orbs: number, hepteracts: number): number {
    const target = cappedOrbBalance(highestSingularityCount);
    if (!target || !Number.isFinite(orbs) || orbs < 0 || !Number.isFinite(hepteracts) || hepteracts <= 0) return 0;
    const budget = hepteracts * MAX_ORB_SPEND_FRACTION;
    let missing = Math.max(0, Math.floor(target - orbs));
    // Avoid buying one float step beyond the target when the subtraction rounded up.
    if (orbs + missing > target) missing = Math.max(0, Math.floor(missing - Math.max(1, missing * Number.EPSILON)));
    let amount = Math.min(missing, Math.floor(budget / ORB_COST));
    const safe = (count: number) => {
        const cost = count * ORB_COST;
        // Both the transaction's nominal cost and the rounded subtraction performed by vanilla must fit.
        return cost <= budget && hepteracts - (hepteracts - cost) <= budget;
    };
    if (!safe(amount)) {
        // Allow one stock-relative float step for the game's subtraction at very large balances.
        amount = Math.min(missing, Math.floor((budget - hepteracts * Number.EPSILON) / ORB_COST));
    }
    return amount > 0 && safe(amount) && orbs + amount > orbs ? amount : 0;
}
