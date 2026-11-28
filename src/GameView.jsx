import { useEffect, useMemo, useState } from 'react'
import { Avatar, Button, Dialog, PlayerName, RulesDialog, Scoreboard, Scroll } from './components.jsx'

const MAX_ENDING = 100

function useCountdown(endTime) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!endTime) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [endTime])
  return endTime ? Math.max(0, Math.ceil((endTime - now) / 1000)) : null
}

/**
 * Renders one player's view of a game.
 *  mode: 'online' | 'local'
 *  presence: { [playerId]: boolean } — who is connected (online only)
 *  actions: callbacks for every move (see App.jsx / LocalGame.jsx)
 */
export function GameView({ view, meId, isHost, mode, presence = {}, actions, lobbyCode }) {
  const [dialog, setDialog] = useState(null)
  const seatById = useMemo(() => Object.fromEntries(view.seats.map((s) => [s.id, s])), [view.seats])
  const seat = (id) => seatById[id] ?? view.pending.find((p) => p.id === id)
  const reader = seat(view.readerId)
  const isReader = meId === view.readerId
  const isSeated = !!seatById[meId] && !seatById[meId].gone
  const online = mode === 'online'
  const isOffline = (id) => online && presence[id] === false
  const canRecycle = isSeated && (view.phase === 'writing' || view.phase === 'arranging')

  const ctx = { view, meId, isHost, isReader, isSeated, online, seat, reader, isOffline, actions }

  return (
    <>
      <nav className="topbar">
        <div className="topbar-round">
          <span className="topbar-label">Round</span>
          <span className="topbar-value">{view.round}</span>
        </div>
        <div className="topbar-reader">
          <span className="topbar-label">Reader</span>
          <span className="topbar-value"><Avatar player={reader} size="sm" /> {reader?.nickname}</span>
        </div>
        <div className="topbar-actions">
          <button type="button" className="icon-btn" onClick={() => setDialog('scores')} aria-label="Scores and players" title="Scores">🏆</button>
          <button type="button" className="icon-btn" onClick={() => setDialog('recycle')} disabled={!canRecycle} aria-label="I know this saying" title="I know this saying">♻</button>
          <button type="button" className="icon-btn" onClick={() => setDialog('menu')} aria-label="Menu" title="Menu">☰</button>
        </div>
      </nav>

      {!isSeated && view.pending.some((p) => p.id === meId) && (
        <p className="banner banner-info">You’ve joined mid-game. You’ll be seated when the next round begins.</p>
      )}

      <PhaseScreen {...ctx} />

      {dialog === 'scores' && (
        <Dialog title={lobbyCode ? `Lobby ${lobbyCode}` : 'Scores'} onClose={() => setDialog(null)}>
          <Scoreboard seats={view.seats} target={view.targetScore} highlight={[meId]} />
          {view.pending.length > 0 && (
            <p className="muted small">Joining next round: {view.pending.map((p) => `${p.emoji} ${p.nickname}`).join(', ')}</p>
          )}
          {online && isHost && (
            <div className="kick-list">
              <h4>Manage players</h4>
              {[...view.seats.filter((s) => !s.gone), ...view.pending].filter((p) => p.id !== meId).map((p) => (
                <div key={p.id} className="kick-row">
                  <PlayerName player={p}>{isOffline(p.id) && <span className="tag tag-offline">offline</span>}</PlayerName>
                  <Button variant="danger" className="btn-small" onClick={() => { actions.kick(p.id); setDialog(null) }}>Remove</Button>
                </div>
              ))}
            </div>
          )}
        </Dialog>
      )}

      {dialog === 'recycle' && (
        <Dialog
          title="Already know this saying?"
          onClose={() => setDialog(null)}
          actions={<>
            <Button variant="secondary" onClick={() => setDialog(null)}>Keep it</Button>
            <Button onClick={() => { actions.recycle(); setDialog(null) }}>Choose another</Button>
          </>}
        >
          <p>If anyone already knows how this saying ends, the round won’t be fair. Everyone’s endings will be discarded and the Reader will choose a new saying.</p>
        </Dialog>
      )}

      {dialog === 'menu' && (
        <Dialog title="Menu" onClose={() => setDialog(null)}>
          <div className="menu-list">
            <Button variant="secondary" onClick={() => setDialog('rules')}>How to play</Button>
            {(isHost || !online) && (
              <Button variant="secondary" onClick={() => setDialog('end')}>{online ? 'End game for everyone' : 'End game'}</Button>
            )}
            {online && <Button variant="danger" onClick={() => setDialog('leave')}>Leave the game</Button>}
          </div>
        </Dialog>
      )}

      {dialog === 'rules' && <RulesDialog onClose={() => setDialog(null)} />}

      {dialog === 'end' && (
        <Dialog
          title="End the game?"
          onClose={() => setDialog(null)}
          actions={<>
            <Button variant="secondary" onClick={() => setDialog(null)}>Keep playing</Button>
            <Button variant="danger" onClick={() => { actions.endGame(); setDialog(null) }}>End game</Button>
          </>}
        >
          <p>{online ? 'Everyone returns to the lobby and the scores are cleared.' : 'The scores will be cleared and you’ll return to the player list.'}</p>
        </Dialog>
      )}

      {dialog === 'leave' && (
        <Dialog
          title="Leave the game?"
          onClose={() => setDialog(null)}
          actions={<>
            <Button variant="secondary" onClick={() => setDialog(null)}>Stay</Button>
            <Button variant="danger" onClick={() => { actions.leave(); setDialog(null) }}>Leave</Button>
          </>}
        >
          <p>You’ll lose your seat and score. The others can carry on without you.</p>
        </Dialog>
      )}
    </>
  )
}

