import { barRouting, farmElapsed, farmingMode } from './hs-hepteract-exalt.cjs';
import { HEPTERACT_DATA, hepteractUnitsToReach, readHepteract } from './hs-hepteract-state';
import type { PlatonicUpgradeQuote } from '../../../types/hs-game-bridge';
import type { GameData, HepteractKeys } from '../../../types/data-types/hs-player-savedata';

export type PurchaseStep = { craft?: string; units?: number; expand?: string; upgrade?: number; orbs?: number };
export type ChallengeVisit = {
    action: 'challenges';
    targets: { id: number; target: number }[];
    instant: boolean;
    seconds: number;
    level: number;
};
export function remainingChallenges(visit: ChallengeVisit, counts: readonly number[]) {
    return visit.targets.filter(({ id, target }) => counts[id] < target);
}

export function c13Recovery(highest: number) {
    const steps = [];
    if (highest < 4) steps.push('clear C6 once');
    if (highest < 20) steps.push('clear C9 once');
    steps.push('build ants', 'sacrifice and retry C10');
    return 'C13 · Try C10 first. If stalled, ' + steps.join(', ') + '.';
}
export type AdviceAction = {
    action: 'buy';
    dailyOrbs?: boolean;
    steps?: PurchaseStep[];
    spent?: number;
    remaining?: number;
} | { action: 'buy AOAG' } | { action: 'push'; afterPushLevel?: number; longC9?: boolean } | ChallengeVisit;
export type AscensionTarget = {
    kind: 'finish' | 'funded' | 'hold' | 'reset';
    goal?: number | null;
    targetStock?: number;
    confirming?: boolean;
    bonus?: { at: number; until: number; bells: number; drop: number; flexible?: boolean };
    wait?: number;
    steps?: PurchaseStep[];
    rows?: string[];
    push?: boolean;
    challenges?: ChallengeVisit;
    reason?: string;
    needsOfferings?: boolean;
    level?: number;
};
export type AdviceMessage =
    | { stage: 'repriceTiming' }
    | { stage: 'followUp'; actions: Extract<AdviceAction, {action:'challenges'|'push'}>[]; error?: string }
    | { stage: 'wallet'; actions: AdviceAction[]; stock: number; needsOfferings?: boolean; autoCraft?: boolean; forgePrice?: number; platonicPrice?: number; blocked?: string; cubeShortage?: boolean; warnings: string[] }
    | { stage: 'timing'; best: AscensionTarget; elapsed: number; policy?: string; blocked?: string; warnings?: string[]; tips?: string[] }
    | { stage: 'budget'; stock: number; preview: { targets?: Record<string, number>; upgrades?: number[]; orbs?: number; push: boolean; challenges?: ChallengeVisit } }
    | { stage: 'error'; message: string };

// dailyResetCheck uses local calendar dates, including a possible DST change.
export function dailyResetDelay(p: GameData, now: number) {
    if (p.autoWarpCheck || typeof p.dayCheck !== 'string') return;
    const d = new Date(now);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const last = Date.parse(p.dayCheck);
    if (last >= start - 3600000 && last <= now && next - 3600000 > last) return (next - now) / 1000;
}

type TipFarm = { level: number; seconds: number; payout: number; completions: readonly number[] };

// Compare a single change at a time. Corruption can trade completions for
// income. A timer suggestion must preserve every predicted completion.
export function farmingTips(next: TipFarm, current?: TipFarm, slower?: TipFarm, manual?: TipFarm) {
    const tips: string[] = [];
    function add(label: string, from: TipFarm, to: TipFarm, minimum: number) {
        const gain = (to.payout / from.payout - 1) * 100;
        if (!(from.payout > 0 && from.seconds === to.seconds && gain >= minimum && Number.isFinite(gain))) return false;
        const factor = 1 + gain / 100;
        const change = gain >= 200 ? +factor.toPrecision(3) + '×' : '+' + (+gain.toFixed(1)) + '%';
        tips.push(label + ' · ~' + change + ' hepts/s');
        return true;
    }
    if (current && current.level !== next.level) {
        add('Corruption ' + current.level + ' → ' + next.level, current, next, 1);
    }
    const safe = (farm: TipFarm) => farm.level === next.level && farm.completions.length === next.completions.length
        && next.completions.every((n, i) => farm.completions[i] >= n);
    if (slower && safe(slower) && add('Auto Sacrifice → 5 real seconds', next, slower, 1)) return tips;
    if (manual && safe(manual)) add('Sacrifice manually after each of the first two C1–10 loops', next, manual, 2);
    return tips;
}

