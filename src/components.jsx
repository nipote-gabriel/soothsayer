import { useEffect } from 'react'

export function Page({ children, wide = false }) {
  return (
    <div className="page">
      <main className={`parchment${wide ? ' wide' : ''}`}>{children}</main>
    </div>
  )
}

export function Flourish() {
  return (
    <div className="flourish" aria-hidden="true">
      <svg viewBox="0 0 240 16" preserveAspectRatio="xMidYMid meet">
        <path d="M2 8 H96 M144 8 H238" />
        <path d="M96 8 C104 1 112 1 120 8 C128 15 136 15 144 8" />
        <path d="M96 8 C104 15 112 15 120 8 C128 1 136 1 144 8" />
        <circle cx="120" cy="8" r="2.4" />
        <circle cx="12" cy="8" r="1.6" />
        <circle cx="228" cy="8" r="1.6" />
      </svg>
    </div>
  )
}

export function Crest() {
  return (
    <svg className="crest" viewBox="0 0 64 64" aria-hidden="true">
      <path className="crest-shield" d="M32 3 L57 12 V30 C57 45 46 55 32 61 C18 55 7 45 7 30 V12 Z" />
      <path className="crest-eye" d="M15 32 C21 23 27 20 32 20 C37 20 43 23 49 32 C43 41 37 44 32 44 C27 44 21 41 15 32 Z" />
      <circle className="crest-pupil" cx="32" cy="32" r="6.5" />
      <circle className="crest-glint" cx="34.5" cy="29.5" r="2" />
    </svg>
  )
}

export function Title({ children, sub }) {
  return (
    <header className="title-block">
      <Crest />
      <h1>{children}</h1>
      {sub && <p className="subtitle">{sub}</p>}
      <Flourish />
    </header>
  )
}

export function Button({ variant = 'primary', className = '', ...props }) {
  return <button type="button" className={`btn btn-${variant} ${className}`} {...props} />
}

export function Avatar({ player, size = 'md' }) {
  return <span className={`avatar avatar-${size}`} aria-hidden="true">{player?.emoji ?? '❔'}</span>
}

export function PlayerName({ player, children }) {
  return (
    <span className="player-name">
      <Avatar player={player} size="sm" />
      <span>{player?.nickname ?? 'Someone'}</span>
      {children}
    </span>
  )
}

/** A saying displayed on a scroll. Pass `ending` to show it; `blank` for the guessing state. */
export function Scroll({ saying, ending, blank = false, meaning, label }) {
  if (!saying) return null
  return (
    <figure className="scroll">
      <figcaption className="scroll-origin">{label ?? `An old ${saying.origin} saying`}</figcaption>
      <blockquote className="scroll-text">
        <span className="scroll-first">{saying.firstHalf}</span>
        {ending ? (
          <span className="scroll-ending"> … {ending}</span>
        ) : blank ? (
          <span className="scroll-blank"> … </span>
        ) : null}
      </blockquote>
      {meaning && <p className="scroll-meaning">{meaning}</p>}
    </figure>
  )
}

export function Dialog({ title, onClose, children, actions }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h3>{title}</h3>
          {onClose && <button type="button" className="dialog-close" onClick={onClose} aria-label="Close">×</button>}
        </div>
        <div className="dialog-body">{children}</div>
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function Scoreboard({ seats, results, highlight = [], target }) {
  const sorted = [...seats].filter((s) => !s.gone).sort((a, b) => b.score - a.score)
  return (
    <ol className="scoreboard">
      {sorted.map((s, i) => (
        <li key={s.id} className={highlight.includes(s.id) ? 'is-highlight' : ''}>
          <span className="rank">{i + 1}</span>
          <PlayerName player={s} />
          {results?.[s.id] && <span className="gain">+{results[s.id].points}</span>}
          <span className="score">{s.score}</span>
        </li>
      ))}
      {target && <li className="scoreboard-target">First to {target} points wins</li>}
    </ol>
  )
}

export function AvatarPicker({ avatars, value, onChange, taken = [] }) {
  return (
    <div className="avatar-grid" role="radiogroup" aria-label="Choose your sigil">
      {avatars.map((emoji) => {
        const isTaken = taken.includes(emoji) && emoji !== value
        return (
          <button
            key={emoji}
            type="button"
            role="radio"
            aria-checked={value === emoji}
            className={`avatar-option${value === emoji ? ' is-selected' : ''}`}
            disabled={isTaken}
            onClick={() => onChange(emoji)}
          >
            {emoji}
          </button>
        )
      })}
    </div>
  )
}

export function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} type="button" className={`toast toast-${t.tone}`} onClick={() => onDismiss(t.id)}>
          {t.text}
        </button>
      ))}
    </div>
  )
}

export function RulesDialog({ onClose }) {
  return (
    <Dialog title="How to play" onClose={onClose} actions={<Button onClick={onClose}>Understood</Button>}>
      <div className="rules">
        <p>Each round, one player is the <strong>Reader</strong>. They choose an obscure old saying and reveal only its first half.</p>
        <p>Everyone else secretly writes an ending that sounds convincingly real. If someone already knows the saying, they can tap <strong>♻ I know this one</strong> to swap it out.</p>
        <p>The Reader arranges the made-up endings alongside the true one. Then, one by one, players choose the ending they believe is real.</p>
        <h4>Scoring</h4>
        <ul>
          <li><strong>+2</strong> for choosing the true ending</li>
          <li><strong>+2</strong> for every player fooled by your ending</li>
          <li>You may choose your own ending to throw others off, but it scores nothing</li>
          <li><strong>+5</strong> for writing the true ending word for word</li>
          <li><strong>+3</strong> to the Reader if nobody finds the truth</li>
        </ul>
        <p>The first to <strong>20 points</strong> is crowned Soothsayer.</p>
      </div>
    </Dialog>
  )
}
