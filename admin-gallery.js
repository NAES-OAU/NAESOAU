/* Gallery section of the executive dashboard: albums (sections + events) and photo upload. */
(function(){
"use strict";
const SUGGEST=["Events","Orientation","Academics","Welfare","Socials","Executive"];
let albums=[],events=[],cur=null,editing=null,busy=false;
const BUCKET="gallery";
const pub=p=>sb.storage.from(BUCKET).getPublicUrl(p).data.publicUrl;
const day=s=>{try{return new Date(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}catch(e){return ""}};
const cell=(tr,t)=>{const c=document.createElement("td");c.textContent=t==null?"":t;tr.appendChild(c);return c};
const btn=(c,t,alt,fn)=>{const b=document.createElement("button");b.type="button";b.className="btn sm"+(alt?" alt":"");b.textContent=t;b.onclick=fn;c.appendChild(b);c.appendChild(document.createTextNode(" "))};
const msg=(t,c)=>say("gaMsg",t,c||"ok");
const fail=(r,d)=>(r.data&&r.data.message)||(r.error&&String(r.error.message||"").includes("FORBIDDEN")?"You do not have permission for this.":d||"Something went wrong. Try again.");
const bad=r=>r.error||(r.data&&r.data.ok===false);

function renderAlbums(){
  const body=$("gaRows");body.textContent="";
  albums.forEach(a=>{
    const tr=document.createElement("tr");
    const cv=cell(tr,"");if(a.cover_thumb){const im=document.createElement("img");im.src=pub(a.cover_thumb);im.alt="";im.loading="lazy";im.style.cssText="width:56px;height:56px;object-fit:cover;border-radius:8px;display:block";cv.appendChild(im)}else cv.textContent="—";
    const t=cell(tr,a.title);t.style.fontWeight="700";t.style.whiteSpace="normal";
    cell(tr,a.section);cell(tr,a.event_title||"—");cell(tr,day(a.album_date));
    const n=cell(tr,String(a.photo_count));n.className="num";
    cell(tr,a.published?"Published":"Draft");
    const ac=cell(tr,"");
    btn(ac,"Photos",false,()=>openAlbum(a));
    btn(ac,"Edit",true,()=>editAlbum(a));
    btn(ac,a.published?"Hide":"Publish",true,()=>publish(a));
    btn(ac,"Delete",true,()=>delAlbum(a));
    body.appendChild(tr);
  });
  if(!albums.length){const tr=document.createElement("tr"),c=cell(tr,"No albums yet. Create the first one above.");c.colSpan=8;body.appendChild(tr)}
  const dl=$("gaSections");dl.textContent="";
  [...new Set(SUGGEST.concat(albums.map(a=>a.section)))].forEach(s=>{const o=document.createElement("option");o.value=s;dl.appendChild(o)});
}
function resetForm(){editing=null;$("gaForm").reset();$("gaSave").textContent="Create album";$("gaCancel").style.display="none";$("gaDate").value=new Date().toISOString().slice(0,10)}
function editAlbum(a){
  editing=a.id;$("gaTitle").value=a.title;$("gaSection").value=a.section;$("gaEvent").value=a.event_id||"";$("gaDate").value=a.album_date||"";$("gaDesc").value=a.description||"";
  $("gaSave").textContent="Save changes";$("gaCancel").style.display="";$("gaTitle").focus();
}
async function load(){
  msg("Loading…");
  const [al,ev]=await Promise.all([sb.rpc("naes_gallery_admin_list"),sb.from("naes_events").select("id,title").order("created_at",{ascending:false})]);
  if(al.error){msg(fail(al,"Could not load the gallery. Run naes-gallery.sql first."),"err");return}
  albums=Array.isArray(al.data)?al.data:[];events=(ev&&ev.data)||[];
  const sel=$("gaEvent"),keep=sel.value;sel.textContent="";
  const none=document.createElement("option");none.value="";none.textContent="None";sel.appendChild(none);
  events.forEach(e=>{const o=document.createElement("option");o.value=e.id;o.textContent=e.title;sel.appendChild(o)});sel.value=keep;
  if(!editing)resetForm();
  renderAlbums();msg("");
  if(cur){const again=albums.find(a=>a.id===cur.id);if(again){cur=again;$("gaAlbumTitle").textContent=again.title}else backToList()}
}
async function publish(a){
  const r=await sb.rpc("naes_gallery_album_publish",{p_id:a.id,p_published:!a.published});
  if(bad(r)){msg(fail(r),"err");return}
  await load();msg(r.data.message,"ok");
}
async function removeFiles(paths){
  const list=(paths||[]).filter(Boolean);
  for(let i=0;i<list.length;i+=100)await sb.storage.from(BUCKET).remove(list.slice(i,i+100));
}
async function delAlbum(a){
  if(!confirm('Delete the album "'+a.title+'" and its '+a.photo_count+' photo'+(a.photo_count===1?"":"s")+' permanently? This cannot be undone. To hide it instead, use Hide.'))return;
  const r=await sb.rpc("naes_gallery_album_delete",{p_id:a.id});
  if(bad(r)){msg(fail(r),"err");return}
  await removeFiles(r.data.paths);
  if(editing===a.id)resetForm();
  await load();msg("Album deleted.","ok");
}
$("gaForm").addEventListener("submit",async e=>{
  e.preventDefault();
  $("gaSave").disabled=true;
  const r=await sb.rpc("naes_gallery_album_save",{p_id:editing,p_title:$("gaTitle").value,p_section:$("gaSection").value,p_description:$("gaDesc").value,p_event_id:$("gaEvent").value||null,p_date:$("gaDate").value||null});
  $("gaSave").disabled=false;
  if(bad(r)){msg(fail(r),"err");return}
  const wasNew=!editing,id=r.data.id;editing=null;resetForm();await load();msg(r.data.message,"ok");
  if(wasNew){const a=albums.find(x=>x.id===id);if(a)openAlbum(a)}
});
$("gaCancel").addEventListener("click",resetForm);

/* ---- photos in one album ---- */
function backToList(){cur=null;$("gaAlbum").style.display="none";$("gaList").style.display="";$("gaProg").textContent=""}
async function openAlbum(a){
  cur=a;$("gaList").style.display="none";$("gaAlbum").style.display="";$("gaAlbumTitle").textContent=a.title;$("gaFiles").value="";$("gaProg").textContent="";
  await loadItems();
}
async function loadItems(){
  const r=await sb.rpc("naes_gallery_items_list",{p_album_id:cur.id});
  const box=$("gaItems");box.textContent="";
  if(r.error){msg(fail(r),"err");return}
  const list=Array.isArray(r.data)?r.data:[];
  list.forEach(it=>{
    const d=document.createElement("div");d.className="ga-item";
    const im=document.createElement("img");im.src=pub(it.thumb_path);im.alt=it.caption||"Album photo";im.loading="lazy";d.appendChild(im);
    if(it.is_cover){const b=document.createElement("span");b.className="ga-cover";b.textContent="Cover";d.appendChild(b)}
    const cap=document.createElement("input");cap.value=it.caption||"";cap.maxLength=200;cap.placeholder="Caption (optional)";cap.setAttribute("aria-label","Caption");
    cap.addEventListener("change",async()=>{const x=await sb.rpc("naes_gallery_item_caption",{p_id:it.id,p_caption:cap.value});if(bad(x))msg(fail(x),"err");else msg("Caption saved.","ok")});
    d.appendChild(cap);
    const row=document.createElement("div");
    if(!it.is_cover)btn(row,"Set cover",true,async()=>{const x=await sb.rpc("naes_gallery_set_cover",{p_album_id:cur.id,p_item_id:it.id});if(bad(x)){msg(fail(x),"err");return}await loadItems()});
    btn(row,"Delete",true,async()=>{
      if(!confirm("Delete this photo permanently?"))return;
      const x=await sb.rpc("naes_gallery_item_delete",{p_id:it.id});if(bad(x)){msg(fail(x),"err");return}
      await removeFiles(x.data.paths);await loadItems();await load();
    });
    d.appendChild(row);box.appendChild(d);
  });
  if(!list.length){const p=document.createElement("p");p.className="hint";p.textContent="No photos yet. Choose photos above and press Upload.";box.appendChild(p)}
}
async function prepare(file){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type))throw new Error("Use JPG, PNG or WebP.");
  let bmp;try{bmp=await createImageBitmap(file,{imageOrientation:"from-image"})}catch(e){bmp=await createImageBitmap(file)}
  const draw=(max,q)=>new Promise((res,rej)=>{
    const s=Math.min(1,max/Math.max(bmp.width,bmp.height)),c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(bmp.width*s));c.height=Math.max(1,Math.round(bmp.height*s));
    c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
    c.toBlob(b=>b?res({blob:b,w:c.width,h:c.height}):rej(new Error("Could not process the image")),"image/jpeg",q);
  });
  const full=await draw(1920,.85),thumb=await draw(480,.78);if(bmp.close)bmp.close();
  return {full,thumb};
}
const reason=e=>{const m=String((e&&(e.message||e.error))||e||"unknown error");return m.includes("row-level security")||m.includes("permission denied")?"not allowed by the database: run the gallery SQL fix":m.slice(0,100)};
async function uploadOne(file){
  const p=await prepare(file),id=crypto.randomUUID(),path=id+".jpg",tp=id+"-t.jpg",bk=sb.storage.from(BUCKET);
  let r=await bk.upload(path,p.full.blob,{contentType:"image/jpeg",cacheControl:"31536000",upsert:false});if(r.error)throw r.error;
  r=await bk.upload(tp,p.thumb.blob,{contentType:"image/jpeg",cacheControl:"31536000",upsert:false});if(r.error){await bk.remove([path]);throw r.error}
  const a=await sb.rpc("naes_gallery_item_add",{p_album_id:cur.id,p_path:path,p_thumb_path:tp,p_caption:null,p_w:p.full.w,p_h:p.full.h});
  if(bad(a)){await bk.remove([path,tp]);throw new Error(fail(a))}
}
$("gaUpload").addEventListener("click",async()=>{
  if(busy||!cur)return;
  const files=[...$("gaFiles").files];
  if(!files.length){msg("Choose one or more photos first.","err");return}
  if(files.length>40){msg("Upload at most 40 photos at a time.","err");return}
  busy=true;$("gaUpload").disabled=true;
  const queue=files.slice(),failed=[];let done=0;
  const tick=()=>{$("gaProg").textContent="Uploaded "+done+" of "+files.length+(failed.length?" ("+failed.length+" failed)":"")+"…"};tick();
  await Promise.all([1,2,3].map(async()=>{
    while(queue.length){const f=queue.shift();try{await uploadOne(f)}catch(e){failed.push(f.name+" ("+reason(e)+")")}done++;tick()}
  }));
  busy=false;$("gaUpload").disabled=false;$("gaFiles").value="";
  $("gaProg").textContent=failed.length?"Finished. These did not upload: "+failed.join("; "):"All "+files.length+" photo"+(files.length===1?"":"s")+" uploaded.";
  await loadItems();await load();
});
$("gaBack").addEventListener("click",backToList);
window.NAES_GALLERY={load};
})();
