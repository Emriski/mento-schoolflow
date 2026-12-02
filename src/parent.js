import { createClient } from "@supabase/supabase-js";
import { attachMicDictationButton, mountGeminiAssistant, setAiAuthTokenProvider, fetchFeatureFlags } from "./ai-helpers.js";
import { renderTermScoreTrendHtml } from "./score-trend-chart.js";
import { renderParentChildInsightsHtml } from "./analytics-centre.js";
import { renderMiniStripHtml } from "./analytics-charts.js";
import {
 installMapsQuotaDefense,
 setMapsAuthTokenProvider,
 resetMapsAvailabilityCache,
 checkMapsAvailability,
 buildExternalMapsUrl,
 createSchoolMap,
 createPinMarker,
 mountPlaceAutocomplete,
 computeSchoolRoute,
 loadCampusLocation,
 saveCampusLocation,
 DEFAULT_NG_CENTER,
} from "./maps-helpers.js";

installMapsQuotaDefense();

// Use production Supabase on production builds or canonical live hosts; Vercel previews and local dev use staging.
const PROD_HOSTS=['mento-schoolflow.vercel.app','mento-schoolflow-mento-solutions.vercel.app','mento-schoolflow-git-main-mento-solutions.vercel.app'];
const isProductionHost=__SCHOOLFLOW_ENV__==='production'||(__SCHOOLFLOW_ENV__!=='preview'&&PROD_HOSTS.includes(window.location.hostname));
const SUPABASE_URL=__SCHOOLFLOW_SUPABASE_URL__||(isProductionHost?'https://rkwcfkkckfitcgvstekr.supabase.co':'https://jzrxzbejnudzkhbjyxai.supabase.co');
const SUPABASE_PUBLISHABLE_KEY=__SCHOOLFLOW_SUPABASE_ANON_KEY__||(isProductionHost?'sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC':'sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o');
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{storageKey:'schoolflow-parent-auth-token'}});
const getSessionAccessToken=async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||''};
setAiAuthTokenProvider(getSessionAccessToken);
setMapsAuthTokenProvider(getSessionAccessToken);
let featureFlags={aiChat:false,aiTranscribe:false,maps:false};
const $=id=>document.getElementById(id);let user=null,children=[],results=[],fees=[],attendance=[],schoolId=null,activeConversation=null,chatChannel=null,parentAttendanceChannel=null,chatMode='parent_teacher',chatRecipients=[],pendingChatMessageId=null,recoveryMode=false;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₦'+Number(v||0).toLocaleString('en-NG');
function message(t,type=''){ $('message').textContent=t;$('message').className='message '+type;$('message').classList.remove('hidden');}
function setParentAuthTab(mode){
 const isSignup=mode==='signup';
 $('parentAuthTabLogin')?.classList.toggle('active',!isSignup);
 $('parentAuthTabSignup')?.classList.toggle('active',isSignup);
 $('parentAuthTabLogin')?.setAttribute('aria-selected',String(!isSignup));
 $('parentAuthTabSignup')?.setAttribute('aria-selected',String(isSignup));
 $('parentAuthPanelLogin')?.classList.toggle('hidden',isSignup);
 $('parentAuthPanelSignup')?.classList.toggle('hidden',!isSignup);
}
$('parentAuthTabLogin')?.addEventListener('click',()=>setParentAuthTab('login'));
$('parentAuthTabSignup')?.addEventListener('click',()=>setParentAuthTab('signup'));
const PARENT_TAB_LABELS={children:'My Children',results:'Academic Results',attendance:'Attendance',fees:'School Fees',messages:'Messages',campus:'Campus & Directions'};
const parentMobileMq=window.matchMedia('(max-width: 900px)');
const isParentMobile=()=>parentMobileMq.matches;
function closeParentMobileSidebar(){
 $('parentSidebar')?.classList.remove('mobile-open');
 $('parentSidebarBackdrop')?.classList.add('hidden');
 document.body.classList.remove('mobile-drawer-open');
 if(isParentMobile())$('parentMenuBtn')?.setAttribute('aria-expanded','false');
}
function openParentMobileSidebar(){
 const sidebar=$('parentSidebar');if(!sidebar)return;
 sidebar.classList.add('mobile-open');
 $('parentSidebarBackdrop')?.classList.remove('hidden');
 document.body.classList.add('mobile-drawer-open');
 $('parentMenuBtn')?.setAttribute('aria-expanded','true');
}
function toggleParentSidebar(event){
 event?.stopPropagation();
 if(isParentMobile()){
  const sidebar=$('parentSidebar');if(!sidebar)return;
  if(sidebar.classList.contains('mobile-open'))closeParentMobileSidebar();
  else openParentMobileSidebar();
 }else{
  const collapsed=document.body.classList.toggle('sidebar-collapsed');
  try{localStorage.setItem('sf-sidebar-collapsed',collapsed?'1':'0')}catch(_e){}
  $('parentMenuBtn')?.setAttribute('aria-expanded',String(!collapsed));
 }
}
try{if(localStorage.getItem('sf-sidebar-collapsed')==='1')document.body.classList.add('sidebar-collapsed')}catch(_e){}
$('parentMenuBtn')?.addEventListener('click',toggleParentSidebar);
$('closeParentSidebarBtn')?.addEventListener('click',e=>{e.stopPropagation();closeParentMobileSidebar()});
$('parentSidebarBackdrop')?.addEventListener('click',e=>{e.stopPropagation();closeParentMobileSidebar()});
$('parentSidebar')?.addEventListener('click',e=>e.stopPropagation());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('parentSidebar')?.classList.contains('mobile-open'))closeParentMobileSidebar()});
parentMobileMq.addEventListener?.('change',e=>{if(!e.matches)closeParentMobileSidebar()});
function setParentTab(tab){
 closeParentMobileSidebar();
 document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));
 ['children','results','attendance','fees','messages','campus'].forEach(id=>$(id).classList.toggle('hidden',id!==tab));
 const crumb=$('parentActiveCrumb');
 if(crumb){const strong=crumb.querySelector('strong');if(strong)strong.textContent=PARENT_TAB_LABELS[tab]||'Parent Portal';}
 if(tab==='campus')initParentCampusMap();
}
$('parentMessagesShortcut')?.addEventListener('click',()=>setParentTab('messages'));
function closeParentUserMenu(){
 $('parentUserMenu')?.classList.add('hidden');
 $('parentUserMenuBtn')?.setAttribute('aria-expanded','false');
}
$('parentUserMenuBtn')?.addEventListener('click',e=>{
 e.stopPropagation();
 const menu=$('parentUserMenu');
 if(!menu)return;
 const open=menu.classList.contains('hidden');
 menu.classList.toggle('hidden',!open);
 $('parentUserMenuBtn')?.setAttribute('aria-expanded',String(open));
});
document.addEventListener('click',e=>{
 if(!e.target?.closest?.('#parentUserProfile'))closeParentUserMenu();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')closeParentUserMenu();
});
function showApp(on){
 document.body.classList.toggle('workspace-active',on);
 $('auth').classList.toggle('hidden',on);
 $('dashboard').classList.toggle('hidden',!on);
 $('signOut').classList.toggle('hidden',!on);
 $('parentMenuBtn')?.classList.toggle('hidden',!on);
 $('parentActiveCrumb')?.classList.toggle('hidden',!on);
 $('parentMessagesShortcut')?.classList.toggle('hidden',!on);
 $('parentUserProfile')?.classList.toggle('hidden',!on);
 closeParentUserMenu();
 if(!on)closeParentMobileSidebar();
}
function closeParentAttendanceChannel(){
 if(parentAttendanceChannel){db.removeChannel(parentAttendanceChannel);parentAttendanceChannel=null}
}
async function refreshParentAttendance(){
 const ids=children.map(c=>c.id);
 if(!ids.length){attendance=[];render();return}
 const a=await db.from('attendance_records').select('id,student_id,status,marked_at,session_id').in('student_id',ids).order('marked_at',{ascending:false});
 if(a.error)throw a.error;
 let next=a.data||[];
 const sessionIds=[...new Set(next.map(x=>x.session_id).filter(Boolean))];
 if(sessionIds.length){
  const ss=await db.from('attendance_sessions').select('id,attendance_date,class_id').in('id',sessionIds);
  if(ss.error)throw ss.error;
  const map=new Map((ss.data||[]).map(x=>[x.id,x]));
  next=next.map(x=>({...x,session:map.get(x.session_id)}));
 }
 attendance=next;
 render();
}
function subscribeParentAttendanceRealtime(){
 closeParentAttendanceChannel();
 const linkedIds=new Set(children.map(c=>c.id));
 if(!linkedIds.size)return;
 parentAttendanceChannel=db.channel('parent-attendance-'+(user?.id||'anon')).on(
  'postgres_changes',
  {event:'*',schema:'public',table:'attendance_records'},
  payload=>{
   const newSid=payload.new?.student_id;
   const oldSid=payload.old?.student_id;
   const oldId=payload.old?.id;
   const matchesChild=(newSid&&linkedIds.has(newSid))||(oldSid&&linkedIds.has(oldSid))||(oldId&&attendance.some(r=>r.id===oldId));
   if(matchesChild||payload.eventType==='DELETE'){
    refreshParentAttendance().catch(()=>{});
   }
  }
 ).subscribe();
}
async function applyParentFeatureFlags(){
 featureFlags=await fetchFeatureFlags();
 $('openParentAssistant')?.classList.toggle('hidden',!featureFlags.aiChat||!user);
 $('dictateParentChatBtn')?.classList.toggle('hidden',!featureFlags.aiTranscribe);
}
async function load(){
 if(recoveryMode)return;
 closeParentAttendanceChannel();
 user=(await db.auth.getUser()).data.user;if(!user){showApp(false);$('openParentAssistant')?.classList.add('hidden');return}showApp(false);
 // Staff accounts must use the staff portal, even if a guardian link exists.
 const staffProfile=await db.from('profiles').select('id,role').eq('id',user.id).maybeSingle();
 if(staffProfile.error)throw staffProfile.error;
 if(staffProfile.data){await db.auth.signOut();user=null;showApp(false);message('This account is registered as '+staffProfile.data.role.replace('_',' ')+'. Please sign in through the Staff Portal.','error');return}
 // Parent access requires an explicit guardian link for this authenticated account.
 const g=await db.from('student_guardians').select('student_id,school_id,guardian_name').eq('guardian_user_id',user.id);
 if(g.error)throw g.error;
 showApp(true);
 await applyParentFeatureFlags();
 const ids=[...new Set((g.data||[]).map(x=>x.student_id))];schoolId=g.data?.[0]?.school_id||null;
 if(!ids.length){children=[];results=[];fees=[];attendance=[];render();message('No children are linked to '+(user.email||'this account')+' yet. Confirm your email address is saved on your child\'s guardian record, then ask the school administrator to verify and link your parent account.','');return}
 const [s,r,f,a]=await Promise.all([
  db.from('students').select('id,full_name,student_code,class_id,school_id,active').in('id',ids).eq('active',true),
  db.from('student_results').select('id,student_id,academic_year,term,subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,created_at').in('student_id',ids).order('created_at',{ascending:false}),
  db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,updated_at').in('student_id',ids).order('updated_at',{ascending:false}),
  db.from('attendance_records').select('id,student_id,status,marked_at,session_id').in('student_id',ids).order('marked_at',{ascending:false})
 ]);
 for(const x of [s,r,f,a])if(x.error)throw x.error;
 children=s.data||[];results=r.data||[];fees=f.data||[];attendance=a.data||[];
 const sessionIds=[...new Set(attendance.map(x=>x.session_id).filter(Boolean))];
 if(sessionIds.length){const ss=await db.from('attendance_sessions').select('id,attendance_date,class_id').in('id',sessionIds);if(ss.error)throw ss.error;const map=new Map((ss.data||[]).map(x=>[x.id,x]));attendance=attendance.map(x=>({...x,session:map.get(x.session_id)}));}
 render();
 subscribeParentAttendanceRealtime();
 await loadConversations();
}

