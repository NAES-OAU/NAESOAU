/* Executives page */
fillDob($("eMonth"),$("eDay"));
const ROLES={generals:"The General",pro:"PRO/PLO",special:"Special",treasurer:"Financial Secretary/Treasurer",welfare:"Welfare",socials:"Director of Socials",auditor:"Auditor"};
let access={role:"",perms:[]},meId="",meEmail="",mfaFactor=null;
const can=p=>access.perms.includes(p);
const showEl=(id,on)=>{$(id).style.display=on?"":"none"};
/* Section gates. The database enforces the real limits; these only decide what is shown. */
const canFinance=()=>can("admins")||can("finance_read")||can("finance_write")||can("payments_write");
const canFinanceWrite=()=>can("admins")||can("finance_write")||can("payments_write");
const canComms=()=>can("admins")||can("comms_write")||can("feedback_write");
const td=(tr,t)=>{const c=document.createElement("td");c.textContent=t||"";tr.appendChild(c);return c};
const statusOf=r=>pays[r.reg_no]?LABEL[pays[r.reg_no].status]:"Unpaid";
function addBtn(cell,t,alt,fn){const b=document.createElement("button");b.type="button";b.className="btn sm"+(alt?" alt":"");b.textContent=t;b.onclick=fn;cell.appendChild(b)}
function waLink(r,p){
  let d=(r.phone||"").replace(/\D/g,"");
  if(d.startsWith("0"))d="234"+d.slice(1);else if(d.length===10)d="234"+d;
  const fn=(r.full_name||"").split(" ")[0],url=location.origin+"/";let t;
  if(p&&p.status==="approved")t="Hello "+fn+", your NAES-OAU dues payment of "+naira(r.amount_due)+" has been confirmed. Download your receipt here: "+url+"receipt.html";
  else if(p&&p.status==="pending")t="Hello "+fn+", we have received your NAES-OAU dues receipt and will confirm it shortly.";
  else if(p&&p.status==="rejected")t="Hello "+fn+", we could not confirm your NAES-OAU dues receipt. Please upload a clear receipt again here: "+url+"pay.html";
  else t="Hello "+fn+", a reminder to pay your NAES-OAU dues of "+naira(r.amount_due)+" to "+BANK_NAME+", "+ACCOUNT_NAME+", "+ACCOUNT_NUMBER+". Then upload your receipt here: "+url+"pay.html";
  return "https://wa.me/"+d+"?text="+encodeURIComponent(t);
}
async function fetchAll(table){
  const out=[];
  for(let from=0;;from+=1000){
    const {data,error}=await sb.from(table).select("*").order("created_at",{ascending:false}).order("id").range(from,from+999);
    if(error)return {data:null,error};
    out.push(...data);
    if(data.length<1000)break;
  }
  return {data:out,error:null};
}
async function signAll(bucket,paths){
  const out=[];paths=[...new Set(paths.filter(Boolean))];
  for(let i=0;i<paths.length;i+=500){
    const r=await sb.storage.from(bucket).createSignedUrls(paths.slice(i,i+500),3600);
    out.push(...(r.data||[]));
  }
  return out;
}
async function signUrls(){
  pu={};ru={};
  const photoPaths=regs.filter(r=>!r.photo_data&&r.photo_path).map(r=>r.photo_path);
  const receiptPaths=allPays.map(p=>p.receipt_path).filter(Boolean);
  const [pp,rr]=await Promise.all([signAll("photos",photoPaths),signAll("receipts",receiptPaths)]);
  pp.forEach(u=>{if(u.signedUrl)pu[u.path]=u.signedUrl});rr.forEach(u=>{if(u.signedUrl)ru[u.path]=u.signedUrl});
}
async function openFull(path){
  const {data,error}=await sb.storage.from("photos").createSignedUrl(path,300);
  if(error||!data){say("dmsg","Could not open the full image.","err");return}
  const l=document.createElement("a");l.href=data.signedUrl;l.target="_blank";l.rel="noopener";l.click();
}
const last10=s=>String(s||"").replace(/\D/g,"").slice(-10);
const nameKey=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"");
function findDups(){
  const byPhone={},byName={},dup=new Set();
  regs.forEach(r=>{const p=last10(r.phone),n=nameKey(r.full_name);if(p.length>=10)(byPhone[p]=byPhone[p]||[]).push(r.id);if(n)(byName[n]=byName[n]||[]).push(r.id)});
  [byPhone,byName].forEach(m=>Object.values(m).forEach(g=>{if(g.length>1)g.forEach(id=>dup.add(id))}));
  return dup;
}
let activeSection="overview";
let loadedSections=new Set();
const SECTION_IDS={overview:"secOverview",students:"secStudents",payments:"secPayments",feedback:"secFeedback",finance:"secFinance",audit:"secAudit",gallery:"secGallery",comms:"secComms",exec:"secExec",settings:"secSettings"};
const SECTION_OK={overview:()=>access.perms.length>0,students:()=>can("students_read"),payments:()=>can("payments_read"),feedback:()=>can("feedback_read"),finance:canFinance,audit:()=>can("audit_read")||can("audit_write")||can("admins"),gallery:()=>can("gallery_write")||can("admins"),comms:canComms,exec:()=>can("admins"),settings:()=>can("settings")};
const sectionOk=k=>!!SECTION_OK[k]&&SECTION_OK[k]();
const ext=n=>window.NAES_EXT&&window.NAES_EXT[n]?window.NAES_EXT[n].load():Promise.resolve();
function activateSection(key,force=false){
  const id=SECTION_IDS[key];if(!id)return;
  if(!sectionOk(key))return;
  activeSection=key;
  Object.entries(SECTION_IDS).forEach(([k,sid])=>showEl(sid,k===key));
  document.querySelectorAll(".rail-link[data-section]").forEach(b=>b.classList.toggle("active",b.dataset.section===key));
  if(!force&&loadedSections.has(key))return;
  loadedSections.add(key);
  loadSection(key);
}
async function loadSection(key){
  try{
    if(key==="students"){
      say("dmsg","Loading membership and dues records…","ok");
      const jobs=[];
      if(can("students_read"))jobs.push(fetchAll("registrations"));else jobs.push(Promise.resolve({data:[],error:null}));
      if(can("payments_read"))jobs.push(fetchAll("payments"));else jobs.push(Promise.resolve({data:[],error:null}));
      const [a,b]=await Promise.all(jobs);
      if(a.error||b.error)throw (a.error||b.error);
      regs=a.data||[];allPays=b.data||[];pays={};
      allPays.forEach(p=>{if(p.session===session&&!pays[p.reg_no])pays[p.reg_no]=p});
      await signUrls();renderRegs();renderSummary();say("dmsg","Membership and dues records are ready.","ok");
    }else if(key==="feedback"){
      say("dmsg","Loading Speak Up messages…","ok");
      const fb=await fetchAll("feedback");if(fb.error)throw fb.error;renderFeedback(fb.data||[]);say("dmsg","Speak Up messages are ready.","ok");
    }else if(key==="exec"){
      say("dmsg","Loading executive accounts and activity…","ok");
      await Promise.all([loadExecs(),loadLog(),loadRoleAccess()]);say("dmsg","Executive administration is ready.","ok");
    }else if(key==="settings"){await loadPromote()
    }else if(key==="overview"){await ext("overview")
    }else if(key==="finance"){await ext("finance")
    }else if(key==="audit"){await ext("audit")
    }else if(key==="gallery"){await window.NAES_GALLERY.load()
    }else if(key==="comms"){await ext("comms")
    }else if(key==="payments"){await window.NAES_PAYMENTS.load()
    }
  }catch(err){console.error("Dashboard category load failed",key,err);say("dmsg","This category could not be loaded. Use its refresh action or try again.","err");loadedSections.delete(key)}
}
async function loadAdmin(){
  access={role:"",perms:[]};
  /* 2-step sign-in: if this account has a verified authenticator, ask for the code before anything loads. */
  try{const lv=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if(lv.data&&lv.data.nextLevel==="aal2"&&lv.data.currentLevel!=="aal2"){showEl("login",false);showEl("data",false);showEl("mfaForm",true);return}
  }catch(e){}
  const acc=await sb.rpc("my_access");
  const row=first(acc.data);
  if(acc.error||!row||typeof row.role!=="string"||!Array.isArray(row.perms)){
    say("amsg","Your executive role could not be verified. Please try again or contact the administrator.","err");
    showEl("login",true);showEl("mfaForm",false);showEl("data",false);
    try{await sb.auth.signOut()}catch(e){}
    return;
  }
  access={role:row.role,perms:row.perms};
  try{const u=await sb.auth.getUser();meId=u.data&&u.data.user?u.data.user.id:"";meEmail=u.data&&u.data.user?u.data.user.email:""}catch(e){}
  $("who").textContent=(meEmail||"Signed in")+" · "+(ROLES[access.role]||access.role);
  showEl("login",false);showEl("mfaForm",false);showEl("data",true);
  showEl("navStudents",can("students_read"));showEl("navFeedback",can("feedback_read"));showEl("navExec",can("admins"));showEl("navSettings",can("settings"));
  showEl("navEvents",can("admins")||can("event_payments_review"));
  showEl("navOverview",access.perms.length>0);showEl("navPayments",can("payments_read"));showEl("navFinance",canFinance());showEl("navAudit",sectionOk("audit"));showEl("navGallery",sectionOk("gallery"));showEl("navComms",canComms());
  Object.values(SECTION_IDS).forEach(id=>showEl(id,false));
  showEl("csvPay",can("payments_read"));
  const s=await sb.from("app_settings").select("value").eq("key","session").maybeSingle();
  if(s.data)session=s.data.value;
  $("sessInput").value=session;
  regs=[];allPays=[];pays={};pu={};ru={};loadedSections=new Set();
  const preferred=sectionOk(activeSection)?activeSection:["overview","payments","students","feedback","finance","audit","gallery","comms","exec","settings"].find(sectionOk);
  if(preferred)activateSection(preferred,true);
  refreshMfaUi();
  if(!access.perms.length)say("dmsg","You are signed in but have no access yet. Ask a Super Admin to check your role.","err");
}
document.querySelectorAll(".rail-link[data-section]").forEach(b=>b.addEventListener("click",()=>activateSection(b.dataset.section)));

