import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { parseGameDataDecimal, parseGameDataNumber } from '../../hs-core/gds/hs-gamedata-utils';
import type { GameData, HepteractKeys } from '../../../types/data-types/hs-player-savedata';
import { HEPTERACT_DATA, expandHepteract, hepteractCapacities } from '../hs-hepteracts/hs-hepteract-state';
import type { C15GameData } from './hs-corruption-production';

const keys = ['chronos', 'hyperrealism', 'challenge', 'abyss', 'accelerator', 'acceleratorBoost', 'multiplier'] as const;
type Key = Exclude<HepteractKeys, 'quark'>;
type Amounts = Partial<Record<Key, number>>;
type Forge = { balance: number; capacity: number; baseCapacity: number; unit: number; expansions: number; unlocked: boolean };
type Wallet = { stock: number; hepteractCostMultiplier: number; forge: Record<Key, Forge> };


// Use the original save or the unrounded wallet captured immediately before the
// no-buy reset. The payout from entering C15 cannot fund this purchase.
export function readC15Wallet(api: HSGameDataAPI, start: GameData, fixedPrice?: number): Wallet {
    // With a fixed price the only API reads are C15 unlocks. They
    // depend solely on the record. Always read balances from this row.
    const ctx = fixedPrice !== undefined && api.getGameData()?.challenge15Exponent === start.challenge15Exponent
        ? api : api.createCalculationSnapshot(start);
    const double = start.singularityChallenges.limitedAscensions.completions > 0;
    const price = fixedPrice ?? ctx.calculateSingularityDebuff('Hepteract Costs');
    const forge = {} as Record<Key, Forge>;
    for (const key of keys) {
        const { BAL: balance, TIMES_CAP_EXTENDED: expansions } = start.hepteracts[key];
        const {baseCapacity,finalCapacity:capacity} = hepteractCapacities(key, expansions, double);
        const unlock = key === 'chronos' || key === 'hyperrealism' ? 'hepteractsUnlocked' : `${key}HepteractUnlocked` as const;
        forge[key] = { balance, capacity, baseCapacity, unit:HEPTERACT_DATA[key].conversion*price, expansions, unlocked: !!ctx.calculateChallenge15Reward(unlock) };
    }
    return { stock: start.wowAbyssals, hepteractCostMultiplier: price, forge };
}

// The manual path pays the secondary material costs in Hepteracts.ts.
// Cube conversion affordability and the eventual debit differ in 4.4.2.
const cubeKeys = ['wowCubes', 'wowTesseracts', 'wowHypercubes', 'wowPlatonicCubes'] as const;
type Cube = typeof cubeKeys[number];
const cubeCosts: Partial<Record<Key, Partial<Record<Cube,number>>>> = {
    challenge: { wowPlatonicCubes: 1e11, wowCubes: 1e22 }, abyss: { wowCubes: 69 },
    accelerator: { wowTesseracts: 1e14 }, acceleratorBoost: { wowHypercubes: 1e10 },
};
const decimalCosts: Partial<Record<Key, ['offerings' | 'obtainium', number]>> = {
    chronos: ['obtainium', 1e115], hyperrealism: ['offerings', 1e80], multiplier: ['obtainium', 1e130],
};

// Platonic.ts. Only these upgrades spend Abyss. Each also costs 1 obtainium
// times the price multiplier. Manual purchases pay both decimal currencies.
const upgrades = {
    15: { cap: 1, growth: 1, abyss: 1, offerings: 1e80, cubes: [1e23, 1e15, 1e14, 1e12] },
    17: { cap: 20, growth: 10, abyss: 2, offerings: 1e113, cubes: [0, 0, 1e19, 0] },
    18: { cap: 40, growth: 500, abyss: 4, offerings: 1e116, cubes: [0, 0, 1e19, 0] },
    19: { cap: 50, growth: 200, abyss: 64, offerings: 1e121, cubes: [0, 0, 1e21, 0] },
    20: { cap: 1, growth: 1, abyss: 2 ** 30 - 1, offerings: 1e130, cubes: [1e45, 1e28, 1e25, 1e25] },
};
type Upgrade = keyof typeof upgrades;
type Step = { craft: Key; units: number } | { expand: Key } | { upgrade: Upgrade };
export type Candidate = { spend?: Amounts; upgrades?: Upgrade[]; fundAbyss?: boolean };

