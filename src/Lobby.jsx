import { useState } from 'react'
import { Button, Dialog, Flourish, Page, PlayerName, RulesDialog } from './components.jsx'

export function Lobby({ lobby, meId, send, leave, notify }) {
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const isHost = lobby.hostId === meId
  const ready = lobby.players.filter((p) => p.connected).length
  const missing = Math.max(0, lobby.minPlayers - ready)
  const host = lobby.players.find((p) => p.id === lobby.hostId)

  const share = async () => {
    const url = `${window.location.origin}/?join=${lobby.code}`
    const text = `Join my Soothsayer game — code ${lobby.code}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Soothsayer', text, url })
        return
      }
      await navigator.clipboard.writeText(`${text}: ${url}`)
      notify('Invitation link copied.')
    } catch {
      /* the share sheet was dismissed */
    }
  }

  return (
    <Page>
      <header className="lobby-head">
        <p className="eyebrow">Lobby code</p>
        <p className="lobby-code" aria-label={`Lobby code ${lobby.code.split('').join(' ')}`}>
          {lobby.code.split('').map((d, i) => <span key={i}>{d}</span>)}
        </p>
        <Button variant="ghost" className="btn-small" onClick={share}>Share invitation</Button>
        <Flourish />
      </header>

      <h2 className="section-title">At the table · {lobby.players.length}/{lobby.maxPlayers}</h2>
      <ul className="roster">
        {lobby.players.map((p) => (
          <li key={p.id} className={p.connected ? '' : 'is-offline'}>
            <PlayerName player={p}>
              {p.id === lobby.hostId && <span className="tag tag-host" title="Host">host</span>}
              {p.id === meId && <span className="tag">you</span>}
              {!p.connected && <span className="tag tag-offline">reconnecting…</span>}
            </PlayerName>
            {isHost && p.id !== meId && (
              <button type="button" className="link-btn danger" onClick={() => send('kick_player', { playerId: p.id })}>remove</button>
            )}
          </li>
        ))}
        {Array.from({ length: Math.max(0, lobby.minPlayers - lobby.players.length) }, (_, i) => (
          <li key={`empty-${i}`} className="is-empty"><span className="muted">An empty seat…</span></li>
        ))}
      </ul>

      {isHost ? (
        <div className="stack">
          <Button className="btn-block" onClick={() => send('start_game')} disabled={missing > 0}>
            {missing > 0 ? `Waiting for ${missing} more player${missing > 1 ? 's' : ''}` : 'Begin the game'}
          </Button>
          <p className="muted small center">Share the code {lobby.code} so friends can join from their phones.</p>
        </div>
      ) : (
        <p className="waiting-text center">Waiting for {host?.emoji} {host?.nickname} to begin the game…</p>
      )}

      <div className="row-between">
        <button type="button" className="link-btn" onClick={() => setShowRules(true)}>How to play</button>
        <button type="button" className="link-btn danger" onClick={() => setConfirmLeave(true)}>Leave lobby</button>
      </div>

      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
      {confirmLeave && (
        <Dialog
          title="Leave this lobby?"
          onClose={() => setConfirmLeave(false)}
          actions={<>
            <Button variant="secondary" onClick={() => setConfirmLeave(false)}>Stay</Button>
            <Button variant="danger" onClick={leave}>Leave</Button>
          </>}
        >
          <p>{isHost && lobby.players.length > 1 ? 'Someone else will become the host.' : 'You can rejoin with the code as long as the lobby is open.'}</p>
        </Dialog>
      )}
    </Page>
  )
}
