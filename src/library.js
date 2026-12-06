// The library: every book or document opened is kept on this device in
// IndexedDB, so it can be opened again without picking the file. Nothing
// leaves the device. Two stores: `books` holds the small records shown on the
// shelf (title, author, cover, progress), `files` the file itself, read only
// when the book is opened.

const DB_NAME = 'lector-biblioteca'
const BOOKS = 'books'
const FILES = 'files'

let dbPromise = null
const db = () => dbPromise ??= new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB no disponible'))
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
        request.result.createObjectStore(BOOKS, { keyPath: 'id' })
        request.result.createObjectStore(FILES, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
})

// Runs `work(stores)` in one transaction; resolves with the value of the
// request it returns, once the transaction has committed.
const transaction = async (mode, work) => {
    const database = await db()
    return new Promise((resolve, reject) => {
        const tx = database.transaction([BOOKS, FILES], mode)
        const request = work({ books: tx.objectStore(BOOKS), files: tx.objectStore(FILES) })
        tx.oncomplete = () => resolve(request?.result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
    })
}

// Same key as the saved reading position: name + size identifies a file.
export const bookId = file => `${file.name}:${file.size}`

export const listBooks = async () =>
    (await transaction('readonly', ({ books }) => books.getAll()))
        .sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0))

export const getBookFile = async id => {
    const record = await transaction('readonly', ({ files }) => files.get(id))
    return record && new File([record.blob], record.name, { type: record.type })
}

// Adds the file (or refreshes it) and merges `info` into its record.
export const saveBook = async (file, info) => {
    const id = bookId(file)
    const old = await transaction('readonly', ({ books }) => books.get(id))
    await transaction('readwrite', ({ books, files }) => {
        files.put({ id, name: file.name, type: file.type, blob: file })
        books.put({ addedAt: Date.now(), ...old, ...info, id, name: file.name, size: file.size })
    })
    // Ask the browser not to clear the library when space runs low.
    navigator.storage?.persist?.().catch(() => {})
    return id
}

export const updateBook = (id, info) => transaction('readwrite', ({ books }) => {
    const request = books.get(id)
    request.onsuccess = () => request.result && books.put({ ...request.result, ...info })
})

export const removeBook = id => transaction('readwrite', ({ books, files }) => {
    books.delete(id)
    files.delete(id)
})

// A small JPEG for the shelf, from an image blob or a canvas.
export const thumbnail = async source => {
    try {
        const image = source instanceof Blob ? await createImageBitmap(source) : source
        const width = 240
        const height = Math.round(image.height * width / image.width)
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = Math.min(height, 400)
        canvas.getContext('2d').drawImage(image, 0, 0, width, height)
        return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8))
    } catch {
        return null
    }
}
