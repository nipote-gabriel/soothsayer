import { useCallback, useEffect, useRef, useState } from 'react'

const SESSION_KEY = 'soothsayer:session'
const EMPTY = { you: null, lobby: null, game: null }

export function serverUrl() {
  if (import.meta.env.VITE_WEBSOCKET_URL) return import.meta.env.VITE_WEBSOCKET_URL
  const { protocol, hostname } = window.location
  if (protocol === 'https:') return 'wss://soothsayer-server.onrender.com'
  return `ws://${hostname || 'localhost'}:3001`
}

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) } catch { return null }
}
function saveSession(session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_KEY)
  } catch { /* storage unavailable: sessions just won't survive a reload */ }
}

/**
 * Keeps one WebSocket open to the server, reconnecting forever with backoff,
 * and resumes the player's seat after any drop using the stored session token.
 */
export function useConnection({ onNotice, onError, onKicked }) {
  const [status, setStatus] = useState('connecting') // connecting | open | reconnecting | superseded
  const [slow, setSlow] = useState(false)
  const [state, setState] = useState(EMPTY)
  const [resuming, setResuming] = useState(() => !!loadSession())
  const wsRef = useRef(null)
  const callbacks = useRef({})
  callbacks.current = { onNotice, onError, onKicked }

  useEffect(() => {
    let disposed = false
    let superseded = false
    let attempt = 0
    let retryTimer
    let slowTimer
    let lastHeard = Date.now()

    const connect = () => {
      clearTimeout(retryTimer)
      if (disposed || superseded) return
      const ws = new WebSocket(serverUrl())
      wsRef.current = ws
      clearTimeout(slowTimer)
      slowTimer = setTimeout(() => setSlow(true), 4000)

      ws.onopen = () => {
        attempt = 0
        lastHeard = Date.now()
        clearTimeout(slowTimer)
        setSlow(false)
        setStatus('open')
        const session = loadSession()
        ws.send(JSON.stringify({ type: 'hello', playerId: session?.playerId, token: session?.token }))
      }

      ws.onmessage = (event) => {
        lastHeard = Date.now()
        let msg
        try { msg = JSON.parse(event.data) } catch { return }
        switch (msg.type) {
          case 'session':
            saveSession({ playerId: msg.playerId, token: msg.token })
            break
          case 'state':
            if (!msg.you) saveSession(null)
            setResuming(false)
            setState({ you: msg.you, lobby: msg.lobby, game: msg.game })
            break
          case 'notice':
            callbacks.current.onNotice?.(msg.text)
            break
          case 'error':
            callbacks.current.onError?.(msg.message)
            break
          case 'kicked':
            saveSession(null)
            callbacks.current.onKicked?.()
            break
          case 'superseded':
            superseded = true
            setStatus('superseded')
            break
        }
      }

      ws.onclose = () => {
        clearTimeout(slowTimer)
        if (wsRef.current === ws) wsRef.current = null
        if (disposed || superseded) return
        setStatus('reconnecting')
        const delay = Math.min(10000, 500 * 2 ** attempt++)
        retryTimer = setTimeout(connect, delay)
      }
    }

    connect()

    // Keep-alive, and detect sockets that silently died (common on phones).
    const pingTimer = setInterval(() => {
      const ws = wsRef.current
      if (ws?.readyState !== WebSocket.OPEN) return
      if (Date.now() - lastHeard > 50000) { ws.close(); return }
      ws.send('{"type":"ping"}')
    }, 20000)

    // When the phone wakes or the network returns, check the line right away.
    const wake = () => {
      if (document.visibilityState === 'hidden') return
      const ws = wsRef.current
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        attempt = 0
        connect()
      } else if (ws.readyState === WebSocket.OPEN) {
        const sentAt = Date.now()
        ws.send('{"type":"ping"}')
        setTimeout(() => { if (wsRef.current === ws && lastHeard < sentAt) ws.close() }, 5000)
      }
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)

    return () => {
      disposed = true
      clearTimeout(retryTimer)
      clearTimeout(slowTimer)
      clearInterval(pingTimer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      wsRef.current?.close()
    }
  }, [])

  const send = useCallback((type, payload = {}) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, ...payload }))
      return true
    }
    callbacks.current.onError?.('Not connected to the server — reconnecting…')
    return false
  }, [])

  const leave = useCallback(() => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send('{"type":"leave_lobby"}')
    saveSession(null)
    setState(EMPTY)
  }, [])

  return { status, slow, state, send, leave, resuming }
}
