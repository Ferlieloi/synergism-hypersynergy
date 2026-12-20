// Isolated Chromium host for the native Challenge 15 replay. The mod and the player's live
// browser are outside this harness. Each scenario loads the original save in its own profile.
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { connectCdp, sleep } = require('./cdp.cjs')
const { launchChrome } = require('./chrome.cjs')
const { paths, outDir, mustExist } = require('./env.cjs')
const { startGameServer, interceptGameServer, waitGameReady } = require('./game.cjs')
const { advanceC15Simulation, advanceC15Trace, installC15ReplayClock, createC15Replay } = require('./c15-replay.cjs')
const { createC15PushPolicy } = require('./c15-push-policy.cjs')
const { createC15Capture } = require('./c15-capture.cjs')
const { compareC15Branches } = require('./c15-income.cjs')

const C15_FORGE_KEYS = ['chronos', 'hyperrealism', 'challenge', 'abyss', 'accelerator', 'acceleratorBoost', 'multiplier']
const MAX_SEED = 2 ** 32 - 1
const DEFAULT_SEED = 1
const PUSH_TIMINGS = ['lowerChallengeMilliseconds', 'warmupSacrificeMilliseconds', 'scoreSacrificeMilliseconds']
const TRACE_EVENTS = ['tick', 'fast', 'slow', 'talismans', 'daily', 'quarks']

