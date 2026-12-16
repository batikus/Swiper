// Direct may pause history requests, pin scrollTop, or detach the thread
// entirely while a post is open. Start with only three mounted previews.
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
        main{height:400px;overflow:auto;overflow-anchor:none;background:red}
        a{display:block;height:180px}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const chat=document.querySelector("main"), mode=location.pathname.split("/")[3];
        const url=location.pathname;
        window.opened=[];
        let total=0,pending=false;
        function add(){
          const end=total+3;
          while(total<end){
            const n=total++;
            const a=document.createElement("a");
            a.href="/reel/r"+n+"/";
            a.textContent="Reel "+n;
            a.onclick=e=>{
              e.preventDefault();
              opened.push(n);
              const dlg=document.createElement("div");
              dlg.setAttribute("role","dialog");
              dlg.dataset.n=n;
              dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video><button aria-label="Close">X</button>';
              dlg.lastChild.onclick=()=>{
                dlg.remove();
                history.replaceState({},"",url);
                if(!chat.isConnected)document.body.append(chat);
              };
              document.body.append(dlg);
              history.pushState({},"","/p/r"+n+"/");
              if(mode==="detach")chat.remove();
            };
            chat.prepend(a);
          }
          chat.scrollTop=540;
          pending=false;
        }
        add();
        chat.onscroll=()=>{
          if(!chat.isConnected || chat.scrollTop>1 || pending || total>=12)return;
          if(document.querySelector("[role=dialog]")){
            if(mode==="pin")chat.scrollTop=chat.scrollHeight;
            return;
          }
          pending=true;
          setTimeout(add,180);
        };
      </script>`});
    });
    for (const mode of ["paused","pin","detach"]){
      await page.goto("https://www.instagram.com/direct/t/"+mode+"/");
      await page.getByText("Reel 0",{exact:true}).click();
      const ready=async n=>{
        await page.waitForSelector('[role=dialog][data-n="'+n+'"] video');
        await page.waitForSelector('[data-swiper="direct"]:not([aria-busy])');
      };
      await ready(0);
      await page.mouse.move(260,200);
      const ids=[0,1,2,3,4,5,6,7,8,9,10,9,8,7,6,5,4,3,2,1,0];
      for (let i=1;i<ids.length;i++){
        if(mode==="pin")await page.keyboard.press(ids[i]>ids[i-1]?"ArrowUp":"ArrowDown");
        else await page.mouse.wheel(0,ids[i]>ids[i-1]?-120:120);
        await ready(ids[i]);
      }
      assert.deepEqual(await page.evaluate(()=>opened),ids);
      assert.equal(await page.evaluate(()=>total),12);
      if (mode==="paused") {
        // Reverse both before and after the cover takes over. A real user
        // must be able to leave a slow search without dismissing the post.
        for(const covered of [false,true]) {
          // Start each cancellation with an empty buffer. Returning to 2
          // after the reversal now prepares the next batch during the switch.
          await page.goto("https://www.instagram.com/direct/t/paused/");
          await page.getByText("Reel 2",{exact:true}).click();
          await ready(2);
          await page.mouse.move(260,200);
          await page.mouse.wheel(0,-120);
          await page.waitForSelector("[data-swiper][data-searching]");
          if(covered) await page.waitForFunction(()=>!document.querySelector("[role=dialog]") &&
            document.querySelector("[data-swiper][data-searching]"));
          await page.mouse.wheel(0,120);
          await ready(1);
          assert.equal(await page.locator('[aria-label="Loading"]').count(),0);
          await page.mouse.wheel(0,-120);
          await ready(2);
          await page.waitForFunction(()=>total>3);
          await page.mouse.wheel(0,-120);
          await ready(3);
        }
        console.log("Reverse during search OK");
      }
      console.log(mode,"OK");
    }
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
})();
