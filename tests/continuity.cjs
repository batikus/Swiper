// Direct may render a distant preview before the rows next to the current
// post, and may stop requesting older rows until the user scrolls away.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const ext=path.resolve("extension");
(async()=>{
  const c=await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,reducedMotion:"reduce",viewport:{width:800,height:640},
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
        main{height:460px;overflow:auto;overflow-anchor:none}
        a,.preview{display:block;height:160px;width:210px}
        .preview a{height:20px}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
      </style>
      <main role="log"></main>
      <script>
        const chat=document.querySelector("main");
        const clips=location.pathname.includes("clips");
        const gap=location.pathname.includes("gap"),recycled=location.pathname.includes("recycled");
        window.opened=[];
        let total=0,stuck=false,armed=false,recoveries=0;
        function row(n){
          const a=document.createElement(clips?"div":"a");
          a.id="r"+n;
          if(clips){
            a.className="preview";
            a.setAttribute("role","button");
            a.setAttribute("aria-roledescription","message");
            a.innerHTML='<a href="/author'+n+'/">Author '+n+'</a><span role="img" aria-label="Clip"></span>';
          }else{
            a.href="/reel/r"+n+"/";
            a.textContent="Reel "+n;
          }
          a.onclick=e=>{
            e.preventDefault();
            opened.push(n);
            const dlg=document.createElement("div");
            dlg.setAttribute("role","dialog");
            dlg.dataset.n=n;
            dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video><button aria-label="Close">X</button>';
            dlg.lastChild.onclick=()=>{
              dlg.remove();
              if(clips && n===2 && !document.querySelector("#r3")){
                // The old button has no media URL. Hydration replaces it
                // and mounts an extra, nearer card between the same anchors.
                const slot=document.createElement("div");
                slot.style.height="180px";
                document.querySelector("#r2").before(slot);
                setTimeout(()=>{
                  const loaded=row(4);
                  loaded.style.backgroundImage="url(/thumb4.jpg)";
                  document.querySelector("#r4").replaceWith(loaded);
                  slot.replaceWith(row(3));
                },100);
              }
              // Keep both ends mounted, but unmount the middle window until
              // the chat actually scrolls after the viewer is dismissed.
              if(clips && n===5 && opened.includes(8) && document.querySelector("#r4")){
                const slot=document.createElement("div");
                slot.style.height="160px";
                document.querySelector("#r4").replaceWith(slot);
                chat.onscroll=()=>{
                  if(document.querySelector("[role=dialog]"))return;
                  chat.onscroll=null;
                  setTimeout(()=>slot.replaceWith(row(4)),90);
                };
              }
              if(gap && n===2 && !document.querySelector("#r3")){
                // The old candidate stays connected. Its nearer neighbours
                // appear only after Direct remounts the conversation.
                const pending=document.createElement("div");
                pending.setAttribute("role","progressbar");
                pending.style.height="640px";
                if(recycled) {
                  chat.replaceChildren(row(8),row(7),pending);
                  setTimeout(()=>pending.replaceWith(row(6),row(5),row(4),row(3)),180);
                }else{
                  document.querySelector("#r2").before(pending);
                  setTimeout(()=>pending.replaceWith(row(6),row(5),row(4),row(3)),180);
                }
              }
              if(recycled && n===3 && !document.querySelector("#r2"))chat.append(row(2),row(1),row(0));
            };
            document.body.append(dlg);
          };
          return a;
        }
        function add(limit){
          const before=chat.scrollHeight;
          while(total<limit)chat.prepend(row(total++));
          chat.scrollTop+=chat.scrollHeight-before;
        }
        if(clips){
          add(9);
          document.querySelector("#r3").remove();
          const loader=document.createElement("div");
          loader.setAttribute("role","progressbar");
          loader.style.height="1px";
          chat.prepend(loader);
        }else if(gap){
          add(3);
          chat.prepend(row(8),row(7));
        }else{
          add(6);
          chat.onscroll=()=>{
            if(stuck && chat.scrollTop>400)armed=true;
            if(chat.scrollTop>1 || total>=54)return;
            if(total===24 || total===36){
              if(!armed){stuck=true;return;}
              stuck=armed=false;
              recoveries++;
            }
            add(total+6);
          };
        }
        chat.scrollTop=chat.scrollHeight;
      </script>`});
    });
    for (const mode of ["clips","gap","gap-recycled","long"]){
      await page.goto("https://www.instagram.com/direct/t/"+mode+"/");
      await page.click("#r0");
      const ready=async n=>{
        await page.waitForSelector('[data-swiper="direct"]:not([aria-busy])');
        assert.equal(await page.locator("[role=dialog]").getAttribute("data-n"),String(n));
      };
      await ready(0);
      if(mode==="long")await page.waitForFunction(()=>total>=24);
      await page.mouse.move(260,200);
      const ids=[0];
      const last=mode==="long"?42:8;
      for(let n=1;n<=last;n++)ids.push(n);
      for(let n=last-1;n>=0;n--)ids.push(n);
      for(let i=1;i<ids.length;i++){
        if(mode!=="long"){
          await page.mouse.wheel(0,ids[i]>ids[i-1]?-120:120);
          await page.waitForTimeout(200);
        }else await page.keyboard.press(ids[i]>ids[i-1]?"ArrowUp":"ArrowDown");
        await ready(ids[i]);
      }
      assert.deepEqual(await page.evaluate(()=>opened),ids);
      if(mode==="long")assert.equal(await page.evaluate(()=>recoveries),2);
      console.log(mode,ids.length-1,"steps in order OK");
    }
    assert.deepEqual(errors,[]);
  }finally{await c.close();}
})();
