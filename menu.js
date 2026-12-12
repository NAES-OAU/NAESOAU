/* NAES-OAU shared sidebar and Day/Night switch, used by every page. */
(function(){
  var root=document.documentElement,body=document.body;
  var menu=document.getElementById("menu"),btn=document.getElementById("menuBtn"),scrim=document.getElementById("scrim"),close=document.getElementById("menuClose");
  var path=location.pathname.split("/").pop().replace(/\.html$/i,"")||"index";
  var GROUPS=[
    ["",[["index","Home","⌂"],["welcome","Welcome","☺"],["about","About","ⓘ"]]],
    ["Students",[["register","Register","✎"],["pay","Pay Dues","₦"],["receipt","Receipt","▤"],["verify","Verify Receipt","✓"]]],
    ["Community",[["events","Events & Tickets","🎟"],["gallery","Gallery","🖼"],["speak","Speak Up","✉"]]]
  ];
  var EXEC=/^(admin|event-admin|treasurer)$/.test(path);
  if(EXEC)GROUPS.push(["Executives",[["admin","Executive Workspace","▦"],["event-admin","Event Management","▣"],["treasurer","Treasurer","₦"]]]);
  /* Rebuild the sidebar the same way on every page: grouped links with icons. */
  if(menu){
    var foot=menu.querySelector(".drawer-foot"),top=menu.querySelector(".drawer-top");
    Array.prototype.slice.call(menu.children).forEach(function(n){if(n!==top&&n!==foot)menu.removeChild(n)});
    var add=function(n){menu.insertBefore(n,foot||null)};
    GROUPS.forEach(function(g){
      if(g[0]){var l=document.createElement("div");l.className="naes-nav-label";l.textContent=g[0];add(l)}
      g[1].forEach(function(it){
        var a=document.createElement("a");a.className="naes-nav-item";a.href=it[0]+".html";
        if(it[0]===path)a.setAttribute("aria-current","page");
        var ic=document.createElement("span");ic.className="naes-menu-icon";ic.setAttribute("aria-hidden","true");ic.textContent=it[2];
        a.appendChild(ic);a.appendChild(document.createTextNode(it[1]));add(a);
      });
    });
    if(!EXEC){var s=document.createElement("a");s.className="btn signin";s.href="admin.html";s.textContent="Sign in";add(s)}
  }
  var style=document.createElement("style");
  style.textContent='body[data-theme="light"]{--bg:#f6f3ec;--surface:#fff;--ink:#1e1458;--muted:#55507a;--accent:#2a1a77;--accent-ink:#fff;--gold:#b88a1e;--goldtext:#8a6208;--line:#ddd6c4;--glow:rgba(42,26,119,.22);color-scheme:light}body[data-theme="dark"]{--bg:#150f3a;--surface:#1f1650;--ink:#f4efe0;--muted:#b4aed6;--accent:#e3b94f;--accent-ink:#1b1240;--gold:#e3b94f;--goldtext:#e3b94f;--line:#33287a;--glow:rgba(227,185,79,.28);color-scheme:dark}'
  +'html body header>.theme-switch.theme-switch.theme-switch.theme-switch{display:flex!important}.theme-switch{display:flex;align-items:center;gap:3px;flex:none;padding:4px;border:1px solid #d8d2e6;border-radius:999px;background:#fff}.theme-switch button{display:flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:#5a5478;font:700 12px "Plus Jakarta Sans","Bricolage Grotesque",system-ui,sans-serif;cursor:pointer}.theme-switch button[aria-pressed="true"]{background:#2a1a77;color:#fff}.theme-switch button:focus-visible{outline:3px solid #d9b04a;outline-offset:2px}.theme-icon{font-size:14px;line-height:1}body[data-theme="dark"] .theme-switch{background:#252036;border-color:#3b3452}body[data-theme="dark"] .theme-switch button{color:#c9c3dd}body[data-theme="dark"] .theme-switch button[aria-pressed="true"]{background:#d9b04a;color:#1b1240}@media(max-width:480px){.theme-switch button{width:36px;padding:0;font-size:0}.theme-icon{font-size:15px}}'
  +'.drawer a.naes-nav-item{display:flex;align-items:center;gap:12px;padding:10px 12px;font-size:16px;font-weight:600}.drawer a.naes-nav-item .naes-menu-icon{display:grid;place-items:center;flex:none;width:32px;height:32px;margin:0;border-radius:9px;background:rgba(127,115,170,.16);font-size:15px}.drawer a.naes-nav-item[aria-current="page"] .naes-menu-icon{background:rgba(255,255,255,.2)}.drawer a.naes-nav-item:hover:not([aria-current="page"]){background:rgba(127,115,170,.12)}.drawer a.naes-nav-item:focus-visible{outline:3px solid #d9b04a;outline-offset:-2px}.drawer .naes-nav-label{margin:16px 12px 4px;font-size:12px;font-weight:700;letter-spacing:.02em;color:#7a7494}';
  document.head.appendChild(style);
  /* Day / Night switch: one control, one saved choice, shared by all pages. */
  var KEY="naes-theme-mode",day=document.getElementById("dayTheme"),sw=day&&day.parentNode;
  if(!sw){
    sw=document.createElement("div");sw.className="theme-switch";sw.setAttribute("role","group");sw.setAttribute("aria-label","Colour theme");
    sw.innerHTML='<button type="button" id="dayTheme" aria-pressed="true" title="Day mode"><span class="theme-icon" aria-hidden="true">☀</span><span>Day</span></button><button type="button" id="nightTheme" aria-pressed="false" title="Night mode"><span class="theme-icon" aria-hidden="true">☾</span><span>Night</span></button>';
    var old=document.getElementById("themeToggle");if(old&&old.parentNode)old.parentNode.removeChild(old);
    if(btn&&btn.parentNode)btn.parentNode.insertBefore(sw,btn.nextSibling);else{var h=document.querySelector("header");if(h)h.appendChild(sw)}
  }
  day=document.getElementById("dayTheme");var night=document.getElementById("nightTheme");
  var meta=document.querySelector('meta[name="theme-color"]'),lightMeta=meta&&meta.getAttribute("content");
  function apply(mode){var dark=mode==="dark";body.setAttribute("data-theme",dark?"dark":"light");day.setAttribute("aria-pressed",String(!dark));night.setAttribute("aria-pressed",String(dark));if(meta)meta.setAttribute("content",dark?"#151228":lightMeta)}
  function save(mode){apply(mode);try{localStorage.setItem(KEY,mode);localStorage.setItem("naes-exco-theme",mode)}catch(e){}}
  var saved="light";try{saved=localStorage.getItem(KEY)||localStorage.getItem("naes-home-theme")||localStorage.getItem("naes-exco-theme")||"light"}catch(e){}
  apply(saved);day.addEventListener("click",function(){save("light")});night.addEventListener("click",function(){save("dark")});
  if(!btn||!menu||!scrim||!close)return;
  function isOpen(){return root.classList.contains("menu-open");}
  function setOpen(open,returnFocus){root.classList.toggle("menu-open",open);btn.setAttribute("aria-expanded",open?"true":"false");btn.setAttribute("aria-label",open?"Close menu":"Open menu");if(open)close.focus();else if(returnFocus)btn.focus();}
  btn.addEventListener("click",function(){setOpen(!isOpen(),true)});close.addEventListener("click",function(){setOpen(false,true)});scrim.addEventListener("click",function(){setOpen(false,true)});menu.addEventListener("click",function(e){if(e.target.closest("a"))setOpen(false,false)});
  document.addEventListener("keydown",function(e){if(!isOpen())return;if(e.key==="Escape"){setOpen(false,true);return;}if(e.key!=="Tab")return;var f=menu.querySelectorAll("a[href],button:not([disabled])");if(!f.length)return;var first=f[0],last=f[f.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
  window.addEventListener("pageshow",function(){setOpen(false,false)});
})();