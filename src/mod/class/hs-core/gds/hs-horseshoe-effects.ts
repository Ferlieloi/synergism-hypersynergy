export function horseShoeRuneEffects(level: number) {
    return {
        ambrosiaLuck: 2 * level,
        redLuck: 2 * level / 5,
        purpleHoneyLuck: level / 5,
    };
}

export function horseShoeSingularityPenalty(runeLevel: number, shopLevel: number): number {
    return 1 - Math.min(300, runeLevel * shopLevel) / 1000;
}
