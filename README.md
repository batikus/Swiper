# Swiper 1.1.0 for Chrome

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

1. Open a photo or Reel from a conversation on Instagram Web. When Swiper detects the viewer, a counter and two arrows appear on the right.
2. **Scroll up** or press **↑** for older items. **Scroll down** or press **↓** for newer ones. Over the comments column the wheel scrolls only comments, even at the ends. Arrow keys still work there unless you are typing. You can also use ←, →, or a vertical swipe.
3. At the oldest loaded photo or Reel, press **↑** again. Swiper scrolls up to request older messages, crossing text-only sections until it finds media or the site stops loading. The counter updates as more items appear.
4. Click **Cancel** at the bottom center or press **Esc** to stop searching. The Reel keeps playing if the chat is available behind the viewer. **End of chat** briefly appears at the newest item. Search stops after four seconds for newer messages or 25 seconds for older ones.

Swiper keeps the previous frame visible while the next player loads. Newer Reels slide up and older ones slide down over 280 ms. Controls and comments stay in place. With reduced motion enabled, the switch is immediate. If no video frame appears within about four seconds, Swiper reveals Instagram’s controls so you can start playback. Temporary frames stay in memory only during the switch.

If navigation stalls, check the message next to **Swiper**. “Could not return to the chat” means Instagram did not restore the conversation. “Could not open this item” means the preview did not open the viewer. Try pressing the arrow again in either case.

Swiper uses Instagram’s own controls to switch items. A search may change the scroll position in the open conversation. Instagram’s usual view tracking applies. Detection depends on the web interface and the messages Instagram exposes. Some previews, disappearing media, and links that open in separate tabs may be unavailable.

## Data and permissions

Full-screen detection requires site access. The button or popup starts scanning for videos. During playback, Swiper keeps titles, domains, player references, and window state in `chrome.storage.session` and clears the queue on exit.

Direct keeps media references in tab memory during navigation. Swiper does not export your history, use private APIs, send data to external services, or require another account.

## Development tests

With Node.js and Playwright installed, run `npx playwright install chromium --no-shell` to install the full browser. From the project root, run `node tests/smoke.cjs`, `node tests/direct.cjs`, `node tests/transition.cjs`. Install `pngjs` for tests that inspect frames during transitions. Tests use temporary profiles. Direct tests intercept requests and simulate chats without a real Instagram account.
