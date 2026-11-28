// Soothsayer multiplayer server.
//
// Lobby lifecycle:
//  - Creating or joining a lobby gives the browser a private session token,
//    which it stores and presents again ("hello") whenever it reconnects.
//  - A dropped connection (phone locked, wifi blip, tab reload) does NOT remove
//    the player. They are shown as offline and keep their seat for
//    RECONNECT_GRACE_MS. Only after that are they removed.
//  - Leaving or being kicked removes the player at once.
//  - When the host leaves, the next connected player becomes host. An empty
//    lobby is deleted.
//  - Every change is broadcast as a full per-player "state" snapshot, so a
//    client can never get out of sync by missing a message.

import { createServer } from 'http'
import { randomBytes } from 'crypto'
import { WebSocketServer } from 'ws'
import * as Engine from './engine.js'

const PORT = Number(process.env.PORT) || 3001
const RECONNECT_GRACE_MS = 3 * 60 * 1000
const HEARTBEAT_MS = 25 * 1000

/** code -> { code, hostId, players: [{ id, nickname, emoji, connected }], game, createdAt } */
const lobbies = new Map()
/** playerId -> { token, ws, code, graceTimer } */
const sessions = new Map()
/** code -> { key, timeout } for the writing hourglass */
const writingTimers = new Map()

const httpServer = createServer((req, res) => {
  const isHealth = req.url?.startsWith('/health')
  res.writeHead(200, {
    'Content-Type': isHealth ? 'application/json' : 'text/plain',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  })
  res.end(isHealth
    ? JSON.stringify({ ok: true, lobbies: lobbies.size, players: sessions.size })
    : 'Soothsayer server is running.')
})

const wss = new WebSocketServer({ server: httpServer, maxPayload: 16 * 1024 })

// ── Messaging ─────────────────────────────────────────────

function send(ws, message) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
}

function sendTo(playerId, message) {
  send(sessions.get(playerId)?.ws, message)
}

function lobbyView(lobby) {
  return {
    code: lobby.code,
    hostId: lobby.hostId,
    players: lobby.players.map(({ id, nickname, emoji, connected }) => ({ id, nickname, emoji, connected })),
    minPlayers: Engine.MIN_PLAYERS,
    maxPlayers: Engine.MAX_PLAYERS,
  }
}

function pushState(playerId) {
  const session = sessions.get(playerId)
  if (!session?.ws) return
  const lobby = lobbies.get(session.code)
  if (!lobby) return send(session.ws, { type: 'state', you: null, lobby: null, game: null })
  send(session.ws, {
    type: 'state',
    you: { id: playerId },
    lobby: lobbyView(lobby),
    game: lobby.game ? Engine.viewFor(lobby.game, playerId) : null,
  })
}

function broadcast(lobby) {
  for (const p of lobby.players) pushState(p.id)
}

function notify(lobby, text, exceptId = null) {
  if (!text) return
  for (const p of lobby.players) if (p.id !== exceptId) sendTo(p.id, { type: 'notice', text })
}

// ── Lobby bookkeeping ─────────────────────────────────────

function generateCode() {
  for (let i = 0; i < 5000; i++) {
    const code = String(Math.floor(Math.random() * 1000)).padStart(3, '0')
    if (!lobbies.has(code)) return code
  }
  throw new Engine.GameError('Every lobby is in use right now. Please try again in a minute.')
}

function newSession(ws, code) {
  const playerId = Engine.makeId(10)
  const token = randomBytes(18).toString('base64url')
  sessions.set(playerId, { token, ws, code, graceTimer: null })
  ws.playerId = playerId
  send(ws, { type: 'session', playerId, token })
  return playerId
}

function lobbyOf(ws) {
  const session = ws.playerId && sessions.get(ws.playerId)
  return session ? lobbies.get(session.code) : null
}

function closeLobby(lobby) {
  clearWritingTimer(lobby.code)
  lobbies.delete(lobby.code)
}

