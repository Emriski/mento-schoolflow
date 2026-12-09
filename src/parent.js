import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";
import { attachMicDictationButton, mountGeminiAssistant, setAiAuthTokenProvider, fetchFeatureFlags } from "./ai-helpers.js";
import { mountPwaInstallPrompt } from "./pwa-helper.js";
import { showToast } from "./toast.js";
import { renderTermScoreTrendHtml } from "./score-trend-chart.js";
import { renderTermProgressWidget, getActiveTermForDate } from "./term-progress.js";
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
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{...schoolFlowSupabaseClientOptions(SUPABASE_URL),auth:{storageKey:'schoolflow-parent-auth-token'}});
const getSessionAccessToken=async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||''};
setAiAuthTokenProvider(getSessionAccessToken);
setMapsAuthTokenProvider(getSessionAccessToken);
let featureFlags={aiChat:false,aiTranscribe:false,maps:false};
const $=id=>document.getElementById(id);let user=null,children=[],results=[],fees=[],feeProofs=[],attendance=[],timetables=[],homework=[],schoolId=null,activeConversation=null,chatChannel=null,parentAttendanceChannel=null,chatMode='parent_teacher',chatRecipients=[],pendingChatMessageId=null,recoveryMode=false,activeProofFeeId=null;
let parentSchools=[],preferredParentSchoolId=null;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₦'+Number(v||0).toLocaleString('en-NG');
function message(t,type='',toastOpts={}){
 const el=$('message');
 if(el){el.textContent=t;el.className='message '+type;el.classList.remove('hidden');}
 if(t&&toastOpts?.toast!==false){
  showToast(t,{type:type||'info',...(toastOpts||{})});
 }
}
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
$('newPassword')?.addEventListener('input',()=>{
 const val=String($('newPassword')?.value||'');
 const meter=$('parentPwdStrength');
 if(!meter)return;
 if(!val.length){meter.classList.add('hidden');return;}
 meter.classList.remove('hidden');
 let score=0;
 if(val.length>=8)score++;
 if(val.length>=11)score++;
 if(/[A-Z]/.test(val)&&/[a-z]/.test(val))score++;
 if(/\d/.test(val)||/[^A-Za-z0-9]/.test(val))score++;
 const fill=meter.querySelector('.sf-pwd-fill');
 const lbl=meter.querySelector('.sf-pwd-label');
 let tone='weak',pct=25,text='Too short — use at least 8 characters';
 if(val.length>=8&&score<=2){tone='fair';pct=55;text='Fair — add uppercase letters or numbers';}
 else if(val.length>=8&&score===3){tone='good';pct=80;text='Good password';}
 else if(val.length>=8&&score>=4){tone='strong';pct=100;text='Strong password';}
 meter.dataset.strength=tone;
 if(fill)fill.style.width=pct+'%';
 if(lbl)lbl.textContent=text;
});
const PARENT_TAB_LABELS={children:'My Children',results:'Academic Results',attendance:'Attendance',academics:'Timetable & Homework',fees:'School Fees',messages:'Messages',campus:'Campus & Directions'};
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
 ['children','results','attendance','academics','fees','messages','campus'].forEach(id=>$(id)?.classList.toggle('hidden',id!==tab));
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
 const a=await db.from('attendance_records').select('id,student_id,status,marked_at,session_id').eq('school_id',schoolId).in('student_id',ids).order('marked_at',{ascending:false});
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
 $('openParentAssistant')?.classList.toggle('hidden',!featureFlags.aiChat);
 $('dictateParentChatBtn')?.classList.toggle('hidden',!featureFlags.aiTranscribe);
 if(typeof parentAssistant!=='undefined'){
  if(typeof parentAssistant.setVisible==='function')parentAssistant.setVisible(Boolean(featureFlags.aiChat));
  if(typeof parentAssistant.setMicEnabled==='function')parentAssistant.setMicEnabled(Boolean(featureFlags.aiTranscribe));
  if(typeof parentAssistant.setStorageKey==='function')parentAssistant.setStorageKey(user?.id?'parent-'+user.id:'parent-guest');
 }
}
function renderParentWorkspaceSwitcher(){
 const wrap=$('parentWorkspaceSwitcherWrap');
 const select=$('parentWorkspaceSwitcher');
 if(!wrap||!select)return;
 select.innerHTML=parentSchools.map(s=>'<option value="'+esc(s.school_id)+'">'+esc(s.school_name||'School workspace')+' · '+Number(s.student_count||0)+' '+(Number(s.student_count||0)===1?'child':'children')+'</option>').join('');
 select.value=schoolId||'';
 wrap.classList.toggle('hidden',parentSchools.length<2);
}
$('parentWorkspaceSwitcher')?.addEventListener('change',async()=>{
 const select=$('parentWorkspaceSwitcher');
 const next=parentSchools.find(s=>s.school_id===select.value);
 if(!next||next.school_id===schoolId)return;
 preferredParentSchoolId=next.school_id;
 select.disabled=true;
 try{await load();}
 catch(error){message(error.message||'Could not switch school workspace.','error');}
 finally{select.disabled=false;}
});