function chatStatus(t){$('chatStatus').textContent=t||''}
function closeChatChannel(){if(chatChannel){db.removeChannel(chatChannel);chatChannel=null}}
async function loadConversations(){
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id,updated_at').order('updated_at',{ascending:false});
 if(error)throw error;
 const rows=data||[];
 $('conversationList').innerHTML=rows.length?rows.map(x=>'<button type="button" class="chat-item '+(x.id===activeConversation?'active':'')+'" data-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong><br><small>'+esc(x.conversation_type.replace('_',' '))+'</small></button>').join(''):'<p class="notice">No conversations yet.</p>';
}
async function startNewChat(type){
 chatMode=type;$('newConversation').classList.remove('hidden');$('chatActive').classList.add('hidden');
 $('chatStudent').innerHTML=children.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.full_name)+'</option>').join('');
 $('chatRecipient').innerHTML='<option value="">Loading recipients…</option>';
 const table=type==='parent_teacher'?'teacher':'admin';
 const {data,error}=await db.rpc('schoolflow_parent_message_recipients',{p_role:table});
 if(error)throw error;
 chatRecipients=data||[];
 $('chatRecipient').innerHTML=chatRecipients.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.full_name)+'</option>').join('')||'<option value="">No '+(table==='teacher'?'teachers':'administrators')+' available</option>';
}
async function createChat(){
 const studentId=$('chatStudent').value,recipient=$('chatRecipient').value,subject=$('chatSubject').value.trim();
 if(!studentId||!recipient||!subject)throw new Error('Choose your child, recipient and enter a subject.');
 const {data,error}=await db.rpc('schoolflow_create_conversation',{p_type:chatMode,p_student_id:studentId,p_recipient_user_id:recipient,p_subject:subject});
 if(error)throw error;
 $('newConversation').classList.add('hidden');$('chatActive').classList.remove('hidden');$('chatSubject').value='';
 await loadConversations();await openConversation(data);
}
async function openConversation(id){
 activeConversation=id;pendingChatMessageId=null;closeChatChannel();
 const {data:conv,error}=await db.from('school_conversations').select('id,subject,conversation_type').eq('id',id).single();
 if(error)throw error;
 $('chatTitle').textContent=conv.subject;$('chatBody').disabled=false;$('sendChatMessage').disabled=false;$('dictateParentChatBtn').disabled=false;
 await renderChatMessages();
 chatChannel=db.channel('parent-chat-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'school_messages',filter:'conversation_id=eq.'+id},()=>renderChatMessages().catch(e=>chatStatus(e.message))).subscribe();
 await loadConversations();
}
async function renderChatMessages(){
 if(!activeConversation)return;
 const {data,error}=await db.from('school_messages').select('id,sender_id,body,created_at').eq('conversation_id',activeConversation).order('created_at',{ascending:true}).limit(200);
 if(error)throw error;
 $('chatMessages').innerHTML=(data||[]).map(x=>'<div class="bubble '+(x.sender_id===user.id?'mine':'')+'"><div>'+esc(x.body).replace(/\n/g,'<br>')+'</div><small>'+esc(new Date(x.created_at).toLocaleString())+(x.sender_id===user.id?' · You':'')+'</small></div>').join('')||'<p class="muted">No messages yet. Send the first message.</p>';
 $('chatMessages').scrollTop=$('chatMessages').scrollHeight;
}
async function sendChat(){
 const body=$('chatBody').value.trim();if(!body||!activeConversation)return;
 const b=$('sendChatMessage');b.disabled=true;chatStatus('Sending…');
 if(!pendingChatMessageId)pendingChatMessageId=crypto.randomUUID();
 try{
  const {error}=await db.from('school_messages').insert({conversation_id:activeConversation,sender_id:user.id,client_message_id:pendingChatMessageId,body});
  if(error)throw error;
  $('chatBody').value='';pendingChatMessageId=null;chatStatus('Sent');await renderChatMessages();
 }catch(e){chatStatus('Message not sent: '+e.message+'. Your text is still here—tap Send to retry.')}
 finally{b.disabled=false}
}
$('newTeacherChat').addEventListener('click',()=>startNewChat('parent_teacher').catch(e=>chatStatus(e.message)));
$('newAdminChat').addEventListener('click',()=>startNewChat('parent_admin').catch(e=>chatStatus(e.message)));
$('createConversation').addEventListener('click',()=>createChat().catch(e=>chatStatus(e.message)));
$('cancelConversation').addEventListener('click',()=>{$('newConversation').classList.add('hidden');$('chatActive').classList.remove('hidden')});
$('sendChatMessage').addEventListener('click',()=>sendChat());
$('chatBody').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat()}});
$('conversationList').addEventListener('click',e=>{const b=e.target.closest('[data-conversation]');if(b)openConversation(b.dataset.conversation).catch(x=>chatStatus(x.message))});

