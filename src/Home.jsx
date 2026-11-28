import { useState } from 'react'
import { AVATARS, MAX_NAME_LENGTH, MAX_PLAYERS, MIN_PLAYERS, cleanName } from '../server/engine.js'
import { AvatarPicker, Button, Page, PlayerName, RulesDialog, Title } from './components.jsx'

export function Home({ status, slow, send, profile, setProfile, initialCode, notice, onStartLocal }) {
  const [tab, setTab] = useState('online')
  const [code, setCode] = useState(initialCode ?? '')
  const [showRules, setShowRules] = useState(false)
  const [error, setError] = useState('')
  const connected = status === 'open'
  const name = cleanName(profile.nickname)

  const needName = () => {
    if (name) return false
    setError('First, tell us your name.')
    return true
  }
  const create = () => {
    if (needName()) return
    setError('')
    send('create_lobby', { nickname: name, emoji: profile.emoji })
  }
  const join = (e) => {
    e.preventDefault()
    if (needName()) return
    if (code.length !== 3) { setError('Lobby codes have three digits.'); return }
    setError('')
    send('join_lobby', { code, nickname: name, emoji: profile.emoji })
  }

  return (
    <Page>
      <Title sub="A parlour game of forgotten proverbs and artful lies">Soothsayer</Title>

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'online'} className={tab === 'online' ? 'is-active' : ''} onClick={() => setTab('online')}>
          Play online
        </button>
        <button type="button" role="tab" aria-selected={tab === 'local'} className={tab === 'local' ? 'is-active' : ''} onClick={() => setTab('local')}>
          Pass &amp; Play
        </button>
      </div>

      {notice && <p className="banner banner-warn">{notice}</p>}

      {tab === 'online' ? (
        <>
          <ConnectionBanner status={status} slow={slow} />

          <label className="field">
            <span className="field-label">Your name</span>
            <input
              value={profile.nickname}
              onChange={(e) => setProfile({ ...profile, nickname: e.target.value })}
              placeholder="e.g. Lady Morwen"
              maxLength={MAX_NAME_LENGTH}
              autoComplete="nickname"
              enterKeyHint="done"
            />
          </label>

          <div className="field">
            <span className="field-label">Your sigil</span>
            <AvatarPicker avatars={AVATARS} value={profile.emoji} onChange={(emoji) => setProfile({ ...profile, emoji })} />
          </div>

          <form className="join-row" onSubmit={join}>
            <label className="field">
              <span className="field-label">Join with a code</span>
              <input
                className="code-input"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 3))}
                placeholder="000"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                aria-label="Three-digit lobby code"
              />
            </label>
            <Button type="submit" disabled={!connected || code.length !== 3}>Join</Button>
          </form>

          <div className="divider"><span>or</span></div>

          <Button variant="secondary" className="btn-block" onClick={create} disabled={!connected}>Create a new game</Button>
        </>
      ) : (
        <LocalSetup onStart={onStartLocal} />
      )}

      {error && <p className="banner banner-warn">{error}</p>}

      <button type="button" className="link-btn" onClick={() => setShowRules(true)}>How to play</button>
      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
    </Page>
  )
}

function ConnectionBanner({ status, slow }) {
  if (status === 'open') return null
  if (status === 'superseded') {
    return <p className="banner banner-warn">This game is open in another tab or window. Close this one, or reload to play here instead.</p>
  }
  return (
    <p className="banner banner-info">
      <span className="spinner" aria-hidden="true" />
      {slow ? 'Waking the game server… this can take up to a minute the first time.' : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
    </p>
  )
}

function LocalSetup({ onStart }) {
  const [players, setPlayers] = useState([])
  const [name, setName] = useState('')
  const firstFree = (list) => AVATARS.find((a) => !list.some((p) => p.emoji === a))
  const [emoji, setEmoji] = useState(AVATARS[0])
  const [error, setError] = useState('')

  const add = (e) => {
    e.preventDefault()
    const nickname = cleanName(name)
    if (!nickname) { setError('Enter a name.'); return }
    if (players.some((p) => p.nickname.toLowerCase() === nickname.toLowerCase())) { setError('That name is already at the table.'); return }
    if (players.length >= MAX_PLAYERS) { setError(`At most ${MAX_PLAYERS} players.`); return }
    const next = [...players, { id: `local-${Date.now()}-${players.length}`, nickname, emoji }]
    setPlayers(next)
    setName('')
    setEmoji(firstFree(next) ?? AVATARS[0])
    setError('')
  }
  const remove = (id) => {
    const next = players.filter((p) => p.id !== id)
    setPlayers(next)
    if (next.some((p) => p.emoji === emoji)) setEmoji(firstFree(next))
  }

  return (
    <>
      <p className="lede">One device, passed from hand to hand. Add everyone at the table.</p>
      <form className="stack" onSubmit={add}>
        <label className="field">
          <span className="field-label">Player name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sir Gareth" maxLength={MAX_NAME_LENGTH} />
        </label>
        <AvatarPicker avatars={AVATARS} value={emoji} onChange={setEmoji} taken={players.map((p) => p.emoji)} />
        <Button type="submit" variant="secondary">Add to the table</Button>
      </form>
      {error && <p className="banner banner-warn">{error}</p>}

      {players.length > 0 && (
        <ul className="roster">
          {players.map((p) => (
            <li key={p.id}>
              <PlayerName player={p} />
              <button type="button" className="link-btn danger" onClick={() => remove(p.id)}>remove</button>
            </li>
          ))}
        </ul>
      )}
      <Button className="btn-block" onClick={() => onStart(players)} disabled={players.length < MIN_PLAYERS}>
        {players.length < MIN_PLAYERS ? `Add ${MIN_PLAYERS - players.length} more to begin` : `Begin with ${players.length} players`}
      </Button>
    </>
  )
}
