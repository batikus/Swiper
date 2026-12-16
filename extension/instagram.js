// Stay in the current Direct conversation. Instagram handles both the viewer
// and pagination. All references are local to this tab and discarded on exit.
(() => {
  const thread = (path = location.pathname) => path.match(/^\/direct\/t\/[^/]+/)?.[0];
  // The card, the overlay and the link on its timestamp can use different
  // routes for a single post. Compare the shortcode, preserving its case.
  const permalink = /^\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)\/?$/;
  const code = path => path.match(permalink)?.[1];
  const dialog = '[role="dialog"],[aria-modal="true"],dialog[open]';
  const region = '[role="log"],[role="grid"],[role="feed"],[role="list"]';
  const exclude = 'nav,header,aside,[role="navigation"],[role="banner"],[contenteditable="true"]';
  const button = 'button,[role="button"],[role="link"],a[href]';
  const messageRow = '[aria-roledescription="message" i],[aria-roledescription="messaggio" i],[data-message-id],[data-item-id]';
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el?.isConnected && el.getClientRects().length &&
    el.checkVisibility({checkVisibilityCSS:true});
  let session;
  // Capture before the site's own shortcuts, but only handle keys when a
  // Direct media viewer has actually been recognized.
  window.addEventListener("keydown", event => session?.onKey?.(event), true);

  function scopeFor(node) {
    const main = node.closest('main,[role="main"]') || document.body;
    let group;
    for (let p = node.parentElement; p; p = p.parentElement) {
      if (p.matches(region)) group = p;
      if (p.clientHeight > 120 && /auto|scroll/.test(getComputedStyle(p).overflowY) &&
          (p.scrollHeight > p.clientHeight || group)) {
        return { list: group || p, scroll: p };
      }
      if (p === main) break;
    }
    return { list: group || main, scroll: document.scrollingElement };
  }

  function identify(element, list) {
    if (!visible(element) || element.closest(exclude)) return;
    const link = element.closest("a[href]");
    if (link && (link.origin !== location.origin || !permalink.test(link.pathname) ||
        link.target && link.target !== "_self")) return;
    const action = link || element.closest(button) || element;
    if (!list.contains(action) || action === list || action.matches('[aria-disabled="true"],[disabled]')) return;
    const box = element.getBoundingClientRect();
    const label = [element.alt, element.getAttribute("aria-label"), action.getAttribute("aria-label")].join(" ");
    if (/profile picture|foto (?:del|di) profilo|avatar|sticker|adesivo|emoji|view once|una sola volta|riproduci di nuovo|replay photo|disappearing/i.test(label)) return;
    if (!link && (Math.min(box.width,box.height) < 60 || Math.max(box.width,box.height) < 92)) return;
    const row = element.closest(messageRow);
    // Shared posts often expose only a large author/caption button. Never
    // treat the small message actions or a voice note as a media card.
    const card = row && action === element && action.matches('button,[role="button"]') &&
      box.width >= 120 && box.height >= 100 && row.querySelector('a[href]') &&
      !row.querySelector('audio,[role="slider"]') && !action.closest('[aria-label="Message actions" i]') &&
      !/reazion|reaction|rispondi|reply|opzioni|options|invia|send|inoltra|forward|elimina|delete/i.test(label);
    if (!link && !card && !element.matches("video,img") && !/reel|photo|foto|immagine|video|collage/i.test(label) &&
        !(action.matches(button) && element.style.backgroundImage)) return;
    if (action.matches('button[type="submit"],[aria-pressed]') || action.closest("form")) return;
    const id = row?.dataset.messageId || row?.dataset.itemId || "";
    const thumb = card && element.querySelector("img,video");
    const src = element.currentSrc || element.src || element.poster || thumb?.currentSrc || thumb?.src;
    const key = (link && code(link.pathname)) || id || (src && new URL(src, location.href).pathname) ||
      element.style.backgroundImage || (card && (element.textContent.trim() || label.trim()));
    return { element, action, key: key && id + "|" + key, top:box.top, left:box.left };
  }

  function collect(list) {
    const seen = new Map();
    for (const el of list.querySelectorAll('img,video,a[href*="/reel/"],a[href*="/reels/"],a[href*="/p/"],[role="button"],button,[role="img"],div[style*="background-image"]')) {
      const item = identify(el, list);
      if (!item || seen.has(item.action)) continue;
      seen.set(item.action, item);
    }
    // Some Direct lists use flex-direction:column-reverse.
    return [...seen.values()].sort((a,b) => a.top - b.top || a.left - b.left);
  }

  function closer(root, ignore) {
    for (const el of root.querySelectorAll('[aria-label],[title]')) {
      const name = el.getAttribute("aria-label") || el.getAttribute("title") || "";
      if (!/^(close|chiudi|dismiss|cerrar|fermer|schließen|fechar|chiudi finestra)$/i.test(name.trim())) continue;
      const btn = el.closest('button,[role="button"]');
      if (btn && !ignore?.has(btn) && visible(btn)) return btn;
    }
  }

  function viewer(s) {
    // Match a new lightbox, not the chat panel or an unrelated menu.
    const panels = [...document.querySelectorAll(dialog)].reverse();
    for (const panel of panels) {
      if (s.existing.has(panel) || !visible(panel) || panel.contains(s.list)) continue;
      if (panel.querySelector("img,video,article")) return panel;
    }
    const close = closer(document, s.existing);
    if (close && !s.existing.has(close)) {
      for (let p = close.parentElement; p && p !== document.body && !p.contains(s.list); p = p.parentElement) {
        if (p.querySelector("img,video") && visible(p)) return p;
      }
    }
    if (permalink.test(location.pathname) && navigation.currentEntry?.index === s.historyIndex + 1) {
      return document.querySelector('main article,[role="main"] video,main video');
    }
  }

  function valid(s) {
    return session === s && (thread() === s.thread || (!thread() && permalink.test(location.pathname)) ||
      (s.busy && /^\/direct\/(?:inbox\/?)?$/.test(location.pathname)));
  }

  async function waitFor(s, test, timeout = 3500) {
    const end = performance.now() + timeout;
    while (valid(s)) {
      const result = test();
      if (result) return result;
      if (performance.now() >= end) break;
      await delay(65);
    }
  }

  function closeSession(s) {
    if (!s || session !== s) return;
    session = null;
    clearInterval(s.monitor);
    s.releaseView?.();
    s.events.abort();
    s.host?.remove();
    delete globalThis.__swiperStopDirect;
  }

  // Reconnect nodes after a virtual list is re-rendered. Prefer identity to
  // URLs, since people sometimes share the same Reel more than once.
  function merge(s, batch, direction) {
    const known = s.items;
    const used = new Set();
    const matches = batch.map(item => {
      const old = known.find(k => !used.has(k) && k.action === item.action && k.key === item.key);
      if (old) used.add(old);
      return old;
    });
    batch.forEach((v,i) => {
      if (matches[i] || !v.key) return;
      const old = known.find(k => !used.has(k) && k.key === v.key && !k.action.isConnected);
      if (old) { matches[i] = old; used.add(old); }
    });
    batch.forEach((v,i) => { if (matches[i]) Object.assign(matches[i], v); });
    const first = matches.findIndex(Boolean);
    const last = matches.findLastIndex(Boolean);
    if (first < 0) {
      if (direction < 0) known.unshift(...batch);
      if (direction > 0) known.push(...batch);
    } else {
      if (matches[first] === known[0]) known.unshift(...batch.slice(0, first));
      if (matches[last] === known.at(-1)) known.push(...batch.slice(last + 1));
    }
  }

  function reconnect(s) {
    if (s.list.isConnected && s.scroll.isConnected) return true;
    const main = document.querySelector('main,[role="main"]') || document.body;
    const anchor = collect(main).find(v => v.key && s.items.some(old => old.key === v.key));
    if (!anchor) return false;
    Object.assign(s, scopeFor(anchor.element));
    return true;
  }

  function usable(s, item) {
    if (!item || !item.element.isConnected || !s.list.contains(item.element)) return false;
    const now = identify(item.element, s.list);
    return now && now.action === item.action && now.key === item.key;
  }

  // Step through the scroll container instead of jumping to a single edge.
  // Wait there for Instagram's lazy loader, including pages of text only.
  async function seek(s, direction) {
    let advanced = false;
    while (valid(s) && thread() === s.thread) {
      if (!reconnect(s)) break;
      merge(s, collect(s.list), advanced ? direction : 0);
      const target = s.items[s.items.indexOf(s.current) + direction];
      if (usable(s, target)) return target;
      const scroller = s.scroll;
      const start = scroller.scrollTop, height = scroller.scrollHeight;
      const edge = direction < 0 ? s.list.firstElementChild : s.list.lastElementChild;
      const delta = Math.max(180, Math.floor(scroller.clientHeight * .8));
      scroller.scrollBy({top:direction * delta, behavior:"instant"});
      advanced = true;
      if (Math.abs(scroller.scrollTop - start) > 1) {
        await delay(125);
        continue;
      }
      // Some loaders need a new intersection if the first message was
      // already on screen before the viewer opened.
      scroller.scrollBy({top:-direction * 54, behavior:"instant"});
      await delay(70);
      if (!valid(s) || thread() !== s.thread) return;
      scroller.scrollBy({top:direction * 54, behavior:"instant"});
      const progress = () => {
        if (thread() !== s.thread || !scroller.isConnected || scroller.scrollHeight !== height ||
          Math.abs(scroller.scrollTop - start) > 2 || (edge && !edge.isConnected)) return true;
        merge(s, collect(s.list), direction);
        return usable(s, s.items[s.items.indexOf(s.current)+direction]);
      };
      let changed = await waitFor(s, progress, 3800);
      if (!changed && valid(s) && [...scroller.querySelectorAll('[role="progressbar"],[aria-busy="true"]')].some(visible)) {
        changed = await waitFor(s, progress, 12000);
      }
      if (!changed) break;
      await delay(120);
    }
  }

  async function dismiss(s) {
    const ready = () => thread() === s.thread && !visible(s.panel) && reconnect(s) && visible(s.scroll);
    if (ready()) return true;
    if (!visible(s.panel)) s.panel = viewer(s) || s.panel;
    const btn = closer(s.panel, s.existing) || closer(document, s.existing);
    if (btn && typeof btn.click === "function") {
      btn.click();
      if (await waitFor(s, ready, 650)) return true;
    }
    if (!valid(s)) return false;
    // A close icon may be inert. Go back only when the immediately preceding
    // entry is this same conversation in this document.
    if (visible(s.panel) && permalink.test(location.pathname) &&
        navigation.currentEntry?.index === s.historyIndex + 1 &&
        navigation.entries().some(e => e.sameDocument && e.index === s.historyIndex && e.url === s.url)) {
      history.back();
    } else if (visible(s.panel)) {
      s.panel.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",code:"Escape",bubbles:true}));
    }
    return waitFor(s, ready, 5500);
  }

  async function openItem(s, item) {
    if (!valid(s) || thread() !== s.thread || !usable(s,item)) return;
    const box = item.element.getBoundingClientRect();
    const bounds = s.scroll.getBoundingClientRect();
    if (box.top < Math.max(0,bounds.top) || box.bottom > Math.min(innerHeight,bounds.bottom)) {
      item.element.scrollIntoView({block:"nearest",behavior:"instant"});
      await delay(60);
    }
    if (!valid(s) || thread() !== s.thread || !usable(s,item)) return;
    s.historyIndex = navigation.currentEntry?.index;
    s.url = location.href;
    // Allow Instagram's in-page handler, never follow an unhandled link to
    // another document or a new tab.
    const prevent = e => { if (e.target.closest?.("a[href]")) e.preventDefault(); };
    window.addEventListener("click",prevent);
    const trigger = typeof item.action.click === "function" ? item.action : item.element;
    try { trigger.click(); } finally { window.removeEventListener("click",prevent); }
    const panel = await waitFor(s, () => viewer(s), 5500);
    if (panel) {
      s.current = item;
      s.panel = panel;
      await waitForMedia(s);
      return true;
    }
  }

  function mainMedia(panel) {
    if (!panel) return;
    const candidates = panel.matches("video,img") ? [panel] : panel.querySelectorAll("video,img");
    let best, area = 0;
    for (const el of candidates) {
      if (!visible(el) || el.closest('header,a[href*="/c/"]')) continue;
      const box = el.getBoundingClientRect();
      const w = Math.min(innerWidth, box.right) - Math.max(0, box.left);
      const h = Math.min(innerHeight, box.bottom) - Math.max(0, box.top);
      if (w >= 100 && h >= 90 && w*h > area) { best = el; area = w*h; }
    }
    return best;
  }

  async function waitForMedia(s) {
    // The dialog shell, avatars and poster often appear before the player.
    // Release on error or timeout too, so native retry/play stays accessible.
    const media = await waitFor(s, () => {
      if (!visible(s.panel)) s.panel = viewer(s) || s.panel;
      const el = mainMedia(s.panel);
      if (!el) return;
      const ready = el.matches("video") ? el.readyState >= 2 && el.videoWidth : el.complete && el.naturalWidth;
      if (ready || el.error) return el;
    }, 4200);
    if (!media || !valid(s)) return;
    if (media.matches("img")) await Promise.race([media.decode().catch(() => {}), delay(180)]);
    await Promise.race([new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))), delay(120)]);
  }

  // Keep the entire outgoing view (including the comments column) above the
  // live page. Let Chrome continue layout, scrolling and video decoding below
  // it, without blocking the browser's rendering loop in an async callback.
  async function holdView(s) {
    const media = mainMedia(s.panel);
    const canvas = s.preview;
    if (media && !media.mediaKeys) {
      const rect = media.getBoundingClientRect();
      const style = getComputedStyle(media);
      const w = media.videoWidth || media.naturalWidth || 0;
      const h = media.videoHeight || media.naturalHeight || 0;
      const scale = Math.min(1, 1920 / Math.max(1,w,h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      Object.assign(canvas.style, {left:rect.left+"px", top:rect.top+"px", width:rect.width+"px",
        height:rect.height+"px", objectFit:style.objectFit, objectPosition:style.objectPosition});
      // Local fallback only. Never read or export canvas pixels.
      try { canvas.getContext("2d").drawImage(media,0,0,canvas.width,canvas.height); } catch {}
    }
    let transition, sheet, fade;
    s.releaseView = () => {
      transition?.skipTransition();
      if (sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet);
      canvas.width = canvas.height = 0;
      s.releaseView = null;
    };
    if (!document.startViewTransition || !s.panel || document.hidden) return;
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        :root { view-transition-name:root!important }
        :root * { view-transition-name:none!important }
        ::view-transition { pointer-events:none }
        ::view-transition-group(root),::view-transition-new(root) { animation:none; mix-blend-mode:normal }
        ::view-transition-old(root) { z-index:2; mix-blend-mode:normal;
          animation:swiperCrossfade 110ms ease-out both paused, swiperProgress 150ms 1s forwards }
        @keyframes swiperCrossfade { from{opacity:1} to{opacity:0} }
        @keyframes swiperProgress { from{clip-path:inset(0)} to{clip-path:inset(0 0 60px)} }
      `);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet];
      transition = document.startViewTransition(() => {});
      await transition.ready;
      fade = document.getAnimations().find(a => a.animationName === "swiperCrossfade");
    } catch { return; }
    return async () => {
      if (fade?.playState !== "paused" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      fade.play();
      await Promise.race([fade.finished.catch(() => {}), delay(180)]);
    };
  }

  function reportProblem(s, info) {
    if (!valid(s)) return closeSession(s);
    if (!visible(s.panel)) s.panel = viewer(s) || null;
    s.host.setAttribute("aria-label", "Swiper · " + info);
    s.cover.hidden = Boolean(s.panel);
    s.count.textContent = info;
    s.status.textContent = info + ". Try the arrows again or press Esc to return to the chat.";
  }

  async function step(s, direction) {
    if (s.busy || !valid(s) || document.fullscreenElement) return;
    s.busy = true;
    s.host.setAttribute("aria-busy","true");
    s.host.removeAttribute("aria-label");
    let reveal;
    try {
      reveal = await holdView(s);
      if (!valid(s)) return closeSession(s);
      s.cover.hidden = false;
      s.status.textContent = direction < 0 ? "Searching older messages…" : "Searching newer messages…";
      if (s.panel && !await dismiss(s)) {
        return reportProblem(s, "Could not return to the chat");
      }
      s.panel = null;
      const target = await seek(s, direction);
      if (!valid(s)) return closeSession(s);
      if (target && await openItem(s,target)) {
        s.cover.hidden = true;
        s.count.textContent = (s.items.indexOf(target)+1) + " / " + s.items.length;
      } else {
        await openItem(s,s.current);
        reportProblem(s, target ? "Could not open this item" : "No more items loaded");
      }
    } catch {
      reportProblem(s, "Could not switch items");
    } finally {
      try { if (valid(s) && reveal) await reveal(); }
      finally {
        s.releaseView?.();
        s.host.removeAttribute("aria-busy");
        s.busy = false;
      }
    }
  }

  // Instagram can put the list, header and reply field in separate wrappers.
  // Leave the entire comments column alone, even at the ends of its scroll
  // range or when there are too few comments to create a scrollbar.
  function inComments(panel, target) {
    if (!panel || !target?.closest) return false;
    const root = panel.closest(dialog) || panel.closest("article") || panel;
    const otherDialog = target.closest(dialog);
    if (otherDialog && otherDialog !== root && !otherDialog.contains(root)) return true;
    if (!root.contains(target)) return false;
    const markers = 'ul,ol,[role="list"],[role="listitem"],[aria-label*="comment" i],a[href*="/c/"],textarea,[role="textbox"],[contenteditable="true"]';
    let media, area = 0;
    for (const el of root.querySelectorAll("video,img")) {
      const size = el.clientWidth * el.clientHeight;
      if (size > area) { media = el; area = size; }
    }
    for (let p = target; p && p !== root; p = p.parentElement) {
      if (media && p.contains(media)) break;
      if (p.matches(markers) || p.querySelector(markers)) return true;
      if (p.scrollHeight > p.clientHeight + 1 && /scroll|auto/.test(getComputedStyle(p).overflowY)) return true;
    }
    return false;
  }

  function attach(s) {
    const host = s.host = document.createElement("div");
    host.setAttribute("data-swiper","direct");
    host.popover = "manual";
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;display:block!important;pointer-events:none!important;";
    const root = host.attachShadow({mode:"closed"});
    root.innerHTML = `<style>
      *{box-sizing:border-box;font:600 14px/1.35 system-ui,sans-serif;color:white}
      nav{position:absolute;inset:50% 16px auto auto;transform:translateY(-50%);display:grid;gap:8px;justify-items:end}
      button,span{background:#121920ed;border:1px solid #ffffff36;box-shadow:0 3px 14px #0004;border-radius:26px}
      button{cursor:pointer;pointer-events:auto;display:grid;place-items:center;width:44px;height:44px}
      button:hover,button:focus-visible{color:#0a1b22;background:#50efc3}
      span{padding:7px 12px;font-size:12px}
      b{color:#50efc3;font-size:12px;margin-right:6px}
      svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
      section{position:absolute;inset:0;background:#101014;pointer-events:auto}
      section[hidden]{display:none}
      canvas{position:absolute;pointer-events:none}
      footer{position:absolute;bottom:0;width:100%;height:60px;background:#101014ed;display:flex;align-items:center;justify-content:center;gap:14px;animation:appear .15s .4s backwards}
      @keyframes appear{from{opacity:0}to{opacity:1}}
      section button{width:auto;height:36px;padding:0 18px;font-size:13px}
      output{display:block;color:#becad3}
      @media(max-width:600px){nav{right:6px}button{width:38px;height:38px}}
    </style>
    <section hidden><canvas></canvas><footer><output role="status"></output><button>Back to chat</button></footer></section>
    <nav aria-label="Swiper in chat">
      <button title="Previous (↑)" aria-label="Previous item"><svg viewBox="0 0 24 24"><path d="M5 15l7-7 7 7"/></svg></button>
      <span><b>Swiper</b><small aria-live="polite"></small></span>
      <button title="Next (↓)" aria-label="Next item"><svg viewBox="0 0 24 24"><path d="M5 9l7 7 7-7"/></svg></button>
    </nav>`;
    s.cover = root.querySelector("section");
    s.preview = root.querySelector("canvas");
    s.status = root.querySelector("output");
    s.count = root.querySelector("small");
    s.count.textContent = (s.items.indexOf(s.current)+1) + " / " + s.items.length;
    const stop = () => closeSession(s);
    globalThis.__swiperStopDirect = stop;
    root.querySelector("section button").onclick = stop;
    root.querySelectorAll("nav button").forEach((btn,i) => {
      btn.onclick = e => { e.stopPropagation(); if (e.isTrusted) step(s,i ? 1 : -1); };
    });
    document.documentElement.append(host);
    host.showPopover();
    const listen = (type,fn) => window.addEventListener(type,fn,{capture:true, passive:false, signal:s.events.signal});
    const editable = e => e.target.isContentEditable || e.target.closest?.('input,textarea,select,[role="textbox"]');
    const active = () => valid(s) && !document.fullscreenElement && (!s.cover.hidden || visible(s.panel));
    s.onKey = e => {
      if (!active() || !e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || editable(e)) return;
      if (e.key === "Escape") {
        if (!s.cover.hidden) { e.preventDefault(); e.stopImmediatePropagation(); }
        return stop();
      }
      const dir = {ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1}[e.key];
      if (!dir) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) step(s,dir);
    };
    let last = 0, distance = 0, swiped = false;
    listen("wheel", e => {
      if (!active() || !e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || !e.deltaY ||
          Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (editable(e) || inComments(s.panel, e.target)) {
        distance = 0;
        swiped = false;
        return;
      }
      // Include the backdrop and transparent controls over the Reel.
      e.preventDefault();
      e.stopImmediatePropagation();
      const now = performance.now();
      if (now-last > 180 || Math.sign(distance) !== Math.sign(e.deltaY)) {
        distance = 0;
        swiped = false;
      }
      last = now;
      distance += e.deltaY * (e.deltaMode ? 48 : 1);
      if (!swiped && Math.abs(distance) >= 36) {
        swiped = true;
        step(s,distance > 0 ? 1 : -1);
      }
    });
    let touch;
    listen("touchstart", e => {
      touch = e.isTrusted && !editable(e) && !inComments(s.panel, e.target) &&
        e.touches.length === 1 && s.panel?.contains(e.target)
        ? e.touches[0] : null;
    });
    listen("touchend", e => {
      if (!touch || document.fullscreenElement) return;
      const delta = touch.clientY - e.changedTouches[0].clientY;
      touch = null;
      if (Math.abs(delta) < 60) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      step(s, delta > 0 ? 1 : -1);
    });
    listen("pagehide", stop);
    s.monitor = setInterval(() => {
      if (!valid(s)) return stop();
      if (!s.busy && s.panel && !visible(s.panel)) {
        const replacement = viewer(s);
        if (replacement) s.panel = replacement;
        else if (thread() === s.thread) return stop();
      }
      if (!host.isConnected && document.documentElement) document.documentElement.append(host);
      if (host.isConnected && !host.matches(":popover-open") && !document.fullscreenElement) host.showPopover();
    },250);
  }

  async function begin(context) {
    closeSession(session);
    const s = session = { ...context, events:new AbortController() };
    s.panel = await waitFor(s, () => viewer(s), 6500);
    if (!s.panel || !valid(s)) return closeSession(s);
    attach(s);
  }

  window.addEventListener("click", event => {
    const id = thread();
    if (!id || !event.isTrusted || event.button || event.ctrlKey || event.shiftKey ||
        event.metaKey || event.altKey || document.fullscreenElement || session?.busy) return;
    const node = event.target;
    if (!node.closest || node.closest(exclude) || node.closest("[data-swiper]")) return;
    if (session?.panel && visible(session.panel)) return;
    // Clicks on a plain overlay DIV can land next to the underlying image.
    // Restrict the hit test to the same conversation, outside the composer.
    if (node.closest('input,textarea,[role="textbox"],[contenteditable="true"]')) return;
    const {list,scroll} = scopeFor(node);
    const items = collect(list);
    const current = items.find(v => v.element.contains(node)) ||
      items.find(v => v.action.contains(node) || node.contains(v.element)) ||
      items.find(v => {
        const rect = v.element.getBoundingClientRect();
        return event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom;
      });
    if (!current) return;
    const existing = new Set([...document.querySelectorAll(dialog)].filter(visible));
    const close = closer(document);
    if (close) existing.add(close);
    begin({
      thread:id, list, scroll, items, current, existing, url:location.href,
      historyIndex:navigation.currentEntry?.index
    });
  },true);

  // Some cards navigate on pointerdown, before a click reaches the page.
  // Only resume a same-document transition from Direct with one matching card.
  navigation.addEventListener("currententrychange", event => {
    if (session?.busy || session?.host || !event.from?.url) return;
    const from = new URL(event.from.url);
    const id = thread(from.pathname);
    const post = code(location.pathname);
    if (!id || !post || from.origin !== location.origin) return;
    const matches = [...document.querySelectorAll('a[href]')].filter(a =>
      a.origin === location.origin && code(a.pathname) === post && visible(a) &&
      !a.closest(dialog + "," + exclude));
    if (matches.length !== 1) return;
    const {list,scroll} = scopeFor(matches[0]);
    const items = collect(list);
    const current = items.find(v => v.action === matches[0]);
    if (!current || (session?.current.action === current.action)) return;
    begin({thread:id,list,scroll,items,current,existing:session?.existing || new Set(),
      url:from.href,historyIndex:event.from.index});
  });
})();
