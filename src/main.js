import { settings, onSettingChange, loadPosition, savePosition, THEMES } from './settings.js'
import { ReadingGuide } from './guide/readingGuide.js'
import { setupControls } from './guide/controls.js'
import { setupToolbar } from './ui/toolbar.js'
import { setupToc } from './ui/toc.js'
import { setupLibrary } from './ui/library.js'
import { bookId, saveBook, updateBook, getBookFile, listBooks, thumbnail } from './library.js'
import * as sync from './sync.js'
import { setupSync } from './ui/sync.js'

const $ = id => document.getElementById(id)
const area = $('reader-area')
const fileInput = $('file-input')
const help = $('help')

let reader = null
let currentFile = null
let currentBookId = null
let currentProgress = null
let currentTitle = ''
let lastSavedAt = 0
const getReader = () => reader

const guide = new ReadingGuide($('guide-layer'))

// Play / pause of the automatic word by word reading.
const syncPlay = playing => {
    $('play-btn').textContent = playing ? '❚❚ Pausa' : '▶ Reproducir'
    $('touch-play').textContent = playing ? '❚❚' : '▶'
    for (const b of [$('play-btn'), $('touch-play')]) {
        b.setAttribute('aria-pressed', playing)
        b.setAttribute('aria-label', playing ? 'Pausar la lectura automática' : 'Reproducir la lectura automática')
    }
}
guide.onPlayChange = syncPlay
syncPlay(false)
for (const b of [$('play-btn'), $('touch-play')]) b.addEventListener('click', () => guide.togglePlay())

const openFile = () => fileInput.click()
const toggleHelp = () => help.open ? help.close() : help.showModal()
const closeHelp = () => help.open && help.close()

const toolbar = setupToolbar({ getReader, openFile, toggleHelp, showLibrary: () => showLibrary() })
const toc = setupToc()
const shelf = setupLibrary({ onOpen: id => openFromLibrary(id), onAdd: openFile })
setupSync()

// ---- notices -------------------------------------------------------------------

let toastTimer = 0
const toast = (message, action) => {
    $('toast-text').textContent = message
    const button = $('toast-action')
    button.hidden = !action
    button.onclick = () => {
        $('toast').hidden = true
        action?.run()
    }
    if (action) button.textContent = action.label
    $('toast').hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => $('toast').hidden = true, action ? 15000 : 6000)
}
$('toast-close').addEventListener('click', () => $('toast').hidden = true)
const percent = x => x == null ? '' : ` (${Math.round(x * 100)} %)`
const controls = setupControls({
    guide,
    getReader,
    actions: {
        openFile,
        toggleHelp,
        toggleToc: toc.toggle,
        showLibrary: () => showLibrary(),
        closePanels: () => { closeHelp(); toc.close(); toolbar.closeColors() },
    },
})

// ---- theme -----------------------------------------------------------------

const applyTheme = () => {
    const t = THEMES[settings.theme]
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.style.setProperty('--page-bg', t.pageBg)
    document.documentElement.style.setProperty('--pdf-filter', t.pdfFilter)
    // iOS paints the strip under the clock and battery with this colour:
    // it has to match the top bar of the current theme.
    const barColor = getComputedStyle(document.documentElement).getPropertyValue('--bar-bg').trim()
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColor)
}
applyTheme()

onSettingChange(key => {
    if (key === 'theme') applyTheme()
    if ((key === 'theme' || key === 'fontSize') && reader?.kind === 'book') reader.applyStyles()
    guide.render()
})

// ---- opening files -----------------------------------------------------------

const isPDF = async file => {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return true
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer())
    return String.fromCharCode(...head) === '%PDF-'
}

// Closes the open book, if any, keeping its reading position.
function closeBook() {
    savePositionNow()
    reader?.destroy()
    reader = null
    currentFile = null
    currentBookId = null
    currentProgress = null
    currentTitle = ''
    guide.detach()
    toc.setReader(null)
    document.body.classList.remove('has-doc')
    toolbar.setLocation('')
}

async function showLibrary() {
    closeBook()
    toolbar.setTitle('Biblioteca')
    $('library').hidden = false
    await shelf.render()
    // Progress read on other devices shows on the shelf too.
    const remote = await sync.getAll()
    if (!remote || reader) return
    const books = await listBooks().catch(() => [])
    let changed = false
    for (const book of books) {
        const r = remote[book.id]
        if (r && r.device !== sync.deviceId && r.updatedAt > (book.lastOpened ?? 0)) {
            await updateBook(book.id, { progress: r.progress ?? book.progress, lastOpened: r.updatedAt })
            changed = true
        }
    }
    if (changed && !reader) shelf.render()
}

async function openFromLibrary(id) {
    const file = await getBookFile(id).catch(() => null)
    if (file) return open(file)
    alert('No se encontró el archivo en la biblioteca.')
    shelf.render()
}

// Saves the book in the library: the file and its title, author and cover.
async function remember(file, next) {
    try {
        const format = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toUpperCase() ?? (next.kind === 'pdf' ? 'PDF' : '')
        const { title, author, cover } = await next.describe()
        const id = await saveBook(file, {
            title: title || file.name.replace(/\.[^.]+$/, ''),
            author: author || '',
            format,
            lastOpened: Date.now(),
        })
        const image = await cover
        const thumb = image ? await thumbnail(image) : null
        if (thumb) await updateBook(id, { cover: thumb })
        return title
    } catch (e) {
        console.warn('No se pudo guardar en la biblioteca:', e)
    }
}

