// The library screen: a shelf with every saved book, most recently read first.

import { listBooks, removeBook } from '../library.js'

const $ = id => document.getElementById(id)
const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' })

const whenOpened = time => {
    if (!time) return ''
    const days = Math.round((time - Date.now()) / 86400000)
    if (days === 0) return 'Hoy'
    if (days > -30) return relative.format(days, 'day').replace(/^./, c => c.toUpperCase())
    return new Date(time).toLocaleDateString('es')
}

const el = (tag, className, text) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
}

export function setupLibrary({ onOpen, onAdd }) {
    const shelf = $('shelf')
    let coverUrls = []

    $('library-add').addEventListener('click', onAdd)
    $('library-empty-add').addEventListener('click', onAdd)

    const card = book => {
        const li = el('li', 'book')
        const open = el('button', 'book-open')
        open.type = 'button'
        open.addEventListener('click', () => onOpen(book.id))

        const cover = el('span', 'book-cover')
        if (book.cover) {
            const url = URL.createObjectURL(book.cover)
            coverUrls.push(url)
            const img = el('img')
            img.src = url
            img.alt = ''
            cover.append(img)
        } else {
            cover.append(el('span', 'book-cover-title', book.title || book.name))
        }
        const progress = book.progress ?? 0
        const bar = el('span', 'book-progress')
        bar.style.setProperty('--p', `${Math.round(progress * 100)}%`)
        cover.append(bar)

        const title = el('span', 'book-title', book.title || book.name)
        const author = el('span', 'book-author', book.author || '')
        const meta = el('span', 'book-meta',
            [book.format, book.progress ? `${Math.round(progress * 100)} %` : 'Sin empezar', whenOpened(book.lastOpened)]
                .filter(Boolean).join(' · '))
        open.append(cover, title, author, meta)
        open.setAttribute('aria-label', `Abrir ${book.title || book.name}`)

        // Two taps to remove: the first one asks.
        const remove = el('button', 'book-remove', '✕')
        remove.type = 'button'
        remove.title = 'Quitar de la biblioteca'
        remove.setAttribute('aria-label', `Quitar ${book.title || book.name} de la biblioteca`)
        let timer
        remove.addEventListener('click', async () => {
            if (!remove.classList.contains('confirm')) {
                remove.classList.add('confirm')
                remove.textContent = '¿Quitar?'
                timer = setTimeout(() => {
                    remove.classList.remove('confirm')
                    remove.textContent = '✕'
                }, 3000)
                return
            }
            clearTimeout(timer)
            await removeBook(book.id)
            render()
        })

        li.append(open, remove)
        return li
    }

    async function render() {
        coverUrls.forEach(URL.revokeObjectURL)
        coverUrls = []
        let books = []
        let error = null
        try {
            books = await listBooks()
        } catch (e) {
            error = e
        }
        shelf.replaceChildren(...books.map(card))
        $('library-empty').hidden = books.length > 0
        $('library-unavailable').hidden = !error
        if (error) $('library-empty').hidden = true
    }

    return { render }
}