/** Remove a player from their lobby for good. */
function removePlayer(lobby, playerId, reason) {
  const session = sessions.get(playerId)
  if (session) {
    clearTimeout(session.graceTimer)
    sessions.delete(playerId)
    if (session.ws?.playerId === playerId) session.ws.playerId = null
  }

  const index = lobby.players.findIndex((p) => p.id === playerId)
  if (index === -1) return
  const [player] = lobby.players.splice(index, 1)

  if (!lobby.players.length) {
    closeLobby(lobby)
    return
  }

  let hostNote = ''
  if (lobby.hostId === playerId) {
    const heir = lobby.players.find((p) => p.connected) || lobby.players[0]
    lobby.hostId = heir.id
    hostNote = ` ${heir.nickname} is now the host.`
  }
  const what = {
    left: 'left the game',
    kicked: 'was removed by the host',
    timeout: 'lost connection and has been removed',
  }[reason]
  notify(lobby, `${player.nickname} ${what}.${hostNote}`)

  if (lobby.game) {
    const outcome = Engine.removePlayer(lobby.game, playerId)
    if (outcome.ended) {
      endGame(lobby, `Fewer than ${Engine.MIN_PLAYERS} players remain, so the game has ended.`)
      return
    }
    notify(lobby, outcome.notice)
    syncWritingTimer(lobby)
  }
  broadcast(lobby)
}

/** Detach this socket from whatever lobby it is in (it is leaving voluntarily). */
function leaveCurrent(ws) {
  const playerId = ws.playerId
  if (!playerId) return
  const lobby = lobbyOf(ws)
  ws.playerId = null
  if (lobby) removePlayer(lobby, playerId, 'left')
  else sessions.delete(playerId)
}

function markOffline(playerId) {
  const session = sessions.get(playerId)
  if (!session) return
  session.ws = null
  const lobby = lobbies.get(session.code)
  if (!lobby) { sessions.delete(playerId); return }
  const player = lobby.players.find((p) => p.id === playerId)
  if (player) player.connected = false
  clearTimeout(session.graceTimer)
  session.graceTimer = setTimeout(() => {
    const current = lobbies.get(session.code)
    if (current) removePlayer(current, playerId, 'timeout')
    else sessions.delete(playerId)
  }, RECONNECT_GRACE_MS)
  broadcast(lobby)
}

function endGame(lobby, text) {
  lobby.game = null
  clearWritingTimer(lobby.code)
  notify(lobby, text)
  broadcast(lobby)
}

// ── Writing hourglass ─────────────────────────────────────

function clearWritingTimer(code) {
  const timer = writingTimers.get(code)
  if (timer) clearTimeout(timer.timeout)
  writingTimers.delete(code)
}

/** Make sure a timeout exists exactly when the game has a running hourglass. */
function syncWritingTimer(lobby) {
  const game = lobby.game
  const key = game && game.phase === 'writing' && game.timerEnd ? `${game.roundKey}:${game.timerEnd}` : null
  if (writingTimers.get(lobby.code)?.key === key) return
  clearWritingTimer(lobby.code)
  if (!key) return
  const timeout = setTimeout(() => {
    writingTimers.delete(lobby.code)
    if (lobbies.get(lobby.code) !== lobby || lobby.game !== game || game.roundKey !== key.split(':')[0]) return
    notify(lobby, Engine.closeWriting(game))
    syncWritingTimer(lobby)
    broadcast(lobby)
  }, Math.max(0, game.timerEnd - Date.now()))
  writingTimers.set(lobby.code, { key, timeout })
}

// ── Message handlers ──────────────────────────────────────

function pickAvatar(lobby, wanted) {
  const taken = new Set(lobby?.players.map((p) => p.emoji) ?? [])
  if (Engine.AVATARS.includes(wanted) && !taken.has(wanted)) return wanted
  return Engine.AVATARS.find((a) => !taken.has(a)) ?? Engine.AVATARS[0]
}

function requireName(nickname) {
  const name = Engine.cleanName(nickname)
  if (!name) throw new Engine.GameError('Please enter your name first.')
  return name
}