export function adviceStamp(p: GameData, loadouts?: unknown, dailyOrder = false) {
    // No passive production in the key. A purchase, loadout change or
    // different price basis must invalidate even an in-flight reply.
    // Buying Orbs can fund Auto Warp during a material retry. Match the planner's
    // 0.1% tolerance only for that fixed debit, never for a hepteract change.
    const powder = p.autoWarpCheck && p.dailyWarpActive && p.overfluxPowder >= 25000
        ? p.overfluxPowder + 25 : p.overfluxPowder;
    // A changed conversion setting can invalidate a pending Orb order
    // without immediately changing either the Orb or the Powder balance.
    const daily = (dailyOrder || !p.insideSingularityChallenge && !p.platonicUpgrades?.[20]) && typeof p.dayCheck === 'string'
        ? [p.dayCheck, p.autoWarpCheck, p.shopUpgrades?.powderAuto, p.shopUpgrades?.powderEX] : undefined;
    const wallet = JSON.stringify([farmingMode(p), daily, loadouts, p.wowAbyssals, p.hepteracts, p.platonicUpgrades, p.overfluxOrbs, powder,
        p.ambrosiaUpgrades, p.redAmbrosiaUpgrades, p.purpleAmbrosiaUpgrades, barRouting(p),
        p.autoFortifyToggle, p.autoBuyFragment, p.buyTalismanShardPercent, p.autoSacrificeToggle]);
    const key = JSON.stringify([wallet, p.challenge15Exponent, [11,12,13,14].map(i => p.challengecompletions[i]),
        p.corruptions.used, p.ants.toggles, p.autoOpenCubes, p.openCubes, p.autoOpenTesseracts,
        p.openTesseracts, p.autoOpenHypercubes, p.openHypercubes, p.autoOpenPlatonicsCubes, p.openPlatonicsCubes]);
    // Count openings separately from building purchases and the advice key.
    // This lets Smart open finish a hold without repricing it.
    const opened = [p.cubeOpenedDaily, p.tesseractOpenedDaily, p.hypercubeOpenedDaily, p.platonicCubeOpenedDaily].join('/');
    // A C10-free reset can preserve both the count and timer. Only an ascension or
    // a save load replaces this array. Building purchases mutate its entries in place.
    const elapsed = farmElapsed(p);
    return { key, wallet, opened, count: p.ascensionCount, elapsed, credit: elapsed - p.ascensionCounterRealReal, cleared: p.challengecompletions[10] > 0,
        run: p.particleBuildings };
}

type Stamp = ReturnType<typeof adviceStamp>;
export function adviceTransition(previous: Stamp | undefined, now: Stamp) {
    const ascended = !!previous && (previous.count !== now.count || previous.elapsed > now.elapsed + 1e-8
        || previous.cleared && !now.cleared);
    const changed = !previous || ascended || previous.key !== now.key;
    // The pending amount already belongs to the old ascension. Only
    // plan a purchase from a banked wallet, never from that amount twice.
    return { changed, settle: changed && !now.cleared };
}

// An automation setting can change without altering reset prices. Never
// transfer a manual reset's authorisation to a new run or a different wallet.
export function sameBank(previous: Stamp | undefined, now: Stamp) {
    return !!previous && previous.run === now.run && !previous.cleared && !now.cleared && previous.count === now.count
        && previous.elapsed <= now.elapsed + 1e-8 && previous.wallet === now.wallet && previous.opened === now.opened;
}

