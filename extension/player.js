// Injected on demand in the isolated world. Repeated scans reuse one listener.
(() => {
  const instance = "__swiperScan";
  if (globalThis[instance]) return globalThis[instance]();

  const ids = new WeakMap();
  const videos = new Map();
  let active;
  const randomId = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

  function findElements(selector) {
    const result = [];
    function collect(root) {
      result.push(...root.querySelectorAll(selector));
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) collect(element.shadowRoot);
      }
    }
    collect(document);
    return result;
  }

  function scan() {
    const path = [];
    for (let frame = window; frame !== top; frame = frame.parent) {
      const parent = frame.parent;
      let index = 0;
      while (index < parent.length && parent[index] !== frame) index++;
      if (index === parent.length) return null;
      path.unshift(index);
    }
    const found = [], visibleFrames = [];
    if (window.length) {
      for (const element of findElements("iframe,frame")) {
        const { width, height } = element.getBoundingClientRect();
        if (width < 2 || height < 2 || !element.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
        for (let i = 0; i < window.length; i++) {
          if (element.contentWindow === window[i]) {
            visibleFrames.push(i);
            break;
          }
        }
      }
    }
    videos.clear();
    for (const video of findElements("video")) {
      const { width, height } = video.getBoundingClientRect();
      if (video.error || video.hidden || width < 2 || height < 2 ||
        !video.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
      if (!video.currentSrc && !video.src && !video.srcObject && !video.querySelector("source[src]")) continue;
      if (video.readyState >= 1 && !video.videoWidth) continue;
      if (!ids.has(video)) ids.set(video, randomId());
      const id = ids.get(video);
      videos.set(id, new WeakRef(video));
      found.push({
        id, requested: video === globalThis.__swiperStartVideo,
        area: Math.round(width * height), playing: !video.paused && !video.ended,
        duration: Number.isFinite(video.duration) ? Math.round(video.duration) : null,
        label: (video.getAttribute("aria-label") || video.title || "").trim().slice(0, 160)
      });
    }
    return { path, videos: found, visibleFrames };
  }

  // Put the actual element in the browser's top layer. Reparenting an iframe
  // would reload it, and copying a blob URL would break MediaSource players.
  function expand(element) {
    const previous = element.getAttribute("popover");
    const open = element.matches(":popover-open");
    const styles = {
      position: "fixed", inset: "0", margin: "0", padding: "0", border: "0",
      width: "100vw", height: "100vh", "max-width": "none", "max-height": "none",
      "min-width": "0", "min-height": "0", "box-sizing": "border-box",
      transform: "none", translate: "none", scale: "none", rotate: "none",
      "object-fit": "contain", "object-position": "center", "border-radius": "0",
      background: "black", opacity: "1", visibility: "visible", display: "block",
      "pointer-events": "auto", transition: "none", animation: "none", "clip-path": "none"
    };
    // Keep site-managed inline sizes intact, including updates from resize handlers.
    const root = element.getRootNode();
    const attr = "data-vs-" + randomId();
    const sheet = new CSSStyleSheet();
    const declarations = Object.entries(styles).map(([k,v]) => k + ":" + v + "!important").join(";");
    sheet.replaceSync(`[${attr}]:popover-open { ${declarations} }`);
    function restore() {
      if (!open && element.matches(":popover-open")) element.hidePopover();
      if (previous === null) element.removeAttribute("popover");
      else element.setAttribute("popover", previous);
      element.removeAttribute(attr);
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(s => s !== sheet);
    }
    try {
      if (!open) {
        element.setAttribute("popover", "manual");
        element.showPopover();
      }
      element.setAttribute(attr, "");
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      if (!element.matches(":popover-open") || !element.getClientRects().length) throw new Error("Popover unavailable");
      return restore;
    } catch (error) {
      restore();
      throw error;
    }
  }

  const clock = seconds => {
    const n = Math.floor(seconds || 0);
    return (n >= 3600 ? Math.floor(n / 3600) + ":" : "") +
      [Math.floor(n / 60) % 60, n % 60].map(k => String(k).padStart(2, "0")).join(":");
  };

  function controls(state, message, listen) {
    const video = state.video;
    const host = document.createElement("div");
    host.setAttribute("popover", "manual");
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;display:block!important;pointer-events:auto!important;color-scheme:dark!important;";
    const root = host.attachShadow({ mode: "closed" });
    const icons = {
      prev: "M5 15l7-7 7 7", next: "M5 9l7 7 7-7", stop: "M6 6l12 12M6 18L18 6",
      play: "M7 4v16l13-8Z", pause: "M8 5v14M16 5v14",
      sound: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8M19 5q7 7 0 14",
      muted: "M3 9h4l5-5v16l-5-5H3z M16 9l6 6M16 15l6-6"
    };
    const icon = key => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
    const button = (key, label) => `<button id="${key}" aria-label="${label}" title="${label}">${icon(key)}</button>`;
    root.innerHTML = `<style>
      *{box-sizing:border-box}
      section{position:absolute;inset:0;color:white;font:500 15px/1.35 system-ui,sans-serif;
        user-select:none;touch-action:none;direction:ltr}
      header,footer,aside,button{display:flex;align-items:center;gap:14px}
      header,footer,aside{position:absolute;transition:opacity .2s}
      header,footer{left:0;right:0;padding:24px 3vw}
      header{top:0;background:linear-gradient(#000c,transparent)}
      footer{bottom:0;background:linear-gradient(transparent,#000d)}
      aside{top:50%;right:3vw;transform:translateY(-50%);flex-direction:column}
      strong{background:#50efc3;color:#0c1c23;padding:5px 12px;border-radius:20px;white-space:nowrap;font-size:14px}
      span{white-space:nowrap;font-variant-numeric:tabular-nums}
      b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
      button{width:46px;height:46px;flex:none;justify-content:center;cursor:pointer;border:1px solid #fff3;
        color:white;background:#10171ecc;border-radius:50%;backdrop-filter:blur(10px)}
      button:hover,button:focus-visible{background:#50efc3;color:#0c1c23}
      svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
      input{accent-color:#50efc3;flex:1;min-width:40px;cursor:pointer}
      .idle{cursor:none}
      .idle header,.idle footer,.idle aside{opacity:0;pointer-events:none}
      output{position:absolute;bottom:15%;left:50%;transform:translateX(-50%);padding:10px 18px;
        border-radius:20px;background:#0c121be6;text-align:center;pointer-events:none}
      output:empty{display:none}
      @media(max-width:480px){header,footer{gap:7px;padding:12px}button{width:38px;height:38px}span{font-size:12px}}
    </style>
    <section>
      <header><strong></strong><b></b>${button("stop","Exit (Esc)")}</header>
      <aside>${button("prev","Previous (↑)")}${button("next","Next (↓)")}</aside>
      <output></output>
      <footer>${button("play","Play or pause (Space)")}
        <input type="range" min="0" max="1000" value="0" aria-label="Playback position">
        <span></span>${button("sound","Mute or unmute (M)")}
      </footer>
    </section>`;
    const el = selector => root.querySelector(selector);
    const panel = el("section");
    const slider = el("input");
    el("b").textContent = message.title;
    state.counter = el("strong");
    state.counter.textContent = (message.index + 1) + " / " + message.count;
    document.documentElement.append(host);
    state.host = host;
    host.showPopover();
    let idle, notice;
    state.cleanup = () => { clearTimeout(idle); clearTimeout(notice); };
    const reveal = () => {
      panel.classList.remove("idle");
      clearTimeout(idle);
      if (!video.paused) idle = setTimeout(() => panel.classList.add("idle"), 2200);
    };
    state.note = text => {
      el("output").textContent = text;
      clearTimeout(notice);
      notice = setTimeout(() => el("output").textContent = "", 2400);
      reveal();
    };
    function progress() {
      const finite = Number.isFinite(video.duration) && video.duration > 0;
      slider.disabled = !finite;
      if (!slider.matches(":active")) slider.value = finite ? 1000 * video.currentTime / video.duration : 0;
      el("span").textContent = video.duration === Infinity ? "Live" :
        clock(video.currentTime) + " / " + clock(finite ? video.duration : 0);
    }
    function refresh() {
      el("#play").innerHTML = icon(video.paused ? "play" : "pause");
      el("#sound").innerHTML = icon(video.muted || !video.volume ? "muted" : "sound");
      reveal();
    }
    listen(slider, "input", () => { video.currentTime = slider.value / 1000 * video.duration; });
    for (const event of ["play", "pause", "volumechange"]) listen(video, event, refresh);
    for (const event of ["timeupdate", "durationchange"]) listen(video, event, progress);
    listen(panel, "pointermove", reveal);
    listen(panel, "focusin", reveal);
    listen(panel, "click", event => {
      event.stopPropagation();
      const button = event.target.closest("button");
      if (button && ["prev","next","stop"].includes(button.id)) return state.request(button.id);
      if (button?.id === "sound") return state.key("m");
      if (button?.id === "play" || event.target === panel) state.key(" ");
    });
    let y;
    listen(panel, "touchstart", e => {
      y = e.touches.length === 1 && e.target === panel ? e.touches[0].clientY : undefined;
    });
    listen(panel, "touchend", e => {
      const delta = y - e.changedTouches[0].clientY;
      if (Math.abs(delta) > 55) {
        e.preventDefault();
        state.request(delta > 0 ? "next" : "prev");
      }
      y = undefined;
    }, { passive: false });
    state.play = () => video.play().catch(() => {
      if (active === state) state.note("Click to play the video");
    });
    state.key = key => {
      if (key === " ") video.paused ? state.play() : video.pause();
      if (key === "m") {
        video.muted = !video.muted;
        if (!video.volume) { video.volume = 1; video.muted = false; }
      }
      if ((key === "ArrowLeft" || key === "ArrowRight") && Number.isFinite(video.duration)) {
        video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (key === "ArrowRight" ? 5 : -5)));
      }
      reveal();
    };
    refresh();
    progress();
    if (message.count > 1) state.note("Use the mouse wheel or ↑ ↓ to switch videos");
  }

  function hide(pause) {
    const state = active;
    if (!state) return;
    active = null;
    state.abort.abort();
    state.cleanup?.();
    if (pause) state.video?.pause();
    state.host?.remove();
    state.restore?.();
    if (state.video && state.hadControls) state.video.controls = true;
    if (state.focus?.isConnected) state.focus.focus({ preventScroll: true });
  }

  function show(message) {
    const { id, child } = message;
    const target = child === null ? videos.get(id)?.deref() :
      findElements("iframe,frame").find(f => f.contentWindow && f.contentWindow === window[child]);
    if (!target?.isConnected) return false;
    globalThis.__swiperStopDirect?.();
    hide(true);
    const state = active = { id, abort: new AbortController(), focus: document.activeElement };
    const listen = (element, event, fn, options) =>
      element.addEventListener(event, fn, { ...options, signal: state.abort.signal });
    state.request = (action, data = {}) => {
      chrome.runtime.sendMessage({ action, id, ...data }).catch(() => {
        if (active === state) hide(false);
      });
    };
    try {
      state.restore = expand(target);
      if (child === null) {
        state.video = target;
        state.hadControls = target.controls;
        target.controls = false;
        controls(state, message, listen);
      }
      const actions = { Escape: "stop", ArrowUp: "prev", ArrowDown: "next", PageUp: "prev", PageDown: "next" };
      listen(window, "keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key === "M" ? "m" : e.key;
        const action = actions[key];
        if (!action && ![" ", "m", "ArrowRight", "ArrowLeft"].includes(key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat && key !== "ArrowLeft" && key !== "ArrowRight") return;
        if (action) state.request(action);
        else if (state.key) state.key(key);
        else state.request("key", { key });
      }, { capture: true });
      let distance = 0, last = 0;
      listen(window, "wheel", e => {
        if (e.ctrlKey || !e.deltaY) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const now = performance.now();
        if (now - last > 180 || Math.sign(distance) !== Math.sign(e.deltaY)) distance = 0;
        last = now;
        distance += e.deltaY * (e.deltaMode ? 40 : 1);
        if (Math.abs(distance) >= 38) {
          state.request(distance > 0 ? "next" : "prev", { wheel: true });
          distance = 0;
        }
      }, { capture: true, passive: false });
      listen(window, "pagehide", () => { state.request("stop"); hide(false); });
      listen(target, "toggle", () => {
        if (!target.matches(":popover-open")) state.request("stop");
      });
      return true;
    } catch {
      hide(false);
      return false;
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.action === "takeOver") {
      const selected = videos.get(message.id)?.deref();
      if (!document.fullscreenElement || !selected || selected !== globalThis.__swiperStartVideo) return respond(false);
      document.exitFullscreen().then(() => respond(true), () => respond(false));
      return true;
    }
    if (message.action === "show") return respond(show(message));
    if (message.action === "pause") {
      videos.get(message.id)?.deref()?.pause();
      return respond(true);
    }
    if (message.id !== active?.id) return respond(false);
    if (message.action === "hide") hide(message.pause);
    if (message.action === "play") active.play?.();
    if (message.action === "key") active.key?.(message.key);
    if (message.action === "only") {
      if (!active.video?.isConnected) return respond(false);
      active.counter.textContent = "1 / 1";
      active.note("Only one video available");
    }
    respond(true);
  });

  globalThis[instance] = scan;
  return scan();
})();
