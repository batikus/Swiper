// Instagram can allow loading behind the first dialog and suspend it later.
// The short handoff is not always enough for the next page to arrive.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const c=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,viewport:{width:800,height:500},
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  try {
    const page=c.pages()[0], errors=[], trace=[];
    c.on("weberror",e=>errors.push(String(e.error())));
    page.on("console",m=>{if(m.type()==="debug" && m.text().startsWith("[Swiper:Direct]"))trace.push(m.text());});
    page.setDefaultTimeout(7500);
    await c.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith(".webm"))return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if(!url.pathname.startsWith("/direct/"))return route.fulfill({contentType:"text/html",body:"Preview"});
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        main{height:400px;overflow:auto;overflow-anchor:none}
        a{display:block;width:200px;height:180px}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const chat=document.querySelector("main");
        window.opened=[];window.requests=0;
        let total=0,pending=null;
        function add(limit){
          const height=chat.scrollHeight;
          while(total<limit){
            const n=total++;
            const a=document.createElement("a");
            a.href="/reel/private_key_"+n+"/";
            a.textContent="Sensitive_message_"+n;
            a.onclick=e=>{
              e.preventDefault();
              clearTimeout(pending);pending=null;
              opened.push(n);
              const dlg=document.createElement("div");
              dlg.setAttribute("role","dialog");
              dlg.dataset.n=n;
              dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video><button aria-label="Close">X</button>';
              dlg.lastChild.onclick=()=>dlg.remove();
              document.body.append(dlg);
            };
            chat.prepend(a);
          }
          chat.scrollTop+=chat.scrollHeight-height;
        }
        add(3);
        chat.scrollTop=chat.scrollHeight;
        chat.onscroll=()=>{
          if(chat.scrollTop>1 || pending)return;
          if(total===3){add(4);return;}
          if(document.querySelector("[role=dialog]") || total>=8)return;
          requests++;
          pending=setTimeout(()=>{pending=null;add(total+2);},900);
        };
      </script>`});
    });
    await page.goto("https://www.instagram.com/direct/t/private_thread/");
    const idle='[data-swiper="direct"]:not([aria-busy])';
    const check=async n=>{
      await page.waitForSelector(idle);
      assert.equal(await page.locator("[role=dialog]").getAttribute("data-n"),String(n));
      assert.equal(await page.locator('[aria-label="Loading"]').count(),0);
    };
    const swipe=async()=>{
      await page.mouse.wheel(0,-120);
      await page.waitForTimeout(210);
    };
    await page.getByText("Sensitive_message_0",{exact:true}).click();
    await page.waitForFunction(()=>total===4);
    await page.mouse.move(260,200);
    for(let n=1;n<=7;n++){
      if(n===4 || n===6){
        const player=await page.locator("video").elementHandle();
        await swipe();
        await check(n-1);
        assert(await player.evaluate(v=>v.isConnected && !v.paused));
        if(n===4)await page.evaluate(()=>{
          const loader=document.createElement("span");
          loader.setAttribute("role","progressbar");
          loader.textContent="…";
          chat.append(loader);
        });
      }
      await swipe();
      await check(n);
    }
    assert.deepEqual(await page.evaluate(()=>opened),[0,1,2,3,4,5,6,7]);
    console.log("Retry after 4 and 6 OK");
    // At a real end even a permanent progressbar must not keep busy set.
    await swipe();await check(7);
    await swipe();await check(7);
    const before=await page.evaluate(()=>opened.length);
    await swipe();await check(7);
    assert.equal(await page.evaluate(()=>opened.length),before);
    assert(trace.some(line=>line.includes("edge-retry")));
    assert(!trace.some(line=>/private_|Sensitive_|instagram\.com/.test(line)));
    assert.deepEqual(errors,[]);
    console.log("Bounded end, cooldown and anonymous diagnostics OK");
  }finally{await c.close();}
})();