function renderRegs(){
  const q=$("q").value.trim().toUpperCase(),lv=$("fLevel").value,du=$("fDues").value,dp=$("fDup").value,dups=findDups();
  const paid=regs.filter(r=>statusOf(r)==="Paid").length,pend=regs.filter(r=>statusOf(r)==="Pending").length;
  const list=regs.filter(r=>{
    if(lv!=="all"&&r.level!==lv)return false;
    if(dp==="dup"&&!dups.has(r.id))return false;
    if(du!=="all"&&statusOf(r)!==du)return false;
    if(!q)return true;
    const p=pays[r.reg_no];
    return [r.full_name,r.reg_no,r.phone,r.email,p&&p.status==="approved"?recNo(p):""].join(" ").toUpperCase().includes(q);
  });
  $("count").textContent="("+regs.length+" registered, "+paid+" paid, "+pend+" pending, "+list.length+" shown"+(dups.size?", "+dups.size+" possible duplicates":"")+")";
  const body=$("rows");body.textContent="";
  list.forEach(r=>{
    const p=pays[r.reg_no],tr=document.createElement("tr"),pt=document.createElement("td");
    const src=r.photo_data||pu[r.photo_path];
    if(src){const im=document.createElement("img");im.src=src;im.alt="";im.loading="lazy";im.decoding="async";im.title="Click to see the full image";im.style.cursor="pointer";im.onclick=()=>openFull(r.photo_path);pt.appendChild(im)}
    tr.appendChild(pt);
    [r.full_name,r.reg_no,bday(r),r.phone,r.email,r.level,naira(r.amount_due),statusOf(r),p&&p.status==="approved"?recNo(p):"",p&&p.reviewed_by?p.reviewed_by:""].forEach(x=>td(tr,x));
    if(dups.has(r.id)){const s=document.createElement("small");s.textContent="Possible duplicate";s.style.cssText="display:block;color:#c0392b;font-weight:600";tr.children[1].appendChild(s)}
    const rc=td(tr,""),ac=td(tr,"");
    if(p&&p.receipt_path&&ru[p.receipt_path]){const l=document.createElement("a");l.href=ru[p.receipt_path];l.target="_blank";l.rel="noopener";l.textContent="View";rc.appendChild(l)}
    else if(p&&p.method==="cash")rc.textContent="Cash";
    ac.style.whiteSpace="normal";ac.style.minWidth="260px";
    if(can("payments_write")&&p&&p.status==="pending"){addBtn(ac,"Approve",false,()=>approve(r,p));addBtn(ac,"Reject",true,()=>setPay(p.id,"rejected"))}
    if(can("payments_write")&&(!p||p.status==="rejected"))addBtn(ac,"Mark as Paid (Cash)",true,()=>cashPay(r));
    const m=document.createElement("a");m.className="btn alt sm";m.href=waLink(r,p);m.target="_blank";m.rel="noopener";m.textContent="Message";if(can("students_write")||can("payments_write"))ac.appendChild(m);
    if(can("students_write"))addBtn(ac,"Edit",true,()=>startEdit(r));
    if(can("students_write")&&(!p||p.status!=="approved"))addBtn(ac,"Delete",true,()=>delReg(r));
    body.appendChild(tr);
  });
}
let rt;["q","fLevel","fDues","fDup"].forEach(i=>$(i).addEventListener("input",()=>{clearTimeout(rt);rt=setTimeout(renderRegs,150)}));

