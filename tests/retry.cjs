// Instagram can allow loading behind the first dialog and suspend it later.
// The initial batch ends at #4. Opening the player cancels any in-flight page.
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
        main>a,main>[role=button]{display:block;width:200px;height:180px}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const chat=document.querySelector("main");
        const mode=location.pathname.split("/")[3];
        window.opened=[];window.requests=0;
        if(mode==="reverse") {
          chat.style.cssText="display:flex;flex-direction:column-reverse";
        }
        let total=0,pending=null;
        function add(limit){
          const height=chat.scrollHeight;
          while(total<limit){
            const n=total++;
            const clip=mode==="clips";
            const a=document.createElement(clip?"div":"a");
            if(clip){
              a.setAttribute("role","button");
              a.setAttribute("aria-roledescription","message");
              a.innerHTML='<a href="/profile_'+n+'/">author_'+n+'</a><span role="img" aria-label="Clip">Clip</span>';
            }else{
              a.href="/reel/private_key_"+n+"/";
              a.textContent="Sensitive_message_"+n;
            }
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
            a.style.flexShrink="0";
            if(mode==="reverse")chat.append(a);
            else chat.prepend(a);
          }
          // In column-reverse the origin is the bottom. Adding older rows
          // above the viewport already keeps the previous preview in place.
          if(mode!=="reverse")chat.scrollTop+=chat.scrollHeight-height;
        }
        add(mode==="private_thread"?3:4);
        chat.scrollTop=chat.scrollHeight;
        chat.onscroll=()=>{
          const edge=mode==="reverse"?chat.clientHeight-chat.scrollHeight:0;
          if(!opened.length || chat.scrollTop>edge+1 || pending)return;
          if(total===3){add(4);return;}
          if((mode==="private_thread" || mode==="clips") && (opened.at(-1)!==total-1 || total>=8))return;
          if(document.querySelector("[role=dialog]") || total>=12)return;
          requests++;
          if(mode==="skeleton") {
            const slot=document.createElement("section");
            slot.setAttribute("aria-busy","true");
            slot.innerHTML='<a href="/reel/placeholder/">Waiting</a>';
            slot.onclick=e=>{e.preventDefault();opened.push(-1)};
            chat.prepend(slot);
            pending=setTimeout(()=>{
              slot.remove();
              pending=null;
              add(total+4);
            },2050);
            return;
          }
          pending=setTimeout(()=>{pending=null;add(total+(mode==="private_thread"?2:4));},900);
        };
      </script>`});
    });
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
    for (const mode of ["normal","reverse","skeleton"]) {
      await page.goto("https://www.instagram.com/direct/t/"+mode+"/");
      await page.getByText("Sensitive_message_0",{exact:true}).click();
      await check(0);
      await page.mouse.move(260,200);
      for(let n=1;n<11;n++){
        await swipe();
        await check(n);
      }
      assert.deepEqual(await page.evaluate(()=>opened),Array.from({length:11},(_,n)=>n));
      assert.equal(await page.evaluate(()=>requests),2,mode+" page request count");
      console.log(mode,"4 → 5 and 8 → 9 in one swipe OK");
    }
    // No indicator and no post permalink, only a share with a profile link.
    // The fourth player must open first before Direct accepts another page.
    await page.goto("https://www.instagram.com/direct/t/clips/");
    await page.locator('[role="button"]').last().click();
    await check(0);
    for(let n=1;n<=5;n++){
      await page.keyboard.press("ArrowUp");
      await page.waitForSelector('[role=dialog][data-n="'+n+'"]');
      await check(n);
    }
    assert.deepEqual(await page.evaluate(()=>opened),[0,1,2,3,4,5]);
    assert.equal(await page.evaluate(()=>requests),1);
    assert.equal(trace.filter(line=>line.includes("edge-retry")).length,1);
    console.log("Clip without progressbar recovered in one key press OK");
    trace.length=0;
    await page.goto("https://www.instagram.com/direct/t/private_thread/");
    await page.getByText("Sensitive_message_0",{exact:true}).click();
    await page.waitForFunction(()=>total===4);
    await page.mouse.move(260,200);
    for(let n=1;n<=7;n++){
      if(n===4)await page.evaluate(()=>{
        // A permanent progressbar also appears in Direct when no request
        // is pending. The next page only loads with the dialog closed.
        const loader=document.createElement("span");
        loader.setAttribute("role","progressbar");
        loader.textContent="…";
        chat.append(loader);
      });
      await swipe();
      await check(n);
    }
    assert.deepEqual(await page.evaluate(()=>opened),[0,1,2,3,4,5,6,7]);
    assert.equal(trace.filter(line=>line.includes("edge-retry")).length,2);
    console.log("Automatic retry after 4 and 6 in one swipe OK");
    // At a real end even a permanent progressbar must not keep busy set.
    await swipe();await check(7);
    const restored=await page.locator("video").elementHandle();
    await swipe();await check(7);
    await swipe();await check(7);
    assert(await restored.evaluate(v=>v.isConnected && !v.paused));
    assert.equal(trace.filter(line=>line.includes("edge-retry")).length,3);
    assert.equal(trace.filter(line=>line.includes("cooldown")).length,2);
    // A late response must bypass cooldown and open the adjacent card.
    await page.evaluate(()=>add(10));
    await swipe();await check(8);
    assert.equal(trace.filter(line=>line.includes("edge-retry")).length,3);
    assert(!trace.some(line=>/private_|Sensitive_|instagram\.com/.test(line)));
    assert.deepEqual(errors,[]);
    console.log("Bounded end, cooldown and anonymous diagnostics OK");
  }finally{await c.close();}
})();
