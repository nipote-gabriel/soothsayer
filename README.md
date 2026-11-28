# Soothsayer

A mobile-first party game of forgotten proverbs and artful lies. Play at **[soothsayergame.com](https://www.soothsayergame.com)**.

Each round one player, the **Reader**, picks an obscure old saying and reads out the first half. Everyone else secretly writes an ending convincing enough to pass for the real thing. Then players take turns guessing which ending is true.

## Scoring

- **+2** for choosing the true ending
- **+2** for every player fooled by your ending (identical endings share the points)
- **+5** for writing the true ending word for word
- **+3** to the Reader if nobody finds the truth
- You may vote for your own ending as a bluff, but it scores nothing

First to **20 points** wins. 3–8 players.

## Modes

- **Play online**: everyone uses their own phone and joins with a 3-digit code or an invitation link (`/?join=123`).
- **Pass & Play**: one device passed around the table. No server needed.

## Project layout

```
server/
  engine.js    game rules, shared by the server AND the browser (Pass & Play)
  sayings.js   the book of sayings (origin, first half, true ending, meaning)
  server.js    WebSocket server: lobbies, sessions, reconnection
src/
  App.jsx          screen routing
  useConnection.js WebSocket with automatic reconnect + session resume
  Home.jsx, Lobby.jsx, GameView.jsx, LocalGame.jsx, components.jsx
  styles.css       the parchment & candlelight theme
```

### How lobbies stay reliable

- Creating/joining gives each browser a private session token (kept in `localStorage`).
- If a connection drops (phone locked, wifi blip, page reload) the player keeps their seat for **3 minutes** and is shown as "reconnecting". The browser reconnects automatically and resumes.
- Leaving or being removed by the host takes effect immediately. If the host leaves, the next player becomes host. Empty lobbies are deleted.
- Players who join mid-game are seated at the start of the next round.
- If the Reader or the current voter goes offline, the host can skip them.
- Each player only receives what they are allowed to see (no peeking at the true ending in dev tools).

## Running locally

```bash
npm run install:all
npm run dev:full      # game server on :3001 + Vite on :5173
```

## Deployment

- **Website** (Vercel): builds with `npm run build`, serves `dist/`.
- **Game server** (Render): root directory `server`, start command `npm start`. The site connects to `wss://soothsayer-server.onrender.com` by default. Set `VITE_WEBSOCKET_URL` in Vercel to point elsewhere.

The website and the server must be deployed together, because the message format changed in this version.
