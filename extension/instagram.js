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
  const INITIAL = 20, REFILL = 10;
  const SEARCH_MS = 5500, PROBE_MS = 500, EDGE_RETRY_MS = 3000, COOLDOWN_MS = 8000;
  const SWITCH_MS = 8500, RESTORE_MS = 2500;
  const until = (s, ms) => Math.min(performance.now()+ms, s.stepUntil ?? Infinity);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el?.isConnected && el.getClientRects().length &&
    el.checkVisibility({checkVisibilityCSS:true});
  let session, returning;
  // Capture before the site's own shortcuts, but only handle keys when a
  // Direct media viewer has actually been recognized.
  window.addEventListener("keydown", event => session?.onKey?.(event), true);
  // Register before the site's own capture listeners, including those that
  // dismiss a post on wheel. Outside the viewer this handler is inert.
  window.addEventListener("wheel", event => session?.onWheel?.(event), {capture:true, passive:false});

  function scopeFor(node) {
    const main = node.closest('main,[role="main"]') || document.body;
    let group, candidate, best = -1;
    for (let p = node.parentElement; p; p = p.parentElement) {
      if (p.matches(region)) group = p;
      if (p.clientHeight > 120 && !p.matches(messageRow)) {
        const overflow = getComputedStyle(p).overflowY;
        const scrollable = /auto|scroll/.test(overflow);
        const range = p.scrollHeight - p.clientHeight;
        // A clipped preview or batch can have its own scrollHeight, but
        // only the surrounding conversation requests more messages.
        if (scrollable || (overflow === "hidden" && (range > 2 || p.matches(region)))) {
          const many = p.matches(region) || p.querySelectorAll(messageRow).length > 1;
          const score = (scrollable ? 8 : 0) + (range > 2 ? 4 : 0) + (many ? 2 : 0);
          if (score > best) {
            candidate = { list:p, scroll:p };
            best = score;
          }
        }
      }
      if (p === main) break;
    }
    return candidate || { list: group || main, scroll: document.scrollingElement };
  }

  const avatar = /profile picture|foto (?:del|di) profilo|immagine del profilo|avatar/i;
  const photo = /photo|foto|immagine|collage|carosello|carousel|album/i;
  function thumbnail(action) {
    if (action.matches("img,video")) return action;
    return [...action.querySelectorAll("img,video")].find(el =>
      !avatar.test(el.alt || el.getAttribute("aria-label") || "") &&
      (!el.width || el.width >= 60) && (!el.height || el.height >= 60));
  }

  function identify(element, list) {
    if (!visible(element) || element.closest(exclude)) return;
    // A skeleton can already carry a permalink. Wait for its own row or
    // page to commit, but keep the existing cards usable during list loads.
    const pending = element.closest('[aria-busy="true"],[role="progressbar"]');
    if (pending && pending !== list && list.contains(pending) &&
        (!pending.contains(list.firstElementChild) || !pending.contains(list.lastElementChild))) return;
    const link = element.closest("a[href]");
    if (link && (link.origin !== location.origin || !permalink.test(link.pathname) ||
        link.target && link.target !== "_self")) return;
    const action = link || element.closest(button) || element;
    if (!list.contains(action) || action === list || action.matches('[aria-disabled="true"],[disabled]')) return;
    const box = element.getBoundingClientRect();
    const thumb = element.matches("img,video") ? element : thumbnail(action);
    const label = [thumb?.alt, element.getAttribute("aria-label"), action.getAttribute("aria-label")].join(" ");
    if (avatar.test(label) || /sticker|adesivo|emoji|view once|una sola volta|riproduci di nuovo|replay photo|disappearing/i.test(label)) return;
    if (!link && (Math.min(box.width,box.height) < 60 || Math.max(box.width,box.height) < 92)) return;
    const row = element.closest(messageRow);
    // Shared posts often expose only a large author/caption button. Never
    // treat the small message actions or a voice note as a media card.
    if (!link && (action.closest('[aria-label="Message actions" i]') ||
        /reazion|reaction|\b(rispondi|reply|opzioni|options|invia|send|inoltra|forward|elimina|delete)\b/i.test(action.getAttribute("aria-label") || ""))) return;
    const post = /\bpost\b|carosello|carousel|album/i.test(label);
    const card = action === element && action.matches(button) &&
      box.width >= 120 && box.height >= 100 && (post || row?.querySelector('a[href]')) &&
      !row?.querySelector('audio,[role="slider"]');
    if (!link && !card && !element.matches("video,img") && !photo.test(label) && !/reel|video/i.test(label) &&
        !(action.matches(button) && element.style.backgroundImage)) return;
    if (action.matches('button[type="submit"],[aria-pressed]') || action.closest("form")) return;
    const id = row?.dataset.messageId || row?.dataset.itemId || "";
    const src = element.currentSrc || element.src || element.poster || thumb?.currentSrc || thumb?.src;
    const background = element.style.backgroundImage ||
      action.querySelector('[style*="background-image"]')?.style.backgroundImage;
    // A Direct preview can turn from a button into a permalink on return.
    // Keep the message identity stable across that change.
    const shared = id && link && row.querySelectorAll('a[href*="/p/"],a[href*="/reel/"],a[href*="/reels/"]').length > 1;
    const key = (shared && code(link.pathname)) || id || (link && code(link.pathname)) ||
      (src && new URL(src, location.href).pathname) ||
      background || (card && (element.textContent.trim() || label.trim()));
    const clip = action.querySelector('[aria-label="Clip" i]');
    const video = clip || element.matches("video") || action.querySelector("video") ||
      /reel|video/i.test(label) || /\/reels?\//.test(link?.pathname || "");
    // Unknown shared posts may be Reels. Explicit photos never consume the
    // requested video budget, but keep their position in the conversation.
    const isVideo = !!video || (!!(link || card) && !photo.test(label) && !post);
    const profile = !link && row && action.querySelector('a[href]')?.pathname;
    return { element, action, key: key && id + "|" + key, top:box.top, left:box.left, isVideo,
      profile, stable:!!(id || link) };
  }

  function collect(list) {
    const seen = new Map();
    for (const el of list.querySelectorAll('img,video,a[href*="/reel/"],a[href*="/reels/"],a[href*="/p/"],[role="link"],[role="button"],button,[role="img"],[style*="background-image"]')) {
      const item = identify(el, list);
      if (!item || seen.has(item.action)) continue;
      // A shared post often has a clickable wrapper AND a nested permalink.
      // Prefer the link, without conflating separate shares of the same post.
      if (item.action.matches("a[href]")) {
        for (let p=item.action.parentElement; p && p!==list; p=p.parentElement) seen.delete(p);
      }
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
    const end = until(s,timeout);
    while (valid(s)) {
      const result = test();
      if (result) return result;
      if (performance.now() >= end) break;
      await delay(65);
    }
  }

  // Mask just the branch behind the viewer. Keep the dialog, any external
  // close control and all layout metrics available to the native page.
  function maskChat(s, panel) {
    let branch = null;
    if (panel && s.list.isConnected) {
      const close = closer(panel,s.existing) || closer(document,s.existing);
      const start = s.list.contains(panel) ? s.current.element : s.list;
      for (let el=start; el && el!==document.body && el!==document.documentElement; el=el.parentElement) {
        if (el.contains(panel) || panel.contains(el) || (close && el.contains(close))) break;
        branch = el;
      }
    }
    if (branch === s.mask) return;
    s.mask?.removeAttribute("data-swiper-chat");
    s.mask = branch;
    branch?.setAttribute("data-swiper-chat","");
  }

  // Capture before the native click. Direct may unmount the entire list as
  // soon as the viewer opens. Older history grows above the newest message.
  function cardPosition(scroll,item) {
    const box = item.element.getBoundingClientRect();
    const top = scroll === document.scrollingElement ? 0 :
      scroll.getBoundingClientRect().top + scroll.clientTop;
    const center = scroll.scrollTop + box.top + box.height/2 - top - scroll.clientHeight/2;
    return bounds(scroll).max - center;
  }

  function returnToCard(s) {
    returning?.abort();
    const controller = returning = new AbortController();
    const {signal} = controller;
    const deadline = performance.now()+2200;
    const post = location.pathname;
    let timer, entered = false;
    const stop = () => controller.abort();
    signal.addEventListener("abort",()=>{
      clearTimeout(timer);
      if (returning===controller) returning=null;
    },{once:true});
    // Never fight a user who has already started browsing the conversation.
    for (const type of ["wheel","touchstart","pointerdown","keydown","pagehide"]) {
      window.addEventListener(type,stop,{capture:true,passive:true,signal});
    }
    function align() {
      if (signal.aborted || session || performance.now()>=deadline) return stop();
      if (thread()!==s.thread) {
        // Escape is captured before Instagram handles the key.
        if (entered || location.pathname!==post || !permalink.test(post)) return stop();
      } else if (!visible(s.panel)) {
        entered = true;
        if (reconnect(s) && visible(s.scroll)) {
          if (!usable(s,s.current)) refreshHistory(s,0);
          const scroll=s.scroll;
          const {min,max}=bounds(scroll);
          // Prefer the live message over the saved coordinate. The latter
          // brings back a virtualized row even when only a spacer is mounted.
          const distance=usable(s,s.current) ? cardPosition(scroll,s.current) : s.returnDistance;
          const target=Math.max(min,Math.min(max,max-distance));
          if (Math.abs(scroll.scrollTop-target)>1) scroll.scrollTo({top:target,behavior:"instant"});
        }
      }
      // The site can restore its own scroll offset or replace the list after
      // the first paint. Re-resolve the card for a short, cancellable window.
      timer=setTimeout(align,entered ? 85 : 24);
    }
    align();
  }

  function closeSession(s, restore = false) {
    if (!s || session !== s) return;
    session = null;
    clearInterval(s.monitor);
    clearTimeout(s.fillTimer);
    s.events.abort();
    if (restore) returnToCard(s);
    maskChat(s,null);
    s.loader?.remove();
    for (const asset of s.assets?.values() || []) asset.release();
    s.releaseView?.();
    s.host?.remove();
    delete globalThis.__swiperStopDirect;
  }

  // Reconnect nodes after a virtual list is re-rendered. Prefer identity to
  // URLs, since people sometimes share the same Reel more than once.
  function merge(s, batch, direction) {
    const known = s.items;
    const active = new Map(batch.map(item => [item.action,item.key]));
    const used = new Set();
    const matches = batch.map(item => {
      const old = known.find(k => !used.has(k) && k.action === item.action && k.key === item.key);
      if (old) used.add(old);
      return old;
    });
    batch.forEach((v,i) => {
      if (matches[i] || !v.key) return;
      // Virtualized rows often keep the same connected button and replace
      // only its href, image or message ID. The old card is then offscreen.
      const old = known.find(k => !used.has(k) && k.key === v.key && active.get(k.action) !== k.key);
      if (old) { matches[i] = old; used.add(old); }
    });
    // A Direct share can gain an image URL while the viewer closes. Within
    // a bounded gap, match its author only when unambiguous on both sides.
    // Never use an author as a message ID across pages.
    let anchor = -1;
    for (let i=0; i<batch.length; i++) {
      if (!matches[i]) continue;
      if (anchor>=0 && i>anchor+1) {
        const left=known.indexOf(matches[anchor]), right=known.indexOf(matches[i]);
        const stale=known.slice(left+1,right).filter(item=>!used.has(item) && !item.stable);
        const fresh=batch.slice(anchor+1,i);
        for (let j=anchor+1; j<i; j++) {
          const v=batch[j];
          if (!v.profile || v.stable || fresh.filter(x=>x.profile===v.profile).length!==1) continue;
          const same=stale.filter(x=>x.profile===v.profile);
          if (same.length!==1) continue;
          matches[j]=same[0];
          used.add(same[0]);
        }
      }
      anchor=i;
    }
    batch.forEach((v,i) => { if (matches[i]) Object.assign(matches[i], v); });
    const first = matches.findIndex(Boolean);
    const last = matches.findLastIndex(Boolean);
    if (first < 0) {
      // The pending page can arrive after a swipe reversed the scroll.
      // At a known boundary the other side already has cached neighbours.
      if (s.range?.first === known[0] && s.range?.last !== known.at(-1)) direction = -1;
      else if (s.range?.last === known.at(-1) && s.range?.first !== known[0]) direction = 1;
      // Filling a hole between cached pages is not a trip to the beginning
      // or end of the conversation. Insert next to the last mounted page.
      if (direction < 0) known.splice(s.range ? known.indexOf(s.range.first) : 0,0,...batch);
      if (direction > 0) known.splice(s.range ? known.indexOf(s.range.last)+1 : known.length,0,...batch);
    } else {
      // The first and last overlapping cards may be in the middle of the
      // cache. Never discard previews that appeared beside them late.
      if (first > 0) known.splice(known.indexOf(matches[first]),0,...batch.slice(0,first));
      if (last < batch.length-1) known.splice(known.indexOf(matches[last])+1,0,...batch.slice(last+1));
      // Fill gaps left by thumbnails that were absent on the first scan.
      for (let i=first+1; i<last; i++) {
        if (matches[i]) continue;
        const start=i;
        while (!matches[i]) i++;
        const left=known.indexOf(matches[start-1]), right=known.indexOf(matches[i]);
        if (right<=left) continue;
        const stale = known.slice(left+1,right);
        // A nonempty live run replaces obsolete thumbnail identities between
        // the same two anchors. Never discard an active or ID-backed card.
        if (stale.some(item=>item===s.current || item===s.origin || item.stable || used.has(item))) continue;
        known.splice(left+1,stale.length,...batch.slice(start,i));
        if (stale.length) trace(s,"reconciled",direction);
      }
    }
    return batch.map((item,i) => matches[i] || item);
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

  function adjacent(s, direction) {
    return s.items[s.items.indexOf(s.current) + direction];
  }

  // Direct can keep the newest and oldest batches mounted but unmount
  // everything between them while the dialog is open. The middle window
  // is rendered only when the conversation itself is active again.
  function insideGap(s,target) {
    if (!target || !s.range || !usable(s,s.current) || usable(s,target)) return false;
    const i=s.items.indexOf(target);
    return i>s.items.indexOf(s.range.first) && i<s.items.indexOf(s.range.last);
  }

  function exposeNeighbour(s,direction) {
    if (s.scroll===document.scrollingElement || !usable(s,s.current)) return;
    const card=s.current.element.getBoundingClientRect();
    const box=s.scroll.getBoundingClientRect();
    const offset=direction<0 ? card.top-box.bottom : card.bottom-box.top;
    if (Math.abs(offset)>1) s.scroll.scrollBy({top:offset,behavior:"instant"});
    s.lastTravel=direction;
    s.movedAt=performance.now();
  }

  // Only numeric state and fixed event names. No content, element handles,
  // message keys, URLs, thread IDs or error objects in the DevTools log.
  function trace(s, event, direction = 0, ms = 0) {
    const scroll = s.scroll;
    const index = s.items.indexOf(s.current);
    const card = item => !item ? "-" : !usable(s,item) ? "x" : item.key ? "o" : "?";
    const state = [index,s.items.length,s.mountedCount ?? 0,
      s.items.indexOf(s.range?.first),s.items.indexOf(s.range?.last)].join("/");
    const line = [event,Math.round(ms),state,[card(s.items[index-1]),card(s.current),card(s.items[index+1])].join(""),
      [Math.round(scroll.scrollTop),scroll.clientHeight,scroll.scrollHeight].join("/"),
      s.list.querySelectorAll(messageRow).length,Number(loading(s.list))].join(" ");
    s.log.push(line);
    if (s.log.length>14) s.log.shift();
    if (s.debug && !s.debug.hidden) s.debug.textContent = s.log.join("\n");
    console.debug("[Swiper:Direct]", JSON.stringify({
      event, direction, ms:Math.round(ms), known:s.items.length,
      index:s.items.indexOf(s.current), mounted:s.mountedCount,
      pinned:Boolean(s.scrollPinned), viewer:Boolean(s.panel)
    }));
  }

  function atLatest(scroll) {
    const reverse = getComputedStyle(scroll).flexDirection === "column-reverse";
    return reverse ? scroll.scrollTop >= -2 : scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
  }

  // Ask the browser to warm only resources already linked by the conversation.
  // Never open a hidden viewer or play a message to discover its media URL.
  function warm(s, item) {
    if (s.assets.has(item) || !usable(s,item)) return;
    const video = item.element.matches("video") ? item.element : item.action.querySelector("video");
    const image = thumbnail(item.action);
    const link = item.action.closest("a[href]");
    const url = video?.currentSrc || video?.src || video?.querySelector("source[src]")?.src;
    const poster = video?.poster || (image?.matches("img") && (image.currentSrc || image.src));
    if (!url && !poster && !link) return;
    let preview, request;
    if (poster) {
      preview = new Image();
      preview.decoding = "async";
      preview.src = poster;
    }
    const resource = /^https?:/.test(url || "") ? url :
      link?.origin === location.origin && code(link.pathname) ? link.href : null;
    if (resource) {
      request = document.createElement("link");
      request.rel = "prefetch";
      request.href = resource;
      document.head.append(request);
    }
    s.assets.set(item,{release() {
      request?.remove();
      preview = null;
    }});
  }

  function olderVideos(s) {
    return s.items.slice(0,s.items.indexOf(s.origin)).reverse().filter(v => v.isVideo);
  }

  function fillReady(s) {
    const older = olderVideos(s);
    const depth = s.items.indexOf(s.current);
    const consumed = s.items.slice(depth,s.items.indexOf(s.origin)).filter(v=>v.isVideo).length;
    while (consumed >= s.goal - REFILL) s.goal += REFILL;
    const buffer = older.slice(Math.max(0,consumed-REFILL),s.goal);
    for (const [item,asset] of s.assets) {
      if (!buffer.includes(item)) {
        asset.release();
        s.assets.delete(item);
      }
    }
    for (const item of buffer) warm(s,item);
    return older.length >= s.goal;
  }

  function scheduleFill(s, idle = 180) {
    clearTimeout(s.fillTimer);
    const token = ++s.generation;
    s.fillTimer = setTimeout(async () => {
      const until = performance.now() + 45000;
      const running = () => valid(s) && !s.busy && token === s.generation &&
        visible(s.panel) && s.list.isConnected && visible(s.scroll) && performance.now() < until;
      if (!running()) return;
      const top = usable(s,s.current) ? s.current.element.getBoundingClientRect().top : null;
      try {
        if (fillReady(s) || performance.now() < s.retryAfter) return;
        await scanHistory(s,-1,running,until,"fill");
        if (running() && !fillReady(s)) s.retryAfter = performance.now()+8000;
        // Bring the original card back into a virtualized conversation
        // without opening it. A user swipe takes priority at every await.
        if (running() && !usable(s,s.current)) await scanHistory(s,0,running,until);
      } catch {
        // A foreground swipe always rechecks the live conversation.
        s.retryAfter = performance.now()+3000;
      } finally {
        if (running() && top !== null && usable(s,s.current)) {
          const offset = s.current.element.getBoundingClientRect().top - top;
          if (Math.abs(offset)>1) s.scroll.scrollBy({top:offset,behavior:"instant"});
        }
      }
    },idle);
  }

  function refreshHistory(s, direction) {
    const batch = collect(s.list).filter(v => !s.panel?.contains(v.element));
    const oldest = s.items[0];
    const mounted = new Set(merge(s,batch,direction || s.lastTravel || 0));
    s.mountedCount = batch.length;
    if (s.panel && oldest !== s.items[0]) {
      s.backgroundFrontier = s.items[0];
      s.scrollPinned = false;
    }
    const first = s.items.findIndex(item=>mounted.has(item));
    const last = s.items.findLastIndex(item=>mounted.has(item));
    if (first >= 0) s.range = {first:s.items[first],last:s.items[last]};
  }

  async function seek(s, direction, timeout = SEARCH_MS, fromCurrent = false) {
    const scroll = s.scroll;
    const start = scroll.scrollTop;
    const top = usable(s,s.current) ? s.current.element.getBoundingClientRect().top : null;
    const began = performance.now();
    const deadline = until(s,timeout);
    const search = s.search = { direction, cancelled:false };
    const running = () => valid(s) && !search.cancelled && performance.now() < deadline &&
      (s.panel ? visible(s.panel) : thread() === s.thread);
    try {
      s.host.setAttribute("data-searching", "");
      if (fromCurrent && !usable(s,adjacent(s,direction))) {
        // The prefetcher can be several screens away. Let Direct mount the
        // local window before moving farther or re-entering the loading zone.
        if (usable(s,s.current)) exposeNeighbour(s,direction);
        else scroll.scrollTo({top:bounds(scroll).max-s.returnDistance,behavior:"instant"});
        await waitFor(s,()=>{
          if (!running()) return true;
          if (!reconnect(s)) return false;
          refreshHistory(s,direction);
          return usable(s,adjacent(s,direction));
        },250);
      }
      const target = await scanHistory(s,direction,running,deadline);
      if (running() && target) {
        trace(s,"found",direction,performance.now()-began);
        return target;
      }
      trace(s,search.cancelled ? "cancelled" : performance.now()>=deadline ? "deadline" : "stalled",
        direction,performance.now()-began);
      if (valid(s) && scroll.isConnected) {
        const offset = top !== null && usable(s,s.current) ?
          s.current.element.getBoundingClientRect().top - top : start - scroll.scrollTop;
        if (Math.abs(offset)>1) scroll.scrollBy({top:offset, behavior:"instant"});
      }
    } finally {
      s.cancelled = search.cancelled;
      s.search = null;
      s.host.removeAttribute("data-searching");
    }
  }

  function bounds(scroll) {
    const range = Math.max(0,scroll.scrollHeight-scroll.clientHeight);
    return getComputedStyle(scroll).flexDirection === "column-reverse"
      ? {min:-range,max:0,range} : {min:0,max:range,range};
  }

  function loading(list) {
    return list.matches('[aria-busy="true"]') ||
      [...list.querySelectorAll('[role="progressbar"],[aria-busy="true"]')].some(visible);
  }

  // Subscribe BEFORE scrolling. React may patch the attributes of the same
  // nodes, replace the whole window, or prepend text with no change in height.
  // Batch mutations, and never let animation/typing extend the deadline.
  function movePage(s, direction, position, deadline, running, edgeWait) {
    const list = s.list, scroll = s.scroll;
    const before = scroll.scrollTop, height = scroll.scrollHeight;
    const first = s.range?.first, last = s.range?.last, count = s.items.length;
    const boundary = direction < 0 ? list.firstElementChild : list.lastElementChild;
    const started = performance.now();
    const limit = Math.min(deadline,started + (edgeWait ? 7000 : 240));
    return new Promise((resolve,reject) => {
      let timer, pending, ended = false, rowsChanged = false;
      const observer = new MutationObserver(records => {
        if (records.some(r => r.type === "characterData" ||
          (r.type === "attributes" && /^(data-message-id|data-item-id|aria-rowindex)$/.test(r.attributeName)))) {
          rowsChanged = true;
        }
        queue();
      });
      const size = new ResizeObserver(queue);
      const stop = () => finish("stop");
      function finish(result,error) {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        clearTimeout(pending);
        observer.disconnect();
        size.disconnect();
        scroll.removeEventListener("scroll",queue);
        s.events.signal.removeEventListener("abort",stop);
        if (s.endWait === stop) s.endWait = null;
        if (error) reject(error);
        else resolve(result);
      }
      function queue() {
        if (!ended && !pending) pending = setTimeout(inspect,48);
      }
      function inspect() {
        clearTimeout(pending);
        pending = null;
        try {
          if (!running()) return stop();
          if (!scroll.isConnected || !list.isConnected) return finish("remount");
          refreshHistory(s,direction);
          const changed = count !== s.items.length || first !== s.range?.first ||
            last !== s.range?.last || (boundary && !boundary.isConnected);
          const now = performance.now();
          if (changed) return finish("page");
          if (now < limit && edgeWait && loading(list)) return;
          if (rowsChanged || height !== scroll.scrollHeight) return finish("layout");
          if (!edgeWait || Math.abs(scroll.scrollTop-position)>2) {
            return finish(Math.abs(scroll.scrollTop-before)<2 ? "reset" : "move");
          }
          if (now >= limit || now-started >= edgeWait) finish("idle");
        } catch (error) { finish(null,error); }
      }
      function timeout() {
        inspect();
        if (!ended) {
          const now = performance.now();
          const next = now < started+edgeWait ? started+edgeWait : limit;
          timer = setTimeout(timeout, Math.max(1,Math.min(next,limit)-now));
        }
      }
      try {
        s.endWait = stop;
        s.events.signal.addEventListener("abort",stop,{once:true});
        observer.observe(list,{subtree:true,childList:true,characterData:true,attributes:true,
          attributeFilter:["href","src","srcset","style","class","aria-busy","role","aria-label",
            "data-message-id","data-item-id","aria-rowindex"]});
        size.observe(scroll);
        if (list.firstElementChild) size.observe(list.firstElementChild);
        scroll.addEventListener("scroll",queue,{passive:true});
        scroll.scrollTo({top:position,behavior:"instant"});
        if (Math.abs(before-position)<1) scroll.dispatchEvent(new Event("scroll"));
        timer = setTimeout(timeout,Math.min(limit-started,edgeWait || 90));
        queue();
      } catch (error) { finish(null,error); }
    });
  }

  // One owner drives the chat. "fill" builds the buffer, "handoff" waits
  // for the next older page while Direct is active, "seek" finds an exact
  // neighbour (direction 0 remounts the original card).
  async function scanHistory(s, direction, running, deadline, mode = "seek") {
    const oldest = s.items[0];
    let moved = 0, retries = 0, reversals = 0, resets = 0;
    while (running()) {
      if (!reconnect(s)) break;
      refreshHistory(s,moved);
      const target = adjacent(s,direction);
      if (mode === "fill" && fillReady(s)) return;
      if (mode === "handoff" && (s.items[0] !== oldest || !usable(s,oldest))) return;
      if (mode === "seek" && usable(s,target)) return target;
      let travel = direction;
      if (mode === "seek" && target && s.range) {
        const index = s.items.indexOf(target);
        if (index < s.items.indexOf(s.range.first)) travel = -1;
        if (index > s.items.indexOf(s.range.last)) travel = 1;
      }
      if (!travel || (moved && moved !== travel && ++reversals > 2)) break;
      if (!moved && s.lastTravel === -travel && s.movedAt) {
        // An in-flight virtual page can still arrive after prefetch stops.
        const remaining = 240 - (performance.now() - s.movedAt);
        if (remaining > 0) { await delay(Math.ceil(remaining)); continue; }
      }
      if ((!moved || retries || resets) && usable(s,s.current)) {
        const scope = scopeFor(s.current.element);
        if (scope.scroll !== s.scroll && scope.scroll !== document.scrollingElement) {
          Object.assign(s,scope);
          if (s.panel) maskChat(s,s.panel);
          continue;
        }
      }
      const scroll = s.scroll;
      if (travel > 0 && !moved && !target && atLatest(scroll)) break;
      const {min,max,range} = bounds(scroll);
      const edge = travel < 0 ? min : max;
      const step = Math.max(1, Math.floor(scroll.clientHeight * .78));
      const here = scroll.scrollTop;
      let position = Math.max(min, Math.min(max,here + travel*step));
      // Direct keeps a progressbar mounted even between loads. On a covered
      // retry, cross the real scroll threshold once instead of waiting at it.
      const retryEdge = !s.panel && mode==="seek" && direction<0 && !moved;
      if (Math.abs(here-edge)<2 && range > 2 && (retryEdge || !loading(s.list))) {
        // Re-enter the loading zone from outside. Stay clear of the other
        // sentinel in a short two-way virtual list.
        const away = Math.min(scroll.clientHeight*1.25,range > step ? range-24 : range/2);
        const result = await movePage(s,travel,edge-travel*away,deadline,running,0);
        if (!running()) return;
        if (result !== "move") {
          if (result === "reset" && ++resets >= 2) {
            if (s.panel && travel < 0) s.scrollPinned = true;
            break;
          }
          continue;
        }
        position = edge;
      }
      s.lastTravel = moved = travel;
      s.movedAt = performance.now();
      const atEdge = Math.abs(position-edge)<2;
      const wait = mode === "handoff" ? 1500 : travel > 0 ? 600 :
        retries ? (mode === "fill" ? 3000 : 1050) : 750;
      const result = await movePage(s,travel,position,deadline,running,atEdge ? wait : 0);
      if (valid(s) && result !== "page") trace(s,mode+"-"+result,travel,performance.now()-s.movedAt);
      if (!running()) return;
      if (result === "reset") {
        if (++resets >= 2) {
          if (s.panel && travel < 0) s.scrollPinned = true;
          break;
        }
      } else resets = 0;
      if (result === "page") {
        trace(s,"page",travel,performance.now()-s.movedAt);
        retries = 0;
      } else if (result === "idle") {
        if (travel > 0 || mode === "handoff" || ++retries >= 2) break;
      }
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

  // Give the native list one complete page request before opening its last
  // known card. Opening the player can cancel even a request already sent.
  async function prepareOlder(s, target) {
    if (target !== s.items[0] || !usable(s,target) || !usable(s,s.current) ||
        s.scroll === document.scrollingElement) return;
    const search = s.search = {direction:-1,cancelled:false};
    const deadline = until(s,3200);
    const running = () => valid(s) && thread() === s.thread &&
      !search.cancelled && performance.now()<deadline;
    const began = performance.now();
    try {
      s.host.setAttribute("data-searching","");
      await scanHistory(s,-1,running,deadline,"handoff");
      if (s.items[0] !== target) {
        s.retryAfter = 0;
        trace(s,"handoff-ready",-1,performance.now()-began);
      } else trace(s,"handoff-empty",-1,performance.now()-began);
    } finally {
      s.cancelled = search.cancelled;
      s.search = null;
      s.host.removeAttribute("data-searching");
    }
  }

  // The dialog can close before all Direct previews remount. A previously
  // cached permalink can still be clickable while closer rows are loading.
  async function verifyNeighbour(s,direction) {
    const deadline = until(s,1800);
    let checkedGap = false;
    while (valid(s) && thread() === s.thread && reconnect(s)) {
      refreshHistory(s,0);
      const next = adjacent(s,direction);
      if (!usable(s,next)) {
        // A brief gap between removing a placeholder and mounting its link
        // should not send us straight back to the outgoing player.
        if (performance.now() >= deadline) return;
        await delay(65);
        continue;
      }
      const a = usable(s,s.current) ? s.current.element.getBoundingClientRect() : null;
      const b = next.element.getBoundingClientRect();
      // When the current row has been recycled, the edge of the new page
      // facing it may still be a placeholder. Wait on that side only.
      const start = direction < 0 ? b.bottom : (a?.bottom ?? -Infinity);
      const end = direction < 0 ? (a?.top ?? Infinity) : b.top;
      if (end <= start) return next;
      const loading = [...s.list.querySelectorAll('[role="progressbar"],[aria-busy="true"]')].some(el=>{
        const r = el.getBoundingClientRect();
        return !el.contains(next.element) && !el.contains(s.current.element) &&
          visible(el) && r.top < end && r.bottom > start;
      });
      if (!loading && (checkedGap || end-start < 120)) return next;
      if (performance.now() >= deadline) return;
      // Expose the gap nearest to the current card first, never jump
      // straight to the distant preview to make it load.
      if (a && !checkedGap) exposeNeighbour(s,direction);
      checkedGap = true;
      await delay(loading ? 80 : 240);
    }
  }

  async function openItem(s, item) {
    if (!valid(s) || thread() !== s.thread || !usable(s,item)) return;
    const distance = cardPosition(s.scroll,item);
    // Click the verified card in the same task. Scrolling it to the edge
    // can recycle the entire batch before Instagram handles the click.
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
      s.panel = panel;
      await waitForMedia(s);
      if (!valid(s) || !visible(s.panel)) return false;
      s.current = item;
      s.returnDistance = distance;
      return true;
    }
  }

  async function restoreViewer(s,playback) {
    if (!valid(s)) return;
    if (!visible(s.panel)) s.panel = viewer(s) || null;
    if (s.panel || thread() !== s.thread) return;
    // Reserve a single recovery window even if the switch used its budget.
    s.stepUntil = s.restoreUntil ??= performance.now()+RESTORE_MS;
    trace(s,"restore");
    // The failed card may have replaced all rows including the original.
    // Find the old message by identity instead of clicking a recycled node.
    const mounted = await waitFor(s,()=>{
      if (!reconnect(s) || !visible(s.scroll)) return false;
      refreshHistory(s,0);
      return usable(s,s.current) || usable(s,s.range?.first);
    },1800);
    if (!mounted) return;
    const original = usable(s,s.current) ? s.current : await seek(s,0);
    if (!original || !await openItem(s,original) || !playback) return;
    const restored = mainMedia(s.panel);
    if (!restored?.matches("video") || !Number.isFinite(restored.duration)) return;
    if (playback.time > 0 && playback.time < restored.duration) {
      try { restored.currentTime = playback.time; } catch {}
    }
    if (playback.paused) restored.pause();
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
    let captured = false;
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
      try {
        canvas.getContext("2d").drawImage(media,0,0,canvas.width,canvas.height);
        captured = Boolean(canvas.width && canvas.height);
      } catch {}
    }
    const motion = [];
    let transition, sheet, fade;
    s.releaseView = () => {
      for (const animation of motion) animation.cancel();
      s.stage.hidden = true;
      s.cover.prepend(canvas);
      transition?.skipTransition();
      if (sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet);
      canvas.width = canvas.height = 0;
      s.releaseView = null;
    };
    if (document.startViewTransition && s.panel && !document.hidden) try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        :root { view-transition-name:root!important }
        :root * { view-transition-name:none!important }
        ::view-transition { pointer-events:none }
        ::view-transition-group(root),::view-transition-new(root),
        ::view-transition-group(swiper-loader),::view-transition-new(swiper-loader) { animation:none; mix-blend-mode:normal }
        ::view-transition-group(swiper-loader) { z-index:10 }
        ::view-transition-old(swiper-loader) { display:none }
        ::view-transition-old(root) { z-index:2; mix-blend-mode:normal;
          animation:swiperCrossfade 90ms ease-out both paused }
        @keyframes swiperCrossfade { from{opacity:1} to{opacity:0} }
      `);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet];
      transition = document.startViewTransition(() => {});
      const ready = await Promise.race([transition.ready.then(()=>true),delay(450)]);
      if (!ready) transition.skipTransition();
      else fade = document.getAnimations().find(a => a.animationName === "swiperCrossfade");
    } catch { /* The canvas also works when a site interrupts the transition. */ }
    return async direction => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const next = mainMedia(s.panel);
      if (captured && next && !next.error) {
        // Move only the media. Clip the two surfaces at their shared edge
        // so neither the comments nor the browser controls slide along.
        const rect = next.getBoundingClientRect();
        Object.assign(s.stage.style, {left:rect.left+"px", top:rect.top+"px",
          width:rect.width+"px", height:rect.height+"px"});
        Object.assign(canvas.style, {left:"0", top:"0", width:"100%", height:"100%"});
        s.stage.append(canvas);
        s.stage.hidden = false;
        // Give the incoming surface one frame of overlap. Chrome composites
        // the video and the popover separately under load.
        const timing = {duration:264, easing:"cubic-bezier(.22,.72,.24,1)", fill:"both"};
        motion.push(canvas.animate([
          {transform:"translateY(0)"}, {transform:"translateY("+(-100*direction)+"%)"}
        ],{...timing,delay:16}));
        motion.push(next.animate([
          {translate:"0 "+(100*direction)+"%", clipPath:direction > 0 ? "inset(0 0 100% 0)" : "inset(100% 0 0 0)"},
          {translate:"0 0%", clipPath:"inset(0 0 0 0)"}
        ],timing));
      }
      if (fade?.playState === "paused") { fade.play(); motion.push(fade); }
      await Promise.race([Promise.allSettled(motion.map(a=>a.finished)), delay(400)]);
    };
  }

  function reportProblem(s, info) {
    if (!valid(s)) return closeSession(s);
    if (!visible(s.panel)) s.panel = viewer(s) || null;
    s.host.setAttribute("aria-label", "Swiper · " + info);
    s.cover.hidden = Boolean(s.panel);
    s.status.textContent = info;
    clearTimeout(s.notice);
    s.notice = setTimeout(()=>{s.status.textContent="";},2400);
    if (!s.panel) closeSession(s);
  }

  async function step(s, direction) {
    if (!valid(s) || document.fullscreenElement) return;
    if (s.busy) {
      if (s.search?.direction === -direction) {
        s.search.cancelled = true;
        s.endWait?.();
        s.reverse = direction;
      }
      return;
    }
    s.busy = true;
    s.cancelled = false;
    ++s.generation;
    s.endWait?.();
    clearTimeout(s.fillTimer);
    s.host.setAttribute("aria-busy","true");
    s.host.removeAttribute("aria-label");
    s.status.textContent = "";
    const began = performance.now();
    s.stepUntil = began+SWITCH_MS;
    s.restoreUntil = null;
    let reveal, playback, changed = false;
    try {
      document.documentElement.append(s.loader);
      s.loader.showPopover();
      const liveChat = reconnect(s) && visible(s.scroll);
      if (liveChat) refreshHistory(s,0);
      let target = adjacent(s,direction);
      const older = direction < 0;
      const virtual = liveChat && Boolean(s.current.profile || bounds(s.scroll).min<0 ||
        s.mountedCount < s.items.length);
      const edge = older && s.edge?.item === s.current ? s.edge : null;
      trace(s,"swipe",direction);
      // Re-read mounted rows first: newly arrived content always wins, even
      // during cooldown. Otherwise don't run the same history scan twice.
      if (edge && performance.now() < edge.retryAt && !usable(s,target) && !insideGap(s,target)) {
        trace(s,"cooldown",direction,edge.retryAt-performance.now());
        return reportProblem(s,"No new items. Try again shortly");
      }
      if (liveChat && !usable(s,target) && !insideGap(s,target)) {
        const probe = older && (virtual || s.scrollPinned || loading(s.list));
        const timeout = probe ? PROBE_MS :
          older && !target && s.backgroundFrontier!==s.items[0] ? 1200 : SEARCH_MS;
        target = await seek(s,direction,timeout);
      }
      if (s.cancelled || !valid(s) || !visible(s.panel)) return;
      // A page may commit in the same frame as the probe deadline. Do not
      // lose an already known, temporarily unmounted neighbour on timeout.
      if (older && !target && reconnect(s)) {
        refreshHistory(s,0);
        const next=adjacent(s,direction);
        if (usable(s,next) || insideGap(s,next)) target=next;
      }
      const needsChat = !liveChat || virtual || s.scrollPinned || loading(s.list) ||
        adjacent(s,direction) || !s.hasSwitched;
      // A single gesture owns both attempts. Leave the live player alone
      // at a plain, fully mounted end with no sign of missing rows.
      const unlock = older && !target && needsChat &&
        (!liveChat || usable(s,s.current) || (virtual && Number.isFinite(s.returnDistance)));
      if (!target && !unlock) {
        if (older) trace(s,"edge-idle",direction);
        return;
      }
      if (unlock) trace(s,"edge-retry",direction);
      const outgoing = mainMedia(s.panel);
      if (outgoing?.matches("video")) playback = {time:outgoing.currentTime,paused:outgoing.paused};
      reveal = await holdView(s);
      if (!valid(s)) return closeSession(s);
      if (performance.now() >= s.stepUntil) return;
      // Instagram can recycle the row while Chrome takes the snapshot.
      if (target && liveChat) {
        if (!reconnect(s)) return;
        refreshHistory(s,0);
        target = adjacent(s,direction);
        if (!usable(s,target) && !insideGap(s,target)) return;
      }
      s.cover.hidden = false;
      maskChat(s,null);
      s.status.textContent = "";
      if (s.panel && !await dismiss(s)) {
        await restoreViewer(s,playback);
        return reportProblem(s, "Could not return to the chat");
      }
      s.panel = null;
      trace(s,"dismissed",direction);
      if (unlock) {
        // Re-evaluate the scroll container after Instagram restores the
        // thread. It may now be a different ancestor of the same card.
        refreshHistory(s,0);
        if (usable(s,s.current)) Object.assign(s,scopeFor(s.current.element));
        target = await seek(s,direction,EDGE_RETRY_MS,virtual);
        if (target) {
          s.scrollPinned = false;
          s.retryAfter = 0;
        } else if (!s.cancelled) {
          s.edge = {item:s.current,retryAt:performance.now()+COOLDOWN_MS};
        }
      } else {
        refreshHistory(s,0);
        target=adjacent(s,direction);
        if (insideGap(s,target)) {
          trace(s,"remount",direction);
          exposeNeighbour(s,direction);
          await waitFor(s,()=>{
            if (!reconnect(s)) return false;
            refreshHistory(s,direction);
            return usable(s,adjacent(s,direction));
          },1250);
          target=adjacent(s,direction);
        } else if (older && target) await prepareOlder(s,target);
        if (s.cancelled) target = null;
        else if (!usable(s,target)) target = await seek(s,direction);
      }
      if (!valid(s)) return closeSession(s);
      if (target) {
        target = await verifyNeighbour(s,direction);
        trace(s,target?"verified":"gap",direction);
      } else trace(s,"missing",direction);
      if (target && performance.now()<s.stepUntil && await openItem(s,target)) {
        s.hasSwitched = true;
        s.edge = null;
        changed = true;
        s.cover.hidden = true;
      } else {
        await restoreViewer(s,playback);
        if (s.cancelled && s.panel) s.cover.hidden = true;
        else reportProblem(s, target ? "Could not open this item" : "No more items loaded");
      }
    } catch {
      if (!s.cover.hidden) await restoreViewer(s,playback).catch(()=>{});
      reportProblem(s, "Could not switch items");
    } finally {
      try {
        if (valid(s) && visible(s.panel)) maskChat(s,s.panel);
        if (valid(s) && reveal && changed) await reveal(direction);
      }
      catch { /* A replaced player can cancel its animation mid-slide. */ }
      finally {
        try { s.releaseView?.(); } catch { /* The host page can remove the overlay. */ }
        s.loader.remove();
        s.host.removeAttribute("aria-busy");
        s.busy = false;
        s.stepUntil = null;
        trace(s,changed ? "changed" : "unchanged",direction,performance.now()-began);
        const reverse = s.reverse;
        s.reverse = null;
        if (reverse && valid(s) && visible(s.panel)) {
          queueMicrotask(()=>step(s,reverse));
        } else if (valid(s) && !s.cancelled && !s.edge) {
          fillReady(s);
          scheduleFill(s,500);
        }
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
      nav{position:absolute;inset:50% 16px auto auto;transform:translateY(-50%);display:grid;gap:52px;justify-items:end}
      button,output{background:#121920ed;border:1px solid #ffffff36;box-shadow:0 3px 14px #0004;border-radius:26px}
      button{cursor:pointer;pointer-events:auto;display:grid;place-items:center;width:44px;height:44px}
      button:hover,button:focus-visible{color:#0a1b22;background:#50efc3}
      svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
      section{position:absolute;inset:0;background:#101014;pointer-events:auto}
      section[hidden]{display:none}
      canvas{position:absolute;pointer-events:none}
      .stage{position:absolute;overflow:hidden;pointer-events:none}
      output{position:absolute;right:75px;top:50%;transform:translateY(-50%);padding:8px 14px}
      output:empty{display:none}
      pre{position:absolute;top:10px;left:10px;background:#101014f2;padding:12px;border-radius:8px;font:12px/1.5 monospace}
      @media(max-width:600px){nav{right:6px}button{width:38px;height:38px}}
    </style>
    <section hidden><canvas></canvas></section>
    <div class="stage" hidden></div>
    <output role="status"></output>
    <pre hidden></pre>
    <nav aria-label="Shared media">
      <button title="Previous (↑)" aria-label="Previous item"><svg viewBox="0 0 24 24"><path d="M5 15l7-7 7 7"/></svg></button>
      <button title="Next (↓)" aria-label="Next item"><svg viewBox="0 0 24 24"><path d="M5 9l7 7 7-7"/></svg></button>
    </nav>`;
    s.cover = root.querySelector("section");
    s.stage = root.querySelector(".stage");
    s.preview = root.querySelector("canvas");
    s.status = root.querySelector("output");
    s.debug = root.querySelector("pre");
    // Keep the spinner on its own live layer, above the outgoing snapshot.
    const loader = s.loader = document.createElement("div");
    loader.popover = "manual";
    loader.setAttribute("role","status");
    loader.setAttribute("aria-label","Loading");
    loader.style.cssText = "all:initial!important;position:fixed!important;inset:50% 19px auto auto!important;transform:translateY(-50%)!important;width:38px!important;height:38px!important;pointer-events:none!important;view-transition-name:swiper-loader!important;";
    loader.attachShadow({mode:"closed"}).innerHTML = `<style>
      div{display:grid;place-items:center;background:#10171ee6;width:38px;height:38px;border-radius:50%}
      i{width:18px;height:18px;border:3px solid #50efc340;border-top-color:#50efc3;
        border-right-color:#50efc3;border-radius:50%;animation:spin .72s linear infinite}
      @keyframes spin{to{transform:rotate(360deg)}}
      @media(prefers-reduced-motion:reduce){i{animation:none}}
    </style><div><i></i></div>`;
    const stop = () => closeSession(s);
    globalThis.__swiperStopDirect = stop;
    root.querySelectorAll("nav button").forEach((btn,i) => {
      btn.onclick = e => { e.stopPropagation(); if (e.isTrusted) step(s,i ? 1 : -1); };
    });
    document.documentElement.append(host);
    maskChat(s,s.panel);
    host.showPopover();
    const listen = (type,fn) => window.addEventListener(type,fn,{capture:true, passive:false, signal:s.events.signal});
    const editable = e => e.target.isContentEditable || e.target.closest?.('input,textarea,select,[role="textbox"]');
    const active = () => valid(s) && !document.fullscreenElement && (!s.cover.hidden || visible(s.panel));
    s.onKey = e => {
      if (active() && e.isTrusted && !editable(e) && e.key==="F8" && !e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        s.debug.hidden = !s.debug.hidden;
        if (!s.debug.hidden) trace(s,"snapshot");
        return;
      }
      if (e.isTrusted && e.key === "Escape" && s.search) {
        e.preventDefault();
        e.stopImmediatePropagation();
        s.search.cancelled = true;
        s.endWait?.();
        s.reverse = null;
        return;
      }
      if (!active() || !e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || editable(e)) return;
      if (e.key === "Escape") {
        if (!s.cover.hidden) { e.preventDefault(); e.stopImmediatePropagation(); }
        return closeSession(s,true);
      }
      const dir = {ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1}[e.key];
      if (!dir) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) step(s,dir);
    };
    let last = 0, distance = 0, swiped = false;
    s.onWheel = e => {
      if (!valid(s) || document.fullscreenElement || !e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || !e.deltaY ||
          Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (!s.busy && !active()) return;
      if (s.cover.hidden && (inComments(s.panel,e.target) || (s.panel?.contains(e.target) && editable(e)))) {
        distance = 0;
        swiped = false;
        return;
      }
      // Include the backdrop and transparent controls over the Reel.
      e.preventDefault();
      e.stopImmediatePropagation();
      const now = performance.now();
      if (s.busy) {
        if (s.search?.direction === -Math.sign(e.deltaY) && Math.abs(e.deltaY)*(e.deltaMode ? 48 : 1)>=36) {
          step(s,Math.sign(e.deltaY));
        }
        last = now;
        swiped = true;
        distance = e.deltaY;
        return;
      }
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
    };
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
    const checkExit = () => {
      if (session===s && !s.busy && thread()===s.thread && !visible(s.panel) && !viewer(s)) {
        closeSession(s,true);
      }
    };
    // Run before the next paint for the native X, backdrop and Back button.
    listen("click",()=>{ if (!s.busy) requestAnimationFrame(checkExit); });
    navigation.addEventListener("currententrychange",()=>{
      if (!s.busy && thread()===s.thread) requestAnimationFrame(checkExit);
    },{signal:s.events.signal});
    s.monitor = setInterval(() => {
      if (!valid(s)) return stop();
      if (!s.busy && s.panel && !visible(s.panel)) {
        const replacement = viewer(s);
        if (replacement) {
          s.panel = replacement;
          maskChat(s,replacement);
        }
        else if (thread() === s.thread) return closeSession(s,true);
      }
      if (!s.busy && !s.mask?.isConnected && visible(s.panel) && reconnect(s)) maskChat(s,s.panel);
      if (!host.isConnected && document.documentElement) document.documentElement.append(host);
      if (host.isConnected && !host.matches(":popover-open") && !document.fullscreenElement) host.showPopover();
    },250);
  }

  async function begin(context) {
    returning?.abort();
    closeSession(session);
    const s = session = { ...context, events:new AbortController(), assets:new Map(),
      returnDistance:cardPosition(context.scroll,context.current),
      origin:context.current, goal:INITIAL, generation:0, retryAfter:0, log:[] };
    s.panel = await waitFor(s, () => viewer(s), 6500);
    if (!s.panel || !valid(s)) return closeSession(s);
    attach(s);
    scheduleFill(s);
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