const handlers = {
  ping(ws) {
    send(ws, { type: 'pong' })
  },

  hello(ws, { playerId, token }) {
    const session = typeof playerId === 'string' && sessions.get(playerId)
    const lobby = session && lobbies.get(session.code)
    if (!session || session.token !== token || !lobby) {
      if (ws.playerId) return pushState(ws.playerId)
      return send(ws, { type: 'state', you: null, lobby: null, game: null })
    }
    if (ws.playerId && ws.playerId !== playerId) leaveCurrent(ws)
    if (session.ws && session.ws !== ws) {
      // The same player opened the game somewhere else; the newest window wins.
      const old = session.ws
      old.playerId = null
      send(old, { type: 'superseded' })
      old.close(4000, 'superseded')
    }
    clearTimeout(session.graceTimer)
    session.graceTimer = null
    session.ws = ws
    ws.playerId = playerId
    const player = lobby.players.find((p) => p.id === playerId)
    if (player) player.connected = true
    send(ws, { type: 'session', playerId, token })
    broadcast(lobby)
  },

  create_lobby(ws, { nickname, emoji }) {
    const name = requireName(nickname)
    leaveCurrent(ws)
    const code = generateCode()
    const lobby = { code, hostId: null, players: [], game: null, createdAt: Date.now() }
    lobbies.set(code, lobby)
    const playerId = newSession(ws, code)
    lobby.hostId = playerId
    lobby.players.push({ id: playerId, nickname: name, emoji: pickAvatar(null, emoji), connected: true })
    broadcast(lobby)
  },

  join_lobby(ws, { code, nickname, emoji }) {
    const name = requireName(nickname)
    const lobbyCode = String(code ?? '').replace(/\D/g, '')
    const lobby = lobbies.get(lobbyCode)
    if (!lobby) throw new Engine.GameError(`There’s no lobby ${lobbyCode || 'with that code'}. Check the code with your host.`)
    if (lobby.players.some((p) => p.id === ws.playerId)) return pushState(ws.playerId)
    if (lobby.players.length >= Engine.MAX_PLAYERS) throw new Engine.GameError(`Lobby ${lobbyCode} is full (${Engine.MAX_PLAYERS} players).`)
    if (lobby.players.some((p) => p.nickname.toLowerCase() === name.toLowerCase())) {
      throw new Engine.GameError(`Someone in lobby ${lobbyCode} is already called “${name}”. Please choose another name.`)
    }

    leaveCurrent(ws)
    const avatar = pickAvatar(lobby, emoji)
    const playerId = newSession(ws, lobbyCode)
    const player = { id: playerId, nickname: name, emoji: avatar, connected: true }
    lobby.players.push(player)
    if (avatar !== emoji) send(ws, { type: 'notice', text: `That sigil was taken, so you are ${avatar} instead.` })

    if (lobby.game) {
      Engine.addPending(lobby.game, player)
      notify(lobby, `${name} joined and will be seated next round.`, playerId)
    } else {
      notify(lobby, `${name} joined.`, playerId)
    }
    broadcast(lobby)
  },

  leave_lobby(ws) {
    leaveCurrent(ws)
    send(ws, { type: 'state', you: null, lobby: null, game: null })
  },

  kick_player(ws, { playerId }, lobby) {
    requireHost(ws, lobby)
    if (playerId === ws.playerId) throw new Engine.GameError('You can’t remove yourself. Use Leave instead.')
    if (!lobby.players.some((p) => p.id === playerId)) throw new Engine.GameError('That player has already gone.')
    const target = sessions.get(playerId)?.ws
    removePlayer(lobby, playerId, 'kicked')
    if (target) {
      send(target, { type: 'kicked' })
      send(target, { type: 'state', you: null, lobby: null, game: null })
    }
  },

  start_game(ws, _data, lobby) {
    requireHost(ws, lobby)
    if (lobby.game) throw new Engine.GameError('The game has already begun.')
    const ready = lobby.players.filter((p) => p.connected)
    if (ready.length < Engine.MIN_PLAYERS) {
      throw new Engine.GameError(`You need at least ${Engine.MIN_PLAYERS} connected players to begin.`)
    }
    lobby.game = Engine.createGame(ready)
    for (const p of lobby.players) if (!p.connected) Engine.addPending(lobby.game, p)
    broadcast(lobby)
  },

  end_game(ws, { reason } = {}, lobby) {
    requireHost(ws, lobby)
    if (!lobby.game) return
    const host = lobby.players.find((p) => p.id === ws.playerId)
    endGame(lobby, reason === 'finished'
      ? 'Back in the lobby. Ready for another game?'
      : `${host.nickname} ended the game. Back to the lobby.`)
  },

  skip_offline(ws, _data, lobby) {
    requireHost(ws, lobby)
    const game = requireGame(lobby)
    const offline = (id) => !lobby.players.find((p) => p.id === id)?.connected
    let notice
    if (['choosing', 'writing', 'arranging'].includes(game.phase) && offline(game.readerId)) notice = Engine.passReader(game)
    else if (game.phase === 'voting' && offline(game.chooserId)) notice = Engine.skipVoter(game)
    else throw new Engine.GameError('Nobody needs to be skipped right now.')
    notify(lobby, notice)
    syncWritingTimer(lobby)
    broadcast(lobby)
  },
}

