// All instagram.com requests are intercepted. No login, network or real DM data.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const ext = path.resolve("extension");
(async () => {
  const c = await chromium.launchPersistentContext("",{
    channel:"chromium",headless:true,
    args:["--disable-extensions-except="+ext,"--load-extension="+ext]
  });
  const errors = [];
  c.on("weberror",e=>errors.push(String(e.error())));
  try {
    const page = c.pages()[0];
    page.setDefaultTimeout(7500);
    page.on("console",msg=>{ if(msg.type()==="error") console.log(msg.text()); });
    await c.route("**/*",route=>{
      const url = new URL(route.request().url());
      if (url.pathname.endsWith(".webm")) return route.fulfill({contentType:"video/webm",path:path.join(__dirname,"clip.webm")});
      if (url.pathname.endsWith(".svg")) return route.fulfill({contentType:"image/svg+xml",
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#325568"/><text x="90" y="180" fill="white" font-size="32">'+url.pathname.slice(1,-4)+'</text></svg>'});
      if (/\/(reels?|p)\//.test(url.pathname)) return route.fulfill({contentType:"text/html",body:"Preview"});
      if (!url.pathname.startsWith("/direct/")) return route.abort();
      return route.fulfill({contentType:"text/html", body:`<!doctype html>
        <style>
          #chat{height:400px;width:500px;overflow-y:auto;overflow-anchor:none}
          .row{height:190px} .row img{height:160px;width:160px}
          [role=dialog]{position:fixed;inset:0;background:#111;display:grid;place-items:center}
          [role=dialog] img,[role=dialog] video{width:500px}
          [aria-label=Chiudi]{position:fixed;top:10px;right:10px}
        </style>
        <nav><img src="/outside.svg"></nav>
        <main><div id="chat" role="log"></div></main>
        <script>
          const chat = document.querySelector("#chat");
          let page=0, busy=false;
          function row(id,type) {
            const row=document.createElement("div");
            row.className="row";
            row.dataset.messageId=id;
            if(!type){ row.innerText="Text"; return row; }
            const el=document.createElement(type==="reel" ? "a" : "div");
            if(type==="reel")el.href="/reel/"+id+"/";
            else el.setAttribute("role","button");
            el.id=id;
            el.innerHTML='<img src="/'+id+'.svg">';
            el.onclick=e=>{
              e.preventDefault();
              const panel=document.createElement("div");
              panel.setAttribute("role","dialog");
              panel.dataset.current=id;
              panel.innerHTML='<button aria-label="Chiudi">X</button>'+
                (type==="reel"?'<video controls muted autoplay src="/demo.webm"></video>':'<img src="/'+id+'.svg">');
              panel.querySelector("button").onclick=()=>panel.remove();
              document.body.append(panel);
            };
            row.append(el);
            return row;
          }
          chat.append(row("middle","photo"),row("new","reel"),row("last","photo"));
          chat.scrollTop=100;
          chat.onscroll=()=>{
            if(chat.scrollTop>1 || page>=3 || busy)return;
            busy=true;
            setTimeout(()=>{
              const height=chat.scrollHeight;
              page++;
              chat.prepend(row("txt"+page),page===2?row("text"):row("old"+page,"reel"),row("other"+page));
              chat.dataset.page=page;
              chat.scrollTop=chat.scrollHeight-height;
              busy=false;
            },page===2 ? 4200 : 180);
            if (page===2) {
              const spinner = document.createElement("span");
              spinner.setAttribute("role","progressbar");
              spinner.style.position="absolute";
              spinner.textContent="Loading…";
              chat.append(spinner);
              setTimeout(()=>spinner.remove(),4300);
            }
          };
        </script>`});
    });
    async function check(id) {
      await page.waitForSelector('[role=dialog][data-current="'+id+'"]');
      await page.waitForSelector('[data-swiper="direct"]:not([aria-busy])');
      await page.waitForTimeout(140);
      assert.equal(await page.locator("[role=dialog]").count(),1);
      console.log("Direct",id,await page.locator("#chat").getAttribute("data-page"));
    }
    await page.goto("https://www.instagram.com/direct/t/123/");
    await page.click("#middle img");
    await check("middle");
    await page.screenshot({path:".test-output/direct.png"});
    await page.keyboard.press("ArrowRight");
    await check("new");
    await page.mouse.move(640,350);
    await page.mouse.wheel(0,-120);
    await check("middle");
    await page.keyboard.press("ArrowUp");
    await check("old1");
    await page.keyboard.press("ArrowUp");
    await check("old3");
    assert.equal(await page.locator("#chat").getAttribute("data-page"),"3");
    for (const id of ["old1","middle","new","last"]) {
      await page.keyboard.press("ArrowDown");
      await check(id);
    }
    // At the latest message a permanent spinner should not initiate another
    // history load, close the current viewer or freeze rendering.
    await page.evaluate(()=>{
      chat.scrollTop=chat.scrollHeight;
      const progress=document.createElement("div");
      progress.setAttribute("role","progressbar");
      chat.prepend(progress);
      document.querySelector("[role=dialog]").dataset.original="yes";
    });
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-swiper="direct"][aria-busy]').count(),0);
    assert.equal(await page.locator('[role=dialog][data-original=yes]').count(),1);
    assert.equal(await page.evaluate(()=>document.adoptedStyleSheets.length),0);
    await page.click('[aria-label="Chiudi"]');
    await page.waitForSelector('[data-swiper="direct"]',{state:"detached"});
    await page.click("#new img");
    await check("new");
    await page.evaluate(()=>history.pushState({},"","/direct/t/456/"));
    await page.waitForSelector('[data-swiper="direct"]',{state:"detached"});

    // Replace the entire message window on every load. Between two Reels
    // the site displays only text, with the same scrollHeight as before.
    await page.goto("https://www.instagram.com/direct/t/987/");
    await page.evaluate(()=>{
      chat.onscroll=null;
      function render(n) {
        chat.dataset.page=n;
        const content = n===1 ? row("text") : row("same"+n,n ? "reel" : "photo");
        chat.replaceChildren(row("before"+n),content,row("after"+n),row("more"+n));
        chat.scrollTop=150;
      }
      render(0);
      chat.onscroll=()=>{
        const n = Number(chat.dataset.page);
        const next = chat.scrollTop <= 1 ? n+1 : chat.scrollTop >= 359 ? n-1 : n;
        if (next === n || next < 0 || next > 2 || busy) return;
        busy=true;
        setTimeout(()=>{render(next); busy=false;},150);
      };
    });
    await page.click("#same0 img");
    await check("same0");
    await page.keyboard.press("ArrowUp");
    await check("same2");
    await page.keyboard.press("ArrowDown");
    await check("same0");
    await page.keyboard.press("ArrowUp");
    await check("same2");
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await check("same2");
    await page.keyboard.press("ArrowUp");
    await page.waitForSelector("[data-swiper][data-searching]");
    await page.waitForTimeout(200);
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-swiper]:not([aria-busy])",{timeout:700});
    await check("same2");
    await page.keyboard.press("ArrowDown");
    await check("same0");

    // A Direct card links to /author/reel/ID, but opens a /p/ID modal on
    // pointerdown. The real close control is a sibling of the dialog.
    await page.goto("https://www.instagram.com/direct/t/222/");
    await page.evaluate(()=>{
      window.addEventListener("keydown", event => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") event.stopImmediatePropagation();
      },true);
      chat.onscroll=null;
      function card(id) {
        const el = document.createElement("a");
        el.href="/creator.name/reel/"+id+"/";
        el.style="display:block;width:200px;height:150px";
        el.innerHTML='<img width="200" height="150" src="/'+id+'.svg">';
        el.onclick=e=>{
          e.preventDefault();
          history.pushState({},"","/p/"+id+"/");
          const modal = document.createElement("div");
          modal.innerHTML='<button aria-label="Chiudi">X</button><div role="dialog" style="inset:100px" data-current="'+id+'">'+
            '<article style="display:flex"><div style="position:relative"><video muted autoplay src="/demo.webm"></video>'+
            '<div class="over-video" style="position:absolute;inset:0"></div></div>'+
            '<div style="width:290px"><header>Autore</header>'+
            '<div id="comments" style="height:150px;overflow:auto"><ul><li style="height:500px">Risposta</li></ul></div>'+
            '<textarea placeholder="Add a comment"></textarea></div></article></div>';
          modal.querySelector("button").style.zIndex="99";
          modal.querySelector("button").onclick=()=>{
            modal.remove();
            history.replaceState({},"","/direct/t/222/");
          };
          document.body.append(modal);
        };
        return el;
      }
      const front=card("Latest_2");
      chat.replaceChildren(card("First-1"),front);
      const overlay=document.createElement("div");
      overlay.id="transparent";
      overlay.style="position:absolute;inset:0";
      overlay.onpointerdown=()=>front.click();
      front.style.position="relative";
      front.append(overlay);
    });
    await page.click("#transparent");
    await check("Latest_2");
    const comments = page.locator("#comments");
    await comments.hover();
    await page.mouse.wheel(0,120);
    await page.waitForFunction(()=>document.querySelector("#comments")?.scrollTop > 0);
    await page.mouse.wheel(0,-600);
    await page.waitForFunction(()=>document.querySelector("#comments")?.scrollTop === 0);
    await page.mouse.wheel(0,-120);
    await check("Latest_2");
    await page.locator("#comments li").evaluate(el=>el.style.height="20px");
    await comments.hover();
    await page.mouse.wheel(0,-120);
    await check("Latest_2");
    await page.locator("header").hover();
    await page.mouse.wheel(0,-120);
    await check("Latest_2");
    await page.locator("textarea").focus();
    await page.keyboard.press("ArrowUp");
    await check("Latest_2");
    await page.locator("textarea").blur();
    await page.locator(".over-video").hover();
    await page.mouse.wheel(0,-40);
    await check("First-1");
    await page.mouse.move(35,400);
    await page.mouse.wheel(0,120);
    await check("Latest_2");
    await comments.hover();
    await page.keyboard.press("ArrowUp");
    await check("First-1");
    await page.keyboard.press("ArrowDown");
    await check("Latest_2");

    // A thumbnail can be a plain role=button inside an accessible message.
    // Instagram can briefly show the inbox and rerender the thread on close.
    await page.goto("https://www.instagram.com/direct/t/333/");
    await page.evaluate(()=>{
      chat.onscroll=null;
      function render() {
        chat.replaceChildren();
        for(const id of ["older","recent"]) {
          const row = document.createElement("div");
          row.setAttribute("aria-roledescription","message");
          row.innerHTML='<a href="/creator/">Creator</a><div role="button" style="width:220px;height:165px">'+
            (id==="recent" ? '<img width="220" height="140" src="/recent.svg">' : "")+
            '<span>Creator · '+id+'</span></div>';
          const card = row.querySelector('[role=button]');
          card.id = id;
          card.onclick=()=>{
            history.pushState({},"","/p/"+id+"/");
            const modal = document.createElement("div");
            modal.innerHTML='<div role="button"><svg aria-label="Chiudi"></svg></div>'+
              '<div role="dialog" data-current="'+id+'"><article><div aria-label=""></div><video muted autoplay src="/demo.webm"></video></article></div>';
            modal.firstElementChild.onclick=()=>{
              modal.remove();
              history.replaceState({},"","/direct/inbox/");
              setTimeout(()=>{
                history.replaceState({},"","/direct/t/333/");
                render();
              },360);
            };
            document.body.append(modal);
          };
          chat.append(row);
        }
      }
      render();
    });
    await page.click("#recent img");
    await check("recent");
    await page.keyboard.press("ArrowUp");
    await check("older");
    await page.keyboard.press("ArrowDown");
    await check("recent");
    const screen = page.viewportSize();
    await page.mouse.click(screen.width-38,screen.height/2-48);
    await check("older");
    // A site can remove the overlay host or replace its dialog while rendering.
    await page.evaluate(()=>{
      document.querySelector('[data-swiper="direct"]').remove();
      const panel = document.querySelector('[role="dialog"]');
      panel.replaceWith(panel.cloneNode(true));
    });
    await check("older");
    await page.keyboard.press("ArrowDown");
    await check("recent");
    // If Instagram ignores the close, keep the current Reel and allow retry.
    await page.evaluate(()=>{
      const close = document.querySelector('[role=dialog]').previousElementSibling;
      const closeNormally = close.onclick;
      close.onclick = () => { close.onclick=closeNormally; };
      history.replaceState({},"","/direct/t/333/");
    });
    await page.keyboard.press("ArrowUp");
    await page.locator('[data-swiper="direct"][aria-label*="Could not return to the chat"]').waitFor({timeout:8500});
    await check("recent");
    await page.keyboard.press("ArrowUp");
    await check("older");
    assert.deepEqual(errors,[]);
    console.log("OK");
  } catch(e) { console.log(errors); throw e; }
  finally {await c.close();}
})();
