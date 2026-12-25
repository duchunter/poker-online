# Multiplayer

> **Status: live on playpip.io since 2026-10-11** (v1.27.0). The room server is `rooms/`, a
> Cloudflare Worker beside the Pages site at rooms.playpip.io, deployed by hand with
> `pnpm rooms:deploy` until `ROOMS_ENABLED` and `CLOUDFLARE_WORKERS_TOKEN` are set. The web app
> hides every multiplayer surface in a build without `NEXT_PUBLIC_ROOMS_URL`. The plan and the
> rulings are `cto/drafts/build-multiplayer.md`.

On the standalone VPS deployment, the site sets `NEXT_PUBLIC_ROOMS_URL=https://rooms.vnyuh.com`
and `NEXT_PUBLIC_GUEST_ROOMS=1`. The room service sets `GUEST_ROOMS=1` and allows the origin
`https://poker.vnyuh.com`. Each browser keeps a private guest credential and can host or join
with a local player name. Clearing site data creates a new identity.

There are two ways to a table with people at it:

- **Private rooms.** A member opens a room at a ladder stake and gets a six-character code.
  Friends join with the code and a free account. The host can add regulars from the cast to
  any empty chair, then deals. **Camera and mic are available here only.**
- **Quick match.** A member picks a ladder stake and joins that stake's queue. A table
  starts the moment it is full. If it hasn't filled once the first person in line has waited
  30 seconds, AI players take the empty chairs. There is no camera or mic.
  - **The AI players are strangers, not the cast** (`src/lib/multiplayer/players.ts`):
    ordinary names ("Sam", "Priya K", "nate_92"), random faces, the stake's own AI with a small
    nudge each, and a 1–3 s think that slows facing a bet.
  - **They wear an "AI" tag on their name plate, and the hub explains nothing** (Will,
    2026-10-11). They look like anybody and never claim to be somebody. The membership page
    says "AI players fill any empty seat", because a member is paying for it.

Both are the same sit-and-go as the ladder:

