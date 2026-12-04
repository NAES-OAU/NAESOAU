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
  put("tpPTotal",naira(sum(isPend)));put("tpPCount",plural(pend.length)+(older.length?" · "+older.length+" from earlier sessions":""));
  put("tpATotal",naira(sum(r=>r.status==="approved"&&r.is_current)));put("tpACount",plural(appr.length));
  const q=val("tpQ").trim().toUpperCase(),pb=$("tpPRows"),hb=$("tpHRows");pb.textContent="";hb.textContent="";
  const list=pend.filter(r=>hit(r,q)).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  list.forEach(r=>{
    const tr=document.createElement("tr");
    cell(tr,nm(r),"Student");cell(tr,r.reg_no,"Matric No.");cell(tr,"Student Dues","Category");cell(tr,naira(r.amount_due),"Amount");
    cell(tr,r.sender_name||"—","Sender");cell(tr,dt(r.created_at),"Submitted");cell(tr,recNo(r),"Reference");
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
  if(!timer)timer=setInterval(()=>{const s=$("secPayments");if(s&&s.style.display!=="none"&&!document.hidden&&!working)load(true)},60000);
}
async function decide(r,status){
  let reason=null;
  if(status==="approved"){
    if(!confirm("Approve "+naira(r.amount_due)+" from "+nm(r)+" ("+r.reg_no+")? Check the First Bank account first."))return;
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
on("tpCsv","click",csv);on("tpRefresh","click",()=>load());
window.addEventListener("resize",layout);
document.addEventListener("visibilitychange",()=>{const s=$("secPayments");if(!document.hidden&&s&&s.style.display!=="none"&&!working)load(true)});
window.NAES_PAYMENTS={load:()=>load()};
})();