function childName(id){return children.find(c=>c.id===id)?.full_name||'Student'}
function render(){
 const label=user?.email?user.email.split('@')[0]:'Parent';
 const initials=String(label).replace(/[^a-zA-Z0-9]/g,' ').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n.charAt(0)).join('').toUpperCase()||'PA';
 if($('parentUserAvatar'))$('parentUserAvatar').textContent=initials;
 if($('parentUserName'))$('parentUserName').textContent=user?.email||'Parent';
 $('welcome').textContent='Welcome back'+(user?.email?', '+label:'');$('childCount').textContent=children.length;$('resultCount').textContent=results.length;$('balance').textContent=money(fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)),0));
 $('children').innerHTML='<div class="section-head"><h2>Your children</h2><p>Attendance consistency, latest term summary, fee progress, and 3-term average score trends for your linked children.</p></div>'+(children.length?children.map(c=>{const childResults=results.filter(r=>r.student_id===c.id);const childAtt=attendance.filter(a=>a.student_id===c.id);const childFees=fees.filter(f=>f.student_id===c.id);return '<article class="student student-detailed"><div class="student-head"><div class="student-mark" aria-hidden="true">'+esc(String(c.full_name||'S').trim().split(' ').filter(Boolean).slice(0,2).map(n=>n.charAt(0)).join('').toUpperCase())+'</div><div class="student-copy"><h3>'+esc(c.full_name)+'</h3><div class="muted">Student ID: '+esc(c.student_code||'Not assigned')+'</div></div></div>'+renderParentChildInsightsHtml({child:c,results:childResults,attendance:childAtt,fees:childFees})+renderTermScoreTrendHtml(childResults,{studentName:c.full_name,compact:true})+'</article>'}).join(''):'<p class="muted">No linked children found. Please contact your school office to complete account linking.</p>');
 const validPcts=results.map(r=>Number(r.percentage)).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
 const avgPct=validPcts.length?Math.round((validPcts.reduce((s,v)=>s+v,0)/validPcts.length)*10)/10:null;
 const passRate=validPcts.length?Math.round((validPcts.filter(v=>v>=50).length/validPcts.length)*1000)/10:null;
 const resultsStrip=results.length?renderMiniStripHtml([
  {label:'Published Records',value:String(results.length),sub:`Across ${children.length} linked ${children.length===1?'child':'children'}`},
  {label:'Overall Average',value:avgPct!==null?`${avgPct}%`:'—',sub:validPcts.length?`Based on ${validPcts.length} graded subjects`:'No percentages yet',tone:avgPct!==null&&avgPct>=70?'green':'default'},
  {label:'Pass Rate (≥50%)',value:passRate!==null?`${passRate}%`:'—',sub:validPcts.length?`${validPcts.filter(v=>v>=50).length}/${validPcts.length} passed`:'',tone:passRate!==null&&passRate>=80?'green':passRate!==null&&passRate<60?'amber':'default'}
 ]):'';
 $('results').innerHTML='<h2>Academic results</h2>'+resultsStrip+(results.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Subject</th><th>Score</th><th>Grade</th><th>Remarks</th></tr></thead><tbody>'+results.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td>'+esc(x.subject)+'</td><td>'+esc(x.total_score)+' / '+esc(x.total_max)+' ('+esc(x.percentage)+'%)</td><td>'+esc(x.grade)+'</td><td>'+esc(x.remarks||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>No results have been published for your linked children yet.</p>');
 const attPresent=attendance.filter(a=>a.status==='present').length;
 const attLate=attendance.filter(a=>a.status==='late').length;
 const attAbsent=attendance.filter(a=>a.status==='absent').length;
 const attTotal=attPresent+attLate+attAbsent;
 const attRate=attTotal>0?Math.round(((attPresent+attLate)/attTotal)*1000)/10:null;
 const attStrip=attendance.length?renderMiniStripHtml([
  {label:'Attendance Rate',value:attRate!==null?`${attRate}%`:'—',sub:`${attTotal} recorded school days`,tone:attRate!==null&&attRate>=90?'green':attRate!==null&&attRate<80?'amber':'default'},
  {label:'Present & Late',value:String(attPresent+attLate),sub:`${attPresent} on time · ${attLate} late`,tone:'green'},
  {label:'Absences',value:String(attAbsent),sub:attAbsent===0?'Perfect presence':'Days marked absent',tone:attAbsent>0?'amber':'green'}
 ]):'';
 $('attendance').innerHTML='<h2>Attendance history</h2>'+attStrip+(attendance.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Date</th><th>Status</th></tr></thead><tbody>'+attendance.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.session?.attendance_date||x.marked_at||'—')+'</td><td>'+esc(x.status)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No attendance records available yet.</p>');
 const feeDueTotal=fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)),0);
 const feePaidTotal=fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_paid||0)),0);
 const feeBalTotal=Math.max(0,feeDueTotal-feePaidTotal);
 const feePaidPct=feeDueTotal>0?Math.min(100,Math.round((feePaidTotal/feeDueTotal)*1000)/10):null;
 const feeStrip=fees.length?renderMiniStripHtml([
  {label:'Total Billed',value:money(feeDueTotal),sub:`${fees.length} fee ${fees.length===1?'record':'records'}`},
  {label:'Total Paid',value:money(feePaidTotal),sub:feePaidPct!==null?`${feePaidPct}% settled`:'',tone:'green'},
  {label:'Outstanding Balance',value:money(feeBalTotal),sub:feeBalTotal===0?'All cleared':'Balance due',tone:feeBalTotal>0?'amber':'green'}
 ]):'';
 $('fees').innerHTML='<h2>School fees</h2>'+feeStrip+(fees.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Amount due</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>'+fees.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td>'+money(x.amount_due)+'</td><td>'+money(x.amount_paid)+'</td><td>'+money(Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)))+'</td><td><span class="fee-status fee-'+esc(x.payment_status||'unpaid')+'">'+esc((x.payment_status||'unpaid').replace('_',' '))+'</span></td></tr>').join('')+'</tbody></table></div>':'<p>No fee records available yet.</p>');
}
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
const parentPortalRedirectUrl=()=>new URL('parent.html',window.location.origin).href;
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('email').value.trim().toLowerCase();if(!email){message('Enter your account email address first, then select Forgot password again.','error');$('email').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:parentPortalRedirectUrl()});if(error)throw error;message('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){message(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;recoveryMode=false;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();message('Your password has been updated. You can now use it to sign in.','success');await load()}catch(e){message(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('login').addEventListener('submit',async e=>{e.preventDefault();try{const {error}=await db.auth.signInWithPassword({email:$('email').value.trim().toLowerCase(),password:$('password').value});if(error)throw error;message('Signed in successfully.','success');await load()}catch(e){message(e.message||'Unable to sign in.','error')}});
$('signup').addEventListener('submit',async e=>{e.preventDefault();try{const email=$('newEmail').value.trim().toLowerCase();const {data,error}=await db.auth.signUp({email,password:$('newPassword').value,options:{emailRedirectTo:parentPortalRedirectUrl()}});if(error)throw error;if(data.session){message('Account created. Loading your dashboard.','success');await load()}else message('Account created for '+email+'. Check your email to verify your address, then sign in so the school can link your account.','success')}catch(e){message(e.message||'Unable to create account.','error')}});
$('signOut').addEventListener('click',async()=>{closeParentUserMenu();closeChatChannel();closeParentAttendanceChannel();resetMapsAvailabilityCache();await db.auth.signOut();user=null;$('openParentAssistant')?.classList.add('hidden');showApp(false);message('You have signed out.')});
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setParentTab(b.dataset.tab)));

