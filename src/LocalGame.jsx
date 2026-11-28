import { useState } from 'react'
import * as Engine from '../server/engine.js'
import { Avatar, Button, Flourish } from './components.jsx'
import { GameView } from './GameView.jsx'

/** Whose hands the device must be in for the current step. Null when everyone can look. */
function actorFor(game) {
  switch (game.phase) {
    case 'choosing':
    case 'arranging':
      return game.readerId
    case 'writing':
      return game.seats.find((s) => !s.gone && s.id !== game.readerId && !game.submissions.some((x) => x.playerId === s.id))?.id ?? null
    case 'voting':
      return game.chooserId
    default:
      return null
  }
}

const passReasons = {
  choosing: 'You are the Reader. Choose a saying in secret.',
  writing: 'Write your ending where no one else can see.',
  arranging: 'You are the Reader. Arrange the endings in secret.',
  voting: 'Your turn to choose the true ending.',
}

export function LocalGame({ players, onExit, notify }) {
  const [game, setGame] = useState(() => Engine.createGame(players))
  const [holder, setHolder] = useState(null)

  const apply = (fn) => {
    const next = structuredClone(game)
    try {
      const notice = fn(next)
      setGame(next)
      if (notice) notify(notice)
    } catch (error) {
      if (error instanceof Engine.GameError) notify(error.message, 'warn')
      else throw error
    }
  }

  const actor = actorFor(game)
  if (actor && actor !== holder) {
    const who = game.seats.find((s) => s.id === actor)
    return (
      <div className="pass-screen">
        <p className="eyebrow">Pass the device to</p>
        <Avatar player={who} size="xl" />
        <h2>{who.nickname}</h2>
        <Flourish />
        <p className="lede">{passReasons[game.phase]}</p>
        <Button onClick={() => setHolder(actor)}>I am {who.nickname}</Button>
      </div>
    )
  }

  const actions = {
    chooseSaying: (id) => apply((g) => Engine.chooseSaying(g, actor, id)),
    swapSaying: (id) => apply((g) => Engine.swapSaying(g, actor, id)),
    submit: (text) => apply((g) => Engine.submitEnding(g, actor, text)),
    lockWriting: () => apply((g) => Engine.lockWriting(g, actor)),
    startTimer: () => {},
    confirmOrder: (order) => apply((g) => Engine.confirmOrder(g, actor, order)),
    vote: (id) => apply((g) => Engine.vote(g, actor, id)),
    recycle: () => apply((g) => Engine.recycleSaying(g, actor ?? g.readerId)),
    nextRound: () => apply((g) => Engine.nextRound(g, null, { isHost: true })),
    endGame: (reason) => {
      if (reason === 'finished') {
        setGame(Engine.createGame(players))
        setHolder(null)
      } else {
        onExit()
      }
    },
    skipOffline: () => {},
    leave: onExit,
    kick: () => {},
  }

  return (
    <GameView
      view={Engine.viewFor(game, actor)}
      meId={actor}
      isHost
      mode="local"
      actions={actions}
    />
  )
}