/** Game actions: each maps a message to an engine call. */
const gameActions = {
  choose_saying: (game, id, d) => Engine.chooseSaying(game, id, d.sayingId),
  swap_saying: (game, id, d) => Engine.swapSaying(game, id, d.sayingId),
  submit_ending: (game, id, d) => Engine.submitEnding(game, id, d.ending),
  start_timer: (game, id) => Engine.startTimer(game, id, Date.now()),
  lock_writing: (game, id) => Engine.lockWriting(game, id),
  confirm_order: (game, id, d) => Engine.confirmOrder(game, id, d.order),
  vote: (game, id, d) => Engine.vote(game, id, d.answerId),
  recycle_saying: (game, id) => Engine.recycleSaying(game, id),
  next_round: (game, id, _d, lobby) => Engine.nextRound(game, id, { isHost: lobby.hostId === id }),
}

function requireHost(ws, lobby) {
  if (!lobby || lobby.hostId !== ws.playerId) throw new Engine.GameError('Only the host can do that.')
}

function requireGame(lobby) {
  if (!lobby?.game) throw new Engine.GameError('There is no game in progress.')
  return lobby.game
}

function handleMessage(ws, data) {
  const { type } = data
  if (handlers[type]) {
    handlers[type](ws, data, lobbyOf(ws))
    return
  }
  if (gameActions[type]) {
    const lobby = lobbyOf(ws)
    if (!lobby) throw new Engine.GameError('You are not in a lobby. Please rejoin.')
    const game = requireGame(lobby)
    const notice = gameActions[type](game, ws.playerId, data, lobby)
    notify(lobby, notice)
    syncWritingTimer(lobby)
    broadcast(lobby)
    return
  }
  throw new Engine.GameError('Unknown request.')
}

// ── Connections ───────────────────────────────────────────

wss.on('connection', (ws) => {
  ws.isAlive = true
  ws.playerId = null
  ws.on('pong', () => { ws.isAlive = true })

  ws.on('message', (raw) => {
    ws.isAlive = true
    let data
    try {
      data = JSON.parse(raw.toString())
    } catch {
      return
    }
    if (!data || typeof data.type !== 'string') return
    try {
      handleMessage(ws, data)
    } catch (error) {
      if (error instanceof Engine.GameError) {
        send(ws, { type: 'error', message: error.message })
      } else {
        console.error(`Error handling ${data.type}:`, error)
        send(ws, { type: 'error', message: 'Something went wrong on the server. Please try again.' })
      }
    }
  })

  ws.on('close', () => {
    const playerId = ws.playerId
    if (playerId && sessions.get(playerId)?.ws === ws) markOffline(playerId)
  })

  ws.on('error', () => {})
})

// Drop sockets that stopped answering (phones that went to sleep, dead wifi).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue }
    ws.isAlive = false
    ws.ping()
  }
}, HEARTBEAT_MS)
wss.on('close', () => clearInterval(heartbeat))

httpServer.listen(PORT, () => {
  console.log(`Soothsayer server listening on port ${PORT}`)
})