/* Gemini voice dictation for Parent Messages */
attachMicDictationButton($('dictateParentChatBtn'),$('chatBody'),{context:'general',statusEl:$('chatStatus'),append:true});

/* Slide-over Gemini Family Assistant */
mountGeminiAssistant({
 portal:'parent',
 title:'Family Assistant',
 subtitle:'Ask plain-language questions about your children\'s attendance, results, or fees.',
 allowSearch:false,
 triggerButtons:[$('openParentAssistant')],
 getContext:()=>{
  const attendanceCounts={present:0,late:0,absent:0};
  attendance.forEach(a=>{if(Object.prototype.hasOwnProperty.call(attendanceCounts,a.status))attendanceCounts[a.status]++});
  const totalBalance=fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)),0);
  return {
   role:'parent',
   children:children.map(c=>({name:c.full_name,code:c.student_code||''})),
   recentResults:results.slice(0,12).map(r=>({student:childName(r.student_id),term:r.term,year:r.academic_year,subject:r.subject,score:r.total_score+'/'+r.total_max,percentage:r.percentage,grade:r.grade,remarks:r.remarks||''})),
   attendanceSummary:attendanceCounts,
   feeBalanceNaira:totalBalance,
   feeItems:fees.slice(0,8).map(f=>({student:childName(f.student_id),term:f.term,year:f.academic_year,due:f.amount_due,paid:f.amount_paid,status:f.payment_status}))
  };
 },
 getQuickPrompts:()=>[
  {label:'Explain results',prompt:'Summarize my linked child\'s recent academic results in plain language and highlight strengths plus subjects to support at home.'},
  {label:'Check attendance',prompt:'Summarize my child\'s attendance summary and suggest simple home routines to keep punctuality strong.'},
  {label:'Check fee balance',prompt:'Explain my current school fee balances and help me draft a polite question to the school office about payment options.'},
  {label:'Message teacher',prompt:'Help me draft a polite, concise message to my child\'s class teacher asking for an update on their classwork.'}
 ]
});

