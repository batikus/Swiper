// Same conversation, native close. The scroll position used to load older
// rows is deliberately in a large empty spacer, far from the opening card.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const c=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,reducedMotion:"reduce",viewport:{width:840,height:600},
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  try {
    const page=c.pages()[0], errors=[];
    c.on("weberror",e=>errors.push(String(e.error())));
    page.setDefaultTimeout(5000);
    await c.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith(".webm"))return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if(!url.pathname.startsWith("/direct/"))return route.fulfill({contentType:"text/html",body:"Preview"});
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        main{height:420px;overflow:auto;overflow-anchor:none;display:flex;flex-direction:column}
        main.reverse{flex-direction:column-reverse}
        main>*{flex:none}
        main button{height:180px;width:180px}
        [role=dialog]{position:fixed;inset:30px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const url=location.pathname, reverse=url.includes("reverse");
        let chat=document.querySelector("main");
        const empty=()=>reverse?-4600:1200;
        function render(){
          const next=document.createElement("main");
          next.setAttribute("role","log");
          if(reverse)next.className="reverse";
          for(let n=0;n<9;n++){
            const el=document.createElement("button");
            el.dataset.messageId=n;
            el.textContent="Reel "+n;
            el.setAttribute("aria-label",el.textContent);
            el.onclick=()=>openCard(n);
            if(reverse) next.append(el); else next.prepend(el);
          }
          const spacer=document.createElement("div");
          spacer.style.height="7000px";
          spacer.setAttribute("role","progressbar");
          if(reverse)next.append(spacer);else next.prepend(spacer);
          chat.replaceWith(next);chat=next;
        }
        function openCard(n){
          const dlg=document.createElement("div");
          dlg.setAttribute("role","dialog");
          dlg.dataset.n=n;
          dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video><button aria-label="Close">X</button>';
          dlg.lastChild.onclick=e=>{
            dlg.remove();
            history.replaceState({},"",url);
            if(!e.isTrusted && !window.escaping)return;
            chat.scrollTop=empty();
            if(url.includes("remount")){
              chat.replaceChildren();
              setTimeout(()=>{render();chat.scrollTop=empty()},180);
              setTimeout(()=>{chat.scrollTop=empty()},460);
            }
          };
          document.body.append(dlg);
          history.pushState({},"","/p/r"+n+"/");
        }
        document.addEventListener("keydown",e=>{
          if(e.key==="Escape"){
            window.escaping=true;
            document.querySelector("[role=dialog] button")?.click();
          }
        });
        render();
        chat.scrollTop=chat.scrollHeight;
      </script>`});
    });
    const ready=n=>page.waitForFunction(n=>document.querySelector('[role=dialog]')?.dataset.n===String(n)&&
      document.querySelector('[data-swiper="direct"]:not([aria-busy])'),n);
    for (const mode of ["normal","reverse","remount","reverse-remount"]){
      await page.goto("https://www.instagram.com/direct/t/"+mode+"/");
      await page.getByText("Reel 0",{exact:true}).click();
      await ready(0);
      for (let n=1;n<=4;n++){await page.keyboard.press("ArrowUp");await ready(n);}
      await page.keyboard.press("ArrowDown");await ready(3);
      await page.waitForFunction(()=>Math.abs(chat.scrollTop-empty())<3300);
      if(mode.startsWith("reverse"))await page.keyboard.press("Escape");
      else await page.click('[aria-label="Close"]');
      await page.waitForSelector("[data-swiper]",{state:"detached"});
      await page.waitForTimeout(650);
      const offset=await page.evaluate(()=>{
        const box=chat.getBoundingClientRect();
        const row=chat.querySelector('[data-message-id="3"]').getBoundingClientRect();
        return (row.top+row.bottom-box.top-box.bottom)/2;
      });
      assert(Math.abs(offset)<3,mode+" distance to last viewed card: "+offset);
      await page.mouse.move(110,220);
      await page.mouse.wheel(0,-120);
      await page.waitForTimeout(250);
      assert(await page.evaluate(()=>Math.abs(chat.querySelector('[data-message-id="3"]').getBoundingClientRect().top-
        chat.getBoundingClientRect().top-120)>50),"user scroll was overridden");
      console.log(mode,"OK");
    }
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
})();
