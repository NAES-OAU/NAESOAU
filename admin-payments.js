/* Payments section of the executive dashboard: pending queue, approve/reject with reason,
   cash entry, handled history and CSV. Uses sb, $, say, naira, recNo, normReg, can. */
(function(){
"use strict";
let rows=[],urls={},working=false,timer=null;
const TL={approved:"Approved",rejected:"Rejected",pending:"Pending"};
const dt=s=>s?new Date(s).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"";
const cell=(tr,t,label)=>{const c=document.createElement("td");c.textContent=t==null?"":t;if(label)c.setAttribute("data-label",label);tr.appendChild(c);return c};
const btn=(c,t,alt,fn)=>{const b=document.createElement("button");b.type="button";b.className="btn sm"+(alt?" alt":"");b.textContent=t;b.onclick=fn;c.appendChild(b)};
const on=(i,e,f)=>{const x=$(i);if(x)x.addEventListener(e,f)};
const put=(i,t)=>{const x=$(i);if(x)x.textContent=t};
const val=i=>{const x=$(i);return x?x.value:""};
const nm=r=>r.full_name||"(student removed)";
const isPend=r=>r.status==="pending";
const sum=f=>rows.filter(f).reduce((a,r)=>a+(r.amount_due||0),0);
const plural=n=>n+" payment"+(n===1?"":"s");
const normName=s=>String(s||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
/* Possible duplicates: same sender name and amount as a DIFFERENT student within 30 days. */
function dupNotes(r){
  const n=normName(r.sender_name);if(n.length<3)return [];
  const t=new Date(r.created_at).getTime(),out=[];
  rows.forEach(o=>{
    if(o.id===r.id||o.reg_no===r.reg_no||o.status==="rejected"||normName(o.sender_name)!==n||o.amount_due!==r.amount_due)return;
    if(Math.abs(new Date(o.created_at).getTime()-t)>30*864e5)return;
    out.push("Same sender and amount as "+nm(o)+" ("+o.reg_no+"), "+(TL[o.status]||o.status).toLowerCase()+" on "+dt(o.created_at).split(",")[0]);
  });
  return out.slice(0,3);
}
const hit=(r,q)=>!q||((r.full_name||"")+" "+r.reg_no+" "+(r.sender_name||"")).toUpperCase().includes(q);
const ERR={FORBIDDEN:"You do not have permission for this.",NOT_PENDING:"Another executive has already handled this payment. The list has been refreshed.",REG_NOT_FOUND:"No student found with that number.",ALREADY_SUBMITTED:"This student already has a pending or approved payment this session."};
const why=e=>{const m=String(e&&e.message||"");for(const k in ERR)if(m.includes(k))return ERR[k];return "Something went wrong. Try again."};
function layout(){const w=$("secPayments"),narrow=!w||w.clientWidth<980;document.querySelectorAll(".tp-cards").forEach(c=>c.classList.toggle("as-cards",narrow))}
function handled(){
  const q=val("tpQ").trim().toUpperCase(),st=val("tpHStatus");
  const f=val("tpHFrom")?new Date(val("tpHFrom")+"T00:00:00"):null,t=val("tpHTo")?new Date(val("tpHTo")+"T23:59:59.999"):null;
  return rows.filter(r=>!isPend(r)&&(!st||r.status===st)&&hit(r,q)).filter(r=>{const d=new Date(r.reviewed_at||r.created_at);return(!f||d>=f)&&(!t||d<=t)})
    .sort((a,b)=>new Date(b.reviewed_at||b.created_at)-new Date(a.reviewed_at||a.created_at));
}
function render(){
  const pend=rows.filter(isPend),older=pend.filter(r=>!r.is_current),appr=rows.filter(r=>r.status==="approved"&&r.is_current);
  const flags=new Map(pend.map(r=>[r.id,dupNotes(r)])),nFlag=pend.filter(r=>flags.get(r.id).length).length;
  put("tpPTotal",naira(sum(isPend)));put("tpPCount",plural(pend.length)+(older.length?" · "+older.length+" from earlier sessions":"")+(nFlag?" · "+nFlag+" flagged":""));
  put("tpATotal",naira(sum(r=>r.status==="approved"&&r.is_current)));put("tpACount",plural(appr.length));
  const q=val("tpQ").trim().toUpperCase(),pb=$("tpPRows"),hb=$("tpHRows");pb.textContent="";hb.textContent="";
  const list=pend.filter(r=>hit(r,q)).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  list.forEach(r=>{
    const tr=document.createElement("tr");
    cell(tr,nm(r),"Student");cell(tr,r.reg_no,"Matric No.");cell(tr,"Student Dues","Category");cell(tr,naira(r.amount_due),"Amount");
    {const sc=cell(tr,"","Sender"),w=document.createElement("div");w.textContent=r.sender_name||"—";(flags.get(r.id)||[]).forEach(n=>{const s=document.createElement("small");s.className="tp-warn";s.textContent="⚠ "+n;w.appendChild(s)});sc.appendChild(w)}cell(tr,dt(r.created_at),"Submitted");cell(tr,recNo(r),"Reference");
    cell(tr,(r.session||"—")+(r.is_current?"":" (earlier)"),"Session");
    const rc=cell(tr,"","Receipt");
    if(urls[r.receipt_path]){const a=document.createElement("a");a.href=urls[r.receipt_path];a.target="_blank";a.rel="noopener";a.textContent="View";rc.appendChild(a)}else rc.textContent=r.method==="cash"?"Cash":"Unavailable";
    const ac=cell(tr,"","Action");
    if(can("payments_write")){btn(ac,"Approve",false,()=>decide(r,"approved"));btn(ac,"Reject",true,()=>decide(r,"rejected"))}
    pb.appendChild(tr);
  });
  if(!list.length){const tr=document.createElement("tr"),c=cell(tr,q?"No pending payment matches your search.":"Nothing is waiting for verification.");c.colSpan=10;pb.appendChild(tr)}
  const H=handled();
  H.slice(0,300).forEach(r=>{
    const tr=document.createElement("tr");
    cell(tr,nm(r),"Student");cell(tr,r.reg_no,"Matric No.");cell(tr,naira(r.amount_due),"Amount");cell(tr,recNo(r),"Reference");cell(tr,r.session||"","Session");
    cell(tr,TL[r.status]||r.status,"Decision");cell(tr,r.reject_reason||"","Reason");cell(tr,r.reviewed_by||"","Handled by");cell(tr,dt(r.reviewed_at),"Decision date");
    hb.appendChild(tr);
  });
  if(!H.length){const tr=document.createElement("tr"),c=cell(tr,"No handled payments for these filters.");c.colSpan=9;hb.appendChild(tr)}
  put("tpHNote",H.length>300?"Showing the latest 300 of "+H.length+". Download the CSV for the full list.":"");
  layout();
}
async function load(silent){
  const {data,error}=await sb.rpc("treasurer_payments");
  if(error){if(!silent)say("tpMsg","Could not load payments. Refresh and try again.","err");return}
  rows=data||[];urls={};
  const paths=[...new Set(rows.filter(r=>isPend(r)&&r.receipt_path).map(r=>r.receipt_path))];
  for(let i=0;i<paths.length;i+=500){const s=await sb.storage.from("receipts").createSignedUrls(paths.slice(i,i+500),3600);(s.data||[]).forEach(u=>{if(u.signedUrl)urls[u.path]=u.signedUrl})}
  put("tpUpd","Updated "+new Date().toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}));
  $("tpCashWrap").style.display=can("payments_write")?"":"none";
  if(!silent)say("tpMsg","","ok");
  render();
  if(!silent){try{await loadReminders()}catch(e){}}
  if(!timer)timer=setInterval(()=>{const s=$("secPayments");if(s&&s.style.display!=="none"&&!document.hidden&&!working)load(true)},60000);
}
async function decide(r,status){
  let reason=null;
  if(status==="approved"){
    const notes=dupNotes(r);
    if(!confirm((notes.length?"WARNING - possible duplicate:\n"+notes.join("\n")+"\n\n":"")+"Approve "+naira(r.amount_due)+" from "+nm(r)+" ("+r.reg_no+")? Check the First Bank account first."))return;
  }else{
    working=true;reason=prompt("Why are you rejecting "+nm(r)+"'s payment? The student will see this reason.");working=false;
    if(reason===null)return;reason=reason.trim();
    if(reason.length<3){say("tpMsg","Enter a reason of at least 3 characters.","err");return}
  }
  working=true;document.querySelectorAll("#tpPRows button").forEach(b=>b.disabled=true);
  const {data,error}=await sb.rpc("review_payment",{p_id:r.id,p_decision:status,p_reason:reason});
  working=false;
  if(error||!data||!data.length){say("tpMsg",why(error),"err");await load();return}
  const d=data[0];Object.assign(r,{status:d.new_status,reviewed_by:d.by_email,reviewed_at:d.at_time,reject_reason:reason});
  say("tpMsg",(status==="approved"?"Approved ":"Rejected ")+nm(r)+".","ok");render();
}
function csv(){
  const L=handled();if(!L.length){say("tpMsg","Nothing to export for these filters.","err");return}
  const esc=v=>{v=v==null?"":String(v);if(/^[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
  const head=["Student","Matric No.","Level","Amount (NGN)","Method","Sender name","Reference","Session","Decision","Reason","Handled by","Decision date","Submitted"];
  const lines=[head.map(esc).join(",")].concat(L.map(r=>[nm(r),r.reg_no,r.level,r.amount_due,r.method,r.sender_name,recNo(r),r.session,TL[r.status],r.reject_reason,r.reviewed_by,dt(r.reviewed_at),dt(r.created_at)].map(esc).join(",")));
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}));
  a.download="naes-payments-"+new Date().toISOString().slice(0,10)+".csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
on("tpCashForm","submit",async e=>{
  e.preventDefault();const reg=normReg(val("tpCashReg"));if(!reg)return;
  const p=await sb.rpc("record_cash_payment",{p_reg_no:reg,p_confirm:false});
  if(p.error||!p.data||!p.data.length){say("tpMsg",why(p.error),"err");return}
  const s=p.data[0];
  if(!confirm("Record a cash payment of "+naira(s.out_amount)+" for "+s.out_name+" ("+s.out_reg+")?"))return;
  const c=await sb.rpc("record_cash_payment",{p_reg_no:reg,p_confirm:true});
  if(c.error){say("tpMsg",why(c.error),"err");return}
  $("tpCashReg").value="";say("tpMsg","Cash payment recorded for "+s.out_name+".","ok");await load();
});
["tpQ","tpHStatus","tpHFrom","tpHTo"].forEach(i=>on(i,"input",render));
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function report(){
  const w=window.open("","_blank");
  if(!w){say("tpMsg","Allow pop-ups for this site, then try again.","err");return}
  w.document.write("<p style='font-family:sans-serif'>Preparing report...</p>");
  const decided=rows.filter(r=>!isPend(r));let list,label;
  if(val("tpRepPeriod")==="session"){const cur=rows.find(r=>r.is_current);label="Session "+(cur&&cur.session?cur.session:"(current)");list=decided.filter(r=>r.is_current)}
  else{
    const mv=val("tpRepMonth")||(new Date().getFullYear()+"-"+String(new Date().getMonth()+1).padStart(2,"0")),p=mv.split("-").map(Number);
    const a=new Date(p[0],p[1]-1,1),b=new Date(p[0],p[1],1);
    label=a.toLocaleDateString("en-GB",{month:"long",year:"numeric"});
    list=decided.filter(r=>{const d=new Date(r.reviewed_at||r.created_at);return d>=a&&d<b});
  }
  let who="";try{const s=await sb.auth.getSession();who=s.data.session.user.email}catch(e){}
  const appr=list.filter(r=>r.status==="approved").sort((x,y)=>new Date(x.reviewed_at||x.created_at)-new Date(y.reviewed_at||y.created_at));
  const rej=list.filter(r=>r.status==="rejected"),pend=rows.filter(isPend);
  const tot=a=>a.reduce((x,r)=>x+(r.amount_due||0),0),money=n=>esc(naira(n));
  const cash=appr.filter(r=>r.method==="cash"),xfer=appr.filter(r=>r.method!=="cash");
  const group=(arr,key)=>{const m=new Map();arr.forEach(r=>{const k=key(r)||"-";if(!m.has(k))m.set(k,[]);m.get(k).push(r)});return [...m.entries()].sort((x,y)=>String(x[0]).localeCompare(String(y[0])))};
  const byExec=group(list,r=>r.reviewed_by).map(([k,v])=>{const ap=v.filter(x=>x.status==="approved");return `<tr><td>${esc(k)}</td><td class="n">${ap.length}</td><td class="n">${money(tot(ap))}</td><td class="n">${v.length-ap.length}</td></tr>`}).join("")||`<tr><td colspan="4">No decisions in this period.</td></tr>`;
  const byLevel=group(appr,r=>r.level).map(([k,v])=>`<tr><td>${esc(k)}</td><td class="n">${v.length}</td><td class="n">${money(tot(v))}</td></tr>`).join("")||`<tr><td colspan="3">No approved payments.</td></tr>`;
  const apprRows=appr.map(r=>`<tr><td>${esc(dt(r.reviewed_at))}</td><td>${esc(nm(r))}</td><td>${esc(r.reg_no)}</td><td>${esc(r.level||"")}</td><td class="n">${money(r.amount_due)}</td><td>${r.method==="cash"?"Cash":"Transfer"}</td><td>${esc(recNo(r))}</td><td>${esc(r.reviewed_by||"")}</td></tr>`).join("")||`<tr><td colspan="8">No approved payments in this period.</td></tr>`;
  const rejRows=rej.map(r=>`<tr><td>${esc(dt(r.reviewed_at))}</td><td>${esc(nm(r))}</td><td>${esc(r.reg_no)}</td><td class="n">${money(r.amount_due)}</td><td>${esc(r.reject_reason||"")}</td><td>${esc(r.reviewed_by||"")}</td></tr>`).join("")||`<tr><td colspan="6">None.</td></tr>`;
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NAES-OAU dues report - ${esc(label)}</title><style>body{font:14px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#1e1458;margin:32px auto;max-width:960px;padding:0 20px}h1{font-size:24px;margin:0}h2{font-size:16px;margin:26px 0 8px}small{color:#55507a}table{border-collapse:collapse;width:100%;margin-top:6px}th,td{padding:7px 9px;border-bottom:1px solid #ddd6c4;text-align:left;vertical-align:top}th{background:#f2eefb;font-size:12px}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.sum td:first-child{font-weight:700}.sign{display:flex;gap:40px;margin-top:56px}.sign div{flex:1;border-top:1px solid #1e1458;padding-top:6px;font-size:12px}button{padding:9px 16px;border:0;border-radius:10px;background:#2a1a77;color:#fff;font-weight:700;cursor:pointer;margin-bottom:14px}@media print{button{display:none}body{margin:0 auto}}</style></head><body>
<button id="pb" type="button">Print or save as PDF</button>
<h1>NAES-OAU Dues Report</h1><small>${esc(label)} · Prepared ${esc(dt(new Date().toISOString()))}${who?" by "+esc(who):""}</small>
<h2>Summary</h2><table class="sum"><tr><th></th><th class="n">Payments</th><th class="n">Amount</th></tr>
<tr><td>Approved</td><td class="n">${appr.length}</td><td class="n">${money(tot(appr))}</td></tr>
<tr><td>&nbsp;&nbsp;by bank transfer</td><td class="n">${xfer.length}</td><td class="n">${money(tot(xfer))}</td></tr>
<tr><td>&nbsp;&nbsp;in cash</td><td class="n">${cash.length}</td><td class="n">${money(tot(cash))}</td></tr>
<tr><td>Rejected</td><td class="n">${rej.length}</td><td class="n">${money(tot(rej))}</td></tr>
<tr><td>Still awaiting verification (at the time of this report)</td><td class="n">${pend.length}</td><td class="n">${money(tot(pend))}</td></tr></table>
<h2>Handled by</h2><table><tr><th>Executive</th><th class="n">Approved</th><th class="n">Approved amount</th><th class="n">Rejected</th></tr>${byExec}</table>
<h2>Approved by level</h2><table><tr><th>Level</th><th class="n">Payments</th><th class="n">Amount</th></tr>${byLevel}</table>
<h2>Approved payments</h2><table><tr><th>Approved on</th><th>Student</th><th>Matric No.</th><th>Level</th><th class="n">Amount</th><th>Method</th><th>Reference</th><th>Approved by</th></tr>${apprRows}</table>
<h2>Rejected payments</h2><table><tr><th>Rejected on</th><th>Student</th><th>Matric No.</th><th class="n">Amount</th><th>Reason</th><th>Rejected by</th></tr>${rejRows}</table>
<div class="sign"><div>Treasurer (name, signature, date)</div><div>President (name, signature, date)</div></div></body></html>`;
  w.document.open();w.document.write(html);w.document.close();
  const pb=w.document.getElementById("pb");if(pb)pb.addEventListener("click",()=>w.print());
}
/* ---- Reminders for students who have not paid ---- */
let rem={list:[],tpl:"",session:""};
function waNumber(phone){let d=String(phone||"").replace(/\D/g,"");if(d.startsWith("0"))d="234"+d.slice(1);else if(d.length===10)d="234"+d;return d.length>=12?d:""}
function fill(tpl,x){
  return String(tpl).replace(/\{name\}/g,x.full_name||"").replace(/\{amount\}/g,naira(x.amount_due)).replace(/\{session\}/g,rem.session||"")
    .replace(/\{link\}/g,location.origin+"/pay").replace(/\{account\}/g,BANK_NAME+", "+ACCOUNT_NUMBER+" ("+ACCOUNT_NAME+")");
}
function remFiltered(){
  const f=val("tpRemFilter")||"notyet",lv=val("tpRemLevel"),q=val("tpRemQ").trim().toUpperCase();
  return rem.list.filter(x=>(f==="all"||(f==="done"?x.reminded_times>0:x.reminded_times===0))&&(!lv||x.level===lv)&&(!q||((x.full_name||"")+" "+x.reg_no).toUpperCase().includes(q)));
}
function renderReminders(){
  const body=$("tpRemRows");if(!body)return;body.textContent="";
  const list=remFiltered();
  list.forEach(x=>{
    const tr=document.createElement("tr");
    cell(tr,x.full_name||"-","Student");cell(tr,x.reg_no,"Matric No.");cell(tr,x.level||"","Level");
    const am=cell(tr,naira(x.amount_due),"Amount");am.className="num";
    cell(tr,x.phone||"-","Phone");cell(tr,x.reminded_at?dt(x.reminded_at)+(x.reminded_times>1?" ("+x.reminded_times+" times)":""):"Not yet","Last reminded");
    const ac=cell(tr,"","Action");
    if(waNumber(x.phone))btn(ac,x.reminded_times>0?"Send again":"Send reminder",x.reminded_times>0,()=>sendReminder(x));else ac.textContent="No valid number";
    body.appendChild(tr);
  });
  if(!list.length){const tr=document.createElement("tr"),c=cell(tr,"No students match this view.");c.colSpan=7;body.appendChild(tr)}
  const done=rem.list.filter(x=>x.reminded_times>0).length;
  put("tpRemCount",rem.list.length+" student"+(rem.list.length===1?"":"s")+" yet to pay · "+done+" reminded · "+(rem.list.length-done)+" not yet reminded");
  const first=rem.list[0];put("tpRemPrev",first?"Preview: "+fill($("tpRemText").value,first).slice(0,200)+(fill($("tpRemText").value,first).length>200?"…":""):"");
}
async function sendReminder(x){
  const num=waNumber(x.phone);if(!num)return;
  window.open("https://wa.me/"+num+"?text="+encodeURIComponent(fill($("tpRemText").value,x)),"_blank","noopener");
  const r=await sb.rpc("naes_reminder_mark",{p_reg_no:x.reg_no});
  if(r.error){say("tpRemBox","Opened WhatsApp, but could not record the reminder.","err");return}
  x.reminded_at=new Date().toISOString();x.reminded_times=(x.reminded_times||0)+1;renderReminders();
}
async function loadReminders(){
  const wrap=$("tpRemWrap");if(!wrap)return;
  if(!can("payments_write")){wrap.style.display="none";return}
  const [g,c]=await Promise.all([sb.rpc("naes_reminder_get"),sb.rpc("naes_unpaid_contacts")]);
  if(g.error||c.error){wrap.style.display="none";return}
  wrap.style.display="";
  rem.tpl=(g.data&&g.data.message)||"";rem.session=(g.data&&g.data.session)||"";rem.list=Array.isArray(c.data)?c.data:[];
  $("tpRemText").value=rem.tpl;
  const sel=$("tpRemLevel"),keep=sel.value;sel.textContent="";
  const all=document.createElement("option");all.value="";all.textContent="All levels";sel.appendChild(all);
  [...new Set(rem.list.map(x=>x.level).filter(Boolean))].sort().forEach(l=>{const o=document.createElement("option");o.value=l;o.textContent=l;sel.appendChild(o)});
  sel.value=keep;
  renderReminders();
}
on("tpRemSave","click",async()=>{
  const r=await sb.rpc("naes_reminder_save",{p_message:$("tpRemText").value});
  if(r.error||(r.data&&r.data.ok===false)){say("tpRemBox",(r.data&&r.data.message)||why(r.error),"err");return}
  rem.tpl=$("tpRemText").value;say("tpRemBox","Reminder saved. It will be used for every Send button.","ok");renderReminders();
});
["tpRemFilter","tpRemLevel","tpRemQ"].forEach(i=>on(i,"input",renderReminders));
on("tpRemText","input",renderReminders);
on("tpRepBtn","click",report);
(function(){const m=$("tpRepMonth");if(m){const d=new Date();m.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")}})();
on("tpCsv","click",csv);on("tpRefresh","click",()=>load());
window.addEventListener("resize",layout);
document.addEventListener("visibilitychange",()=>{const s=$("secPayments");if(!document.hidden&&s&&s.style.display!=="none"&&!working)load(true)});
window.NAES_PAYMENTS={load:()=>load()};
})();