/* Google Maps Platform: School Campus & Directions */
let parentMap=null,parentMapInit=false,parentOrigin=null,parentMarkers=[],parentRoutePolylines=[];

function setParentMapStatus(text){
 const el=$('parentMapStatus');
 if(!el)return;
 el.textContent=text||'';
 el.classList.toggle('hidden',!text);
}

function renderParentCampusInfo(){
 const campus=loadCampusLocation(schoolId||'default');
 if($('parentCampusName'))$('parentCampusName').textContent=campus?.name||'School campus';
 if($('parentCampusAddress')){
  $('parentCampusAddress').textContent=campus?.formattedAddress||'No campus address set yet. Enter your school address below or ask the school office to save it in the Staff Portal.';
 }
 if($('parentCampusFallbackInput')&&!$('parentCampusFallbackInput').value&&campus?.formattedAddress){
  $('parentCampusFallbackInput').value=campus.formattedAddress;
 }
 const externalLink=$('parentCampusExternalLink');
 const mapsUrl=buildExternalMapsUrl(campus);
 if(externalLink){
  if(mapsUrl){
   externalLink.href=mapsUrl;
   externalLink.classList.remove('hidden');
  }else{
   externalLink.classList.add('hidden');
  }
 }
 const dropEl=$('parentCampusDropoff');
 if(dropEl){
  if(campus?.dropoffNote){
   dropEl.textContent='Drop-off / gate info: '+campus.dropoffNote;
   dropEl.classList.remove('hidden');
  }else{
   dropEl.classList.add('hidden');
  }
 }
 return campus;
}

