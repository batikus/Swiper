// Simulated Direct: three recycled rows and a clipped inner list, then a
// photo-only thread. All navigation and media requests stay in the fixture.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const c=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,reducedMotion:"reduce",
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  try {
    const page=c.pages()[0], errors=[];
    page.setDefaultTimeout(7500);
    c.on("weberror",e=>errors.push(String(e.error())));
    await c.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith(".webm"))return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if(url.pathname.endsWith(".svg"))return route.fulfill({contentType:"image/svg+xml",
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="indigo"/></svg>'});
      if(!url.pathname.startsWith("/direct/"))return route.fulfill({contentType:"text/html",body:"Preview"});
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        #chat{overflow-y:auto;height:330px;width:420px;overflow-anchor:none}
        section{overflow:hidden;height:510px}
        section>*{display:block;width:200px;height:176px}
        [role=dialog]{position:fixed;inset:0;display:grid;place-items:center;background:#111}
        article>*{width:380px}
      </style>
      <main><div id="chat"><section role="list"></section></div></main>
      <script>
        const chat=document.getElementById("chat"),list=chat.firstChild;
        const photos=location.pathname.includes("photos");
        window.opened=[];
        let current=0,pending=false;
        for(let i=0;i<3;i++) {
          const el=document.createElement(photos ? "div" : "a");
          el.onclick=e=>{
            e.preventDefault();
            const n=Number(el.dataset.messageId);
            opened.push(n);
            history.pushState({},"","/p/item"+n+"/");
            const modal=document.createElement("div");
            modal.setAttribute("role","dialog");
            modal.dataset.n=n;
            modal.innerHTML='<button aria-label="Chiudi">X</button><article>'+
              (isPhoto(n)?'<img alt="Photo" src="/p'+n+'.svg">':'<video autoplay muted loop src="/clip.webm"></video>')+
              '</article>';
            modal.firstChild.onclick=()=>{
              modal.remove();
              history.replaceState({},"","/direct/t/"+(photos?"photos":"mixed")+"/");
            };
            document.body.append(modal);
          };
          list.prepend(el);
        }
        function isPhoto(n){return photos || n>=3 && n%3!==2}
        function render(group) {
          current=group;
          [...list.children].forEach((el,i)=>{
            const n=group*3+2-i;
            el.dataset.messageId=n;
            el.id="item"+n;
            if(photos) {
              el.setAttribute("role","link");
              el.setAttribute("aria-label",n%2?"Post inviato da autore":"Carosello di foto");
              el.innerHTML='<div style="width:200px;height:170px;background-image:url(/post'+n+'.svg)"></div>';
            } else {
              el.href="/author/"+(isPhoto(n)?"p":"reel")+"/item"+n+"/";
              el.innerHTML=(isPhoto(n)?'<img width="20" height="20" alt="Profile picture" src="/avatar.svg">':'')+
                '<img width="170" height="160" alt="'+(isPhoto(n)?"Foto":"Reel")+'" src="/thumb'+n+'.svg">';
            }
          });
          chat.scrollTop=90;
          pending=false;
        }
        render(0);
        chat.onscroll=()=>{
          const next=chat.scrollTop<=1?current+1:chat.scrollTop>=179?current-1:current;
          if(pending||next<0||next===current||next>11)return;
          pending=true;
          setTimeout(()=>render(next),125);
        };
      </script>`});
    });
    for (const kind of ["mixed","photos"]) {
      await page.goto("https://www.instagram.com/direct/t/"+kind+"/");
      await page.click("#item0");
      const ready=async n=>{
        await page.waitForSelector('[role=dialog][data-n="'+n+'"] article '+(kind==="photos"||n>=3 && n%3!==2?"img":"video"));
        await page.waitForSelector('[data-swiper="direct"]:not([aria-busy])');
      };
      await ready(0);
      if(kind==="mixed") await page.waitForSelector('head link[rel=prefetch]',{state:"attached"});
      const ids=[0,1,2,3,4,5,6,7,8,9,10,9,8,7,6,5,4,3,2,1,0];
      for(let i=1;i<ids.length;i++){
        if(i===5||i===11) {
          // Reverse or advance while a background page is outstanding.
          await page.waitForFunction(()=>pending && chat.scrollTop===0);
        }
        await page.keyboard.press(ids[i]>ids[i-1]?"ArrowUp":"ArrowDown");
        try { await ready(ids[i]); } catch (error) {
          console.log(kind,"expected",ids[i],await page.evaluate(()=>({
            opened,current,top:chat.scrollTop,status:document.querySelector("[data-swiper]")?.getAttribute("aria-label")
          })));
          throw error;
        }
      }
      assert.deepEqual(await page.evaluate(()=>opened),ids);
      assert.equal(await page.locator('[aria-label="Loading"]').count(),0);
      console.log(kind,"OK");
    }
    assert.deepEqual(errors,[]);
  } finally {await c.close();}
})();