// PU20 uses a single automatic Abyss craft. Reset.ts floors its allocation
// once. Repricing the remainder at every expansion can lose the final unit.
// With very large balances even subtracting the fills must follow game order.
function directAbyss(forge: Forge, required: number, stock: number, steps?: Step[]) {
    let { balance, capacity, baseCapacity, expansions } = forge;
    if (!(balance >= 0 && balance <= capacity && baseCapacity > 0 && Number.isFinite(capacity)
        && forge.unit > 0 && Number.isFinite(forge.unit))) throw new Error('Invalid starting forge.');
    let left = Math.floor(Math.floor(stock) / forge.unit);
    let units = 0;
    while (balance < required) {
        const fill = Math.min(left, capacity - balance);
        if (fill > 0) {
            let amount = Math.min(fill, required - balance);
            // A rounded difference can fail to reconstruct a huge target
            // when added back to a small, irregular starting balance.
            if (balance + amount < required && balance + fill >= required)
                amount = Math.min(fill, Math.ceil(amount * (1 + Number.EPSILON)));
            balance += amount;
            left -= amount;
            units += amount;
            steps?.push({ craft: 'abyss', units: amount });
        }
        if (balance >= required) break;
        if (balance < capacity || left < baseCapacity) return;
        balance -= baseCapacity;
        baseCapacity *= 2;
        capacity *= 2;
        expansions++;
        steps?.push({ expand: 'abyss' });
    }
    return { balance, expansions, units };
}

// Only the wallet shown to the player needs this final rounding check.
// The target can be much larger than the missing balance. Rounding the
// sum of the two can move the minimum payment by many budget ULPs.
export function autoAbyssBill(forge: Forge, required: number, estimate: number): number {
    if (!(estimate > 0 && Number.isFinite(estimate))) return estimate;
    let low = 0, high = Math.ceil(estimate);
    if (!directAbyss(forge, required, high)) {
        low = high;
        high *= 2;
        if (!Number.isFinite(high) || !directAbyss(forge, required, high)) return Infinity;
    }
    for (;;) {
        const mid = Math.floor(low + (high - low) / 2);
        if (mid <= low || mid >= high) return high;
        if (directAbyss(forge, required, mid)) high = mid;
        else low = mid;
    }
}

export function manualPlatonicPrice(id: Upgrade, level: number, penalty: number) {
    const info = upgrades[id];
    if (!info || !Number.isInteger(level) || level < 0 || level >= info.cap) throw new Error('Unavailable PU' + id);
    const factor = (info.cap === 1 ? 1 : info.growth ** ((level / (info.cap - 1)) ** 1.25)) * penalty;
    if (!(factor > 0) || !Number.isFinite(factor * info.offerings)) throw new Error('Invalid Platonic cost.');
    return { abyss: Math.floor(info.abyss * factor), offerings: Math.floor(info.offerings * factor),
        obtainium: Math.floor(factor), cubes: info.cubes.map(cost => Math.floor(cost * factor)) };
}

// Rune automation can consume offerings between requesting a recommendation
// and seeing it. Check the two volatile balances before the first manual
// step, using the original wallet's prices and levels. Other wallet changes
// (including a different loadout) require a new quote.
export function orderShortfall(start: Pick<GameData, 'platonicUpgrades'>,
    current: Pick<GameData, 'offerings' | 'obtainium'>, steps: readonly (Step | { orbs: number })[],
    forgePrice: number, platonicPrice: number, autoCraft = false) {
    const balance = { offerings: parseGameDataDecimal(current.offerings), obtainium: parseGameDataDecimal(current.obtainium) };
    const levels = [...start.platonicUpgrades];
    for (const [index, step] of steps.entries()) {
        if ('upgrade' in step) {
            const price = manualPlatonicPrice(step.upgrade, levels[step.upgrade]++, platonicPrice);
            for (const resource of ['offerings', 'obtainium'] as const) {
                if (balance[resource].lt(price[resource])) return { index, resource };
                balance[resource] = balance[resource].sub(price[resource]);
            }
        } else if (!autoCraft && 'craft' in step) {
            const cost = decimalCosts[step.craft];
            if (!cost) continue;
            const [resource, unit] = cost;
            const available = balance[resource].div(forgePrice * unit).floor();
            if (available.lt(step.units)) return { index, resource };
            balance[resource] = balance[resource].sub(parseGameDataDecimal(step.units).times(forgePrice).times(unit));
        }
    }
}