function validateC15SimulationOptions(options) {
    const {
        save, seconds, candidates = [], seed = DEFAULT_SEED, timestamp, onProgress,
        strategy = 'staged', policyOptions, tickMilliseconds = 5, trace, farmSeconds, horizonSeconds, stopAtPlateau = false
    } = options ?? {}
    if (typeof save !== 'string' || save.trim().length === 0) throw new TypeError('An encoded game save is required.')
    if (typeof seconds !== 'number' || seconds < 0 || !Number.isSafeInteger(Math.floor(seconds * 1000))) {
        throw new RangeError('The play window must be a nonnegative, finite number of seconds.')
    }
    if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) throw new RangeError('The seed must be a 32-bit unsigned integer.')
    if (timestamp !== undefined && (!Number.isInteger(timestamp) || timestamp <= 0 || timestamp > 8.64e15)) {
        throw new RangeError('The timestamp must be positive milliseconds since the Unix epoch.')
    }
    if (!Array.isArray(candidates)) throw new TypeError('Candidates must be an array.')
    if (farmSeconds !== undefined || horizonSeconds !== undefined) {
        if (!(farmSeconds > 0) || !Number.isSafeInteger(farmSeconds * 1000)
            || !Number.isFinite(horizonSeconds) || horizonSeconds < seconds + farmSeconds) {
            throw new RangeError('Provide a positive farm sample in seconds and a horizon covering the push and sample.')
        }
        if (trace !== undefined || !Number.isSafeInteger(seconds * 1000)
            || seconds * 1000 % tickMilliseconds || farmSeconds * 1000 % tickMilliseconds) {
            throw new Error('Compare farming with a fixed tick duration dividing the push and sample lengths.')
        }
        if (candidates.some(candidate => candidate?.balances !== undefined)) {
            throw new Error('Use actual spending to compare farming income.')
        }
    }
    if (strategy !== 'staged' && strategy !== 'saved-auto') throw new TypeError('The strategy must be staged or saved-auto.')
    if (typeof stopAtPlateau !== 'boolean' || (stopAtPlateau && (strategy !== 'staged' || trace !== undefined))) {
        throw new TypeError('Early stopping requires a staged push with fixed timing.')
    }
    if (!Number.isSafeInteger(tickMilliseconds) || tickMilliseconds < 1) {
        throw new RangeError('The tick duration must be a positive whole number of milliseconds.')
    }
    if (trace !== undefined && !Array.isArray(trace)) throw new TypeError('The replay trace must be an array.')
    if (trace !== undefined && options.tickMilliseconds !== undefined) throw new TypeError('Choose a captured trace or a fixed tick duration.')
    let previousTime = 0
    let recordedMilliseconds = 0
    const events = trace?.map((event, index) => {
        const { atMilliseconds, kind, dtMilliseconds } = event ?? {}
        if (!TRACE_EVENTS.includes(kind) || !Number.isFinite(atMilliseconds)
            || atMilliseconds < previousTime || atMilliseconds > seconds * 1000
            || (kind === 'tick' && (!Number.isFinite(dtMilliseconds) || dtMilliseconds <= 0))) {
            throw new RangeError(`Invalid or out-of-order replay trace event at index ${index}.`)
        }
        previousTime = atMilliseconds
        if (kind === 'tick') recordedMilliseconds += dtMilliseconds
        return kind === 'tick' ? { atMilliseconds, kind, dtMilliseconds } : { atMilliseconds, kind }
    })
    const duration = seconds * 1000
    if (events && ((duration > 0 && recordedMilliseconds === 0)
        || Math.abs(recordedMilliseconds - duration) > Math.max(1e-7, duration * 1e-9))) {
        throw new RangeError('The captured game ticks must cover the requested push duration.')
    }
    if (policyOptions !== undefined) {
        if (policyOptions === null || typeof policyOptions !== 'object' || Array.isArray(policyOptions)) {
            throw new TypeError('Staged push options must be an object.')
        }
        for (const [key, value] of Object.entries(policyOptions)) {
            if (key === 'finalSacrifices' && typeof value === 'boolean') continue
            if (PUSH_TIMINGS.includes(key) && Number.isFinite(value) && value > 0) continue
            throw new RangeError(`Invalid staged push option: ${key}.`)
        }
    }
    if (onProgress !== undefined && typeof onProgress !== 'function') throw new TypeError('onProgress must be a function.')
    const names = new Set(['hold'])
    const scenarios = candidates.map(candidate => {
        if (typeof candidate?.name !== 'string' || candidate.name.trim() === '' || names.has(candidate.name)) {
            throw new TypeError('Each candidate needs a unique nonempty name. "hold" names the baseline.')
        }
        names.add(candidate.name)
        const { name, spend, balances } = candidate
        if (spend !== undefined && balances !== undefined) throw new TypeError(`Candidate "${name}" must choose spending or hypothetical balances.`)
        const amounts = spend ?? balances ?? {}
        if ((spend === null || balances === null) || typeof amounts !== 'object' || Array.isArray(amounts)) {
            throw new TypeError(`Candidate "${name}" must give forge amounts in an object.`)
        }
        for (const [key, amount] of Object.entries(amounts)) {
            if (!C15_FORGE_KEYS.includes(key)) throw new TypeError(`Candidate "${name}" uses an unsupported forge: ${key}.`)
            if (!Number.isFinite(amount) || amount < 0 || (balances !== undefined && !Number.isInteger(amount))) {
                throw new RangeError(`Candidate "${name}" has an invalid ${key} amount.`)
            }
        }
        return { name, ...(spend !== undefined ? { spend: { ...spend } } : {}), ...(balances !== undefined ? { balances: { ...balances } } : {}) }
    })
    return { save: save.trim(), seconds, candidates: scenarios, seed, timestamp, onProgress,
        strategy, policyOptions, tickMilliseconds, trace: events, traceBundleSha256: options.traceBundleSha256,
        farmSeconds, horizonSeconds, stopAtPlateau }
}