function clearParentRoute(){
 parentRoutePolylines.forEach(p=>p.setMap(null));
 parentRoutePolylines=[];
 $('parentRouteSummary')?.classList.add('hidden');
}

async function renderParentMarkers(){
 if(!parentMap)return;
 parentMarkers.forEach(m=>{m.map=null});
 parentMarkers=[];
 const campus=renderParentCampusInfo();
 if(campus&&typeof campus.lat==='number'&&typeof campus.lng==='number'){
  const m=await createPinMarker({
   map:parentMap,
   position:{lat:campus.lat,lng:campus.lng},
   title:(campus.name||'School campus')+' · '+campus.formattedAddress,
   glyphText:'SCH',
   background:'#15803d',
   borderColor:'#0f573c',
   glyphColor:'#ffffff'
  });
  parentMarkers.push(m);
  if(!parentOrigin){
   parentMap.setCenter({lat:campus.lat,lng:campus.lng});
   parentMap.setZoom(14);
  }
 }
 if(parentOrigin&&typeof parentOrigin.lat==='number'&&typeof parentOrigin.lng==='number'){
  const m=await createPinMarker({
   map:parentMap,
   position:{lat:parentOrigin.lat,lng:parentOrigin.lng},
   title:parentOrigin.label||'Your starting location',
   glyphText:'YOU',
   background:'#241e5c',
   borderColor:'#191445',
   glyphColor:'#ffffff'
  });
  parentMarkers.push(m);
 }
}