- everyone buys in for the same stack;
- the blinds rise on the venue's schedule;
- the last player with chips wins buy-in × seats, bots included (plus every buy-in taken,
  where a private room allows them: see [Buy-ins](#buy-ins-2026-12-03)).

The buy-in comes out of the Roll and the prize goes into it (ruled 2026-10-06). Nobody at a
table ever sees another player's Roll or rank.

## Rulings (Will)

| | | |
|---|---|---|
| Who pays | **Only the host.** Friends join free with an account. Quick match is members only. | 2026-10-11 |
| Format | **Sit-and-go**, at ladder venue stakes. | 2026-10-11 |
| Chips | **The Roll**, and nobody sees anybody else's Roll or rank. | 2026-10-06 |
| Bots | **Quick match fills with AI strangers** (tagged "AI") after about 30 seconds. **A host may add the cast to a private room.** | 2026-10-11 |
| Where | **A separate Worker**, so the Pages deploy is untouched. | 2026-10-11 |
| Menu | **A fifth tile** under "Other ways to play", first in the row and full width on a phone. | 2026-10-11 |
| Spectators | **Private live rooms only**, for anyone signed in with the code. The host's rule, on by default, changeable any time. No delay, no camera or mic, and the table sees who is watching. | 2026-12-01 |

## Slow games (2026-10-22)

A slow game is a private room for friends who can't sit down together, like chess.com's daily
games. The plan and Will's rulings are `cto/drafts/build-slow-play.md`.

- **Opening one:** the hub's **Create a room** has a **Pace** row, Live or Slow. A slow game has
  2–4 seats (heads-up by default) and no bots. Its rules are **Time per move** (1h, 4h, 12h or 24h)
  and **Ends**: last standing, after 20, 50 or 100 hands, or on a date. Only the host needs the
  membership, as with any room. Ten open slow games at most per player.
- **The clock** (`src/lib/multiplayer/slow.ts`, `slowDeadline`) counts only time outside the
  mover's **quiet hours**, in their own timezone, with DST handled. Being offline changes
  nothing. Running out checks or folds; two in a row sit you out (moved for at once) until you
  next open the game.
- **Pre-actions** (`setPre`): Check/Fold, Check or Call *n*, set while somebody else is to act and
  made 350 ms after the turn reaches you, if they still stand. A call lapses when the bet
  changes; all of them lapse at the end of the street. Live rooms have them too. Nobody else is
  ever sent yours.
- **Endings on the chips** place by stack; level stacks share a place and split the prize
  (`ledger.ts`). A finished slow game shows on Home for a week.
- **The catch-up** (`catchUp.ts`): a slow room keeps its last 10 hands, and each seat how far it
  has watched (`seen`). Opening the game deals what you missed again with the engine and plays it
  on the felt before handing you the table, with a Skip. A rebuilt hand that doesn't land where
  the real one did is not shown. Every frame is redacted like a view.
- **Your games** (`YourGames`, `MiniTable`): mini tables at the top of Home and on the hub, your
  move first. They come from **`Player`**, a third Durable Object, one per account
  (`rooms/src/player.ts`). After every change a slow room sends each player their own `SlowCard`,
  built from `viewFor`, so it only holds what they may see. `GET /slow` reads it.
- **Leaving:** Back keeps your seat. **Leave this game** (in Table rules) stands you up.

### Notifications

The rules are `src/lib/multiplayer/notices.ts`; `Player` keeps the prefs, devices and the alarm.

- **Push** as soon as it's your move, to every device you allowed: browsers through the service
  worker (VAPID web push, `public/sw.js`), the iOS app through Expo's push service.
- **Email** (Resend) if the move is still waiting a quarter of the way through the clock, or after
  5 minutes with no device. One email lists every game waiting on you, at most one every 12 hours,
  with a signed one-click off link (`/notify/off`).
- **Nothing in quiet hours** (it waits for them to end), and nothing while the table is open.
- A finished game is a push, never an email.
- **Settings → Slow games:** Push notifications, Email, Quiet hours (default 23:00–08:00). The
  permission is asked once, at the first slow game's table (`PushPrompt`). On an iPhone, web push
  needs Pip on the Home Screen; the app needs a build with `expo-notifications` (`mobile/README.md`).

Secrets on the Worker: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (`node scripts/vapid-keys.mjs`;
rotating them unsubscribes every browser), `RESEND_API_KEY`, and optionally `NOTIFY_SECRET`.
Without them pushes are skipped and emails logged.

| Slow timings | |
|---|---|
| A move | 1, 4, 12 or 24 hours, outside your quiet hours |
| A move set ahead | made 350 ms after the turn reaches you |
| Sat out (two timeouts running) | moved for at once until you open the game |
| An unstarted slow game is cleared | 3 days |
| A finished one is cleared | 7 days |

## The authority model

**The server deals and keeps every hole card. No client is ever sent a card it may not see.**
A client that receives everybody's cards can read them in devtools, whatever the UI draws.

- **`src/lib/multiplayer/room.ts`** is the whole game, as a pure reducer over one serialisable
  `RoomState`:
  - seating, bots, starting the game;
  - each move, checked: the sender must own the seat whose turn it is, and the move must pass
    `legalActions`;
  - the turn clock, settling a hand, places.

  Time comes in as `now` and goes out as `dueAt`/`dueKind`, so the server keeps one alarm for
  whatever is due next. `tick()` does the due thing: a timeout (check if free, else fold), a
  bot's move (`decideAction`), the next deal, a quick table's start, or expiry. An alarm that
  fires early changes nothing.
- **`view.ts`**, `viewFor(state, userId)`, is what one socket is sent:
  - the deck is emptied;
  - everyone else's cards are removed until a showdown turns them over;
  - the count of cards each player holds is kept, so card backs can be drawn;
  - account ids are never included.

  `tests/multiplayerView.test.ts` checks every state of hundreds of seeded hands, for every
  seat and for a spectator.
- **`protocol.ts`** holds the message types and the parser every client message goes through
  before the server reads it. Untrusted text is either one of the shapes, bounded, or dropped.
- **`matchmaking.ts`** is the queue as a pure value: `takeTable(queue, now)`.
- **`ledger.ts`** is the Roll's books on this device:
  - the buy-in is taken the first time a game is seen dealt;
  - the prize is paid the first time it is seen won;
  - entries are keyed by `code:startedAt`, so a refresh never charges or pays twice.

  The Roll stays client-side by design ("you're only cheating yourself").

The engine is imported unchanged. What runs on the server is what is in the public repo.

## The room server (`rooms/`)

- **`index.ts`**, the front door. Every socket and every room creation must come from an origin
  in `ALLOWED_ORIGINS`.
  - `POST /rooms` creates a room. It needs a bearer token and membership.
  - `GET /rooms/:code` returns a peek for the join screen.
  - `GET /rooms/:code/ws` is a table's socket.
  - `GET /queue/:venueId/ws` is a stake's queue.
- **`room.ts`, the `PokerRoom` Durable Object** (one per code):
  - it holds the `RoomState` in SQLite storage and runs the reducer;
  - it sends each socket its own view;
  - it relays WebRTC signalling and camera/mic state, in private rooms only.

  It uses the Hibernation API. Memory is lost when the object sleeps, so the state is read back
  from storage and each socket carries who it is in its attachment.
  - **One socket per person:** a second tab takes the seat over.
  - **Rate limit:** messages are limited per socket.
  - **No interleaving:** after awaiting Supabase, the hello re-reads state, so a join that
    happened meanwhile isn't written away.
- **`matchmaker.ts`, the `Matchmaker` Durable Object** (one per stake):
  - it holds the queue;
  - it opens a `PokerRoom` with the matched accounts reserved, and sends them its code;
  - its changes run inside `blockConcurrencyWhile`, because opening a room is a request to
    another object.
- **`auth.ts`:**
  - `identify(token)` asks Supabase `/auth/v1/user`, once per socket;
  - `isMember` reads `memberships` with the service role and decides with the same
    `readEntitlement` the client uses.

  **The server's membership check is the gate. The browser's `useEntitlement()` is only for
  the UI.**

Timings live in `room.ts`:

| What | Time |
|---|---|
| Your turn | 30 s (the host picks 15, 30 or 60) |
| Away (disconnected, or timed out twice in a row) | 8 s |
| Coming back mid-turn | the turn's own deadline, counted from when it began, never a fresh clock |
| A bot thinks | 0.6–1.9 s, longer facing a bet and on later streets; 0.45 s once no person is in the hand |
| Pause between hands | 2.8 s; after a showdown 5 s, or what the host picks (see [Showdown pause](#showdown-pause-2026-12-22)) |
| A quick table waits for its players | 15 s |
| A finished room is cleared | 30 min |
| An unstarted room is cleared | 2 h |
| People watching one room | 20 at most |

**Showing the clock.** Your whole turn has the ring in the corner of your panel (`TurnClock`).
Over its last 10 seconds (the last 5 of a 15-second clock, and all of an away seat's 8)
`TurnCountdown` adds a number and a draining bar just above the buttons, drawn over the gap so
nothing moves; the last 5 are red with a soft `tick` each second, and the tab's title counts
down too. Slow games keep their hours in words in the app bar instead.

## Table chat (2026-12-09)

Every room (private, quick match and slow) has a text chat. The chat button in the table's bar, or
**U** on a keyboard, opens the list; anything said by somebody seated also shows for a few seconds
as a bubble beside their seat. **Settings → Chat bubbles** turns the bubbles off (the list stays).

- **Live only.** The room passes each line to everybody in the room at that moment and keeps
  nothing: no history, no storage. A refresh in the same tab keeps what this tab heard; anybody
  arriving later starts with an empty list. The panel says so.
- **Who:** everybody seated, and watchers on the rail. A watcher's line shows in the list only,
  marked "watching", because there is no seat for a bubble.
- **80 characters** (`MAX_CHAT`, `lib/multiplayer/chat.ts`), so a bubble never covers the felt.
  `cleanChat` collapses whitespace and strips control, zero-width and bidi characters; the parser
  drops a line that is empty or too long rather than cutting it.
- **Limits:** a burst of 4 lines, then one every 1.5 s per socket, on top of the general rate
  limit. Past that the sender gets `slow-down`, which the panel shows.
- **Blocks apply.** Somebody blocked with the speaker, either way round, is not sent the line.
- **Quick messages** (`lib/multiplayer/quickChat.ts`): a picker above the box, put away with the
  smiley button, with four tabs, the last one remembered on the device. **Emoji** (16, none about
  money or casinos), **Gamer** (GG, Nice try, LOL, OMG, WTF, Noob, Skill issue, Get rekt, AFK,
  I lagged), **Bard**, the same terms as Shakespeare would say them, each shown beside its
  everyday term, and **Tiếng Việt** (2026-12-10: Đánh hay!, Đỉnh quá, Ăn may thôi, Chúc may mắn,
  Cay quá, Bịp à?, Không tin đâu, Toang rồi, Tất tay luôn!, Suy nghĩ lâu thế?, Đợi chút nhé,
  Mạng lag quá), shown to everybody, with the English sense as a tooltip; no insults and nothing
  about money (gỡ, cháy túi, tiền). A tap sends at once; an emoji goes into the box instead if you have started
  typing. They are ordinary lines, so every rule above applies; after `slow-down` the picker greys
  out for 1.5 s. The plainly hostile lines (STFU, "you are useless", "hacker"...) are left out.
- **Bubbles:** one to three emoji on their own are drawn large with no bubble; a Bard line is in
  italics, in the bubble and the list.

## Camera and microphone

Camera and mic are for **private rooms only**, and both are **off until the player taps
them**. That tap is also what lets iOS and Android play the other seats' audio.

- **How they connect** (`store/media.ts`):
  - every pair of players gets a direct peer-to-peer connection, using the "perfect
    negotiation" pattern, with the higher seat as the polite side;
  - each connection is set up once with an audio slot and a video slot;
  - turning the camera on or off swaps the track (`replaceTrack`) rather than renegotiating;
  - turning the camera off stops the track, so the camera light goes out.
- **Bandwidth:** 320×240 at 15 fps, roughly 150 kbps per stream.
- **Signalling** goes over the room's socket. **ICE:** Cloudflare STUN always, and Cloudflare
  TURN when `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` are set. The room mints one set of
  credentials an hour.
- **Drawing it:** the video takes the avatar's place, at the same size:
  - `FeltSeat` and `HeroPanel` take a `face` prop;
  - `LiveFace` draws the video, mirrored for your own seat;
  - `PeerAudio` plays the voices.
- **In the store apps:** `mobile/` declares the camera and microphone permissions, and the
  WebView grants capture to playpip.io (`mediaCapturePermissionGrantType`). The app reports
  the `media` capability; an app without it hides the buttons. It ships in the first store build (1.0.0);
  see `mobile/README.md`.

## Spectators (2026-12-01)

Somebody with the code and a free account can watch a **private live room** from the rail: in
the lobby, or once it is dealt. Quick match and slow games can't be watched (`canWatch` says
`not-invited`).

- **What a watcher sees** is `viewFor(state, theirId)` with no seat: everything the whole
  table sees, and nobody's cards until a showdown turns them over. There is no delay, because
  a watcher never holds anything a player at the table doesn't.
- **Watchers live on their sockets, not in `RoomState`.** Each one is a `watcher` on the
  socket's attachment (`rooms/src/room.ts`), so a socket that dies takes its watcher with it
  and watching never writes to storage. `broadcast` reads the list and every view carries it as
  `watchers` (an id per socket, a name and a face: never the account).
- **A watcher can only ping and leave.** Anything else gets `not-seated`, checked before the
  message switch so a new command is never open to the rail by accident. They get no camera,
  mic or ICE, and nobody's media list.
- **Asking to watch is safe for a player.** The hello's `watch: true` is ignored for
  somebody seated, who is put back in their seat. That is why the join screen's **Go to the
  table** asks to watch: it can't know who is dealt in.
- **The host's rule** (`setSpectators`, the **Let people watch** switch in the rail sheet, the eye in the bar)
  works before and after the deal. Turning it off sends everybody watching away
  (`no-watchers`). Rooms stored before the rule count as on.
- **Removing a watcher** (`banWatcher`, **Remove** in the rail sheet) bans their account, like
  a kick: they can't watch again or sit down. The host's blocks also keep people from watching.
- **Player or watcher, before the deal.** The join screen offers **Join** and **Just watch**
  while a lobby has a free chair, and **Watch** once it is full. After the deal it is watch only
  (the game is a sit-and-go), unless the host allows late joins (see
  [Late joins](#late-joins-2026-12-07)). Somebody watching a lobby gets **Take a seat** while a chair is
  free and they can cover the buy-in: a fresh hello without `watch`, which the server seats in
  place of the watching socket. No server change was needed for it.
- **At most 20** watch a room at once (`MAX_WATCHERS`, `watch-full`).
- `GET /rooms/:code` returns `spectators` and `watching` for the join screen.

Not yet: reporting or blocking a watcher (the host's Remove covers abuse), and a seated player
moving to the rail (they leave and come back with **Just watch**).

## Standings (2026-12-03)

The trophy in a table's bar opens **Standings**, and so does **holding Tab** on a keyboard (let
go and it closes; Tab in the raise box is left alone). It ranks every seat by chips, level stacks
sharing a rank (`=2`), with a bar for each player's share of the chips in play. At a room with
buy-ins it ranks by **net result** instead (chips less the chips every buy-in after the first
bought), and each row shows its buy-ins (`2 buy-ins`). Players knocked
out sit below, in the place they finished. The end card shows the same list as the final
standings.

- **The ranking** is `standings()` in `src/lib/multiplayer/standings.ts` (pure, tested in
  `tests/multiplayerStandings.test.ts`). Mid-hand it uses each seat's chips as they began the
  hand; once a hand settles, the hand's paid-out stacks.
- **It needs nothing new from the server.** Stacks and places are already in every view, so it
  shows nothing the felt doesn't. It is this table only: still no Roll and no rank between
  players outside the game (the 2026-10-06 ruling).
- Players, watchers and slow games all get it.

## Buy-ins (2026-12-03)

A private live room's host can let a busted player buy back in: **Buy-ins after a bust** in the
room's rules, Off (the default), 1, 2, 3 or No limit. Not slow games (a decision would take hours)
and not quick match (no host). Rooms stored before it count as Off.

- **Busting** (`settle` in `room.ts`): a person under the cap who is still at the table is not
  placed. They get `rebuyUntil` and the **Buy back in?** popup
  (`RebuyDialog`): **Buy back in** for the starting stack (at the room's depth), or **I'm out**.
  Bots, players who left and players at the cap are placed at once, as before, below anybody
  deciding.
- **The window** (2026-12-04): with buy-ins on, the host also picks **Time to buy back in**
  (`settings.rebuyWait`): 15s (the default, `REBUY_MS`, and what rooms stored before it get),
  30s, or **Until they answer** (`open`). Open shows no clock and holds a heads-up table until
  they answer, leave or are removed; as a backstop it still closes as a no after two hours
  (`REBUY_OPEN_MS`), so somebody who walks off without leaving can't hold the table forever.
- **The table doesn't stop for it** while two or more have chips: the next hand is dealt without
  them, and a buy-in deals them in from the hand after. With one player left it waits
  (`dueKind: 'rebuy'`, everybody else sees "Waiting for … to buy back in") instead of ending.
- **No is the default.** Running out of time, **I'm out**, leaving or being removed places them
  below everybody still in. The game ends once one player has chips and nobody is deciding.
- **The chips:** every buy-in adds one buy-in to the prize; the last player standing still takes
  all of it. The ledger charges each one once (`paid` grows to buy-in × (1 + rebuys)). The button
  is off when the Roll can't cover it; a game for fun takes buy-ins free.
- **The view** carries each seat's `rebuys` and `rebuyUntil`, and `buyInChips` for the net ranking.
  The peek carries `rebuys`, so the join screen says "up to 2 buy-ins".

Tested in `tests/multiplayerRebuy.test.ts`. Needs `pnpm rooms:deploy`: the server runs the
reducer.

## Late joins (2026-12-07)

A private live room's host can let people join a game already dealt: **Joining after the deal**
in the room's rules (Off by default, **Host approves**), or the **Let people ask to join** switch
behind the person-plus button in the table's bar, any time. Not slow games, not quick match.
Rooms stored before it count as off.

- **Asking:** somebody watching from the rail gets **Ask to join** beside Leave while a chair is
  free (`freeChairs`: knocked-out players have left theirs) and their Roll covers the buy-in.
  Asks come from the rail, so turning the switch on with watching off turns watching on too.
- **On demand for the host:** nothing pops up and nothing plays. The bar button shows a count;
  the host opens it when they choose and picks **Let in** or **Decline** for each ask.
- **Let in** (`answerAsk`): seated with a fresh buy-in (the starting stack at the room's depth),
  one more buy-in in the prize, dealt in from the next hand. Their watching socket becomes the
  seat's (`rooms/src/room.ts`, `answer`), and the ledger charges the buy-in the first time their
  device sees them seated. Everybody already knocked out finishes one place lower.
- **Decline** is for this game: they can keep watching but not ask again (`declined`).
- **An ask goes** when its socket does, when they cancel it, when the host turns the switch or
  watching off, or when the game ends. At most `MAX_REQUESTS` (10) wait at once.
- The host's view carries `requests` (id, name, face, never the account); everybody else's is
  empty. A watcher's view carries `ask`: `none`, `asked` or `declined`. The peek carries
  `lateJoin` and `freeChairs` for the join screen.

Tested in `tests/multiplayerLateJoin.test.ts`. Needs `pnpm rooms:deploy`: the server runs the
reducer.

## Showdown pause (2026-12-22)

A private live room's host picks how long the cards stay up before the next deal: **Pause after a
showdown** in the room's rules (`settings.showdownSeconds`). Fast (3 s), Normal (5 s, the default
and what rooms stored before it get), Slow (10 s), or **Custom**, a slider from 3 to 30 seconds.
Set before the deal, like the other rules. Not slow games, not quick match.

- **Showdowns only.** A hand everybody folded out of keeps its 2.8 s (`NEXT_HAND_MS`).
- **An all-in's board is never cut off** (`handPauseMs`). Its missing cards land one at a time, up
  to 650 ms each, so a short pause is held to that plus a second: 4.25 s for an all-in before the
  flop, whatever the host picked. From 5 s up it changes nothing.

Tested in `tests/multiplayerShowdownPause.test.ts`. Needs `pnpm rooms:deploy`: the server runs the
reducer.

## Card animation (2026-12-25)

How the board lands is each player's own setting, and the server knows nothing about it. Above
the Normal level the browser fits the deal to the server's clock instead (`roomDealBudgetMs`,
`planDeal` in `src/lib/boardAnimation.ts`): a third of a turn while there is betting to come,
and what is left of the pause before the next hand once there is not. Over budget, the
lowest-ranked slams or summons become quick drops. A new street or a result lands whatever is still in
the air. Until the last card is down the table hides how the hand ended: the result, the pot,
the stacks, the highlight and the sounds. Your buttons work throughout. A slow game catching
up plays at Dramatic, inside 800 ms a street.

## Reporting, blocking and muting (2026-10-11)

For App Store guideline 1.2, and because people deserve them. Tap any person at a private
table, or their face in the lobby, for `PlayerSheet`:

- **Mute** and **Hide their camera**: for you only, in `store/media.ts`; nothing is sent.
- **Report**: four reasons. The room server stores the reporter, the reported account, the room
  code and the reason in `player_reports` (`rooms/src/safety.ts`), once per pair per room, and
  logs it as well, so a failed insert is never a lost report.
- **Block**: stored in `player_blocks`. At the table the server stops relaying camera and voice
  between the two (`blockedBetween`), and leaves each out of the other's media list. When the
  blocker opens a room their blocks are loaded, and a blocked account is refused at the door.
  The blocked person is never told.

Both tables are RLS-on with no policies (`supabase/migrations/20261011090000_player_safety.sql`):
only the service role reads or writes them. Read reports in the Supabase table editor.

## The client

| Path | What it is |
|---|---|
| `/game/multiplayer` (`MultiplayerHub`) | Open a room, type a code, quick match. Everybody can see it; opening a room and quick match ask for the membership. |
| `/game/room?code=…` (`RoomScreen`) | The code is in the query string because the site is a static export. Sitting down is a tap (`JoinGate`). A host or a matched player is seated straight from the hub. |
| `RoomLobby` | The felt with the chairs filling, and the code on the cloth. |
| `RoomTable` | The live table's own parts, turned so you sit at the near rail. |
| `store/room.ts`, `store/queue.ts` | Sockets, reconnect with backoff, and the ledger. |

## Local development

```bash
cp rooms/.dev.vars.example rooms/.dev.vars   # DEV_AUTH=1 for local tokens
pnpm rooms:dev                               # http://localhost:8787
NEXT_PUBLIC_ROOMS_URL=http://localhost:8787 pnpm dev
```

With `DEV_AUTH=1`, the server accepts `dev:<name>:member` (or `:free`) as a token. To be two
players without accounts, run this in each browser's console, then reload:

```js
localStorage.setItem('pip.roomsDevToken', 'dev:alice:member')
```

The client reads that key only in a development build. To play with others on your network,
see [lan.md](./lan.md).

## Runbook: switching it on

**Use the right Cloudflare account.** The Worker has to live on the account that holds the
`pip-web` Pages project and the `playpip.io` zone, or the custom domain cannot be created.
Check `npx wrangler whoami` before anything else, and `npx wrangler pages project list` should
show `pip-web`. The Supabase project uses the newer API keys: the anon key is the
`sb_publishable_…` key and the service key is an `sb_secret_…` key, which `rooms/src/auth.ts`
sends in `apikey` only. CI deploys with its own secret, `CLOUDFLARE_WORKERS_TOKEN` (an
"Edit Cloudflare Workers" token scoped to that account and the playpip.io zone), not the Pages
token.

1. **Cloudflare:** upgrade the account to **Workers Paid** ($5 a month). The free plan runs
   SQLite Durable Objects, but without much headroom.
2. **Secrets** on the Worker. They are never in the repo:
   ```bash
   npx wrangler secret put SUPABASE_URL -c rooms/wrangler.jsonc
   npx wrangler secret put SUPABASE_ANON_KEY -c rooms/wrangler.jsonc
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY -c rooms/wrangler.jsonc
   # camera and mic across strict networks (Cloudflare dashboard → Realtime → TURN)
   npx wrangler secret put TURN_KEY_ID -c rooms/wrangler.jsonc
   npx wrangler secret put TURN_KEY_API_TOKEN -c rooms/wrangler.jsonc
   ```
3. **Deploy:** `pnpm rooms:deploy`. The first deploy creates `rooms.playpip.io` (a custom
   domain on the playpip.io zone). Check `https://rooms.playpip.io/health`: `uploaded` is when
   the running version went up, so a room fix merged after it has not reached the tables.
4. **Repo variables and secret:**
   - secret `CLOUDFLARE_WORKERS_TOKEN`, for the rooms workflow;
   - `ROOMS_ENABLED=true`, so `.github/workflows/deploy-rooms.yaml` redeploys on changes;
   - `NEXT_PUBLIC_ROOMS_URL=https://rooms.playpip.io`.
5. **Push the site.** The next Pages build turns on:
   - the tile;
   - the hub;
   - the membership page's spotlight;
   - the privacy section.
6. **The apps:** the first store build (1.0.0) already carries the camera and mic permissions.

## Costs

The estimate is **about $5–8 a month at 100 rooms a day**, an hour each, four players. That is
mostly the Workers Paid base. Hibernation removes most of the duration charge.

TURN is $0.05/GB after the first 1,000 GB a month free, shared with the SFU. Only sessions that
cannot connect directly use it.

## By hand: what CI cannot see

Two browsers, or a phone and a laptop. One should be a member and the other a free account.

- [ ] Home shows the **Multiplayer** tile first in "Other ways to play", full width on a phone.
- [ ] The free account sees the hub's lock note. **Open a room** and **Find a table** are
      disabled; **Got a code?** works.
- [ ] The member opens a room. The code sits on the felt, and **Invite friends** opens the share
      sheet on a phone or copies the link on a desktop.
- [ ] The friend opens the link and sees the host's name, the stake and the buy-in. Tapping
      **Join** puts them in a chair on the host's screen.
- [ ] The host adds a regular, removes it, adds it again, then deals. The buy-in leaves both
      Rolls once.
- [ ] Each player sees only their own cards until a showdown.
- [ ] Wait out a turn: the bar runs down, and the server checks or folds.
- [ ] Lock the phone mid-hand. The seat shows **Away** and gets the short clock. Unlock: the
      seat comes back with its cards.
- [ ] Camera on, then mic on, on both. Each face takes its seat at its usual size, your own
      mirrored. Voices play and talking rings the seat. Turning the camera off brings the
      avatar back and the camera light goes out.
- [ ] Repeat on iOS Safari, and in the iOS app (TestFlight) (one system prompt per
      permission, no second web prompt).
- [ ] Get knocked out with the game still on: the losing hand plays out, then at the next deal
      a **Knocked out** popup offers **Keep watching** or **Leave the table**. Keep watching
      survives a reload. The game's end still shows the end card.
- [ ] Play to the end. The winner's Roll gains the prize once; a refresh on the end card does
      not pay twice.
- [ ] A room with **Buy-ins after a bust** at 1: bust heads-up. The other player sees "Waiting
      for … to buy back in"; **Buy back in** takes one buy-in from the Roll once (refresh to
      check) and deals on. Bust again: the game ends. Standings show `2 buy-ins`, ranked by net.
- [ ] A third account opens a dealt private room's link: **Go to the table** puts them on the
      rail. They see no hole cards before a showdown, no action bar, and no camera or mic.
      Everybody at the table sees the eye with 1 and their name.
- [ ] The host removes them from the rail sheet: their screen says so and the link won't let
      them back in. The host turns **Let people watch** off: everybody watching is sent away.
- [ ] A seated player opening the same link with **Go to the table** is back in their seat.
- [ ] Before the deal, a friend picks **Just watch**: every chair is drawn round the felt and
      **Take a seat** sits them down in a free one.
- [ ] Two members queue at the same stake: matched together, the cast in the remaining chairs.
      One member alone: dealt in with the cast after about 30 s.
