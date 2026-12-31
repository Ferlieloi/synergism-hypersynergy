// A small DevTools protocol client over Node's built-in WebSocket (Node 22+): no package needed.
const fs = require('node:fs')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const trace = message => console.error(`[harness] ${message}`)
class CdpConnectionError extends Error { }

function timeoutSetting(name, fallback) {
    const value = Number(process.env[name] ?? fallback)
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) throw new Error(`${name} must be a positive timeout in milliseconds`)
    return value
}

async function connectCdp(port) {
    const startupMs = timeoutSetting('HS_CDP_STARTUP_MS', 30000)
    const requestMs = timeoutSetting('HS_CDP_REQUEST_MS', 60000)
    const end = Date.now() + startupMs
    trace(`Looking for a DevTools page on port ${port}`)
    let page, last = 'no page target yet'
    while (Date.now() < end) {
        try {
            const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(Math.max(1, Math.min(2000, end - Date.now()))) })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const pages = await response.json()
            page = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl)
            if (page) break
            last = 'no page target yet'
        } catch (error) { last = error.message }
        await sleep(Math.max(0, Math.min(200, end - Date.now())))
    }
    if (!page) throw new CdpConnectionError(`No DevTools page on port ${port} after ${startupMs} ms (${last}). Check Chrome startup and concurrent runs.`)
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
        const finish = error => {
            clearTimeout(timer)
            ws.removeEventListener('open', opened)
            ws.removeEventListener('error', failed)
            ws.removeEventListener('close', failed)
            if (error) { ws.close(); reject(error) } else resolve()
        }
        const opened = () => finish()
        const failed = () => finish(new CdpConnectionError(`DevTools WebSocket failed to open on port ${port}`))
        const timer = setTimeout(() => finish(new CdpConnectionError(`DevTools WebSocket opening timed out on port ${port}`)), Math.max(1, end - Date.now()))
        ws.addEventListener('open', opened)
        ws.addEventListener('error', failed)
        ws.addEventListener('close', failed)
    })

    let id = 0, connectionError
    const pending = new Map()
    const handlers = new Map()
    const on = (method, fn) => handlers.set(method, [...(handlers.get(method) ?? []), fn])
    const eventError = (method, error) => console.error(`[harness] ${method}: ${error.message}`)
    const emit = (method, params) => {
        for (const fn of handlers.get(method) ?? []) {
            try { Promise.resolve(fn(params)).catch(error => eventError(method, error)) }
            catch (error) { eventError(method, error) }
        }
    }
    const take = i => {
        const entry = pending.get(i)
        if (entry) { clearTimeout(entry.timer); pending.delete(i) }
        return entry
    }
    const disconnect = reason => {
        if (connectionError) return
        connectionError = new CdpConnectionError(`DevTools port ${port}: ${reason}`)
        for (const i of pending.keys()) {
            const entry = take(i)
            entry.reject(new CdpConnectionError(`${connectionError.message} while waiting for ${entry.method} (#${i})`))
        }
    }
    ws.addEventListener('close', ev => disconnect(`WebSocket closed (code ${ev.code})`))
    ws.addEventListener('error', () => { disconnect('WebSocket error'); ws.close() })
    const send = (method, params = {}, timeoutMs = requestMs) => new Promise((resolve, reject) => {
        if (connectionError) return reject(connectionError)
        const i = ++id
        const ms = Math.max(1, Math.min(requestMs, timeoutMs))
        const timer = setTimeout(() => {
            take(i)
            reject(new CdpConnectionError(`DevTools port ${port}: ${method} (#${i}) did not respond within ${ms} ms`))
        }, ms)
        pending.set(i, { method, resolve, reject, timer })
        try { ws.send(JSON.stringify({ id: i, method, params })) }
        catch (error) { take(i); reject(new CdpConnectionError(`DevTools port ${port}: could not send ${method} (#${i}): ${error.message}`)) }
    })

    // Console lines, kept from the last navigate() on: Runtime.enable replays the previous page's messages,
    // which would show up as false hits when counting log lines
    const logs = []
    let recording = false
    ws.addEventListener('message', ev => {
        const m = JSON.parse(ev.data)
        if (m.id) {
            const entry = take(m.id)
            if (entry) {
                if (m.error) entry.reject(new Error(`DevTools ${entry.method} (#${m.id}): ${m.error.message} (${m.error.code})`))
                else entry.resolve(m)
            }
        }
        if (!m.method) return
        if (m.method === 'Runtime.consoleAPICalled' && recording) {
            const line = `${m.params.type}: ${m.params.args.map(a => a.value ?? a.description).join(' ')}`
            logs.push(line); emit('log', line)
        }
        if (m.method === 'Runtime.exceptionThrown' && recording) {
            const line = `EXCEPTION: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`
            logs.push(line); emit('log', line)
        }
        // A native alert/confirm would freeze the page
        if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }).catch(error => eventError(m.method, error))
        emit(m.method, m.params)
    })

    const evaluate = async (expression, timeoutMs) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs)
        if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)
        return r.result?.result?.value
    }
    const waitFor = async (expression, ms = 20000) => {
        const end = Date.now() + ms
        while (Date.now() < end) {
            if (await evaluate(expression, end - Date.now()).catch(ignoreEvaluationError)) return true
            await sleep(Math.max(0, Math.min(250, end - Date.now())))
        }
        throw new Error(`Wait condition not met within ${ms} ms (port ${port}): ${expression}`)
    }
    const navigate = async url => { logs.length = 0; recording = true; trace(`Navigating on port ${port}`); await send('Page.navigate', { url }) }

    // Trusted clicks: code that checks event.isTrusted sees a real one
    const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse' })
    const rect = selector => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`)
    const click = async selector => { const r = await rect(selector); await mouse('mousePressed', r.x, r.y); await mouse('mouseReleased', r.x, r.y) }

    const setFiles = async (selector, files) => {
        const doc = await send('DOM.getDocument')
        const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector })
        if (!q.result.nodeId) throw new Error(`File input not found: ${selector}`)
        await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files })
    }
    const screenshot = async (file, clip) => {
        const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
        fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'))
    }
    const close = () => { disconnect('connection closed by harness'); ws.close() }
    try { await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable') }
    catch (error) { close(); throw error }
    trace(`DevTools connected on port ${port}`)
    return { send, on, evaluate, waitFor, navigate, mouse, rect, click, setFiles, screenshot, logs, sleep, close }
}

// A game expression may fail while its page is loading; a broken connection is not a transient expression failure.
function ignoreEvaluationError(error) {
    if (error instanceof CdpConnectionError) throw error
    return false
}

module.exports = { connectCdp, sleep, trace, ignoreEvaluationError }