async function calculateParentDirections(){
 const campus=loadCampusLocation(schoolId||'default');
 if(!campus||typeof campus.lat!=='number'||typeof campus.lng!=='number'){setParentMapStatus('Search and select the school campus pin first, or tap "Open in Google Maps" above.');return}
 if(!parentOrigin){setParentMapStatus('Enter your starting location or tap "Use my current location" first.');return}
 clearParentRoute();
 setParentMapStatus('Calculating route to school campus…');
 try{
  const mode=$('parentTravelMode')?.value||'DRIVE';
  const result=await computeSchoolRoute({
   origin:{lat:parentOrigin.lat,lng:parentOrigin.lng},
   destination:{lat:campus.lat,lng:campus.lng},
   travelMode:mode,
   map:parentMap
  });
  if(!result){setParentMapStatus('No route found between those two locations.');return}
  parentRoutePolylines=result.polylines||[];
  if($('parentRouteDuration'))$('parentRouteDuration').textContent=result.durationText;
  if($('parentRouteDistance'))$('parentRouteDistance').textContent=result.distanceText;
  $('parentRouteSummary')?.classList.remove('hidden');
  setParentMapStatus((mode==='WALK'?'Walking':'Driving')+' route to '+(campus.name||'school campus')+' displayed.');
 }catch(err){
  setParentMapStatus(err.message||'Could not calculate directions right now.');
 }
}

function enableParentCampusFallback(){
 $('parentMapsInteractiveWrap')?.classList.add('hidden');
 $('parentCampusFallbackBox')?.classList.remove('hidden');
 setParentMapStatus('');
}