/* ---------- Dues summary for the treasurer ---------- */
const LEVELS=["100 Level","200 Level (Regular)","200 Level (DE)","300 Level","400 Level"];
function renderSummary(){
  const box=$("summary");box.textContent="";
  const h=document.createElement("b");h.textContent="Dues Summary"+(session?" ("+session+")":"");box.appendChild(h);
  const wrap=document.createElement("div");wrap.className="scroll";
  const t=document.createElement("table"),hd=document.createElement("tr");
  ["Level","Registered","Paid","Pending","Unpaid","Collected","Outstanding"].forEach(x=>{const c=document.createElement("th");c.textContent=x;hd.appendChild(c)});
  const th=document.createElement("thead");th.appendChild(hd);t.appendChild(th);
  const tb=document.createElement("tbody"),T=[0,0,0,0,0,0];
  const line=(name,v,bold)=>{const tr=document.createElement("tr");td(tr,name);v.forEach((x,i)=>td(tr,i>=4?naira(x):String(x)));if(bold)tr.style.fontWeight="800";tb.appendChild(tr)};
  LEVELS.forEach(lv=>{
    const rs=regs.filter(r=>r.level===lv);if(!rs.length)return;
    const v=[rs.length,0,0,0,0,0];
    rs.forEach(r=>{const p=pays[r.reg_no];
      if(p&&p.status==="approved"){v[1]++;v[4]+=p.amount_due}
      else{if(p&&p.status==="pending")v[2]++;else v[3]++;v[5]+=r.amount_due}});
    v.forEach((x,i)=>T[i]+=x);line(lv,v);
  });
  line("Total",T,true);
  t.appendChild(tb);wrap.appendChild(t);box.appendChild(wrap);
}
async function setPay(id,status){
  const {data,error}=await sb.rpc("review_payment",{p_id:id,p_decision:status});
  if(error||!data||!data.length){say("dmsg",String(error&&error.message).includes("NOT_PENDING")?"Another executive already handled this payment.":"Could not update. Try again.","err");loadAdmin();return}
  loadAdmin();
}
function approve(r,p){
  if(!confirm("Approve "+naira(r.amount_due)+" for "+r.full_name+"? Check the First Bank account first."))return;
  setPay(p.id,"approved");
}
async function cashPay(r){
  if(!confirm("Record a cash payment of "+naira(r.amount_due)+" for "+r.full_name+"?"))return;
  const {error}=await sb.rpc("record_cash_payment",{p_reg_no:r.reg_no,p_confirm:true});
  if(error){say("dmsg",(String(error.message).includes("ALREADY_SUBMITTED")||error.code==="23505")?"This student already has a payment for this session.":"Could not record the payment. Try again.","err");return}
  loadAdmin();
}
function startEdit(r){
  editing=r;
  $("eName").value=r.full_name;$("eReg").value=r.reg_no;$("ePhone").value=r.phone;$("eEmail").value=r.email;
  $("eLevel").value=r.level;$("eMonth").value=r.dob_month;$("eDay").value=r.dob_day;
  $("ef").style.display="grid";$("ef").scrollIntoView();
}
$("eCancel").addEventListener("click",()=>{$("ef").style.display="none";editing=null});
$("ef").addEventListener("submit",async e=>{
  e.preventDefault();if(!editing)return;
  const v={full_name:$("eName").value.trim(),reg_no:normReg($("eReg").value),phone:$("ePhone").value.trim(),email:$("eEmail").value.trim(),level:$("eLevel").value,dob_month:+$("eMonth").value,dob_day:+$("eDay").value};
  if(v.phone.replace(/\D/g,"").length<10){say("dmsg","The WhatsApp number needs at least 10 digits.","err");return}
  if(v.dob_month&&v.dob_day&&!okDob(v.dob_month,v.dob_day)){say("dmsg","That birthday does not exist. Check the month and day.","err");return}
  if(!v.full_name||!v.phone||!v.dob_month||!v.dob_day||!/^\S+@\S+\.\S+$/.test(v.email)||!REGEX.test(v.reg_no)){say("dmsg","Check every field. "+REGMSG,"err");return}
  const {data,error}=await sb.from("registrations").update(v).eq("id",editing.id).select();
  if(error||!data||!data.length){say("dmsg",error&&error.code==="23505"?"That registration or matric number is already used.":"Could not save the changes.","err");return}
  $("ef").style.display="none";editing=null;say("dmsg","Changes saved.","ok");loadAdmin();
});
async function delReg(r){
  if(!confirm("Delete "+r.full_name+" and all their pending or rejected receipts? This cannot be undone."))return;
  const files=allPays.filter(p=>p.reg_no===r.reg_no&&p.receipt_path).map(p=>p.receipt_path);
  const {data,error}=await sb.from("registrations").delete().eq("id",r.id).select();
  if(error||!data||!data.length){say("dmsg",String(error&&error.message).includes("HAS_APPROVED_PAYMENT")?"This student has an approved payment and cannot be deleted.":"Could not delete. Try again.","err");return}
  await sb.storage.from("photos").remove([r.photo_path]).catch(()=>{});
  if(files.length)await sb.storage.from("receipts").remove(files).catch(()=>{});
  say("dmsg","Deleted.","ok");loadAdmin();
}
$("sessSave").addEventListener("click",async()=>{
  const v=$("sessInput").value.trim();
  if(!/^\d{4}\/\d{4}$/.test(v)){say("dmsg","Use the format 2026/2027.","err");return}
  if(!confirm("Change the session to "+v+"? New payments will count for this session and everyone will show as Unpaid until they pay."))return;
  const {data,error}=await sb.from("app_settings").update({value:v}).eq("key","session").select();
  if(error||!data||!data.length){say("dmsg","Could not change the session.","err");return}
  say("dmsg","Session changed.","ok");loadAdmin();
});