export function targetReached(plan: AscensionTarget, bank: number, elapsedSinceQuote = 0, now = Date.now()) {
    if (plan.kind === 'funded') return true;
    if (plan.goal != null && Number.isFinite(plan.goal) && bank >= plan.goal) return true;
    // EX7 can pass its maximum between samples and never reach the quoted wallet again.
    if (plan.kind !== 'reset' || plan.confirming) return false;
    if (plan.bonus && (now < plan.bonus.at || now >= plan.bonus.until)) return false;
    return bank >= (plan.targetStock ?? Infinity)
        || (plan.reason === 'peak' && elapsedSinceQuote + 1e-8 >= (plan.wait ?? Infinity));
}

// Cubes.ts spends on automatic upgrades before the player can buy PU20.
// Only forecast the late-game case with the earlier rows already complete
// (including the three extra levels from upgrade 57). When Cookies 5
// is unlocked, 71–75 must also be capped. CU70 and 76–80 all cost
// at least 1e100. Leave other wallets on the actual-receipt check.
const through67 = [
    13, 10, 5, 1, 1, 1, 1, 1, 1, 1,
    13, 10, 1, 10, 10, 10, 5, 1, 1, 1,
    13, 10, 1, 10, 10, 10, 1, 1, 5, 1,
    13, 1, 1, 10, 10, 10, 10, 1, 1, 10,
    13, 10, 10, 10, 10, 20, 1, 1, 1, 100000,
    1, 900, 100, 900, 900, 20, 3, 1, 400, 10000,
    100, 1, 1, 1, 1, 1, 1
];

const cookies5BelowLimit = [1, 1, 5, 1, 30];

const spent68 = (n: number) => 1e40 * ((n * (n + 1)) / 2) ** 2;

function knownCosts(p: GameData, cookies5: boolean) {
    const u = p.cubeUpgrades;
    return p.autoCubeUpgradesToggle && !p.autoPlatonicUpgradesToggle && p.highestSingularityCount >= 50
        && (!cookies5 || cookies5BelowLimit.every((n, i) => u[71 + i] === n))
        && (u[69] === 0 || u[69] === 1) && through67.every((n, i) => u[i + 1] === n);
}

// Share of a payout interval left usable for PU20 after the native autobuyer.
// For each possible CU68 level the bank grows until the next level is paid.
// CU69 costs more than any single level, so it only jumps to the front
// when the initial bulk quote exceeds its price. A capped CU68 can also
// leave enough to pay CU69 second. Both cases shift the bank by 1e50.
export function cubeWindowShare(p: GameData, lower: number, upper: number, cost: number) {
    const held = Number(p.wowCubes);
    if (!(lower > 0 && upper > lower && held >= 0 && upper + held < 1e100 && cost > 0
        && p.cubeUpgradesBuyMaxToggle && knownCosts(p, true))) return 0;
    const level = p.cubeUpgrades[68];
    if (level == null || !Number.isInteger(level) || level < 0 || level > 1000) return 0;
    const previous = spent68(level);
    const lo = lower + held, hi = upper + held;
    if (!(hi > lo)) return 0;
    let switchAt = Infinity;
    if (p.cubeUpgrades[69] === 0 && hi > 1e50) {
        let n = level + 1;
        while (n <= 1000 && spent68(n) - previous <= 1e50) n++;
        switchAt = n <= 1000 ? spent68(n) - previous : spent68(1000) - previous + 1e50;
    }
    let funded = 0;
    const span = (start: number, end: number, a: number, b: number) =>
        Math.max(0, Math.min(end, b) - Math.max(start + cost, a));
    for (let n = level; n <= 1000; n++) {
        const start = spent68(n) - previous;
        if (start >= hi) break;
        const end = n === 1000 ? Infinity : spent68(n + 1) - previous;
        funded += span(start, end, lo, Math.min(hi, switchAt));
        if (switchAt < hi) funded += span(start, end, Math.max(lo, switchAt) - 1e50, hi - 1e50);
    }
    return Math.min(1, funded / (hi - lo));
}

