# Ludo Party 🎲

Real-time multiplayer Ludo for 2–4 players. No accounts: the host creates a room, shares the link, and friends type a name, pick a colour and play.

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
npm test           # rules engine tests
```

## Put it online (so friends can join)

It is one small Node.js server (Express + Socket.IO), so any host that runs Node and supports WebSockets works.

**Render (free tier):** push this repo to GitHub, then on render.com choose *New → Blueprint* and pick the repo. `render.yaml` sets everything up. Free instances sleep when idle, so the first visit can take ~30 s.

**Railway / Fly.io / any VPS:** run `npm install && npm start`. The server listens on `$PORT` (default 3000). A `Dockerfile` is included.

Rooms live in memory: restarting the server ends running games.

## Features

- **QR code joining**: the lobby shows a QR code of the invite link (tap it, or the room code chip mid-game, for a full-screen version to put on a TV or laptop). Friends scan it with their phone camera, or with the *📷 Scan the host’s QR code* button on the home screen, and land straight on the join screen. The in-app scanner needs the site on https (Render gives you that).
- **Rooms by link** (`/r/ABCDE`) with name + colour pick, reconnect on refresh, spectators, host can kick players or add bots.
- **Authoritative server**: dice and rules run on the server, so nobody can cheat from the browser.
- **Animations & sound**: 3D dice, step-by-step token hops, capture knock-back with board shake, home bursts, winner confetti, podium results. All sounds are synthesised with WebAudio (no files); the 🔊 button mutes.
- **Emoji reactions** that float up from your yard.
- **Winner flow**: when someone finishes first, the host chooses *Keep playing for 2nd place* or *End game & show results*. The host can also end any time from 📜 *House rules*. Results offer *Rematch* or *Back to lobby*.

### House rules (host, in the lobby; most can also be changed mid-game from 📜)

| Setting | Options |
|---|---|
| Game mode | Classic · Power Dice |
| 👥 2v2 Teams | on/off (works with Classic and Power Dice) |
| Tokens per player | 1 – 4 |
| Leave the yard on | 6 only · 6 or 1 · 5 or 6 · any number |
| Start with one token already out | on/off |
| Rolling a 6 gives | 0 – 3 extra rolls |
| Three 6s in a row | no penalty · lose the turn · lose the turn **and** your most advanced token goes back to the yard |
| Capturing gives | 0 – 3 extra rolls |
| Getting a token home gives | 0 – 3 extra rolls |
| Safe squares (stars + starts) | on/off |
| Coming out captures tokens on your start square | on/off |
| Blockades (2 tokens can't be passed) | on/off |
| Exact roll to finish | on/off |
| Must capture before entering the home column | on/off |
| Auto-move when there's only one option | on/off |
| Turn timer | off · 15 · 30 · 60 s (auto-plays when it runs out) |

Presets: Classic, Quick ⚡, Cut-throat 🔪, Chill 🌴, 2v2 Teams 👥, Fortress 🧱.

### 👥 2v2 Teams

Turn it on in the lobby. It needs all four seats filled (bots count).

- **Teams:** Red + Yellow vs Green + Blue. Partners sit opposite each other, so choose seats (or use the dev console's colour swap) to pick your partner.
- **No friendly fire:** partners can't capture each other or swap with each other, and their tokens can share a square.
- **Blockades:** with blockades on, a partner's token counts toward your blockade (one red + one yellow token on a square blocks Green and Blue), and your own team can always pass.
- **Shared capture rule:** with "capture before going home" on, a capture by either partner unlocks the home column for both.
- **Finishing early:** once all your tokens are home you keep your turns and roll for your partner's tokens.
- **Winning:** the first team with both partners fully home wins. If a whole team leaves, the other team wins.

### Power Dice mode

Every roll also throws a purple power die:

| Face | Effect |
|---|---|
| ×2 Double | You may move double the number (toggle before picking a token) |
| 🛡️ Shield | The token you move can't be captured until your next turn |
| 🎲 Extra roll | Roll again after this move |
| 🔄 Swap | Instead of moving, swap one of your tokens with an opponent's token on the track |
| 🛟 Rescue | Instead of moving, bring a token out of the yard without a 6 |
| – Blank | Nothing |

## Hidden developer console (host only)

Open it in a room where you are the host:

- **Keyboard:** type `devmode` anywhere on the page (not inside a text box).
- **Phone/tablet:** press and hold the **Ludo Party logo** for 2 seconds.

For non-hosts nothing happens, and nothing in the UI hints at it. The server rejects dev commands from anyone but the host. To lock it further, set an `ADMIN_KEY` environment variable on the server (on Render: *Environment* tab): the console then asks for that key once per browser session.

What it can do:

- **Rig the dice**: queue any values (1–6), repeated ×N, for *anyone* or a specific player. Queued values are used in order, and you can click a queued value to remove it. In Power Dice mode you can also queue power faces.
- **Place a token** anywhere: yard, start, track +N (counted from that colour's start), home column, finished. The board previews the square while you pick.
- **Set whose turn it is.**
- **Assign colours**: give any player any colour. Picking a taken colour swaps the two players. Mid-game, each player keeps their progress (their tokens move to the new colour's side).

Example: to test a capture, place your token on track +10, place an opponent's token 4 squares ahead, set the turn to yourself, queue a 4 and roll.

## Project layout

```
server.js            rooms, sockets, timers, bots, host + dev commands
src/engine.js        the rules engine (pure, unit-tested)
src/bot.js           simple bot strategy
public/js/board.js   board geometry shared by server and browser
public/js/app.js     the client (screens, board, animations, dev console)
public/js/sound.js   synthesised sound effects
public/js/fx.js      confetti and particle bursts
test/                engine tests (node --test)
```

See [GAME_MODES.md](GAME_MODES.md) for more game-mode ideas.
