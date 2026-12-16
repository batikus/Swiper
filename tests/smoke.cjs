// Run with Node.js and Playwright's full Chromium build.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const extension = path.resolve("extension");
const output = path.resolve(".test-output");
fs.mkdirSync(output, { recursive: true });

function video(label, color) {
  return `<div style="transform:translate(5px,5px);overflow:hidden;width:300px">
  <video style="width:290px;height:165px" aria-label="${label}" controls muted></video>
  <script>
    {
      const canvas=document.createElement("canvas");
      canvas.width=640;canvas.height=360;
      const paint=canvas.getContext("2d");
      function draw() {
        paint.fillStyle="${color}";
        paint.fillRect(0,0,640,360);
        paint.fillStyle="white";
        paint.font="32px sans-serif";
        paint.fillText("${label}",50,120);
        paint.fillRect(50,150,Date.now()/10%540,5);
      }
      const v=document.currentScript.previousElementSibling;
      v.srcObject=canvas.captureStream(12);
      setInterval(draw,80);draw();
    }
  </script></div>`;
}

async function until(test, name) {
  for (let i=0; i<70; i++) {
    if (await test()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error("Timeout: " + name);
}

(async () => {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, viewport: null,
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension, "--window-size=1100,760"]
  });
  const errors = [];
  context.on("weberror", e => errors.push(e.error().message));
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 5000 });
    const base = worker.url().replace("worker.js", "");
    const state = () => worker.evaluate(async () => {
      const {show}=await chrome.storage.session.get("show");
      const win=show ? await chrome.windows.get(show.current.win) : await chrome.windows.getCurrent();
      return { title: show?.current?.title, count:show?.items.length, mode:win.state };
    });
    const first = context.pages()[0];
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (!url.hostname.endsWith(".test")) return route.continue();
      if (url.pathname === "/clip.webm") return route.fulfill({ contentType:"video/webm", path:path.join(__dirname, "clip.webm") });
      const html = {
        "first.test": video("Ocean", "#156582") + video("Mountain", "#783654") + '<video hidden src="bad"></video>',
        "second.test": '<iframe allowfullscreen src="https://player.test/" style="width:320px;height:200px"></iframe><iframe hidden src="https://player.test/"></iframe>',
        "player.test": video("Forest", "#295948"),
        "third.test": video("Sunset", "#943823"),
        "clip.test": '<video controls style="width:320px;left:8px" src="/clip.webm" aria-label="Clip"></video>'
      }[url.hostname];
      return route.fulfill({ contentType:"text/html", body:'<!doctype html><title>Test</title>' + html });
    });
    await first.goto("http://first.test/");
    const second = await context.newPage();
    await second.goto("https://second.test/");
    const child = second.frames()[1];
    const third = await context.newPage();
    await third.goto("https://third.test/");
    const original = (await state()).mode;
    async function openPopup() {
      const p = await context.newPage();
      await p.goto(base+"popup.html");
      await p.waitForSelector("#refresh:enabled", {timeout:8000});
      console.log(await p.locator("body").innerText());
      return p;
    }
    const p = await openPopup();
    assert.equal(await p.locator(".row").count(),4);
    await p.locator("body").screenshot({path:output+"/popup.png"});
    await p.locator("#start").click();
    async function check(page, frame, title) {
      await until(async () => (await state()).title === title, title);
      await until(() => frame.evaluate(() => {
        const video = document.querySelector("video:popover-open");
        return video && !video.paused && video.offsetWidth === innerWidth && video.offsetHeight === innerHeight;
      }), "playing at viewport size");
      console.log(await state());
      assert.equal((await state()).mode,"fullscreen");
      await page.screenshot({path:output+"/"+title+".png"});
    }
    await check(first,first,"Ocean");
    await third.close();
    await first.keyboard.press("Space");
    await until(()=>first.locator("video").first().evaluate(v=>v.paused),"pause");
    await first.keyboard.press("Space");
    await first.keyboard.press("ArrowDown");
    await check(first,first,"Mountain");
    assert(await first.locator("video").first().evaluate(v=>v.paused && v.controls && v.offsetWidth===290));
    await first.waitForTimeout(500);
    await first.mouse.wheel(0,120);
    await check(second,child,"Forest");
    assert(await second.locator("iframe").first().evaluate(f=>f.offsetWidth===innerWidth));
    assert(await first.locator("video").nth(1).evaluate(v=>v.paused));
    await second.keyboard.press("ArrowDown");
    await check(first,first,"Ocean");
    assert.equal((await state()).count,3);
    await first.keyboard.press("ArrowUp");
    await check(second,child,"Forest");
    await second.keyboard.press("Escape");
    await until(async () => !(await state()).title && (await state()).mode === original, "exit");
    assert(await child.locator("video").evaluate(v=>v.controls && !v.hasAttribute("popover") && v.offsetWidth===290));
    assert(await second.locator("iframe").first().evaluate(f=>f.style.width==="320px"));

    async function launch(page, frame, name) {
      await page.bringToFront();
      const launcher = frame.locator('[data-swiper="launcher"]');
      await launcher.waitFor({timeout:3000});
      await page.screenshot({path:output+"/launcher-"+name+".png"});
      const rect = await launcher.boundingBox();
      await page.mouse.click(rect.x + rect.width/2, rect.y + rect.height/2);
      await check(page,frame,name);
      assert.equal(await launcher.count(),0);
    }
    await first.bringToFront();
    await first.locator("video").nth(1).evaluate(v=>v.requestFullscreen());
    await launch(first,first,"Mountain");
    await first.keyboard.press("ArrowDown");
    await check(first,first,"Ocean");
    await first.keyboard.press("ArrowDown");
    await check(second,child,"Forest");
    await second.keyboard.press("Escape");
    await until(async () => !(await state()).title && (await state()).mode === original, "exit native");
    await child.locator("video").evaluate(v=>{
      const bar = document.createElement("div");
      bar.setAttribute("role","toolbar");
      bar.style.height = "36px";
      v.parentElement.append(bar);
      return v.parentElement.requestFullscreen();
    });
    await launch(second, child, "Forest");
    await second.keyboard.press("Escape");
    await until(async () => !(await state()).title && (await state()).mode === original, "exit toolbar");

    // Move the iframe tab to a second window and start from the second video.
    const otherId = await worker.evaluate(async () => {
      const tab = (await chrome.tabs.query({})).find(t => t.url?.includes("second.test"));
      return (await chrome.windows.create({ tabId:tab.id, focused:false })).id;
    });
    await first.bringToFront();
    const popup = await openPopup();
    await popup.locator(".row").filter({hasText:"Mountain"}).click();
    await popup.locator("#start").click();
    await check(first,first,"Mountain");
    const box = await first.locator("video").nth(1).boundingBox();
    await first.mouse.click(box.width - box.width * .03 - 23, box.height / 2 + 30);
    await check(second,child,"Forest");
    assert.equal(await worker.evaluate(async id => (await chrome.windows.get(id)).state,otherId),"fullscreen");
    await second.keyboard.press("ArrowDown");
    await check(first,first,"Ocean");
    const cdp = await context.newCDPSession(first);
    for (const [type,y] of [["touchStart",400],["touchMove",200],["touchEnd",0]]) {
      await cdp.send("Input.dispatchTouchEvent",{type,touchPoints:y?[{x:250,y}]:[]});
    }
    await check(first,first,"Mountain");
    await first.keyboard.press("Escape");
    await until(async () => !(await state()).title && (await state()).mode === original, "exit second run");
    assert.equal(await worker.evaluate(async id => (await chrome.windows.get(id)).state,otherId),"normal");

    await second.close();
    await first.goto("https://clip.test/");
    await first.waitForFunction(()=>Number.isFinite(document.querySelector("video")?.duration));
    const solo = await openPopup();
    assert.equal(await solo.locator(".row").count(),1);
    await solo.locator("#start").click();
    await check(first,first,"Clip");
    await first.keyboard.press("ArrowRight");
    await until(()=>first.locator("video").evaluate(v=>v.currentTime>=5),"seek");
    await first.keyboard.press("m");
    await until(()=>first.locator("video").evaluate(v=>v.muted),"mute");
    await first.keyboard.press("ArrowDown");
    await first.waitForTimeout(300);
    assert.equal((await state()).mode,"fullscreen");
    await first.keyboard.press("Escape");
    await until(async () => !(await state()).title && (await state()).mode === original, "exit clip");
    assert(await first.locator("video").evaluate(v=>v.controls && v.style.left === "8px" && v.offsetWidth===320 && v.currentTime>=5));
    assert.deepEqual(errors,[]);
    console.log("OK");
  } catch (e) {
    for(const w of context.serviceWorkers()) console.log(await w.evaluate(async()=>await chrome.storage.session.get()));
    console.log(errors);
    throw e;
  } finally { await context.close(); }
})();
