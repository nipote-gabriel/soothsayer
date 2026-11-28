// Soothsayer game engine.
//
// Pure game rules with no networking. The WebSocket server uses it for online
// play and the browser uses the very same file for Pass & Play, so the rules
// can never drift apart.
//
// Every action takes the game object, the acting player's id and its input,
// mutates the game, and may return a notice string for all players.
// Invalid actions throw a GameError with a message meant for the player.

import { SAYINGS } from './sayings.js'

export const MIN_PLAYERS = 3
export const MAX_PLAYERS = 8
export const TARGET_SCORE = 20
export const WRITING_SECONDS = 30
export const SAYING_CHOICES = 5
export const MAX_ENDING_LENGTH = 100
export const MAX_NAME_LENGTH = 16

export const AVATARS = ['🧙', '🤴', '👸', '🛡️', '⚔️', '🏰', '🐉', '🦄', '🦉', '🐺', '🦅', '🐗', '🍄', '🗝️', '🔮', '🍺']

export class GameError extends Error {}
const fail = (message) => { throw new GameError(message) }

export function makeId(length = 8) {
  const chars = 'abcdefghijkmnopqrstuvwxyz23456789'
  let id = ''
  for (let i = 0; i < length; i++) id += chars[Math.floor(Math.random() * chars.length)]
  return id
}

export function shuffle(list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Comparison key: case, punctuation and spacing don't matter. */
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function cleanEnding(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.…]+/, '')
    .replace(/[\s.…]+$/, '')
    .slice(0, MAX_ENDING_LENGTH)
    .trim()
}

export function cleanName(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim()
}

// ── Seats ─────────────────────────────────────────────────

const activeSeats = (game) => game.seats.filter((s) => !s.gone)
const seatOf = (game, id) => game.seats.find((s) => s.id === id)
const isSeated = (game, id) => { const s = seatOf(game, id); return !!s && !s.gone }
const nameOf = (game, id) => seatOf(game, id)?.nickname ?? 'Someone'
const writersOf = (game) => activeSeats(game).filter((s) => s.id !== game.readerId)

/** The next seated player clockwise from `id` (seats of departed players are skipped). */
function nextSeatAfter(game, id) {
  const n = game.seats.length
  const start = game.seats.findIndex((s) => s.id === id)
  for (let i = 1; i <= n; i++) {
    const s = game.seats[(start + i + n) % n]
    if (!s.gone) return s.id
  }
  return null
}

/**
 * Voters in turn order: everyone but the Reader, starting with the seat after
 * the Reader. Players who wrote the true ending word for word already know it,
 * so they sit this vote out.
 */
function voterOrder(game) {
  const order = []
  let id = game.readerId
  for (let i = 0; i < game.seats.length; i++) {
    id = nextSeatAfter(game, id)
    if (!id || id === game.readerId || order.includes(id)) break
    if (!game.exactMatchIds.includes(id)) order.push(id)
  }
  return order
}

// ── Sayings ───────────────────────────────────────────────

function drawSayings(game, count, exclude = []) {
  let pool = SAYINGS.filter((s) => !game.usedIds.includes(s.id) && !exclude.includes(s.id))
  if (pool.length < count) {
    // The whole book has been used: start over, still avoiding what is on the table.
    game.usedIds = []
    pool = SAYINGS.filter((s) => !exclude.includes(s.id))
  }
  return shuffle(pool).slice(0, count)
}

// ── Game & rounds ─────────────────────────────────────────

