// Type-check the same source substitutions as the esbuild test runner without touching the mod.
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../../../..')
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile)
const { fileNames, options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root, { noEmit: true })
const folder = path.join(root,'src/mod/class/hs-modules/hs-corruption-predictor')
const host = ts.createCompilerHost(options)
const exists = host.fileExists.bind(host), read = host.readFile.bind(host)
const override = name => path.dirname(path.resolve(name)) === folder && /^hs-(corruption-(prediction(-model)?|production)|c15-(settled|forges|income|farm|control|talismans))\.ts$/.test(path.basename(name))
host.fileExists = name => override(name) || exists(name)
host.readFile = name => override(name) ? require('./read-overlay.cjs')(name) : read(name)
const program = ts.createProgram([...fileNames, path.join(folder, 'hs-c15-control.ts'), path.join(folder, 'hs-c15-settled.ts'), path.join(folder, 'hs-c15-forges.ts'), path.join(folder, 'hs-c15-income.ts'), path.join(folder, 'hs-c15-farm.ts')], options, host)
const errors = ts.getPreEmitDiagnostics(program)
if (errors.length) {
    console.error(ts.formatDiagnostics(errors,host))
    process.exitCode = 1
} else console.log('C15 prototype type check passed.')
