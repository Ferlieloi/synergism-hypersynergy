const fs = require('node:fs')
const path = require('node:path')

// Add the C15 declarations to the actual Live predictor so the two searches
// always share the same ranking logic, interfaces and simulation tick length.
module.exports = file => {
    const name = path.basename(file)
    const source = fs.readFileSync(path.join(__dirname, name), 'utf8')
    if (name !== 'hs-corruption-prediction.ts') return source
    return fs.readFileSync(file, 'utf8') + '\n' + source
}
