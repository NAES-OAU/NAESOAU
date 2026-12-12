/* Home page: shows live announcements from the executive dashboard.
   Replaces the "Updates will appear here" box only when there is something to show. */
(function(){
  "use strict";
  var API="https://aecgqcgprmyohdikiduf.supabase.co",KEY="sb_publishable_n2x1oa3eVJHhxQ__Gc4Ybg_e0ifpPcR";
  var sec=document.querySelector(".home-announcements");
  var empty=sec&&sec.querySelector(".home-announcement-empty");
  if(!empty)return;
  var css=document.createElement("style");
  css.textContent=".home-ann-list{display:grid;gap:12px;min-width:0}.home-ann{padding:18px 20px;border:1px solid #d8d2ec;border-radius:16px;background:#fff;box-shadow:0 6px 18px rgba(35,24,88,.06)}.home-ann .ann-pic{display:block;margin-bottom:12px;border-radius:12px;overflow:hidden;background:#eeeafb}.home-ann .ann-pic img{display:block;width:100%;height:auto}.home-ann .ann-pic:focus-visible{outline:3px solid #d9b04a;outline-offset:2px}.home-ann h3{margin:0 0 4px;font-size:16px;line-height:1.35;color:#21194a}.home-ann small{display:block;margin-bottom:8px;color:#6b6585;font-size:12px;font-weight:700}.home-ann p{margin:0;white-space:pre-line;overflow-wrap:anywhere;font-size:14.5px;line-height:1.65;color:#4a4566}.home-ann button{margin-top:8px;padding:6px 0;border:0;background:none;color:#4a2fb0;font:700 13px inherit;cursor:pointer}.home-ann button:focus-visible{outline:3px solid #d9b04a;outline-offset:2px}body[data-theme=\"dark\"] .home-ann{background:#29283a;border-color:#45445a}body[data-theme=\"dark\"] .home-ann h3{color:#f4f1ff}body[data-theme=\"dark\"] .home-ann small{color:#b9b4cf}body[data-theme=\"dark\"] .home-ann p{color:#d6d2e4}body[data-theme=\"dark\"] .home-ann button{color:#e3c46f}";
  document.head.appendChild(css);
  function date(s){try{return new Date(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}catch(e){return ""}}
  function card(a){
    var art=document.createElement("article");art.className="home-ann";
    if(a.image_path&&/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(a.image_path)){var im=document.createElement("img");im.loading="lazy";im.alt="Graphic for: "+a.title;im.src=API+"/storage/v1/object/public/announcement-images/"+a.image_path;var pic=document.createElement("a");pic.className="ann-pic";pic.href=im.src;pic.target="_blank";pic.rel="noopener";pic.setAttribute("aria-label","Open the full-size graphic for "+a.title);im.addEventListener("error",function(){pic.remove()});pic.appendChild(im);art.appendChild(pic)}
    var h=document.createElement("h3");h.textContent=(a.pinned?"📌 ":"")+a.title;
    var d=document.createElement("small");d.textContent=date(a.published_at);
    var p=document.createElement("p"),full=String(a.body||""),short=full.length>240?full.slice(0,240).replace(/\s+\S*$/,"")+"…":full;
    p.textContent=short;art.appendChild(h);art.appendChild(d);art.appendChild(p);
    if(short!==full){
      var b=document.createElement("button");b.type="button";b.textContent="Read more";b.setAttribute("aria-expanded","false");
      b.addEventListener("click",function(){var open=b.getAttribute("aria-expanded")==="true";p.textContent=open?short:full;b.textContent=open?"Read more":"Show less";b.setAttribute("aria-expanded",String(!open))});
      art.appendChild(b);
    }
    return art;
  }
  fetch(API+"/rest/v1/rpc/naes_public_announcements",{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+KEY,"Content-Type":"application/json"},body:"{}"})
    .then(function(r){return r.ok?r.json():Promise.reject()})
    .then(function(list){
      if(!Array.isArray(list)||!list.length)return;
      var box=document.createElement("div");box.className="home-ann-list";box.setAttribute("aria-live","polite");
      list.slice(0,4).forEach(function(a){box.appendChild(card(a))});
      empty.replaceWith(box);
    })
    .catch(function(){});
})();