function PhaseScreen(ctx) {
  switch (ctx.view.phase) {
    case 'choosing': return <Choosing {...ctx} />
    case 'writing': return <Writing {...ctx} />
    case 'arranging': return <Arranging {...ctx} />
    case 'voting': return <Voting {...ctx} />
    case 'reveal': return <Reveal {...ctx} />
    default: return null
  }
}

function Waiting({ who, children }) {
  return (
    <div className="waiting">
      <div className="candle" aria-hidden="true"><span className="flame" /></div>
      <p className="waiting-text">{who && <><Avatar player={who} size="sm" /> <strong>{who.nickname}</strong> </>}{children}</p>
    </div>
  )
}

/** Host-only control to unblock the game when someone needed has gone offline. */
function SkipOffline({ id, isHost, isOffline, seat, actions, what }) {
  if (!isHost || !isOffline(id)) return null
  return (
    <div className="banner banner-warn">
      <p>{seat(id)?.nickname} has lost connection.</p>
      <Button variant="secondary" className="btn-small" onClick={actions.skipOffline}>{what}</Button>
    </div>
  )
}

// ── Choosing ──────────────────────────────────────────────

function Choosing({ view, isReader, reader, isHost, isOffline, seat, actions }) {
  const [index, setIndex] = useState(0)
  const options = view.sayingOptions
  if (!isReader) {
    return (
      <section className="phase">
        <h2>A saying is being chosen</h2>
        <Waiting who={reader}>is leafing through the old book…</Waiting>
        <SkipOffline id={view.readerId} what="Make someone else the Reader" {...{ isHost, isOffline, seat, actions }} />
        <h3 className="section-title">Standings</h3>
        <Scoreboard seats={view.seats} target={view.targetScore} />
      </section>
    )
  }
  const current = options[Math.min(index, options.length - 1)]
  if (!current) return null
  return (
    <section className="phase">
      <h2>Choose a saying</h2>
      <p className="lede">Only you can see the true ending. Pick one nobody is likely to know.</p>
      <Scroll saying={current} ending={current.trueEnding} meaning={current.meaning} />
      <div className="pager">
        <Button variant="ghost" onClick={() => setIndex((index - 1 + options.length) % options.length)} aria-label="Previous saying">‹</Button>
        <span className="pager-dots" aria-label={`Saying ${index + 1} of ${options.length}`}>
          {options.map((o, i) => <span key={o.id} className={i === index ? 'dot is-active' : 'dot'} />)}
        </span>
        <Button variant="ghost" onClick={() => setIndex((index + 1) % options.length)} aria-label="Next saying">›</Button>
      </div>
      <div className="stack">
        <Button onClick={() => actions.chooseSaying(current.id)}>Read this saying</Button>
        <Button variant="secondary" onClick={() => actions.swapSaying(current.id)}>♻ I know this one — swap it</Button>
      </div>
    </section>
  )
}

// ── Writing ───────────────────────────────────────────────

