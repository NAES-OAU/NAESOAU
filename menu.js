/* NAES-OAU shared sidebar, Events & Tickets shortcut and global theme switch. */
(function(){
  var root=document.documentElement,body=document.body;
  var menu=document.getElementById("menu"),btn=document.getElementById("menuBtn"),scrim=document.getElementById("scrim"),close=document.getElementById("menuClose");
  function addNavLink(href,label,icon,marker){
    if(!menu)return;
    var a=menu.querySelector('a[href="'+href+'"]');
    if(!a){a=document.createElement("a");a.href=href;var foot=menu.querySelector(".drawer-foot");menu.insertBefore(a,foot||null);}
    a.classList.add("naes-nav-event");
    if(marker)a.setAttribute("aria-current","page");
    if(!a.querySelector(".naes-menu-icon")){a.textContent="";var i=document.createElement("span");i.className="naes-menu-icon";i.textContent=icon;a.appendChild(i);a.appendChild(document.createTextNode(label));}
  }
  addNavLink("events.html","Events & Tickets","🎟",/\/events(\.html)?$/i.test(location.pathname));
  addNavLink("portal.html","My Portal","☺",/\/portal(\.html)?$/i.test(location.pathname));
  if(/\/admin\.html$/i.test(location.pathname)||/\/event-admin\.html$/i.test(location.pathname))addNavLink("event-admin.html","Event Management","▣",/\/event-admin\.html$/i.test(location.pathname));
  var hasThemeSwitch=!!document.querySelector(".theme-switch");
  var style=document.createElement("style");style.textContent='.naes-menu-icon{width:28px;height:28px;display:inline-grid;place-items:center;flex:none;border-radius:9px;background:#f1eafa;color:#35105e;font-size:16px;margin-right:9px}.drawer a.naes-nav-event{display:flex;align-items:center}.drawer a.naes-nav-event[aria-current="page"]{background:#f1eafa;color:#35105e}header #themeToggle{display:inline-grid;place-items:center;flex:none;width:40px;height:40px;min-width:40px;padding:0;margin-left:auto;border:1px solid #e5ddef;border-radius:50%;background:#fff;color:#35105e;font-size:19px;cursor:pointer}header #themeToggle:focus-visible{outline:3px solid #d5a83d;outline-offset:3px}';document.head.appendChild(style);
  var theme=null;
  if(!hasThemeSwitch){
    theme=document.getElementById("themeToggle");
    if(!theme){theme=document.createElement("button");theme.id="themeToggle";theme.type="button";theme.textContent="☾";theme.setAttribute("aria-label","Switch to dark mode");theme.setAttribute("aria-pressed","false");theme.title="Switch to dark mode";if(btn&&btn.parentNode)btn.parentNode.insertBefore(theme,btn.nextSibling);else{var h=document.querySelector("header");if(h)h.appendChild(theme);}}
    function apply(mode){var dark=mode==="dark";body.setAttribute("data-theme",dark?"dark":"light");theme.textContent=dark?"☀":"☾";theme.setAttribute("aria-pressed",dark?"true":"false");theme.setAttribute("aria-label",dark?"Switch to light mode":"Switch to dark mode");theme.title=dark?"Switch to light mode":"Switch to dark mode";var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=dark?"#171522":"#35105E";}
    var saved="light";try{saved=localStorage.getItem("naes-theme-mode")||localStorage.getItem("naes-home-theme")||"light";}catch(e){}apply(saved);
    if(!theme.dataset.naesThemeBound){theme.dataset.naesThemeBound="1";theme.addEventListener("click",function(){var next=body.getAttribute("data-theme")==="dark"?"light":"dark";apply(next);try{localStorage.setItem("naes-theme-mode",next);}catch(e){}});}
  }
  if(!btn||!menu||!scrim||!close)return;
  function isOpen(){return root.classList.contains("menu-open");}
  function setOpen(open,returnFocus){root.classList.toggle("menu-open",open);btn.setAttribute("aria-expanded",open?"true":"false");btn.setAttribute("aria-label",open?"Close menu":"Open menu");if(open)close.focus();else if(returnFocus)btn.focus();}
  btn.addEventListener("click",function(){setOpen(!isOpen(),true)});close.addEventListener("click",function(){setOpen(false,true)});scrim.addEventListener("click",function(){setOpen(false,true)});menu.addEventListener("click",function(e){if(e.target.closest("a"))setOpen(false,false)});
  document.addEventListener("keydown",function(e){if(!isOpen())return;if(e.key==="Escape"){setOpen(false,true);return;}if(e.key!=="Tab")return;var f=menu.querySelectorAll("a[href],button:not([disabled])");if(!f.length)return;var first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
  window.addEventListener("pageshow",function(){setOpen(false,false)});
})();