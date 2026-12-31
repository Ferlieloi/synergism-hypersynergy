const fs = require('node:fs');
const path = require('node:path');
const prototype = path.join(__dirname, 'experiments/hepteract/prototype');
const workerSourcePlugin = require('./heater-worker-plugin.cjs');
const { workerDiagnostics } = require('./corruption-worker-plugin.cjs');
const { entry, overlay } = require('./experiments/hepteract/prototype/simulator-build.cjs');

module.exports = ({ minify, define }) => workerSourcePlugin({
    entryPoint: 'scripts/experiments/hepteract/browser-worker.cjs',
    sourceModule: 'hs-hepteract-worker-source',
    minify, define,
    // The overlay resolves imports relative to the mod. Its physical TS
    // sources therefore do not appear in the inner build's metafile.
    extraWatchFiles: fs.readdirSync(prototype).filter(name => name.endsWith('.ts'))
        .map(name => path.join(prototype, name)),
    plugins: [workerDiagnostics, overlay, {
        name: 'wallet-browser',
        setup(build) {
            build.onResolve({ filter: /^\.\/planner-platform\.cjs$/ }, () => ({
                path: path.resolve(__dirname, 'experiments/hepteract/browser-platform.cjs'),
            }));
            build.onResolve({ filter: /^hs-wallet-simulator$/ }, () => ({ path: 'runtime', namespace: 'wallet' }));
            build.onLoad({ filter: /.*/, namespace: 'wallet' }, () => entry);
        },
    }],
});
