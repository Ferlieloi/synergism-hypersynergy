import { HSCorruptionPredictor } from '../../hs-modules/hs-corruption-predictor/hs-corruption-predictor';
import { HSCodes } from "../../hs-modules/hs-codes";
import { HSHepteracts } from "../../hs-modules/hs-hepteracts/hs-hepteracts";
import { HSAutoOrbs } from '../../hs-modules/hs-hepteracts/hs-auto-orbs';
import { HSHepteractDistributor } from "../../hs-modules/hs-hepteracts/hs-hepteract-distributor";
import { HSSingularitySearch } from "../../hs-modules/hs-singularity-search/hs-singularity-search";
import { HSStatsForNerds } from "../../hs-modules/hs-stats-for-nerds";
import { HSUI } from "../hs-ui";
import { HSSettings } from "../settings/hs-settings";
import { HSMouse } from "../hs-mouse";
import { HSStorage } from "../hs-storage";
import { HSAmbrosia } from "../../hs-modules/hs-ambrosia/hs-ambrosia";
import { HSPurpleAdvisor } from "../../hs-modules/hs-purple-advisor/hs-purple-advisor";
import { HSGameState } from "../hs-gamestate";
import { HSGameData } from "../gds/hs-gamedata";
import { HSGameDataAPI } from "../gds/hs-gamedata-api";
import { HSAutosing } from "../../hs-modules/hs-autosing/hs-autosing";
import { HSQOLButtons } from "../../hs-modules/hs-qol-buttons/hs-qol-buttons";
import { HSSubtabMemory } from "../../hs-modules/hs-subtab-memory";
import { HSAutoExport } from "../../hs-modules/hs-auto-export/hs-auto-export";
import { HSHeaderLoadoutIcons } from "../../hs-modules/hs-loadout-icons/hs-header-loadout-icons";
import { HSRebornELOETA } from "../../hs-modules/hs-reborn-elo-eta";
import { HSQuarkLedger } from "../../hs-modules/hs-quark-ledger/hs-quark-ledger";
import type { HSModuleDefinition } from "./hs-module";

/** Constructors and startup options for every enabled module. Initialization follows this list's order. */
export const HS_MODULE_DEFINITIONS = [
    {
        className: 'HSUI',
        moduleClass: HSUI,
        context: 'HSUI',
        moduleColor: 'royalblue',
        initImmediate: true
    },
    {
        className: 'HSStorage',
        moduleClass: HSStorage,
        context: 'HSStorage',
        moduleColor: 'wheat',
        initImmediate: true
    },
    {
        className: 'HSSettings',
        moduleClass: HSSettings,
        context: 'HSSettings',
        moduleColor: 'slategray',
    },
    {
        className: 'HSCodes',
        moduleClass: HSCodes,
        context: 'HSCodes',
        moduleColor: 'darkgoldenrod',
    },
    {
        className: 'HSHepteracts',
        moduleClass: HSHepteracts,
        context: 'HSHepteracts',
        moduleColor: 'slateblue',
    },
    {
        className: 'HSStatsForNerds',
        moduleClass: HSStatsForNerds,
        context: 'HSStatsForNerds',
        moduleColor: 'lightskyblue',
    },
    {
        className: 'HSSingularitySearch',
        moduleClass: HSSingularitySearch,
        context: 'HSSingularitySearch',
        moduleColor: 'goldenrod',
    },
    {
        className: 'HSMouse',
        moduleClass: HSMouse,
        context: 'HSMouse',
        moduleColor: 'gold',
    },
    {
        className: 'HSGameState',
        moduleClass: HSGameState,
        context: 'HSGameState',
        moduleColor: 'indianred',
    },
    {
        className: 'HSGameData',
        moduleClass: HSGameData,
        context: 'HSGameData',
        moduleColor: '#fbc531',
    },
    {
        className: 'HSGameDataAPI',
        moduleClass: HSGameDataAPI,
        context: 'HSGameDataAPI',
        moduleColor: '#fbc531',
    },
    { className: 'HSCorruptionPredictor', moduleClass: HSCorruptionPredictor, context: 'HSCorruptionPredictor', moduleColor: 'crimson' },
    {
        className: 'HSSubtabMemory',
        moduleClass: HSSubtabMemory,
        context: 'HSSubtabMemory',
        moduleColor: 'lightsalmon',
    },
    {
        className: 'HSAmbrosia',
        moduleClass: HSAmbrosia,
        context: 'HSAmbrosia',
        moduleColor: 'blueviolet',
    },
    {
        className: 'HSPurpleAdvisor',
        moduleClass: HSPurpleAdvisor,
        context: 'HSPurpleAdvisor',
        moduleColor: 'orchid',
    },
    {
        className: 'HSHeaderLoadoutIcons',
        moduleClass: HSHeaderLoadoutIcons,
        context: 'HSHeaderLoadoutIcons',
        moduleColor: 'khaki',
    },
    {
        className: 'HSHepteractDistributor',
        moduleClass: HSHepteractDistributor,
        context: 'HSHepteractDistributor',
        moduleColor: 'mediumslateblue',
    },
    {
        className: 'HSAutoOrbs',
        moduleClass: HSAutoOrbs,
        context: 'HSAutoOrbs',
        moduleColor: 'mediumslateblue',
    },
    {
        className: 'HSAutosing',
        moduleClass: HSAutosing,
        context: 'HSAutosing',
        moduleColor: '#00ff7f',
    },
    {
        className: 'HSQOLButtons',
        moduleClass: HSQOLButtons,
        context: 'HSQOLButtons',
        moduleColor: '#c0c0c0',
    },
    {
        className: 'HSAutoExport',
        moduleClass: HSAutoExport,
        context: 'HSAutoExport',
        moduleColor: '#7fb3d5',
    },
    {
        className: 'HSQuarkLedger',
        moduleClass: HSQuarkLedger,
        context: 'HSQuarkLedger',
        moduleColor: 'lightsteelblue',
    },
    {
        className: 'HSRebornELOETA',
        moduleClass: HSRebornELOETA,
        context: 'HSRebornELOETA',
        moduleColor: '#ff766a',
    }
] as const satisfies readonly HSModuleDefinition[];

export type HSRegisteredModuleDefinition = typeof HS_MODULE_DEFINITIONS[number];
export type HSModuleInstances = {
    [Definition in HSRegisteredModuleDefinition as Definition["className"]]: InstanceType<Definition["moduleClass"]>;
};
