// Reproduce a list that stops accepting pagination behind the fifth Reel.
// The final swipe must neither close nor rewind the active player.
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
    const page=c.pages()[0], errors=[];
    c.on("weberror",e=>errors.push(String(e.error())));
    page.setDefaultTimeout(7500);
    await c.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith(".webm"))return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if(!url.pathname.startsWith("/direct/"))return route.fulfill({contentType:"text/html",body:"Preview"});
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        main{height:400px;overflow:auto;overflow-anchor:none}
        a,.card{display:block;width:200px;height:180px}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const chat=document.querySelector("main"),mode=location.pathname.split("/")[3];
        window.opened=[];
        let total=0,pending=false;
        function row(n,placeholder=false){
          const el=document.createElement("section");
          el.dataset.messageId="mid-"+n;
          const link=document.createElement(placeholder?"div":"a");
          if(!placeholder)link.href="/reel/r"+n+"/";
          else link.setAttribute("role","button");
          link.className="card";
          link.setAttribute("aria-label","Reel "+n);
          link.textContent="Reel "+n;
          if(mode==="nested" && n===4){
            el.className="card";
            el.setAttribute("role","button");
            el.setAttribute("aria-label","Reel "+n);
          }
          el.append(link);
          el.onclick=e=>{
            e.preventDefault();
            opened.push(n);
            const dlg=document.createElement("div");
            dlg.setAttribute("role","dialog");
            dlg.dataset.n=n;
            dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video><button aria-label="Close">X</button>';
            dlg.lastChild.onclick=()=>{
              dlg.remove();
              if(mode==="hydrate" && n===4) {
                chat.querySelector('[data-message-id="mid-5"]').replaceWith(row(5));
              }
            };
            document.body.append(dlg);
          };
          return el;
        }
        function add(limit){
          while(total<limit){chat.prepend(row(total,mode==="hydrate" && total===5));total++}
          chat.scrollTop=chat.scrollHeight;
          pending=false;
        }
        add(mode==="hydrate"||mode==="nested"?9:5);
        chat.onscroll=()=>{
          // Requests can only start while the conversation is unlocked.
          if(mode!=="locked" || chat.scrollTop>1 || pending || total>=9 || document.querySelector("[role=dialog]"))return;
          pending=true;
          setTimeout(()=>add(9),150);
        };
      </script>`});
    });
    for (const mode of ["end","locked","hydrate","nested"]){
      await page.goto("https://www.instagram.com/direct/t/"+mode+"/");
      await page.getByText("Reel 0",{exact:true}).click();
      const ready=async n=>{
        await page.waitForSelector('[data-swiper="direct"]:not([aria-busy])');
        assert.equal(await page.locator("[role=dialog]").getAttribute("data-n"),String(n),mode+" expected "+n);
      };
      await ready(0);
      await page.mouse.move(260,200);
      const last=mode==="end"?4:8;
      for(let n=1;n<=last;n++){
        await page.mouse.wheel(0,-120);
        await page.waitForTimeout(210);
        await ready(n);
        if(mode==="locked" && n===4)assert.equal(await page.evaluate(()=>total),9);
      }
      if(mode==="end"){
        const player=await page.locator("video").elementHandle();
        await page.mouse.wheel(0,-120);
        await page.waitForTimeout(210);
        await ready(4);
        assert(await player.evaluate(v=>v.isConnected && !v.paused),"Last Reel was dismissed");
        assert.equal(await page.locator('[aria-label="Loading"]').count(),0);
      }
      assert.deepEqual(await page.evaluate(()=>opened),Array.from({length:last+1},(_,n)=>n));
      console.log(mode,"OK");
    }
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
})();
