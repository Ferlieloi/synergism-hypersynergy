import type { GameData } from '../../../types/data-types/hs-player-savedata';

export function limitedTimeClock(data: GameData): { remaining: number; divisor: number } | undefined;
