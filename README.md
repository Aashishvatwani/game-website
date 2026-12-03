# Hash & Cash — Real-Time Blockchain & Trading Simulation

A 90-minute live event game for 50–200 concurrent players. Players mine Bitcoin-style blocks in the first half, then trade their coins on a live candlestick exchange in the second half. The player with the highest portfolio value at the end wins.

---

## Requirements

- [Node.js](https://nodejs.org/) v18 or higher
- npm v9 or higher

---

## Setup

### 1. Clone the repository

```bash
git clone https://github.com/your-username/bitcoin-game.git
cd bitcoin-game
```

### 2. Configure environment variables

**Server:**
```bash
cp server/.env.example server/.env
```
Edit `server/.env`:
```
ADMIN_SECRET=choose_a_secret_password
PORT=3001
```

**Client:**
```bash
cp client/.env.example client/.env
```
Edit `client/.env`:
```
VITE_SERVER_URL=http://localhost:3001
VITE_ADMIN_SECRET=choose_a_secret_password
```

> Both `ADMIN_SECRET` and `VITE_ADMIN_SECRET` must match.

### 3. Install dependencies

```bash
npm run install:all
```

### 4. Start the game

```bash
npm run dev
```

| URL | Purpose |
|-----|---------|
| `http://localhost:5173` | Player view |
| `http://localhost:5173/admin` | Host admin panel |

---

## Hosting for a Live Event

If players are on the same network (e.g. a classroom or conference WiFi):

1. Find your machine's local IP address (e.g. `192.168.1.10`)
2. Set `VITE_SERVER_URL=http://192.168.1.10:3001` in `client/.env`
3. Share `http://192.168.1.10:5173` with players
4. Open `http://192.168.1.10:5173/admin` on the host machine

For internet-accessible hosting, deploy the server (e.g. Railway, Render) and the client (e.g. Vercel, Netlify) and update `VITE_SERVER_URL` to the deployed server URL.

---

## Game Overview

The game lasts **90 minutes** and has two phases:

### Phase 1 — Mining (40 min)

Players solve a proof-of-work puzzle: find a nonce such that `SHA-256(block + nonce)` starts with a required number of zeros. Valid blocks are submitted to a shared global chain — first submission wins, everyone else's work is orphaned.

**Upgrades** let players automate mining at higher hash rates, targeting harder prefixes for bigger rewards:

| Level | Speed | Target | Reward |
|-------|-------|--------|--------|
| 1 | Manual | `0…` | 5 coins |
| 2 | 5 H/s | `00…` | 15 coins |
| 3 | 15 H/s | `000…` | 35 coins |
| 4 | 40 H/s | `0000…` | 80 coins |

**Personal difficulty** adjusts automatically — if you mine too fast your target gets harder, if you go 60 seconds without a block it gets easier.

**Events:**
- **Halving** — block reward halves mid-game, just like real Bitcoin
- **Tamper Challenge** — every 5th block you mine, identify which of two blocks has an invalid transaction. Wrong answer = 10s lockout.

### Phase 2 — Trading (25 min)

300 candles play out at 5 seconds each (~25 minutes). The chart follows three known patterns:

1. **Bull Flag** — steady uptrend (candles 1–95)
2. **Head & Shoulders** — classic reversal, price peaks then collapses (candles 96–205)
3. **Double Bottom / Bull Trap** — price hits a low twice then either recovers or fakes out (candles 206–300)

Players enter a coin amount (or use quick-fill % buttons) and hit Buy or Sell. All remaining coins are liquidated at the final price when trading ends.

---

## Admin Controls

Open `/admin` and enter your `ADMIN_SECRET` password.

| Control | Effect |
|---------|--------|
| LOBBY → MINING | Starts the mining phase |
| MINING → TRANSITION | Shows the chart pattern cheat sheet |
| TRANSITION → TRADING | Starts the live candlestick exchange |
| TRADING → ENDED | Ends the game, shows final leaderboard |
| Trigger Halving | Cuts block reward in half |
| Difficulty +1 / -1 | Adds or removes a leading zero from the global PoW target |

**Recommended host timeline:**

| Clock | Action |
|-------|--------|
| 0:00 | Explain rules while players join |
| 0:10 | Advance to MINING |
| 0:30 | Trigger Halving |
| 0:50 | Advance to TRANSITION, explain chart patterns |
| 0:55 | Advance to TRADING |
| 1:20 | Advance to ENDED |

---

## Project Structure

```
bitcoin-game/
├── client/          # React + Vite + Tailwind frontend
│   ├── src/
│   │   ├── components/
│   │   │   ├── MiningView.tsx
│   │   │   ├── TradingView.tsx
│   │   │   ├── AdminPanel.tsx
│   │   │   ├── LobbyView.tsx
│   │   │   ├── TransitionView.tsx
│   │   │   └── LeaderboardView.tsx
│   │   ├── App.tsx
│   │   └── types.ts
│   └── .env.example
├── server/          # Node.js + Express + Socket.io backend
│   ├── src/
│   │   ├── index.ts       # Main server, socket handlers
│   │   ├── blockchain.ts  # SHA-256, PoW, difficulty, tamper
│   │   ├── marketData.ts  # 300-candle price generator
│   │   └── types.ts
│   └── .env.example
├── package.json     # Root scripts
└── README.md
```

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run install:all` | Install dependencies for root, client, and server |
| `npm run dev` | Start both client and server in development mode |
| `npm run build` | Build client and compile server TypeScript |

---

## Awards to Give at the End

- 🥇 **Highest Portfolio** — best overall player
- ⛏️ **Most Blocks Mined** — grindiest miner
- 📈 **Best Sell Price** — best market timing
- 🎲 **Luckiest Block** — Level 1 player who found a `0000` hash manually