export function autoUpgradeShortfall(p: GameData, payout: number, cost: number, cookies5 = false) {
    const bank = Number(p.wowCubes) + payout;
    if (!(payout > 0 && cost > 0 && bank >= cost && bank < 1e100 && knownCosts(p, cookies5))) return false;
    const u = p.cubeUpgrades;
    const level = u[68];
    const buy69 = u[69] === 0;
    if (level == null || !(level >= 0 && level <= 1000 && Number.isInteger(level))) return false;
    // calculateCubicSumData buys up to the affordable level. Without
    // Buy Max the game only acts when it can complete this upgrade.
    const price68 = (cubes: number) => {
        if (level === 1000) return Infinity;
        const root = Math.pow((spent68(level) + cubes) / 1e40, .5);
        const end = Math.min(1000, Math.floor((Math.sqrt(1 + 8 * root) - 1) / 2));
        if (!p.cubeUpgradesBuyMaxToggle && end < 1000) return Infinity;
        // At a floating-point boundary the game can quote the next cost
        // even when the quadratic still rounds to the current level.
        if (end <= level) return 1e40 * (level + 1) ** 3;
        return spent68(end) - spent68(level);
    };
    // Sort once on the initial prices, then re-quote after the first debit.
    const first = price68(bank);
    let remaining = bank;
    if (buy69 && first > 1e50 && bank >= 1e50) {
        remaining -= 1e50;
        const second = price68(remaining);
        if (remaining >= second) remaining -= second;
    } else {
        if (remaining >= first) remaining -= first;
        if (buy69 && remaining >= 1e50) remaining -= 1e50;
    }
    return remaining < cost;
}

// Reset.ts opens the full cube balance after paying out on S10+.
// A funded wallet still needs unopened cubes for the last Abyss crafts.
export function warnCubeOpening(p: GameData, plan: AscensionTarget, bank: number) {
    return p.highestSingularityCount >= 10 && p.autoOpenCubes && p.openCubes === 100
        && plan.goal != null && p.wowAbyssals < plan.goal && (plan.kind === 'finish' || bank >= plan.goal);
}

export function forgeLabel(name: string) {
    if (name === 'acceleratorBoost') return 'Accelerator Boost';
    if (name === 'cheap') return 'Low-cost fills';
    if (name === 'PU15') return 'Omega';
    if (name === 'PU20') return 'PU20 (AOAG unlock)';
    if (/^PU1[6-9]$/.test(name)) return 'P4x' + (Number(name.slice(2)) - 15);
    return name.charAt(0).toUpperCase() + name.slice(1);
}

function forgeKey(name: string | undefined): name is Exclude<HepteractKeys, 'quark'> {
    return !!name && name !== 'quark' && Object.hasOwn(HEPTERACT_DATA, name);
}

// Only the first immediate purchase of a fresh manual reset is executable.
// A preview, a push, and a rune purchase never grant spending authority.
export function immediateOrder(msg: AdviceMessage, stock: number, price: number) {
    if (msg.stage !== 'wallet' || msg.blocked || msg.stock !== stock || !Number.isFinite(stock)
        || stock < 0 || !Number.isFinite(price) || price <= 0) return;
    const first = msg.actions[0];
    if (first?.action !== 'buy' || !first.steps?.length) return;
    let cost = 0;
    for (const s of first.steps) {
        if ([s.craft, s.expand, s.upgrade, s.orbs].filter(v => v !== undefined).length !== 1) return;
        if (s.craft !== undefined) {
            if (!forgeKey(s.craft) || !s.units || !(s.units > 0) || !Number.isInteger(s.units)) return;
            cost += s.units * price * HEPTERACT_DATA[s.craft].conversion;
        } else if (s.units !== undefined) return;
        else if (s.expand !== undefined) {
            if (!forgeKey(s.expand)) return;
        } else if (s.upgrade !== undefined) {
            if (![15, 17, 18, 19, 20].includes(s.upgrade)) return;
        } else if (s.orbs && s.orbs > 0 && Number.isInteger(s.orbs)) cost += 250000 * s.orbs;
        else return;
    }
    const tolerance = stock * 1e-12;
    if (first.spent === undefined || first.remaining === undefined || !Number.isFinite(cost)
        || !(Math.abs(first.spent - cost) <= tolerance && Math.abs(stock - cost - first.remaining) <= tolerance)
        || cost > stock + tolerance) return;
    return first.steps;
}

type CraftKey = Exclude<HepteractKeys, 'quark'>;
export type CraftBatch = { key: CraftKey | 'orbs'; units: number; expansions: number } | { upgrade: number };

