// Run against synthetic pages only. The Direct suite separately checks activation.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const manifest = require("../extension/manifest.json");
const ext = path.resolve("extension");

(async () => {
  for (const key of ["permissions", "host_permissions", "background", "action", "commands"]) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.equal(manifest.content_scripts.length, 1);
  const [script] = manifest.content_scripts;
  assert.deepEqual(script.matches, [
    "https://www.instagram.com/*", "https://instagram.com/*", "https://m.instagram.com/*"
  ]);
  assert.deepEqual(script.js, ["instagram.js"]);
  assert.ok(!script.all_frames);

  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext]
  });
  try {
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/clip.webm") {
        return route.fulfill({ contentType: "video/webm", path: path.join(__dirname, "clip.webm") });
      }
      const embed = url.hostname === "video.test"
        ? '<iframe allowfullscreen src="https://embed.test/"></iframe>' : "";
      return route.fulfill({ contentType: "text/html", body:
        '<video muted loop src="/clip.webm"></video>' +
        '<button onclick="document.querySelector(\'video\').requestFullscreen()">Play</button>' + embed });
    });
    const other = context.pages()[0];
    await other.goto("https://other.test/");
    await other.locator("video").evaluate(video => video.play());
    const page = await context.newPage();
    for (const url of ["https://video.test/", "https://www.instagram.com/reel/demo/"]) {
      await page.goto(url);
      for (const frame of page.frames()) {
        await frame.getByRole("button", { name: "Play" }).click();
        await frame.waitForFunction(() => document.fullscreenElement?.tagName === "VIDEO");
        await page.mouse.move(300, 240);
        await page.mouse.wheel(0, -180);
        await page.keyboard.press("ArrowDown");
        await page.waitForTimeout(400);
        assert.equal(await frame.locator("[data-swiper]").count(), 0);
        assert.ok(await page.evaluate(() => document.hasFocus() && !!document.fullscreenElement));
        assert.equal(await other.locator("video").evaluate(video => video.paused), false);
        assert.equal(page.url(), url);
        await page.evaluate(() => document.exitFullscreen());
      }
    }
    assert.equal(context.serviceWorkers().length, 0);
    console.log("OK: no launcher, tab switching or worker in fullscreen, including embedded video.");
  } finally {
    await context.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
