// A chat that grows behind a translucent modal. The site has its own early
// wheel listener and can recreate every message after a failed click.
const {chromium}=require("playwright");
const {PNG}=require("pngjs");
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
    page.setDefaultTimeout(8500);
    await c.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith(".webm"))return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if(!url.pathname.startsWith("/direct/"))return route.fulfill({contentType:"text/html",body:"Preview"});
      return route.fulfill({contentType:"text/html",body:`<!doctype html>
      <style>
        body{margin:0} main{background:red;height:100vh}
        #chat{height:400px;overflow:auto;overflow-anchor:none}
        a{display:block;height:180px;background:orange}
        [role=dialog]{position:fixed;inset:30px 100px;background:#222}
        video{width:350px;height:420px}
        #comments{position:absolute;right:5px;top:10px;width:210px;height:340px;overflow:auto}
        button{position:absolute;top:0;left:0}
      </style>
      <main><div role="log" id="chat"></div><footer>Messages</footer></main>
      <script>
        const chat=document.getElementById("chat");
        window.opened=[];window.closedCount=0;window.leaks=0;
        let total=3,failed=false;
        window.addEventListener("wheel",e=>{
          if(!e.target.closest("#comments")){
            leaks++;
            document.querySelector("[role=dialog]")?.remove();
          }
        },true);
        function render(){
          chat.replaceChildren();
          for(let n=0;n<total;n++){
            const a=document.createElement("a");
            a.href="/reel/r"+n+"/";
            a.textContent="Reel "+n;
            a.onclick=e=>{
              e.preventDefault();
              if(n===6 && !failed){
                failed=true;
                chat.replaceChildren();
                setTimeout(render,5800);
                return;
              }
              opened.push(n);
              const dlg=document.createElement("div");
              dlg.setAttribute("role","dialog");
              dlg.dataset.n=n;
              dlg.innerHTML='<video autoplay loop muted src="/clip.webm"></video>'+
                '<div id="comments"><ul style="height:1000px">Comments</ul></div><button aria-label="Close">X</button>';
              dlg.lastChild.onclick=()=>{closedCount++;dlg.remove()};
              document.body.append(dlg);
            };
            chat.prepend(a);
          }
          chat.scrollTop=chat.scrollHeight;
        }
        render();
        chat.onscroll=()=>{
          if(chat.scrollTop===0 && total<12) {
            total+=3;
            document.querySelector("footer").style.height=total*5+"px";
            render();
          }
        };
      </script>`});
    });
    await page.goto("https://www.instagram.com/direct/t/wheel/");
    const host='[data-swiper="direct"]';
    const ready=async n=>{
      await page.waitForSelector('[role=dialog][data-n="'+n+'"] video');
      await page.waitForSelector(host+":not([aria-busy])");
      assert.equal(await page.locator("[role=dialog]").count(),1);
    };
    const background=async()=>{
      const {data,width}=PNG.sync.read(await page.screenshot());
      const i=4*(width*80+50);
      return data.subarray(i,i+3).toString("hex");
    };
    await page.getByText("Reel 0",{exact:true}).click();
    await ready(0);
    assert.equal(await background(),"101014");
    await page.waitForFunction(()=>total===12);
    assert.equal(await background(),"101014");
    await page.locator("#comments").hover();
    await page.mouse.wheel(0,200);
    await page.waitForFunction(()=>document.querySelector("#comments").scrollTop>0);
    await page.mouse.move(260,200);
    for(let n=1;n<=11;n++){
      await page.mouse.wheel(0,-120);
      if(n===6){
        await page.waitForSelector(host+"[aria-busy]");
        await ready(5);
        await page.mouse.wheel(0,-120);
      }
      if(n===3)for(let k=0;k<4;k++)await page.mouse.wheel(0,-80);
      await ready(n);
      assert.equal(await background(),"101014");
    }
    // At the oldest card the very same video must stay mounted and playing.
    const last=await page.locator("video").elementHandle();
    await page.mouse.wheel(0,-120);
    await page.waitForSelector(host+"[data-searching]");
    await ready(11);
    assert(await last.evaluate(v=>v.isConnected && !v.paused));
    assert.equal(await page.evaluate(()=>leaks),0);
    assert.deepEqual(await page.evaluate(()=>opened),[0,1,2,3,4,5,5,6,7,8,9,10,11]);
    await page.mouse.wheel(0,120);
    await ready(10);
    await page.click('[aria-label="Close"]');
    await page.waitForSelector(host,{state:"detached"});
    assert.equal(await page.locator("[data-swiper-chat]").count(),0);
    assert.equal(await background(),"ffa500");
    assert.deepEqual(errors,[]);
    console.log("Wheel, background, recovery and end of history OK");
  }finally{await c.close();}
})();
