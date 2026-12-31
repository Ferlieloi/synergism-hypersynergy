// Upgrades.ts unlocks the generator groups by progression. An upgrade
// missing from the outgoing run can still be bought after the reset.
export function generatorUnlocked(i: number, unlocks: {prestige: boolean; generation: boolean; transcend: boolean}) {
    if (i < 101 || i > 120) return false;
    return i === 101 ? unlocks.prestige : i <= 105 ? unlocks.generation : unlocks.transcend;
}

// Synergism.ts generation runs once per 50 ms autobuy. Higher tiers feed
// lower ones in the same pass. U105 uses only purchased workers.
// All balances here are in log10 units except the purchased buildings.
export function advanceCoinGenerators(remainder: number, seconds: number, owned: readonly number[],
    generated: number[], upgrades: readonly number[], add: (a: number, b: number) => number): number {
    const passes = Math.floor((remainder + seconds + 1e-9) / .05);
    for (let pass = 0; pass < passes; pass++) {
        for (let i = 4; i > 0; i--) {
            if (upgrades[105 - i]) generated[i-1] = add(generated[i-1], add(Math.log10(owned[i]), generated[i]));
        }
        if (upgrades[105]) generated[4] = add(generated[4], Math.log10(owned[0]));
    }
    return remainder + seconds - passes * .05;
}