// Only the last reset before an upgrade can supply its offerings. Other
// crafts can bring the player straight back to their farming corruption.
export function needsOfferingFarm(batches: readonly CraftBatch[], craft: number): boolean {
    for (let i = craft + 1; i < batches.length; i++) {
        const row = batches[i];
        if (!('upgrade' in row)) break;
        if (row.upgrade >= 17 && row.upgrade <= 19) return true;
    }
    return false;
}

// Check the worker's arithmetic at its own prices. During calculation
// Horseshoe levels can lower both live costs without changing the order.
export function executableOrder(msg: Extract<AdviceMessage, {stage:'wallet'}>, stock: number, forge: number, platonic: number) {
    if (!msg.autoCraft || !msg.forgePrice || !msg.platonicPrice || !(msg.platonicPrice > 0) || !Number.isFinite(msg.platonicPrice)
        || !(forge > 0 && platonic > 0)) return;
    const steps = immediateOrder(msg, stock, msg.forgePrice);
    if (steps && !reducerHelps(steps, { forge, platonic }, { forge: msg.forgePrice, platonic: msg.platonicPrice })) return steps;
}

// Only these shortfalls can recover while waiting on the same reward reset.
// A missing cube or Abyss requires a different player action.
export function waitingOnProduction(quote?: PlatonicUpgradeQuote): boolean {
    const a = quote?.affordable;
    return !!a && a.cubes && a.tesseracts && a.hypercubes && a.platonics && a.abyssals
        && (!a.offerings || !a.obtainium);
}

/**
 * Class: HSPlatonicShortage
 * IsExplicitHSModule: No
 * Description: Distinguishes an unfinished Platonic purchase from a cancelled or invalid order.
 * Author: XxMolkxX
 */
export class HSPlatonicShortage extends Error {
    constructor(id: number, quote: PlatonicUpgradeQuote | undefined, corruption: number) {
        const short = waitingOnProduction(quote) && quote?.affordable.offerings === false;
        const help = corruption > 0 ? ' Sacrifice ants at corruption 0 for offerings.' : ' Sacrifice ants for offerings.';
        super('Buy ' + forgeLabel('PU' + id) + ' manually' + (short ? '.' + help : ' when you have its materials.'));
    }
}

/** Only the spending snapshot loses these talisman bonuses. The reward
 * and the equipped tree are still calculated before the ascension. */
export function spendingResearch(p: Pick<GameData, 'researches' | 'challengecompletions'>, post: boolean, horseshoe: number) {
    const r = p.researches;
    if (post || !p.challengecompletions[10] || !(horseshoe > 0) || !(r[106] || r[107] || r[118])) return r;
    const reset = r.slice();
    reset[106] = reset[107] = reset[118] = 0;
    return reset;
}

type SpendingPrices = { forge: number; platonic: number };
export function spendingHint(live: SpendingPrices, alternative: { prices: SpendingPrices; added: number } | undefined,
    reducers: boolean) {
    if (!alternative) return '';
    const { prices, added } = alternative;
    if (!(prices.forge > 0 && prices.forge < live.forge && prices.platonic > 0 && prices.platonic <= live.platonic)
        || !Number.isFinite(live.forge + live.platonic)) return '';
    const saving = (1 - prices.forge / live.forge) * 100;
    const percent = saving < 0.1 ? '<0.1' : saving > 99.9 ? '>99.9' : String(+saving.toFixed(1));
    const option = added > 0 ? 'Use singularity reducers and Talisman Power'
        : reducers ? 'Also swap when only Talisman Power can be added' : 'Enable both reducer options';
    return 'Crafts could cost ' + percent + '% less · Ratios → ' + option;
}

export function reducerHelps(steps: PurchaseStep[], live: SpendingPrices, quote: SpendingPrices) {
    return steps.some(step => (step.craft && live.forge > quote.forge)
        || (step.upgrade && live.platonic > quote.platonic));
}

export function purchaseTotals(rows: CraftBatch[]) {
    const totals = new Map<string, number>();
    for (const row of rows) {
        const name = 'upgrade' in row ? forgeLabel('PU' + row.upgrade) : forgeLabel(row.key);
        totals.set(name, (totals.get(name) ?? 0) + ('upgrade' in row ? 1 : row.units));
    }
    return totals;
}