function Writing(ctx) {
  const { view, isReader, isSeated } = ctx
  if (isReader) return <ReaderWriting {...ctx} />
  if (!isSeated) {
    return (
      <section className="phase">
        <h2>The others are writing</h2>
        <Scroll saying={view.saying} blank />
        <WriterStatus {...ctx} />
      </section>
    )
  }
  return <WriterWriting key={`${ctx.meId}-${view.round}-${view.saying?.id}`} {...ctx} />
}

function WriterStatus({ view, seat, isOffline }) {
  const writers = view.seats.filter((s) => !s.gone && s.id !== view.readerId)
  return (
    <ul className="status-list">
      {writers.map((w) => {
        const done = view.submittedIds.includes(w.id)
        return (
          <li key={w.id} className={done ? 'is-done' : ''}>
            <PlayerName player={seat(w.id)}>{isOffline(w.id) && <span className="tag tag-offline">offline</span>}</PlayerName>
            <span className="status-mark">{done ? '✒ written' : '…'}</span>
          </li>
        )
      })}
    </ul>
  )
}

function Hourglass({ end }) {
  const left = useCountdown(end)
  if (left === null) return null
  return <div className={`hourglass${left <= 10 ? ' is-urgent' : ''}`}>⌛ {left}s</div>
}

function ReaderWriting(ctx) {
  const { view, online, actions, seat } = ctx
  const writers = view.seats.filter((s) => !s.gone && s.id !== view.readerId)
  return (
    <section className="phase">
      <h2>Read it aloud</h2>
      <p className="lede">Read the first half to everyone. They’re writing endings now.</p>
      <Scroll saying={view.saying} ending={view.saying.trueEnding} />
      <Hourglass end={view.timerEnd} />
      <h3 className="section-title">Endings received · {view.submittedIds.length}/{writers.length}</h3>
      <WriterStatus {...ctx} />
      {view.submissions.length > 0 && (
        <ul className="peek-list">
          {view.submissions.map((s) => (
            <li key={s.playerId}><span className="muted">{seat(s.playerId)?.nickname}:</span> … {s.ending}</li>
          ))}
        </ul>
      )}
      <div className="stack">
        {online && !view.timerEnd && (
          <Button variant="secondary" onClick={actions.startTimer}>⌛ Turn the hourglass (30s)</Button>
        )}
        <Button onClick={actions.lockWriting} disabled={!view.submittedIds.length}>Gather the endings now</Button>
      </div>
    </section>
  )
}

function WriterWriting({ view, actions, online }) {
  const [draft, setDraft] = useState(view.mySubmission ?? '')
  const submitted = view.mySubmission
  const changed = draft.trim() !== (submitted ?? '')
  const submit = (e) => {
    e.preventDefault()
    if (draft.trim()) actions.submit(draft.trim())
  }
  return (
    <section className="phase">
      <h2>Finish the saying</h2>
      <p className="lede">Write an ending convincing enough to pass for the real thing.</p>
      <Scroll saying={view.saying} blank />
      <Hourglass end={view.timerEnd} />
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span className="sr-only">Your ending</span>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="…and so it ends"
            maxLength={MAX_ENDING}
            rows={3}
            autoFocus
          />
          <span className="field-hint">{draft.length}/{MAX_ENDING}</span>
        </label>
        <Button type="submit" disabled={!draft.trim() || (submitted && !changed)}>
          {submitted ? (changed ? 'Update my ending' : 'Ending sealed ✓') : online ? 'Seal my ending' : 'Seal it & pass on'}
        </Button>
      </form>
      {submitted && online && <p className="banner banner-ok">Sealed. You can still change it until the Reader gathers the endings.</p>}
      {online && <WriterStatusSmall view={view} />}
    </section>
  )
}

function WriterStatusSmall({ view }) {
  const writers = view.seats.filter((s) => !s.gone && s.id !== view.readerId)
  return <p className="muted small center">{view.submittedIds.length} of {writers.length} endings written</p>
}

// ── Arranging ─────────────────────────────────────────────

