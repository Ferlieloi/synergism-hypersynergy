import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';

export function farmingMode(player: GameData): string | undefined;
export function risksAutoOmega(player: GameData): boolean;
export function farmElapsed(player: GameData): number;
export function barClockRate(api: HSGameDataAPI, player: GameData): number;
export function barRouting(player: GameData): [number | undefined, number | undefined, boolean] | undefined;
