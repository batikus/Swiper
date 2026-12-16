// The queue lives only in this browser session. Serialize gestures and tab events
// so a second switch cannot race the cleanup of the previous video.
let pending = Promise.resolve();
function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

const session = async () => (await chrome.storage.session.get("show")).show;
const save = show => chrome.storage.session.set({ show });

function deadline(promise, ms = 2200) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Tab unavailable")), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

async function inspect(tab) {
  if (tab.discarded || tab.frozen || !/^(https?|file):/.test(tab.url || "")) return [];
  const frames = await deadline(chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    files: ["player.js"],
    injectImmediately: true
  }), 4000).catch(() => []);
  const docs = new Map(frames.filter(f => f.result).map(f => [f.result.path.join("/"), f]));
  const videos = [];
  for (const { result } of docs.values()) {
    if (!result.videos.length) continue;
    // The path uses the numeric indices of window.frames, even across origins.
    const chain = [];
    for (let depth = 0; depth <= result.path.length; depth++) {
      const frame = docs.get(result.path.slice(0, depth).join("/"));
      if (!frame?.documentId) break;
      const child = result.path[depth] ?? null;
      if (child !== null && !frame.result.visibleFrames.includes(child)) break;
      chain.push({ doc: frame.documentId, child });
    }
    if (chain.length !== result.path.length + 1) continue;
    for (const video of result.videos) {
      videos.push({
        ...video, chain, tab: tab.id, win: tab.windowId,
        site: new URL(tab.url).hostname.replace(/^www\./, "") || "Local file",
        title: video.label || tab.title?.slice(0, 160) || "Video"
      });
    }
  }
  return videos.sort((a, b) => Number(b.playing) - Number(a.playing) || b.area - a.area);
}

async function scan(windowId) {
  const current = windowId == null ? await chrome.windows.getCurrent() : await chrome.windows.get(windowId);
  const tabs = await chrome.tabs.query({ windowType: "normal" });
  const here = tabs.find(t => t.active && t.windowId === current.id);
  const items = (await Promise.all(tabs
    .filter(t => t.incognito === current.incognito)
    .sort((a,b) => Number(b.windowId === current.id) - Number(a.windowId === current.id)
      || a.windowId - b.windowId || a.index - b.index)
    .map(inspect))).flat();
  return { items, activeTab: here?.id };
}

function send(item, frame, message) {
  return deadline(chrome.tabs.sendMessage(item.tab, {
    ...message, id: item.id, child: frame.child
  }, { documentId: frame.doc }));
}

function leaf(item, action) {
  return send(item, item.chain.at(-1), { action });
}

async function hide(item, pause) {
  await Promise.allSettled(item.chain.map(frame => send(item, frame, { action: "hide", pause })));
}

async function prepare(item, index, count) {
  const results = await Promise.allSettled(item.chain.map(frame =>
    send(item, frame, { action: "show", index, count, title: item.title })));
  if (!results.every(r => r.status === "fulfilled" && r.value === true)) {
    await hide(item, false);
    throw new Error("Video no longer available");
  }
}

async function finish(show) {
  if (!show) return;
  await chrome.storage.session.remove("show");
  if (show.current) await hide(show.current, false);
  await Promise.allSettled(Object.entries(show.windows).map(async ([id, state]) => {
    const win = await chrome.windows.get(Number(id));
    if (win.state === "fullscreen" && state !== "fullscreen") {
      await chrome.windows.update(win.id, { state });
    }
  }));
}

async function activate(show, item, index) {
  const tab = await chrome.tabs.get(item.tab);
  if (tab.discarded || tab.frozen) throw new Error("Tab suspended");
  item.win = tab.windowId;
  await prepare(item, index, show.items.length);
  try {
    const win = await chrome.windows.get(tab.windowId);
    show.windows[win.id] ??= win.state;
    if (win.state !== "fullscreen") {
      await chrome.windows.update(win.id, { state: "fullscreen" });
    }
    if (!tab.active) await chrome.tabs.update(tab.id, { active: true });
    if (!win.focused) await chrome.windows.update(win.id, { focused: true });
    if (show.current && show.current.tab !== item.tab) {
      await hide(show.current, true);
    }
    show.current = item;
    show.index = index;
    show.changed = Date.now();
    await save(show);
    await leaf(item, "play");
  } catch (error) {
    await hide(item, false);
    throw error;
  }
}