async function open(file) {
    if (!file) return
    closeBook()

    $('library').hidden = true
    $('loading').hidden = false

    try {
        const pdf = await isPDF(file)
        const { PdfReader } = pdf ? await import('./readers/pdfReader.js') : {}
        const { BookReader } = pdf ? {} : await import('./readers/bookReader.js')
        const next = pdf ? new PdfReader(area) : new BookReader(area)

        next.addEventListener('location', e => {
            toolbar.setLocation(e.detail.label)
            if (e.detail.fraction != null) currentProgress = e.detail.fraction
            savePositionSoon()
        })
        next.addEventListener('doc', e => controls.listen(e.detail.doc, e.detail.map))

        // Start from the most recent position: this device's or a synced one.
        const local = loadPosition(file)
        const remote = (await sync.getAll(2500))?.[bookId(file)]
        const useRemote = remote?.pos && remote.updatedAt > (local?.at ?? 0)
        currentFile = file
        await next.open(file, useRemote ? remote.pos : local)
        reader = next
        currentBookId = bookId(file)
        lastSavedAt = Math.max(local?.at ?? 0, useRemote ? remote.updatedAt : 0)
        if (useRemote && remote.device !== sync.deviceId)
            toast(`Seguís donde ibas en tu ${remote.deviceName}${percent(remote.progress)}.`)
        document.body.classList.add('has-doc')
        toolbar.setTitle(file.name)
        toolbar.updateZoom()
        guide.attach(reader)
        toc.setReader(reader)
        currentTitle = file.name
        remember(file, next).then(title => {
            if (title && reader === next) toolbar.setTitle(currentTitle = title)
        })
    } catch (e) {
        console.error(e)
        area.querySelector('.pdf-viewer, foliate-view')?.remove()
        currentFile = null
        showLibrary()
        alert(`No se pudo abrir “${file.name}”.\n\n${e?.message ?? e}\n\n`
            + 'Los archivos con DRM no se pueden abrir.')
    } finally {
        $('loading').hidden = true
    }
}

fileInput.addEventListener('change', () => {
    open(fileInput.files[0])
    fileInput.value = ''
})

// ?url=<dirección> opens a file served from the same site (handy for testing).
const urlParam = new URLSearchParams(location.search).get('url')
if (urlParam) {
    fetch(urlParam)
        .then(r => r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`)))
        .then(blob => open(new File([blob], decodeURIComponent(urlParam.split('/').pop()), { type: blob.type })))
        .catch(e => alert(`No se pudo descargar ${urlParam}: ${e.message}`))
}

// iOS greys out files whose type it does not recognise (.mobi, .azw3...) when
// the picker is given a filter; the type is checked after choosing anyway.
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
if (isIOS) fileInput.removeAttribute('accept')

// Offline support and installation on the phone's Home Screen.
if ('serviceWorker' in navigator)
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Sin modo sin conexión:', e))

// ---- drag & drop -------------------------------------------------------------

let dragDepth = 0
window.addEventListener('dragenter', e => {
    if (!e.dataTransfer?.types.includes('Files')) return
    dragDepth++
    $('drop-overlay').hidden = false
})
window.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) dragDepth = 0, $('drop-overlay').hidden = true
})
window.addEventListener('dragover', e => e.preventDefault())
window.addEventListener('drop', e => {
    e.preventDefault()
    dragDepth = 0
    $('drop-overlay').hidden = true
    open(e.dataTransfer?.files?.[0])
})

// ---- reading position ----------------------------------------------------------

let saveTimer
const savePositionNow = () => {
    if (!reader || !currentFile) return
    const pos = reader.position()
    lastSavedAt = Date.now()
    savePosition(currentFile, { ...pos, at: lastSavedAt })
    if (currentBookId && currentProgress != null)
        updateBook(currentBookId, { progress: currentProgress, lastOpened: lastSavedAt }).catch(() => {})
    sync.record(currentBookId, { pos, progress: currentProgress, title: currentTitle })
}
const savePositionSoon = () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(savePositionNow, 800)
}
window.addEventListener('pagehide', () => {
    savePositionNow()
    sync.flush({ keepalive: true })
})

// Leaving the app sends the position; coming back checks whether the book
// was read further on another device meanwhile.
document.addEventListener('visibilitychange', async () => {
    if (document.hidden) {
        savePositionNow()
        sync.flush({ keepalive: true })
        return
    }
    const r = reader
    const id = currentBookId
    if (!r || !id) return
    const remote = (await sync.getAll())?.[id]
    if (!remote?.pos || reader !== r || remote.device === sync.deviceId || remote.updatedAt <= lastSavedAt) return
    toast(`En tu ${remote.deviceName} seguiste leyendo este libro${percent(remote.progress)}.`, {
        label: 'Ir ahí',
        run: () => reader === r && r.goToPosition(remote.pos),
    })
})

// Start on the library (unless ?url= is opening a file).
if (!urlParam) showLibrary()
