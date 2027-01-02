const path=require('node:path')
const root=path.resolve(__dirname,'../../../..')
const base = './src/mod/class/hs-modules/hs-corruption-predictor/';
const entry={ contents: `export { tesseractOwned, settledForgeKey, sampleC15Growth, estimateC15Push, prepareC15Control, projectGrowth, estimateC15Hold, masteryGain } from '${base}hs-c15-settled';
    export * from '${base}hs-c15-farm';
    export { shardFloor } from '${base}hs-c15-settled';
    export { getRuneEXP, parseGameDataDecimal } from './src/mod/class/hs-core/gds/hs-gamedata-utils';
    export { cubeWindowShare, farmingTips } from './src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-advice';
    export { planHepteractDistribution } from './src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-distributor-plan';
    export { checkAntTimer, manualAntSettings } from '${base}hs-corruption-sacrifices';
    export { hepteractUnitsToReach } from './src/mod/class/hs-modules/hs-hepteracts/hs-hepteract-state';
    export { fortifyLegacyPlayer } from '${base}hs-c15-talismans';
    export { projectC15Control, projectC15Passes, projectC15Visit, resetPushTalismans } from '${base}hs-c15-control';
    export { prepareManualC15, prepareActiveIncome } from '${base}hs-c15-income';
    export { orderShortfall, manualPlatonicPrice, prepareC15Forges, readC15Wallet, autoAbyssBill } from '${base}hs-c15-forges';
    export { addProductionLogs, subtractLogs, affordableProductionBuildings, corruptionProductionStats } from '${base}hs-corruption-production';
    export { predictC15Coins, predictCorruptionLevel } from '${base}hs-corruption-prediction';
    export { buildC15ProductionModel, buildCorruptionPredictionModel, corruptionMaxLevel, corruptionChallengeCaps } from '${base}hs-corruption-prediction-model';
    export { computeFreeAntUpgradeLevels } from './src/mod/class/hs-core/gds/hs-gamedata-api-ant';
    export { HSGameDataAPI } from './src/mod/class/hs-core/gds/hs-gamedata-api';`, resolveDir: root, loader: 'ts' }
const overlay = {
    name: 'experimental-c15',
    setup(build) {
        build.onResolve({filter: /hs-c15-(settled|forges|income|farm|control|talismans)$/}, args => ({path: path.resolve(args.resolveDir, args.path + '.ts')}))
        build.onLoad({filter: /hs-(corruption-(prediction(-model)?|production)|c15-(settled|forges|income|farm|control|talismans))\.ts$/}, args => ({
            loader: 'ts', contents: require('./read-overlay.cjs')(args.path),
            resolveDir: path.dirname(args.path)
        }))
    }
}
module.exports={entry,overlay}
