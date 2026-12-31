// Only profiles created here belong to the harness. Caller-supplied paths can hold a saved game.
const fs = require('node:fs')
const path = require('node:path')
const { paths } = require('./env.cjs')

const root = path.join(paths.repo, 'local', 'harness-out', 'temporary-profiles')
const marker = '.hs-owner.json'
const lifetime = 24 * 60 * 60 * 1000

function running(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0) return true
    try {
        process.kill(pid, 0)
        return true
    } catch (error) {
        return error.code !== 'ESRCH'
    }
}

function ordinaryDirectory(dir) {
    return fs.lstatSync(dir).isDirectory() && path.relative(dir, fs.realpathSync(dir)) === ''
}

function discardExpired(dir) {
    try {
        if (path.dirname(dir) !== root || !/^run-[A-Za-z0-9]{6}$/.test(path.basename(dir))) return
        const file = path.join(dir, marker)
        const stat = fs.lstatSync(file)
        if (!stat.isFile() || stat.size > 256 || Date.now() - stat.mtimeMs < lifetime) return
        if (!ordinaryDirectory(dir) || fs.existsSync(path.join(dir, '.keep'))) return
        const owner = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (owner.name !== path.basename(dir) || running(owner.browser) || running(owner.parent)) return
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 })
    } catch (error) {
        // Another launcher can be sweeping at the same time. Leave a busy folder for a later run.
        if (error.code !== 'ENOENT') console.warn('Could not clean test profile:', dir, error.message)
    }
}

function temporaryProfile() {
    fs.mkdirSync(root, { recursive: true })
    if (!ordinaryDirectory(root)) throw new Error('Temporary profile root must be a real directory: ' + root)
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory()) discardExpired(path.join(root, entry.name))
    }
    const dir = fs.mkdtempSync(path.join(root, 'run-'))
    if (process.env.HS_KEEP_PROFILE === '1') {
        fs.writeFileSync(path.join(dir, '.keep'), '')
        console.error('Keeping Chrome test profile:', dir)
    }
    const file = path.join(dir, marker)
    const closed = () => {
        try {
            const now = new Date()
            if (ordinaryDirectory(dir) && fs.lstatSync(file).isFile()) fs.utimesSync(file, now, now)
        } catch { /* The launch time remains the fallback after an interrupted run. */ }
    }
    return {
        dir,
        closed,
        track(proc) {
            if (!proc.pid) return
            const owner = { name: path.basename(dir), parent: process.pid, browser: proc.pid }
            fs.writeFileSync(file, JSON.stringify(owner), { flag: 'wx' })
            proc.once('exit', closed)
        }
    }
}

module.exports = { temporaryProfile }
