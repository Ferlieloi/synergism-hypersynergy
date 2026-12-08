import type { QuarkLedgerCategory, QuarkLedgerQuote } from '../../../types/hs-game-bridge';

const QUARK_SWAP_COOLDOWN_MS = 30 * 60_000;
const QUARK_SWAP_MIN_GAIN = 0.01;
const QUARK_EXPIRY_WINDOW_MS = 1_500;

type CategoryTotals = Record<QuarkLedgerCategory, number>;
type CollectionMode = 'deadline' | 'normal';

export function quarkLedgerDebt({ rows }: QuarkLedgerQuote): CategoryTotals {
    const debt = { primary: 0, miscellaneous: 0 };
    for (const row of rows) debt[row.category] += Math.max(0, row.awarded - row.projected);
    return debt;
}

/** Additional payable whole Quarks over what the active tree can settle. The game floors each category separately. */
export function extraQuarksFromLoadout(active: QuarkLedgerQuote, loadout: QuarkLedgerQuote): CategoryTotals {
    const current = { primary: 0, miscellaneous: 0 };
    const projected = { primary: 0, miscellaneous: 0 };
    const loadoutBySource = new Map(loadout.rows.map(row => [row.key, row.projected]));
    for (const row of active.rows) {
        const payable = Math.max(row.awarded, row.projected);
        current[row.category] += payable;
        projected[row.category] += Math.max(payable, loadoutBySource.get(row.key) ?? 0);
    }
    return {
        primary: Math.max(active.credited.primary, Math.floor(projected.primary))
            - Math.max(active.credited.primary, Math.floor(current.primary)),
        miscellaneous: Math.max(active.credited.miscellaneous, Math.floor(projected.miscellaneous))
            - Math.max(active.credited.miscellaneous, Math.floor(current.miscellaneous)),
    };
}

export function quarkCollectionMode(elapsedMs: number, deadline: boolean, deadlinesOnly: boolean): CollectionMode | undefined {
    if (deadline) return 'deadline';
    if (!deadlinesOnly && elapsedMs >= QUARK_SWAP_COOLDOWN_MS) return 'normal';
}

export function shouldCollectQuarks(gain: CategoryTotals, credited: CategoryTotals, mode: CollectionMode): boolean {
    const qualifies = (category: QuarkLedgerCategory) => Number.isFinite(gain[category]) && gain[category] >= 1
        && (mode === 'deadline' || gain[category] >= credited[category] * QUARK_SWAP_MIN_GAIN);
    return qualifies('primary') || qualifies('miscellaneous');
}

/** One collection covers all active bonuses expiring within the same window. */
export function pendingBonusExpiry(ends: number[], now: number, lastExpiry: number): number | undefined {
    return ends.reduce<number | undefined>((latest, end) => end > Math.max(now, lastExpiry) && end <= now + QUARK_EXPIRY_WINDOW_MS
        ? Math.max(latest ?? end, end) : latest, undefined);
}
