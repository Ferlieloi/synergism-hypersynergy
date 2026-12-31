const test = require('node:test')
const assert = require('node:assert/strict')
const { patchBundle } = require('../lib/patcher.js')

const source = `
    function settle(kind, manual = false, $from = 'unknown') {
        if ($from !== 'autoAscend') player.climb = true
        if (kind === 'ascension' || kind === 'ascensionChallenge') {
            player.highestSingularityCount >= 10 && (player.autoOpenCubes && events.push('cube'),
                player.autoOpenTesseracts && events.push('tess'), player.autoOpenHypercubes && events.push('hyper'),
                player.autoOpenPlatonicsCubes && cubes.wowPlatonicCubes.open(1))
        }
        events.push('end')
    }
    return settle
`

test('manual deferral skips percentages independently of the challenge hook', () => {
    const window = {}, events = []
    const player = { highestSingularityCount: 10, autoOpenCubes: true }
    const code = patchBundle(source, { log() {}, warn() {} })
    const run = new Function('window', 'player', 'events', code)(window, player, events)
    assert.equal(window.__HS_PATCH_REPORT.challengeCubeOpening, true)
    run('ascensionChallenge')
    window.__HS_openChallengeCubes = () => { events.push('pass'); return false }
    assert.equal(window.__HS_deferCubeOpening, false)
    window.__HS_deferCubeOpening = true
    run('ascension')
    run('ascensionChallenge')
    window.__HS_deferCubeOpening = false
    window.__HS_openChallengeCubes = () => { events.push('claim'); return true }
    run('ascensionChallenge')
    run('ascension')
    run('reincarnationChallenge')
    player.highestSingularityCount = 9
    run('ascensionChallenge')
    assert.deepEqual(events, ['cube','end','end','pass','cube','end','claim','end','cube','end','end','end'])
})

test('only Auto Ascend delegates to the automatic opener, including native fallback', () => {
    const window = {}, events = []
    const player = { highestSingularityCount: 10, autoOpenCubes: true }
    const code = patchBundle(source, { log() {}, warn() {} })
    const run = new Function('window', 'player', 'events', code)(window, player, events)
    assert.equal(window.__HS_PATCH_REPORT.autoAscendCubeOpening, true)
    const auto = () => run('ascension', false, 'autoAscend')
    auto()
    window.__HS_openAutoAscendCubes = () => false
    auto()
    window.__HS_openAutoAscendCubes = () => { events.push('smart'); return true }
    auto()
    run('ascension')
    window.__HS_openChallengeCubes = () => { events.push('challenge'); return true }
    run('ascensionChallenge', false, 'autoAscend')
    window.__HS_deferCubeOpening = true
    run('ascension')
    assert.deepEqual(events, ['cube','end','cube','end','smart','end','cube','end','challenge','end','end'])
})
