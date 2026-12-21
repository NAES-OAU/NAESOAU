/* Public gallery: albums grouped by section, each opening to its photos. Reads only Published albums. */
(function(){
  "use strict";
  var API="https://aecgqcgprmyohdikiduf.supabase.co",KEY="sb_publishable_n2x1oa3eVJHhxQ__Gc4Ybg_e0ifpPcR",FILES=API+"/storage/v1/object/public/gallery/";
  var $=function(i){return document.getElementById(i)};
  var albums=[],section="",items=[],idx=0;
  function url(p){return FILES+encodeURIComponent(p)}
  function day(s){try{return new Date(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}catch(e){return ""}}
  function rpc(name,body){
    return fetch(API+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+KEY,"Content-Type":"application/json"},body:JSON.stringify(body||{})})
      .then(function(r){return r.ok?r.json():Promise.reject()});
  }
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
  function renderList(){
    var secs=[];albums.forEach(function(a){if(secs.indexOf(a.section)<0)secs.push(a.section)});
    var chips=$("chips");chips.textContent="";
    if(secs.length>1){
      ["All"].concat(secs).forEach(function(s){
        var b=el("button","chip",s);b.type="button";b.setAttribute("aria-pressed",String((s==="All"&&!section)||s===section));
        b.addEventListener("click",function(){section=s==="All"?"":s;renderList()});chips.appendChild(b);
      });
    }
    var box=$("sections");box.textContent="";
    secs.filter(function(s){return !section||s===section}).forEach(function(s){
      var wrap=el("section","sec");wrap.appendChild(el("h2","",s));
      var grid=el("div","albums");
      albums.filter(function(a){return a.section===s}).forEach(function(a){
        var c=el("button","acard");c.type="button";
        if(a.cover_thumb){var im=el("img");im.loading="lazy";im.decoding="async";im.alt="";im.src=url(a.cover_thumb);c.appendChild(im)}
        var m=el("div","meta");m.appendChild(el("b","",a.title));
        m.appendChild(el("small","",day(a.album_date)+" · "+a.photo_count+(a.photo_count===1?" photo":" photos")+(a.event_title?" · "+a.event_title:"")));
        c.appendChild(m);c.addEventListener("click",function(){location.hash="a="+a.id});grid.appendChild(c);
      });
      wrap.appendChild(grid);box.appendChild(wrap);
    });
    $("empty").style.display=albums.length?"none":"";
  }
  function showList(){$("albumView").style.display="none";$("listView").style.display="";document.title="Gallery – NAES-OAU"}
  function showAlbum(id){
    $("listView").style.display="none";$("albumView").style.display="";
    $("aTitle").textContent="Loading…";$("aMeta").textContent="";$("aDesc").textContent="";$("photos").textContent="";
    rpc("naes_public_gallery_album",{p_album_id:id}).then(function(a){
      if(!a||!a.items){$("aTitle").textContent="Album not found";$("aMeta").textContent="It may have been removed or is not published yet.";return}
      items=a.items;document.title=a.title+" – NAES-OAU";$("aTitle").textContent=a.title;
      $("aMeta").textContent=[a.section,day(a.album_date),a.event_title,items.length+(items.length===1?" photo":" photos")].filter(Boolean).join(" · ");
      $("aDesc").textContent=a.description||"";
      var g=$("photos");
      items.forEach(function(it,i){
        var b=el("button","tile");b.type="button";b.setAttribute("aria-label","Open photo "+(i+1));
        var im=el("img");im.loading="lazy";im.decoding="async";im.alt=it.caption||"";im.src=url(it.thumb_path);b.appendChild(im);
        b.addEventListener("click",function(){openViewer(i)});g.appendChild(b);
      });
    }).catch(function(){$("aTitle").textContent="The album could not load";$("aMeta").textContent="Check your connection and refresh."});
  }
  function route(){var m=/^#a=([0-9a-f-]{36})$/i.exec(location.hash);if(m)showAlbum(m[1]);else showList()}
  var dlg=$("dlg");
  function paint(){
    var it=items[idx];$("vmedia").textContent="";
    var im=el("img");im.alt=it.caption||"NAES-OAU photo";im.src=url(it.path);$("vmedia").appendChild(im);
    $("vcap").textContent=it.caption||"";$("vcount").textContent=(idx+1)+" / "+items.length;
    $("vprev").style.display=$("vnext").style.display=items.length>1?"":"none";
  }
  function openViewer(i){idx=i;paint();if(dlg.showModal)dlg.showModal();else dlg.setAttribute("open","")}
  $("vprev").addEventListener("click",function(){idx=(idx-1+items.length)%items.length;paint()});
  $("vnext").addEventListener("click",function(){idx=(idx+1)%items.length;paint()});
  function closeViewer(){if(dlg.close)dlg.close();else dlg.removeAttribute("open")}
  $("vclose").addEventListener("click",closeViewer);
  dlg.addEventListener("click",function(e){if(e.target===dlg)closeViewer()});
  dlg.addEventListener("keydown",function(e){if(e.key==="ArrowLeft")$("vprev").click();if(e.key==="ArrowRight")$("vnext").click()});
  $("back").addEventListener("click",function(){if(history.length>1&&document.referrer.indexOf(location.host)>=0)history.back();else location.hash=""});
  window.addEventListener("hashchange",route);
  rpc("naes_public_gallery").then(function(list){albums=Array.isArray(list)?list:[];renderList();route()})
    .catch(function(){$("empty").textContent="The gallery could not load. Check your connection and refresh.";$("empty").style.display=""});
})();