// Anchor on the work each native function does. All bindings and the cadence are resolved from
// the same bundle. A changed or ambiguous anchor stops the replay before connecting Chrome.
async function patchC15ReplayBundle(bundle, { capture = false } = {}) {
    const { createPatchFinders } = await import('../../../src/loader/shared/patch-finders.mjs')
    const finders = createPatchFinders((label, candidates) => {
        if (candidates.length > 1) throw new Error(`The game bundle has ambiguous Challenge 15 replay anchors for ${label}.`)
    })
    const need = (name, value) => {
        if (!value) throw new Error(`The game bundle is missing the Challenge 15 replay anchor for ${name}.`)
        return value
    }
    const find = (label, anchor, markers) => need(label, finders.findEnclosingFunction(bundle, anchor, markers, label))
    const match = (label, regex, source = bundle) => {
        const matches = [...source.matchAll(regex)]
        if (matches.length !== 1) throw new Error(`Expected one Challenge 15 replay anchor for ${label}, found ${matches.length}.`)
        return matches[0]
    }
    const body = target => bundle.slice(target.bodyStart, target.bodyEnd)
    const tack = find('live resource tick', /\.timeWarp\b/g, ['autoPotion', 'purpleReactor', 'runeSacrifice'])
    const liveTick = find('live tick scheduler', /\.testingDtMultiplier\b/g, [`${tack.fnName}(`, 'Math.min'])
    const enter = find('challenge entry', /["']main\.ascendPrompt["']/g, ['currentChallenge.ascension=', 'highestchallengecompletions', 'enterChallenge'])
    const submit = find('challenge exit', /["']main\.exitAscensionChallenge["']/g, ['challenge15Exponent', 'challenge15Auto', 'retrychallenges'])
    const reload = find('save reload', /["']save\.loadFailed["']/g, ['preloadRecovery', 'decompressFromBase64'])
    const nativeCraft = find('forge auto-craft', /["']Hepteract Costs["']/g, ['TIMES_CAP_EXTENDED', 'HEPTERACT_CONVERSION', 'OTHER_CONVERSIONS', 'wowAbyssals'])
    const updates = find('fast native update', /["']challenge15Auto["']/g, ['currentChallenge.ascension===15', 'coinone', 'maxOfferings', 'challenge15Exponent'])
    const constants = find('native constant timers', /,250\)/g, ['timeWarp', ',200)', '5e3'])
    const sacrifice = find('ant sacrifice', /["']ants\.autoReset["']/g, ['antSacrificeTimerReal', 'crumbsThisSacrifice'])
    const score = match('C15 score and record update',
        /(?<player>[\w$]+)\.currentChallenge\.ascension===15&&(?<shop>[\w$]+)\("challenge15Auto","unlocked"\)\)\{let [\w$]+=(?<multiplier>[\w$]+)\(\);\k<player>\.coinsThisAscension\.gte\([^;]+?\k<player>\.challenge15Exponent=(?<calculate>[\w$]+)\(\),(?<update>[\w$]+)\(\)/g,
        body(updates)
    ).groups
    const craft = match('forge capacities and definitions',
        /let [\w$]+=(?<penalty>[\w$]+)\("Hepteract Costs"\),[\w$]+=[\w$]+\((?<key>[\w$]+)\),[\w$]+=(?<capacity>[\w$]+)\(\k<key>\),[\w$]+=Math\.floor\(.*?(?<=[*(])(?<forges>[\w$]+)\[\k<key>\]\.HEPTERACT_CONVERSION/g,
        body(nativeCraft)
    ).groups
    const debit = match('native forge debit',
        /\.wowAbyssals-=(?<debit>[\w$]+\*[\w$]+\*[\w$]+\[[\w$]+\]\.HEPTERACT_CONVERSION),/g, body(nativeCraft))
    const payout = match('native ascension hepteract payout',
        /\.wowAbyssals=Math\.min\(1e300,[\w$]+\.wowAbyssals\+(?<payout>[\w$]+\.wowHepteracts)\)/g)
    const reset = find('ascension reset', /\.wowAbyssals=Math\.min\(1e300,/g,
        ['.wowHepteracts', '.coinsThisAscension=', '.highestchallengecompletions'])
    const maxChallenge = match('lower-challenge completion cap',
        /\.currentChallenge\.ascension,[\w$]+=(?<cap>[\w$]+)\([\w$]+\);/g, body(submit)).groups.cap
    const antReady = match('ant sacrifice prerequisites',
        /(?<cooldown>[\w$]+)\([\w$]+\.antSacrificeTimerReal\),[\w$]+=(?<crumbs>[\w$]+)\([\w$]+\.ants\.crumbsThisSacrifice\)/g,
        body(sacrifice)).groups
    const achievement = match('ant sacrifice achievement',
        /(?<achievement>[\w$]+)\("antSacrificeUnlock"\)/g, body(tack)).groups.achievement
    const periodic = match('web fast, slow, and talisman updates',
        /(?<interval>[\w$]+)\(\(\)=>\{(?<global>[\w$]+)\.timeWarp\|\|[\w$]+\(\)\},5e3\),\k<interval>\(\(\)=>\{\k<global>\.timeWarp\|\|(?<slow>[\w$]+)\(\)\},200\),\k<interval>\(\(\)=>\{\k<global>\.timeWarp\|\|(?<fast>[\w$]+)\(\)\},(?<fastDelay>[\w$]+)\),\k<interval>\(\(\)=>\{\k<global>\.timeWarp\|\|(?<talismans>[\w$]+)\(\)\},250\)/g,
        body(constants)
    ).groups
    const reloadBody = body(reload)
    const daily = find('daily reset check', /\.dayCheck\b/g, ['Date.parse(', '.getDate()', '.toISOString()'])
    const dailyEdits = []
    let dailyDelay
    let startDailyTimer = ''
    if (!reloadBody.includes('.timeWarp||' + daily.fnName + '()')) {
        const delay = find('time until local midnight', /\.getDate\(\)\+1\)/g, ['.getFullYear()', '.getMonth()', '.getTime()-'])
        dailyDelay = delay.fnName
        const scheduler = find('daily reset scheduler', /\.timeWarp\b/g, [daily.fnName + '()', '!==void 0', '(1e3)'])
        const resetCall = daily.fnName + '()'
        const start = scheduler.bodyStart + body(scheduler).indexOf(resetCall)
        const registration = scheduler.fnName + '()'
        const at = reloadBody.indexOf(registration)
        if (at < 0 || at !== reloadBody.lastIndexOf(registration)) throw new Error('Expected one daily reset timer on reload.')
        // Keep the immediate day check on load. Start the timeout with the measured visit.
        dailyEdits.push({ start: reload.bodyStart + at, end: reload.bodyStart + at + registration.length, text: '0' })
        if (capture) {
            dailyEdits.push({ start, end: start + resetCall.length,
                text: 'window.__HS_C15_CAPTURE.interval("daily",' + daily.fnName + ')' })
            startDailyTimer = registration + ';'
        }
    } else {
        const poll = match('daily check interval',
            /(?<interval>[\w$]+)\(\(\)=>\{[\w$]+\.timeWarp\|\|(?<daily>[\w$]+)\(\)\},(?:3e4|30000)\)/g, reloadBody)
        if (poll.groups.interval !== periodic.interval || poll.groups.daily !== daily.fnName) {
            throw new Error('The game bundle changed its C15 replay timer registry.')
        }
        const start = reload.bodyStart + poll.index
        dailyEdits.push({ start, end: start + poll[0].length, text: capture ? interval('daily', daily.fnName, 30000) : '0' })
    }
    let quarks
    if (bundle.includes('.goldenQuarkLedger.awarded')) {
        const ordinary = find('quark ledger', /\.quarkLedger\.credited\b/g, ['.quarkLedger.awarded', '.quarksThisSingularity'])
        const golden = find('golden quark ledger', /\.goldenQuarkLedger\.awarded\b/g,
            ['.goldenQuarkLedger.base', '.goldenQuarks+=', '.multiplier()', 'for('])
        const calls = ordinary.fnName + '(),' + golden.fnName + '()'
        if (!body(constants).includes('(' + calls + ')},1e3)')) throw new Error('Unexpected quark ledger timer.')
        quarks = '()=>{' + calls + '}'
    }
    const decompression = match('save decoding', /(?<lz>[\w$.]+)\.decompressFromBase64\(/g, reloadBody).groups.lz
    const validation = match('successful save load',
        /if\(!(?<validate>[\w$]+\([\w$]+\))\)\{[\w$]+\(\);return\}/g,
        reloadBody)
    const refreshRunes = match('native rune level refresh',
        /(?<refresh>[\w$]+)=\(\{forceAchievementCheck:[\w$]+=[^,]+,sourcedFromUpdate:[\w$]+=[^}]+\}=\{\}\)=>\{/g
    ).groups.refresh
    const wallClock = match('daily wall clock',
        /(?<date>[\w$]+)=new Date,(?<perf>[\w$]+)=(?<now>[\w$]+)\(\),[\w$]+=\(\)=>(?<start>\k<date>\.getTime\(\)\+\(\k<now>\(\)-\k<perf>\))/g)
    const hook = `
        if (${periodic.fastDelay} !== 50) throw new Error("Unsupported C15 replay fast update interval");
        window.__HS_C15_REPLAY ??= (${createC15Replay.toString()})({
            player: () => ${score.player},
            tick: dt => ${tack.fnName}(dt * ${periodic.global}.testingDtMultiplier),
            fast: ${periodic.fast}, slow: ${periodic.slow}, talismans: ${periodic.talismans},
            daily: ${daily.fnName}, dailyDelay: ${dailyDelay}, quarks: ${quarks},
            enter: () => {
                window.__HS_C15_LAST_PAYOUT = 0;
                ${enter.fnName}(15);
                return window.__HS_C15_LAST_PAYOUT;
            },
            ascend: () => {
                window.__HS_C15_LAST_PAYOUT = 0;
                ${reset.fnName}("ascension");
                return window.__HS_C15_LAST_PAYOUT;
            },
            submit: async () => {
                window.__HS_C15_LAST_PAYOUT = 0;
                await ${submit.fnName}("ascensionChallenge", true);
                return window.__HS_C15_LAST_PAYOUT;
            },
            craft: (key, budget) => {
                window.__HS_C15_LAST_DEBIT = 0;
                ${nativeCraft.fnName}(key, budget);
                return window.__HS_C15_LAST_DEBIT;
            },
            capacity: ${craft.capacity}, unlocked: key => ${craft.forges}[key].UNLOCKED(),
            craftPenalty: () => ${craft.penalty}("Hepteract Costs"),
            score: ${score.calculate}, scoreMultiplier: ${score.multiplier}, autoRecord: () => ${score.shop}("challenge15Auto", "unlocked"),
            reward: () => ${periodic.global}.challenge15Rewards.wowHepteracts.value,
            maxChallenge: ${maxChallenge},
            enterLower: index => ${enter.fnName}(index, true),
            settleLower: index => ${submit.fnName}(index <= 5 ? "transcensionChallenge" : "reincarnationChallenge", true, true),
            antReady: () => ${achievement}("antSacrificeUnlock") && ${antReady.cooldown}(${score.player}.antSacrificeTimerReal)
                && ${antReady.crumbs}(${score.player}.ants.crumbsThisSacrifice),
            sacrificeAnts: () => ${sacrifice.fnName}(true),
            normalizeSave: (save, requestedTime) => {
                const player = JSON.parse(${decompression}.decompressFromBase64(save) || atob(save));
                const savedTime = player.offlinetick;
                const timestamp = requestedTime ?? (Number.isFinite(savedTime) && savedTime > 0 ? savedTime : Date.UTC(2026, 0, 1));
                player.offlinetick = timestamp;
                return {save: btoa(JSON.stringify(player)), timestamp};
            },
            load: async save => {
                window.__HS_C15_VALIDATED = false;
                await ${reload.fnName}(false, save);
                if (!window.__HS_C15_VALIDATED) throw new Error("The game did not import the provided save");
                // Reload refreshes rune levels before all upgrade effects are restored. With zero
                // offline time, refresh them again before native forge prices read their levels.
                ${refreshRunes}({forceAchievementCheck:false});
            },
        }, window.__HS_C15_CLOCK, ${advanceC15Simulation.toString()}, ${advanceC15Trace.toString()},
            ${JSON.stringify(C15_FORGE_KEYS)}, ${createC15PushPolicy.toString()});
    `
    // Keep game progression and saves on the replay clock. Leave startup, reload, and account
    // request handling intact. The close-visuals branch of constantIntervals is still needed.
    const periodicRegistration = match('constant timer registration', /[\s\S]+?(?=,[\w$]+\(\)\|\|[\w$]+\(\)\s*$)/g, body(constants))
    function interval(kind, fn, delay) {
        return `${periodic.interval}(()=>{${periodic.global}.timeWarp||window.__HS_C15_CAPTURE.interval("${kind}",${fn})},${delay})`
    }
    let constantRegistration = hook + '0'
    let tickEdit = { start: liveTick.bodyStart, text: 'if(window.__HS_C15_CLOCK)return;' }
    if (capture) {
        const tick = match('adaptive scheduler resource call',
            /let (?<now>[\w$]+)=(?<clock>[\w$]+)\(\),[\w$]+=\k<now>-(?<previous>[\w$]+);(?<average>[\w$]+)\+=.*?(?<call>[\w$]+\((?<seconds>[\w$]+\/1e3)\*[\w$]+\.testingDtMultiplier\)),\k<previous>\+=/g,
            body(liveTick))
        const { clock, previous, average, call, seconds } = tick.groups
        if (call !== `${tack.fnName}(${seconds}*${periodic.global}.testingDtMultiplier)`) {
            throw new Error('The game bundle changed its C15 adaptive resource tick.')
        }
        const start = liveTick.bodyStart + tick.index + tick[0].indexOf(call)
        tickEdit = { start, end: start + call.length,
            text: `window.__HS_C15_CAPTURE?.tick(${seconds}, dt=>${tack.fnName}(dt*${periodic.global}.testingDtMultiplier))` }
        constantRegistration = hook + `
            window.__HS_C15_CAPTURE ??= (${createC15Capture.toString()})(window.__HS_C15_REPLAY, window.__HS_C15_CLOCK, () => {
                ${previous} = ${clock}();
                ${average} = 0;
                ${startDailyTimer}
            });
        ` + [
            interval('slow', periodic.slow, 200),
            interval('fast', periodic.fast, periodic.fastDelay),
            interval('talismans', periodic.talismans, 250),
            ...(quarks ? [interval('quarks', quarks, 1000)] : [])
        ].join(',')
    }
    const wallClockStart = wallClock.index + wallClock[0].length - wallClock.groups.start.length
    const validationStart = reload.bodyStart + validation.index + 'if(!'.length
    const debitStart = nativeCraft.bodyStart + debit.index + '.wowAbyssals-='.length
    const payoutStart = payout.index + payout[0].length - payout.groups.payout.length - 1
    return [
        tickEdit,
        { start: constants.bodyStart, end: constants.bodyStart + periodicRegistration[0].length, text: constantRegistration },
        { start: wallClockStart, end: wallClockStart + wallClock.groups.start.length, text: 'window.__HS_C15_CLOCK.now()' },
        { start: validationStart, end: validationStart + validation.groups.validate.length, text: `(window.__HS_C15_VALIDATED=${validation.groups.validate})` },
        { start: debitStart, end: debitStart + debit.groups.debit.length, text: `(window.__HS_C15_LAST_DEBIT=${debit.groups.debit})` },
        { start: payoutStart, end: payoutStart + payout.groups.payout.length, text: `(window.__HS_C15_LAST_PAYOUT=${payout.groups.payout})` },
        ...dailyEdits
    ].sort((a, b) => b.start - a.start).reduce((source, edit) =>
        source.slice(0, edit.start) + edit.text + source.slice(edit.end ?? edit.start), bundle)
}

async function chromeDebugPort(profile) {
    const file = path.join(profile, 'DevToolsActivePort')
    for (let attempt = 0; attempt < 100; attempt++) {
        const port = await fs.promises.readFile(file, 'utf8').then(text => Number(text.split(/\r?\n/, 1)[0]), () => 0)
        if (port > 0) return port
        await sleep(100)
    }
    throw new Error('Chrome did not publish its local debugging port.')
}

async function runC15Scenario(server, profile, options, candidate) {
    const chrome = await launchChrome({
        port: 0, profile, args: [
            '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'
        ]
    })
    let cdp
    try {
        cdp = await connectCdp(await chromeDebugPort(profile))
        await interceptGameServer(cdp, server.origin, { blockExternal: true, fallbacks: {
            'stripe-upgrades.json': { upgrades: [], playerUpgrades: [] },
            'quark-bonus.json': { bonus: 0 }
        } })
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `window.__HS_C15_CLOCK=(${installC15ReplayClock.toString()})({ nativePerformance: ${Boolean(options.capture)} });`
        })
        await cdp.navigate(server.origin + '/')
        await waitGameReady(cdp, { until: '!!window.__HS_C15_REPLAY', ms: 25000 })
        const args = [options.save, options.timestamp ?? null, options.seed].map(value => JSON.stringify(value)).join(',')
        await cdp.evaluate(`(() => {
            window.__HS_C15_REPLAY.load(${args}).then(
                () => window.__HS_C15_LOAD = {ready: true},
                error => window.__HS_C15_LOAD = {error: error.message}
            );
            return true;
        })()`)
        await waitGameReady(cdp, { until: '!!window.__HS_C15_LOAD', ms: 25000 })
        const status = await cdp.evaluate('window.__HS_C15_LOAD')
        if (status.error) throw new Error(status.error)
        const end = options.seconds * 1000
        const farmMilliseconds = options.farmSeconds && options.farmSeconds * 1000
        const configuration = { endMilliseconds: end, strategy: options.strategy, policyOptions: options.policyOptions,
            farmOnly: options.farmOnly, farmMilliseconds,
            tickMilliseconds: options.tickMilliseconds, trace: options.trace }
        const preparation = await cdp.evaluate(`(() => {
            const preparation = window.__HS_C15_REPLAY.prepare(${JSON.stringify(candidate)}, ${JSON.stringify(configuration)});
            ${options.capture ? `window.__HS_C15_CAPTURE.begin(${options.seconds});` : ''}
            return preparation;
        })()`)
        if (!preparation) throw new Error('The browser did not return a starting state for the Challenge 15 push.')
        const measureFarm = async () => {
            const farm = await cdp.evaluate(`window.__HS_C15_REPLAY.farm(${farmMilliseconds})`)
            if (!farm) throw new Error('The browser did not finish the farming sample.')
            return farm
        }
        if (options.farmOnly) return { name: candidate.name, ...preparation, farm: await measureFarm() }

        if (options.capture) {
            await cdp.waitFor('!!window.__HS_C15_CAPTURE.result()', end + 30000)
            const { value, error } = await cdp.evaluate('window.__HS_C15_CAPTURE.result()')
            if (error) throw new Error(error)
            if (!value?.end || !value?.exit) throw new Error('The browser did not return a finished Challenge 15 capture.')
            return { ...preparation, ...value }
        }

        const batchMilliseconds = options.trace ? 1000
            : Math.max(1, Math.floor(1000 / options.tickMilliseconds)) * options.tickMilliseconds
        for (let elapsed = 0; elapsed < end || (elapsed === 0 && options.trace?.length);) {
            elapsed = Math.min(end, elapsed + batchMilliseconds)
            const plateau = await cdp.evaluate(`window.__HS_C15_REPLAY.advance(${elapsed})`)
            if (elapsed === end || (options.stopAtPlateau && plateau)) break
        }
        await cdp.evaluate(`(() => {
            window.__HS_C15_REPLAY.finish().then(
                result => window.__HS_C15_FINISH = {result},
                error => window.__HS_C15_FINISH = {error: error.message}
            );
            return true;
        })()`)
        await waitGameReady(cdp, { until: '!!window.__HS_C15_FINISH', ms: 10000 })
        const { result, error } = await cdp.evaluate('window.__HS_C15_FINISH')
        if (error) throw new Error(error)
        if (!result?.end || !result?.exit) throw new Error('The browser did not return a finished Challenge 15 push.')
        if (farmMilliseconds) result.farm = await measureFarm()
        return { name: candidate.name, ...preparation, ...result }
    } catch (error) {
        const pageError = cdp?.logs.find(line => line.startsWith('EXCEPTION: '))?.split('\n')[0]
        if (pageError) throw new Error(`${error.message}\n${pageError}`, { cause: error })
        throw error
    } finally {
        cdp?.close()
        chrome.kill()
    }
}

async function removeReplayDirectory(root, directory) {
    if (!fs.existsSync(directory)) return
    const relative = path.relative(fs.realpathSync(root), fs.realpathSync(directory))
    if (relative && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)) {
        await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
}

async function runC15Harness(options) {
    const bundle = fs.readFileSync(mustExist(paths.gameBundle, 'run node scripts/tools/update-game.cjs'))
    const bundleSha256 = createHash('sha256').update(bundle).digest('hex')
    if (options.traceBundleSha256 !== undefined && options.traceBundleSha256 !== bundleSha256) {
        throw new Error('This trace was captured on a different game build. Capture a new trace with the current game bundle.')
    }
    const replayAssets = path.join(path.dirname(paths.gameBundle), 'replay-assets', bundleSha256)
    const gameDir = process.env.HS_GAME_DIR || replayAssets
    mustExist(path.join(gameDir, 'index.html'), 'run node scripts/tools/update-game.cjs --replay-assets or set HS_GAME_DIR to matching game assets')
    const patched = await patchC15ReplayBundle(bundle.toString('utf8'), { capture: options.capture })
    const server = startGameServer({ port: 0, host: '127.0.0.1', bundle: patched, gameDir })
    const replayRoot = outDir('c15-replay')
    const directory = fs.mkdtempSync(path.join(replayRoot, randomUUID()))
    try {
        await server.ready
        const plans = [{ name: 'hold' }, ...options.candidates]
        const scenarios = options.farmSeconds ? [...plans, ...plans] : plans
        const results = []
        for (const [index, candidate] of scenarios.entries()) {
            options.onProgress?.({ name: candidate.name, index, total: scenarios.length })
            const profile = path.join(directory, String(index))
            try {
                results.push(await runC15Scenario(server, profile, { ...options, farmOnly: index >= plans.length }, candidate))
            } finally {
                await removeReplayDirectory(directory, profile)
            }
        }
        const [baseline, ...candidates] = results.slice(0, plans.length)
        if (options.capture) {
            return { seconds: options.seconds, seed: options.seed, strategy: options.strategy, bundleSha256, ...baseline }
        }
        const timing = options.trace ? { kind: 'trace', events: options.trace.length }
            : { kind: 'fixed', tickMilliseconds: options.tickMilliseconds }
        const output = { seconds: options.seconds, seed: options.seed, strategy: options.strategy, timing, bundleSha256,
            stopAtPlateau: options.stopAtPlateau, policyOptions: options.policyOptions, baseline, candidates }
        if (options.farmSeconds) {
            output.farmOnly = results.slice(plans.length)
            output.income = compareC15Branches(output, options.horizonSeconds)
        }
        return output
    } finally {
        server.close()
        await removeReplayDirectory(replayRoot, directory)
    }
}

function simulateC15Push(input) {
    return runC15Harness(validateC15SimulationOptions(input))
}

function captureC15Trace({ save, seconds, seed, timestamp, strategy = 'saved-auto', policyOptions }) {
    const options = validateC15SimulationOptions({ save, seconds, seed, timestamp, strategy, policyOptions })
    if (seconds <= 0) throw new RangeError('The capture duration must be positive.')
    return runC15Harness({ ...options, capture: true })
}

module.exports = { C15_FORGE_KEYS, patchC15ReplayBundle, simulateC15Push, captureC15Trace, validateC15SimulationOptions }
