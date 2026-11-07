// The reading guide overlay. A single band element sits over the reader; its
// huge box-shadow is the veil that dims everything outside the band, and its
// own background controls how visible the highlighted text is.

import { settings, setSetting, onSettingChange, clamp, THEMES } from '../settings.js'

// Extra time on the first word of a new page while reading on its own, so the
// page-turn animation does not swallow it.
const PAGE_TURN_PAUSE = 1000

const hexToRgb = hex => {
    const n = parseInt(hex.slice(1), 16)
    return [n >> 16 & 255, n >> 8 & 255, n & 255]
}

const luminance = rgb => {
    const [r, g, b] = rgb.map(c => {
        c /= 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// "Letras de color" must stay readable: a light colour is darkened on a light
// page (and a dark one lightened on a dark page) until it reaches a 4.5:1
// contrast with the page. The glow keeps the colour exactly as chosen.
const readableRgb = (hex, pageBg) => {
    let rgb = hexToRgb(hex)
    const bg = luminance(hexToRgb(pageBg))
    const darkPage = bg < 0.2
    for (let i = 0; i < 40; i++) {
        const l = luminance(rgb)
        if (darkPage ? l + 0.05 >= 4.5 * (bg + 0.05) : bg + 0.05 >= 4.5 * (l + 0.05)) break
        rgb = rgb.map(c => darkPage ? c + (255 - c) * 0.08 : c * 0.92)
    }
    return rgb.map(Math.round)
}

const rgba = (hex, alpha) => {
    const n = parseInt(hex.slice(1), 16)
    return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${clamp(alpha, 0, 1)})`
}

export class ReadingGuide {
    reader = null
    cursor = null
    freeY = null
    #frame = 0
    #pending = 0
    #busy = false
    #draining = null
    playing = false
    #playTimer = 0
    #nextAt = 0
    onPlayChange = () => {}

    constructor(layer) {
        this.layer = layer
        this.band = layer.querySelector('.guide-band')
        this.handle = layer.querySelector('.guide-handle')
        // Holds the recoloured letters of a PDF; below the band, so the
        // band's own veil (highlighted text opacity) also covers them.
        this.letters = document.createElement('div')
        this.letters.className = 'guide-letters'
        layer.prepend(this.letters)
        this.#setupHandle()
        window.addEventListener('resize', () => this.render())
        // Auto-advance only makes sense word by word, on screen.
        onSettingChange(() => !this.#canPlay() && this.pause())
        document.addEventListener('visibilitychange', () => document.hidden && this.pause())
    }

    attach(reader) {
        this.reader = reader
        this.cursor = null
        this.freeY = null
        reader.addEventListener('change', () => this.#onReaderChange())
        reader.addEventListener('relocate', () => this.reset())
        this.reset()
    }

    detach() {
        this.pause()
        this.reader = null
        this.cursor = null
        this.render()
    }

    async reset() {
        this.cursor = await this.reader?.initialCursor()
        this.render()
    }

    // PDF scrolling can leave the band far away; bring it back to the
    // first visible line once the scroll settles.
    #changeTimer
    #onReaderChange() {
        this.render()
        clearTimeout(this.#changeTimer)
        this.#changeTimer = setTimeout(() => {
            if (settings.mode === 'snap' && !this.#bandInView()) this.reset()
        }, 200)
    }

    #bandInView() {
        const band = this.cursor && this.reader?.bandRect(this.cursor, settings.linesPerBand)
        if (!band) return false
        const area = this.reader.area()
        return band.bottom > area.top && band.top < area.bottom
    }

    // ---- movement ----------------------------------------------------------

    // Key repeat can fire faster than a page turn; coalesce pending steps.
    move(delta) {
        this.#pending += delta
        if (!this.#busy) this.#draining = this.#drain()
        return this.#draining
    }

    async #drain() {
        this.#busy = true
        try {
            while (this.#pending) {
                const delta = this.#pending
                this.#pending = 0
                await this.#moveNow(delta)
            }
        } finally {
            this.#busy = false
        }
    }

    async #moveNow(delta) {
        const reader = this.reader
        if (!reader) return
        if (settings.mode === 'free') {
            const area = reader.area()
            const h = settings.freeHeight
            let y = (this.freeY ?? this.#defaultFreeY(area)) + delta * h * 0.8
            if (y + h / 2 > area.bottom || y - h / 2 < area.top) {
                const shift = y + h / 2 > area.bottom ? area.height * 0.6 : -area.height * 0.6
                await reader.scrollBy(shift)
                if (reader.kind === 'pdf') y -= shift
                else y = shift > 0 ? area.top + h : area.bottom - h
            }
            this.freeY = clamp(y, area.top + h / 2, area.bottom - h / 2)
        } else if (!this.cursor || !this.#bandInView()) {
            this.cursor = await reader.initialCursor()
        } else if (this.#wordMode()) {
            for (let i = 0; i < Math.abs(delta); i++) await this.#stepWord(Math.sign(delta))
        } else {
            this.cursor = await reader.move(this.cursor, delta, settings.linesPerBand)
        }
        this.render()
    }

    #wordMode() {
        return settings.wordMode && settings.mode === 'snap'
    }

    // ---- automatic word by word --------------------------------------------

    #canPlay() {
        return !!this.reader && settings.guideEnabled && this.#wordMode()
    }

    play() {
        if (this.playing || !this.#canPlay()) return
        this.playing = true
        this.onPlayChange(true)
        this.#restartPace()
    }

    pause() {
        if (!this.playing) return
        this.playing = false
        clearTimeout(this.#playTimer)
        this.onPlayChange(false)
    }

    togglePlay() {
        this.playing ? this.pause() : this.play()
    }

    // Each word is due at a fixed time, so late timers and page turns do not
    // add up: the pace stays at exactly `wordsPerMinute`.
    #restartPace() {
        this.#nextAt = performance.now() + 60000 / settings.wordsPerMinute
        this.#scheduleTick()
    }

    #scheduleTick() {
        clearTimeout(this.#playTimer)
        this.#playTimer = setTimeout(() => this.#tick(), Math.max(0, this.#nextAt - performance.now()))
    }

    async #tick() {
        if (!this.playing) return
        const before = JSON.stringify(this.cursor)
        const pageBefore = this.reader.pageOf(this.cursor)
        await this.move(1)
        if (!this.playing) return
        if (JSON.stringify(this.cursor) === before) return this.pause() // end of the document
        // After a long stall start counting again from now.
        const interval = 60000 / settings.wordsPerMinute
        this.#nextAt = this.reader.pageOf(this.cursor) !== pageBefore
            // Counted from when the new page is on screen.
            ? performance.now() + interval + PAGE_TURN_PAUSE
            : Math.max(this.#nextAt + interval, performance.now())
        this.#scheduleTick()
    }

    // One word forward or back; past the end of the line, the first word of
    // the next line (or the last word of the previous one).
    async #stepWord(dir) {
        const reader = this.reader
        const word = (this.cursor.word ?? 0) + dir
        if (word >= 0 && word < reader.wordsOf(this.cursor).length) {
            this.cursor = { ...this.cursor, word }
            return
        }
        const { word: _, ...line } = this.cursor
        const next = await reader.move(line, dir, 1)
        if (JSON.stringify(next) === JSON.stringify(line)) return // start or end of the document
        this.cursor = { ...next, word: dir > 0 ? 0 : Math.max(0, reader.wordsOf(next).length - 1) }
    }

    pointAt(x, y) {
        if (!this.reader) return
        if (settings.mode === 'free') this.freeY = y
        else {
            const c = this.reader.cursorAt(x, y)
            if (!c) return
            this.cursor = this.#wordMode() ? { ...c, word: this.#wordIndexAt(c, x) } : c
        }
        // A clicked word gets its full time before the reading moves on.
        if (this.playing) this.#restartPace()
        this.render()
    }

    #wordIndexAt(cursor, x) {
        let best = 0, bestDist = Infinity
        this.reader.wordsOf(cursor).forEach((w, i) => {
            const d = x < w.left ? w.left - x : x > w.right ? x - w.right : 0
            if (d < bestDist) best = i, bestDist = d
        })
        return best
    }

    // The band around the current word: word width, full line height so the
    // band does not jump in height between short and tall words.
    #wordRect() {
        const line = this.reader.bandRect(this.cursor, 1)
        const words = this.reader.wordsOf(this.cursor)
        if (!line || !words.length) return line
        const w = words[clamp(this.cursor.word ?? 0, 0, words.length - 1)]
        return { ...line, left: w.left, right: w.right }
    }

    #defaultFreeY(area) {
        return area.top + area.height * 0.35
    }

    // ---- rendering ---------------------------------------------------------

    render() {
        cancelAnimationFrame(this.#frame)
        this.#frame = requestAnimationFrame(() => this.#draw())
    }

    #draw() {
        const { reader, layer, band } = this
        const s = settings
        if (!reader || !s.guideEnabled) {
            this.#clearLetters()
            layer.hidden = true
            return
        }
        const area = reader.area()
        let rect
        if (s.mode === 'free') {
            const h = s.freeHeight
            const y = clamp(this.freeY ?? this.#defaultFreeY(area), area.top + h / 2, area.bottom - h / 2)
            rect = { top: y - h / 2, bottom: y + h / 2, left: area.left, right: area.right, lineHeight: 0 }
        } else {
            rect = this.cursor && (this.#wordMode()
                ? this.#wordRect()
                : reader.bandRect(this.cursor, s.linesPerBand))
        }
        if (!rect) {
            this.#clearLetters()
            layer.hidden = true
            return
        }

        layer.hidden = false
        Object.assign(layer.style, {
            left: `${area.left}px`,
            top: `${area.top}px`,
            width: `${area.width}px`,
            height: `${area.height}px`,
        })

        const padY = s.mode === 'free' ? 0 : Math.max(2, rect.lineHeight * 0.22)
        const padX = s.mode === 'free' ? 0 : this.#wordMode() ? 2 : 10
        Object.assign(band.style, {
            left: `${rect.left - area.left - padX}px`,
            top: `${rect.top - area.top - padY}px`,
            width: `${rect.right - rect.left + padX * 2}px`,
            height: `${rect.bottom - rect.top + padY * 2}px`,
        })

        const pageBg = THEMES[s.theme].pageBg
        band.style.boxShadow = `0 0 0 200vmax ${rgba(pageBg, 1 - s.dimOpacity)}`
        const letters = s.highlightStyle === 'letters' && s.mode === 'snap' && this.#paintLetters(rect, area, pageBg)
        if (!letters) this.#clearLetters()
        // With coloured letters the band only keeps the veil for the
        // highlighted text's opacity; otherwise it is also tinted.
        const tint = rgba(s.tintColor, letters ? 0 : s.tintStrength)
        band.style.background = `linear-gradient(${tint}, ${tint}), ${rgba(pageBg, 1 - s.highlightOpacity)}`
        layer.classList.toggle('free', s.mode === 'free')
        layer.classList.toggle('letters', !!letters)
    }

    #paintLetters(rect, area, pageBg) {
        const s = settings
        const rgb = readableRgb(s.tintColor, pageBg)
        const glow = clamp(s.tintStrength * 2, 0, 1)
        const look = {
            rgb,
            color: `rgb(${rgb.join(', ')})`,
            glow: glow ? `0 0 ${(0.12 + 0.3 * glow).toFixed(2)}em ${rgba(s.tintColor, glow)}` : 'none',
            glowPx: Math.round(2 + 6 * glow) * (glow > 0),
            glowColor: rgba(s.tintColor, glow),
        }
        const wordMode = this.#wordMode()
        const target = {
            cursor: this.cursor,
            count: wordMode ? 1 : s.linesPerBand,
            word: wordMode ? clamp(this.cursor.word ?? 0, 0, Math.max(0, this.reader.wordsOf(this.cursor).length - 1)) : null,
        }
        // A little room above and below for accents and descenders.
        const box = { left: rect.left - 1, right: rect.right + 1, top: rect.top - 2, bottom: rect.bottom + 2 }
        const result = this.reader.paintLetters?.(target, look, box)
        if (!result) return false
        if (result === 'dom') {
            this.letters.replaceChildren()
            return true
        }
        if (this.letters.firstChild !== result) this.letters.replaceChildren(result)
        Object.assign(result.style, {
            left: `${box.left - area.left}px`,
            top: `${box.top - area.top}px`,
            width: `${box.right - box.left}px`,
            height: `${box.bottom - box.top}px`,
        })
        return true
    }

    #clearLetters() {
        this.reader?.paintLetters?.(null)
        if (this.letters.firstChild) this.letters.replaceChildren()
    }

    // Free mode: drag the handle under the band to change its height.
    #setupHandle() {
        let startY, startH
        this.handle.addEventListener('pointerdown', e => {
            e.preventDefault()
            this.handle.setPointerCapture(e.pointerId)
            this.dragging = true
            startY = e.clientY
            startH = settings.freeHeight
        })
        this.handle.addEventListener('pointermove', e => {
            if (!this.dragging) return
            setSetting('freeHeight', Math.round(clamp(startH + (e.clientY - startY) * 2, 16, 400)))
        })
        const end = () => this.dragging = false
        this.handle.addEventListener('pointerup', end)
        this.handle.addEventListener('pointercancel', end)
    }
}
