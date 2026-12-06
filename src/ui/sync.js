// The "Sincronizar" card in the options and the window that connects GitHub.

import { connect, disconnect, onSyncStatus } from '../sync.js'

const $ = id => document.getElementById(id)
const time = t => t ? new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : ''

export function setupSync() {
    const dialog = $('sync-dialog')
    const form = $('sync-form')
    const input = $('sync-token')
    const error = $('sync-error')
    const button = $('sync-btn')
    const text = $('sync-status')
    let state = 'off'
    let confirming = false
    let timer = 0

    onSyncStatus(s => {
        state = s.state
        text.textContent = {
            off: 'Desactivada',
            idle: `Conectada (${s.login})`,
            ok: `Al día · ${time(s.at)}`,
            saving: 'Guardando…',
            offline: 'Sin conexión: se enviará después',
            error: s.error,
        }[s.state] ?? ''
        text.classList.toggle('sync-error', s.state === 'error')
        if (!confirming) button.textContent = state === 'off' ? 'Conectar' : state === 'error' ? 'Conectar de nuevo' : 'Desconectar'
    })

    const resetConfirm = () => {
        confirming = false
        button.classList.remove('danger')
        button.textContent = 'Desconectar'
    }

    button.addEventListener('click', () => {
        if (state === 'off' || state === 'error') {
            error.hidden = true
            input.value = ''
            dialog.showModal()
            input.focus()
            return
        }
        // Two taps to disconnect: the first one asks.
        if (!confirming) {
            confirming = true
            button.classList.add('danger')
            button.textContent = '¿Desconectar?'
            timer = setTimeout(resetConfirm, 3000)
            return
        }
        clearTimeout(timer)
        resetConfirm()
        disconnect()
    })

    $('sync-cancel').addEventListener('click', () => dialog.close())

    form.addEventListener('submit', async e => {
        e.preventDefault()
        const submit = form.querySelector('[type="submit"]')
        submit.disabled = true
        submit.textContent = 'Conectando…'
        error.hidden = true
        try {
            await connect(input.value)
            input.value = ''
            dialog.close()
        } catch (x) {
            error.textContent = x?.status === 401
                ? 'GitHub rechazó el token. Revisá que esté completo y no haya vencido.'
                : x?.status === 403 || x?.status === 404
                    ? 'El token no tiene permiso para gists. Creá uno con la casilla “gist”.'
                    : x?.status
                        ? `GitHub respondió con un error (${x.status}).`
                        : 'No se pudo conectar con GitHub. Revisá tu conexión.'
            error.hidden = false
        } finally {
            submit.disabled = false
            submit.textContent = 'Conectar'
        }
    })
}
