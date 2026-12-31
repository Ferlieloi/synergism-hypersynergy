import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import type { GameData } from '../../../types/data-types/hs-player-savedata';

export function settleConstants<T extends GameData>(tools: {
    shardFloor(api: HSGameDataAPI, data: T): T['ascendShards'];
    parseGameDataDecimal(value: T['ascendShards']): { log10(): number };
}, api: HSGameDataAPI, state: T): T;
