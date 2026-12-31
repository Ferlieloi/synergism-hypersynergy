import type { HSDialogKind } from '../class/hs-core/dialogs/hs-game-dialogs';
import type { ConsumableGameEvents, VanillaGlobalEvent } from './data-types/hs-event-data';
import type { PseudoCoinUpgradeNames, TalismanKeys } from './data-types/hs-gamedata-api-types';
import type { TalismanShards } from './data-types/hs-player-savedata';
import type { HSHeaderButtonLayout, HSHeaderButtonDropTarget } from '../class/hs-core/header/hs-header-buttons';
import type { AscensionPayout } from '../class/hs-modules/hs-corruption-predictor/hs-corruption-snapshot';

export type ReadAntETAInputs = (tiers: number[]) => {
    requiredProduction: (rebornELO: number) => number;
    eloPerWorker: number;
    effectiveELO: number;
    logProduction: number[];
};

export type PlatonicUpgradeResource = 'obtainium' | 'offerings' | 'cubes' | 'tesseracts' | 'hypercubes' | 'platonics' | 'abyssals';
export type PlatonicUpgradeQuote = {
    costs: Record<PlatonicUpgradeResource, number>;
    affordable: Record<PlatonicUpgradeResource, boolean>;
};

export type QuarkLedgerCategory = 'primary' | 'miscellaneous';
export interface QuarkLedgerQuote {
    rows: Array<{ key: string; category: QuarkLedgerCategory; awarded: number; projected: number }>;
    credited: Record<QuarkLedgerCategory, number>;
}

/** Hooks supplied by the shared patcher. Optional for bookmarklets and older loaders. */
declare global {
    interface Window {
        HS_LOADER_INITIALIZED?: boolean;
        __HS_LIMITED_MODE?: boolean;
        __HS_LIMITED_NOTICE_SHOWN?: boolean;
        __HS_REPO?: string;
        __HS_VERSION?: string;
        __HS_PATCH_REPORT?: Record<string, boolean>;
        __HS_PATCH_AMBIGUOUS?: string[];
        __HS_STAGE_EXPOSED?: boolean;
        __HS_EXPORT_EXPOSED?: boolean;
        __HS_EXPORT_OUTPUT_PATCHED?: boolean;
        __HS_SILENT_EXPORT?: boolean;
        __HS_SUPPRESS_EXPORT_ONCE?: boolean;
        __HS_DIALOG_HOOK_PATCHED?: boolean;
        __HS_SAVE_IMPORT_HOOK_PATCHED?: boolean;
        __HS_HEADER_MODULES_PATCHED?: boolean;
        __HS_GLOBAL_EVENT_PATCHED?: boolean;
        __HS_synergismStage?: (mode: number) => string;
        __HS_getMaxChallenges?: (challenge: number) => number;
        __HS_calculateAscensionPayout?: () => AscensionPayout & { wowHepteracts?: number };
        __HS_getPlatonicUpgradeQuote?: (upgradeId: number, projectedPenalty?: number) => PlatonicUpgradeQuote;
        __HS_validateBlueberryTree?: (tree: unknown) => boolean;
        __HS_exportSynergism?: () => Promise<void>;
        __HS_tackHooks?: Array<() => void>;
        __HS_onAfterTack?: (callback: () => void) => void;
        __HS_dialogOrigin?: (kind: HSDialogKind, firstArg?: unknown) => unknown;
        __HS_onDialog?: (kind: HSDialogKind, origin: unknown) => { value: unknown } | undefined;
        __HS_onSaveImport?: (reset: unknown) => void;
        __HS_onPrimaryQuarkReset?: () => void;
        __HS_beforeDailyQuarkReset?: () => void;
        __HS_beforeSingularityQuarkSettlement?: () => void;
        __HS_calculateSingularityGoldenQuarks?: () => number;
        __HS_settleQuarks?: () => void;
        __HS_settleQuarksInActiveLoadout?: () => void;
        __HS_getQuarkLedgerQuote?: (tree?: Readonly<Record<string, number>>, ignoreEvents?: boolean) => QuarkLedgerQuote;
        __HS_getQuarkEventTiming?: () => {
            now: number;
            pageBuffs: readonly Readonly<Pick<VanillaGlobalEvent, 'end' | 'quark' | 'oneMind'>>[];
        };
        __HS_cubeOpeners?: Record<'wowCubes' | 'wowTesseracts' | 'wowHypercubes' | 'wowPlatonicCubes', { open(count: number): void }>;
        __HS_runManualAscension?: (reset: () => void) => void;
        __HS_openChallengeCubes?: () => boolean;
        __HS_openAutoAscendCubes?: () => boolean;
        __HS_deferCubeOpening?: boolean;
        __HS_headerModuleUnlocks?: Record<string, () => boolean>;
        __HS_beforeHeaderRender?: () => void;
        __HS_HEADER_CHALLENGE_SIZE_PATCHED?: boolean;
        __HS_compactChallengeText?: boolean;
        __HS_HEADER_BUTTONS_PATCHED?: boolean;
        __HS_headerButtonCapacity?: (defaultCapacity: number) => number;
        __HS_canJoinHeaderButtons?: (slot: readonly string[], id: string) => boolean | undefined;
        __HS_moveHeaderButton?: (layout: HSHeaderButtonLayout, id: string, region: string, target: HSHeaderButtonDropTarget) => boolean;
        __HS_HEADER_LONG_PRESS_PATCHED?: boolean;
        __HS_headerLongPressEnabled?: boolean;
        __HS_renderHeaderLayout?: () => void;
        __HS_parseSave?: (text: string) => Record<string, unknown> | null;
        __HS_stripHeaderModules?: <T>(player: T) => T;
        __HS_consumables?: Partial<ConsumableGameEvents>;
        // The game's own Decimals, read through parseGameDataDecimal. fragmentsInvested: only before game commit 075dfeaa
        __HS_talismans?: Readonly<Record<TalismanKeys, { readonly level: number; readonly fragmentsInvested?: Readonly<TalismanShards> }>>;
        __HS_globalEvent?: unknown;
        __HS_onGlobalEvent?: (event: unknown) => void;
        __HS_updateRebornELOETA?: (gameEstimateSeconds: number | undefined, readAntInputs?: ReadAntETAInputs) => void;
        __HS_pcoinLevels?: Partial<Record<PseudoCoinUpgradeNames, number>>;
        __HS_pcoinLevelsLoaded?: boolean;
        __HS_onPCoinChange?: () => void;
        __HS_quarkBonus?: { personal: number; global: number };
        __HS_onQuarkBonusChange?: () => void;
        __HS_i18next?: {
            language: string;
            t: (key: string, vars?: Record<string, string | number>) => unknown;
            getResourceBundle: (language: string, namespace: string) => Record<string, unknown> | undefined;
        };
    }
}