export function createGame(players) {
  if (players.length < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players to begin.`)
  if (players.length > MAX_PLAYERS) fail(`At most ${MAX_PLAYERS} players can play.`)
  const game = {
    round: 0,
    seats: shuffle(players).map(({ id, nickname, emoji }) => ({ id, nickname, emoji, score: 0, gone: false })),
    pending: [],
    usedIds: [],
    winnerIds: [],
  }
  startRound(game, game.seats[0].id)
  return game
}

function startRound(game, readerId, { advance = true } = {}) {
  for (const p of game.pending) game.seats.push({ ...p, score: 0, gone: false })
  game.pending = []
  if (advance) game.round += 1
  game.readerId = readerId
  resetRound(game)
}

function resetRound(game) {
  game.phase = 'choosing'
  game.sayingOptions = drawSayings(game, SAYING_CHOICES)
  game.saying = null
  game.submissions = []
  game.answers = []
  game.exactMatchIds = []
  game.selections = []
  game.chooserId = null
  game.timerEnd = null
  game.results = null
  game.roundKey = makeId()
}

/** A player who arrives mid-game takes a seat at the start of the next round. */
export function addPending(game, player) {
  if (isSeated(game, player.id) || game.pending.some((p) => p.id === player.id)) return
  const { id, nickname, emoji } = player
  game.pending.push({ id, nickname, emoji })
}

const requirePhase = (game, ...phases) => {
  if (!phases.includes(game.phase)) fail('That can’t be done at this point in the round.')
}
const requireReader = (game, actorId) => {
  if (actorId !== game.readerId) fail('Only the Reader can do that.')
}

// ── Choosing ──────────────────────────────────────────────

export function chooseSaying(game, actorId, sayingId) {
  requirePhase(game, 'choosing')
  requireReader(game, actorId)
  const saying = game.sayingOptions.find((s) => s.id === sayingId) || fail('That saying is no longer on offer.')
  game.saying = saying
  game.usedIds.push(saying.id)
  game.sayingOptions = []
  game.phase = 'writing'
}

/** The Reader already knows a saying: retire it and offer a different one. */
export function swapSaying(game, actorId, sayingId) {
  requirePhase(game, 'choosing')
  requireReader(game, actorId)
  const index = game.sayingOptions.findIndex((s) => s.id === sayingId)
  if (index === -1) fail('That saying is no longer on offer.')
  game.usedIds.push(sayingId)
  const [replacement] = drawSayings(game, 1, game.sayingOptions.map((s) => s.id))
  if (replacement) game.sayingOptions[index] = replacement
}

// ── Writing ───────────────────────────────────────────────

export function submitEnding(game, actorId, text) {
  requirePhase(game, 'writing')
  if (actorId === game.readerId) fail('The Reader doesn’t write an ending this round.')
  if (!isSeated(game, actorId)) fail('You’ll be seated at the start of the next round.')
  const ending = cleanEnding(text)
  if (!ending) fail('Write an ending first.')
  const existing = game.submissions.find((s) => s.playerId === actorId)
  if (existing) existing.ending = ending
  else game.submissions.push({ playerId: actorId, ending })
  return maybeCloseWriting(game)
}

function maybeCloseWriting(game) {
  const writers = writersOf(game)
  if (writers.length && writers.every((w) => game.submissions.some((s) => s.playerId === w.id))) {
    return closeWriting(game)
  }
  return null
}

export function startTimer(game, actorId, now) {
  requirePhase(game, 'writing')
  requireReader(game, actorId)
  if (game.timerEnd) fail('The hourglass is already running.')
  game.timerEnd = now + WRITING_SECONDS * 1000
}

export function lockWriting(game, actorId) {
  requirePhase(game, 'writing')
  requireReader(game, actorId)
  if (!game.submissions.length) fail('Wait for at least one ending first.')
  return closeWriting(game)
}

/** Ends the writing phase (all endings in, the Reader closed it, or time ran out). */
export function closeWriting(game) {
  if (game.phase !== 'writing') return null
  game.timerEnd = null
  const submissions = game.submissions.filter((s) => isSeated(game, s.playerId))
  if (!submissions.length) {
    resetRound(game)
    return 'Nobody wrote an ending, so the Reader will choose another saying.'
  }

  const truth = normalize(game.saying.trueEnding)
  const groups = new Map()
  const exact = []
  for (const s of submissions) {
    const key = normalize(s.ending)
    if (key === truth) { exact.push(s.playerId); continue }
    if (!groups.has(key)) groups.set(key, { id: makeId(), ending: s.ending, authorIds: [], isTrue: false })
    groups.get(key).authorIds.push(s.playerId)
  }
  game.exactMatchIds = exact
  game.answers = shuffle([
    ...groups.values(),
    { id: makeId(), ending: game.saying.trueEnding, authorIds: [], isTrue: true },
  ])
  game.phase = 'arranging'
  if (game.answers.length === 1) finishVoting(game) // everyone knew it word for word
  return null
}

// ── Arranging & voting ───────────────────────────────────

export function confirmOrder(game, actorId, order) {
  requirePhase(game, 'arranging')
  requireReader(game, actorId)
  const ids = game.answers.map((a) => a.id)
  const valid = Array.isArray(order) && order.length === ids.length &&
    new Set(order).size === ids.length && order.every((id) => ids.includes(id))
  if (!valid) fail('The answers changed — please arrange them again.')
  game.answers = order.map((id) => game.answers.find((a) => a.id === id))
  game.phase = 'voting'
  game.selections = []
  advanceChooser(game)
}

function advanceChooser(game) {
  const next = voterOrder(game).find((id) => !game.selections.some((s) => s.playerId === id))
  if (next) game.chooserId = next
  else finishVoting(game)
}

export function vote(game, actorId, answerId) {
  requirePhase(game, 'voting')
  if (actorId !== game.chooserId) fail('It isn’t your turn to choose.')
  // Choosing your own ending is allowed as a bluff; it simply scores nothing.
  game.answers.find((a) => a.id === answerId) || fail('That answer is not on the table.')
  game.selections.push({ playerId: actorId, answerId })
  advanceChooser(game)
}

/** Skip whoever is choosing (used when they have dropped offline). */
export function skipVoter(game) {
  requirePhase(game, 'voting')
  const skipped = game.chooserId
  game.selections.push({ playerId: skipped, answerId: null })
  advanceChooser(game)
  return `${nameOf(game, skipped)} was skipped.`
}

/** Hand the Reader role to the next player and restart the round (Reader went missing). */
export function passReader(game) {
  const previous = game.readerId
  const next = nextSeatAfter(game, previous)
  startRound(game, next, { advance: false })
  return `${nameOf(game, next)} is now the Reader and will choose a fresh saying.`
}

function finishVoting(game) {
  game.chooserId = null
  const results = {}
  const award = (id, points, reason) => {
    if (!points || !isSeated(game, id)) return
    results[id] ??= { points: 0, reasons: [] }
    results[id].points += points
    results[id].reasons.push(`${reason} (+${points})`)
  }

  const votes = game.selections.filter((s) => s.answerId)
  const truth = game.answers.find((a) => a.isTrue)

  for (const v of votes) if (v.answerId === truth.id) award(v.playerId, 2, 'Found the true ending')

  for (const answer of game.answers) {
    if (answer.isTrue) continue
    const fooled = votes.filter((v) => v.answerId === answer.id && !answer.authorIds.includes(v.playerId)).length
    if (!fooled) continue
    const authors = answer.authorIds.length
    const share = Math.floor((fooled * 2) / authors)
    const who = `${fooled} player${fooled > 1 ? 's' : ''}`
    for (const id of answer.authorIds) {
      award(id, share, authors > 1 ? `Fooled ${who}, shared with an identical ending` : `Fooled ${who}`)
    }
  }

  for (const id of game.exactMatchIds) award(id, 5, 'Wrote the true ending word for word')

  // A vote for your own ending is a legal bluff but earns nothing; say so at the reveal.
  for (const v of votes) {
    const own = game.answers.find((a) => a.id === v.answerId)?.authorIds.includes(v.playerId)
    if (own && isSeated(game, v.playerId)) {
      results[v.playerId] ??= { points: 0, reasons: [] }
      results[v.playerId].reasons.push('Chose their own ending (+0)')
    }
  }

  if (votes.length && !votes.some((v) => v.answerId === truth.id)) {
    award(game.readerId, 3, 'Nobody found the true ending')
  }

  for (const [id, r] of Object.entries(results)) seatOf(game, id).score += r.points
  game.results = results
  game.phase = 'reveal'

  const seated = activeSeats(game)
  const top = Math.max(...seated.map((s) => s.score))
  game.winnerIds = top >= TARGET_SCORE ? seated.filter((s) => s.score === top).map((s) => s.id) : []
}

// ── Between rounds ────────────────────────────────────────

export function nextRound(game, actorId, { isHost = false } = {}) {
  requirePhase(game, 'reveal')
  if (game.winnerIds.length) fail('The game is over.')
  if (actorId !== game.readerId && !isHost) fail('The Reader or the host begins the next round.')
  startRound(game, nextSeatAfter(game, game.readerId))
}

/** Someone already knows the saying: throw it out and let the Reader choose again. */
export function recycleSaying(game, actorId) {
  requirePhase(game, 'writing', 'arranging')
  if (!isSeated(game, actorId)) fail('You’ll be seated at the start of the next round.')
  resetRound(game)
  return `${nameOf(game, actorId)} already knows that saying. The Reader will choose another.`
}

/**
 * A player has left for good. Returns { ended: true } if too few players remain,
 * otherwise { notice } describing anything that changed.
 */
export function removePlayer(game, playerId) {
  game.pending = game.pending.filter((p) => p.id !== playerId)
  const seat = seatOf(game, playerId)
  if (!seat || seat.gone) return {}
  seat.gone = true

  if (activeSeats(game).length < MIN_PLAYERS) return { ended: true }

  if (game.readerId === playerId && game.phase !== 'reveal') {
    return { notice: passReader(game) }
  }
  if (game.phase === 'writing') {
    game.submissions = game.submissions.filter((s) => s.playerId !== playerId)
    return { notice: maybeCloseWriting(game) }
  }
  if (game.phase === 'voting' && game.chooserId === playerId) {
    advanceChooser(game)
  }
  return {}
}

// ── What each player is allowed to see ───────────────────

export function viewFor(game, playerId) {
  const isReader = playerId === game.readerId
  const revealed = game.phase === 'reveal'
  const showTruth = isReader || revealed
  const fullAnswer = (a) => ({ id: a.id, ending: a.ending, isTrue: a.isTrue, authorIds: a.authorIds, mine: a.authorIds.includes(playerId) })

  let answers = []
  if (game.phase === 'arranging' && isReader) answers = game.answers.map((a) => ({ id: a.id, ending: a.ending, isTrue: a.isTrue }))
  if (game.phase === 'voting') {
    answers = game.answers.map((a) => ({
      id: a.id,
      ending: a.ending,
      mine: a.authorIds.includes(playerId),
      ...(isReader ? { isTrue: a.isTrue } : {}),
    }))
  }
  if (revealed) answers = game.answers.map(fullAnswer)

  return {
    round: game.round,
    phase: game.phase,
    readerId: game.readerId,
    chooserId: game.chooserId,
    timerEnd: game.timerEnd,
    targetScore: TARGET_SCORE,
    seats: game.seats.map(({ id, nickname, emoji, score, gone }) => ({ id, nickname, emoji, score, gone })),
    pending: game.pending.map(({ id, nickname, emoji }) => ({ id, nickname, emoji })),
    saying: game.saying && {
      id: game.saying.id,
      origin: game.saying.origin,
      firstHalf: game.saying.firstHalf,
      trueEnding: showTruth ? game.saying.trueEnding : null,
      meaning: showTruth ? game.saying.meaning : null,
    },
    sayingOptions: isReader && game.phase === 'choosing' ? game.sayingOptions : [],
    submittedIds: game.submissions.map((s) => s.playerId),
    mySubmission: game.submissions.find((s) => s.playerId === playerId)?.ending ?? null,
    submissions: isReader && game.phase === 'writing' ? game.submissions.map(({ playerId: id, ending }) => ({ playerId: id, ending })) : [],
    answers,
    answerCount: game.answers.length,
    selections: game.phase === 'voting' || revealed ? game.selections : [],
    exactMatchIds: revealed ? game.exactMatchIds : game.exactMatchIds.filter((id) => id === playerId),
    results: revealed ? game.results : null,
    winnerIds: game.winnerIds,
  }
}
