// Syncs the reading position of each book between devices through a secret
// gist in the user's GitHub account. Only positions travel: the books stay on
// each device and the settings stay per device.
//
// Gist file: { version: 1, books: { [bookId]: { pos, progress, title,
//                                               updatedAt, device, deviceName } } }
// For each book the most recent position wins.

const CONFIG_KEY = 'lector-guia:sync'
const PENDING_KEY = 'lector-guia:sync-pending'
const DEVICE_KEY = 'lector-guia:device'
const FILE = 'lector-posiciones.json'
const DESCRIPTION = 'Lector con guía: posiciones de lectura'
const API = 'https://api.github.com'

const read = (key, fallback) => {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback
    } catch {
        return fallback
    }
}

const write = (key, value) => {
    try {
        if (value == null) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify(value))
    } catch { /* storage unavailable */ }
}

// Tells this device apart from the others, even two of the same kind.
export const deviceId = (() => {
    let id = read(DEVICE_KEY, null)
    if (!id) write(DEVICE_KEY, id = Math.random().toString(36).slice(2, 10))
    return id
})()

export const deviceName = (() => {
    const ua = navigator.userAgent
    if (/iPhone/.test(ua)) return 'iPhone'
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad'
    if (/Macintosh/.test(ua)) return 'Mac'
    if (/Android/.test(ua)) return 'Android'
    if (/Windows/.test(ua)) return 'PC'
    return 'otro dispositivo'
})()

let config = read(CONFIG_KEY, null) // { token, gistId, login }
let pending = read(PENDING_KEY, {}) // positions not sent yet, by book id
let cache = null                    // last gist contents read

// ---- status, for the "Sincronizar" card ----------------------------------------

let status = { state: config ? 'idle' : 'off', login: config?.login }
const listeners = new Set()
const setStatus = change => {
    status = { ...status, ...change }
    for (const fn of listeners) fn(status)
}
export const onSyncStatus = fn => {
    listeners.add(fn)
    fn(status)
}
export const syncEnabled = () => !!config?.gistId

const failure = e => e?.status === 401
    ? { state: 'error', error: 'GitHub rechazó el token: puede haber vencido. Conectá de nuevo.' }
    : e?.status
        ? { state: 'error', error: `GitHub respondió con un error (${e.status}). Se reintentará.` }
        : { state: 'offline' }

// ---- GitHub API ----------------------------------------------------------------

const api = async (path, { method = 'GET', body, token = config?.token, keepalive = false } = {}) => {
    const response = await fetch(API + path, {
        method,
        keepalive,
        cache: 'no-store', // GitHub's API asks browsers to cache for 60 s
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body && JSON.stringify(body),
    })
    if (!response.ok) {
        const error = new Error(`GitHub ${response.status}`)
        error.status = response.status
        throw error
    }
    return response.status === 204 ? null : response.json()
}

const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
])

// Finds the gist another device already made, or creates it.
export async function connect(token) {
    token = token.trim()
    const user = await api('/user', { token })
    let gist = null
    for (let page = 1; page <= 10 && !gist; page++) {
        const list = await api(`/gists?per_page=100&page=${page}`, { token })
        gist = list.find(g => g.files?.[FILE])
        if (list.length < 100) break
    }
    gist ??= await api('/gists', {
        method: 'POST',
        token,
        body: {
            description: DESCRIPTION,
            public: false,
            files: { [FILE]: { content: JSON.stringify({ version: 1, books: {} }) } },
        },
    })
    config = { token, gistId: gist.id, login: user.login }
    write(CONFIG_KEY, config)
    cache = null
    setStatus({ state: 'idle', login: user.login, error: null })
    await flush()
}

export function disconnect() {
    config = null
    cache = null
    pending = {}
    write(CONFIG_KEY, null)
    write(PENDING_KEY, null)
    setStatus({ state: 'off', login: null, error: null })
}

async function fetchAll() {
    const gist = await api(`/gists/${config.gistId}`)
    const file = gist.files?.[FILE]
    let text = file?.content
    if (file?.truncated) text = await (await fetch(file.raw_url, { cache: 'no-store' })).text()
    let data
    try {
        data = JSON.parse(text)
    } catch {
        data = null
    }
    cache = { version: 1, ...data, books: { ...data?.books } }
    return cache
}

// All synced positions, or null when sync is off or GitHub can't be reached
// in time (then the app goes on with what this device knows).
export async function getAll(timeout = 3000) {
    if (!syncEnabled()) return null
    try {
        const data = await withTimeout(fetchAll(), timeout)
        setStatus({ state: 'ok', at: Date.now(), error: null })
        return data.books
    } catch (e) {
        setStatus(failure(e))
        return null
    }
}

// ---- sending ---------------------------------------------------------------------

let flushTimer = 0
let flushing = null

export function record(id, { pos, progress, title }) {
    if (!syncEnabled() || !id || !pos) return
    pending[id] = { pos, progress, title, updatedAt: Date.now(), device: deviceId, deviceName }
    write(PENDING_KEY, pending)
    clearTimeout(flushTimer)
    flushTimer = setTimeout(flush, 4000)
}

// Sends the pending positions. With keepalive (the app is being hidden or
// closed) it uses the gist as last read, since there is no time to read it.
export function flush({ keepalive = false } = {}) {
    if (!syncEnabled() || !Object.keys(pending).length) return Promise.resolve()
    if (flushing) return flushing.then(() => flush({ keepalive }))
    if (keepalive && !cache) return Promise.resolve()
    flushing = (async () => {
        const batch = { ...pending }
        try {
            setStatus({ state: 'saving' })
            const data = keepalive ? cache : await fetchAll()
            for (const [id, entry] of Object.entries(batch))
                if ((data.books[id]?.updatedAt ?? 0) <= entry.updatedAt) data.books[id] = entry
            await api(`/gists/${config.gistId}`, {
                method: 'PATCH',
                keepalive,
                body: { files: { [FILE]: { content: JSON.stringify(data) } } },
            })
            for (const id of Object.keys(batch))
                if (pending[id] === batch[id]) delete pending[id]
            write(PENDING_KEY, pending)
            setStatus({ state: 'ok', at: Date.now(), error: null })
        } catch (e) {
            setStatus(failure(e))
        } finally {
            flushing = null
        }
    })()
    return flushing
}

window.addEventListener('online', () => flush())
flush()