const FB_LABEL={new:"Pending",approved:"Approved",rejected:"Rejected",resolved:"Resolved"};
function renderFeedback(list){
  if(list)fbList=list;
  const pending=fbList.filter(f=>f.status==="new").length;
  $("fbCount").textContent="("+fbList.length+" total, "+pending+" pending)";
  const flt=$("fbFilter").value,body=$("fbRows"),fq=(($("fbSearch")||{}).value||"").trim().toLowerCase();body.textContent="";
  fbList.filter(f=>(flt==="all"||f.status===flt)&&(!fq||[f.category,f.message,f.contact].join(" ").toLowerCase().includes(fq))).forEach(f=>{
    const tr=document.createElement("tr");
    td(tr,new Date(f.created_at).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}));
    td(tr,f.category);
    const m=td(tr,f.message);m.style.whiteSpace="normal";m.style.minWidth="260px";
    td(tr,f.contact||"");td(tr,FB_LABEL[f.status]||f.status);
    const a=td(tr,"");
    if(can("feedback_write")&&f.status==="new"){addBtn(a,"Approve",false,()=>setFeedback(f.id,"approved"));addBtn(a,"Reject",true,()=>setFeedback(f.id,"rejected"))}
    if(can("feedback_write")&&f.status==="approved")addBtn(a,"Mark Resolved",false,()=>setFeedback(f.id,"resolved"));
    if(can("feedback_write"))addBtn(a,"Delete",true,()=>deleteFeedback(f.id));
    body.appendChild(tr);
  });
}
async function setFeedback(id,status){
  const {data,error}=await sb.from("feedback").update({status}).eq("id",id).select();
  if(error||!data||!data.length){say("dmsg","Could not update. Try again.","err");return}
  loadAdmin();
}
async function deleteFeedback(id){
  if(!confirm("Delete this message permanently?"))return;
  const {data,error}=await sb.from("feedback").delete().eq("id",id).select();
  if(error||!data||!data.length){say("dmsg","Could not delete. Try again.","err");return}
  loadAdmin();
}
$("fbFilter").addEventListener("change",()=>renderFeedback());

