# Swiper 1.3.2 for Chrome

Swiper lets you switch between full-screen videos in open tabs and browse photos and Reels in order in an Instagram conversation.

## Upgrading from Video Swiper

If you loaded the extension from this project, open `chrome://extensions` and click **Reload** on Video Swiper. The name changes to **Swiper**. Refresh any open video and Instagram pages to enable the new controls.

If you extracted a previous ZIP elsewhere, replace the files in the original `extension` folder before clicking **Reload**. Keep only one copy active.

## First installation

1. Extract `Swiper.zip` to a permanent folder or use the project directory.
2. In Chrome 116 or later, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`.
4. Refresh any open pages. You can pin Swiper to the toolbar.

## Videos across tabs

Enter full screen using the video player. Move the pointer and click **Swiper** in or just above the controls at the bottom right. Swiper starts with the current video and uses Chrome’s full-screen window to switch tabs. You may briefly see the page during the first switch. F11 alone does not activate the button.

You can also choose a starting video in the extension popup and click **Start in full screen**. Swiper pauses other playing videos it finds and pauses each video as you leave it. The list wraps around after the last video. Exit and restart to include new tabs.

| Control | Action |
| --- | --- |
| Wheel down, ↓, Page Down, or swipe up | Next |
| Wheel up, ↑, Page Up, or swipe down | Previous |
| Space or click the center | Play or pause |
| ← and → | Seek backward or forward five seconds |
| M | Mute or unmute |
| Esc or × | Exit Swiper and restore the windows |

The scan looks for visible HTML videos in regular windows and may include previews. Some protected or custom players, suspended tabs, and internal browser pages may be inaccessible. Check access to the site and any embedded player domain. For local files, enable **Allow access to file URLs** in the extension details.

## Instagram Direct

When you close the viewer with **X** or **Esc**, Swiper tries to center the last item you viewed. It briefly rechecks the position if Instagram rebuilds messages. Interacting with the chat stops the adjustment. During a search, the first Esc cancels the search.

1. Open a Reel, photo, or photo post from an Instagram Web conversation. Two arrows appear on the right when Swiper detects the viewer. Chats with only photos work too. Each carousel counts as one post. Use Instagram’s controls to browse its slides.
2. **Scroll up** or press **↑** for older items. **Scroll down** or press **↓** for newer ones. Over the comments column the wheel scrolls only comments, even at the ends. Arrow keys still work there unless you are typing. You can also use ←, →, or a vertical swipe.
3. Swiper scrolls the conversation in the background to prepare up to **20 older Reels**, then looks for another 10 after every 10 you reach. Photos keep their place. If only previews are available, Swiper prepares images and post links. When the video itself is available, Swiper asks Chrome to preload it. The amount downloaded depends on Instagram and Chrome.
4. Swiper covers the chat with a dark background while the viewer is open. A loading ring appears between the arrows during a switch. Press **Esc** to cancel a search or reverse direction with the wheel or arrow keys to go back.
5. Swiper watches for changes even when Instagram replaces previews without changing the chat height. Before opening the last known preview, it may wait up to 3.2 seconds for the next page. If loading stalls, it briefly scrolls down and back up. It rechecks message order before switching.
6. Swiper requests more messages as it switches to the last preview. When you see **Scroll up again to search the chat**, press **↑** or scroll up again. Swiper can retry behind the transition for up to three seconds. If it finds nothing, it tries to restore the Reel and playback position, then waits eight seconds before repeating the same recovery. New previews remain accessible during the wait.

Swiper keeps the previous frame visible while the next player loads. Newer Reels slide up and older ones slide down over 280 ms. Controls and comments stay in place. With reduced motion enabled, the switch is immediate. If no video frame appears within about four seconds, Swiper reveals Instagram’s controls so you can start playback. Temporary frames stay in memory only during the switch.

“Could not return to the chat” means Instagram did not restore the conversation. “Could not open this item” means the preview did not open the viewer. Try pressing the arrow again in either case.

Swiper uses Instagram’s own controls to switch items. A search may change the scroll position in the open conversation. Instagram’s usual view tracking applies. Detection depends on the web interface and the messages Instagram exposes. Some previews, disappearing media, and links that open in separate tabs may be unavailable.

## Data and permissions

Full-screen detection requires site access. The button or popup starts scanning for videos. During playback, Swiper keeps titles, domains, player references, and window state in `chrome.storage.session` and clears the queue on exit.

Direct keeps media references in tab memory during navigation. Swiper does not export your history, use private APIs, send data to external services, or require another account.

## Development tests

Run `node tests/return.cjs` to check the return position after a swipe and when closing the viewer while older messages load.

The [technical guide](ARCHITECTURE.md) covers both modes, virtualized messages, and local logs. With a Reel open from Direct, press **F8** to toggle session diagnostics. In the DevTools Console, enable **Verbose** and filter for `[Swiper:Direct]`. Run `node tests/continuity.cjs` to simulate preview replacement and `node tests/retry.cjs` for slow pagination.

With Node.js and Playwright installed, run `npx playwright install chromium --no-shell` to install the full browser. From the project root, run `node tests/smoke.cjs`, `node tests/direct.cjs`, `node tests/preload.cjs`, `node tests/mixed.cjs`, `node tests/paging.cjs`, `node tests/continuity.cjs`, `node tests/fifth.cjs`, `node tests/transition.cjs`, `node tests/wheel.cjs`. Install `pngjs` for tests that inspect frames during transitions. Tests use temporary profiles. Direct tests intercept requests and simulate chats without a real Instagram account.
