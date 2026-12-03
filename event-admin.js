/* NAES-OAU Event & Ticket Management. Uses the existing naes_events and naes_event_tickets tables/RPCs. */
(() => {
  const $ = id => document.getElementById(id);
  const show = (id, yes) => $(id).classList.toggle("hidden", !yes);
  let selectedEvent = null, events = [], tickets = [], editingId = null, scanner = null, scanRunning = false;
  let access = { role: "", perms: [] };
  let reviewerOnly = false;
  const isEventAdmin = () => access.perms.includes("admins");
  const canReviewPayments = () => access.perms.includes("event_payments_review") || isEventAdmin();
  const money = n => "₦" + Number(n || 0).toLocaleString("en-NG");
  const msg = (id, text, kind="") => { $(id).textContent = text; $(id).className = "msg" + (kind ? " " + kind : ""); };
  const escapeText = s => String(s ?? "");
  const dateText = s => s ? new Date(s).toLocaleString("en-GB", {dateStyle:"medium",timeStyle:"short"}) : "—";
  const localInput = s => { if(!s) return ""; const d=new Date(s); const z=new Date(d.getTime()-d.getTimezoneOffset()*60000); return z.toISOString().slice(0,16); };
  const errText = e => String(e?.message || e || "Something went wrong.");
  const setBusy = (id,on,label) => { const b=$(id); if(!b.dataset.label)b.dataset.label=b.textContent; b.disabled=on; b.textContent=on?label:b.dataset.label; };
  function addText(parent,tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.appendChild(el);return el;}
  function safeError(e){const s=errText(e); if(/row-level security|permission denied|42501/i.test(s))return "Supabase blocked this action. Please confirm your executive role permissions and the event-payment policies are installed.";return s;}

  async function verifyAccess(){
    const {data:sessionData,error:sessionError}=await sb.auth.getSession();
    if(sessionError)throw sessionError;
    if(!sessionData.session){show("loginPanel",true);show("deniedPanel",false);show("workspace",false);$("who").textContent="Executive sign-in required";return false;}
    const {data,error}=await sb.rpc("my_access");
    const row=Array.isArray(data)?data[0]:data;
    if(error||!row||!Array.isArray(row.perms)){await sb.auth.signOut();show("loginPanel",true);show("deniedPanel",false);show("workspace",false);msg("loginMsg","Could not verify your executive access. Please sign in again.","err");return false;}
    access={role:row.role||"",perms:row.perms};
    const admin=isEventAdmin(), reviewer=canReviewPayments();
    if(!admin&&!reviewer){show("loginPanel",false);show("deniedPanel",true);show("workspace",false);$("who").textContent="Access restricted";return false;}
    reviewerOnly=!admin;
    const {data:u}=await sb.auth.getUser();
    $("who").textContent=(u?.user?.email||"Executive")+(admin?" · Event administrator":" · Payment reviewer");
    show("loginPanel",false);show("deniedPanel",false);show("workspace",true);
    show("adminManager",admin);show("reviewerPanel",reviewerOnly);
    return true;
  }

  async function refreshAll(){
    msg("eventMsg","Loading events…");
    const {data,error}=await sb.from("naes_events").select("*").order("created_at",{ascending:false});
    if(error){msg("eventMsg",safeError(error),"err");return;}
    events=data||[];
    const {data:allTickets,error:ticketError}=await sb.from("naes_event_tickets").select("*").order("created_at",{ascending:false});
    if(ticketError){msg("eventMsg","Events loaded, but ticket totals could not be loaded: "+safeError(ticketError),"err");tickets=[];}else tickets=allTickets||[];
    renderStats();renderEvents();
    if(selectedEvent){const still=events.find(e=>e.id===selectedEvent.id);if(still){selectedEvent=still;await loadTickets();}else{selectedEvent=null;renderTickets();}}
    msg("eventMsg",events.length?"Events loaded.":"No events yet. Create your first event.","ok");
  }
  function renderStats(){
    $("statEvents").textContent=events.length;
    $("statPublished").textContent=events.filter(e=>e.status==="published").length;
    $("statTickets").textContent=tickets.length;
    $("statPending").textContent=tickets.filter(t=>t.payment_status==="pending").length;
  }
  function renderEvents(){
    const root=$("eventList");root.textContent="";
    if(!events.length){addText(root,"div","No events created yet.","empty");return;}
    events.forEach(ev=>{
      const card=document.createElement("article");card.className="event-item"+(selectedEvent?.id===ev.id?" active":"");
      const head=document.createElement("div");head.className="panel-head";
      addText(head,"div",ev.title,"event-title");
      const status=document.createElement("span");status.className="pill "+(ev.status||"draft");status.textContent=ev.status||"draft";head.appendChild(status);card.appendChild(head);
      const meta=document.createElement("div");meta.className="event-meta";
      [ev.venue||"Venue not set",dateText(ev.event_date),money(ev.ticket_price),tickets.filter(t=>t.event_id===ev.id).length+" tickets"].forEach(x=>addText(meta,"span",x));card.appendChild(meta);
      const actions=document.createElement("div");actions.className="actions";
      const pick=document.createElement("button");pick.className="btn";pick.type="button";pick.textContent="View tickets";pick.onclick=async()=>{selectedEvent=ev;renderEvents();await loadTickets();};actions.appendChild(pick);
      const edit=document.createElement("button");edit.className="btn alt";edit.type="button";edit.textContent="Edit";edit.onclick=()=>fillForm(ev);actions.appendChild(edit);
      if(ev.status!=="published"){const pub=document.createElement("button");pub.className="btn gold";pub.type="button";pub.textContent="Publish";pub.onclick=()=>setEventStatus(ev,"published");actions.appendChild(pub);}
      if(ev.status==="published"){const cancel=document.createElement("button");cancel.className="btn danger";cancel.type="button";cancel.textContent="Cancel event";cancel.onclick=()=>setEventStatus(ev,"cancelled");actions.appendChild(cancel);}
      if(ev.status==="cancelled"){const repub=document.createElement("button");repub.className="btn gold";repub.type="button";repub.textContent="Republish";repub.onclick=()=>setEventStatus(ev,"published");actions.appendChild(repub);}
      card.appendChild(actions);root.appendChild(card);
    });
  }
  function resetForm(){editingId=null;$("eventForm").reset();$("evPrice").value="0";$("formHeading").textContent="Create an event";$("saveDraft").textContent="Save as Draft";$("publishEvent").textContent="Save & Publish";msg("eventMsg","");}
  function fillForm(ev){
    editingId=ev.id;$("evTitle").value=ev.title||"";$("evDescription").value=ev.description||"";$("evVenue").value=ev.venue||"";$("evDate").value=localInput(ev.event_date);$("evDeadline").value=localInput(ev.registration_deadline);$("evPrice").value=ev.ticket_price??0;$("evLimit").value=ev.ticket_limit??"";$("evFlyer").value="";$("formHeading").textContent="Edit event";$("saveDraft").textContent="Update Draft";$("publishEvent").textContent="Update & Publish";msg("eventMsg","Editing: "+ev.title,"ok");$("eventForm").scrollIntoView({behavior:"smooth",block:"start"});
  }
  async function uploadFlyer(file){
    if(!file)return null;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("Flyer must be JPG, PNG or WebP.");
    if(file.size>1024*1024)throw new Error("Flyer must not exceed 1 MB.");
    const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
    const path="event-flyers/"+crypto.randomUUID()+"."+ext;
    const {error}=await sb.storage.from("event-flyers").upload(path,file,{upsert:false,contentType:file.type,cacheControl:"3600"});
    if(error)throw error;
    return sb.storage.from("event-flyers").getPublicUrl(path).data.publicUrl;
  }
  async function saveEvent(status){
    const title=$("evTitle").value.trim(),venue=$("evVenue").value.trim(),date=$("evDate").value,deadline=$("evDeadline").value,price=Number($("evPrice").value),limit=Number($("evLimit").value);
    if(!title||!venue||!date||!deadline||!Number.isFinite(price)||price<0||!Number.isInteger(limit)||limit<1){msg("eventMsg","Complete the required fields. Ticket price must be ₦0 or more and ticket limit must be at least 1.","err");return;}
    if(new Date(deadline)>new Date(date)){msg("eventMsg","The registration deadline must be on or before the event date.","err");return;}
    if(new Date(date)<=new Date()){msg("eventMsg","Choose a future event date.","err");return;}
    setBusy(status==="published"?"publishEvent":"saveDraft",true,"Saving…");
    try{
      const old=editingId?events.find(e=>e.id===editingId):null;
      const flyer=await uploadFlyer($("evFlyer").files[0]);
      const payload={title,description:$("evDescription").value.trim(),venue,event_date:new Date(date).toISOString(),registration_deadline:new Date(deadline).toISOString(),ticket_price:price,ticket_limit:limit,status,flyer_url:flyer||old?.flyer_url||null};
      let result;
      if(editingId)result=await sb.from("naes_events").update(payload).eq("id",editingId).select().single();
      else result=await sb.from("naes_events").insert(payload).select().single();
      if(result.error)throw result.error;
      msg("eventMsg",status==="published"?"Event saved and published. It is now visible on the Events & Tickets page.":"Event saved as a draft. It is not visible to students yet.","ok");
      resetForm();await refreshAll();
    }catch(e){msg("eventMsg",safeError(e),"err");}
    finally{setBusy(status==="published"?"publishEvent":"saveDraft",false);}
  }
  async function setEventStatus(ev,status){
    const prompt=status==="published"?"Publish "+ev.title+"? Students will be able to see and reserve tickets.":"Cancel "+ev.title+"? Students will no longer be able to reserve tickets.";
    if(!confirm(prompt))return;
    const {error}=await sb.from("naes_events").update({status}).eq("id",ev.id);
    if(error){msg("eventMsg",safeError(error),"err");return;}msg("eventMsg","Event status updated to "+status+".","ok");await refreshAll();
  }
  async function loadTickets(){
    if(!selectedEvent){$("ticketHeading").textContent="Ticket registrations";renderTickets();return;}
    $("ticketHeading").textContent="Tickets · "+selectedEvent.title;
    const {data,error}=await sb.from("naes_event_tickets").select("*").eq("event_id",selectedEvent.id).order("created_at",{ascending:false});
    if(error){msg("checkinMsg",safeError(error),"err");return;}tickets=tickets.filter(t=>t.event_id!==selectedEvent.id).concat(data||[]);renderTickets();renderStats();
  }
  function renderTickets(){
    const body=$("ticketRows");body.textContent="";
    if(!selectedEvent){const tr=body.insertRow();const td=tr.insertCell();td.colSpan=9;td.className="empty";td.textContent="Select an event to view tickets.";return;}
    const q=$("ticketSearch").value.trim().toLowerCase(),f=$("ticketFilter").value;
    const list=tickets.filter(t=>t.event_id===selectedEvent.id).filter(t=>{
      const status=t.checked_in_at?"checked":t.payment_status;
      if(f!=="all"&&status!==f)return false;
      return !q||[t.member_name,t.reg_no,t.phone,t.ticket_code].some(v=>String(v||"").toLowerCase().includes(q));
    });
    if(!list.length){const tr=body.insertRow();const td=tr.insertCell();td.colSpan=9;td.className="empty";td.textContent="No tickets match this filter.";return;}
    list.forEach(t=>{
      const tr=body.insertRow();
      [t.member_name,t.reg_no,t.phone,money(t.amount),t.checked_in_at?"Checked in":t.payment_status].forEach(v=>{const c=tr.insertCell();c.textContent=escapeText(v);});
      const receiptCell=tr.insertCell();
      if(t.receipt_path){const view=document.createElement("button");view.className="btn alt";view.type="button";view.textContent="View receipt";view.onclick=()=>viewPaymentReceipt(t);receiptCell.appendChild(view);}
      else receiptCell.textContent="Not uploaded";
      [t.ticket_code||"Awaiting approval",t.checked_in_at?dateText(t.checked_in_at):"Not checked in"].forEach(v=>{const c=tr.insertCell();c.textContent=escapeText(v);});
      const act=tr.insertCell();
      if(t.payment_status==="pending"&&t.receipt_path){const a=document.createElement("button");a.className="btn gold";a.textContent="Approve";a.onclick=()=>reviewPayment(t,true);act.appendChild(a);const r=document.createElement("button");r.className="btn danger";r.textContent="Reject";r.onclick=()=>reviewPayment(t,false);act.appendChild(r);}
      else if(t.payment_status==="pending")act.textContent="Awaiting receipt";
      else if(t.ticket_code){const copy=document.createElement("button");copy.className="btn alt";copy.textContent="Copy code";copy.onclick=()=>navigator.clipboard?.writeText(t.ticket_code).then(()=>msg("checkinMsg","Ticket code copied.","ok")).catch(()=>msg("checkinMsg","Could not copy code.","err"));act.appendChild(copy);}
      else act.textContent="—";
    });
  }

  async function viewPaymentReceipt(ticket){
    if(!ticket.receipt_path){msg("checkinMsg","No receipt has been uploaded for this ticket.","err");return;}
    const {data,error}=await sb.storage.from("event-payment-proofs").createSignedUrl(ticket.receipt_path,300);
    if(error||!data?.signedUrl){msg("checkinMsg","Could not open the payment receipt. Check the event-payment-proofs storage policies.","err");return;}
    window.open(data.signedUrl,"_blank","noopener,noreferrer");
  }
  async function reviewPayment(ticket,approve){
    const prompt=approve?"Confirm that the funds have arrived in the NAES-OAU PalmPay account before approving this ticket. Continue?":"Reject this event ticket payment?";if(!confirm(prompt))return;
    const {error}=await sb.rpc("naes_event_review_payment",{p_ticket_id:ticket.id,p_approve:approve});
    if(error){msg("checkinMsg",safeError(error),"err");return;}msg("checkinMsg","Ticket payment "+(approve?"approved":"rejected")+".","ok");await loadTickets();
  }
  async function refreshPaymentQueue(){
    msg("reviewMsg","Loading pending payment receipts…");
    const {data,error}=await sb.rpc("naes_event_payment_queue");
    if(error){msg("reviewMsg",safeError(error),"err");return;}
    renderPaymentQueue(data||[]);
    msg("reviewMsg",(data||[]).length?"Pending event payments loaded. Verify each transfer in PalmPay before approving.":"There are no pending event-payment receipts.","ok");
  }
  function renderPaymentQueue(rows){
    const body=$("reviewRows");body.textContent="";
    if(!rows.length){const tr=body.insertRow();const td=tr.insertCell();td.colSpan=8;td.className="empty";td.textContent="No pending event-payment receipts.";return;}
    rows.forEach(item=>{
      const ticket={...item,id:item.id||item.ticket_id,receipt_path:item.receipt_path};
      const tr=body.insertRow();
      const values=[item.event_title||item.title||"Event",item.member_name||item.full_name||"—",item.reg_no||"—",item.phone||"—",money(item.amount??item.ticket_price),dateText(item.created_at)];
      values.forEach(v=>{const td=tr.insertCell();td.textContent=escapeText(v);});
      const receipt=tr.insertCell();
      if(ticket.receipt_path){const view=document.createElement("button");view.className="btn alt";view.type="button";view.textContent="View receipt";view.onclick=()=>viewReviewerReceipt(ticket);receipt.appendChild(view);}else receipt.textContent="Not uploaded";
      const action=tr.insertCell();
      if(ticket.receipt_path){
        const approve=document.createElement("button");approve.className="btn gold";approve.type="button";approve.textContent="Approve";approve.onclick=()=>reviewQueuedPayment(ticket,true);action.appendChild(approve);
        const reject=document.createElement("button");reject.className="btn danger";reject.type="button";reject.textContent="Reject";reject.onclick=()=>reviewQueuedPayment(ticket,false);action.appendChild(reject);
      }else action.textContent="Awaiting receipt";
    });
  }
  async function viewReviewerReceipt(ticket){
    const {data,error}=await sb.storage.from("event-payment-proofs").createSignedUrl(ticket.receipt_path,300);
    if(error||!data?.signedUrl){msg("reviewMsg","Could not open the receipt. Check the event-payment-proofs reviewer storage policy.","err");return;}
    window.open(data.signedUrl,"_blank","noopener,noreferrer");
  }
  async function reviewQueuedPayment(ticket,approve){
    const prompt=approve?"Have you confirmed that the money has arrived in the NAES-OAU PalmPay account? Only approve after checking the account. Continue?":"Reject this event-payment receipt?";
    if(!confirm(prompt))return;
    const {error}=await sb.rpc("naes_event_review_payment",{p_ticket_id:ticket.id,p_approve:approve});
    if(error){msg("reviewMsg",safeError(error),"err");return;}
    msg("reviewMsg","Payment "+(approve?"approved":"rejected")+" successfully.","ok");
    await refreshPaymentQueue();
  }

  async function checkIn(code){
    code=String(code||"").trim();if(!code){msg("checkinMsg","Enter or scan a ticket code first.","err");return;}
    setBusy("checkCode",true,"Checking…");
    try{const {data,error}=await sb.rpc("naes_event_checkin",{p_ticket_code:code});if(error)throw error;msg("checkinMsg",typeof data==="string"?data:"Ticket checked in successfully.","ok");$("manualCode").value="";await loadTickets();}
    catch(e){msg("checkinMsg",safeError(e),"err");}
    finally{setBusy("checkCode",false);}
  }
  async function startScanner(){
    if(!window.Html5Qrcode){msg("checkinMsg","QR scanner library did not load. You can still enter the ticket code manually.","err");return;}
    try{show("qrReader",true);scanner=new Html5Qrcode("qrReader");await scanner.start({facingMode:"environment"},{fps:10,qrbox:{width:230,height:230}},async decoded=>{await stopScanner();await checkIn(decoded);},()=>{});scanRunning=true;$("startScan").disabled=true;$("stopScan").disabled=false;msg("checkinMsg","Camera ready. Point it at a ticket QR code.","ok");}
    catch(e){msg("checkinMsg","Could not start camera. Allow camera access or enter the ticket code manually.","err");show("qrReader",false);}
  }
  async function stopScanner(){if(scanner&&scanRunning){try{await scanner.stop();await scanner.clear();}catch(e){} }scanner=null;scanRunning=false;show("qrReader",false);$("startScan").disabled=false;$("stopScan").disabled=true;}

  $("loginForm").addEventListener("submit",async e=>{e.preventDefault();const {error}=await sb.auth.signInWithPassword({email:$("loginEmail").value.trim(),password:$("loginPassword").value});if(error){msg("loginMsg","Email or password is incorrect.","err");return;}msg("loginMsg","Signed in. Checking permissions…","ok");if(await verifyAccess()){if(reviewerOnly)await refreshPaymentQueue();else await refreshAll();}});
  $("signOutDenied").addEventListener("click",async()=>{await sb.auth.signOut();location.reload();});
  $("saveDraft").addEventListener("click",()=>saveEvent("draft"));$("publishEvent").addEventListener("click",()=>saveEvent("published"));$("resetForm").addEventListener("click",resetForm);
  $("refreshEvents").addEventListener("click",refreshAll);$("refreshTickets").addEventListener("click",loadTickets);$("refreshReviewQueue").addEventListener("click",refreshPaymentQueue);$("ticketSearch").addEventListener("input",renderTickets);$("ticketFilter").addEventListener("change",renderTickets);
  $("checkCode").addEventListener("click",()=>checkIn($("manualCode").value));$("manualCode").addEventListener("keydown",e=>{if(e.key==="Enter")checkIn($("manualCode").value)});
  $("startScan").addEventListener("click",startScanner);$("stopScan").addEventListener("click",stopScanner);
  window.addEventListener("pagehide",()=>{if(scanner&&scanRunning)scanner.stop().catch(()=>{});});
  (async()=>{try{if(await verifyAccess()){if(reviewerOnly)await refreshPaymentQueue();else await refreshAll();}}catch(e){show("loginPanel",true);msg("loginMsg",safeError(e),"err");}})();
})();