$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const {error}=await sb.auth.signInWithPassword({email:$("aEmail").value.trim(),password:$("aPass").value});
  if(error){say("amsg","Wrong email or password.","err");return}
  $("amsg").className="msg";afterAuth();
});
$("out").addEventListener("click",async()=>{await sb.auth.signOut();location.reload()});
/* ---------- Clean up files nobody uses ---------- */
async function listFiles(bucket){
  const out=[];
  for(let off=0;;off+=1000){
    const {data,error}=await sb.storage.from(bucket).list("",{limit:1000,offset:off,sortBy:{column:"created_at",order:"asc"}});
    if(error)throw error;
    out.push(...data.filter(f=>f.id));
    if(data.length<1000)break;
  }
  return out;
}
async function usedPaths(table,col){
  const out=new Set();
  for(let from=0;;from+=1000){
    const {data,error}=await sb.from(table).select(col).order("id").range(from,from+999);
    if(error)throw error;
    data.forEach(r=>{if(r[col])out.add(r[col])});
    if(data.length<1000)break;
  }
  return out;
}
$("clean").addEventListener("click",async()=>{
  $("clean").disabled=true;say("dmsg","Checking files. This can take a moment.","ok");
  try{
    const [usedP,usedR,ph,rc]=await Promise.all([usedPaths("registrations","photo_path"),usedPaths("payments","receipt_path"),listFiles("photos"),listFiles("receipts")]);
    if((ph.length&&!usedP.size)||(rc.length&&!usedR.size)){say("dmsg","Stopped. Could not read the registration or payment list, so nothing was deleted.","err");return}
    const old=f=>Date.now()-new Date(f.created_at).getTime()>3600000;
    const dp=ph.filter(f=>old(f)&&!usedP.has(f.name)).map(f=>f.name);
    const dr=rc.filter(f=>old(f)&&!usedR.has(f.name)).map(f=>f.name);
    if(!dp.length&&!dr.length){say("dmsg","No unused files found.","ok");return}
    if(!confirm("Delete "+dp.length+" unused image(s) and "+dr.length+" unused receipt file(s)? Files linked to a registration or payment are never touched. This cannot be undone."))return;
    let gone=0;
    for(const [bucket,names] of [["photos",dp],["receipts",dr]]){
      for(let i=0;i<names.length;i+=100){
        const r=await sb.storage.from(bucket).remove(names.slice(i,i+100));
        if(r.error)throw r.error;
        gone+=(r.data||[]).length;
      }
    }
    say("dmsg","Deleted "+gone+" unused file(s).","ok");
  }catch(e){say("dmsg","Could not finish the cleanup. Try again.","err")}
  finally{$("clean").disabled=false}
});