async function load(){
 if(recoveryMode)return;
 closeParentAttendanceChannel();
 user=(await db.auth.getUser()).data.user;if(!user){showApp(false);await applyParentFeatureFlags();return}showApp(false);
 // Staff accounts must use the staff portal, even if a guardian link exists.
 const staffProfile=await db.from('profiles').select('id,role').eq('id',user.id).maybeSingle();
 if(staffProfile.error)throw staffProfile.error;
 if(staffProfile.data){await db.auth.signOut();user=null;showApp(false);await applyParentFeatureFlags();message('This account is registered as '+staffProfile.data.role.replace('_',' ')+'. Please sign in through the Staff Portal.','error');return}
 // Parent access requires an explicit guardian link for this authenticated account.
 const g=await db.from('student_guardians').select('student_id,school_id,guardian_name').eq('guardian_user_id',user.id);
 if(g.error)throw g.error;
 const {data:schoolRows,error:schoolRowsError}=await db.rpc('schoolflow_my_parent_schools');
 if(schoolRowsError)throw schoolRowsError;
 parentSchools=Array.isArray(schoolRows)?schoolRows:[];
 const availableSchoolIds=new Set(parentSchools.map(s=>s.school_id));
 if(!availableSchoolIds.size){
  schoolId=null;children=[];results=[];fees=[];attendance=[];feeProofs=[];timetables=[];homework=[];
  renderParentWorkspaceSwitcher();showApp(true);await applyParentFeatureFlags();render();
  message('No children are linked to '+(user.email||'this account')+' yet. Ask the school administrator to link your parent account.','');
  return;
 }
 schoolId=preferredParentSchoolId&&availableSchoolIds.has(preferredParentSchoolId)
  ? preferredParentSchoolId
  : (availableSchoolIds.has(schoolId)?schoolId:parentSchools[0].school_id);
 preferredParentSchoolId=schoolId;
 renderParentWorkspaceSwitcher();
 const activeGuardianRows=(g.data||[]).filter(x=>x.school_id===schoolId);
 showApp(true);
 await applyParentFeatureFlags();
 const ids=[...new Set(activeGuardianRows.map(x=>x.student_id))];
 if(!ids.length){children=[];results=[];fees=[];attendance=[];render();message('No children are linked to '+(user.email||'this account')+' yet. Confirm your email address is saved on your child\'s guardian record, then ask the school administrator to verify and link your parent account.','');return}
 const [s,r,f,a]=await Promise.all([
  db.from('students').select('id,full_name,student_code,class_id,school_id,active').in('id',ids).eq('school_id',schoolId).eq('active',true),
  db.from('student_results').select('id,student_id,academic_year,term,subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,created_at').eq('school_id',schoolId).in('student_id',ids).order('created_at',{ascending:false}),
  db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,updated_at').eq('school_id',schoolId).in('student_id',ids).order('updated_at',{ascending:false}),
  db.from('attendance_records').select('id,student_id,status,marked_at,session_id').in('student_id',ids).order('marked_at',{ascending:false})
 ]);
 for(const x of [s,r,f,a])if(x.error)throw x.error;
 children=s.data||[];results=r.data||[];fees=f.data||[];attendance=a.data||[];
 const sessionIds=[...new Set(attendance.map(x=>x.session_id).filter(Boolean))];
 if(sessionIds.length){const ss=await db.from('attendance_sessions').select('id,attendance_date,class_id').in('id',sessionIds);if(ss.error)throw ss.error;const map=new Map((ss.data||[]).map(x=>[x.id,x]));attendance=attendance.map(x=>({...x,session:map.get(x.session_id)}));}
 await Promise.all([loadParentFeeProofs().catch(()=>{}),loadParentAcademics().catch(()=>{})]);
 render();
 subscribeParentAttendanceRealtime();
 await loadConversations();
}
async function loadParentFeeProofs(){
 const token=await getSessionAccessToken();
 if(!token){feeProofs=[];return}
 const res=await fetch('/api/fees/transfer-proof',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
 const json=await res.json().catch(()=>({}));
 if(res.ok&&Array.isArray(json.proofs))feeProofs=json.proofs;
 else feeProofs=[];
}
async function loadParentAcademics(){
 const token=await getSessionAccessToken();
 if(!token){timetables=[];homework=[];return}
 const res=await fetch('/api/academics/board',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
 const json=await res.json().catch(()=>({}));
 if(res.ok){
  timetables=Array.isArray(json.timetables)?json.timetables:[];
  homework=Array.isArray(json.homework)?json.homework:[];
 }else{
  timetables=[];homework=[];
 }
}

function chatStatus(t){$('chatStatus').textContent=t||''}
function closeChatChannel(){if(chatChannel){db.removeChannel(chatChannel);chatChannel=null}}
async function loadConversations(){
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id,updated_at').eq('school_id',schoolId).order('updated_at',{ascending:false});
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
 const activeTermFallback=getActiveTermForDate();
 const latestTermRef=results[0]||fees[0]||null;
 renderTermProgressWidget($('parentTermProgress'),{
  academicYear:latestTermRef?.academic_year||activeTermFallback.academicYear,
  term:latestTermRef?.term||activeTermFallback.term,
  schoolId:activeSchoolId||'default',
  editable:false,
 });
 $('children').innerHTML='<div class="section-head"><h2>Your children</h2><p>Attendance consistency, latest term summary, fee progress, and 3-term average score trends for your linked children.</p></div>'+(children.length?children.map(c=>{const childResults=results.filter(r=>r.student_id===c.id);const childAtt=attendance.filter(a=>a.student_id===c.id);const childFees=fees.filter(f=>f.student_id===c.id);return '<article class="student student-detailed"><div class="student-head"><div class="student-mark" aria-hidden="true">'+esc(String(c.full_name||'S').trim().split(' ').filter(Boolean).slice(0,2).map(n=>n.charAt(0)).join('').toUpperCase())+'</div><div class="student-copy"><h3>'+esc(c.full_name)+'</h3><div class="muted">Student ID: '+esc(c.student_code||'Not assigned')+'</div></div></div>'+renderParentChildInsightsHtml({child:c,results:childResults,attendance:childAtt,fees:childFees})+renderTermScoreTrendHtml(childResults,{studentName:c.full_name,compact:true})+'</article>'}).join(''):'<p class="muted">No linked children found. Please contact your school office to complete account linking.</p>');
 const validPcts=results.map(r=>Number(r.percentage)).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
 const avgPct=validPcts.length?Math.round((validPcts.reduce((s,v)=>s+v,0)/validPcts.length)*10)/10:null;
 const passRate=validPcts.length?Math.round((validPcts.filter(v=>v>=50).length/validPcts.length)*1000)/10:null;
  const resultsStrip=results.length?renderMiniStripHtml([
  {label:'Published Records',value:String(results.length),sub:`Across ${children.length} linked ${children.length===1?'child':'children'}`},
  {label:'Overall Average',value:avgPct!==null?`${avgPct}%`:'—',sub:validPcts.length?`Based on ${validPcts.length} graded subjects`:'No percentages yet',tone:avgPct!==null&&avgPct>=70?'green':'default'},
  {label:'Pass Rate (≥50%)',value:passRate!==null?`${passRate}%`:'—',sub:validPcts.length?`${validPcts.filter(v=>v>=50).length}/${validPcts.length} passed`:'',tone:passRate!==null&&passRate>=80?'green':passRate!==null&&passRate<60?'amber':'default'}
 ]):'';
 const sortedRes=[...results].filter(r=>Number.isFinite(Number(r.percentage))).sort((a,b)=>Number(b.percentage)-Number(a.percentage));
 const topSubj=sortedRes[0],lowSubj=sortedRes.length>1?sortedRes[sortedRes.length-1]:null;
 const resInsight=results.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(avgPct!==null&&avgPct>=70?'is-good':avgPct!==null&&avgPct<50?'is-alert':'is-neutral')+'"><span class="sf-insight-tag">What these scores mean</span><p>'+(topSubj?'Strongest subject: <strong>'+esc(topSubj.subject)+' ('+esc(topSubj.percentage)+'%)</strong>. ':'')+(lowSubj&&Number(lowSubj.percentage)<65?'Area to encourage at home: <strong>'+esc(lowSubj.subject)+' ('+esc(lowSubj.percentage)+'%)</strong>. ':'')+'Grading guide: <strong>A</strong> (70–100%), <strong>B</strong> (60–69%), <strong>C</strong> (50–59% Pass), <strong>D–E</strong> (40–49%), <strong>F</strong> (&lt;40%).</p></div></div>')
  : '';
 $('results').innerHTML='<h2>Academic results</h2>'+resultsStrip+resInsight+(results.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Subject</th><th>Score</th><th>Grade</th><th>Remarks</th></tr></thead><tbody>'+results.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td>'+esc(x.subject)+'</td><td>'+esc(x.total_score)+' / '+esc(x.total_max)+' ('+esc(x.percentage)+'%)</td><td>'+esc(x.grade)+'</td><td>'+esc(x.remarks||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>No results have been published for your linked children yet.</p>');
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
 const attInsight=attendance.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(attRate!==null&&attRate>=90?'is-good':attRate!==null&&attRate>=80?'is-warn':'is-alert')+'"><span class="sf-insight-tag">Attendance summary</span><p>Attendance rate counts days present (on time or late) out of all recorded school days. '+(attRate>=90?'Excellent consistency — above the 90% school target.':attRate>=80?'Good attendance — reducing late arrivals or absences will lift it above 90%.':'Below 80% — consider messaging the class teacher if your child has missed lessons.')+'</p></div></div>')
  : '';
 $('attendance').innerHTML='<h2>Attendance history</h2>'+attStrip+attInsight+(attendance.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Date</th><th>Status</th></tr></thead><tbody>'+attendance.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.session?.attendance_date||x.marked_at||'—')+'</td><td>'+esc(x.status)+'</td></tr>').join('')+'</tbody></table></div>':'<p>No attendance records available yet.</p>');
 if($('academics')){
  const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday'];
  const acadHtml=children.length?children.map(c=>{
   const childTt=timetables.filter(t=>t.class_id===c.class_id);
   const childHw=homework.filter(h=>h.class_id===c.class_id);
   const ttHtml=childTt.length
    ?('<div class="sf-timetable-grid">'+DAYS.map(d=>{
      const slots=childTt.filter(x=>x.day_of_week===d).sort((a,b)=>String(a.start_time||'').localeCompare(String(b.start_time||'')));
      return '<div class="sf-tt-day-col"><h4>'+esc(d)+'</h4>'+(slots.length?slots.map(s=>'<div class="sf-tt-slot"><div class="sf-tt-time">'+esc(s.start_time)+' – '+esc(s.end_time)+'</div><strong>'+esc(s.subject)+'</strong>'+(s.teacher_name?'<small class="muted">'+esc(s.teacher_name)+'</small>':'')+'</div>').join(''):'<p class="muted" style="font-size:12px;margin:4px 0 0">No classes</p>')+'</div>';
     }).join('')+'</div>')
    :'<p class="muted">No weekly timetable published for this class yet.</p>';
   const hwHtml=childHw.length
    ?('<div class="list">'+childHw.map(h=>'<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(h.subject)+' · '+esc(h.title)+'</strong><br><small>Due: <strong>'+esc(h.due_date)+'</strong>'+(h.posted_by_name?' · '+esc(h.posted_by_name):'')+'</small>'+(h.instructions?'<br><small>'+esc(h.instructions)+'</small>':'')+'</div></div>').join('')+'</div>')
    :'<p class="muted">No homework assignments posted for this class yet.</p>';
   return '<div class="sub-section" style="margin-top:16px"><h3>'+esc(c.full_name)+' — Weekly Timetable</h3>'+ttHtml+'<h3 style="margin-top:16px">Homework &amp; Deadlines</h3>'+hwHtml+'</div>';
  }).join(''):'<p class="muted">Link your child\'s account to view class timetables and homework.</p>';
  $('academics').innerHTML='<h2>Timetable &amp; Homework</h2><p class="muted" style="margin-top:0">Weekly Mon–Fri class schedule and active homework deadlines posted by your child\'s teachers.</p>'+acadHtml;
 }
 const feeDueTotal=fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)),0);
 const feePaidTotal=fees.reduce((n,x)=>n+Math.max(0,Number(x.amount_paid||0)),0);
 const feeBalTotal=Math.max(0,feeDueTotal-feePaidTotal);
 const feePaidPct=feeDueTotal>0?Math.min(100,Math.round((feePaidTotal/feeDueTotal)*1000)/10):null;
 const feeStrip=fees.length?renderMiniStripHtml([
  {label:'Total Billed',value:money(feeDueTotal),sub:`${fees.length} fee ${fees.length===1?'record':'records'}`},
  {label:'Total Paid',value:money(feePaidTotal),sub:feePaidPct!==null?`${feePaidPct}% settled`:'',tone:'green'},
  {label:'Outstanding Balance',value:money(feeBalTotal),sub:feeBalTotal===0?'All cleared':'Balance due',tone:feeBalTotal>0?'amber':'green'}
 ]):'';
 const activeFeeForProof=activeProofFeeId?fees.find(f=>f.id===activeProofFeeId):null;
 const todayIso=new Date().toISOString().slice(0,10);
 const proofFormHtml=activeFeeForProof?('<form id="parentProofForm" class="sf-proof-drawer"><h3>Submit Bank Transfer Proof · '+esc(childName(activeFeeForProof.student_id))+' ('+esc(activeFeeForProof.academic_year)+' · '+esc(activeFeeForProof.term)+')</h3><p class="muted" style="margin:0 0 12px;font-size:13px">Pay directly into your school\'s bank account with zero online gateway fees, then submit your transfer details below for verification.</p><div class="grid"><div class="field"><label for="pProofAmount">Amount transferred (₦)</label><input id="pProofAmount" type="number" min="1" step="0.01" required value="'+esc(String(Math.max(1,Number(activeFeeForProof.amount_due||0)-Number(activeFeeForProof.amount_paid||0))))+'"></div><div class="field"><label for="pProofDate">Transfer date</label><input id="pProofDate" type="date" required value="'+esc(todayIso)+'"></div><div class="field"><label for="pProofSender">Sender account name</label><input id="pProofSender" required maxlength="140" placeholder="Name on the sending bank account"></div><div class="field"><label for="pProofBank">Sending bank</label><input id="pProofBank" required maxlength="100" placeholder="e.g. GTBank, Access, Zenith, OPay"></div><div class="field"><label for="pProofRef">Transfer reference / Session ID</label><input id="pProofRef" required maxlength="120" placeholder="Receipt or bank session ID"></div><div class="field"><label for="pProofNote">Note (optional)</label><input id="pProofNote" maxlength="240" placeholder="e.g. Part payment for tuition"></div></div><div class="row-tight" style="flex-wrap:wrap;gap:8px;margin-top:8px"><button type="submit">Submit proof for school approval</button><button type="button" class="secondary" id="cancelParentProofBtn">Cancel</button></div></form>'):'';
 const proofsListHtml=feeProofs.length?('<div class="sub-section" style="margin-top:18px"><h3 style="margin-bottom:8px">Submitted bank-transfer proofs</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Term</th><th>Amount</th><th>Bank &amp; Reference</th><th>Status</th></tr></thead><tbody>'+feeProofs.map(p=>'<tr><td>'+esc(childName(p.student_id))+'</td><td>'+esc(p.academic_year)+' / '+esc(p.term)+'</td><td>'+money(p.amount_ngn)+'</td><td>'+esc(p.sender_bank)+' · <span class="sf-mono">'+esc(p.transfer_reference)+'</span><br><small class="muted">'+esc(p.sender_name)+' · '+esc(p.transfer_date)+'</small></td><td><span class="fee-status fee-'+(p.status==='approved'?'paid':p.status==='rejected'?'unpaid':'part_payment')+'">'+esc(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Pending review')+'</span>'+(p.review_note?'<br><small class="muted">'+esc(p.review_note)+'</small>':'')+'</td></tr>').join('')+'</tbody></table></div></div>'):'';
 const pendingProofCount=feeProofs.filter(p=>p.status==='pending').length;
 const feeInsight=fees.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(feeBalTotal===0?'is-good':'is-neutral')+'"><span class="sf-insight-tag">Payment guide</span><p>'+(feeBalTotal===0?'All recorded school fee balances are fully settled.':('<strong>'+money(feeBalTotal)+'</strong> remaining across recorded bills. Transfer directly to your school\'s bank account and tap <strong>Submit transfer proof</strong> so the bursar can credit your balance with zero transaction charges.'))+(pendingProofCount>0?' You have <strong>'+pendingProofCount+' pending proof'+(pendingProofCount===1?'':'s')+'</strong> under school review.':'')+'</p></div></div>')
  : '';
 $('fees').innerHTML='<h2>School fees</h2><p class="notice" style="margin:0 0 12px">Parent Portal access is <strong>100% free for parents</strong>. After transferring to your school\'s bank account, upload your transfer reference below for quick verification and receipt issuance.</p>'+feeStrip+feeInsight+proofFormHtml+(fees.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Amount due</th><th>Paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>'+fees.map(x=>{const bal=Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0));return '<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td>'+money(x.amount_due)+'</td><td>'+money(x.amount_paid)+'</td><td>'+money(bal)+'</td><td><span class="fee-status fee-'+esc(x.payment_status||'unpaid')+'">'+esc((x.payment_status||'unpaid').replace('_',' '))+'</span></td><td>'+(bal>0?'<button type="button" class="secondary btn-sm" data-open-proof="'+esc(x.id)+'">Submit transfer proof</button>':'<span class="muted">Cleared</span>')+'</td></tr>'}).join('')+'</tbody></table></div>':'<p>No fee records available yet.</p>')+proofsListHtml;
}
$('fees')?.addEventListener('click',e=>{
 const openBtn=e.target.closest('[data-open-proof]');
 if(openBtn){activeProofFeeId=openBtn.dataset.openProof;render();$('parentProofForm')?.scrollIntoView({behavior:'smooth',block:'nearest'});return}
 if(e.target.closest('#cancelParentProofBtn')){activeProofFeeId=null;render()}
});
$('fees')?.addEventListener('submit',async e=>{
 if(e.target?.id!=='parentProofForm')return;
 e.preventDefault();
 const feeRec=fees.find(f=>f.id===activeProofFeeId);
 if(!feeRec)return;
 const submitBtn=e.target.querySelector('button[type="submit"]');
 if(submitBtn)submitBtn.disabled=true;
 try{
  const token=await getSessionAccessToken();
  if(!token)throw new Error('Please sign in again.');
  const payload={
   action:'submit',
   studentId:feeRec.student_id,
   feeRecordId:feeRec.id,
   academicYear:feeRec.academic_year,
   term:feeRec.term,
   amountNgn:Number($('pProofAmount')?.value||0),
   transferDate:$('pProofDate')?.value||'',
   senderName:($('pProofSender')?.value||'').trim(),
   senderBank:($('pProofBank')?.value||'').trim(),
   transferReference:($('pProofRef')?.value||'').trim(),
   note:($('pProofNote')?.value||'').trim()
  };
  const res=await fetch('/api/fees/transfer-proof',{
   method:'POST',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify(payload)
  });
  const json=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(json.error||'Could not submit transfer proof.');
  activeProofFeeId=null;
  await loadParentFeeProofs();
  render();
  message('Bank transfer proof submitted! Your school office will verify and credit your account shortly.','success');
 }catch(err){
  message(err.message||'Could not submit transfer proof.','error');
 }finally{
  if(submitBtn)submitBtn.disabled=false;
 }
});
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
const parentPortalRedirectUrl=()=>new URL('parent.html',window.location.origin).href;
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('email').value.trim().toLowerCase();if(!email){message('Enter your account email address first, then select Forgot password again.','error');$('email').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:parentPortalRedirectUrl()});if(error)throw error;message('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){message(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;recoveryMode=false;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();message('Your password has been updated. You can now use it to sign in.','success');await load()}catch(e){message(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('login').addEventListener('submit',async e=>{e.preventDefault();try{const {error}=await db.auth.signInWithPassword({email:$('email').value.trim().toLowerCase(),password:$('password').value});if(error)throw error;message('Signed in successfully.','success');await load()}catch(e){message(e.message||'Unable to sign in.','error')}});
$('signup').addEventListener('submit',async e=>{e.preventDefault();try{const email=$('newEmail').value.trim().toLowerCase();const {data,error}=await db.auth.signUp({email,password:$('newPassword').value,options:{emailRedirectTo:parentPortalRedirectUrl()}});if(error)throw error;if(data.session){message('Account created. Loading your dashboard.','success');await load()}else message('Account created for '+email+'. Check your email to verify your address, then sign in so the school can link your account.','success')}catch(e){message(e.message||'Unable to create account.','error')}});
$('signOut').addEventListener('click',async()=>{closeParentUserMenu();closeChatChannel();closeParentAttendanceChannel();resetMapsAvailabilityCache();await db.auth.signOut();user=null;showApp(false);applyParentFeatureFlags().catch(()=>{});message('You have signed out.')});
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setParentTab(b.dataset.tab)));

/* Gemini voice dictation for Parent Messages */
attachMicDictationButton($('dictateParentChatBtn'),$('chatBody'),{context:'general',statusEl:$('chatStatus'),append:true});

/* Slide-over Context-Aware Gemini Family Support Assistant */
const parentAssistant=mountGeminiAssistant({
 portal:'parent',
 title:'Family Assistant',
 subtitle:'Context-aware support that remembers your conversation.',
 allowSearch:false,
 showFloatingButton:true,
 floatingLabel:'Family Help',
 storageKey:'parent-guest',
 triggerButtons:[$('openParentAssistant')],
 getPortal:()=>(user?'parent':'support'),
 getContextLabel:()=>{
  if(!user)return 'Context: Parent Portal Sign-In & Linking Help';
  const count=children.length;
  return 'Context: Family Portal · '+count+' linked child'+(count===1?'':'ren');
 },
 getWelcomeCopy:()=>{
  if(!user){
   return 'Need help signing in, resetting your password, or linking your free Parent Portal account to your child? Ask below — I remember our conversation step by step.';
  }
  return 'Ask about your children\'s attendance, results, homework, or school fee balances, or let me help draft a message to a teacher. I remember our conversation across turns.';
 },
 getContext:()=>{
  if(!user){
   return {
    page:'parent_portal',
    screen:'sign_in_or_create_account',
    signedIn:false,
    note:'Parent Portal access is 100% free for parents once the school links their email to their child.'
   };
  }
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
 getQuickPrompts:()=>{
  if(!user){
   return [
    {label:'Link my child',prompt:'How do I create my free Parent Portal account and get linked to my child\'s school records?'},
    {label:'Reset password',prompt:'I forgot my Parent Portal password. Walk me through resetting it step by step.'},
    {label:'Is it free for parents?',prompt:'Do parents have to pay anything to use the SchoolFlow Parent Portal?'}
   ];
  }
  return [
   {label:'Explain results',prompt:'Summarize my linked child\'s recent academic results in plain language and highlight strengths plus subjects to support at home.'},
   {label:'Check attendance',prompt:'Summarize my child\'s attendance summary and suggest simple home routines to keep punctuality strong.'},
   {label:'Check fee balance',prompt:'Explain my current school fee balances and help me draft a polite question to the school office about payment options.'},
   {label:'Message teacher',prompt:'Help me draft a polite, concise message to my child\'s class teacher asking for an update on their classwork.'}
  ];
 }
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

function updateParentNetworkStatusIndicator(){
 const btn=$('parentNetworkStatusBtn');
 const lbl=$('parentNetworkStatusLabel');
 if(!btn||!lbl)return;
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 btn.classList.remove('is-online','is-offline');
 if(offline){
  btn.classList.add('is-offline');
  lbl.textContent='Offline';
  const tip='Offline — showing cached portal pages until your internet connection returns.';
  btn.title=tip;
  btn.setAttribute('aria-label',tip);
 }else{
  btn.classList.add('is-online');
  lbl.textContent='Online';
  const tip='Connected to SchoolFlow — live school updates are active.';
  btn.title=tip;
  btn.setAttribute('aria-label',tip);
 }
}
$('parentNetworkStatusBtn')?.addEventListener('click',()=>{
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 if(offline){
  showToast('You are currently offline. Live attendance, fees, and messages will refresh automatically once internet returns.',{type:'warning',title:'Offline mode',key:'parent-net-status'});
 }else{
  showToast('Connected to SchoolFlow. Live attendance, report cards, and fee updates are active.',{type:'success',title:'Online',key:'parent-net-status'});
 }
});
window.addEventListener('offline',()=>{
 updateParentNetworkStatusIndicator();
 showToast('You are offline. Live school updates are paused until your connection returns.',{type:'warning',title:'Offline mode',key:'parent-net-status'});
});
window.addEventListener('online',()=>{
 updateParentNetworkStatusIndicator();
 showToast('Connection restored. Live school updates are active again.',{type:'success',title:'Back online',key:'parent-net-status'});
});
updateParentNetworkStatusIndicator();
if(typeof navigator!=='undefined'&&navigator.onLine===false){
 showToast('You are currently offline. Live school updates will resume once internet returns.',{type:'warning',title:'Offline mode',key:'parent-net-status'});
}

db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('auth').classList.add('hidden');$('dashboard').classList.add('hidden');$('recoveryView').classList.remove('hidden');message('Choose a new password to finish recovering your account.');return}if(recoveryMode)return;if(session)setTimeout(()=>load().catch(e=>message(e.message||'Unable to load parent data. Check database permissions.','error')),0);else{closeParentAttendanceChannel();closeChatChannel();resetMapsAvailabilityCache();user=null;showApp(false);applyParentFeatureFlags().catch(()=>{})}});
mountPwaInstallPrompt($('installParentPwaBtn'),{onInstalled:()=>message('SchoolFlow Parent App installed on your device.','success')});
applyParentFeatureFlags().catch(()=>{});
load().catch(e=>message(e.message||'Unable to load parent data. Database permissions may not be configured yet.','error'))
