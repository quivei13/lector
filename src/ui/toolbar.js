// Two-way binding between the toolbar controls and the settings.

import { settings, setSetting, onSettingChange, stepTenth, COLORS } from '../settings.js'

const $ = id => document.getElementById(id)
const pct = x => `${Math.round(x * 100)}%`

// [element id, setting key, input → value, value → input, output id, value → label]
const bindings = [
    ['guide-enabled', 'guideEnabled', el => el.checked, (el, v) => el.checked = v],
    ['lines', 'linesPerBand', el => +el.value, (el, v) => el.value = v, 'lines-value', String],
    ['mode', 'mode', el => el.value, (el, v) => el.value = v],
    ['follow-mouse', 'followMouse', el => el.checked, (el, v) => el.checked = v],
    ['word-mode', 'wordMode', el => el.checked, (el, v) => el.checked = v],
    ['wpm', 'wordsPerMinute', el => +el.value, (el, v) => el.value = v, 'wpm-value', v => `${v} p/min`],
    ['highlight-style', 'highlightStyle', el => el.value, (el, v) => el.value = v],
    ['theme', 'theme', el => el.value, (el, v) => el.value = v],
]

export function setupToolbar({ getReader, openFile, toggleHelp, showLibrary }) {
    for (const [id, key, read, write, outId, label] of bindings) {
        const el = $(id)
        const sync = () => {
            write(el, settings[key])
            if (outId) $(outId).textContent = label(settings[key])
        }
        sync()
        el.addEventListener('input', () => setSetting(key, read(el)))
        onSettingChange(k => k === key && sync())
    }

    // Free mode has no lines or words to step through; word mode shows a single word.
    const syncLinesState = () => {
        $('lines').disabled = settings.mode === 'free' || settings.wordMode
        $('word-mode').disabled = settings.mode === 'free'
        const words = settings.wordMode && settings.mode === 'snap'
        document.body.classList.toggle('word-mode', words)
        // Words go sideways (← →), lines up and down (▲ ▼).
        $('touch-prev').textContent = words ? '←' : '▲'
        $('touch-next').textContent = words ? '→' : '▼'
        $('touch-prev').setAttribute('aria-label', words ? 'Palabra anterior' : 'Línea anterior')
        $('touch-next').setAttribute('aria-label', words ? 'Palabra siguiente' : 'Línea siguiente')
    }
    syncLinesState()
    onSettingChange(k => (k === 'mode' || k === 'wordMode') && syncLinesState())

    // Text opacities: − / + in 10 % steps, shown as ten blocks.
    const blockStepper = (prefix, key) => {
        const blocks = Array.from({ length: 10 }, () => document.createElement('i'))
        $(`${prefix}-blocks`).append(...blocks)
        const sync = () => {
            const v = settings[key]
            const filled = Math.round(v * 10)
            blocks.forEach((b, i) => b.classList.toggle('on', i < filled))
            $(`${prefix}-value`).textContent = pct(v)
            $(`${prefix}-down`).disabled = v <= 0
            $(`${prefix}-up`).disabled = v >= 1
        }
        sync()
        onSettingChange(k => k === key && sync())
        $(`${prefix}-down`).addEventListener('click', () => setSetting(key, stepTenth(settings[key], -1)))
        $(`${prefix}-up`).addEventListener('click', () => setSetting(key, stepTenth(settings[key], 1)))
    }
    blockStepper('hl', 'highlightOpacity')
    blockStepper('dim', 'dimOpacity')

    // Colour palette: a button with the current colour opens 20 swatches.
    const colorMenu = $('color-menu')
    const colorBtn = $('color-btn')
    // Lives outside the options panel: on the iPhone a scrolling panel clips
    // whatever floats inside it.
    document.body.append(colorMenu)
    const swatches = COLORS.map(([name, hex]) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'swatch-btn'
        b.title = name
        b.setAttribute('aria-label', name)
        b.style.setProperty('--c', hex)
        b.addEventListener('click', () => {
            setSetting('tintColor', hex)
            closeColors()
            colorBtn.focus({ preventScroll: true })
        })
        return [hex, b]
    })
    colorMenu.append(...swatches.map(([, b]) => b))
    const syncColor = () => {
        const hex = settings.tintColor.toLowerCase()
        $('color-current').style.background = hex
        $('color-name').textContent = COLORS.find(([, h]) => h === hex)?.[0] ?? hex
        for (const [h, b] of swatches) b.setAttribute('aria-pressed', h === hex)
    }
    syncColor()
    onSettingChange(k => k === 'tintColor' && syncColor())

    // Fixed position, so a scrolling options bar (phones) does not clip it.
    const openColors = () => {
        colorMenu.hidden = false
        const r = colorBtn.getBoundingClientRect()
        const m = colorMenu.getBoundingClientRect()
        const left = Math.min(Math.max(8, r.left + r.width / 2 - m.width / 2), innerWidth - m.width - 8)
        const top = r.bottom + 8 + m.height < innerHeight ? r.bottom + 8 : Math.max(8, r.top - 8 - m.height)
        Object.assign(colorMenu.style, { left: `${left}px`, top: `${top}px` })
        colorBtn.setAttribute('aria-expanded', 'true')
        ;(swatches.find(([h]) => h === settings.tintColor.toLowerCase())?.[1] ?? swatches[0][1]).focus({ preventScroll: true })
    }
    const closeColors = () => {
        if (colorMenu.hidden) return
        colorMenu.hidden = true
        colorBtn.setAttribute('aria-expanded', 'false')
    }
    colorBtn.addEventListener('click', () => colorMenu.hidden ? openColors() : closeColors())
    document.addEventListener('pointerdown', e => {
        if (!colorMenu.hidden && !e.target.closest('#color-menu, #color-btn')) closeColors()
    })
    window.addEventListener('resize', closeColors)
    $('guide-bar').addEventListener('scroll', closeColors, { passive: true })

    // The colour only matters for "Letras de color".
    const syncStyle = () => document.body.classList.toggle('style-letters', settings.highlightStyle === 'letters')
    syncStyle()
    onSettingChange(k => k === 'highlightStyle' && syncStyle())

    $('open-btn').addEventListener('click', openFile)
    $('library-btn').addEventListener('click', showLibrary)
    $('help-btn').addEventListener('click', toggleHelp)

    // Hide the guide options bar to leave more room for the text.
    const syncOptions = () => {
        const open = settings.optionsOpen
        document.body.classList.toggle('options-hidden', !open)
        $('options-btn').setAttribute('aria-expanded', open)
    }
    syncOptions()
    onSettingChange(k => k === 'optionsOpen' && syncOptions())
    $('options-btn').addEventListener('click', () => setSetting('optionsOpen', !settings.optionsOpen))
    $('prev-btn').addEventListener('click', () => getReader()?.prevPage())
    $('next-btn').addEventListener('click', () => getReader()?.nextPage())

    const zoom = dir => {
        const reader = getReader()
        if (!reader) return
        reader.zoom(dir)
        updateZoom()
    }
    $('zoom-in').addEventListener('click', () => zoom(1))
    $('zoom-out').addEventListener('click', () => zoom(-1))
    $('zoom-label').addEventListener('click', () => zoom(0))

    const updateZoom = () => {
        $('zoom-label').textContent = getReader()?.zoomLabel() ?? ''
        $('zoom-name').textContent = getReader()?.zoomName() ?? ''
    }
    onSettingChange(k => (k === 'fontSize' || k === 'pdfScale') && updateZoom())

    // Buttons keep focus after a click; give the keyboard back to the reader
    // so arrow keys move the guide instead of the focused control.
    document.querySelectorAll('.bar button').forEach(b =>
        b.addEventListener('click', () => b.blur()))
    document.querySelectorAll('.bar input[type="range"], .bar input[type="checkbox"]').forEach(el =>
        el.addEventListener('pointerup', () => setTimeout(() => el.blur())))
    document.querySelectorAll('.bar select').forEach(el =>
        el.addEventListener('change', () => el.blur()))

    return {
        setTitle: t => $('doc-title').textContent = t,
        setLocation: t => $('page-label').textContent = t,
        updateZoom,
        closeColors,
    }
}