/* ---------- CSV ---------- */
function download(name,rows){
  // Stop spreadsheet formulas: text from students that starts with = @ + - is prefixed with '
  const safe=x=>{const t=String(x??"");return /^[=@\t\r]/.test(t)||(/^[+-]/.test(t)&&!/^[+-]?[\d\s()-]+$/.test(t))?"'"+t:t};
  const q=x=>'"'+safe(x).replace(/"/g,'""')+'"';
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.map(q).join(",")).join("\n")],{type:"text/csv"}));a.download=name;a.click();
}
$("csv").addEventListener("click",()=>download("NAES-OAU-registrations.csv",[["Name","Reg/Matric No","Birthday","WhatsApp","Email","Level","Amount Due","Dues ("+session+")","Receipt No"]].concat(regs.map(r=>{const p=pays[r.reg_no];return [r.full_name,r.reg_no,bday(r),r.phone,r.email,r.level,r.amount_due,statusOf(r),p&&p.status==="approved"?recNo(p):""]}))));
$("csvUnpaid").addEventListener("click",()=>{
  const list=regs.filter(r=>{const x=statusOf(r);return x==="Unpaid"||x==="Rejected"});
  if(!list.length){say("dmsg","Everyone has paid or has a receipt waiting.","ok");return}
  download("NAES-OAU-unpaid.csv",[["Name","Reg/Matric No","WhatsApp","Email","Level","Amount Due","Dues ("+session+")"]].concat(list.map(r=>[r.full_name,r.reg_no,r.phone,r.email,r.level,r.amount_due,statusOf(r)])));
});
$("csvPay").addEventListener("click",()=>{
  const byReg={};regs.forEach(r=>byReg[r.reg_no]=r);
  download("NAES-OAU-payments.csv",[["Receipt No","Reg/Matric No","Name","Amount","Method","Session","Status","Name on Transfer","Submitted","Reviewed","Reviewed By"]].concat(allPays.map(p=>[recNo(p),p.reg_no,byReg[p.reg_no]?byReg[p.reg_no].full_name:"",p.amount_due,p.method,p.session,p.status,p.sender_name||"",p.created_at,p.reviewed_at||"",p.reviewed_by||""])));
});
/* ---------- 2-step verification ---------- */
async function afterAuth(){
  loadAdmin();
}
$("mfaForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const f=await sb.auth.mfa.listFactors();
  const fac=((f.data&&f.data.totp)||[]).find(x=>x.status==="verified");
  if(!fac){say("mmsg","No 2-step device found. Sign in again.","err");return}
  const {error}=await sb.auth.mfa.challengeAndVerify({factorId:fac.id,code:$("mfaCode").value.trim()});
  if(error){say("mmsg","That code is not right. Check the app and try again.","err");return}
  $("mfaCode").value="";$("mmsg").className="msg";loadAdmin();
});
async function refreshMfaUi(){
  try{const f=await sb.auth.mfa.listFactors();const on=((f.data&&f.data.totp)||[]).some(x=>x.status==="verified");showEl("mfaSetup",!on);showEl("mfaOn",on)}catch(e){}
}
$("mfaSetup").addEventListener("click",async()=>{
  try{
    const lf=await sb.auth.mfa.listFactors();
    for(const f of ((lf.data&&lf.data.all)||[])){if(f.status!=="verified")await sb.auth.mfa.unenroll({factorId:f.id})}
    const {data,error}=await sb.auth.mfa.enroll({factorType:"totp",friendlyName:"NAES-OAU "+Date.now()});
    if(error||!data){say("dmsg","2-step verification could not start. In Supabase, open Authentication, find Multi-Factor, and switch on TOTP (authenticator app).","err");return}
    mfaFactor=data.id;$("mfaQr").src=data.totp.qr_code;$("mfaSecret").textContent=data.totp.secret;$("mfaPanel").style.display="";
  }catch(e){say("dmsg","2-step verification could not start. Try again.","err")}
});
$("mfaVerify").addEventListener("click",async()=>{
  const code=$("mfaSetCode").value.trim();
  if(!/^\d{6}$/.test(code)){say("dmsg","Enter the 6-digit code from your authenticator app.","err");return}
  const {error}=await sb.auth.mfa.challengeAndVerify({factorId:mfaFactor,code});
  if(error){say("dmsg","That code is not right. Check the app and try again.","err");return}
  $("mfaPanel").style.display="none";$("mfaSetCode").value="";
  say("dmsg","2-step verification is on for your account.","ok");refreshMfaUi();if(can("admins"))loadExecs();
});

