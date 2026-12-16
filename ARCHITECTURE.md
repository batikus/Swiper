# Swiper 1.3.3 · Architecture and debugging

## Where the code runs

The [Manifest V3 configuration](extension/manifest.json) registers two content scripts at `document_start`. Instagram Direct runs independently. The service worker handles video discovery across tabs.

| Component | Responsibility |
|---|---|
| [instagram.js](extension/instagram.js) | Manages Direct sessions, DOM discovery, pagination, input, transitions, and recovery |
| [instagram.css](extension/instagram.css) | Hides the conversation behind the popover while preserving its layout |
| [fullscreen.js](extension/fullscreen.js) and [popup.js](extension/popup.js) | Start cross-tab playback from the player or popup |
| [worker.js](extension/worker.js) | Scans tabs, queues videos, activates windows, and restores window state |
| [player.js](extension/player.js) | Finds players and expands videos and their parent frames |

## From opening Direct to the first swipe

The content script runs in the extension’s isolated world and shares the DOM with Instagram. The tab keeps all Direct state in the `session` variable in memory. Swiper uses the site’s regular controls without calling private Instagram APIs.

1. A capture-phase `click` listener detects a trusted gesture inside `/direct/t/…`. It records the selected element, conversation, history position, and any open dialogs. A `navigation.currententrychange` listener also detects some viewers opened on `pointerdown`.
2. `scopeFor` walks up the card’s ancestors. It prefers a container with `overflow-y: auto` or `scroll`, a usable scroll range, and several message rows. Otherwise it falls back to the detected group and the document scroller.
3. `collect` and `identify` classify post links, videos, images, and buttons that look like cards. They filter out avatars and reaction controls, among other elements. A link inside a clickable wrapper takes priority. Swiper sorts `getBoundingClientRect()` values from top to bottom, then left to right. This also handles `column-reverse` lists.
4. `begin` waits up to 6.5 seconds for `viewer` to find the new dialog. `attach` mounts the controls in a closed shadow root, with separate manual popovers for the controls and spinner. `maskChat` marks the subtree behind the viewer. CSS covers it with a dark background and disables pointer events. The list retains its dimensions and opacity so previews can keep loading.
5. The wheel listener tracks vertical motion. It accumulates 36 units and groups events until a 180 ms pause. Comments and text fields retain native scrolling. Arrow keys and vertical swipes call the same `step` function.

## Data model and virtualized lists

| Session field | Purpose |
|---|---|
| `items` | Recognized media from oldest to newest, including rows Instagram has removed from the DOM |
| `origin`, `current` | References to the first opened card and the current card. Inserting older messages preserves both references |
| `list`, `scroll`, `range` | Subtree to scan, scroll container, and first and last items identified in the latest DOM window |
| `goal`, `assets` | Cumulative target for videos older than the starting point and resources requested for preloading |
| `busy`, `generation` | Prevent overlapping swipes and let background scans detect when they should stop |
| `search`, `reverse` | Cancellable search and any opposite movement queued for after cleanup |
| `edge` | Card where the upward search stopped and the earliest time to retry |

Swiper selects `items[items.indexOf(current) + direction]`, using −1 for ↑ and +1 for ↓. Instagram can reuse an HTML element for a different message. `merge` checks the clickable element and its key first, then looks for that key among rows whose DOM nodes have changed. It uses message IDs when available, shortcodes to distinguish posts, and resource paths or other card metadata as fallbacks. Existing objects keep their identity while their DOM references change.

When two groups overlap, shared cards determine where new ones belong. Otherwise Swiper infers order from the scroll direction and the previous window’s boundaries. Before clicking, `usable` checks that the element is connected, belongs to the list, and still represents the same item. `verifyNeighbour` checks the order again after returning to the chat and waits up to 1.8 seconds for intermediate previews to load.

These checks are heuristic. A row missing entirely from the DOM has no verifiable ID or position. Two shares of the same post can be ambiguous without message IDs. The queue retains card references throughout the session. The initial preload target of 20 does not cap the length of `items`.

## Preloading and pagination

`scheduleFill` runs 180 ms after opening and usually 500 ms after a switch. Background scans have a 45-second budget, stop when the generation changes, and try to return the list near the current card. A foreground search invalidates previous work. Requests Instagram has already started may still complete later.

`fillReady` counts videos older than `origin`. The initial `goal` is 20. After 10 videos it rises to 30, then to 40 after 20. Photos stay in sequence. The resource window also retains up to ten previously visited videos. Moving back through the queue does not reduce the cumulative goal.

`warm` creates an `Image` for the thumbnail and, when possible, a `link rel="prefetch"` for the video URL or Instagram permalink. If the chat exposes only a permalink, the request fetches the post page. Instagram and Chrome determine video availability, downloads, and cache reuse. The preload target counts discovered cards.

### One loader for three operations

