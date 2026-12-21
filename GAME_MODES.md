# Game mode ideas

**Built so far:** Classic (with every house rule above) and ⚡ Power Dice.
Below are more modes that would fit the same engine. Rough build effort is in brackets.

## Dice twists
1. **Power Dice (built)**: second die with Double / Shield / Extra roll / Swap / Rescue / Blank.
2. **Power Dice: Chaos faces** [S]: extra faces to rotate in. 💣 *Bomb*: drop a mine on your square that captures the next token to land there. 🧲 *Magnet*: pull the nearest opponent token behind you back 3 squares. 🐢 *Slow*: the next player's roll is halved. ↩️ *Reverse*: move backwards this turn (great for capturing someone just behind you).
3. **Twin Dice** [S]: roll two normal dice like Monopoly and split the two numbers between two tokens, or add them for one token. Doubles give a bonus roll, and three doubles send your lead token home.
4. **Pick-a-Card** [M]: no dice. Each player holds 3 cards (1–6, plus specials like "move any token 10", "swap", "skip next player"), plays one per turn and draws a new one. Removes luck, adds strategy.
5. **Bid Dice** [M]: everyone secretly bids how many squares they want (1–6). Lowest unique bid moves first, ties move nobody.

## Board twists
6. **Mystery Squares** [M]: 8 random "?" squares each game. Landing on one draws an event: teleport to a random safe square, an extra roll, freeze for a turn, a free release, or all tokens on that row slide forward 2.
7. **Portals** [S]: two pairs of linked squares. Land on one and you jump to its twin (forwards or backwards).
8. **Snakes & Ludders** [M]: a few ladders (shortcuts) and snakes (slides back) painted on the track.
9. **Shrinking Board / Lava** [M]: every N rounds a random non-safe square turns to lava. Tokens on it are captured and it blocks movement for 2 rounds.
10. **Fog of War** [M]: you only see opponent tokens within 6 squares of yours. Captures become surprises.

## Team & social
11. **2 v 2 Teams** [S]: partners sit opposite (red+yellow vs green+blue), can't capture each other, can stand together as a blockade, and a team wins when both partners are home. The finished partner can keep rolling for the teammate.
12. **King of the Board** [M]: a crown sits in the centre. The first token to reach home takes it, and whoever captures the crown-holder's token steals it. Most turns holding the crown wins.
13. **Bounty Hunter** [S]: each player gets a secret target colour. Capturing your target is worth +3 rolls. Revealed at the end.
14. **Hot Potato** [S]: one token carries a 💣 that passes on whenever that token is captured or captures. When the 30-second fuse runs out, the bomb holder's token goes home.

## Pace & format
15. **Blitz** [S]: 1–2 tokens each, all already out, a 10-second turn timer and no exact finish. A 3-minute game.
16. **Race the Clock** [S]: a 10-minute match. When time is up, the most progress wins (the engine already scores progress).
17. **Tournament / Best of 3** [M]: room keeps a points table across rematches (4/3/2/1 points per place).
18. **Revenge Mode** [S]: a captured token gets one "revenge" release without needing a 6, but only if it then chases the token that captured it.

Easiest wins with the current code: **2 v 2 Teams**, **Twin Dice**, **Portals**, **Blitz** (mostly a preset) and the **Chaos faces** for Power Dice. Each of them is a few rule checks in `src/engine.js` plus a lobby toggle.
