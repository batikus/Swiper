# Video Swiper for Chrome

Switch videos with the mouse wheel, arrow keys, or a vertical swipe. Chrome stays in full screen while you move between tabs.

## Installation

1. Extract `Video-Swiper.zip` to a permanent folder or use the project directory.
2. Open `chrome://extensions` in Chrome 116 or later and turn on **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`.
4. You can pin Video Swiper to the toolbar from the Chrome extensions menu.

## Playback

Open the pages containing the videos and click the Video Swiper icon. The popup selects the first video in the active tab when available. Choose a different video from the list if you like, then click **Start in full screen**.

The scan covers tabs in regular windows, starting with the current window. Within a tab, playing videos come first, followed by larger videos. The list wraps around after the last video and stays fixed throughout the session. To include new tabs, press Esc and reopen the popup.

| Control | Action |
| --- | --- |
| Wheel down, ↓, Page Down, or swipe up on the touchscreen | Next video |
| Wheel up, ↑, Page Up, or swipe down on the touchscreen | Previous video |
| Space or click the center | Play or pause |
| ← and → | Seek backward or forward five seconds, if available |
| M | Mute or unmute |
| Esc or × | Exit and restore the windows |

Swiper pauses other playing videos it finds at startup and pauses each video as you leave it. When you exit, the current video keeps its playback state and the others stay paused.

## Missing videos

- Start playback on the site and click **Refresh list** in the popup. If Chrome blocks autoplay, click the video.
- Allow the extension to access the site and any embedded player domain. For local files, enable **Allow access to file URLs** in the extension details.
- The scan looks for visible HTML `video` elements that have loaded or have a source. It may miss suspended tabs, internal Chrome pages, hidden frames, and certain custom or protected players. Visible previews may appear in the list.
- Use the Video Swiper controls to switch videos. Switching tabs manually ends the session.

## Data and permissions

Video Swiper needs site access to find videos in open tabs and embedded frames. Scanning starts when you open the popup or refresh the list. The extension stores titles, domains, tab references, and window state temporarily in `chrome.storage.session` and clears the queue on exit. It does not download videos, send data to a server, or require an account.

## Development tests

With Node.js and Playwright installed, run `npx playwright install chromium --no-shell` from the project root, then `node tests/smoke.cjs`. The test uses a temporary profile, simulated pages, canvas streams, and a synthetic 30-second WebM clip.
