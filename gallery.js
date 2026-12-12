/* Gallery page: shows the association's Instagram photos and videos copied to Supabase Storage. */
(function(){
  "use strict";
  var API="https://aecgqcgprmyohdikiduf.supabase.co",KEY="sb_publishable_n2x1oa3eVJHhxQ__Gc4Ybg_e0ifpPcR",MEDIA=API+"/storage/v1/object/public/instagram-media/",PAGE=12;
  var grid=document.getElementById("grid"),more=document.getElementById("more"),empty=document.getElementById("empty"),dlg=document.getElementById("dlg");
  var vmedia=document.getElementById("vmedia"),vcap=document.getElementById("vcap"),vdate=document.getElementById("vdate"),vcount=document.getElementById("vcount"),vprev=document.getElementById("vprev"),vnext=document.getElementById("vnext");
  var before=null,loading=false,cur=null,idx=0;
  function url(p){return MEDIA+String(p).split("/").map(encodeURIComponent).join("/")}
  function when(s){try{return new Date(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}catch(e){return ""}}
  function thumb(it){return it.type==="video"?it.poster:it.path}
  function tile(post){
    var b=document.createElement("button");b.type="button";b.className="tile";
    var first=post.items&&post.items[0];if(!first)return null;
    b.setAttribute("aria-label",(post.caption?post.caption.slice(0,80)+" - ":"")+"open photo or video");
    var t=thumb(first);
    if(t){var im=document.createElement("img");im.loading="lazy";im.decoding="async";im.alt="";im.src=url(t);b.appendChild(im)}
    else{var n=document.createElement("span");n.className="none";n.textContent="\u25B6";b.appendChild(n)}
    var tag=post.items.length>1?post.items.length+" \u25A3":(first.type==="video"?"\u25B6 Video":"");
    if(tag){var g=document.createElement("span");g.className="badge";g.textContent=tag;b.appendChild(g)}
    b.addEventListener("click",function(){openPost(post,0)});
    return b;
  }
  function show(){
    var it=cur.items[idx];vmedia.textContent="";
    if(it.type==="video"){var v=document.createElement("video");v.controls=true;v.playsInline=true;v.preload="metadata";if(it.poster)v.poster=url(it.poster);v.src=url(it.path);vmedia.appendChild(v)}
    else{var im=document.createElement("img");im.alt=cur.caption?cur.caption.slice(0,120):"NAES-OAU photo";im.src=url(it.path);vmedia.appendChild(im)}
    vcount.textContent=cur.items.length>1?(idx+1)+" / "+cur.items.length:"";
    vprev.style.display=vnext.style.display=cur.items.length>1?"":"none";
  }
  function openPost(post,i){cur=post;idx=i;vcap.textContent=post.caption||"";vdate.textContent=when(post.posted_at);show();if(dlg.showModal)dlg.showModal();else dlg.setAttribute("open","")}
  function stop(){var v=vmedia.querySelector("video");if(v)v.pause()}
  vprev.addEventListener("click",function(){stop();idx=(idx-1+cur.items.length)%cur.items.length;show()});
  vnext.addEventListener("click",function(){stop();idx=(idx+1)%cur.items.length;show()});
  function closeIt(){stop();vmedia.textContent="";if(dlg.close)dlg.close();else dlg.removeAttribute("open")}
  document.getElementById("vclose").addEventListener("click",closeIt);
  dlg.addEventListener("click",function(e){if(e.target===dlg)closeIt()});
  dlg.addEventListener("close",function(){stop();vmedia.textContent=""});
  function load(){
    if(loading)return;loading=true;more.disabled=true;
    fetch(API+"/rest/v1/rpc/naes_public_instagram",{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+KEY,"Content-Type":"application/json"},body:JSON.stringify({p_limit:PAGE,p_before:before})})
      .then(function(r){return r.ok?r.json():Promise.reject()})
      .then(function(list){
        if(!Array.isArray(list))list=[];
        list.forEach(function(p){var t=tile(p);if(t)grid.appendChild(t)});
        if(list.length)before=list[list.length-1].posted_at;
        more.style.display=list.length>=PAGE?"":"none";
        empty.style.display=grid.children.length?"none":"";
      })
      .catch(function(){empty.textContent="The gallery could not load. Check your connection and refresh.";empty.style.display=""})
      .then(function(){loading=false;more.disabled=false});
  }
  more.addEventListener("click",load);
  load();
})();
