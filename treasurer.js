/* Treasurer payments: pending queue, approve/reject, cash, audit view */
let rows=[],urls={},canWrite=false;
const dt=s=>s?new Date(s).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"";
const cell=(tr,t)=>{const c=document.createElement("td");c.textContent=t==null?"":t;tr.appendChild(c);return c};
const btn=(c,t,alt,fn)=>{const b=document.createElement("button");b.type="button";b.className="btn sm"+(alt?" alt":"");b.textContent=t;b.onclick=fn;c.appendChild(b)};
const sum=s=>rows.filter(r=>r.status===s).reduce((a,r)=>a+(r.amount_due||0),0);
const cnt=s=>rows.filter(r=>r.status===s).length;
const nm=r=>r.full_name||"(student removed)";
const ERR={FORBIDDEN:"You do not have permission for this.",NOT_PENDING:"Another executive has already handled this payment. The list has been refreshed.",REG_NOT_FOUND:"No student found with that number.",ALREADY_SUBMITTED:"This student already has a pending or approved payment this session."};
const why=e=>{const m=String(e&&e.message||"");for(const k in ERR)if(m.includes(k))return ERR[k];return "Something went wrong. Try again."};
const plural=n=>n+" payment"+(n===1?"":"s");

function render(){
  $("pTotal").textContent=naira(sum("pending"));$("pCount").textContent=plural(cnt("pending"));
  $("aTotal").textContent=naira(sum("approved"));$("aCount").textContent=plural(cnt("approved"));
  const q=$("q").value.trim().toUpperCase(),pb=$("pRows"),hb=$("hRows");pb.textContent="";hb.textContent="";
  const pend=rows.filter(r=>r.status==="pending"&&(!q||(nm(r)+" "+r.reg_no).toUpperCase().includes(q))).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  pend.forEach(r=>{
    const tr=document.createElement("tr");
    cell(tr,nm(r));cell(tr,r.reg_no);cell(tr,"Student Dues");cell(tr,naira(r.amount_due));cell(tr,dt(r.created_at));cell(tr,recNo(r));
    const rc=cell(tr,"");
    if(urls[r.receipt_path]){const a=document.createElement("a");a.href=urls[r.receipt_path];a.target="_blank";a.rel="noopener";a.textContent="View";rc.appendChild(a)}else rc.textContent=r.method==="cash"?"Cash":"Unavailable";
    const ac=cell(tr,"");
    if(canWrite){btn(ac,"Approve",false,()=>decide(r,"approved"));btn(ac,"Reject",true,()=>decide(r,"rejected"))}
    pb.appendChild(tr);
  });
  if(!pend.length){const tr=document.createElement("tr"),c=cell(tr,q?"No pending payment matches your search.":"Nothing is waiting for verification.");c.colSpan=8;pb.appendChild(tr)}
  rows.filter(r=>r.status!=="pending").sort((a,b)=>new Date(b.reviewed_at||b.created_at)-new Date(a.reviewed_at||a.created_at)).forEach(r=>{
    const tr=document.createElement("tr");
    cell(tr,nm(r));cell(tr,r.reg_no);cell(tr,naira(r.amount_due));cell(tr,recNo(r));cell(tr,LABEL[r.status]||r.status);cell(tr,r.reviewed_by||"");cell(tr,dt(r.reviewed_at));
    hb.appendChild(tr);
  });
}
async function load(){
  const {data,error}=await sb.rpc("treasurer_payments");
  if(error){say("tmsg","Could not load payments. Refresh and try again.","err");return}
  rows=data||[];urls={};
  const paths=[...new Set(rows.filter(r=>r.status==="pending"&&r.receipt_path).map(r=>r.receipt_path))];
  for(let i=0;i<paths.length;i+=500){const s=await sb.storage.from("receipts").createSignedUrls(paths.slice(i,i+500),3600);(s.data||[]).forEach(u=>{if(u.signedUrl)urls[u.path]=u.signedUrl})}
  render();
}
async function decide(r,status){
  const text=status==="approved"?"Approve "+naira(r.amount_due)+" from "+nm(r)+" ("+r.reg_no+")? Check the First Bank account first.":"Reject the payment from "+nm(r)+" ("+r.reg_no+")? The student will be asked to upload a new receipt.";
  if(!confirm(text))return;
  document.querySelectorAll("#pRows button").forEach(b=>b.disabled=true);
  const {data,error}=await sb.rpc("review_payment",{p_id:r.id,p_decision:status});
  if(error||!data||!data.length){say("tmsg",why(error),"err");await load();return}
  const d=data[0];Object.assign(r,{status:d.new_status,reviewed_by:d.by_email,reviewed_at:d.at_time});
  say("tmsg",(status==="approved"?"Approved ":"Rejected ")+nm(r)+".","ok");render();
}
$("cashForm").addEventListener("submit",async e=>{
  e.preventDefault();const reg=normReg($("cashReg").value);if(!reg)return;
  const p=await sb.rpc("record_cash_payment",{p_reg_no:reg,p_confirm:false});
  if(p.error||!p.data||!p.data.length){say("tmsg",why(p.error),"err");return}
  const s=p.data[0];
  if(!confirm("Record a cash payment of "+naira(s.out_amount)+" for "+s.out_name+" ("+s.out_reg+")?"))return;
  const c=await sb.rpc("record_cash_payment",{p_reg_no:reg,p_confirm:true});
  if(c.error){say("tmsg",why(c.error),"err");return}
  $("cashReg").value="";say("tmsg","Cash payment recorded for "+s.out_name+".","ok");await load();
});
$("q").addEventListener("input",render);
$("out").addEventListener("click",async()=>{await sb.auth.signOut();location.reload()});
(async()=>{
  try{
    const {data:s}=await sb.auth.getSession();if(!s.session)throw 0;
    const a=await sb.rpc("my_access"),row=first(a.data);
    if(a.error||!row||!Array.isArray(row.perms)||!row.perms.includes("payments_read"))throw 0;
    canWrite=row.perms.includes("payments_write");
    $("who").textContent=s.session.user.email;
    $("cashWrap").style.display=canWrite?"":"none";
    $("app").style.display="";
    await load();
  }catch(e){$("gate").style.display=""}
})();