`scanHistory` supports three modes. `fill` prepares previews in the background. `seek` looks for the exact neighbor or the original card during recovery. `handoff` requests an older page while switching to the last known card, when the viewer is temporarily closed behind the transition. Direct handles the actual loading in all three modes.

1. Before scrolling, `movePage` registers a [MutationObserver](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver/observe) on the chat subtree. It watches nodes, text, and selected attributes including IDs, links, sources, and loading state. A `ResizeObserver` and the `scroll` event signal layout changes.
2. A normal step covers 78% of the viewport so consecutive windows overlap. `bounds` handles [negative scrollTop values](https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollTop). If the list is at the edge and idle, Swiper moves out of the loading zone and back in to trigger Direct.
3. Swiper batches notifications over 48 ms. It compares the first and last mounted cards, the known media count, the presence of the boundary node, and layout changes. A page of text-only messages may require another scroll. A placeholder marked busy is excluded even when it already contains a link.
4. Message objects anchor the order. When the mounted window is older than the target, Swiper scrolls down even during an upward swipe. It uses the verified card offset to restore the position when possible. The content script implements the same principle as [stable keys in virtualized chats](https://tanstack.com/virtual/latest/docs/chat).
5. Each move cleans up observers, timers, and listeners. A swipe invalidates the previous generation and wakes the pending wait through `endWait`. Esc or an opposite gesture interrupts the search. A timer caps each wait even when the site keeps emitting events.

A [WebCompat report](https://webcompat.com/issues/212599) describes a virtualized Direct list and a positioning issue in Firefox. It helps inform simulations, though Instagram’s DOM in Chrome may differ.

## Why navigation could stall after the fourth Reel

In a live Direct test with 1.3.0, the chat had 23 mounted previews but the queue knew about only 22. After returning to the chat, the adjacent card reference was stale. `merge` inserted an intermediate group only when its two boundaries were also consecutive in memory. An obsolete reference between them caused the group to be ignored. `verifyNeighbour` returned no candidate and `restoreViewer` reopened the current Reel. The next attempt could scan the entire list looking for an element Instagram had already replaced.

Version 1.3.1 recognizes previews with a button, profile link, and Clip icon. Between two identified boundaries, `merge` can match a card without an ID if its profile is unique within that segment. It replaces stale references with the visible group while preserving stable IDs, the starting point, and the current card. A profile name alone cannot identify multiple shares by the same author.

While moving toward recent messages, Direct may keep both ends mounted and remove intermediate previews. `insideGap` detects a known card missing between two mounted boundaries. `exposeNeighbour` then brings the area next to the current message into view behind the transition. Swiper waits up to 1.25 seconds for the card to reappear and checks the order again before clicking.

### A separate slow-pagination simulation

In 1.2.6, a Chromium simulation reproduced the stall with four previews and a request requiring 900 ms of active chat time. `prepareOlder` waited at most 260 ms before opening the last card. Reopening the player cancelled the simulated request. On the next gesture, the player stayed at index 3, the fourth Reel.

In 1.3.0, the covered chat uses the shared loader. Page arrival can end the wait immediately. At the boundary, Swiper observes the list for 1.5 seconds without loading signals. If Direct shows activity, preparation can take up to 3.2 seconds in total. A previous successful load with the viewer open applies only to the same boundary card.

| Event | Behavior |
|---|---|
| ↑ with a card available | Verify its identity and switch to the adjacent card |
| ↑ with no card available | Search with the player active and recheck rows at the deadline for late arrivals |
| Preview still missing and pagination appears paused | Reactivate the chat behind the transition and retry once for up to three seconds within the same gesture |
| End of a fully mounted list with no pagination signals | Keep the player open |
| No result in the chat either | Try to reopen the Reel at its previous position. Wait eight seconds before repeating the same unsuccessful recovery. Newly available cards can open immediately |
| ↓ during an upward search | Cancel the search and reverse direction after cleanup |
| Esc during a search | Cancel without queuing a movement |

In 1.3.3, automatic recovery considers known but unmounted cards, profile previews, reversed scrolling, activity indicators, and scroll locks. In a virtualized chat, `seek` starts from the current card or its saved distance. It reserves up to 250 ms for nearby rows to reappear before moving again. Recovery requires a user gesture. An unsuccessful attempt never triggers another attempt automatically.

## Transitions and time limits

`step` sets `busy` and invalidates prefetch work. `holdView` attempts a View Transition and prepares a canvas with the outgoing frame. `dismiss` uses Instagram’s close control. It falls back to browser history only when the previous entry belongs to the same conversation and document. `prepareOlder` requests another page during the switch to the last available preview. After a final check, `openItem` clicks the native control and waits for the new viewer and media. The previous frame covers the interval while Instagram rebuilds the player.

The vertical transition lasts 280 ms with 16 ms of overlap. Reduced motion skips the animation. If switching fails, `restoreViewer` finds the previous card and tries to restore `currentTime` and the pause state when supported. The `finally` block releases temporary elements, removes the spinner, clears `busy`, and handles any queued reverse movement.

| Operation | Time limit |
|---|---|
| Normal foreground search | Up to 5.5 s |
| Preparation before opening the last known card | Up to 3.2 s |
| Initial check with virtualization or loading signals | 500 ms |
| Check in a regular list with no recent loading behind the viewer | 1.2 s |
| Search in the covered chat | Up to 3 s |
| Shared swipe budget | 8.5 s |
| Separate recovery window once the player has closed | Up to 2.5 s |

Deadlines use `performance.now()`. The shared budget caps nested waits, so the times in the table are not additive. These timeouts are cooperative. A busy main thread, suspended tab timers, rendering, and cleanup can add latency.

## Returning to the conversation

Before the viewer opens, `cardPosition` calculates the distance from the bottom needed to center the card. `openItem` updates `returnDistance` only after a successful switch. Temporary scrolling during preloading leaves this reference intact.

On close, `closeSession` stops loading and disconnects observers. `returnToCard` locates the current card in the same conversation and calculates the offset from actual list dimensions, including `column-reverse` layouts. If the card is temporarily missing, the saved distance brings the list near the area Instagram needs to rebuild. Scrolling stays within the available range.

Swiper rechecks the position for up to 2.2 seconds to handle late list replacements or shifts. It stops on the first input, a conversation change, or a new session. Closing the viewer internally during a switch does not trigger this procedure.

`node tests/return.cjs` checks centering after X and Esc in normal and reversed lists, an empty area during preloading, and delayed container replacement. It also checks that the first manual wheel input overrides automatic restoration.

## Local diagnostics

With the viewer open, **F8** toggles the last 14 session events. Each line shows the event, elapsed milliseconds, indices and counts (`current/known/mounted/first/last`), card states (`previous, current, next`), geometry (`scrollTop/clientHeight/scrollHeight`), recognized row count, and loading indicators. Indices start at zero. The symbols `o`, `x`, `-`, and `?` mean usable, stale, absent, and usable without a key, respectively. The panel starts hidden and closes with the session.

Open **DevTools → Console**, enable **Verbose**, and filter for `[Swiper:Direct]`. Open a Reel from a conversation and reproduce the issue. `trace` logs numbers, booleans, and fixed event names locally. It excludes URLs, message IDs, accounts, text, and DOM nodes. Swiper does not send logs to a server.

| Field or event | Meaning |
|---|---|
| `known`, `mounted`, `index` | Known cards, cards found in the last scan, and current index. Loading older rows can increase the index |
| `pinned`, `viewer` | Whether Swiper detected repeated scroll resets and whether it has a viewer reference |
| `page` | The mounted window or known cards changed. Check `known` to see whether new media arrived |
| `reconciled`, `remount` | Replaced a stale segment or searched for the missing intermediate window in the active chat |
| `dismissed`, `verified`, `gap`, `missing` | Returned to chat, verified a neighbor, failed verification, or found no candidate |
| `handoff-ready`, `handoff-empty` | Preparation before the last card found an older item or finished without one |
| `found`, `stalled`, `deadline`, `cancelled` | Search outcome. `ms` gives the elapsed time |
| `edge-idle`, `edge-retry` | Search ended with the player open or switched to automatic recovery in the covered chat |
| `cooldown` | Recovery already attempted. `ms` gives the remaining wait |
| `restore`, `changed`, `unchanged` | Recovery start and gesture outcome. For the last two events, `ms` gives the total elapsed time |

A typical automatic recovery follows `swipe → deadline → edge-retry → dismissed → found → verified → changed`. If `known` grows and `index` changes without a `changed` event, older rows may have been prepended. A `deadline` alone does not establish that the chat history has ended.

## Video playback across tabs

`worker.js` serializes commands through a Promise chain. It queries tabs in regular windows and injects `player.js` into accessible frames on demand. The script finds videos even in open shadow roots, reports dimensions and playback state, and reconstructs the frame path. The worker stores the queue in `chrome.storage.session`, enters full screen, activates the tab, and sends commands along the frame chain. `expand` enlarges existing elements using popovers and temporary CSS rules. On exit, the worker restores window states and clears the session.

## Reproducing the tests

`node tests/continuity.cjs` uses synthetic data to test buttons with a Clip icon and profile link, delayed image URLs, insertions between known messages, and a missing intermediate window on the return trip. A manual Chrome test in a real conversation covered the first eight items and back, then the first 22 items. It did not check every format or intermediate message.

Install the dependencies in the [README](README.md) and run `node tests/retry.cjs` from the repository root. The test intercepts requests in a temporary Chromium profile. It checks navigation to the fifth and ninth Reels with normal and reversed lists and a placeholder lasting 2.05 seconds. It also simulates closed-dialog recovery, a persistent loading indicator, and the cooldown. It verifies that logs exclude fixture data. The live DOM may differ from the simulation.