// Prepare once per unchanged starting save. The returned function never mutates
// the control or spends an ascension payout that has not been earned yet.
export function prepareC15Forges(api: HSGameDataAPI, start: GameData, entry: C15GameData,
    wallet = readC15Wallet(api, start), fixedPlatonicPrice?: number, autoCraft = false, assumePlatonicMaterials = false) {
    if (entry.currentChallenge.ascension !== 15 || start.singularityCount !== entry.singularityCount
        || start.currentChallenge.ascension !== 0 || !Number.isFinite(wallet.stock) || wallet.stock < 0
        || entry.autoPlatonicUpgradesToggle || start.platonicUpgrades.some((n,i)=>n !== entry.platonicUpgrades[i]))
        throw new Error('Use a matching no-purchase control with automatic Platonic purchases off.');
    const platonicPrice = fixedPlatonicPrice ?? api.createCalculationSnapshot(start).calculateSingularityDebuff('Platonic Costs');
    const price = wallet.hepteractCostMultiplier;
    if (!(price > 0 && Number.isFinite(price))) throw new Error('Invalid forge price.');
    return (plan: Candidate) => {
        if (!plan || typeof plan !== 'object' || Array.isArray(plan)
            || Object.keys(plan).some(k => !['spend','upgrades','fundAbyss'].includes(k)))
            throw new Error('Invalid manual plan. Use spend, upgrades and fundAbyss.');
        const { spend = {}, upgrades: chosen = [], fundAbyss = false } = plan;
        if (!spend || typeof spend !== 'object' || Array.isArray(spend)
            || !Array.isArray(chosen) || chosen.some(id => !Number.isInteger(id) || !(id in upgrades)) || typeof fundAbyss !== 'boolean') throw new Error('Invalid Platonic plan.');
        let total = 0;
        for (const [k,v] of Object.entries(spend)) {
            if (!keys.includes(k as Key) || !Number.isFinite(v) || v < 0) throw new Error('Invalid forge budget.');
            total += v;
        }
        if (total > wallet.stock) throw new Error('Insufficient starting wallet.');
        const steps: Step[] = [];
        const spentByType: Amounts = {};
        const levels = [...entry.platonicUpgrades];
        const next = { ...entry, hepteracts: { ...entry.hepteracts }, platonicUpgrades: levels };
        const cubes = Object.fromEntries(cubeKeys.map(k=>[k,parseGameDataNumber(start[k])])) as Record<Cube,number>;
        const decimal = { obtainium: parseGameDataDecimal(start.obtainium), offerings: parseGameDataDecimal(start.offerings) };
        let remaining = wallet.stock;
        function craft(key: Key, budget: number, target?: number) {
            const initial = wallet.forge[key];
            if (!initial.unlocked) throw new Error('Locked forge ' + key);
            const forge = { ...next.hepteracts[key] };
            const conversion = HEPTERACT_DATA[key].conversion;
            const unit = conversion * price;
            // Reset.ts auto-crafts use only hepteracts for these seven forges.
            // Platonic upgrades below always pay their full manual price.
            const cost = autoCraft ? undefined : decimalCosts[key];
            const other: Partial<Record<Cube,number>> = autoCraft ? {} : cubeCosts[key] ?? {};
            const double = start.singularityChallenges.limitedAscensions.completions > 0;
            const state = { balance: forge.BAL, ...hepteractCapacities(key, forge.TIMES_CAP_EXTENDED, double) };
            if (!(state.balance >= 0 && state.balance <= state.finalCapacity && state.baseCapacity > 0)
                || !Number.isFinite(state.finalCapacity) || !(unit > 0 && Number.isFinite(unit)))
                throw new Error('Invalid starting forge.');
            while (target === undefined || state.balance < target) {
                let affordable = Math.floor(Math.min(remaining,budget) / unit);
                if (cost) affordable = Math.min(affordable,decimal[cost[0]].div(price * cost[1]).floor().toNumber(),1e300);
                for (const k of cubeKeys) if (other[k]) affordable = Math.min(affordable,Math.floor(cubes[k] / other[k]!));
                if (!(affordable > 0)) break;
                if (state.balance === state.finalCapacity) {
                    // A normal budget plan never sacrifices more balance than it can
                    // replace. Expanding is a separate manual click.
                    if (affordable < state.baseCapacity) break;
                    expandHepteract(state);
                    if (!Number.isFinite(state.finalCapacity)) throw new Error('Forge capacity overflow.');
                    forge.TIMES_CAP_EXTENDED++;
                    steps.push({expand:key});
                }
                const amount = Math.min(affordable,state.finalCapacity-state.balance,(target ?? Infinity)-state.balance);
                if (!(amount > 0 && Number.isInteger(amount))) throw new Error('Invalid craft amount.');
                const debit = autoCraft ? amount * price * conversion : amount * conversion * price;
                state.balance = Math.min(state.finalCapacity, state.balance + amount);
                remaining = Math.max(0,remaining-debit);
                budget = Math.max(0,budget-debit);
                spentByType[key] = (spentByType[key] ?? 0) + debit;
                if (cost) decimal[cost[0]] = decimal[cost[0]].sub(parseGameDataDecimal(amount).times(price).times(cost[1]));
                for (const k of cubeKeys) if (other[k]) cubes[k] = Math.max(0,cubes[k]-amount*price*other[k]!);
                steps.push({craft:key,units:amount});
                if (state.balance < state.finalCapacity) break;
            }
            forge.BAL = state.balance;
            next.hepteracts[key] = forge;
        }
        for (const key of keys) if (spend[key]) craft(key,spend[key]!);
        for (const id of chosen) {
            const cost = manualPlatonicPrice(id,levels[id],platonicPrice);
            if (fundAbyss && next.hepteracts.abyss.BAL < cost.abyss) {
                if (autoCraft && id === 20 && !steps.length) {
                    const abyss = wallet.forge.abyss;
                    if (!abyss.unlocked) throw new Error('Locked forge abyss');
                    const batch = directAbyss(abyss, cost.abyss, remaining, steps);
                    if (!batch) throw new Error('PU20 needs more Abyss');
                    const debit = Math.min(remaining, batch.units * price * HEPTERACT_DATA.abyss.conversion);
                    remaining -= debit;
                    spentByType.abyss = debit;
                    next.hepteracts.abyss = { ...next.hepteracts.abyss, BAL: batch.balance, TIMES_CAP_EXTENDED: batch.expansions };
                } else craft('abyss',remaining,cost.abyss);
            }
            const shortage = (k: string) => { throw new Error('PU'+id+' needs more '+k); };
            if (next.hepteracts.abyss.BAL < cost.abyss) shortage('Abyss');
            for (const k of ['offerings','obtainium'] as const) {
                if (decimal[k].lt(cost[k])) {
                    if (!assumePlatonicMaterials) shortage(k);
                    decimal[k] = parseGameDataDecimal(0);
                } else decimal[k] = decimal[k].sub(cost[k]);
            }
            // Only offerings and Obtainium can recover while executing an
            // order. Every level needs all four cube costs in this bank.
            cubeKeys.forEach((key,i)=>{
                if (!(cubes[key] >= cost.cubes[i])) shortage(key);
                cubes[key] -= cost.cubes[i];
            });
            next.hepteracts.abyss = { ...next.hepteracts.abyss, BAL: next.hepteracts.abyss.BAL-cost.abyss };
            levels[id]++;
            steps.push({upgrade:id});
        }
        const spent = Object.values(spentByType).reduce((sum,n)=>sum+n,0);
        next.wowAbyssals = Math.max(0, entry.wowAbyssals - spent);
        return { entry:next, remaining, spent, spentByType, steps, cubes, decimal };
    };
}
