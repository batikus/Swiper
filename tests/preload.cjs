// No real Instagram account. Initially only three cards exist in the DOM.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const context=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,viewport:{width:800,height:640},
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  const errors=[];
  context.on("weberror",e=>errors.push(String(e.error())));
  try {
    const page=context.pages()[0];
    const prefetched=new Set();
    page.setDefaultTimeout(12000);
    await context.route("**/*",route=>{
      const url=new URL(route.request().url());
      if (url.pathname.startsWith("/reel/")) {
        prefetched.add(url.pathname);
        return route.fulfill({contentType:"text/html",body:"<p>Preview</p>"});
      }
      if (url.pathname==="/direct-video.webm") prefetched.add(url.pathname);
      if (url.pathname.endsWith(".webm")) return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if (url.pathname.endsWith(".svg")) return route.fulfill({contentType:"image/svg+xml",
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#326582"/></svg>'});
      if (!url.pathname.startsWith("/direct/")) return route.abort();
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
        <style>
         #chat{height:320px;width:420px;overflow:auto;overflow-anchor:none}
         a{display:block;width:160px;height:120px}
         [role=dialog]{position:fixed;inset:0;background:#111;display:grid;place-items:center}
         [role=dialog] video{width:460px}
        </style>
        <main><div id="chat"></div></main>
        <script>
        const chat=document.getElementById("chat");
        window.opened=[];
        let cursor=0,waiting=false,loads=0;
        function add(){
          const group=document.createElement("section");
          group.setAttribute("role","list");
          if (loads===2) {
            group.innerHTML='<div style="height:400px">Solo testo</div>';
          } else {
            for(let i=0;i<3;i++) {
              const n=cursor++;
              const a=document.createElement("a");
              a.href="/reel/r"+n+"/";
              a.id="r"+n;
              a.innerHTML='<img width="160" height="120" src="/r'+n+'.svg">';
              if (n===6) a.innerHTML='<video width="160" height="120" preload="none" src="/direct-video.webm"></video>';
              a.onclick=e=>{
                e.preventDefault();
                opened.push(n);
                history.pushState({},"","/p/r"+n+"/");
                const dlg=document.createElement("div");
                dlg.setAttribute("role","dialog");
                dlg.dataset.n=n;
                dlg.innerHTML='<video autoplay muted loop src="/clip.webm"></video><button aria-label="Close">X</button>';
                dlg.lastChild.onclick=()=>{
                  dlg.remove();
                  history.replaceState({},"","/direct/t/876/");
                };
                document.body.append(dlg);
              };
              group.prepend(a);
            }
            if (loads===5) group.prepend(Object.assign(document.createElement("a"),{
              href:"/p/photo/",innerHTML:'<img width="160" height="120" alt="Photo" src="/photo.svg">'
            }));
          }
          const h=chat.scrollHeight;
          chat.prepend(group);
          chat.scrollTop+=chat.scrollHeight-h;
          chat.dataset.loaded=cursor;
          waiting=false;
        }
        add();
        chat.scrollTop=chat.scrollHeight;
        chat.onscroll=()=>{
          if(chat.scrollTop>1 || waiting || cursor>=42 ||
              !chat.checkVisibility({checkOpacity:true}))return;
          waiting=true; loads++;
          setTimeout(add,loads===1?650:150);
        };
        </script>`});
    });
    const ready=n=>page.waitForFunction(n=>document.querySelector('[role=dialog]')?.dataset.n===String(n)&&
      document.querySelector('[data-swiper="direct"]:not([aria-busy])'),n);
    const count=()=>page.locator('head link[rel=prefetch]').count();
    const filled=n=>page.waitForFunction(n=>document.querySelectorAll('head link[rel=prefetch]').length>=n,n);
    await page.goto("https://www.instagram.com/direct/t/876/");
    assert.equal(await page.locator("#chat a").count(),3);
    await page.click("#r0");
    await ready(0);
    const initial=await page.locator("video").elementHandle();
    await filled(20);
    await page.waitForTimeout(300);
    assert.equal(await count(),20);
    assert.equal(prefetched.size,20);
    assert(prefetched.has("/direct-video.webm") && prefetched.has("/reel/r20/"));
    assert(await initial.evaluate(el=>el.isConnected && !el.paused));
    assert.deepEqual(await page.evaluate(()=>opened),[0]);
    console.log("Prepared",await count(),"from three initial rows, browser requests",prefetched.size);
    for(let i=1;i<=10;i++) {
      await page.keyboard.press("ArrowUp");
      await ready(i);
      if (i===9) { await page.waitForTimeout(300); assert.equal(await count(),20); }
    }
    await filled(30);
    assert.equal(await count(),30);
    assert.deepEqual(await page.evaluate(()=>opened),Array.from({length:11},(_,i)=>i));
    assert.equal(await page.locator('[aria-label="Loading"]').count(),0);
    console.log("At ten",await count(),"browser requests",prefetched.size);
    await page.keyboard.press("ArrowUp");
    await ready(11);
    await page.click('[aria-label="Close"]');
    await page.waitForSelector("[data-swiper]",{state:"detached"});
    assert.equal(await count(),0);

    // Virtualized conversation: at most three cards are mounted at once.
    // Rebuild every node, retaining neither DOM references nor a common row.
    await page.goto("https://www.instagram.com/direct/t/876/");
    await page.evaluate(()=>{
      chat.onscroll=null;
      let section=0, pending=false;
      function render(n){
        section=n;
        const group=document.createElement("section");
        group.setAttribute("role","list");
        for(let i=0;i<3;i++){
          const number=n*3+i;
          const a=document.createElement("a");
          a.href="/reel/v"+number+"/";
          a.id="v"+number;
          a.innerHTML='<img width="160" height="120" src="/v'+number+'.svg">';
          a.onclick=e=>{
            e.preventDefault();
            opened.push(number);
            const dlg=document.createElement("div");
            dlg.setAttribute("role","dialog");
            dlg.dataset.n=number;
            dlg.innerHTML='<video autoplay muted loop src="/clip.webm"></video><button aria-label="Close">X</button>';
            dlg.lastChild.onclick=()=>dlg.remove();
            document.body.append(dlg);
          };
          group.prepend(a);
        }
        chat.replaceChildren(group);
        chat.scrollTop=20;
        pending=false;
      }
      render(0);
      chat.onscroll=()=>{
        const bottom=chat.scrollTop+chat.clientHeight>=chat.scrollHeight-1;
        const next=chat.scrollTop===0 ? section+1 : bottom ? section-1 : section;
        if (pending || next<0 || next===section || next>10) return;
        pending=true;
        setTimeout(()=>render(next),140);
      };
    });
    await page.click("#v0");
    await ready(0);
    await filled(20);
    assert.equal(await page.locator("#chat a").count(),3);
    await page.waitForSelector("#v0");
    let pos=0;
    for (const n of [1,2,3,4,3,2,1,0]) {
      await page.keyboard.press(n>pos?"ArrowUp":"ArrowDown");
      try { await ready(n); } catch (error) {
        console.log("Expected",n,await page.evaluate(()=>({opened, current:chat.querySelector("a").id,top:chat.scrollTop,
          state:document.querySelector("[data-swiper]")?.outerHTML})));
        throw error;
      }
      pos=n;
    }
    assert.deepEqual(await page.evaluate(()=>opened),[0,1,2,3,4,3,2,1,0]);
    console.log("Virtualized navigation OK");
    assert.deepEqual(errors,[]);
    console.log("OK");
  } finally {await context.close();}
})();
