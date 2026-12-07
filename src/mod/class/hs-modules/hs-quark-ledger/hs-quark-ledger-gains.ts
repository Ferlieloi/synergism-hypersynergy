import type { QuarkLedgerQuote } from '../../../types/hs-game-bridge';

export const QUARK_SWAP_COOLDOWN_MS = 60_000;
export const QUARK_SWAP_MIN_GAIN = 0.01;
export const QUARK_EXPIRY_WINDOW_MS = 1_500;

export function quarkLedgerDebt({ rows }: QuarkLedgerQuote): number {
    return rows.reduce((debt, row) => debt + Math.max(0, row.awarded - row.projected), 0);
}

/** Additional payable whole Quarks over what the active tree can settle. The game floors each category separately. */
export function extraQuarksFromLoadout(active: QuarkLedgerQuote, loadout: QuarkLedgerQuote): number {
    const payable = (quote: QuarkLedgerQuote) => {
        const totals = { primary: 0, miscellaneous: 0 };
        for (const row of quote.rows) totals[row.category] += Math.max(row.awarded, row.projected);
        return {
            primary: Math.max(quote.credited.primary, Math.floor(totals.primary)),
            miscellaneous: Math.max(quote.credited.miscellaneous, Math.floor(totals.miscellaneous)),
        };
    };
    const current = payable(active);
    const projected = payable(loadout);
    return (projected.primary - current.primary) + (projected.miscellaneous - current.miscellaneous);
}

export function shouldCollectQuarks(gain: number, credited: number, elapsedMs: number, expiry: boolean): boolean {
    return Number.isFinite(gain) && gain >= 1 && (expiry
        || (elapsedMs >= QUARK_SWAP_COOLDOWN_MS && gain >= credited * QUARK_SWAP_MIN_GAIN));
}

/** Each expiry can trigger once. Check only timestamps whose bonus is still active. */
export function pendingBonusExpiry(ends: number[], now: number, lastExpiry: number): number {
    return ends.reduce((next, end) => end > Math.max(now, lastExpiry) && end <= now + QUARK_EXPIRY_WINDOW_MS
        ? Math.min(next, end) : next, Infinity);
}