async function move(show, step, start = false) {
  let i = start ? show.index : show.index + step;
  while (show.items.length) {
    i = (i + show.items.length) % show.items.length;
    const item = show.items[i];
    if (item.id === show.current?.id && show.items.length === 1 && !start) {
      if (await leaf(item, "only").catch(() => false)) {
        show.index = 0;
        await save(show);
        return;
      }
      break;
    }
    // Two videos can share a frame or have overlapping frame chains.
    if (show.current?.tab === item.tab) {
      await hide(show.current, true);
      show.current = null;
    }
    try {
      await activate(show, item, i);
      return;
    } catch {
      show.items.splice(i, 1);
      if (step < 0) i--;
    }
  }
  await finish(show);
  throw new Error("The videos are no longer available. Refresh the list.");
}

async function start(items, index) {
  if (!items?.[index]) throw new Error("Select a video.");
  await Promise.allSettled(items.filter(v => v.playing && v.id !== items[index].id)
    .map(v => leaf(v, "pause")));
  return move({ items, index, windows: {} }, 1, true);
}

async function handle(message, sender) {
  const show = await session();
  if (message.action === "fromPlayer" && sender.tab) {
    if (show) throw new Error("Swiper is already active");
    const { items } = await scan(sender.tab.windowId);
    const index = items.findIndex(v => v.tab === sender.tab.id &&
      v.chain.at(-1).doc === sender.documentId && v.requested);
    if (index < 0) throw new Error("Video unavailable");
    // Keep the site's fullscreen active throughout discovery. For tab changes
    // hand over to Chrome window fullscreen only once, on explicit activation.
    const tab = await chrome.tabs.get(sender.tab.id);
    if (!tab.active || !await leaf(items[index], "takeOver")) throw new Error("Exited full screen");
    return start(items, index);
  }
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (message.action === "scan") return show ? { running: true } : scan();
    if (message.action === "stop") return finish(show);
    if (message.action === "start" && !show) return start(message.items, message.index);
    return;
  }
  if (!show || sender.tab?.id !== show.current.tab || message.id !== show.current.id
    || !show.current.chain.some(f => f.doc === sender.documentId)) return;
  if (message.action === "stop") return finish(show);
  if (message.action === "next" || message.action === "prev") {
    if (message.wheel && Date.now() - show.changed < 380) return;
    return move(show, message.action === "next" ? 1 : -1);
  }
  if (message.action === "key") {
    return send(show.current, show.current.chain.at(-1), { action: "key", key: message.key });
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  enqueue(() => handle(message, sender)).then(
    value => respond(value ?? { ok: true }),
    error => respond({ error: error.message })
  );
  return true;
});

// Leave a normal browser window if the user changes tab or reloads the player.
function checkTab(tabId, windowId) {
  enqueue(async () => {
    const show = await session();
    if (!show) return;
    const { current } = show;
    if (windowId === undefined) {
      if (tabId === current.tab) await finish(show);
    } else if (current.win === windowId && current.tab !== tabId) {
      const tab = await chrome.tabs.get(current.tab).catch(() => null);
      if (!tab?.active) await finish(show);
    }
  });
}
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => checkTab(tabId, windowId));
chrome.tabs.onRemoved.addListener(tabId => checkTab(tabId));
chrome.tabs.onDetached.addListener(tabId => checkTab(tabId));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading" && !change.url) checkTab(tabId);
});
chrome.windows.onBoundsChanged.addListener(win => {
  if (win.state === "fullscreen") return;
  enqueue(async () => {
    const show = await session();
    if (show?.current.win !== win.id) return;
    const actual = await chrome.windows.get(win.id);
    if (actual.state === "normal" || actual.state === "maximized") await finish(show);
  });
});
