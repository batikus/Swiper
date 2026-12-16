// Sample the rendered output during a delayed Reel-to-Reel switch.
// The chat is bright red and the viewer is colored, to detect even short leaks.
const {chromium} = require("playwright");
const {PNG} = require("pngjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const c=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,viewport:{width:800,height:500},
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  try {
    const page=c.pages()[0];
    page.setDefaultTimeout(5000);
    page.on("console",m=>console.log(m.text()));
    await c.route("**/*",route=>route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        body{background:red}
        [role=log]{height:220px;overflow:auto}
        [role=log] button{width:180px;height:180px}
        article{position:fixed;inset:0;background:#d9b670}
        video{width:480px;height:500px;background:black}
        [aria-label=Close]{position:fixed;right:5px;top:5px}
      </style>
      <main role="log"><button aria-label="Reel A">A</button><button aria-label="Reel B">B</button></main>
      <script>
      for(const button of document.querySelectorAll("button")) button.onclick=()=>{
        const id=button.textContent;
        const panel=document.createElement("article");
        panel.setAttribute("role","dialog");
        panel.dataset.id=id;
        panel.innerHTML='<video autoplay muted playsinline></video><button aria-label="Close">X</button>';
        const video=panel.firstElementChild;
        const canvas=document.createElement("canvas");
        canvas.width=480; canvas.height=500;
        const ctx=canvas.getContext("2d");
        ctx.fillStyle=id==="A"?"#20bce0":"#d8633d";
        function draw(){ctx.fillRect(0,0,480,500)}
        const interval=setInterval(draw,35);
        panel.lastElementChild.onclick=()=>{
          clearInterval(interval);
          panel.remove();
          history.replaceState({},"","/direct/t/345/");
        };
        document.body.append(panel);
        history.pushState({},"","/p/"+id+"/");
        setTimeout(()=>{video.srcObject=canvas.captureStream(24);draw()},id==="A"?1250:5);
      }
      </script>`}));
    await page.goto("https://www.instagram.com/direct/t/345/");
    const host='[data-swiper="direct"]';
    await page.getByText("B",{exact:true}).click();
    await page.waitForSelector(host);
    await page.waitForFunction(()=>document.querySelector("video")?.readyState>=2);
    await page.waitForTimeout(100);
    // At the latest message do not even dismiss the player. A search that
    // has to traverse more text must be cancellable while playback continues.
    const original=await page.locator("video").elementHandle();
    const time=await original.evaluate(v=>v.currentTime);
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(250);
    assert(await original.evaluate((v,t)=>v.isConnected && !v.paused && v.currentTime>t,time));
    assert.equal(await page.locator(host+"[aria-busy]").count(),0);
    await page.evaluate(()=>{
      const log=document.querySelector('[role=log]');
      const text=document.createElement("div");
      text.style.height="7000px";
      log.append(text);
    });
    await page.keyboard.press("ArrowDown");
    await page.waitForSelector(host+"[data-searching]");
    await page.waitForTimeout(220);
    await page.screenshot({path:".test-output/loading.png"});
    await page.keyboard.press("Escape");
    await page.waitForSelector(host+":not([aria-busy])",{timeout:650});
    assert(await original.evaluate(v=>v.isConnected && !v.paused));
    assert.equal(await page.evaluate(()=>document.querySelector('[role=log]').scrollTop),0);
    await page.evaluate(()=>{
      const log=document.querySelector('[role=log]');
      log.lastElementChild.remove();
    });
    function colors(bytes){
      const {width,data}=PNG.sync.read(bytes);
      const pixel=x=>data.subarray((width*210+x)*4,(width*210+x)*4+3).toString("hex");
      return [pixel(200),pixel(570)];
    }
    const before=colors(await page.screenshot());
    console.log("Before",before);
    const samples=[];
    const cdp=await c.newCDPSession(page);
    cdp.on("Page.screencastFrame",e=>{
      cdp.send("Page.screencastFrameAck",{sessionId:e.sessionId}).catch(()=>{});
      samples.push(colors(Buffer.from(e.data,"base64")));
    });
    await cdp.send("Page.startScreencast",{format:"png",everyNthFrame:1});
    await page.keyboard.press("ArrowUp");
    await page.waitForSelector('[data-id="A"]');
    await page.waitForSelector('[aria-label="Loading"]:popover-open');
    const detectSlide = direction => page.waitForFunction(dir=>{
      const frames = document.querySelector("video")?.getAnimations()
        .flatMap(a=>a.effect.getKeyframes()) || [];
      return frames.some(frame=>frame.translate?.includes(dir===1?" 100%":"-100%"));
    },direction);
    const previousSlide = detectSlide(-1);
    const info=await page.evaluate(()=>document.getAnimations().map(a=>[a.animationName,a.playState]));
    console.log("Transition",info);
    for(let i=0;i<4;i++){
      await page.waitForTimeout(140);
      const png=await page.screenshot(i===1?{path:".test-output/transition.png"}:{});
      samples.push(colors(png));
    }
    await page.waitForSelector(host+":not([aria-busy])");
    await previousSlide;
    await cdp.send("Page.stopScreencast");
    const after=colors(await page.screenshot());
    console.log("Frames",samples.length,Array.from(new Set(samples.map(s=>s.join("/")))));
    console.log("After",after);
    assert.notEqual(before[0],after[0]);
    assert.equal(before[1],"d9b670");
    assert(samples.length>=4);
    for(const [video,side] of samples) {
      assert.equal(side,before[1],"The comments column blinked");
      assert(Math.abs(parseInt(video.slice(0,2),16)+parseInt(video.slice(4),16)-260)<30,"Chat or blank frame: "+video);
    }
    assert.equal(await page.evaluate(()=>document.getAnimations().some(a=>a.animationName==="swiperCrossfade")),false);
    assert.equal(await page.evaluate(()=>performance.getEntriesByType("navigation").length),1);
    await page.keyboard.press("ArrowDown");
    await page.waitForSelector('[data-id="B"]');
    await detectSlide(1);
    await page.waitForSelector(host+":not([aria-busy])");
    assert.deepEqual(colors(await page.screenshot()),before);
    await page.keyboard.press("ArrowUp");
    await page.waitForSelector('[data-id="A"]');
    await page.keyboard.press("Escape");
    await page.waitForSelector(host,{state:"detached"});
    await page.waitForFunction(()=>!document.getAnimations().some(a=>a.animationName==="swiperCrossfade"));
    assert.equal(await page.evaluate(()=>document.adoptedStyleSheets.length),0);
    console.log("OK");
  } finally {await c.close();}
})();
