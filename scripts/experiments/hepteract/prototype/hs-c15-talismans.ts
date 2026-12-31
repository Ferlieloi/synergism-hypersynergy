import Decimal from 'break_infinity.js';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import type { TalismanKeys } from '../../../types/data-types/hs-gamedata-api-types';
import { getTalismanLevelCap } from '../../hs-core/gds/hs-gamedata-api-talisman';
import { getTalismanMaxLevel, talismanLevelCost, talismanBaseMultipliers, talismanCostKeys } from '../../hs-core/gds/hs-gamedata-tables';
import { parseGameDataDecimal } from '../../hs-core/gds/hs-gamedata-utils';
import type { GameData, GameDecimal } from '../../../types/data-types/hs-player-savedata';

// Every ascension, including entering and leaving C15, resets these eight.
// Copy only those tiers. All other talisman investments survive.
export function resetPushTalismans<T extends GameData>(entry: T) {
    const talismans = {...entry.talismans};
    for (const key of ['exemption','chronos','midas','metaphysics','polymath','mortuus','plastic','wowSquare'] as const) {
        const empty = {...talismans[key]};
        for (const k of talismanCostKeys) empty[k] = { mantissa: 0, exponent: 0 } as unknown as GameDecimal;
        talismans[key] = empty;
    }
    return {...entry,talismans};
}

// A legacy save can be hundreds of levels below today's caps. The first
// autobuy after import fills up to the next rarity, in order, from one wallet.
// Current snapshots already contain these purchases.
export function fortifyLegacyPlayer(api: HSGameDataAPI, player: GameData): GameData {
    return 'firstOwnedCoin' in player ? fortify(api,player,false) : player;
}

export function fortify(api: HSGameDataAPI, player: GameData, settled: boolean): GameData {
    if (!player.autoFortifyToggle ||
        !(player.researches[130] || player.researches[135])) return player;
    const ctx = api.createCalculationSnapshot(player);
    ctx._updateGameData(player);
    const updated = {...player, talismans:{...player.talismans}};
    const fields = {
        shard:'talismanShards', commonFragment:'commonFragments', uncommonFragment:'uncommonFragments',
        rareFragment:'rareFragments', epicFragment:'epicFragments', legendaryFragment:'legendaryFragments',
        mythicalFragment:'mythicalFragments'
    } as const;
    for (const t of Object.keys(talismanBaseMultipliers) as TalismanKeys[]) {
        if (!player.talismans[t]) continue;
        const rarity = ctx.talisman.getTalismanRarity(t);
        if (!rarity) continue;
        const level = ctx.talisman.getTalismanLevel(t);
        const max = getTalismanMaxLevel(t);
        const next = level < max ? Math.ceil(max * rarity / 6) :
            [2*max,4*max,8*max].find(n => n > level) ?? Infinity;
        const limit = Math.min(settled ? Infinity : next, getTalismanLevelCap(t,ctx));
        const invested = updated.talismans[t] = {...player.talismans[t]};
        for (let i=level; i<limit; i++) {
            const cost = talismanLevelCost(t,i);
            if (talismanCostKeys.some(k=>cost[k].gt(parseGameDataDecimal(updated[fields[k]])))) break;
            for (const k of talismanCostKeys) {
                const f = fields[k];
                updated[f] = parseGameDataDecimal(updated[f]).minus(cost[k]) as unknown as GameDecimal;
                const total = parseGameDataDecimal(invested[k]).plus(cost[k]);
                // Adding to zero can return the price itself. Keep shared
                // prices private even if the caller mutates this investment.
                invested[k] = (total === cost[k] ? new Decimal(total) : total) as unknown as GameDecimal;
            }
        }
    }
    return updated;
}
