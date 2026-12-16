# Swiper for Chrome

Browse Reels, photos, and posts in the order they were shared in an Instagram Direct conversation. Open any item from the chat, then use your mouse wheel or arrow keys to move through the conversation.

**[Download Swiper 1.3.3](https://github.com/batikus/Swiper/releases/download/v1.3.3/Swiper.zip)** · [Technical guide](ARCHITECTURE.md) · [Version history](https://github.com/batikus/Swiper/tags)

## Installation

1. Extract the ZIP to a permanent folder or clone the repository.
2. In Chrome 116 or later, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder containing `manifest.json`.
4. Refresh Instagram and open a conversation in Direct.

To update an existing copy, replace the `extension` folder in the same location and click **Reload** on Swiper in `chrome://extensions`. Refresh any open video pages to remove the old controls. Version 1.3.3 replaces local build 2.3.3 and disables switching between tabs.

## Direct controls

| Control | Action |
| --- | --- |
| Wheel up, ↑, or ← | Go to an older item |
| Wheel down, ↓, or → | Go to a newer item |
| Wheel over the comments | Scroll through comments only |
| Esc during a search | Cancel the search |
| X or Esc in the viewer | Return to the chat near the last item you viewed |
| F8 | Show or hide local diagnostics |

You can also click the arrows on the right side of the viewer or swipe vertically. Each carousel counts as one post. Use Instagram’s own controls to browse its slides.

Swiper looks ahead for up to 20 older Reels, then looks for another 10 after every 10 you reach. Photos keep their place in the sequence. If Instagram only provides previews, Swiper prepares those and any available links. A loading ring appears while switching items. You can reverse direction during a search.

When you close the viewer, Swiper tries to center the corresponding message. It stops adjusting the position as soon as you interact with the chat. Results depend on which messages Instagram makes available. Swiper may skip disappearing media, unrecognized previews, and links that open in another tab.

## Data and site access

The script loads on `instagram.com` and its `www` and `m` subdomains so it can detect when you enter Direct without reloading the page. Controls activate for media opened from a conversation. Swiper keeps the queue in tab memory and uses Instagram’s own controls. Instagram’s usual view tracking applies.

## Tests

With Node.js and npm installed, run the following commands from the project root.

```sh
npm install --no-save --package-lock=false playwright pngjs
npx playwright install chromium --no-shell
node tests/smoke.cjs
node tests/direct.cjs
```

Run any `tests/*.cjs` file individually with Node. The tests launch Chromium with temporary profiles and simulated pages. The `smoke` test checks that full-screen videos, including those in iframes, have no Swiper button and that the active tab stays the same. The [technical guide](ARCHITECTURE.md) covers pagination and message order tests.

## Version history

The initial commit history was reconstructed from local source snapshots. Commit dates reflect when the snapshots were recovered. Commit messages include the original version numbers. The `video-swiper-v1.0.0` tag identifies the Video Swiper prototype. Swiper uses `v1.x.y` tags for the former `2.x.y` local builds. Historical versions through 1.3.2 include experimental tab switching and require access to more sites.
