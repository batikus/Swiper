// Lightweight entry point. The cross-tab scan starts only after a real click.
(() => {
  let clear, retry;
  function refresh(attempt = 0) {
    clearTimeout(retry);
    clear?.();
    clear = null;
    let container = document.fullscreenElement;
    while (container?.shadowRoot?.fullscreenElement) container = container.shadowRoot.fullscreenElement;
    if (!container || container.matches("iframe,frame")) return;
    const videos = container.matches("video") ? [container] : [...container.querySelectorAll("video")];
    const visible = videos.filter(v => v.clientWidth && v.clientHeight && v.checkVisibility({checkVisibilityCSS:true}));
    const video = visible.sort((a,b) => b.clientWidth*b.clientHeight - a.clientWidth*a.clientHeight)[0];
    if (!video) {
      if (attempt < 8) retry = setTimeout(() => refresh(attempt + 1), 250);
      return;
    }
    const bar = container.querySelector(".ytp-right-controls,.vjs-control-bar,.plyr__controls,.jw-button-container,[role=toolbar]");
    const inline = bar && bar.clientWidth > 100 && bar.clientHeight >= 24;
    const host = document.createElement("div");
    const root = host.attachShadow({mode:"closed"});
    host.setAttribute("data-swiper", "launcher");
    host.style.cssText = "all:initial!important;pointer-events:auto!important;" +
      (inline ? "display:inline-flex!important;vertical-align:middle!important;align-items:center!important;margin-inline:6px!important;flex:none!important;height:100%!important;" :
        "position:fixed!important;inset:auto 3vw 78px auto!important;width:max-content!important;height:auto!important;display:block!important;");
    root.innerHTML = `<style>
      button{display:flex;align-items:center;gap:6px;font:650 14px/1 system-ui,sans-serif;
        background:#50efc3;color:#0c1c23;border:0;border-radius:20px;cursor:pointer;
        height:${inline ? "28px":"36px"};padding:0 14px;box-shadow:0 2px 12px #0005}
      button:hover,button:focus-visible{background:#b0ffeb}
      svg{width:16px;height:20px}
    </style>
    <button title="Browse videos across open tabs">
      <svg viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5l4-3 4 3M4 15l4 3 4-3"/><path d="M6 7l5 3-5 3z" fill="currentColor"/></svg>
      <span>Swiper</span>
    </button>`;
    const button = root.querySelector("button");
    const label = root.querySelector("span");
    let timer;
    function reveal() {
      if (inline) return;
      clearTimeout(timer);
      host.style.removeProperty("opacity");
      host.style.setProperty("pointer-events","auto","important");
      if (!video.paused && !button.disabled) timer = setTimeout(() => {
        if (button.matches(":hover,:focus-visible")) return;
        host.style.setProperty("opacity","0","important");
        host.style.setProperty("pointer-events","none","important");
      }, 3200);
    }
    const events = new AbortController();
    clear = () => {
      clearTimeout(timer);
      events.abort();
      host.remove();
      if (globalThis.__swiperStartVideo === video) delete globalThis.__swiperStartVideo;
    };
    if (inline) bar.prepend(host);
    else {
      host.popover = "manual";
      (container === video ? document.documentElement : container).append(host);
      host.showPopover();
      const options = {capture:true, signal:events.signal};
      if (container === video) {
        // Chrome paints a popover over a fullscreen <video> but hit-tests
        // the video itself. Only intercept a click inside the visible button.
        window.addEventListener("click", event => {
          if (!event.composedPath().includes(video) || host.style.opacity === "0") return;
          const box = host.getBoundingClientRect();
          if (event.clientX >= box.left && event.clientX <= box.right &&
              event.clientY >= box.top && event.clientY <= box.bottom) activate(event);
        }, options);
      }
      for (const type of ["pointermove","pointerdown","keydown"]) window.addEventListener(type, reveal, options);
      for (const type of ["play","pause"]) video.addEventListener(type, reveal, options);
      reveal();
    }
    button.addEventListener("click", activate);
    async function activate(event) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted || button.disabled) return;
      button.disabled = true;
      label.textContent = "Searching…";
      reveal();
      globalThis.__swiperStartVideo = video;
      try {
        const response = await chrome.runtime.sendMessage({action:"fromPlayer"});
        if (response.error) throw new Error(response.error);
      } catch (error) {
        label.textContent = error.message.slice(0, 40);
        setTimeout(() => { label.textContent = "Swiper"; button.disabled = false; reveal(); }, 2300);
      } finally {
        if (globalThis.__swiperStartVideo === video) delete globalThis.__swiperStartVideo;
      }
    }
  }
  document.addEventListener("fullscreenchange", () => refresh(), true);
})();