$('saveParentCampusFallbackBtn')?.addEventListener('click',()=>{
 const addr=$('parentCampusFallbackInput')?.value.trim()||'';
 if(!addr){message('Enter your school campus address first.','error');return}
 const existing=loadCampusLocation(schoolId||'default');
 saveCampusLocation(schoolId||'default',{
  ...(existing||{}),
  formattedAddress:addr,
  name:existing?.name||'School campus',
  lat:existing?.formattedAddress===addr?existing.lat:null,
  lng:existing?.formattedAddress===addr?existing.lng:null,
  updatedAt:new Date().toISOString()
 });
 renderParentCampusInfo();
 message('School campus address saved. Tap "Open in Google Maps" for directions.','success');
});

async function initParentCampusMap(){
 const campus=renderParentCampusInfo();
 if(parentMapInit||!$('parentCampusMap')){
  if(parentMap)renderParentMarkers().catch(()=>{});
  return;
 }
 parentMapInit=true;
 const flags=await fetchFeatureFlags();
 if(!flags.maps){
  enableParentCampusFallback();
  return;
 }
 const availability=await checkMapsAvailability();
 if(!availability.enabled){
  enableParentCampusFallback();
  return;
 }
 $('parentMapsInteractiveWrap')?.classList.remove('hidden');
 $('parentCampusFallbackBox')?.classList.add('hidden');
 setParentMapStatus('Loading Google Maps…');
 try{
  const hasCampusCoords=campus&&typeof campus.lat==='number'&&typeof campus.lng==='number';
  parentMap=await createSchoolMap($('parentCampusMap'),{
   center:hasCampusCoords?{lat:campus.lat,lng:campus.lng}:DEFAULT_NG_CENTER,
   zoom:hasCampusCoords?14:11
  });
  await Promise.all([
   mountPlaceAutocomplete($('parentOriginAutocomplete'),{
    placeholder:'Enter your home or starting address…',
    onSelect(place){
     parentOrigin={lat:place.lat,lng:place.lng,label:place.formattedAddress};
     renderParentMarkers().then(()=>calculateParentDirections());
    },
    onError(err){setParentMapStatus(err.message||'Could not read starting address.')}
   }),
   mountPlaceAutocomplete($('parentCampusAutocomplete'),{
    placeholder:'Search for your school campus…',
    onSelect(place){
     const existing=loadCampusLocation(schoolId||'default');
     saveCampusLocation(schoolId||'default',{
      ...place,
      name:place.displayName||existing?.name||'School campus',
      dropoffNote:existing?.dropoffNote||'',
      updatedAt:new Date().toISOString()
     });
     clearParentRoute();
     renderParentMarkers();
     setParentMapStatus('School campus updated to '+place.formattedAddress+'.');
     if(parentOrigin)calculateParentDirections();
    },
    onError(err){setParentMapStatus(err.message||'Could not read school campus address.')}
   })
  ]);
  await renderParentMarkers();
  setParentMapStatus(campus?'Enter your starting address or use your current location to get travel time.':'Search for your school campus above to pin it on the map.');
 }catch(err){
  enableParentCampusFallback();
 }
}

$('useMyLocationBtn')?.addEventListener('click',()=>{
 if(!navigator.geolocation){setParentMapStatus('Geolocation is not supported in this browser. Type your address above instead.');return}
 setParentMapStatus('Getting your current location…');
 navigator.geolocation.getCurrentPosition(
  pos=>{
   parentOrigin={lat:pos.coords.latitude,lng:pos.coords.longitude,label:'My current location'};
   renderParentMarkers().then(()=>calculateParentDirections());
  },
  err=>{
   setParentMapStatus(err.code===1?'Location permission was denied. Enter your address above instead.':'Could not get your current location. Enter your address above instead.');
  },
  {enableHighAccuracy:false,timeout:10000}
 );
});
$('getDirectionsBtn')?.addEventListener('click',()=>calculateParentDirections());
$('parentTravelMode')?.addEventListener('change',()=>{if(parentOrigin)calculateParentDirections()});

db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('auth').classList.add('hidden');$('dashboard').classList.add('hidden');$('recoveryView').classList.remove('hidden');message('Choose a new password to finish recovering your account.');return}if(recoveryMode)return;if(session)setTimeout(()=>load().catch(e=>message(e.message||'Unable to load parent data. Check database permissions.','error')),0);else{closeParentAttendanceChannel();closeChatChannel();resetMapsAvailabilityCache();user=null;$('openParentAssistant')?.classList.add('hidden');showApp(false)}});
applyParentFeatureFlags().catch(()=>{});
load().catch(e=>message(e.message||'Unable to load parent data. Database permissions may not be configured yet.','error'))