/* ---------- Executive accounts (Super Admin) ---------- */
function execErr(m){
  m=String(m||"");
  return m.includes("NO_SUCH_USER")?"No account with that email. Create it first in Supabase under Authentication, then Users, then add it here.":
    m.includes("LAST_SUPER")?"At least one active General must remain.":
    m.includes("NO_MFA_FACTOR")?"That person has not set up 2-step verification yet.":
    m.includes("FORBIDDEN")?"Only The General can do this.":"Could not save. Try again.";
}
const tick=(cell,on,label)=>{const c=document.createElement("input");c.type="checkbox";c.checked=on;c.style.cssText="width:auto;padding:0;margin:0 6px 0 0";cell.appendChild(c);cell.appendChild(document.createTextNode(label));return c};
async function loadExecs(){
  const {data,error}=await sb.rpc("admin_list");
  const body=$("execRows");body.textContent="";
  if(error){say("xmsg","The executive list is not available yet. Run the roles SQL in Supabase first.","err");return}
  (data||[]).forEach(a=>{
    const tr=document.createElement("tr");
    td(tr,a.email||"(unknown)");
    const rc=td(tr,""),sel=document.createElement("select");sel.style.width="auto";
    Object.entries(ROLES).forEach(([k,v])=>sel.add(new Option(v,k)));sel.value=a.role;rc.appendChild(sel);
    const act=tick(td(tr,""),a.active," Active");
    td(tr,a.mfa_enrolled?"Set up":"Not set up");
    const req=tick(td(tr,""),a.require_mfa," Required");
    td(tr,a.last_sign_in_at?new Date(a.last_sign_in_at).toLocaleString("en-GB"):"Never");
    addBtn(td(tr,""),"Save",false,()=>saveExec(a.user_id,sel.value,act.checked,req.checked));
    body.appendChild(tr);
  });
}
async function saveExec(id,role,active,req){
  const {error}=await sb.rpc("admin_update",{p_user_id:id,p_role:role,p_active:active,p_require_mfa:req});
  if(error){say("xmsg",execErr(error.message),"err");loadExecs();return}
  say("xmsg","Saved.","ok");loadExecs();loadLog();
  if(id===meId)afterAuth();
}
$("execAdd").addEventListener("submit",async e=>{
  e.preventDefault();
  const email=$("xEmail").value.trim();
  if(!/^\S+@\S+\.\S+$/.test(email)){say("xmsg","Enter the executive's email address.","err");return}
  const {error}=await sb.rpc("admin_add",{p_email:email,p_role:$("xRole").value});
  if(error){say("xmsg",execErr(error.message),"err");return}
  $("xEmail").value="";say("xmsg","Executive added.","ok");loadExecs();loadLog();
});

/* ---------- Activity log (Super Admin) ---------- */
const dv=v=>{if(v===null||v===undefined||v==="")return"empty";const s=typeof v==="object"?JSON.stringify(v):String(v);return s.length>40?s.slice(0,40)+"…":s};
function fmtDetail(action,d){
  if(!d)return"";
  if(/ update$/.test(action))return Object.entries(d).map(([k,v])=>k+": "+dv(v.from)+" → "+dv(v.to)).join("; ");
  const s=JSON.stringify(d);return s.length>180?s.slice(0,180)+"…":s;
}
async function loadLog(){
  const {data,error}=await sb.from("audit_log").select("*").order("at",{ascending:false}).limit(200);
  const body=$("logRows");body.textContent="";
  if(error)return;
  (data||[]).forEach(l=>{
    const tr=document.createElement("tr");
    td(tr,new Date(l.at).toLocaleString("en-GB"));td(tr,l.actor_email||"");td(tr,l.action);td(tr,l.target||"");
    const d=td(tr,fmtDetail(l.action,l.detail));d.style.whiteSpace="normal";d.style.minWidth="260px";
    body.appendChild(tr);
  });
}
$("logRefresh").addEventListener("click",loadLog);

