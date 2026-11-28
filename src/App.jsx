import { useCallback, useEffect, useRef, useState } from 'react'
import { AVATARS } from '../server/engine.js'
import { Page, Toasts } from './components.jsx'
import { GameView } from './GameView.jsx'
import { Home } from './Home.jsx'
import { LocalGame } from './LocalGame.jsx'
import { Lobby } from './Lobby.jsx'
import { useConnection } from './useConnection.js'

const PROFILE_KEY = 'soothsayer:profile'

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY))
    if (saved && typeof saved.nickname === 'string' && AVATARS.includes(saved.emoji)) return saved
  } catch { /* ignore */ }
  return { nickname: '', emoji: AVATARS[Math.floor(Math.random() * AVATARS.length)] }
}

function readJoinCode() {
  const code = new URLSearchParams(window.location.search).get('join')
  return code && /^\d{3}$/.test(code) ? code : null
}

export default function App() {
  const [toasts, setToasts] = useState([])
  const [homeNotice, setHomeNotice] = useState('')
  const [profile, setProfile] = useState(loadProfile)
  const [localPlayers, setLocalPlayers] = useState(null)
  const [joinCode] = useState(readJoinCode)
  const toastId = useRef(0)

  const notify = useCallback((text, tone = 'info') => {
    const id = ++toastId.current
    setToasts((list) => [...list.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'warn' ? 6000 : 4500)
  }, [])
  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), [])

  const { status, slow, state, send, leave, resuming } = useConnection({
    onNotice: (text) => notify(text),
    onError: (text) => notify(text, 'warn'),
    onKicked: () => setHomeNotice('The host removed you from the lobby.'),
  })

  useEffect(() => {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)) } catch { /* ignore */ }
  }, [profile])

  // Once inside a lobby, tidy the ?join= link out of the address bar.
  useEffect(() => {
    if (state.lobby && window.location.search) window.history.replaceState(null, '', window.location.pathname)
    if (state.lobby) setHomeNotice('')
  }, [state.lobby])

  let screen
  if (localPlayers) {
    screen = (
      <Page>
        <LocalGame players={localPlayers} notify={notify} onExit={() => setLocalPlayers(null)} />
      </Page>
    )
  } else if (state.lobby && state.game) {
    const presence = Object.fromEntries(state.lobby.players.map((p) => [p.id, p.connected]))
    const actions = {
      chooseSaying: (sayingId) => send('choose_saying', { sayingId }),
      swapSaying: (sayingId) => send('swap_saying', { sayingId }),
      submit: (ending) => send('submit_ending', { ending }),
      startTimer: () => send('start_timer'),
      lockWriting: () => send('lock_writing'),
      confirmOrder: (order) => send('confirm_order', { order }),
      vote: (answerId) => send('vote', { answerId }),
      recycle: () => send('recycle_saying'),
      nextRound: () => send('next_round'),
      endGame: (reason) => send('end_game', { reason }),
      skipOffline: () => send('skip_offline'),
      leave,
      kick: (playerId) => send('kick_player', { playerId }),
    }
    screen = (
      <Page>
        {status !== 'open' && <p className="banner banner-info"><span className="spinner" aria-hidden="true" />Reconnecting… your seat is safe.</p>}
        <GameView
          view={state.game}
          meId={state.you.id}
          isHost={state.lobby.hostId === state.you.id}
          mode="online"
          presence={presence}
          actions={actions}
          lobbyCode={state.lobby.code}
        />
      </Page>
    )
  } else if (state.lobby) {
    screen = (
      <>
        {status !== 'open' && <p className="banner banner-info floating"><span className="spinner" aria-hidden="true" />Reconnecting…</p>}
        <Lobby lobby={state.lobby} meId={state.you.id} send={send} leave={leave} notify={notify} />
      </>
    )
  } else if (resuming && status !== 'superseded') {
    screen = (
      <Page>
        <div className="waiting">
          <div className="candle" aria-hidden="true"><span className="flame" /></div>
          <p className="waiting-text">{slow ? 'Waking the game server… this can take up to a minute.' : 'Returning you to your game…'}</p>
        </div>
        {slow && <button type="button" className="link-btn" onClick={leave}>Back to the start</button>}
      </Page>
    )
  } else {
    screen = (
      <Home
        status={status}
        slow={slow}
        send={send}
        profile={profile}
        setProfile={setProfile}
        initialCode={joinCode}
        notice={homeNotice}
        onStartLocal={setLocalPlayers}
      />
    )
  }

  return (
    <>
      {screen}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </>
  )
}