// Pool the independent purchases between Platonic upgrades. An upgrade
// consumes Abyss, so never move an Abyss craft across one.
export function craftBatches(steps: PurchaseStep[]): CraftBatch[] {
    const batches: CraftBatch[] = [];
    const current = new Map<CraftKey | 'orbs', Extract<CraftBatch, {key: string}>>();
    // A rounded Orb debit can leave the next forge one unit short even
    // when the quote fits. Let Orbs absorb that rounding after the fills.
    const flush = () => {
        for (const row of current.values()) if (row.key !== 'orbs') batches.push(row);
        const orbs = current.get('orbs');
        if (orbs) batches.push(orbs);
        current.clear();
    };
    for (const step of steps) {
        if (step.upgrade) {
            flush();
            batches.push({upgrade: step.upgrade});
            continue;
        }
        const key = step.orbs ? 'orbs' : step.craft ?? step.expand;
        if (key !== 'orbs' && !forgeKey(key)) throw Error('Invalid Auto craft.');
        let row = current.get(key);
        if (!row) {
            row = {key, units: 0, expansions: 0};
            current.set(key, row);
        }
        row.units += step.orbs ?? step.units ?? 0;
        if (step.expand) row.expansions++;
    }
    flush();
    return batches;
}

// The Orb craft queues a native daily check. If it can start Auto Warp,
// its 25 Powder debit may interrupt a later P4 material wait. Keep every
// forge and PU in order and each Orb batch intact. Never move an Orb
// across a conversion upgrade or the final PU20 purchase.
export function warpSafeBatches(batches: CraftBatch[], powder: number, automaticFraction: number): CraftBatch[] {
    if (!(powder < 25 && automaticFraction > 0)) return batches;
    const orbs = (b: CraftBatch) => 'key' in b && b.key === 'orbs';
    const last = batches.findLastIndex(b => 'upgrade' in b && b.upgrade >= 17 && b.upgrade <= 19);
    const first = batches.findIndex(orbs);
    if (first < 0 || last <= first || batches.some(b => 'upgrade' in b && b.upgrade === 20)) return batches;
    const prefix = batches.slice(0, last + 1);
    const orb = prefix[first];
    // Even the base yield leaves enough to absorb the scheduled debit.
    if (!('key' in orb) || powder + .01 * automaticFraction * orb.units >= 25025) return batches;
    if (prefix.slice(first).some(b => 'upgrade' in b && b.upgrade === 16)) return batches;
    // Keep an eligible reset for zero-corruption offerings before the
    // first affected level. The deferred craft can restore farming.
    if (!prefix.slice(0, first).some(b => 'key' in b)) return batches;
    return [...prefix.filter(b => !orbs(b)), ...prefix.filter(orbs), ...batches.slice(last + 1)];
}

