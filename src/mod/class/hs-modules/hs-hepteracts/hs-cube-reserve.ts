import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';

export const OPENABLE_CUBES = ['wowCubes', 'wowTesseracts', 'wowHypercubes', 'wowPlatonicCubes'] as const;
type Cube = typeof OPENABLE_CUBES[number];

// Both Cubes-to-Quarks and Cubes-to-Luck use the number of digits per
// balance. Match the game's digitCount, including its rounding near 10^n.
export function cubeSurplus(key: Cube, stock: number, player: Pick<GameData, 'highestSingularityCount' | 'challengecompletions'>) {
    if (!(stock >= 1 && Number.isFinite(stock) && player.highestSingularityCount >= 10)) return 0;
    const required = { wowCubes: 0, wowTesseracts: 11, wowHypercubes: 13, wowPlatonicCubes: 14 }[key];
    if (required && !player.challengecompletions[required]) return 0;
    const reserve = 10 ** Math.floor(Math.log10(stock));
    const spend = Math.floor(stock - reserve);
    if (!(spend > 0)) return 0;
    // Subtracting a rounded large spend can undershoot the reserve by
    // one unit of floating-point precision. Round the debit down then.
    return stock - spend >= reserve ? spend : Math.max(0, Math.floor(spend - stock * Number.EPSILON));
}

// Panel hint only. In the last 1% before a digit change, flag an
// opening large enough to add at least the existing Platonic blessings.
// This never changes the chosen time, reserve or purchase.
export function platonicOpeningThreshold(p: GameData, pending?: number) {
    if (pending == null || !(pending > 0)) return;
    const bank = Number(p.wowPlatonicCubes) + pending;
    if (!(bank >= 1 && bank < 1e300)) return;
    const next = Math.floor(Math.log10(bank)) + 1;
    if (bank < .99 * 10 ** next) return;
    const spend = cubeSurplus('wowPlatonicCubes', bank, p);
    if (!spend || !p.platonicBlessings) return;
    const existing = Object.values(p.platonicBlessings).reduce((a, b) => a + b, 0);
    if (spend >= existing) return next;
}

// Each hybrid scales linearly with total digits. Compare relative changes
// in the two rewards independently, using the stronger incentive to hold.
export function cubeDigitGain(api: HSGameDataAPI) {
    const digits = api.calculateTotalCubesExp();
    if (!(digits > 0)) return 0;
    const quarks = api.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaCubeQuark1').quarks;
    const luck = api.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaCubeLuck1').ambrosiaLuck;
    const base = luck > 0 ? Number(api.luck.calculateLuck().luckBase) : 0;
    return Math.max(quarks > 1 ? (quarks - 1) / quarks : 0, base > 0 ? luck / base : 0) / digits;
}

// A long established farm may have vastly more blessings than its current
// payouts. Compare relative growth before diminishing returns, including
// free lower-tier openings. Credit a retained surplus only for the fraction
// of the distance to the next digit that it saves at a steady earning rate.
export function smartCubeCount(key: Cube, stock: number, p: GameData, digitGain: number) {
    const spend = cubeSurplus(key, stock, p);
    if (!spend || !(digitGain > 0) || stock >= 1e300) return spend;
    const next = 10 ** (Math.floor(Math.log10(stock)) + 1);
    const benefit = digitGain * (spend / (next - stock + spend));
    const r = p.researches, u = p.cubeUpgrades;
    const total = (blessings: object) => Object.values(blessings).reduce((a: number, b: number) => a + b, 0);
    const growth = (amount: number, blessings: object) => amount > 0 ? amount / Math.max(1, total(blessings)) : 0;
    // Use the maximum possible free Hypercubes from Platonics. This errs
    // toward opening if a lower tier could still gain appreciably.
    const plat = key === 'wowPlatonicCubes' ? spend : 0;
    const hyper = key === 'wowHypercubes' ? spend : plat;
    const tess = key === 'wowTesseracts' ? spend : Math.floor(hyper * 100 * r[183]);
    const cubes = key === 'wowCubes' ? spend : Math.floor(tess * 12 * r[153]);
    const awards = cubes * (1 + r[138] / 1000) * (1 + .8 * r[168] / 1000) * (1 + .6 * r[198] / 1000)
        * (1 + [13, 23, 33].filter(i => u[i] === 1).length / 20);
    const opening = growth(plat * (u[64] ? 1.0001 : 1), p.platonicBlessings)
        + growth(hyper, p.hypercubeBlessings) + growth(tess, p.tesseractBlessings)
        + growth(Math.min(awards, Math.max(0, 1e300 - total(p.cubeBlessings))), p.cubeBlessings);
    return opening < benefit ? 0 : spend;
}