function Arranging(ctx) {
  const { view, isReader, reader, meId, isHost, isOffline, seat, actions } = ctx
  if (!isReader) {
    return (
      <section className="phase">
        <h2>The endings are gathered</h2>
        {view.exactMatchIds.includes(meId) && (
          <p className="banner banner-ok">You wrote the true ending word for word! +5 points await you at the reveal.</p>
        )}
        <Waiting who={reader}>is arranging {view.answerCount} endings…</Waiting>
        <SkipOffline id={view.readerId} what="Make someone else the Reader" {...{ isHost, isOffline, seat, actions }} />
      </section>
    )
  }
  return <ArrangeList key={view.answers.map((a) => a.id).join()} {...ctx} />
}

function ArrangeList({ view, actions }) {
  const [order, setOrder] = useState(view.answers)
  const move = (i, delta) => {
    const j = i + delta
    if (j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    setOrder(next)
  }
  const exact = view.exactMatchIds.length
  return (
    <section className="phase">
      <h2>Arrange the endings</h2>
      <p className="lede">Put them in an order that won’t give the truth away, then read them all aloud.</p>
      {exact > 0 && <p className="banner banner-info">{exact} player{exact > 1 ? 's' : ''} wrote the true ending exactly, so their copies were removed.</p>}
      <Scroll saying={view.saying} blank />
      <ol className="arrange-list">
        {order.map((a, i) => (
          <li key={a.id} className={a.isTrue ? 'is-true' : ''}>
            <span className="numeral">{toRoman(i + 1)}</span>
            <span className="arrange-text">… {a.ending}</span>
            {a.isTrue && <span className="tag tag-true">true</span>}
            <span className="arrange-moves">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">▲</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label="Move down">▼</button>
            </span>
          </li>
        ))}
      </ol>
      <div className="stack">
        <Button variant="secondary" onClick={() => setOrder(shuffleList(order))}>Shuffle</Button>
        <Button onClick={() => actions.confirmOrder(order.map((a) => a.id))}>Begin the vote</Button>
      </div>
    </section>
  )
}

// ── Voting ────────────────────────────────────────────────

function VoteLog({ view, seat }) {
  const votes = view.selections
  if (!votes.length) return null
  const indexOf = (id) => view.answers.findIndex((a) => a.id === id)
  return (
    <>
      <h3 className="section-title">Choices so far</h3>
      <ul className="vote-log">
        {votes.map((v) => (
          <li key={v.playerId}>
            <PlayerName player={seat(v.playerId)} />
            <span>{v.answerId ? `chose ${toRoman(indexOf(v.answerId) + 1)}` : 'was skipped'}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

function Voting(ctx) {
  const { view, meId, isReader, seat, isHost, isOffline, actions } = ctx
  const chooser = seat(view.chooserId)
  const myTurn = meId === view.chooserId
  if (myTurn) return <VoteNow key={view.selections.length} {...ctx} />
  return (
    <section className="phase">
      <h2>{isReader ? 'The vote is on' : view.selections.some((s) => s.playerId === meId) ? 'Your choice is made' : 'Await your turn'}</h2>
      <Waiting who={chooser}>is choosing…</Waiting>
      <SkipOffline id={view.chooserId} what={`Skip ${chooser?.nickname}`} {...{ isHost, isOffline, seat, actions }} />
      <Scroll saying={view.saying} blank />
      <ol className="answer-list is-readonly">
        {view.answers.map((a, i) => (
          <li key={a.id} className={`${a.isTrue ? 'is-true' : ''}${a.mine ? ' is-mine' : ''}`}>
            <span className="numeral">{toRoman(i + 1)}</span>
            <span>… {a.ending}</span>
            {a.isTrue && <span className="tag tag-true">true</span>}
            {a.mine && <span className="tag">yours</span>}
          </li>
        ))}
      </ol>
      <VoteLog view={view} seat={seat} />
    </section>
  )
}

function VoteNow({ view, seat, actions }) {
  const [picked, setPicked] = useState(null)
  return (
    <section className="phase">
      <h2>Your turn to choose</h2>
      <p className="lede">Which ending is the true one?</p>
      <Scroll saying={view.saying} blank />
      <div className="answer-list" role="radiogroup">
        {view.answers.map((a, i) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={picked === a.id}
            disabled={a.mine}
            className={`answer-option${picked === a.id ? ' is-picked' : ''}${a.mine ? ' is-mine' : ''}`}
            onClick={() => setPicked(a.id)}
          >
            <span className="numeral">{toRoman(i + 1)}</span>
            <span>… {a.ending}</span>
            {a.mine && <span className="tag">yours</span>}
          </button>
        ))}
      </div>
      <Button onClick={() => actions.vote(picked)} disabled={!picked}>
        {picked ? `Lock in ${toRoman(view.answers.findIndex((a) => a.id === picked) + 1)}` : 'Choose an ending'}
      </Button>
      <VoteLog view={view} seat={seat} />
    </section>
  )
}

// ── Reveal ────────────────────────────────────────────────

function Reveal({ view, meId, isReader, isHost, seat, online, actions }) {
  const votersFor = (id) => view.selections.filter((s) => s.answerId === id).map((s) => seat(s.playerId))
  const winners = view.winnerIds.map(seat)
  const next = nextSeat(view)
  const canAdvance = isReader || isHost
  const truth = view.answers.find((a) => a.isTrue)
  const ordered = truth ? [truth, ...view.answers.filter((a) => !a.isTrue)] : view.answers
  const myResult = view.results?.[meId]

  return (
    <section className="phase">
      {winners.length > 0 ? (
        <div className="victory">
          <div className="victory-crown" aria-hidden="true">👑</div>
          <h2>{winners.map((w) => w.nickname).join(' & ')} {winners.length > 1 ? 'share the crown' : 'is crowned Soothsayer'}!</h2>
        </div>
      ) : (
        <h2>The truth revealed</h2>
      )}

      <Scroll saying={view.saying} ending={view.saying.trueEnding} meaning={view.saying.meaning} />

      {myResult && <p className="banner banner-ok center">You scored +{myResult.points} this round</p>}

      <ul className="reveal-list">
        {ordered.map((a) => {
          const voters = votersFor(a.id)
          return (
            <li key={a.id} className={a.isTrue ? 'is-true' : ''}>
              <p className="reveal-ending">… {a.ending}</p>
              <p className="reveal-meta">
                {a.isTrue ? <span className="tag tag-true">the true ending</span> : (
                  <span className="muted">penned by {a.authorIds.map((id) => seat(id)?.nickname ?? 'a departed player').join(' & ')}</span>
                )}
              </p>
              {voters.length > 0 && (
                <p className="reveal-voters">
                  {voters.map((v) => <span key={v.id} className="chip"><Avatar player={v} size="sm" /> {v.nickname}</span>)}
                </p>
              )}
            </li>
          )
        })}
      </ul>

      {view.exactMatchIds.length > 0 && (
        <p className="banner banner-info">Knew it word for word: {view.exactMatchIds.map((id) => seat(id)?.nickname).join(', ')}</p>
      )}

      <h3 className="section-title">This round</h3>
      <ul className="points-list">
        {Object.entries(view.results ?? {}).sort((a, b) => b[1].points - a[1].points).map(([id, r]) => (
          <li key={id}>
            <PlayerName player={seat(id)} />
            <span className="gain">+{r.points}</span>
            <span className="reasons">{r.reasons.join(' · ')}</span>
          </li>
        ))}
        {!Object.keys(view.results ?? {}).length && <li className="muted">Nobody scored this round.</li>}
      </ul>

      <h3 className="section-title">Standings</h3>
      <Scoreboard seats={view.seats} results={view.results} highlight={view.winnerIds} target={winners.length ? null : view.targetScore} />

      <div className="stack">
        {winners.length > 0 ? (
          isHost || !online ? (
            <Button onClick={() => actions.endGame('finished')}>{online ? 'Return everyone to the lobby' : 'Play again'}</Button>
          ) : (
            <p className="muted center">Waiting for the host to return everyone to the lobby…</p>
          )
        ) : canAdvance ? (
          <Button onClick={actions.nextRound}>Begin round {view.round + 1} · {next?.emoji} {next?.nickname} reads</Button>
        ) : (
          <p className="muted center">Next Reader: {next?.emoji} {next?.nickname}. Waiting for {seat(view.readerId)?.nickname} to begin…</p>
        )}
      </div>
    </section>
  )
}

// ── Helpers ───────────────────────────────────────────────

function nextSeat(view) {
  const seats = view.seats
  const start = seats.findIndex((s) => s.id === view.readerId)
  for (let i = 1; i <= seats.length; i++) {
    const s = seats[(start + i) % seats.length]
    if (!s.gone) return s
  }
  return null
}

function shuffleList(list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function toRoman(n) {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] ?? String(n)
}