// Reset.ts floors the allotted hepteracts before dividing by the unit cost.
// Aim inside that interval, then verify the exact native rounding and cap walk.
export function craftShare(p: GameData, row: Extract<CraftBatch, {key: string}>, price: number, openingStock = p.wowAbyssals,
    priorAbyssSurplus = 0) {
    const { key, units, expansions } = row;
    const conversion = key === 'orbs' ? 250000 : HEPTERACT_DATA[key].conversion;
    const unit = key === 'orbs' ? conversion : price * conversion;
    const stock = p.wowAbyssals;
    const available = (pct: number) => Math.floor(Math.floor(stock * (pct / 100)) / unit);
    let percentage = Math.min(100, (units + 0.5) * unit / stock * 100);
    // Large Abyss orders can lose units while crossing expansion boundaries.
    // Aim slightly high to leave enough for the subsequent Platonic purchase.
    if (!Number.isSafeInteger(units) && key === 'abyss')
        percentage = Math.min(100, percentage * (1 + 4 * Number.EPSILON));
    let count = available(percentage);
    const state = key === 'orbs' ? null : readHepteract(p, key);
    // Subtracting a large forge debit can lose precision at the scale of
    // the opening balance. Only the remaining Orb budget may absorb it.
    const scale = key === 'orbs' && percentage === 100 && count > 0 && count < units
        ? Math.max(units, openingStock / unit) : units;
    const rounding = scale * 8 * Number.EPSILON;
    // Even for safe integer counts the midpoint can round into the next
    // interval. Walk adjacent positive doubles until we hit or cross the
    // target. A full meter caps the debit, so aim high if the amount is
    // skipped. Round partial fills and Orbs down, except when funding Abyss.
    if (count !== units && percentage > 0 && (Number.isSafeInteger(units) || key !== 'abyss')) {
        const roundUp = key === 'abyss' || (state && units === hepteractUnitsToReach(state, state.finalCapacity * 2 ** expansions));
        const pct = new Float64Array([percentage]);
        const bits = new BigUint64Array(pct.buffer);
        const direction = count < units ? 1n : -1n;
        for (let i = 0; i < 8; i++) {
            bits[0] += direction;
            if (pct[0] <= 0 || pct[0] > 100) break;
            const next = available(pct[0]);
            const crossed = direction > 0n ? next > units : next < units;
            if (crossed && (roundUp ? next < units : next > units)) break;
            percentage = pct[0];
            count = next;
            if (count === units || crossed) break;
        }
    }
    // At large balances floor(stock / 250000) can multiply back to more
    // than stock. Reset.ts then refuses the entire Orb purchase. Step down
    // from that percentage, still within the original quote tolerance.
    if (key === 'orbs' && count * unit > stock && percentage > 0) {
        const pct = new Float64Array([percentage]);
        const bits = new BigUint64Array(pct.buffer);
        for (let i = 0; i < 8 && count * unit > stock; i++) {
            bits[0]--;
            percentage = pct[0];
            count = available(percentage);
        }
    }
    if (key === 'orbs' && count > units) throw Error('Orb order exceeds quote.');
    if (!(units > 0) || !Number.isInteger(units) || !Number.isFinite(count) || Math.abs(count - units) > rounding)
        throw Error('Cannot allocate the quoted amount for ' + key + '.');
    if (key === 'orbs') {
        const after = p.overfluxOrbs + count;
        const remaining = stock - count * unit;
        if (remaining < 0) throw Error('Insufficient Orb budget.');
        return { percentage, units: count, done: () => p.overfluxOrbs === after && p.wowAbyssals === remaining };
    }
    if (!state) throw Error('Cannot read ' + key + '.');
    const before = p.hepteracts[key].TIMES_CAP_EXTENDED;
    let left = count;
    let crafted = 0;
    for (let i = 0; i <= expansions; i++) {
        const fill = Math.min(left, state.finalCapacity - state.balance);
        state.balance += fill;
        crafted += fill;
        left -= fill;
        if (i === expansions) break;
        if (state.balance !== state.finalCapacity || left < state.baseCapacity) throw Error('Cannot expand ' + key + '.');
        state.balance -= state.baseCapacity;
        state.baseCapacity *= 2;
        state.finalCapacity *= 2;
    }
    // Previous verified crafts may already have supplied part of a full
    // Abyss meter. This only explains units the cap refused to craft.
    const surplus = key === 'abyss' && state.balance === state.finalCapacity ? priorAbyssSurplus : 0;
    if (left > rounding + surplus || left >= state.baseCapacity) throw Error('Unexpected capacity for ' + key + '.');
    const remaining = Math.max(0, stock - crafted * price * conversion);
    return { percentage, units: crafted, done: () => p.wowAbyssals === remaining && p.hepteracts[key].BAL === state.balance
        && p.hepteracts[key].TIMES_CAP_EXTENDED === before + expansions };
}

export function purchaseLines(steps: PurchaseStep[]) {
    return steps.map(step => {
        if (step.upgrade) return 'Buy ' + forgeLabel('PU' + step.upgrade) + ' ×1';
        if (step.expand) return 'Expand ' + forgeLabel(step.expand);
        if (step.craft) return 'Craft ' + String(step.units) + ' ' + forgeLabel(step.craft);
        return 'Buy ' + String(step.orbs) + ' Orbs';
    });
}
