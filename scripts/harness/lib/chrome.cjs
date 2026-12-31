// Headless Chrome for the harnesses.
// synergism.cc and api.github.com never resolve: the game's dev asked for less traffic, and GitHub's API
// allows 60 requests per hour per IP, shared with the developer's own browser.
const { spawn, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const { once } = require('node:events')
const { trace } = require('./cdp.cjs')
const { chromePath } = require('./env.cjs')
const { temporaryProfile } = require('./temporary-profile.cjs')

const BLOCKED_HOSTS = '--host-resolver-rules=MAP synergism.cc ~NOTFOUND, MAP *.synergism.cc ~NOTFOUND, MAP api.github.com ~NOTFOUND'

async function launchChrome({ port, profile, width = 1600, height = 1000, args = [], fresh = false }) {
    // A leftover Chrome on the debug port would be driven instead of this one
    if (port) {
        const probe = net.createServer(socket => socket.destroy())
        try {
            probe.listen({ port, host: '127.0.0.1', exclusive: true })
            await once(probe, 'listening')
        } catch (error) {
            throw new Error(`Cannot use debug port ${port} (${error.code ?? error.message}). Choose a different PORT for concurrent runs.`)
        } finally { if (probe.listening) await new Promise(resolve => probe.close(resolve)) }
    }
    // An old profile holds the last run's save: the game would run its offline progress at load, before any import
    const executable = chromePath()
    const temporary = profile === undefined ? temporaryProfile() : null
    if (temporary) profile = temporary.dir
    else if (fresh) {
        fs.rmSync(profile, { recursive: true, force: true })
        fs.mkdirSync(profile, { recursive: true })
    }
    const proc = spawn(executable, [
        '--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
        `--window-size=${width},${height}`, BLOCKED_HOSTS,
        // The game's timers run at full speed while nothing is visible
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
        ...args, 'about:blank',
    ], { stdio: 'ignore', detached: process.platform !== 'win32' })
    await once(proc, 'spawn')
    trace(`Started browser PID ${proc.pid} (debug port ${port || 'automatic'})`)
    proc.once('exit', (code, signal) => trace(`Browser PID ${proc.pid} exited (${signal ?? code})`))
    // The whole tree: Chrome's child processes outlive a plain kill
    let stopped = false
    const kill = () => {
        if (stopped || !proc.pid || proc.exitCode !== null || proc.signalCode !== null) return
        try {
            if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000 })
            else process.kill(-proc.pid, 'SIGKILL')
            stopped = true
            // Some harnesses exit before the browser's exit event arrives.
            temporary?.closed()
        } catch (error) {
            if (proc.exitCode === null && proc.signalCode === null) {
                trace(`Could not confirm cleanup of browser PID ${proc.pid}: ${error.message}`)
                // Do not keep the harness alive solely because its browser could not be reaped.
                proc.unref()
            }
        }
    }
    try { temporary?.track(proc) } catch (error) {
        kill()
        throw error
    }
    return { pid: proc.pid, port, profile, kill }
}

module.exports = { launchChrome, BLOCKED_HOSTS }