/* Already signed in on this device? Go straight to the dashboard. */
/* Access by Role: The General ticks what each role can do (stored in role_access). */
const PERM_LABELS=[["students_read","View members & dues","Members & Dues list"],["students_write","Edit members","Change or delete member records"],["payments_read","View payments","See dues payments"],["payments_write","Approve payments","Approve, reject, record cash"],["finance_read","View finance","Finance summary and ledger"],["finance_write","Record income & expenses","Add or void ledger entries"],["feedback_read","Read Speak Up","Member messages"],["feedback_write","Manage Speak Up","Reply, resolve and export"],["comms_write","Post announcements","Create and publish notices"],["event_payments_review","Review event payments","Approve or reject ticket payments"],["settings","Portal settings","Session and clean-up"],["promote","Promote students","Move everyone up a level"],["audit_read","View audit section","Ledger, receipts and activity log (read-only)"],["audit_write","Sign off audit","Mark entries Verified or raise a Query"],["gallery_write","Manage gallery","Create albums and upload photos"]];
const PERM_PAIRS={students_write:"students_read",payments_write:"payments_read",finance_write:"finance_read",feedback_write:"feedback_read",audit_write:"audit_read"};
let raData=[];
async function loadRoleAccess(){
  const r=await sb.rpc("naes_role_access_list");
  const head=$("raHead"),body=$("raRows");head.textContent="";body.textContent="";
  if(r.error){say("raMsg","Could not load role access.","err");return}
  raData=(r.data||[]).filter(x=>x.role!=="generals");
  const hr=document.createElement("tr");
  ["What they can do"].concat(raData.map(x=>ROLES[x.role]||x.role)).forEach((t,i)=>{const th=document.createElement("th");th.textContent=t;if(i)th.style.textAlign="center";hr.appendChild(th)});
  head.appendChild(hr);
  PERM_LABELS.forEach(l=>{
    const tr=document.createElement("tr"),t0=document.createElement("td"),b=document.createElement("b"),s=document.createElement("small");
    b.textContent=l[1];s.textContent=l[2];s.style.display="block";t0.appendChild(b);t0.appendChild(s);tr.appendChild(t0);
    raData.forEach(x=>{
      const td=document.createElement("td"),cb=document.createElement("input");
      cb.type="checkbox";cb.checked=(x.perms||[]).includes(l[0]);cb.dataset.role=x.role;cb.dataset.perm=l[0];
      cb.setAttribute("aria-label",l[1]+" for "+(ROLES[x.role]||x.role));td.style.textAlign="center";td.appendChild(cb);tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}
$("raRows").addEventListener("change",e=>{
  const cb=e.target;if(!cb||!cb.dataset||!cb.dataset.perm)return;
  const find=p=>document.querySelector('#raRows input[data-role="'+cb.dataset.role+'"][data-perm="'+p+'"]');
  if(cb.checked&&PERM_PAIRS[cb.dataset.perm]){const rd=find(PERM_PAIRS[cb.dataset.perm]);if(rd)rd.checked=true}
  if(!cb.checked){Object.keys(PERM_PAIRS).forEach(w=>{if(PERM_PAIRS[w]===cb.dataset.perm){const wr=find(w);if(wr)wr.checked=false}})}
});
$("raSave").addEventListener("click",async()=>{
  const roles={};
  document.querySelectorAll("#raRows input[type=checkbox]").forEach(cb=>{roles[cb.dataset.role]=roles[cb.dataset.role]||[];if(cb.checked)roles[cb.dataset.role].push(cb.dataset.perm)});
  const managed=PERM_LABELS.map(l=>l[0]);
  const changed=raData.filter(x=>(x.perms||[]).filter(p=>managed.includes(p)).sort().join()!==(roles[x.role]||[]).slice().sort().join());
  if(!changed.length){say("raMsg","No changes to save.","ok");return}
  if(!confirm("Save access changes for: "+changed.map(x=>ROLES[x.role]||x.role).join(", ")+"?"))return;
  $("raSave").disabled=true;
  for(const x of changed){
    const r=await sb.rpc("naes_role_access_set",{p_role:x.role,p_perms:roles[x.role]||[]});
    if(r.error||(r.data&&r.data.ok===false)){say("raMsg",(r.data&&r.data.message)||"Could not save changes for "+(ROLES[x.role]||x.role)+(r.error&&r.error.message?": "+r.error.message:"")+".","err");$("raSave").disabled=false;await loadRoleAccess();return}
  }
  say("raMsg","Saved. People with these roles will see the changes the next time they sign in or refresh.","ok");
  $("raSave").disabled=false;await loadRoleAccess();
});
/* Promote students: one move-up per session, using promote_preview() and promote_students(). */
async function loadPromote(){
  const allowed=can("promote");showEl("promoteBox",allowed);if(!allowed)return;
  const [pv,st]=await Promise.all([sb.rpc("promote_preview"),sb.from("app_settings").select("key,value").in("key",["session","promoted_session"])]);
  const body=$("promoteRows");body.textContent="";
  if(pv.error){say("promoteMsg","Could not load the promotion preview.","err");return}
  (pv.data||[]).forEach(r=>{
    const tr=document.createElement("tr");
    [r.level,r.students,r.becomes].forEach((v,i)=>{const c=document.createElement("td");c.textContent=v==null?"":v;if(i===1)c.className="num";tr.appendChild(c)});
    body.appendChild(tr);
  });
  const m={};(st.data||[]).forEach(x=>{m[x.key]=x.value});
  const done=!!m.promoted_session&&m.promoted_session===m.session;
  $("promoteBtn").disabled=done;
  $("promoteState").textContent=done?"Already promoted for "+m.session+".":"Not yet promoted for "+(m.session||"this session")+".";
}
$("promoteBtn").addEventListener("click",async()=>{
  const typed=prompt("This moves every student up one level for "+(session||"the new session")+" and cannot be undone. Type PROMOTE to continue.");
  if(typed===null)return;
  if(typed.trim().toUpperCase()!=="PROMOTE"){say("promoteMsg","Cancelled. You must type PROMOTE exactly.","err");return}
  $("promoteBtn").disabled=true;
  const {data,error}=await sb.rpc("promote_students");
  if(error){
    const m=String(error.message||"");
    say("promoteMsg",m.includes("ALREADY_PROMOTED")?"Students have already been promoted for this session.":m.includes("FORBIDDEN")?"You do not have permission to promote students.":"Could not promote students. Nothing was changed.","err");
    await loadPromote();return;
  }
  say("promoteMsg","Done. "+data.moved+" students moved up for "+data.session+".","ok");
  regs=[];loadedSections.delete("students");await loadPromote();
});
(async()=>{try{const {data}=await sb.auth.getSession();if(data.session)afterAuth()}catch(e){}})();

