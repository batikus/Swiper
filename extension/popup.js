const get = selector => document.querySelector(selector);
const start = get("#start"), refresh = get("#refresh"), list = get("#list");
let items = [], index = 0, running = false;

function select(i) {
  index = i;
  for (const [j, row] of [...list.children].entries()) row.setAttribute("aria-pressed", i === j);
  list.children[i].scrollIntoView({ block: "nearest" });
}

function duration(seconds) {
  if (!seconds) return "";
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0"));
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.join(":");
}

async function scan() {
  refresh.disabled = start.disabled = true;
  list.replaceChildren();
  get("#status").textContent = "Looking for videos in open tabs…";
  try {
    const result = await chrome.runtime.sendMessage({ action: "scan" });
    if (result.error) throw new Error(result.error);
    running = !!result.running;
    get("#start span").textContent = running ? "Exit full screen" : "Start in full screen";
    if (running) {
      get("#status").textContent = "Playing in full screen.";
      start.disabled = false;
      return;
    }
    items = result.items;
    if (!items.length) {
      get("#status").textContent = "No videos available. Play a video in a tab, then refresh the list. Make sure the extension can access the site.";
      return;
    }
    get("#status").textContent = items.length === 1 ? "1 video found" :
      items.length + " videos found · Choose a starting video";
    const seen = new Map();
    items.forEach((v, i) => {
      const row = get("template").content.firstElementChild.cloneNode(true);
      const n = (seen.get(v.tab) || 0) + 1;
      seen.set(v.tab, n);
      row.querySelector(".index").textContent = i + 1;
      row.querySelector("strong").textContent = v.title;
      row.querySelector("small").textContent = v.site + (n > 1 ? " · Video " + n : "") + (v.playing ? " · Playing" : "");
      row.querySelector(".time").textContent = duration(v.duration);
      row.title = v.title;
      row.onclick = () => select(i);
      list.append(row);
    });
    select(Math.max(0, items.findIndex(v => v.tab === result.activeTab)));
    start.disabled = false;
  } catch {
    get("#status").textContent = "Scan failed. Click Refresh list to try again.";
  } finally {
    refresh.disabled = false;
  }
}

refresh.onclick = scan;
start.onclick = async () => {
  start.disabled = refresh.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage(running ? { action: "stop" } : { action: "start", items, index });
    if (response.error) throw new Error(response.error);
    window.close();
  } catch (error) {
    get("#status").textContent = error.message;
    refresh.disabled = false;
  }
};
scan();
