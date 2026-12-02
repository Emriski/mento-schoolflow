import { createClient } from "@supabase/supabase-js";
import { createAudioRecorder, attachMicDictationButton, mountGeminiAssistant, setAiAuthTokenProvider, fetchFeatureFlags } from "./ai-helpers.js";
import { renderTermScoreTrendHtml } from "./score-trend-chart.js";
import {
 buildAttendanceSeries,
 renderAttendanceOverviewChartHtml,
 buildPerformanceBarSeries,
 renderPerformanceBarChartHtml,
 buildFeesDonutSummary,
 renderFeesDonutChartHtml,
 renderKpiSparklineHtml,
 renderKpiProgressHtml,
 bindDashboardChartTooltips,
 renderSchoolCalendarHtml,
} from "./dashboard-widgets.js";
import { createAnalyticsCentre } from "./analytics-centre.js";
import { fetchAllRows, fetchByChunkedIn } from "./analytics-data.js";
import {
 installMapsQuotaDefense,
 setMapsAuthTokenProvider,
 resetMapsAvailabilityCache,
 checkMapsAvailability,
 createSchoolMap,
 createPinMarker,
 mountPlaceAutocomplete,
 computeSchoolRoute,
 loadCampusLocation,
 saveCampusLocation,
 loadStudentLocations,
 saveStudentLocation,
 removeStudentLocation,
 DEFAULT_NG_CENTER,
} from "./maps-helpers.js";

installMapsQuotaDefense();

// Use production Supabase on production builds or canonical live hosts; Vercel previews and local dev use staging.
const PROD_HOSTS=new Set(['mento-schoolflow.vercel.app','mento-schoolflow-mento-solutions.vercel.app','mento-schoolflow-git-main-mento-solutions.vercel.app']);
const isProductionHost=__SCHOOLFLOW_ENV__==='production'||(__SCHOOLFLOW_ENV__!=='preview'&&PROD_HOSTS.has(window.location.hostname));
const configuredSupabaseUrl=typeof __SCHOOLFLOW_SUPABASE_URL__==='string'?__SCHOOLFLOW_SUPABASE_URL__.trim():'';
const configuredSupabaseAnonKey=typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__==='string'?__SCHOOLFLOW_SUPABASE_ANON_KEY__.trim():'';
const SUPABASE_URL=configuredSupabaseUrl||(isProductionHost?'https://rkwcfkkckfitcgvstekr.supabase.co':'https://jzrxzbejnudzkhbjyxai.supabase.co');
const SUPABASE_PUBLISHABLE_KEY=configuredSupabaseAnonKey||(isProductionHost?'sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC':'sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o');
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
const getStaffAccessToken=async()=>{const {data}=await db.auth.getSession();return data?.session?.access_token||null};
setAiAuthTokenProvider(getStaffAccessToken);
setMapsAuthTokenProvider(getStaffAccessToken);
const $=id=>document.getElementById(id);
let user=null,profile=null,classes=[],students=[],staff=[],guardians=[],invitations=[],marks={},reportRows=[],activeTab='overview',recoveryMode=false;
let attendanceHistorySessions=[],attendanceHistoryCounts=new Map();
const staffPortalRedirectUrl=()=>new URL('portal.html',window.location.origin).href;
async function applyStaffFeatureFlags(){
 const flags=await fetchFeatureFlags();
 const inApp=Boolean(user&&profile&&!$('appView')?.classList.contains('hidden'));
 $('openStaffAssistant')?.classList.toggle('hidden',!(inApp&&flags.aiChat));
 $('financeSearchAssistantBtn')?.classList.toggle('hidden',!(inApp&&flags.aiChat));
 $('voiceAttendance')?.classList.toggle('hidden',!(inApp&&flags.aiTranscribe));
 $('dictateRemarkBtn')?.classList.toggle('hidden',!flags.aiTranscribe);
 $('dictateRemarkStatus')?.classList.toggle('hidden',!flags.aiTranscribe);
 $('dictateStaffChatBtn')?.classList.toggle('hidden',!flags.aiTranscribe);
 if(typeof staffAssistant!=='undefined'&&typeof staffAssistant.setMicEnabled==='function'){
  staffAssistant.setMicEnabled(Boolean(flags.aiTranscribe));
 }
 return flags;
}
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
$('registerDate').value=today();const monthAgo=new Date();monthAgo.setDate(monthAgo.getDate()-29);$('reportFrom').value=[monthAgo.getFullYear(),String(monthAgo.getMonth()+1).padStart(2,'0'),String(monthAgo.getDate()).padStart(2,'0')].join('-');$('reportTo').value=today();
function msg(text,type=''){const el=$('message');el.textContent=text;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
function workspaceLoadFailed(error){show('authView');msg('Your sign-in is still active, but SchoolFlow could not finish loading your workspace. '+(error?.message||String(error))+' You can retry without signing in again.','error');$('retryWorkspaceBtn').classList.remove('hidden')}
$('retryWorkspaceBtn').addEventListener('click',async()=>{const b=$('retryWorkspaceBtn');b.disabled=true;b.textContent='Retrying…';try{if(!user){const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(!session)throw new Error('Your session has expired. Please sign in again.');user=session.user;}await loadProfile();b.classList.add('hidden');b.textContent='Retry loading workspace';}catch(error){workspaceLoadFailed(error)}finally{b.disabled=false}});
function clearMsg(){$('message').classList.add('hidden')}
function busy(form,on){form.querySelectorAll('button').forEach(b=>b.disabled=on)}
const TAB_LABELS={overview:'Dashboard',analytics:'Analytics Centre',attendance:'Attendance',admissions:'Admissions',intake:'My Class Intake',classes:'Classes & Students',results:'Results & Report Cards',fees:'Fees & Payments',staff:'Staff & Invitations',parents:'Parent Accounts',messages:'Messages',reports:'Reports',finance:'Finance Ledger'};
const mobileMq=window.matchMedia('(max-width: 900px)');
const isMobileViewport=()=>mobileMq.matches;
function closeMobileSidebar(){
 $('staffSidebar')?.classList.remove('mobile-open');
 $('sidebarBackdrop')?.classList.add('hidden');
 document.body.classList.remove('mobile-drawer-open');
 if(isMobileViewport())$('mobileMenuBtn')?.setAttribute('aria-expanded','false');
}
function openMobileSidebar(){
 const sidebar=$('staffSidebar');if(!sidebar)return;
 sidebar.classList.add('mobile-open');
 $('sidebarBackdrop')?.classList.remove('hidden');
 document.body.classList.add('mobile-drawer-open');
 $('mobileMenuBtn')?.setAttribute('aria-expanded','true');
}
function toggleSidebarNavigation(event){
 event?.stopPropagation();
 if(isMobileViewport()){
  const sidebar=$('staffSidebar');if(!sidebar)return;
  if(sidebar.classList.contains('mobile-open'))closeMobileSidebar();
  else openMobileSidebar();
 }else{
  const collapsed=document.body.classList.toggle('sidebar-collapsed');
  try{localStorage.setItem('sf-sidebar-collapsed',collapsed?'1':'0')}catch(_e){}
  $('mobileMenuBtn')?.setAttribute('aria-expanded',String(!collapsed));
 }
}
try{if(localStorage.getItem('sf-sidebar-collapsed')==='1')document.body.classList.add('sidebar-collapsed')}catch(_e){}
$('mobileMenuBtn')?.addEventListener('click',toggleSidebarNavigation);
$('closeStaffSidebarBtn')?.addEventListener('click',e=>{e.stopPropagation();closeMobileSidebar()});
$('sidebarBackdrop')?.addEventListener('click',e=>{e.stopPropagation();closeMobileSidebar()});
$('staffSidebar')?.addEventListener('click',e=>e.stopPropagation());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('staffSidebar')?.classList.contains('mobile-open'))closeMobileSidebar()});
mobileMq.addEventListener?.('change',e=>{if(!e.matches)closeMobileSidebar()});
$('topMessagesBtn')?.addEventListener('click',()=>setTab('messages'));
$('topNotificationsBtn')?.addEventListener('click',()=>setTab(['admin','head_teacher'].includes(profile?.role)?'admissions':'reports'));

function closeGlobalSearch(){
 $('globalSearchResults')?.classList.add('hidden');
}
function renderGlobalSearch(query){
 const box=$('globalSearchResults');
 if(!box)return;
 const q=String(query||'').trim().toLowerCase();
 if(!q){box.classList.add('hidden');box.innerHTML='';return}
 const items=[];
 const visibleTabs=Object.keys(TAB_LABELS).filter(t=>{
  const btn=document.querySelector('#staffSidebar [data-tab="'+t+'"]');
  return btn&&!btn.classList.contains('hidden');
 });
 visibleTabs.forEach(t=>{
  if(TAB_LABELS[t].toLowerCase().includes(q)||t.includes(q)){
   items.push({type:'Section',label:TAB_LABELS[t],action:'tab',id:t});
  }
 });
 students.filter(s=>s.full_name?.toLowerCase().includes(q)||(s.student_code||'').toLowerCase().includes(q)).slice(0,5).forEach(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  items.push({type:'Student'+(cl?' · '+cl.name:''),label:s.full_name+(s.student_code?' ('+s.student_code+')':''),action:'student',id:s.id});
 });
 if(['admin','head_teacher'].includes(profile?.role)){
  guardians.filter(g=>(g.guardian_name||'').toLowerCase().includes(q)||(g.guardian_phone||'').toLowerCase().includes(q)||(g.guardian_email||'').toLowerCase().includes(q)).slice(0,4).forEach(g=>{
   const st=students.find(s=>s.id===g.student_id);
   items.push({type:'Guardian'+(st?' · '+st.full_name:''),label:(g.guardian_name||'Guardian')+(g.guardian_phone?' · '+g.guardian_phone:''),action:'guardian',id:g.student_id});
  });
 }
 classes.filter(c=>c.name?.toLowerCase().includes(q)).slice(0,4).forEach(c=>{
  items.push({type:'Class',label:c.name,action:'class',id:c.id});
 });
 staff.filter(p=>p.full_name?.toLowerCase().includes(q)).slice(0,4).forEach(p=>{
  items.push({type:(p.role||'staff').replace('_',' '),label:p.full_name,action:'staff',id:p.id});
 });
 box.innerHTML=items.length?items.slice(0,10).map(item=>'<button type="button" class="search-result-item" role="option" data-search-action="'+esc(item.action)+'" data-search-id="'+esc(item.id)+'"><span>'+esc(item.label)+'</span><span class="search-result-type">'+esc(item.type)+'</span></button>').join(''):'<div class="search-empty">No matching students, guardians, classes, staff, or sections.</div>';
 box.classList.remove('hidden');
}
$('globalSearchInput')?.addEventListener('input',e=>renderGlobalSearch(e.target.value));
$('globalSearchInput')?.addEventListener('focus',e=>{if(e.target.value.trim())renderGlobalSearch(e.target.value)});
$('globalSearchResults')?.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-search-action]');if(!btn)return;
 const action=btn.dataset.searchAction,id=btn.dataset.searchId;
 closeGlobalSearch();
 if($('globalSearchInput'))$('globalSearchInput').value='';
 if(action==='tab'){setTab(id);return}
 if(action==='student'){setTab('classes');if(typeof openStudentProfile==='function')await openStudentProfile(id);return}
 if(action==='guardian'){setTab('parents');const g=guardians.find(x=>x.student_id===id);if(g&&typeof selectGuardianForEditing==='function'){selectGuardianForEditing(g);$('parentLinkEmail')?.focus();}return}
 if(action==='class'){setTab('classes');if($('directoryClass')){$('directoryClass').value=id;renderStudentDirectory()}return}
 if(action==='staff'){setTab('staff');return}
});
document.addEventListener('click',e=>{if(!e.target.closest('#topSearchWrap'))closeGlobalSearch()});

function setStaffAuthTab(mode){
 const isSignUp=mode==='signup';
 $('authTabSignIn')?.classList.toggle('active',!isSignUp);
 $('authTabSignUp')?.classList.toggle('active',isSignUp);
 $('authTabSignIn')?.setAttribute('aria-selected',String(!isSignUp));
 $('authTabSignUp')?.setAttribute('aria-selected',String(isSignUp));
 $('authPanelSignIn')?.classList.toggle('hidden',isSignUp);
 $('authPanelSignUp')?.classList.toggle('hidden',!isSignUp);
}
$('authTabSignIn')?.addEventListener('click',()=>setStaffAuthTab('signin'));
$('authTabSignUp')?.addEventListener('click',()=>setStaffAuthTab('signup'));
function closeTopUserMenu(){
 $('topUserMenu')?.classList.add('hidden');
 $('topUserMenuBtn')?.setAttribute('aria-expanded','false');
}
$('topUserMenuBtn')?.addEventListener('click',e=>{
 e.stopPropagation();
 const menu=$('topUserMenu');
 if(!menu)return;
 const open=menu.classList.contains('hidden');
 menu.classList.toggle('hidden',!open);
 $('topUserMenuBtn')?.setAttribute('aria-expanded',String(open));
});
document.addEventListener('click',e=>{
 if(!e.target?.closest?.('#topUserProfile'))closeTopUserMenu();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')closeTopUserMenu();
});
function show(view){
 const inApp=view==='appView';
 const signedIn=view!=='authView';
 document.body.classList.toggle('workspace-active',inApp);
 ['authView','setupView','appView'].forEach(id=>$(id).classList.toggle('hidden',id!==view));
 $('signOutBtn').classList.toggle('hidden',!signedIn);
 $('mobileMenuBtn')?.classList.toggle('hidden',!inApp);
 $('activeSectionCrumb')?.classList.toggle('hidden',!inApp||activeTab==='overview');
 $('topSearchWrap')?.classList.toggle('hidden',!inApp);
 $('quickAddBtn')?.classList.toggle('hidden',!inApp);
 $('topNotificationsBtn')?.classList.toggle('hidden',!inApp);
 $('topMessagesBtn')?.classList.toggle('hidden',!inApp);
 $('topUserProfile')?.classList.toggle('hidden',!signedIn);
 if(view==='setupView'&&user){
  if($('topUserName'))$('topUserName').textContent=user.user_metadata?.full_name||user.email||'Account';
  if($('topUserRole'))$('topUserRole').textContent='Setup';
 }
  closeTopUserMenu();
  if(!inApp){
   $('openStaffAssistant')?.classList.add('hidden');
   $('financeSearchAssistantBtn')?.classList.add('hidden');
   $('voiceAttendance')?.classList.add('hidden');
   closeMobileSidebar();
   if(typeof closeQuickAddModal==='function')closeQuickAddModal(true);
  }else{
   applyStaffFeatureFlags().catch(()=>{});
  }
}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setTab(tab){activeTab=tab;closeMobileSidebar();closeGlobalSearch();closeTopUserMenu();const crumb=$('activeSectionCrumb');if(crumb){const strong=crumb.querySelector('strong');if(strong)strong.textContent=TAB_LABELS[tab]||'Workspace';crumb.classList.toggle('hidden',tab==='overview');}$('workspaceContextBar')?.classList.toggle('hidden',tab==='overview'||tab==='analytics');document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));['overview','analytics','attendance','admissions','intake','fees','results','classes','staff','parents','reports','messages','finance'].forEach(t=>$('tab-'+t)?.classList.toggle('hidden',t!==tab));if(tab==='overview'){renderWorkspaceOverview();loadOverviewAnalytics().catch(()=>{});}if(tab==='analytics'){analyticsCentre.render().catch(()=>{});}if(tab==='attendance'){loadRegister().then(()=>renderRegister()).catch(e=>msg(e.message||'Unable to load attendance.','error'));}if(tab==='messages'){prepareStaffNewChat();loadStaffConversations().catch(e=>staffChatStatus(e.message));}if(tab==='parents'&&['admin','head_teacher'].includes(profile?.role))loadParentLinks().catch(e=>parentLinkMessage(e.message,'error'));if(tab==='staff'&&['admin','head_teacher'].includes(profile?.role))loadInvitations().catch(e=>msg(e.message||'Unable to load invitations.','error'));if(tab==='reports')loadReports().catch(e=>msg(e.message||'Unable to load reports.','error'));if(tab==='admissions'){loadAdmissions().catch(e=>msg(e.message||'Unable to load admissions.','error'));initAdmissionsAutocomplete();}if(tab==='classes'){initCatchmentMapPanel();renderClasses();renderStudentDirectory();}if(tab==='intake')renderIntake();if(tab==='fees'&&profile?.role==='admin')loadFeeRecords().catch(e=>msg(e.message||'Unable to load school fees.','error'));if(tab==='results')loadResults().catch(e=>msg(e.message||'Unable to load results.','error'));if(tab==='finance')loadFinanceSection(activeFinanceTab).catch(e=>financeMsg(e.message||'Unable to load finance data.','error'))}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));document.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));

let staffActiveConversation=null,staffChatChannel=null,staffPendingMessageId=null;
function staffChatStatus(t){$('staffChatStatus').textContent=t||''}
function staffNewStatus(t){$('staffNewChatStatus').textContent=t||''}
async function loadStaffConversations(){
 if(!profile?.school_id)return;
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,updated_at').eq('school_id',profile.school_id).order('updated_at',{ascending:false});
 if(error)throw error;
 $('staffConversationList').innerHTML=(data||[]).map(x=>'<button type="button" class="chat-item'+(x.id===staffActiveConversation?' active':'')+'" data-staff-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong><small>'+esc(x.conversation_type.replaceAll('_',' '))+'</small></button>').join('')||'<p class="notice">No conversations yet.</p>';
}
async function prepareStaffNewChat(){
 const activeProfile=profile;
 if(!activeProfile){staffNewStatus('Your staff profile is not ready. Please sign in again, then reopen Messages.');return;}
 $('staffGroupActions').classList.toggle('hidden',activeProfile.role!=='admin');
 $('staffChatStudent').innerHTML='<option value="">Choose a student</option>'+students.filter(s=>s.active).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+'</option>').join('');
 $('staffChatParent').innerHTML='<option value="">Choose a student first</option>';
}
$('staffChatStudent').addEventListener('change',async()=>{
 const id=$('staffChatStudent').value;$('staffChatParent').innerHTML='<option value="">Loading linked parents…</option>';
 if(!id){$('staffChatParent').innerHTML='<option value="">Choose a student first</option>';return}
 try{const {data,error}=await db.from('student_guardians').select('guardian_user_id,guardian_name,guardian_email').eq('school_id',profile.school_id).eq('student_id',id).not('guardian_user_id','is',null);if(error)throw error;
 $('staffChatParent').innerHTML=(data||[]).map(g=>'<option value="'+esc(g.guardian_user_id)+'">'+esc(g.guardian_name)+(g.guardian_email?' · '+esc(g.guardian_email):'')+'</option>').join('')||'<option value="">No linked parent account</option>';
 if(!data?.length)staffNewStatus('This student has no linked parent account yet. Ask the school admin to link the parent first.');
 }catch(e){$('staffChatParent').innerHTML='<option value="">Unable to load parents</option>';staffNewStatus(e.message)}
});
$('staffStartParentChat').addEventListener('click',async()=>{
 const b=$('staffStartParentChat');b.disabled=true;
 try{const activeProfile=profile;
 if(!activeProfile)throw new Error('Your staff profile is no longer available. Please sign in again.');
 const studentId=$('staffChatStudent').value,recipient=$('staffChatParent').value,subject=$('staffChatSubject').value.trim();
 if(!studentId||!recipient||!subject)throw new Error('Choose a student, linked parent and subject.');
 const {data,error}=await db.rpc('schoolflow_create_conversation',{p_type:activeProfile.role==='admin'?'parent_admin':'parent_teacher',p_student_id:studentId,p_recipient_user_id:recipient,p_subject:subject});
 if(error)throw error;$('staffChatSubject').value='';staffNewStatus('Conversation created.');await loadStaffConversations();await openStaffConversation(data);
 }catch(e){staffNewStatus(e.message||'Could not start conversation.')}finally{b.disabled=false}
});
$('createSchoolGroups').addEventListener('click',async()=>{
 const b=$('createSchoolGroups');b.disabled=true;
 try{const {data,error}=await db.rpc('schoolflow_create_school_groups');if(error)throw error;staffNewStatus('School groups created/refreshed.');await loadStaffConversations();if(Array.isArray(data)&&data[0])await openStaffConversation(data[0].community_conversation_id||data[0]);}
 catch(e){staffNewStatus(e.message||'Could not create school groups.')}finally{b.disabled=false}
});
async function openStaffConversation(id){
 staffActiveConversation=id;staffPendingMessageId=null;if(staffChatChannel){db.removeChannel(staffChatChannel);staffChatChannel=null}
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type').eq('id',id).single();if(error)throw error;
 $('staffChatTitle').textContent=data.subject;
 const participant=await db.from('school_conversation_participants').select('user_id').eq('conversation_id',id).eq('user_id',user.id).maybeSingle();
 const canReply=!!participant.data;
 $('staffChatBody').disabled=!canReply;$('staffSendMessage').disabled=!canReply;$('dictateStaffChatBtn').disabled=!canReply;
 await renderStaffMessages();
 staffChatChannel=db.channel('staff-chat-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'school_messages',filter:'conversation_id=eq.'+id},()=>{analyticsCentre.invalidate(['communication']);renderStaffMessages().catch(e=>staffChatStatus(e.message));}).subscribe();
}
async function renderStaffMessages(){
 if(!staffActiveConversation)return;
 const {data,error}=await db.from('school_messages').select('id,sender_id,body,created_at').eq('conversation_id',staffActiveConversation).order('created_at',{ascending:true}).limit(300);if(error)throw error;
 $('staffChatMessages').innerHTML=(data||[]).map(x=>'<div class="bubble'+(x.sender_id===user.id?' mine':'')+'"><div>'+esc(x.body).replace(/\n/g,'<br>')+'</div><small class="muted">'+esc(new Date(x.created_at).toLocaleString())+'</small></div>').join('')||'<p class="muted">No messages yet.</p>';
 $('staffChatMessages').scrollTop=$('staffChatMessages').scrollHeight;
}
async function sendStaffMessage(){
 const body=$('staffChatBody').value.trim();if(!body||!staffActiveConversation)return;
 $('staffSendMessage').disabled=true;staffChatStatus('Sending…');
 if(!staffPendingMessageId)staffPendingMessageId=crypto.randomUUID();
 try{const {error}=await db.from('school_messages').insert({conversation_id:staffActiveConversation,sender_id:user.id,client_message_id:staffPendingMessageId,body});if(error)throw error;$('staffChatBody').value='';staffPendingMessageId=null;staffChatStatus('Sent');analyticsCentre.invalidate(['communication']);await renderStaffMessages()}
 catch(e){staffChatStatus('Message not sent: '+e.message+'. Your text is still here—retry when ready.')}
 finally{$('staffSendMessage').disabled=false}
}
$('staffConversationList').addEventListener('click',e=>{const b=e.target.closest('[data-staff-conversation]');if(b)openStaffConversation(b.dataset.staffConversation).catch(x=>staffChatStatus(x.message))});
$('staffSendMessage').addEventListener('click',sendStaffMessage);
$('staffChatBody').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendStaffMessage()}});

const overviewState={
 sessions:[],
 records:[],
 results:[],
 feeRecords:[],
 feeYear:'',
 conversations:[],
 parentCount:null,
 linkedParentCount:null,
 periodDays:14,
 perfMode:'class',
 perfClassId:'',
 feesScope:'term',
 userSelectedTerm:false,
 calYear:new Date().getFullYear(),
 calMonth:new Date().getMonth(),
 loaded:false
};

function resetWorkspaceState(){
 feeRecords=[];
 feePayments=[];
 feePaymentsError='';
 invitations=[];
 attendanceHistorySessions=[];
 attendanceHistoryCounts=new Map();
 resultRecords=[];
 activeResultId=null;
 overviewState.sessions=[];
 overviewState.records=[];
 overviewState.results=[];
 overviewState.feeRecords=[];
 overviewState.feeYear='';
 overviewState.conversations=[];
 overviewState.parentCount=null;
 overviewState.linkedParentCount=null;
 overviewState.perfClassId='';
 overviewState.userSelectedTerm=false;
 overviewState.loaded=false;
 if(typeof analyticsCentre!=='undefined')analyticsCentre.clearAll();
 if($('topNotificationCount'))$('topNotificationCount').classList.add('hidden');
}

function getAllOverviewFeeRecords(){
 if(profile?.role!=='admin')return [];
 return overviewState.feeRecords.length?overviewState.feeRecords:feeRecords;
}

function getOverviewFeeRecords(selectedYear){
 const source=getAllOverviewFeeRecords();
 const target=String(selectedYear||'').trim().toLowerCase();
 if(!target||target==='all')return source;
 return source.filter(r=>String(r.academic_year||'').trim().toLowerCase()===target);
}

function initOverviewTermSelectors(){
 const yearSel=$('overviewYearSelect');
 const termSel=$('overviewTermSelect');
 if(!yearSel)return;
 const base=currentAcademicYear();
 const startYear=Number(base.split('/')[0])||new Date().getFullYear();
 const yearSet=new Set([(startYear-1)+'/'+startYear,startYear+'/'+(startYear+1),(startYear+1)+'/'+(startYear+2)]);
 const allFees=getAllOverviewFeeRecords();
 for(const r of overviewState.results){if(r?.academic_year)yearSet.add(String(r.academic_year).trim())}
 for(const f of allFees){if(f?.academic_year)yearSet.add(String(f.academic_year).trim())}
 const years=[...yearSet].filter(Boolean).sort((a,b)=>a.localeCompare(b));
 const currentVal=yearSel.value||base;
 yearSel.innerHTML=years.map(y=>'<option value="'+esc(y)+'">'+esc(y)+'</option>').join('');
 yearSel.value=years.includes(currentVal)?currentVal:base;

 // On initial load (before user picks a custom year/term), if the default year+term has no records
 // but saved fee records or results exist in another term/year, align the selector to the latest real period.
 if(!overviewState.userSelectedTerm&&termSel){
  const selY=yearSel.value.toLowerCase();
  const selT=(termSel.value||'First Term').toLowerCase();
  const hasFeeInSelection=allFees.some(f=>String(f.academic_year||'').trim().toLowerCase()===selY&&String(f.term||'').trim().toLowerCase()===selT);
  const hasResInSelection=overviewState.results.some(r=>String(r.academic_year||'').trim().toLowerCase()===selY&&String(r.term||'').trim().toLowerCase()===selT);
  if(!hasFeeInSelection&&!hasResInSelection){
   const latestFee=allFees.slice().sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||'')))[0];
   const latestRes=overviewState.results.slice().sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||'')))[0];
   const ref=latestFee||latestRes;
   if(ref?.academic_year&&years.includes(String(ref.academic_year).trim())){
    yearSel.value=String(ref.academic_year).trim();
   }
   if(ref?.term&&['First Term','Second Term','Third Term'].includes(String(ref.term).trim())){
    termSel.value=String(ref.term).trim();
   }
  }
 }
}

$('overviewYearSelect')?.addEventListener('change',async()=>{
 overviewState.userSelectedTerm=true;
 const y=$('overviewYearSelect').value;
 if($('resultYear'))$('resultYear').value=y;
 renderWorkspaceOverview();
 loadOverviewAnalytics().catch(()=>{});
});
$('overviewTermSelect')?.addEventListener('change',()=>{
 overviewState.userSelectedTerm=true;
 const term=$('overviewTermSelect').value;
 if($('resultTerm'))$('resultTerm').value=term;
 renderWorkspaceOverview();
});
$('attendancePeriodSelect')?.addEventListener('change',e=>{
 overviewState.periodDays=Number(e.target.value)||14;
 renderWorkspaceOverview();
});
$('perfViewSelect')?.addEventListener('change',e=>{
 overviewState.perfMode=e.target.value==='term'?'term':'class';
 renderOverviewAnalyticsCharts();
});
$('perfClassFilter')?.addEventListener('change',e=>{
 overviewState.perfClassId=e.target.value||'';
 renderOverviewAnalyticsCharts();
});
$('feesChartScope')?.addEventListener('change',e=>{
 overviewState.feesScope=e.target.value==='year'?'year':'term';
 renderOverviewAnalyticsCharts();
});
$('overviewSchoolCalendar')?.addEventListener('click',e=>{
 const nav=e.target.closest('[data-cal-nav]');
 if(nav){
  const delta=Number(nav.dataset.calNav);
  if(delta===0){
   const now=new Date();
   overviewState.calYear=now.getFullYear();
   overviewState.calMonth=now.getMonth();
  }else{
   const dt=new Date(overviewState.calYear,overviewState.calMonth+delta,1);
   overviewState.calYear=dt.getFullYear();
   overviewState.calMonth=dt.getMonth();
  }
  renderOverviewChartAndCalendar();
  return;
 }
 const dayBtn=e.target.closest('[data-cal-date]');
 if(dayBtn&&dayBtn.dataset.calDate){
  if($('registerDate'))$('registerDate').value=dayBtn.dataset.calDate;
  setTab('attendance');
 }
});

async function loadOverviewAnalytics(){
 if(!profile?.school_id)return;
 const activeSchoolId=profile.school_id;
 const fromDt=new Date();
 fromDt.setDate(fromDt.getDate()-89);
 const fromIso=[fromDt.getFullYear(),String(fromDt.getMonth()+1).padStart(2,'0'),String(fromDt.getDate()).padStart(2,'0')].join('-');
 const canViewGuardians=['admin','head_teacher'].includes(profile.role);
 const isAdmin=profile.role==='admin';

 const [sessRes,convRes,guardRes,resultsRes,feesRes]=await Promise.allSettled([
  db.from('attendance_sessions').select('id,attendance_date,class_id,status,submitted_at,classes(name)').eq('school_id',activeSchoolId).gte('attendance_date',fromIso).order('attendance_date',{ascending:false}).limit(300),
  db.from('school_conversations').select('id,subject,conversation_type,updated_at').eq('school_id',activeSchoolId).order('updated_at',{ascending:false}).limit(6),
  canViewGuardians?fetchAllRows(()=>db.from('student_guardians').select('student_id,guardian_user_id,guardian_email').eq('school_id',activeSchoolId).order('student_id')):Promise.resolve({rows:null}),
  db.from('student_results').select('id,student_id,class_id,subject,academic_year,term,total_score,total_max,percentage,grade,updated_at').eq('school_id',activeSchoolId).order('updated_at',{ascending:false}).limit(1500),
  isAdmin?fetchAllRows(()=>db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,updated_at').eq('school_id',activeSchoolId).order('id')):Promise.resolve({rows:null})
 ]);

 if(!profile||profile.school_id!==activeSchoolId)return;

 if(sessRes.status==='fulfilled'&&!sessRes.value.error){
  overviewState.sessions=sessRes.value.data||[];
  const sessIds=overviewState.sessions.map(s=>s.id);
  if(sessIds.length){
   const recRes=await fetchByChunkedIn(db,'attendance_records','session_id,status,marked_at','session_id',sessIds);
   if(!profile||profile.school_id!==activeSchoolId)return;
   overviewState.records=recRes.rows||[];
  }else{
   overviewState.records=[];
  }
 }
 if(convRes.status==='fulfilled'&&!convRes.value.error){
  overviewState.conversations=convRes.value.data||[];
 }
 if(canViewGuardians&&guardRes.status==='fulfilled'&&Array.isArray(guardRes.value?.rows)){
  const rows=guardRes.value.rows;
  overviewState.parentCount=rows.length;
  overviewState.linkedParentCount=rows.filter(g=>g.guardian_user_id).length;
 }
 if(resultsRes.status==='fulfilled'&&!resultsRes.value.error&&Array.isArray(resultsRes.value.data)){
  overviewState.results=resultsRes.value.data;
 }
 if(isAdmin&&feesRes.status==='fulfilled'&&Array.isArray(feesRes.value?.rows)){
  overviewState.feeRecords=feesRes.value.rows;
  overviewState.feeYear='all';
 }
 initOverviewTermSelectors();
 overviewState.loaded=true;
 if(activeTab==='overview')renderWorkspaceOverview();
}

function renderOverviewChartAndCalendar(){
 const period=overviewState.periodDays||14;
 const effectiveSessions=overviewState.sessions.length?overviewState.sessions:attendanceHistorySessions;
 const series=buildAttendanceSeries(effectiveSessions,overviewState.records,period);
 const sub=$('attendanceOverviewSubtitle');
 if(sub){
  sub.textContent=series.points.length
   ? 'Last '+period+' days · '+series.points.length+' recorded '+(series.points.length===1?'school day':'school days')+' · '+series.avgRate+'% average attendance'
   : 'Daily attendance trend from saved Supabase registers (last '+period+' days)';
 }
 const chartEl=$('overviewAttendanceChart');
 if(chartEl){
  chartEl.innerHTML=renderAttendanceOverviewChartHtml(series);
  chartEl.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
  bindDashboardChartTooltips(chartEl);
 }
 const recordedDates=new Set(effectiveSessions.map(s=>String(s.attendance_date||'').slice(0,10)).filter(Boolean));
 const calEl=$('overviewSchoolCalendar');
 if(calEl){
  calEl.innerHTML=renderSchoolCalendarHtml({
   year:overviewState.calYear,
   month:overviewState.calMonth,
   recordedDates,
   selectedDate:$('registerDate')?.value||''
  });
 }
 return series;
}

function renderOverviewAnalyticsCharts(){
 const selectedYear=$('overviewYearSelect')?.value||currentAcademicYear();
 const selectedTerm=$('overviewTermSelect')?.value||'First Term';
 const isAdmin=profile?.role==='admin';

 const classSel=$('perfClassFilter');
 if(classSel){
  const prevVal=overviewState.perfClassId||classSel.value||'';
  const opts='<option value="">All Classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  if(classSel.innerHTML!==opts)classSel.innerHTML=opts;
  classSel.value=classes.some(c=>c.id===prevVal)?prevVal:'';
  overviewState.perfClassId=classSel.value;
 }

 const perfData=buildPerformanceBarSeries(overviewState.results,classes,{
  mode:overviewState.perfMode||'class',
  academicYear:selectedYear,
  term:selectedTerm,
  classId:overviewState.perfClassId||''
 });
 const perfSub=$('performanceChartSubtitle');
 if(perfSub){
  perfSub.textContent=perfData.subtitleContext||(overviewState.perfMode==='term'?'Average performance across academic terms':'Average performance by class');
 }
 const perfEl=$('overviewPerformanceChart');
 if(perfEl){
  perfEl.innerHTML=renderPerformanceBarChartHtml(perfData);
  perfEl.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
  bindDashboardChartTooltips(perfEl);
 }

 const feesScopeSel=$('feesChartScope');
 if(feesScopeSel)feesScopeSel.classList.toggle('hidden',!isAdmin);
 document.querySelectorAll('[data-open-analytics="financial"]').forEach(el=>el.classList.toggle('hidden',!isAdmin));
 const allOverviewFees=getAllOverviewFeeRecords();
 let feeSummary=buildFeesDonutSummary(getOverviewFeeRecords(selectedYear),{
  academicYear:selectedYear,
  term:selectedTerm,
  scope:overviewState.feesScope||'term'
 });
 if(isAdmin&&feeSummary.recordCount===0&&allOverviewFees.length>0&&!overviewState.userSelectedTerm){
  feeSummary={...buildFeesDonutSummary(allOverviewFees,{scope:'year'}),scopeLabel:'All recorded terms'};
 }
 const feeSub=$('feesChartSubtitle');
 if(feeSub){
  feeSub.textContent=isAdmin?(feeSummary.scopeLabel+' · '+feeSummary.recordCount+' fee '+(feeSummary.recordCount===1?'record':'records')):'Administrator-restricted financial overview';
 }
 const feesEl=$('overviewFeesChart');
 if(feesEl){
  feesEl.innerHTML=renderFeesDonutChartHtml(feeSummary,{authorized:isAdmin,currencySymbol:financeSymbol,currencyCode:financeCurrency});
  feesEl.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
  bindDashboardChartTooltips(feesEl);
 }
}

function formatActivityTime(ts){
 if(!ts)return '';
 const d=new Date(ts);
 if(Number.isNaN(d.getTime()))return String(ts).slice(0,10);
 const now=new Date();
 const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
 if(sameDay(d,now)){
  return d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
 }
 const yest=new Date(now);
 yest.setDate(now.getDate()-1);
 if(sameDay(d,yest))return 'Yesterday';
 return d.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
}

function renderOverviewRecentActivities(){
 const el=$('overviewRecentActivities');
 if(!el)return;
 const items=[];
 const iconAttendance='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="m9 16 2 2 4-4"/></svg>';
 const iconStudent='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>';
 const iconFee='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>';
 const iconMsg='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

 const recentSessions=overviewState.sessions.length?overviewState.sessions:attendanceHistorySessions;
 recentSessions.slice(0,4).forEach(s=>{
  const clsName=s.classes?.name||classes.find(c=>c.id===s.class_id)?.name||'Class register';
  const recCount=overviewState.records.filter(r=>r.session_id===s.id).length;
  const count=recCount||(attendanceHistoryCounts.get(s.id)?.total||0);
  items.push({
   ts:s.submitted_at||(s.attendance_date+'T12:00:00Z'),
   title:clsName+' Attendance '+(s.status==='submitted'?'Submitted':'Updated'),
   meta:count?(count+' students marked · '+s.attendance_date):s.attendance_date,
   tone:'kpi-icon-green',
   icon:iconAttendance,
   tab:'attendance'
  });
 });
 students.slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))).slice(0,3).forEach(s=>{
  if(!s.created_at)return;
  const st=s.admission_status||'admitted';
  items.push({
   ts:s.created_at,
   title:st==='pending'?'New Admission Pending':'New Student Admission',
   meta:s.full_name+' · '+(classes.find(c=>c.id===s.class_id)?.name||'Class assigned'),
   tone:'kpi-icon-blue',
   icon:iconStudent,
   tab:st==='pending'&&['admin','head_teacher'].includes(profile?.role)?'admissions':'classes'
  });
 });
 if(profile?.role==='admin'){
  const activeFees=getAllOverviewFeeRecords();
  activeFees.slice().sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||''))).slice(0,2).forEach(f=>{
   const st=students.find(s=>s.id===f.student_id);
   if(!f.updated_at)return;
   const paid=Number(f.amount_paid)||0,due=Number(f.amount_due)||0;
   items.push({
    ts:f.updated_at,
    title:paid>0?'Fee Payment Recorded':'Fee Record Saved',
    meta:(paid>0?(money(paid)+' paid of '+money(due)):(money(due)+' due'))+' · '+(st?.full_name||'Student'),
    tone:'kpi-icon-amber',
    icon:iconFee,
    tab:'fees'
   });
  });
 }
 overviewState.conversations.slice(0,2).forEach(c=>{
  if(!c.updated_at)return;
  items.push({
   ts:c.updated_at,
   title:'Message Thread',
   meta:c.subject+' · '+(c.conversation_type||'message').replaceAll('_',' '),
   tone:'kpi-icon-purple',
   icon:iconMsg,
   tab:'messages'
  });
 });

 items.sort((a,b)=>String(b.ts||'').localeCompare(String(a.ts||'')));
 const top=items.slice(0,4);
 el.innerHTML=top.length?top.map(it=>'<button type="button" class="activity-row" data-activity-tab="'+esc(it.tab)+'"><span class="activity-icon '+esc(it.tone)+'" aria-hidden="true">'+it.icon+'</span><span class="activity-body"><span class="activity-title">'+esc(it.title)+'</span><span class="activity-meta">'+esc(it.meta)+'</span></span><span class="activity-time">'+esc(formatActivityTime(it.ts))+'</span></button>').join(''):'<p class="muted" style="margin:6px 0 0;font-size:13px">No recent school activity recorded yet. Activities appear here automatically as registers, students, fees, and messages are saved.</p>';
 el.querySelectorAll('[data-activity-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.activityTab)));
}

function renderWorkspaceOverview(){
 initOverviewTermSelectors();
 const activeStudents=students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted');
 const pendingAdmissions=students.filter(s=>(s.admission_status||'admitted')==='pending').length;
 const archivedStudents=students.filter(s=>s.active===false&&(s.admission_status||'admitted')==='admitted').length;
 const teacherCount=staff.filter(s=>s.role==='teacher').length;
 const isTeacher=profile?.role==='teacher',isAdmin=profile?.role==='admin';
 const assignedClass=classes.find(c=>c.teacher_id===user?.id);
 const classStudents=assignedClass?activeStudents.filter(s=>s.class_id===assignedClass.id):[];

 const selectedYear=$('overviewYearSelect')?.value||currentAcademicYear();
 const selectedTerm=$('overviewTermSelect')?.value||'First Term';

 // Update top bar notification badge with real pending admissions count
 const notifBadge=$('topNotificationCount');
 if(notifBadge){
  const showCount=['admin','head_teacher'].includes(profile?.role)&&pendingAdmissions>0;
  notifBadge.textContent=String(pendingAdmissions);
  notifBadge.classList.toggle('hidden',!showCount);
 }

 // Real Attendance Today & period sparkline from Supabase sessions + records
 const effectiveSessions=overviewState.sessions.length?overviewState.sessions:attendanceHistorySessions;
 const periodDays=overviewState.periodDays||14;
 const attSeries=buildAttendanceSeries(effectiveSessions,overviewState.records,periodDays);
 const attSparkValues=attSeries.points.slice(-7).map(p=>p.rate);

 const todayStr=today();
 const todaySessions=effectiveSessions.filter(s=>String(s.attendance_date||'').slice(0,10)===todayStr);
 const todaySessionIds=new Set(todaySessions.map(s=>s.id));
 const todayRecords=overviewState.records.filter(r=>todaySessionIds.has(r.session_id));
 const todayPresent=todayRecords.filter(r=>r.status==='present'||r.status==='late').length;
 const todayTotal=todayRecords.length;
 const todayRateNum=todayTotal>0?Math.round((todayPresent/todayTotal)*1000)/10:null;
 const todayRate=todayRateNum!==null?Math.round(todayRateNum)+'%':'—';

 let todayNote='No register today';
 let todayTrend='neutral';
 if(todayRateNum!==null&&attSeries.avgRate!==null&&attSeries.points.length>=2){
  const diff=Math.round((todayRateNum-attSeries.avgRate)*10)/10;
  if(diff>0){todayNote='+'+diff.toFixed(1)+'% vs '+periodDays+'d avg';todayTrend='up';}
  else if(diff<0){todayNote=diff.toFixed(1)+'% vs '+periodDays+'d avg';todayTrend='down';}
  else{todayNote='In line with '+periodDays+'d avg';todayTrend='neutral';}
 }else if(todayTotal>0){
  todayNote=todayPresent+' of '+todayTotal+' present/late';
  todayTrend='up';
 }else if(isTeacher&&Object.keys(marks).filter(id=>marks[id]).length){
  todayNote=Object.keys(marks).filter(id=>marks[id]).length+' marked in register';
 }else if(effectiveSessions.length>0){
  const latest=effectiveSessions[0];
  const latestDate=String(latest.attendance_date||'').slice(0,10);
  const latestCount=overviewState.records.filter(r=>r.session_id===latest.id).length||(attendanceHistoryCounts.get(latest.id)?.total||0);
  todayNote='No register today · Last: '+latestDate+(latestCount?' ('+latestCount+' marked)':'');
 }

 // Real recent enrollment count (last 30d) & cumulative monthly sparkline from students.admission_date / created_at
 const nowMs=Date.now();
 const thirtyDaysAgo=nowMs-30*86400000;
 const newStudents30d=activeStudents.filter(s=>{
  const ts=Date.parse(s.admission_date||s.created_at||'');
  return Number.isFinite(ts)&&ts>=thirtyDaysAgo;
 }).length;
 const studentMonthBuckets=[];
 const baseNow=new Date();
 for(let m=5;m>=0;m--){
  const cutoff=new Date(baseNow.getFullYear(),baseNow.getMonth()-m+1,0,23,59,59).getTime();
  const countByMonth=activeStudents.filter(s=>{
   const ts=Date.parse(s.admission_date||s.created_at||'');
   return !Number.isFinite(ts)||ts<=cutoff;
  }).length;
  studentMonthBuckets.push(countByMonth);
 }
 const studentHasGrowth=new Set(studentMonthBuckets).size>1;
 const displayedStudentCount=activeStudents.length>0?activeStudents.length:students.length;
 let studentNote=classes.length+' active classes';
 if(activeStudents.length===0&&students.length>0){
  const parts=[];
  if(pendingAdmissions>0)parts.push(pendingAdmissions+' pending');
  if(archivedStudents>0)parts.push(archivedStudents+' archived');
  studentNote=parts.length?parts.join(' · '):(students.length+' total records');
 }else if(students.length>activeStudents.length){
  const parts=[students.length+' total'];
  if(pendingAdmissions>0)parts.push(pendingAdmissions+' pending');
  if(archivedStudents>0)parts.push(archivedStudents+' archived');
  studentNote=parts.join(' · ');
 }else if(newStudents30d>0){
  studentNote='+'+newStudents30d+' in last 30 days';
 }

 // Real staff & teacher ratio
 const teacherSharePct=staff.length>0?Math.round((teacherCount/staff.length)*100):0;
 const ratioText=teacherCount>0&&activeStudents.length>0?('1:'+Math.max(1,Math.round(activeStudents.length/teacherCount))+' ratio · '+staff.length+' staff'):(staff.length+' staff profiles');

 // Term-scoped real Fees Collection KPI (Admin), with all-term fallback so saved records are never hidden
 const allOverviewFees=getAllOverviewFeeRecords();
 const termFeeSummary=buildFeesDonutSummary(getOverviewFeeRecords(selectedYear),{academicYear:selectedYear,term:selectedTerm,scope:'term'});
 const allFeeSummary=buildFeesDonutSummary(allOverviewFees,{scope:'year'});
 const useAllFeeFallback=termFeeSummary.recordCount===0&&allFeeSummary.recordCount>0;
 const kpiFeeSummary=useAllFeeFallback?allFeeSummary:termFeeSummary;
 const feeNote=useAllFeeFallback
  ? ('All terms · '+allFeeSummary.recordCount+' '+(allFeeSummary.recordCount===1?'record':'records')+' · '+Math.round(allFeeSummary.collectionPct)+'% of '+money(allFeeSummary.expected))
  : (termFeeSummary.expected>0?(Math.round(termFeeSummary.collectionPct)+'% of '+money(termFeeSummary.expected)):(termFeeSummary.recordCount?selectedTerm+' records':'No records for '+selectedTerm));

 // Real Parent Portal activation rate
 const totalParents=overviewState.parentCount!==null?overviewState.parentCount:guardians.length;
 const linkedParents=overviewState.linkedParentCount!==null?overviewState.linkedParentCount:guardians.filter(g=>g.guardian_user_id).length;
 const parentLinkPct=totalParents>0?Math.round((linkedParents/totalParents)*100):0;

 const icons={
  students:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  teachers:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
  attendance:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><path d="m9 16 2 2 4-4"/></svg>',
  fees:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
  parents:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  classes:'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  results:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  reports:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  messages:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  addUser:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>'
 };

 const kpis=isTeacher?[
  {label:'My Students',value:classStudents.length,note:assignedClass?assignedClass.name+' roster':'No class assigned',tone:'kpi-solid-blue',icon:icons.students,trend:classStudents.length>0?'up':'neutral',visual:activeStudents.length>0?renderKpiProgressHtml((classStudents.length/activeStudents.length)*100,'blue'):''},
  {label:'Total Teachers',value:teacherCount,note:staff.length+' staff profiles',tone:'kpi-solid-green',icon:icons.teachers,trend:'neutral',visual:staff.length>0?renderKpiProgressHtml(teacherSharePct,'green'):''},
  {label:'Attendance Today',value:todayRate,note:todayNote,tone:'kpi-solid-royal',icon:icons.attendance,trend:todayTrend,visual:attSparkValues.length>=2?renderKpiSparklineHtml(attSparkValues,'#2563EB'):''},
  {label:'Assigned Class',value:assignedClass?.name||'Unassigned',note:'Active teaching class',tone:'kpi-solid-emerald',icon:icons.classes,trend:assignedClass?'up':'neutral',visual:''},
  {label:'Accessible Classes',value:classes.length,note:'Classes in scope',tone:'kpi-solid-purple',icon:icons.reports,trend:'neutral',visual:''}
 ]:[
  {label:'Total Students',value:displayedStudentCount,note:studentNote,tone:'kpi-solid-blue',icon:icons.students,trend:newStudents30d>0?'up':'neutral',visual:studentHasGrowth?renderKpiSparklineHtml(studentMonthBuckets,'#2563EB'):(displayedStudentCount>0?renderKpiProgressHtml(Math.round((activeStudents.length/Math.max(1,students.length))*100),'blue'):'')},
  {label:'Total Teachers',value:teacherCount,note:ratioText,tone:'kpi-solid-green',icon:icons.teachers,trend:'neutral',visual:staff.length>0?renderKpiProgressHtml(teacherSharePct,'green'):''},
  {label:'Attendance Today',value:todayRate,note:todayNote,tone:'kpi-solid-royal',icon:icons.attendance,trend:todayTrend,visual:attSparkValues.length>=2?renderKpiSparklineHtml(attSparkValues,'#2563EB'):''},
  isAdmin
   ? {label:'Fees Collection',value:money(kpiFeeSummary.collected),note:feeNote,tone:'kpi-solid-emerald',icon:icons.fees,trend:kpiFeeSummary.collected>0?'up':'neutral',visual:kpiFeeSummary.expected>0?renderKpiProgressHtml(kpiFeeSummary.collectionPct,'emerald'):''}
   : {label:'Pending Admissions',value:pendingAdmissions,note:'Awaiting leadership review',tone:'kpi-solid-amber',icon:icons.addUser,trend:pendingAdmissions>0?'down':'neutral',visual:(activeStudents.length+pendingAdmissions)>0?renderKpiProgressHtml(Math.round((activeStudents.length/(activeStudents.length+pendingAdmissions))*100),'amber'):''},
  {label:'Parents',value:totalParents,note:totalParents>0?(linkedParents+' of '+totalParents+' portal linked ('+parentLinkPct+'%)'):'Recorded guardians',tone:'kpi-solid-purple',icon:icons.parents,trend:linkedParents>0?'up':'neutral',visual:totalParents>0?renderKpiProgressHtml(parentLinkPct,'purple'):''}
 ];

 $('overviewMetrics').innerHTML=kpis.map(k=>{
  const trendCls=k.trend==='up'?' is-positive':k.trend==='down'?' is-negative':'';
  const arrow=k.trend==='up'?'<span class="kpi-trend-arrow" aria-hidden="true">↑</span> ':k.trend==='down'?'<span class="kpi-trend-arrow is-down" aria-hidden="true">↓</span> ':'';
  return '<article class="kpi-card"><div class="kpi-card-top"><div class="kpi-icon '+esc(k.tone)+'" aria-hidden="true">'+k.icon+'</div><div class="kpi-card-body"><div class="kpi-card-label">'+esc(k.label)+'</div><strong class="kpi-card-value">'+esc(k.value)+'</strong><div class="kpi-card-note'+trendCls+'">'+arrow+esc(k.note)+'</div></div></div>'+(k.visual?'<div class="kpi-card-visual">'+k.visual+'</div>':'')+'</article>';
 }).join('');

 const firstName=(profile?.full_name||'').trim().split(/\s+/)[0]||'there';
 $('overviewGreeting').innerHTML='Welcome back, <strong>'+esc(firstName)+'!</strong>';
 $('overviewDescription').textContent=(schoolDisplayName||'SchoolFlow')+' · '+selectedTerm+' ('+selectedYear+') · '+new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

 const actions=isTeacher?[
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-green',icon:icons.attendance},
  {title:'My Class Intake',tab:'intake',tone:'qa-tile-blue',icon:icons.classes},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Send Message',tab:'messages',tone:'qa-tile-mint',icon:icons.messages},
  {title:'View Reports',tab:'reports',tone:'qa-tile-sky',icon:icons.reports}
 ]:isAdmin?[
  {title:'Add Student',tab:'classes',tone:'qa-tile-blue',icon:icons.addUser},
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-green',icon:icons.attendance},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Collect Fees',tab:'fees',tone:'qa-tile-amber',icon:icons.fees},
  {title:'Generate Report',tab:'reports',tone:'qa-tile-sky',icon:icons.reports},
  {title:'Send Notice',tab:'messages',tone:'qa-tile-mint',icon:icons.messages}
 ]:[
  {title:'Admissions',tab:'admissions',tone:'qa-tile-amber',icon:icons.addUser},
  {title:'Students',tab:'classes',tone:'qa-tile-blue',icon:icons.classes},
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-green',icon:icons.attendance},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Generate Report',tab:'reports',tone:'qa-tile-sky',icon:icons.reports},
  {title:'Send Notice',tab:'messages',tone:'qa-tile-mint',icon:icons.messages}
 ];

 $('overviewActions').innerHTML=actions.map(a=>'<button type="button" class="quick-action-card" data-open-tab="'+esc(a.tab)+'"><span class="quick-action-tile '+esc(a.tone)+'" aria-hidden="true">'+a.icon+'</span><span class="quick-action-title">'+esc(a.title)+'</span></button>').join('');
 $('overviewActions').querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));

 const snapshot=isTeacher?[
  ['Assigned class',assignedClass?.name||'No class assigned'],
  ['Active class roster',classStudents.length+' students'],
  ['Today\'s register',todayTotal?todayPresent+' / '+todayTotal+' present':'Not submitted yet'],
  ['Your role','Teacher']
 ]:[
  ['Total classes',classes.length+' active groups'],
  ['Staff directory',staff.length+' profiles'],
  ['Pending admissions',pendingAdmissions+' awaiting review'],
  ...(isAdmin?[['School fee records',allOverviewFees.length+' total ('+termFeeSummary.recordCount+' this term)']]:[['Recent registers (90d)',effectiveSessions.length+' sessions']])
 ];
 $('overviewSnapshot').innerHTML=snapshot.map(x=>'<div class="overview-snapshot-row"><span>'+esc(x[0])+'</span><strong>'+esc(x[1])+'</strong></div>').join('');
 $('workspaceDate').textContent=new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});

 renderOverviewChartAndCalendar();
 renderOverviewAnalyticsCharts();
 renderOverviewRecentActivities();
}

/* Finance workspace — server-side RLS remains the authority for every operation. */
const financePermissions=[
 ['finance.overview.view','View finance overview'],['finance.fees.view','View fees and collections'],['finance.fees.record','Record fee payments'],
 ['finance.income.view','View other income'],['finance.income.record','Record other income'],['finance.expenses.view','View expenses'],
 ['finance.expenses.record','Submit expenses'],['finance.expenses.approve','Approve and pay expenses'],
 ['finance.payroll.view','View payroll'],['finance.payroll.manage','Manage salary records'],
 ['finance.payroll.payments.record','Record salary payments'],['finance.payroll.payments.approve','Approve salary payments'],
 ['finance.reports.view','View finance reports'],['finance.audit.view','View audit trail']
];
let financeOwner=false,financeGrants=[],financeVisible=false,financeCurrency='NGN',financeSymbol='₦',activeFinanceTab='overview',financeReportData=[];
const money=v=>financeSymbol+Number(v||0).toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2});
function financeMsg(t,type=''){const el=$('financeNotice');el.textContent=t||'';el.className='message'+(type?' '+type:'');el.classList.toggle('hidden',!t)}
function financeCan(p){return financeOwner||financeGrants.some(g=>g.permission_key===p&&!g.revoked_at)}
function financeShowSubtab(tab){activeFinanceTab=tab;document.querySelectorAll('[data-finance-tab]').forEach(b=>b.classList.toggle('active',b.dataset.financeTab===tab));['overview','fees','income','expenses','payroll','reports','audit'].forEach(t=>$('finance-view-'+t).classList.toggle('hidden',t!==tab));}
document.querySelectorAll('[data-finance-tab]').forEach(b=>b.addEventListener('click',()=>{financeShowSubtab(b.dataset.financeTab);loadFinanceSection(b.dataset.financeTab).catch(e=>financeMsg(e.message,'error'))}));
async function refreshFinanceAccess(){
 financeOwner=false;financeGrants=[];financeVisible=false;
 const owner=await db.from('school_ownership_history').select('id').eq('school_id',profile.school_id).eq('owner_user_id',user.id).eq('is_current',true).maybeSingle();
 if(owner.error&&owner.error.code!=='PGRST116')throw owner.error;
 financeOwner=!!owner.data;
 const grants=await db.from('school_finance_permissions').select('id,user_id,permission_key,revoked_at').eq('school_id',profile.school_id);
 if(grants.error)throw grants.error;financeGrants=grants.data||[];
 financeVisible=financeOwner||financeGrants.some(g=>g.user_id===user.id&&!g.revoked_at);
 const nav=document.querySelector('[data-tab="finance"]');nav.classList.toggle('hidden',!financeVisible);
 $('financeAccessPanel').classList.toggle('hidden',!financeOwner);
 const school=await db.from('schools').select('currency_code,currency_symbol').eq('id',profile.school_id).maybeSingle();
 if(!school.error&&school.data){financeCurrency=school.data.currency_code||'NGN';financeSymbol=school.data.currency_symbol||'₦'}
 $('financeCurrencyBadge').textContent=financeCurrency+' · '+financeSymbol;
 analyticsCentre.invalidate(['finance','fees']);
}
async function financeQuery(table,columns,permission,orderCol='created_at'){
 if(!financeCan(permission))return [];
 const {data,error}=await db.from(table).select(columns).eq('school_id',profile.school_id).order(orderCol,{ascending:false}).limit(250);
 if(error)throw error;return data||[];
}
async function loadFinanceSection(tab){
 if(!financeVisible)return;
 financeMsg('');
 if(tab==='overview')return loadFinanceOverview();
 if(tab==='fees')return loadFinanceFees();
 if(tab==='income')return loadFinanceIncome();
 if(tab==='expenses')return loadFinanceExpenses();
 if(tab==='payroll')return loadFinancePayroll();
 if(tab==='reports')return loadFinanceReport();
 if(tab==='audit')return loadFinanceAudit();
}
async function loadFinanceOverview(){
 const [fee,income,expense,salary]=await Promise.all([
 financeQuery('school_fee_payments','id,amount,paid_at,status,reference','finance.fees.view','paid_at'),
 financeQuery('school_income_records','id,amount,received_at,description,category,status','finance.income.view','received_at'),
 financeQuery('school_expenses','id,amount,expense_date,description,category,status','finance.expenses.view','expense_date'),
 financeQuery('school_salary_payments','id,amount,paid_at,status','finance.payroll.view','paid_at')
 ]);
 const sum=(a,k='amount')=>a.filter(x=>(x.status||'posted')==='posted').reduce((s,x)=>s+Number(x[k]||0),0);
 $('financeKpis').innerHTML=[['Collections',sum(fee)],['Other income',sum(income)],['Expenses',expense.filter(x=>['approved','paid'].includes(x.status)).reduce((s,x)=>s+Number(x.amount||0),0)],['Payroll paid',sum(salary)]].map(x=>'<div class="report-kpi">'+esc(x[0])+'<strong>'+esc(money(x[1]))+'</strong></div>').join('');
 if(financeCan('finance.fees.view')){const {data,error}=await db.from('school_fee_records').select('amount_due,amount_paid').eq('school_id',profile.school_id);if(error)throw error;const due=(data||[]).reduce((s,x)=>s+Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)),0);$('financeOutstanding').textContent=money(due)+' outstanding across '+(data||[]).length+' fee records'}else $('financeOutstanding').textContent='You do not have permission to view fee balances.';
 const recent=[...fee.map(x=>({date:x.paid_at,label:'Fee payment',amount:x.amount})),...income.filter(x=>x.status==='posted').map(x=>({date:x.received_at,label:x.description||x.category,amount:x.amount})),...expense.filter(x=>x.status!=='void').map(x=>({date:x.expense_date,label:x.description||x.category,amount:-Number(x.amount)}))].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8);
 $('financeRecent').innerHTML=recent.map(x=>'<div class="item"><div><strong>'+esc(x.label)+'</strong><br><small>'+esc(new Date(x.date).toLocaleDateString('en-GB'))+'</small></div><strong>'+esc(money(x.amount))+'</strong></div>').join('')||'<p class="muted">No finance transactions recorded yet.</p>';
 const totalIn=sum(fee)+sum(income);
 const paidExp=expense.filter(x=>x.status==='paid').reduce((s,x)=>s+Number(x.amount||0),0);
 const totalOut=paidExp+sum(salary);
 const pendingExp=expense.filter(x=>x.status==='submitted');
 analyticsCentre.renderModuleStrips('finance',{totalIn,totalOut,pendingExpCount:pendingExp.length,pendingExpVal:pendingExp.reduce((s,x)=>s+Number(x.amount||0),0)});
}
async function loadFinanceFees(){
 $('financeFeeForm').classList.toggle('hidden',!financeCan('finance.fees.record'));
 if(!financeCan('finance.fees.view')){$('financeFeeRows').textContent='You do not have permission to view fee balances.';$('financeFeePayments').textContent='';return}
 const {data:records,error}=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,note').eq('school_id',profile.school_id).order('academic_year',{ascending:false}).limit(500);if(error)throw error;
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 $('financeFeeStudent').innerHTML='<option value="">Choose a student fee record</option>'+records.map(r=>'<option value="'+esc(r.id)+'">'+esc(names.get(r.student_id)||'Student')+' · '+esc(r.academic_year)+' · '+esc(r.term)+' · balance '+esc(money(Number(r.amount_due)-Number(r.amount_paid)))+'</option>').join('');
 $('financeFeeRows').innerHTML=records.length?'<table class="report-table"><thead><tr><th>Student</th><th>Year / term</th><th>Due</th><th>Paid</th><th>Balance</th></tr></thead><tbody>'+records.map(r=>'<tr><td>'+esc(names.get(r.student_id)||'Student')+'</td><td>'+esc(r.academic_year)+' · '+esc(r.term)+'</td><td>'+esc(money(r.amount_due))+'</td><td>'+esc(money(r.amount_paid))+'</td><td>'+esc(money(Number(r.amount_due)-Number(r.amount_paid)))+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No fee records have been created yet. Add fee obligations in School fees first.</p>';
 const pays=await financeQuery('school_fee_payments','id,fee_record_id,amount,paid_at,payment_method,reference,status','finance.fees.view','paid_at');
 const byId=new Map(records.map(r=>[r.id,r]));$('financeFeePayments').innerHTML=pays.length?'<table class="report-table"><thead><tr><th>Date</th><th>Student</th><th>Amount</th><th>Method</th><th>Status</th></tr></thead><tbody>'+pays.map(p=>'<tr><td>'+esc(new Date(p.paid_at).toLocaleDateString('en-GB'))+'</td><td>'+esc(names.get(byId.get(p.fee_record_id)?.student_id)||'Student')+'</td><td>'+esc(money(p.amount))+'</td><td>'+esc(p.payment_method)+'</td><td>'+esc(p.status)+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No fee receipts recorded yet.</p>';
 $('financeFeeForm').classList.toggle('hidden',!financeCan('finance.fees.record'));
}
$('financeFeeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const amount=Number($('financeFeeAmount').value);const {error}=await db.rpc('schoolflow_record_fee_payment',{p_fee_record_id:$('financeFeeStudent').value,p_amount:amount,p_payment_method:$('financeFeeMethod').value,p_reference:$('financeFeeReference').value.trim()||null,p_note:$('financeFeeNote').value.trim()||null});if(error)throw error;e.currentTarget.reset();financeMsg('Fee payment saved. A receipt entry has been added to the ledger.','success');analyticsCentre.invalidate(['finance','fees']);await loadFinanceFees();if(profile?.role==='admin')loadFeeRecords().catch(()=>{});loadOverviewAnalytics().catch(()=>{})}catch(err){financeMsg(err.message||'Could not record fee payment.','error')}finally{b.disabled=false}});
$('financeRefreshFees').addEventListener('click',()=>loadFinanceFees().catch(e=>financeMsg(e.message,'error')));
async function loadFinanceIncome(){
 const rows=await financeQuery('school_income_records','id,category,description,amount,received_at,source,reference,note,status','finance.income.view','received_at');
 $('financeIncomeRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(new Date(r.received_at).toLocaleDateString('en-GB'))+'</td><td>'+esc(r.description)+'</td><td>'+esc(r.category)+'</td><td>'+esc(money(r.amount))+'</td><td>'+esc(r.status)+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No other income entries recorded yet.</p>';
 $('financeIncomeForm').classList.toggle('hidden',!financeCan('finance.income.record'));
}
$('financeIncomeDate').value=today();
$('financeIncomeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_income_records').insert({school_id:profile.school_id,category:$('financeIncomeCategory').value,description:$('financeIncomeDescription').value.trim(),amount:Number($('financeIncomeAmount').value),received_at:new Date($('financeIncomeDate').value+'T12:00:00').toISOString(),source:$('financeIncomeSource').value.trim()||null,reference:$('financeIncomeReference').value.trim()||null,note:$('financeIncomeNote').value.trim()||null,recorded_by:user.id});if(error)throw error;e.currentTarget.reset();$('financeIncomeDate').value=today();financeMsg('Income entry saved.','success');analyticsCentre.invalidate(['finance']);await loadFinanceIncome()}catch(err){financeMsg(err.message||'Could not save income.','error')}finally{b.disabled=false}});
async function loadFinanceExpenses(){
 let rows=[];if(financeCan('finance.expenses.view'))rows=await financeQuery('school_expenses','id,category,description,amount,expense_date,supplier,status,requested_by','finance.expenses.view','expense_date');else if(financeCan('finance.expenses.record')){const {data,error}=await db.from('school_expenses').select('id,category,description,amount,expense_date,supplier,status,requested_by').eq('school_id',profile.school_id).eq('requested_by',user.id).order('expense_date',{ascending:false});if(error)throw error;rows=data||[]}
 $('financeExpenseRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.expense_date)+'</td><td>'+esc(r.description)+'<br><small>'+esc(r.category)+(r.supplier?' · '+esc(r.supplier):'')+'</small></td><td>'+esc(money(r.amount))+'</td><td>'+esc(r.status)+'</td><td>'+(r.requested_by===user.id&&r.status==='draft'?'<button class="secondary" data-expense-action="submit" data-expense-id="'+esc(r.id)+'">Submit</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='submitted'?'<button class="secondary" data-expense-action="approve" data-expense-id="'+esc(r.id)+'">Approve</button> <button class="secondary" data-expense-action="reject" data-expense-id="'+esc(r.id)+'">Reject</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='approved'?'<button data-expense-action="mark_paid" data-expense-id="'+esc(r.id)+'">Mark paid</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No expense records yet.</p>';
 $('financeExpenseForm').classList.toggle('hidden',!financeCan('finance.expenses.record'));
}
$('financeExpenseDate').value=today();
$('financeExpenseForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_expenses').insert({school_id:profile.school_id,category:$('financeExpenseCategory').value,description:$('financeExpenseDescription').value.trim(),amount:Number($('financeExpenseAmount').value),expense_date:$('financeExpenseDate').value,supplier:$('financeExpenseSupplier').value.trim()||null,receipt_path:$('financeExpenseReceipt').value.trim()||null,requested_by:user.id,status:'draft'});if(error)throw error;e.currentTarget.reset();$('financeExpenseDate').value=today();financeMsg('Draft expense saved. Submit it for approval from the expense list.','success');analyticsCentre.invalidate(['finance']);await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not save expense.','error')}finally{b.disabled=false}});
$('financeExpenseRows').addEventListener('click',async e=>{const b=e.target.closest('[data-expense-action]');if(!b)return;b.disabled=true;try{let reason=null;if(b.dataset.expenseAction==='reject')reason=prompt('Reason for rejecting this expense:');const {error}=await db.rpc('schoolflow_transition_expense',{p_expense_id:b.dataset.expenseId,p_action:b.dataset.expenseAction,p_reason:reason,p_payment_reference:null});if(error)throw error;financeMsg('Expense status updated.','success');analyticsCentre.invalidate(['finance']);await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not update expense.','error')}finally{b.disabled=false}});
async function loadFinancePayroll(){
 const canView=financeCan('finance.payroll.view'),canManage=financeCan('finance.payroll.manage');
 $('financeSalaryForm').classList.toggle('hidden',!canManage);
 if(!canView){$('financePayrollRows').textContent='You do not have payroll viewing access. You can still create salary records if that permission has been granted.';return}
 const rows=await financeQuery('school_salary_records','id,staff_user_id,pay_period_start,pay_period_end,gross_amount,deductions,net_amount,currency_code,status,note','finance.payroll.view','pay_period_end');
 const staffMap=new Map(staff.map(s=>[s.id,s.full_name]));
 $('financeSalaryStaff').innerHTML='<option value="">Choose staff</option>'+staff.filter(s=>s.role!=='parent').map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+'</option>').join('');
 $('financePayrollRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Staff / period</th><th>Gross</th><th>Deductions</th><th>Net</th><th>Status</th><th>Payment</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(staffMap.get(r.staff_user_id)||'Staff')+'<br><small>'+esc(r.pay_period_start)+' – '+esc(r.pay_period_end)+'</small></td><td>'+esc(money(r.gross_amount))+'</td><td>'+esc(money(r.deductions))+'</td><td>'+esc(money(r.net_amount))+'</td><td>'+esc(r.status)+'</td><td>'+(financeCan('finance.payroll.payments.record')?'<button class="secondary" data-salary-pay="'+esc(r.id)+'" data-salary-net="'+esc(r.net_amount)+'">Record payment</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No salary records created yet.</p>';
 $('financeSalaryForm').classList.toggle('hidden',!canManage);
}
$('financeSalaryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_salary_records').insert({school_id:profile.school_id,staff_user_id:$('financeSalaryStaff').value,pay_period_start:$('financeSalaryStart').value,pay_period_end:$('financeSalaryEnd').value,gross_amount:Number($('financeSalaryGross').value),deductions:Number($('financeSalaryDeductions').value),currency_code:financeCurrency,note:$('financeSalaryNote').value.trim()||null,created_by:user.id});if(error)throw error;e.currentTarget.reset();financeMsg('Salary record created.','success');analyticsCentre.invalidate(['finance']);await loadFinancePayroll()}catch(err){financeMsg(err.message||'Could not create salary record.','error')}finally{b.disabled=false}});
$('financePayrollRows').addEventListener('click',async e=>{const b=e.target.closest('[data-salary-pay]');if(!b)return;const amount=prompt('Amount paid (outstanding balance '+money(b.dataset.salaryNet)+'):');if(amount===null)return;const value=Number(amount);if(!Number.isFinite(value)||value<=0){financeMsg('Enter a valid positive payment amount.','error');return}b.disabled=true;try{const {error}=await db.rpc('schoolflow_record_salary_payment',{p_salary_record_id:b.dataset.salaryPay,p_amount:value,p_payment_method:'bank_transfer',p_reference:null,p_note:null});if(error)throw error;financeMsg('Salary payment recorded.','success');analyticsCentre.invalidate(['finance']);await loadFinancePayroll()}catch(err){financeMsg(err.message||'Could not record salary payment.','error')}finally{b.disabled=false}});
async function loadFinanceReport(){
 const from=$('financeReportFrom').value,to=$('financeReportTo').value;
 const tables=[];
 if(financeCan('finance.fees.view'))tables.push(['Fee collections','school_fee_payments','paid_at','finance.fees.view']);
 if(financeCan('finance.income.view'))tables.push(['Other income','school_income_records','received_at','finance.income.view']);
 if(financeCan('finance.expenses.view'))tables.push(['Expenses','school_expenses','expense_date','finance.expenses.view']);
 if(financeCan('finance.payroll.view'))tables.push(['Payroll payments','school_salary_payments','paid_at','finance.payroll.view']);
 const parts=await Promise.all(tables.map(async ([label,table,dateCol,permission])=>{let q=db.from(table).select('id,amount,'+dateCol+',status').eq('school_id',profile.school_id);if(from)q=q.gte(dateCol,from);if(to)q=q.lte(dateCol,to);const {data,error}=await q.order(dateCol,{ascending:false}).limit(500);if(error)throw error;return (data||[]).map(x=>({type:label,date:x[dateCol],amount:Number(x.amount),status:x.status||'posted'}))}));
 financeReportData=parts.flat().filter(x=>x.status==='posted'||x.status==='paid').sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 const total=financeReportData.reduce((s,x)=>s+(x.type==='Expenses'?-x.amount:x.amount),0);
 $('financeReportSummary').innerHTML='<div class="report-kpis"><div class="report-kpi">Entries<strong>'+financeReportData.length+'</strong></div><div class="report-kpi">Net recorded<strong>'+esc(money(total))+'</strong></div></div>';
 $('financeReportRows').innerHTML=financeReportData.length?'<table class="report-table"><thead><tr><th>Date</th><th>Type</th><th>Amount</th></tr></thead><tbody>'+financeReportData.map(x=>'<tr><td>'+esc(String(x.date).slice(0,10))+'</td><td>'+esc(x.type)+'</td><td>'+esc(money(x.type==='Expenses'?-x.amount:x.amount))+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No ledger entries match this date range and your permissions.</p>';
}
$('financeRunReport').addEventListener('click',()=>loadFinanceReport().catch(e=>financeMsg(e.message,'error')));
$('financeExportReport').addEventListener('click',()=>{if(!financeReportData.length){financeMsg('Run a report with at least one entry before exporting.','error');return}const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csv=['Date,Type,Amount',...financeReportData.map(x=>[String(x.date).slice(0,10),x.type,x.type==='Expenses'?-x.amount:x.amount].map(q).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='schoolflow-finance-report.csv';a.click();URL.revokeObjectURL(url)});
async function loadFinanceAudit(){
 if(financeCan('finance.audit.view')){const {data,error}=await db.from('school_finance_audit_log').select('id,action,entity_type,entity_id,details,reason,created_at,actor_user_id').eq('school_id',profile.school_id).order('created_at',{ascending:false}).limit(200);if(error)throw error;$('financeAuditRows').innerHTML=data?.length?'<table class="report-table"><thead><tr><th>When</th><th>Action</th><th>Record</th><th>Reason</th></tr></thead><tbody>'+data.map(x=>'<tr><td>'+esc(new Date(x.created_at).toLocaleString('en-GB'))+'</td><td>'+esc(x.action)+'</td><td>'+esc(x.entity_type)+'</td><td>'+esc(x.reason||'—')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No audit events recorded yet.</p>'}else $('financeAuditRows').textContent='You do not have audit-trail permission.';
 if(!financeOwner)return;
 $('financeGrantStaff').innerHTML='<option value="">Choose administrator</option>'+staff.filter(s=>s.role==='admin'&&s.id!==user.id).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+'</option>').join('');
 $('financeGrantPermission').innerHTML=financePermissions.map(p=>'<option value="'+esc(p[0])+'">'+esc(p[1])+'</option>').join('');
 const active=financeGrants.filter(g=>!g.revoked_at);
 $('financeGrantRows').innerHTML=active.length?'<table class="report-table"><thead><tr><th>Administrator</th><th>Permission</th><th></th></tr></thead><tbody>'+active.map(g=>'<tr><td>'+esc(staff.find(s=>s.id===g.user_id)?.full_name||'Administrator')+'</td><td>'+esc(g.permission_key)+'</td><td><button class="secondary" data-revoke-finance="'+esc(g.id)+'">Revoke</button></td></tr>').join('')+'</tbody></table>':'<p class="muted">No additional finance permissions have been granted.</p>';
}
$('financeGrantForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_finance_permissions').insert({school_id:profile.school_id,user_id:$('financeGrantStaff').value,permission_key:$('financeGrantPermission').value,granted_by:user.id});if(error)throw error;financeMsg('Finance permission granted.','success');await refreshFinanceAccess();await loadFinanceAudit()}catch(err){financeMsg(err.message||'Could not grant permission.','error')}finally{b.disabled=false}});
$('financeGrantRows').addEventListener('click',async e=>{const b=e.target.closest('[data-revoke-finance]');if(!b)return;const reason=prompt('Reason for revoking this finance permission:');if(reason===null)return;b.disabled=true;try{const {error}=await db.rpc('schoolflow_revoke_finance_permission',{p_permission_id:b.dataset.revokeFinance,p_reason:reason||null});if(error)throw error;financeMsg('Finance permission revoked.','success');await refreshFinanceAccess();await loadFinanceAudit()}catch(err){financeMsg(err.message||'Could not revoke access.','error')}finally{b.disabled=false}});

async function loadProfile(){msg('Credentials accepted. Checking your account role…');const {data,error}=await db.from('profiles').select('id,school_id,full_name,role').eq('id',user.id).maybeSingle();if(error)throw new Error('Profile lookup failed: '+error.message);profile=data;if(!profile){const guardian=await db.from('student_guardians').select('student_id').eq('guardian_user_id',user.id).limit(1);if(guardian.error)throw new Error('Account role lookup failed: '+guardian.error.message);if(guardian.data?.length){await db.auth.signOut();user=null;show('authView');msg('This account is registered as a parent. Please sign in through the Parents Portal.','error');return}show('setupView');$('setupFullName').value=user.user_metadata?.full_name||'';clearMsg();return}if(!['admin','head_teacher','teacher'].includes(profile.role)){await db.auth.signOut();user=null;profile=null;show('authView');msg('This account does not have a staff role. Please use the portal assigned to your account.','error');return}await loadWorkspace();await refreshFinanceAccess()}
async function workspaceStep(label,task){msg('Signed in. '+label+'…');try{return await task()}catch(error){throw new Error(label+' failed: '+(error?.message||String(error)))}}
async function loadWorkspace(){
 if(!user||!profile){show('authView');throw new Error('Your staff profile could not be loaded. Please sign in again.')}
 resetWorkspaceState();show('appView');
 $('welcomeTitle').textContent=profile.full_name;
 const initials=String(profile.full_name||'SF').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n.charAt(0)).join('').toUpperCase()||'SF';
 if($('topUserAvatar'))$('topUserAvatar').textContent=initials;
 if($('topUserName'))$('topUserName').textContent=profile.full_name||'Staff';
 if($('topUserRole'))$('topUserRole').textContent=(profile.role||'staff').replace('_',' ');
 const {data:school,error:schoolError}=await workspaceStep('Loading school details',()=>db.from('schools').select('name').eq('id',profile.school_id).maybeSingle());
 if(schoolError)throw new Error('School details failed: '+schoolError.message);
 schoolDisplayName=school?.name||'SchoolFlow';
 $('welcomeSub').textContent=(school?.name||'School workspace')+' · '+profile.role.replace('_',' ');
 $('roleBadge').textContent=profile.role.replace('_',' ');
 const canManageLeadership=['admin','head_teacher'].includes(profile.role);
 document.querySelector('[data-tab="admissions"]').classList.toggle('hidden',!canManageLeadership);
 document.querySelector('[data-tab="intake"]').classList.toggle('hidden',profile.role!=='teacher');
 document.querySelector('[data-tab="fees"]').classList.toggle('hidden',profile.role!=='admin');
 document.querySelector('[data-tab="parents"]').classList.toggle('hidden',!canManageLeadership);
 $('classCreateArea').classList.toggle('hidden',!canManageLeadership);
 $('studentForm').classList.toggle('hidden',profile.role!=='admin');
 $('inviteForm').classList.toggle('hidden',!canManageLeadership);
 $('inviteRole').querySelector('option[value="admin"]').disabled=profile.role!=='admin';
 $('inviteRole').querySelector('option[value="parent"]').disabled=profile.role!=='admin';
 $('inviteParentStudentWrap').classList.add('hidden');
 $('admissionForm').classList.toggle('hidden',profile.role!=='admin');
 if($('saveGuardianEmail'))$('saveGuardianEmail').classList.toggle('hidden',profile.role!=='admin');
 if($('sendParentInviteFromTab'))$('sendParentInviteFromTab').classList.toggle('hidden',profile.role!=='admin');
 $('admissionDate').value=today();
 await workspaceStep('Loading staff',loadStaff);
 await workspaceStep('Loading classes',loadClasses);
 await workspaceStep('Loading students',loadStudents);
 if(canManageLeadership){
  await workspaceStep('Loading guardians',loadGuardians);
  renderStudentDirectory();
 }
 await workspaceStep('Loading attendance',loadRegister);
 await workspaceStep('Loading admissions',loadAdmissions);
 renderRegister();renderClasses();renderStaff();renderIntake();
 if(canManageLeadership){
  renderParentLinks();
  loadInvitations().catch(()=>{});
 }
 if(profile.role==='admin')await workspaceStep('Loading fee records',loadFeeRecords);
 if(typeof staffAssistant!=='undefined')staffAssistant.refreshPrompts();
 setTab('overview');
 msg('You are signed in. Your school workspace is ready.','success');
}

async function loadClasses(){
 const activeProfile=profile;
 if(!activeProfile?.role||!activeProfile?.school_id)throw new Error('Your staff session or school is no longer available while classes are loading. Please sign in again.');
 let {data:existingClasses,error:loadError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');
 if(loadError)throw loadError;
 existingClasses=existingClasses||[];
 if(existingClasses.length===0&&['admin','head_teacher'].includes(activeProfile.role)){
  const standardClasses=['Pre-Nursery','Nursery 1','Nursery 2','Nursery 3','Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JS 1','JS 2','JS 3','SS 1','SS 2','SS 3'];
  const existingNames=new Set(existingClasses.map(c=>c.name.trim().toLowerCase()));
  const missingClasses=standardClasses.filter(name=>!existingNames.has(name.toLowerCase()));
  if(missingClasses.length){
   const {error:seedError}=await db.from('classes').upsert(missingClasses.map(name=>({school_id:activeProfile.school_id,name,teacher_id:null})),{onConflict:'school_id,name',ignoreDuplicates:true});
   if(seedError)throw seedError;
   const {data:refreshedClasses,error:refreshError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');
   if(refreshError)throw refreshError;
   existingClasses=refreshedClasses||[];
  }
 }
 const standardOrder=['Pre-Nursery','Nursery 1','Nursery 2','Nursery 3','Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JS 1','JS 2','JS 3','SS 1','SS 2','SS 3'];
 classes=existingClasses.sort((a,b)=>{const ai=standardOrder.findIndex(n=>n.toLowerCase()===a.name.trim().toLowerCase()),bi=standardOrder.findIndex(n=>n.toLowerCase()===b.name.trim().toLowerCase());return (ai<0?999:ai)-(bi<0?999:bi)||a.name.localeCompare(b.name)});
 const opts='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 const prevRegClass=$('registerClass').value;
 $('registerClass').innerHTML=opts;
 $('studentClass').innerHTML=opts;
 $('admissionClass').innerHTML=opts;
 $('classTeacher').innerHTML='<option value="">Unassigned</option>'+staff.filter(p=>p.role==='teacher').map(p=>'<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');
 $('reportClass').innerHTML='<option value="">All accessible classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if($('attendanceHistoryClass')){
  const prevHistClass=$('attendanceHistoryClass').value;
  $('attendanceHistoryClass').innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  if(prevHistClass&&classes.some(c=>c.id===prevHistClass))$('attendanceHistoryClass').value=prevHistClass;
 }
 if($('mapClassFilter'))$('mapClassFilter').innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(activeProfile.role==='teacher'){
  $('registerClass').value=classes.find(c=>c.teacher_id===user.id)?.id||'';
  $('registerClass').disabled=true;
 }else{
  $('registerClass').disabled=false;
  if(prevRegClass&&classes.some(c=>c.id===prevRegClass))$('registerClass').value=prevRegClass;
 }
}

async function loadStudents(){
 const {rows}=await fetchAllRows(()=>db.from('students').select('id,full_name,student_code,class_id,active,created_at,admission_date,admission_status').eq('school_id',profile.school_id).order('full_name').order('id'));
 students=rows||[];
 const prevDirClass=$('directoryClass').value;
 $('directoryClass').innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(prevDirClass&&classes.some(c=>c.id===prevDirClass))$('directoryClass').value=prevDirClass;
 if($('mapPinStudent'))$('mapPinStudent').innerHTML='<option value="">Choose a student to pin</option>'+students.filter(s=>s.active!==false).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');
 renderStudentDirectory();
 if(typeof syncCatchmentMapData==='function')syncCatchmentMapData();
}

async function loadStaff(){
 const {data,error}=await db.from('profiles').select('id,full_name,role').eq('school_id',profile.school_id).order('full_name');
 if(error)throw error;
 staff=data||[];
}

async function loadGuardians(){
 if(!['admin','head_teacher'].includes(profile?.role)){guardians=[];return []}
 const {rows}=await fetchAllRows(()=>db.from('student_guardians').select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id,created_at').eq('school_id',profile.school_id).order('guardian_name').order('student_id'));
 guardians=rows||[];
 return guardians;
}

async function loadInvitations(){
 const listEl=$('invitationsList'),countEl=$('invitationsCount');
 if(!['admin','head_teacher'].includes(profile?.role)){
  invitations=[];
  if(countEl)countEl.textContent='0 invitations';
  if(listEl)listEl.innerHTML='<p class="muted">Only school leadership can view invitations.</p>';
  return [];
 }
 const {rows}=await fetchAllRows(()=>db.from('school_invitations').select('*').eq('school_id',profile.school_id).order('created_at',{ascending:false}));
 invitations=rows||[];
 renderInvitations();
 return invitations;
}

function renderInvitations(){
 const listEl=$('invitationsList'),countEl=$('invitationsCount');
 if(!listEl)return;
 const roleLabels={admin:'Administrator',head_teacher:'Headteacher',teacher:'Teacher',parent:'Parent'};
 if(countEl)countEl.textContent=invitations.length+(invitations.length===1?' invitation':' invitations');
 if(!invitations.length){
  listEl.innerHTML='<p class="muted">No school invitations have been recorded yet.</p>';
  return;
 }
 const now=Date.now();
 listEl.innerHTML=invitations.map(inv=>{
  const accepted=Boolean(inv.accepted_at);
  const expired=!accepted&&inv.expires_at&&new Date(inv.expires_at).getTime()<now;
  const statusLabel=accepted?'Accepted':expired?'Expired':'Pending';
  const roleLabel=roleLabels[inv.role]||String(inv.role||'staff').replaceAll('_',' ');
  const createdText=inv.created_at?new Date(inv.created_at).toLocaleDateString('en-GB'):'Date unavailable';
  const detailParts=[roleLabel,'Sent '+createdText];
  if(accepted)detailParts.push('Accepted '+new Date(inv.accepted_at).toLocaleDateString('en-GB'));
  else if(inv.expires_at)detailParts.push((expired?'Expired ':'Expires ')+new Date(inv.expires_at).toLocaleDateString('en-GB'));
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(inv.email||'Email unavailable')+'</strong><br><small>'+esc(detailParts.join(' · '))+'</small></div><span class="status">'+esc(statusLabel)+'</span></div>';
 }).join('');
}

function parentLinkMessage(t,type=''){
 const el=$('parentLinkMessage');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}

function selectGuardianForEditing(guardian){
 if(!guardian)return;
 if($('parentLinkGuardianId'))$('parentLinkGuardianId').value=guardian.student_id||'';
 if($('parentLinkStudent'))$('parentLinkStudent').value=guardian.student_id||'';
 if($('parentLinkEmail'))$('parentLinkEmail').value=guardian.guardian_email||'';
 const st=students.find(s=>s.id===guardian.student_id);
 const cl=st?classes.find(c=>c.id===st.class_id):null;
 const meta=$('parentLinkGuardianMeta');
 if(meta){
  meta.textContent='Selected guardian: '+(guardian.guardian_name||'Unnamed guardian')+' ('+(guardian.guardian_phone||'No phone')+') for '+(st?.full_name||'Student')+(cl?' · '+cl.name:'')+(guardian.guardian_user_id?' · Account linked':' · Not linked yet')+'.';
 }
}

function syncGuardianSelectionFromStudent(studentId){
 const hiddenId=$('parentLinkGuardianId');
 const meta=$('parentLinkGuardianMeta');
 if(!studentId){
  if(hiddenId)hiddenId.value='';
  if($('parentLinkEmail'))$('parentLinkEmail').value='';
  if(meta)meta.textContent='Select a guardian from the list below or choose a student to update their guardian email.';
  return;
 }
 const matches=guardians.filter(g=>g.student_id===studentId);
 if(matches.length===1){
  selectGuardianForEditing(matches[0]);
 }else if(matches.length>1){
  const existing=hiddenId?.value?matches.find(g=>g.student_id===hiddenId.value):null;
  if(existing){
   selectGuardianForEditing(existing);
  }else{
   if(hiddenId)hiddenId.value='';
   if($('parentLinkEmail'))$('parentLinkEmail').value='';
   if(meta)meta.textContent='This student has '+matches.length+' guardian records. Select the exact guardian from the directory below to edit their email safely.';
  }
 }else{
  if(hiddenId)hiddenId.value='';
  if($('parentLinkEmail'))$('parentLinkEmail').value='';
  if(meta)meta.textContent='No existing guardian record found for this student yet. Guardian records are created via Admissions.';
 }
}

function resolveSelectedGuardianRecord(studentId){
 const selectedId=$('parentLinkGuardianId')?.value||'';
 if(selectedId){
  const byId=guardians.find(g=>g.student_id===selectedId&&g.student_id===studentId);
  if(byId)return byId;
 }
 const matches=guardians.filter(g=>g.student_id===studentId);
 if(matches.length===1)return matches[0];
 if(matches.length>1)throw new Error('This student has multiple guardian records. Click "Select / edit email" on the exact guardian row below so we update the right record.');
 throw new Error('No existing guardian record was found for this student in your school.');
}

function renderParentLinks(){
 if(!['admin','head_teacher'].includes(profile?.role))return;
 const prevStudent=$('parentLinkStudent')?.value||'';
 const guardianStudentIds=new Set(guardians.map(g=>g.student_id));
 if($('parentLinkStudent')){
  $('parentLinkStudent').innerHTML='<option value="">Choose a student</option>'+students.map(s=>{
   const cl=classes.find(c=>c.id===s.class_id);
   const hasG=guardianStudentIds.has(s.id);
   return '<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+(cl?' · '+esc(cl.name):'')+(hasG?'':' (no guardian record)')+'</option>';
  }).join('');
  if(prevStudent&&students.some(s=>s.id===prevStudent))$('parentLinkStudent').value=prevStudent;
 }
 const total=guardians.length;
 const withPhone=guardians.filter(g=>Boolean(String(g.guardian_phone||'').trim())).length;
 const withEmail=guardians.filter(g=>Boolean(String(g.guardian_email||'').trim())).length;
 const linked=guardians.filter(g=>Boolean(g.guardian_user_id)).length;
 if($('parentGuardianCount'))$('parentGuardianCount').textContent=total+(total===1?' guardian':' guardians');
 if($('parentKpiTotal'))$('parentKpiTotal').textContent=String(total);
 if($('parentKpiPhone'))$('parentKpiPhone').textContent=String(withPhone);
 if($('parentKpiEmail'))$('parentKpiEmail').textContent=String(withEmail);
 if($('parentKpiLinked'))$('parentKpiLinked').textContent=String(linked);

 const q=($('parentSearch')?.value||'').trim().toLowerCase();
 const filter=$('parentLinkFilter')?.value||'all';
 const studentMap=new Map(students.map(s=>[s.id,s]));
 const classMap=new Map(classes.map(c=>[c.id,c]));

 const filtered=guardians.filter(g=>{
  const st=studentMap.get(g.student_id);
  const cl=st?classMap.get(st.class_id):null;
  const hasEmail=Boolean(String(g.guardian_email||'').trim());
  const isLinked=Boolean(g.guardian_user_id);
  if(filter==='no_email'&&hasEmail)return false;
  if(filter==='ready'&&(!hasEmail||isLinked))return false;
  if(filter==='linked'&&!isLinked)return false;
  if(q){
   const hay=[g.guardian_name,g.guardian_phone,g.guardian_email,st?.full_name,st?.student_code,cl?.name].filter(Boolean).join(' ').toLowerCase();
   if(!hay.includes(q))return false;
  }
  return true;
 });

 if($('parentFilteredCount')){
  $('parentFilteredCount').textContent=filtered.length===total
   ?('Showing all '+total+' guardian '+(total===1?'record':'records'))
   :('Showing '+filtered.length+' of '+total+' guardian records');
 }
 const isAdmin=profile?.role==='admin';
 $('parentLinksList').innerHTML=filtered.map(g=>{
  const st=studentMap.get(g.student_id);
  const cl=st?classMap.get(st.class_id):null;
  const hasEmail=Boolean(String(g.guardian_email||'').trim());
  const isLinked=Boolean(g.guardian_user_id);
  const badge=isLinked?'Parent account linked':hasEmail?'Email saved · ready to invite':'Email needed';
  const studentLine=(st?.full_name||'Student record')+(st?.student_code?' · '+st.student_code:'')+(cl?' · '+cl.name:'');
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(g.guardian_name||'Unnamed guardian')+'</strong> <small class="muted">· Guardian of '+esc(studentLine)+'</small><br><small>Phone: '+esc(g.guardian_phone||'No phone recorded')+' · Email: '+esc(g.guardian_email||'No email recorded')+'</small><br><span class="status">'+esc(badge)+'</span></div><div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end">'+(isAdmin?'<button type="button" class="secondary btn-sm" data-parent-select="'+esc(g.student_id)+'">'+(hasEmail?'Edit email':'Add email')+'</button>':'')+(isAdmin&&hasEmail&&!isLinked?'<button type="button" class="btn-sm" data-parent-invite="'+esc(g.student_id)+'">Invite parent</button>':'')+(st?'<button type="button" class="secondary btn-sm" data-parent-view-student="'+esc(st.id)+'">View student</button>':'')+'</div></div>';
 }).join('')||'<p class="muted">'+(total?'No guardian records match your current search or filter.':'No guardian records found for this school.')+'</p>';
 analyticsCentre.renderModuleStrips('parents',{guardianRows:guardians});
}

async function loadParentLinks(){
 if(!['admin','head_teacher'].includes(profile?.role))return;
 await loadGuardians();
 renderParentLinks();
 renderStudentDirectory();
 refreshParentInviteStudents();
}

$('parentLinkStudent')?.addEventListener('change',()=>syncGuardianSelectionFromStudent($('parentLinkStudent').value));
$('parentSearch')?.addEventListener('input',renderParentLinks);
$('parentLinkFilter')?.addEventListener('change',renderParentLinks);

async function sendParentInviteFlow({studentId,email,guardianRecord}){
 if(profile?.role!=='admin')throw new Error('Only the school administrator can invite parents.');
 const cleanEmail=String(email||'').trim().toLowerCase();
 if(!studentId||!cleanEmail)throw new Error('Choose a student and enter a valid guardian email address.');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))throw new Error('Enter a valid email address.');
 const target=guardianRecord||resolveSelectedGuardianRecord(studentId);
 if(target.guardian_user_id){
  throw new Error('This guardian record is already linked to a verified parent account.');
 }
 const storedEmail=String(target.guardian_email||'').trim().toLowerCase();
 if(storedEmail!==cleanEmail){
  const {data:updated,error:updErr}=await db.from('student_guardians').update({guardian_email:cleanEmail}).eq('student_id',target.student_id).eq('school_id',profile.school_id).select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id,created_at').single();
  if(updErr)throw updErr;
  guardians=guardians.map(g=>g.student_id===updated.student_id?updated:g);
 }
 const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body:{email:cleanEmail,role:'parent',student_id:studentId}});
 if(emailError)throw new Error(emailError.message||'The parent invitation could not be sent.');
 if(emailData?.error)throw new Error(emailData.error);
 await loadParentLinks();
 loadInvitations().catch(()=>{});
 loadOverviewAnalytics().catch(()=>{});
 return emailData?.message||('Parent invitation sent to '+cleanEmail+'. Once the parent verifies their email and signs in through the Parent Portal, their account will link securely.');
}

$('parentLinksList')?.addEventListener('click',async e=>{
 const selectBtn=e.target.closest('[data-parent-select]');
 if(selectBtn){
  const g=guardians.find(x=>x.student_id===selectBtn.dataset.parentSelect);
  if(g){
   selectGuardianForEditing(g);
   parentLinkMessage('');
   $('parentLinkEmail')?.focus();
   $('parentLinkEmail')?.scrollIntoView({behavior:'smooth',block:'center'});
  }
  return;
 }
 const inviteBtn=e.target.closest('[data-parent-invite]');
 if(inviteBtn){
  const g=guardians.find(x=>x.student_id===inviteBtn.dataset.parentInvite);
  if(!g)return;
  selectGuardianForEditing(g);
  inviteBtn.disabled=true;
  try{
   const summary=await sendParentInviteFlow({studentId:g.student_id,email:g.guardian_email,guardianRecord:g});
   parentLinkMessage(summary,'success');
  }catch(err){
   parentLinkMessage(err.message||'Could not send parent invitation.','error');
  }finally{
   inviteBtn.disabled=false;
  }
  return;
 }
 const viewBtn=e.target.closest('[data-parent-view-student]');
 if(viewBtn){
  setTab('classes');
  await openStudentProfile(viewBtn.dataset.parentViewStudent);
 }
});

$('saveGuardianEmail')?.addEventListener('click',async()=>{
 const b=$('saveGuardianEmail');b.disabled=true;
 try{
  if(profile?.role!=='admin')throw new Error('Only the school administrator can update guardian contact details.');
  const studentId=$('parentLinkStudent').value,email=$('parentLinkEmail').value.trim().toLowerCase();
  if(!studentId||!email)throw new Error('Choose a student and enter the verified guardian email.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Enter a valid email address.');
  const target=resolveSelectedGuardianRecord(studentId);
  const prevEmail=String(target.guardian_email||'').trim().toLowerCase();
  if(target.guardian_user_id&&prevEmail&&prevEmail!==email){
   if(!confirm('This guardian already has a linked parent account ('+prevEmail+'). Update the stored guardian email to '+email+'? The existing linked user ID will remain unchanged until re-linked.'))return;
  }
  const {data,error}=await db.from('student_guardians').update({guardian_email:email}).eq('student_id',target.student_id).eq('school_id',profile.school_id).select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id,created_at').single();
  if(error)throw error;
  guardians=guardians.map(g=>g.student_id===data.student_id?data:g);
  selectGuardianForEditing(data);
  parentLinkMessage('Guardian email saved for '+(data.guardian_name||'guardian')+'. You can now send a parent invitation using this email.','success');
  renderParentLinks();
  renderStudentDirectory();
  refreshParentInviteStudents();
 }catch(e){parentLinkMessage(e.message||'Could not save guardian email.','error')}
 finally{b.disabled=false}
});

$('sendParentInviteFromTab')?.addEventListener('click',async()=>{
 const b=$('sendParentInviteFromTab');b.disabled=true;
 try{
  const studentId=$('parentLinkStudent').value,email=$('parentLinkEmail').value.trim().toLowerCase();
  const summary=await sendParentInviteFlow({studentId,email});
  parentLinkMessage(summary,'success');
 }catch(e){
  parentLinkMessage(e.message||'Could not send parent invitation.','error');
 }finally{
  b.disabled=false;
 }
});

$('refreshParentLinks')?.addEventListener('click',()=>loadParentLinks().then(()=>parentLinkMessage('Guardian directory refreshed.','success')).catch(e=>parentLinkMessage(e.message,'error')));

$('linkParentAccount')?.addEventListener('click',async()=>{
 const b=$('linkParentAccount');b.disabled=true;
 try{
  if(!['admin','head_teacher'].includes(profile?.role))throw new Error('Only school leadership can link parent accounts.');
  const studentId=$('parentLinkStudent').value,email=$('parentLinkEmail').value.trim().toLowerCase();
  if(!studentId||!email)throw new Error('Choose a student and enter the guardian email.');
  const {data,error}=await db.rpc('schoolflow_link_parent_account',{p_student_id:studentId,p_parent_email:email});
  if(error)throw error;
  parentLinkMessage('Parent account verified and linked successfully. Guardian records linked: '+data+'.','success');
  analyticsCentre.invalidate(['guardians','communication']);await loadParentLinks();loadOverviewAnalytics().catch(()=>{});
 }catch(e){parentLinkMessage(e.message||'Unable to link parent account. Confirm the parent has signed up and verified this exact email address first.','error')}
 finally{b.disabled=false}
});

function renderAdmissions(){
 const q=$('admissionSearch').value.trim().toLowerCase(),filter=$('admissionStatusFilter').value;
 const rows=students.filter(s=>{
  const g=guardians.find(x=>x.student_id===s.id);
  return (!q||s.full_name.toLowerCase().includes(q)||(s.student_code||'').toLowerCase().includes(q)||(g?.guardian_name||'').toLowerCase().includes(q)||(g?.guardian_phone||'').toLowerCase().includes(q)||(g?.guardian_email||'').toLowerCase().includes(q))&&(filter==='all'||(s.admission_status||'admitted')===filter);
 });
 const pending=students.filter(s=>(s.admission_status||'admitted')==='pending').length;
 $('admissionCount').textContent=pending+' pending · '+students.length+' total';
 const canReview=['admin','head_teacher'].includes(profile.role);
 $('admissionsList').innerHTML=rows.map(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  const status=s.admission_status||'admitted';
  const g=guardians.find(x=>x.student_id===s.id);
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Admission number pending')+' · '+esc(cl?.name||'Class unavailable')+'</small><br><small>Admission date: '+esc(s.admission_date||'Not set')+' · Guardian: '+esc(g?.guardian_name||'Not provided')+' · '+esc(g?.guardian_phone||'No phone')+(g?.guardian_email?' · '+esc(g.guardian_email):'')+'</small>'+(g?.date_of_birth?'<br><small>Date of birth: '+esc(g.date_of_birth)+'</small>':'')+'<br><span class="status">'+esc(status)+'</span></div>'+(canReview&&status==='pending'?'<div class="row"><button type="button" data-admission-action="approve" data-student-id="'+esc(s.id)+'">Approve</button><button type="button" class="danger" data-admission-action="reject" data-student-id="'+esc(s.id)+'">Reject</button></div>':'')+'</div>';
 }).join('')||'<p class="muted">No applications match this filter.</p>';
 analyticsCentre.renderModuleStrips('admissions');
}

async function loadAdmissions(){
 if(!profile)return;
 const canReview=['admin','head_teacher'].includes(profile.role);
 $('admissionForm').classList.toggle('hidden',profile.role!=='admin');
 $('admissionClass').innerHTML='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(canReview)await loadGuardians();
 else guardians=[];
 renderAdmissions();
}

function currentAcademicYear(){const d=new Date(),start=d.getMonth()>=8?d.getFullYear():d.getFullYear()-1;return start+'/'+(start+1)}
function naira(value){return money(value)}
let feeRecords=[],feePayments=[],feePaymentsError='';

function populateFeeYearFilter(){
 const sel=$('feeFilterYear');
 if(!sel)return;
 const prev=sel.value||'all';
 const yearSet=new Set();
 for(const r of feeRecords){if(r?.academic_year)yearSet.add(String(r.academic_year).trim())}
 yearSet.add(currentAcademicYear());
 const years=[...yearSet].filter(Boolean).sort((a,b)=>b.localeCompare(a));
 sel.innerHTML='<option value="all">All years</option>'+years.map(y=>'<option value="'+esc(y)+'">'+esc(y)+'</option>').join('');
 sel.value=(prev==='all'||years.includes(prev))?prev:'all';
}

async function loadFeeRecords(){
 if(profile?.role!=='admin')return;
 const {rows}=await fetchAllRows(()=>db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,updated_at').eq('school_id',profile.school_id).order('updated_at',{ascending:false}).order('id'));
 feeRecords=rows||[];
 populateFeeYearFilter();
 if(!$('feeAcademicYear').value){
  $('feeAcademicYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
 }
 const feeStudentIds=new Set(feeRecords.map(r=>r.student_id));
 const eligibleStudents=students.filter(s=>(s.active!==false&&(s.admission_status||'admitted')==='admitted')||feeStudentIds.has(s.id));
 const prevFeeStudent=$('feeStudent').value;
 $('feeStudent').innerHTML='<option value="">Choose a student</option>'+eligibleStudents.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+' · '+esc(classes.find(c=>c.id===s.class_id)?.name||'Class unavailable')+'</option>').join('');
 if(prevFeeStudent&&eligibleStudents.some(s=>s.id===prevFeeStudent))$('feeStudent').value=prevFeeStudent;

 feePaymentsError='';
 try{
  const payRes=await fetchAllRows(()=>db.from('school_fee_payments').select('id,fee_record_id,amount,paid_at,payment_method,reference,note,status,reversal_reason').eq('school_id',profile.school_id).order('paid_at',{ascending:false}).order('id'));
  feePayments=payRes.rows||[];
 }catch(payErr){
  feePayments=[];
  feePaymentsError=payErr?.message||'Payment receipt ledger could not be loaded.';
 }
 renderFeePaymentHistory();
 overviewState.feeRecords=feeRecords;
 overviewState.feeYear='all';
 initOverviewTermSelectors();
 renderFees();
 if(activeTab==='overview')renderWorkspaceOverview();
}

function renderFeePaymentHistory(){
 const box=$('feePaymentHistory'),countEl=$('feePaymentCount');
 if(!box)return;
 if(countEl)countEl.textContent=feePayments.length+(feePayments.length===1?' receipt':' receipts');
 if(feePaymentsError){
  box.innerHTML='<p class="muted">Could not load payment receipts: '+esc(feePaymentsError)+'</p>';
  return;
 }
 if(!feePayments.length){
  const canViewReceipts=financeOwner||financeGrants.includes('finance.fees.view');
  box.innerHTML=canViewReceipts
   ?'<p class="muted">No receipt transactions have been recorded yet. Existing fee totals remain in the fee summary above and are not converted into invented transactions.</p>'
   :'<p class="muted">No receipt transactions are visible for this account. Detailed payment receipt history requires School Owner or delegated Finance (finance.fees.view) access; fee totals remain visible in the summary above.</p>';
  return;
 }
 const feeById=new Map(feeRecords.map(r=>[r.id,r]));
 const studentById=new Map(students.map(s=>[s.id,s]));
 box.innerHTML='<div class="table-wrap"><table class="report-table"><thead><tr><th>Date</th><th>Student</th><th>Year / term</th><th>Amount</th><th>Method</th><th>Reference</th><th>Note</th><th>Status</th></tr></thead><tbody>'+feePayments.map(p=>{
  const fee=feeById.get(p.fee_record_id)||{};
  const student=studentById.get(fee.student_id);
  const when=p.paid_at?new Date(p.paid_at).toLocaleString('en-GB'):'—';
  const noteText=p.reversal_reason?('Reversed: '+p.reversal_reason):(p.note||'—');
  return '<tr><td>'+esc(when)+'</td><td>'+esc(student?.full_name||'Student')+'</td><td>'+esc((fee.academic_year||'—')+' · '+(fee.term||'—'))+'</td><td>'+esc(money(p.amount))+'</td><td>'+esc(String(p.payment_method||'other').replaceAll('_',' '))+'</td><td>'+esc(p.reference||'—')+'</td><td>'+esc(noteText)+'</td><td><span class="status">'+esc(p.status||'posted')+'</span></td></tr>';
 }).join('')+'</tbody></table></div>';
}

function renderFees(){
 if(profile?.role!=='admin')return;
 const year=$('feeFilterYear')?.value||'all';
 const term=$('feeFilterTerm')?.value||'all';
 const statusFilter=$('feeFilterStatus')?.value||'all';
 const query=($('feeSearch')?.value||'').trim().toLowerCase();
 const studentById=new Map(students.map(s=>[s.id,s]));
 const classById=new Map(classes.map(c=>[c.id,c]));

 const matchingRecords=feeRecords.filter(r=>{
  if(year!=='all'&&String(r.academic_year||'').trim().toLowerCase()!==year.toLowerCase())return false;
  if(term!=='all'&&String(r.term||'').trim().toLowerCase()!==term.toLowerCase())return false;
  return true;
 });

 const rows=[];
 const studentsWithMatchingRecord=new Set();
 for(const record of matchingRecords){
  studentsWithMatchingRecord.add(record.student_id);
  const student=studentById.get(record.student_id)||{id:record.student_id,full_name:'Student record',student_code:'',class_id:null};
  const due=Number(record.amount_due)||0,paid=Number(record.amount_paid)||0;
  const status=paid<=0?'unpaid':due>0&&paid>=due?'paid':'part_payment';
  rows.push({student,record,hasRecord:true,status,due,paid,balance:Math.max(0,due-paid)});
 }

 const activeAdmitted=students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted');
 for(const s of activeAdmitted){
  if(!studentsWithMatchingRecord.has(s.id)){
   rows.push({student:s,record:null,hasRecord:false,status:'unpaid',due:0,paid:0,balance:0});
  }
 }

 rows.sort((a,b)=>{
  if(a.hasRecord!==b.hasRecord)return a.hasRecord?-1:1;
  return String(a.student.full_name||'').localeCompare(String(b.student.full_name||''));
 });

 const filtered=rows.filter(x=>{
  if(statusFilter==='has_record'&&!x.hasRecord)return false;
  if(['paid','part_payment','unpaid'].includes(statusFilter)&&x.status!==statusFilter)return false;
  if(query){
   const hay=[x.student.full_name,x.student.student_code,classById.get(x.student.class_id)?.name,x.record?.academic_year,x.record?.term,x.record?.note].filter(Boolean).join(' ').toLowerCase();
   if(!hay.includes(query))return false;
  }
  return true;
 });

 $('feePaidCount').textContent=String(rows.filter(x=>x.status==='paid').length);
 $('feePartCount').textContent=String(rows.filter(x=>x.status==='part_payment').length);
 $('feeUnpaidCount').textContent=String(rows.filter(x=>x.status==='unpaid').length);
 $('feeCollected').textContent=money(matchingRecords.reduce((sum,r)=>sum+(Number(r.amount_paid)||0),0));
 const scopeLabel=(year==='all'?'All years':year)+' · '+(term==='all'?'All terms':term);
 $('feeRecordCount').textContent=matchingRecords.length+' fee '+(matchingRecords.length===1?'record':'records')+' · '+scopeLabel;

 const notice=$('feeAutoFilterNotice');
 if(notice){
  if(feeRecords.length>0&&matchingRecords.length===0){
   const periods=[...new Set(feeRecords.map(r=>(r.academic_year||'')+' · '+(r.term||'')))].slice(0,3).join(', ');
   notice.className='message';
   notice.innerHTML='No fee records match <strong>'+esc(scopeLabel)+'</strong>, but '+feeRecords.length+' saved fee '+(feeRecords.length===1?'record exists':'records exist')+' in '+esc(periods)+'. <button type="button" class="secondary btn-sm" data-fee-show-all style="margin-left:8px">Show all fee records</button>';
   notice.classList.remove('hidden');
  }else if(feeRecords.length>0){
   notice.className='message';
   notice.textContent='Showing '+matchingRecords.length+' saved fee '+(matchingRecords.length===1?'record':'records')+' across '+scopeLabel+' (out of '+feeRecords.length+' total in your school). Records with saved fees appear first.';
   notice.classList.remove('hidden');
  }else{
   notice.classList.add('hidden');
   notice.textContent='';
  }
 }

 const fallbackYear=year!=='all'?year:(feeRecords[0]?.academic_year||currentAcademicYear());
 const fallbackTerm=term!=='all'?term:'First Term';
 $('feeList').innerHTML=filtered.map(x=>{
  const clsName=classById.get(x.student.class_id)?.name||'Class unavailable';
  const periodTag=x.record?(x.record.academic_year+' · '+x.record.term):'No fee record for current filter';
  const editYear=x.record?.academic_year||fallbackYear;
  const editTerm=x.record?.term||fallbackTerm;
  const statusLabel=x.status==='part_payment'?'Part payment':x.status==='paid'?'Paid':'Unpaid';
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(x.student.full_name)+'</strong> <small class="muted">· '+esc(periodTag)+'</small><br><small>'+esc(x.student.student_code||'No student ID')+' · '+esc(clsName)+'</small><br><small>Due: '+(x.record?esc(money(x.due)):'Not set')+' · Paid: '+esc(money(x.paid))+' · Balance: '+(x.record?esc(money(x.balance)):'Not set')+'</small><br><span class="status">'+esc(statusLabel)+'</span>'+(x.record?.note?'<br><small>Note: '+esc(x.record.note)+'</small>':'')+'</div><button type="button" class="secondary" data-fee-edit="'+esc(x.student.id)+'" data-fee-year="'+esc(editYear)+'" data-fee-term="'+esc(editTerm)+'" data-fee-due="'+(x.record?esc(String(x.due)):'')+'" data-fee-paid="'+esc(String(x.paid))+'" data-fee-note="'+esc(x.record?.note||'')+'">Record / update</button></div>';
 }).join('')||'<p class="muted">No students or fee records match this filter.</p>';
 analyticsCentre.renderModuleStrips('fees',{filteredRows:matchingRecords});
}

$('feeAutoFilterNotice')?.addEventListener('click',e=>{
 if(!e.target.closest('[data-fee-show-all]'))return;
 if($('feeFilterYear'))$('feeFilterYear').value='all';
 if($('feeFilterTerm'))$('feeFilterTerm').value='all';
 if($('feeFilterStatus'))$('feeFilterStatus').value='all';
 renderFees();
});
$('feeFilterYear')?.addEventListener('change',renderFees);
['feeFilterTerm','feeFilterStatus'].forEach(id=>$(id)?.addEventListener('change',renderFees));
$('feeSearch')?.addEventListener('input',renderFees);
$('feeList')?.addEventListener('click',e=>{
 const b=e.target.closest('button[data-fee-edit]');if(!b)return;
 $('feeStudent').value=b.dataset.feeEdit;
 $('feeAcademicYear').value=b.dataset.feeYear||currentAcademicYear();
 $('feeTerm').value=['First Term','Second Term','Third Term'].includes(b.dataset.feeTerm)?b.dataset.feeTerm:'First Term';
 $('feeAmountDue').value=b.dataset.feeDue||'';
 $('feeAmountPaid').value='0';
 $('feePaymentMethod').value='bank_transfer';
 $('feePaymentReference').value='';
 $('feeNote').value=b.dataset.feeNote||'';
 $('feeForm').scrollIntoView({behavior:'smooth',block:'start'});
});
$('feeForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(profile?.role!=='admin'){msg('Only the school admin can manage fee records.','error');return}
 const f=e.currentTarget;busy(f,true);
 try{
  const studentId=$('feeStudent').value,year=$('feeAcademicYear').value.trim(),term=$('feeTerm').value;
  const due=Number($('feeAmountDue').value),payment=Number($('feeAmountPaid').value);
  const method=$('feePaymentMethod').value,reference=$('feePaymentReference').value.trim()||null,note=$('feeNote').value.trim()||null;
  if(!studentId||!year||!Number.isFinite(due)||due<=0||!Number.isFinite(payment)||payment<0)throw new Error('Enter a valid student, academic year, total fee due, and new payment amount.');
  const {error}=await db.rpc('schoolflow_save_fee_record',{p_student_id:studentId,p_academic_year:year,p_term:term,p_amount_due:due,p_amount_paid_now:payment,p_payment_method:method,p_reference:reference,p_note:note});
  if(error){
   if(error.code==='42883'||error.code==='PGRST202'||/schoolflow_save_fee_record/i.test(error.message||'')){
    throw new Error('The atomic fee-record database function (schoolflow_save_fee_record) is not yet deployed on this Supabase project. Apply migration 20261201100000_schoolflow_atomic_fee_record_and_payment.sql first.');
   }
   throw error;
  }
  $('feeAmountPaid').value='0';$('feePaymentReference').value='';
  analyticsCentre.invalidate(['fees','finance']);
  await loadFeeRecords();
  if($('feeFilterYear')&&[...$('feeFilterYear').options].some(o=>o.value===year))$('feeFilterYear').value=year;
  if($('feeFilterTerm'))$('feeFilterTerm').value=term;
  renderFees();
  msg(payment>0?'Fee record and payment receipt saved.':'Fee record saved.','success');
  if(typeof loadFinanceFees==='function')loadFinanceFees().catch(()=>{});
  loadOverviewAnalytics().catch(()=>{});
 }catch(err){msg(err.message||'Could not save fee record and payment.','error')}
 finally{busy(f,false)}
});
function renderIntake(){const assignedClass=classes.find(c=>c.teacher_id===user?.id);const rows=students.filter(s=>assignedClass&&s.class_id===assignedClass.id&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));$('intakeCount').textContent=rows.length+' students';$('intakeList').innerHTML=rows.map(s=>'<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Student ID pending')+' · '+esc(assignedClass.name)+'</small><br><small>Added '+esc(s.created_at?s.created_at.slice(0,10):'date unavailable')+'</small></div><button type="button" class="secondary" data-intake-student="'+esc(s.id)+'">View profile</button></div>').join('')||'<p class="muted">No students are currently assigned to your class.</p>'}
$('intakeList').addEventListener('click',async e=>{const b=e.target.closest('button[data-intake-student]');if(b)await openStudentProfile(b.dataset.intakeStudent)});
function renderClasses(){
 const teachers=staff.filter(p=>p.role==='teacher');
 $('classesList').innerHTML=classes.map(c=>{
  const assigned=staff.find(p=>p.id===c.teacher_id);
  const options='<option value="">Unassigned</option>'+teachers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===c.teacher_id?'selected':'')+'>'+esc(p.full_name)+'</option>').join('');
  return '<div class="item"><div style="flex:1;min-width:220px"><strong>'+esc(c.name)+'</strong><br><small>'+students.filter(s=>s.class_id===c.id&&s.active).length+' active students · '+esc(assigned?.full_name||'Teacher unassigned')+'</small></div><div class="row" style="flex:1;min-width:220px;gap:8px;align-items:end"><div class="field" style="flex:1;margin:0"><label for="teacher-'+esc(c.id)+'">Assigned teacher</label><select id="teacher-'+esc(c.id)+'" data-class-teacher="'+esc(c.id)+'">'+options+'</select></div><button type="button" class="secondary" data-assign-class-teacher="'+esc(c.id)+'">Save assignment</button></div><span class="status">Active</span></div>';
 }).join('')||'<p class="muted">No classes created yet.</p>';
 analyticsCentre.renderModuleStrips('classes');
}

$('classesList').addEventListener('click',async e=>{
 const b=e.target.closest('button[data-assign-class-teacher]');if(!b)return;
 const classId=b.dataset.assignClassTeacher;
 const select=[...$('classesList').querySelectorAll('select[data-class-teacher]')].find(x=>x.dataset.classTeacher===classId);
 if(!select)return;
 if(!['admin','head_teacher'].includes(profile?.role)){msg('Only school leadership can assign class teachers.','error');return}
 const targetClass=classes.find(c=>c.id===classId);
 if(!targetClass)return;
 const currentTeacher=staff.find(p=>p.id===targetClass.teacher_id);
 const nextTeacher=staff.find(p=>p.id===select.value);
 const currentName=currentTeacher?.full_name||'Unassigned';
 const nextName=nextTeacher?.full_name||'Unassigned';
 if((targetClass.teacher_id||'')===(select.value||'')){msg('No change to confirm.','info');return}
 const action=targetClass.teacher_id?'change the teacher for':'assign a teacher to';
 if(!confirm('Confirm teacher assignment?\n\nClass: '+targetClass.name+'\nCurrent teacher: '+currentName+'\nNew teacher: '+nextName+'\n\nDo you want to '+action+' this class?')){select.value=targetClass.teacher_id||'';return}
 b.disabled=true;
 try{
  const {error}=await db.from('classes').update({teacher_id:select.value||null}).eq('id',classId).eq('school_id',profile.school_id);
  if(error)throw error;
  await loadClasses();renderClasses();msg('Teacher assignment saved.','success');
 }catch(err){msg(err.message||'Could not save the teacher assignment.','error')}
 finally{b.disabled=false}
});
$('staffList').addEventListener('click',async e=>{
 const b=e.target.closest('button[data-remove-teacher]');if(!b)return;
 const teacher=staff.find(p=>p.id===b.dataset.removeTeacher);
 if(!teacher)return;
 if(profile?.role!=='admin'){msg('Only the school administrator can remove a teacher.','error');return}
 if(!confirm('Remove '+teacher.full_name+' from this school? They will lose staff access, their classes will become unassigned, and historical records will be retained.'))return;
 b.disabled=true;
 try{
  const {error}=await db.rpc('schoolflow_remove_teacher',{p_teacher_id:teacher.id});
  if(error)throw error;
  await loadStaff();await loadClasses();renderStaff();renderClasses();
  msg(teacher.full_name+' has been removed from the school. Historical records were retained.','success');
 }catch(err){msg(err.message||'Could not remove this teacher.','error')}
 finally{b.disabled=false}
});

function renderStudentDirectory(){
 const q=$('studentSearch').value.trim().toLowerCase(),classId=$('directoryClass').value;
 const statusEl=$('directoryStatus');
 let status=statusEl.value;
 const activeCount=students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted').length;
 const pendingCount=students.filter(s=>(s.admission_status||'admitted')==='pending').length;
 const archivedCount=students.filter(s=>(s.admission_status||'admitted')!=='pending'&&(s.active===false||(s.admission_status||'admitted')==='rejected')).length;
 if(status==='active'&&!q&&!classId&&activeCount===0&&students.length>0){
  status='all';
  statusEl.value='all';
 }
 const guardiansByStudent=new Map();
 for(const g of guardians){
  if(!guardiansByStudent.has(g.student_id))guardiansByStudent.set(g.student_id,[]);
  guardiansByStudent.get(g.student_id).push(g);
 }
 const rows=students.filter(s=>{
  const adm=s.admission_status||'admitted';
  if(classId&&s.class_id!==classId)return false;
  if(status==='active'&&!(s.active!==false&&adm==='admitted'))return false;
  if(status==='pending'&&adm!=='pending')return false;
  if(status==='inactive'&&!(adm!=='pending'&&(s.active===false||adm==='rejected')))return false;
  if(q){
   const gs=guardiansByStudent.get(s.id)||[];
   const hay=[s.full_name,s.student_code,...gs.flatMap(g=>[g.guardian_name,g.guardian_phone,g.guardian_email])].filter(Boolean).join(' ').toLowerCase();
   if(!hay.includes(q))return false;
  }
  return true;
 });
 $('studentCount').textContent=rows.length===students.length?(rows.length+' students'):(rows.length+' of '+students.length+' students');
 const notice=$('studentDirectoryNotice');
 if(notice){
  if(students.length>0&&(pendingCount>0||archivedCount>0||rows.length<students.length)){
   const parts=[];
   if(activeCount)parts.push(activeCount+' active');
   if(pendingCount)parts.push(pendingCount+' pending admission');
   if(archivedCount)parts.push(archivedCount+' archived/rejected');
   notice.textContent='School total: '+students.length+' students ('+parts.join(' · ')+').'+(status!=='all'&&rows.length<students.length?' Switch Enrollment status to "All students" to view every record.':'');
   notice.classList.remove('hidden');
  }else{
   notice.classList.add('hidden');
   notice.textContent='';
  }
 }
 const canManage=profile?.role==='admin';
 $('studentDirectory').innerHTML=rows.map(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  const adm=s.admission_status||'admitted';
  const gs=guardiansByStudent.get(s.id)||[];
  const guardianSummary=gs.length
   ?gs.map(g=>esc(g.guardian_name||'Guardian')+(g.guardian_phone?' · '+esc(g.guardian_phone):'')+(g.guardian_email?' · '+esc(g.guardian_email):'')+(g.guardian_user_id?' (Linked)':'')).join(' / ')
   :'No guardian record attached';
  return '<div class="item" data-student-row="'+esc(s.id)+'"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'No admission number')+' · '+esc(cl?.name||'Class unavailable')+'</small><br><small>Guardian: '+guardianSummary+'</small><br><small>'+(adm==='pending'?'Pending admission':adm==='rejected'?'Admission rejected':s.active?'Active enrollment':'Archived')+(s.created_at?' · Added '+esc(s.created_at.slice(0,10)):'')+'</small></div><div class="row" style="flex-wrap:wrap;justify-content:flex-end"><button type="button" class="secondary" data-student-action="view" data-student-id="'+esc(s.id)+'">View profile</button>'+(canManage?'<button type="button" class="secondary" data-student-action="edit" data-student-id="'+esc(s.id)+'">Edit</button><button type="button" class="secondary" data-student-action="toggle" data-student-id="'+esc(s.id)+'">'+(s.active?'Archive':'Restore')+'</button>':'')+'</div></div>';
 }).join('')||'<p class="muted">No students match these filters.</p>';
}

let resultRecords=[],activeResultId=null,schoolDisplayName='SchoolFlow';
function fillResultStudentOptions(){
 const classId=$('resultClass').value;
 const eligible=students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>a.full_name.localeCompare(b.full_name));
 const options='<option value="">Choose a student</option>'+eligible.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');
 $('resultStudent').innerHTML=options;$('cardStudent').innerHTML=options;
}
async function loadResults(){
 if(!profile)return;
 if(!$('resultYear').value)$('resultYear').value=currentAcademicYear();
 if(!$('cardYear').value)$('cardYear').value=$('resultYear').value;
 const prevClassId=$('resultClass').value;
 $('resultClass').innerHTML='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(prevClassId&&classes.some(c=>c.id===prevClassId))$('resultClass').value=prevClassId;
 else if(classes.length)$('resultClass').value=classes[0].id;
 fillResultStudentOptions();
 const classId=$('resultClass').value,year=$('resultYear').value.trim(),term=$('resultTerm').value;
 if(!classId||!year){resultRecords=[];renderResults();return}
 const {data,error}=await db.from('student_results').select('id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,updated_at').eq('school_id',profile.school_id).eq('class_id',classId).eq('academic_year',year).eq('term',term).order('subject');
 if(error)throw error;resultRecords=data||[];renderResults();
}
function renderResults(){
 const q=$('resultSubject').value.trim().toLowerCase();
 $('resultCount').textContent=resultRecords.length+' subject records';
 $('resultList').innerHTML=resultRecords.map(r=>{const s=students.find(x=>x.id===r.student_id);return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s?.full_name||'Student')+' · '+esc(r.subject)+'</strong><br><small>CA '+esc(r.ca_score)+'/'+esc(r.ca_max)+' · Exam '+esc(r.exam_score)+'/'+esc(r.exam_max)+' · Total '+esc(r.total_score)+'/'+esc(r.total_max)+' · '+esc(r.percentage)+'% · Grade '+esc(r.grade)+'</small>'+(r.remarks?'<br><small>Remark: '+esc(r.remarks)+'</small>':'')+'</div><button class="secondary" type="button" data-result-edit="'+esc(r.id)+'">Edit score</button></div>'}).join('')||'<p class="muted">No scores recorded for this class, year and term yet.</p>';
 analyticsCentre.renderModuleStrips('results',{results:resultRecords});
}
function clearResultForm(){
 activeResultId=null;$('resultForm').reset();$('resultCaScore').value='0';$('resultCaMax').value='20';$('resultExamScore').value='0';$('resultExamMax').value='80';
}
$('resultClass').addEventListener('change',()=>{fillResultStudentOptions();loadResults().catch(e=>msg(e.message||'Unable to load results.','error'))});
['resultYear','resultTerm'].forEach(id=>$(id).addEventListener('change',()=>loadResults().catch(e=>msg(e.message||'Unable to load results.','error'))));
$('resultList').addEventListener('click',e=>{
 const b=e.target.closest('button[data-result-edit]');if(!b)return;
 const r=resultRecords.find(x=>x.id===b.dataset.resultEdit);if(!r)return;
 activeResultId=r.id;$('resultStudent').value=r.student_id;$('resultSubject').value=r.subject;$('resultCaScore').value=r.ca_score;$('resultCaMax').value=r.ca_max;$('resultExamScore').value=r.exam_score;$('resultExamMax').value=r.exam_max;$('resultRemarks').value=r.remarks||'';
 $('resultForm').scrollIntoView({behavior:'smooth',block:'start'});
});
$('clearResultForm').addEventListener('click',clearResultForm);
$('resultForm').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget;busy(form,true);
 try{
  const classId=$('resultClass').value,studentId=$('resultStudent').value,year=$('resultYear').value.trim(),term=$('resultTerm').value,subject=$('resultSubject').value.trim();
  const ca=Number($('resultCaScore').value),caMax=Number($('resultCaMax').value),exam=Number($('resultExamScore').value),examMax=Number($('resultExamMax').value);
  if(!classId||!studentId||!year||!subject)throw new Error('Choose a class and student, and enter the academic year and subject.');
  if(!Number.isFinite(ca)||!Number.isFinite(caMax)||!Number.isFinite(exam)||!Number.isFinite(examMax)||caMax<=0||examMax<=0||ca<0||exam<0||ca>caMax||exam>examMax)throw new Error('Scores must be zero or higher and cannot exceed their maximum values.');
  const payload={school_id:profile.school_id,class_id:classId,student_id:studentId,academic_year:year,term,subject,ca_score:ca,ca_max:caMax,exam_score:exam,exam_max:examMax,remarks:$('resultRemarks').value.trim()||null,entered_by:user.id,updated_at:new Date().toISOString()};
  const {error}=await db.from('student_results').upsert(payload,{onConflict:'student_id,academic_year,term,subject'});if(error)throw error;
  $('cardYear').value=year;analyticsCentre.invalidate(['results']);await loadResults();
  loadOverviewAnalytics().catch(()=>{});
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   const st=students.find(x=>x.id===studentId);
   refreshStudentProfileScoreTrend(studentId,st?.full_name||'Student').catch(()=>{});
  }
  clearResultForm();msg('Subject result saved successfully.','success');
 }catch(err){msg(err.message||'Could not save the result.','error')}finally{busy(form,false)}
});
$('generateCard').addEventListener('click',async()=>{
 try{
  const studentId=$('cardStudent').value,year=$('cardYear').value.trim(),term=$('cardTerm').value;
  if(!studentId||!year)throw new Error('Choose a student and academic year first.');
  const s=students.find(x=>x.id===studentId);if(!s)throw new Error('Student not found in the selected class.');
  const {data,error}=await db.from('student_results').select('subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks').eq('school_id',profile.school_id).eq('student_id',studentId).eq('academic_year',year).eq('term',term).order('subject');
  if(error)throw error;if(!data?.length)throw new Error('No results found for this student, academic year and term.');
  const {data:school}=await db.from('schools').select('name').eq('id',profile.school_id).maybeSingle();schoolDisplayName=school?.name||'SchoolFlow';
  const sum=data.reduce((a,r)=>a+Number(r.percentage||0),0),average=sum/data.length,overall=average>=70?'A':average>=60?'B':average>=50?'C':average>=45?'D':average>=40?'E':'F';
  const cls=classes.find(c=>c.id===s.class_id)?.name||'Class';
  const html='<div class="report-card"><div style="text-align:center;border-bottom:2px solid #292267;padding-bottom:14px;margin-bottom:18px"><h1 style="margin:0;color:#292267">'+esc(schoolDisplayName)+'</h1><h2 style="margin:8px 0 0">STUDENT REPORT CARD</h2><p style="margin:6px 0 0">'+esc(year)+' · '+esc(term)+'</p></div><div class="grid" style="margin-bottom:18px"><div><strong>Student:</strong> '+esc(s.full_name)+'</div><div><strong>Class:</strong> '+esc(cls)+'</div><div><strong>Student ID:</strong> '+esc(s.student_code||'Not assigned')+'</div><div><strong>Subjects recorded:</strong> '+data.length+'</div></div><table class="report-table" style="width:100%;border-collapse:collapse"><thead><tr><th>Subject</th><th>CA</th><th>Exam</th><th>Total</th><th>%</th><th>Grade</th></tr></thead><tbody>'+data.map(r=>'<tr><td>'+esc(r.subject)+'</td><td>'+esc(r.ca_score)+'/'+esc(r.ca_max)+'</td><td>'+esc(r.exam_score)+'/'+esc(r.exam_max)+'</td><td>'+esc(r.total_score)+'/'+esc(r.total_max)+'</td><td>'+esc(r.percentage)+'%</td><td>'+esc(r.grade)+'</td></tr>').join('')+'</tbody></table><div class="report-kpis" style="margin-top:18px"><div class="report-kpi">Average<strong>'+average.toFixed(1)+'%</strong></div><div class="report-kpi">Overall grade<strong>'+overall+'</strong></div></div><h3 style="margin-top:22px">Teacher&#39;s remarks</h3>'+data.filter(r=>r.remarks).map(r=>'<p><strong>'+esc(r.subject)+':</strong> '+esc(r.remarks)+'</p>').join('')+'<div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:48px"><div style="border-top:1px solid #777;padding-top:8px">Class teacher signature</div><div style="border-top:1px solid #777;padding-top:8px">Headteacher signature</div></div><p style="font-size:11px;color:#777;margin-top:22px">Grading scale used: A 70%+, B 60%+, C 50%+, D 45%+, E 40%+, F below 40%.</p></div>';
  $('reportCardPreview').innerHTML=html;$('printReportCard').classList.remove('hidden');$('printReportCard').dataset.html=html;$('reportCardPreview').scrollIntoView({behavior:'smooth',block:'start'});
 }catch(err){msg(err.message||'Could not generate report card.','error')}
});
$('printReportCard').addEventListener('click',()=>{
 const html=$('printReportCard').dataset.html;if(!html){msg('Generate a report card first.','error');return}
 const w=window.open('','_blank');if(!w){msg('Allow pop-ups to print the report card.','error');return}
 w.document.write('<!doctype html><html><head><title>Student Report Card</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Arial,sans-serif;color:#222;padding:24px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.report-table th,.report-table td{border:1px solid #ddd;padding:8px;text-align:left;font-size:12px}.report-kpis{display:flex;gap:14px}.report-kpi{border:1px solid #ddd;padding:12px;flex:1}.report-kpi strong{display:block;font-size:22px;margin-top:5px}@media print{body{padding:0}}</style></head><body>'+html+'</body></html>');w.document.close();w.focus();setTimeout(()=>w.print(),300);
});

function renderStaff(){
 const activeStaff=staff.filter(p=>['admin','head_teacher','teacher'].includes(p.role));
 $('staffList').innerHTML=activeStaff.map(p=>'<div class="item"><div style="flex:1"><strong>'+esc(p.full_name)+'</strong><br><small>'+esc(p.role.replace('_',' '))+'</small></div>'+(profile?.role==='admin'&&p.role==='teacher'?'<button type="button" class="danger" data-remove-teacher="'+esc(p.id)+'">Remove from school</button>':'')+'</div>').join('')||'<p class="muted">No staff profiles found.</p>';
 analyticsCentre.renderModuleStrips('staff');
}
function csvCell(v){const s=String(v??'');const safe=/^[=+\-@\t\r]/.test(s)?"'"+s:s;return '"'+safe.replace(/"/g,'""')+'"'}
function downloadCsv(filename,headers,rows){const csv='\uFEFF'+[headers.map(csvCell).join(','),...rows.map(r=>r.map(csvCell).join(','))].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url)}
function slugifyFilename(v){return String(v||'report').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'report'}
let currentRegisterSession=null,markRecordIds=new Map(),staffAttendanceChannel=null,profileAttendanceChannel=null,registerLoadSeq=0;
const pendingStudentMarks=new Set();

function getRegisterStudents(classId=$('registerClass')?.value||''){
 if(!classId)return [];
 return students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted');
}
function teardownStaffAttendanceRealtime(){
 if(staffAttendanceChannel){db.removeChannel(staffAttendanceChannel);staffAttendanceChannel=null}
}
function teardownProfileAttendanceRealtime(){
 if(profileAttendanceChannel){db.removeChannel(profileAttendanceChannel);profileAttendanceChannel=null}
}
function teardownAllAttendanceRealtime(){
 teardownStaffAttendanceRealtime();
 teardownProfileAttendanceRealtime();
}
function renderRegister(){
 $('registerList').innerHTML='';
 const classId=$('registerClass').value;
 const list=getRegisterStudents(classId);
 let presentCount=0,lateCount=0,absentCount=0,markedCount=0;
 list.forEach(s=>{
  const status=marks[s.id]||'unmarked';
  if(status==='present'){presentCount++;markedCount++;}
  else if(status==='late'){lateCount++;markedCount++;}
  else if(status==='absent'){absentCount++;markedCount++;}
  const isSaving=pendingStudentMarks.has(s.id);
  const row=document.createElement('div');
  row.className='attendance';
  row.innerHTML='<div><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Student record')+'</small></div><div class="choices">'+['present','late','absent'].map(v=>'<button type="button" data-student="'+esc(s.id)+'" data-status="'+v+'" class="'+(status===v?'selected':'')+'"'+(isSaving?' disabled':'')+'>'+v[0].toUpperCase()+v.slice(1)+'</button>').join('')+(status!=='unmarked'?'<button type="button" class="choice-clear" data-clear-student="'+esc(s.id)+'" title="Clear attendance mark"'+(isSaving?' disabled':'')+'>Clear</button>':'')+'</div>';
  $('registerList').appendChild(row);
 });
 const sessionTag=currentRegisterSession?.status?' · Register '+currentRegisterSession.status:'';
 $('registerSummary').textContent=list.length?(list.length+' students · '+presentCount+' present · '+lateCount+' late · '+absentCount+' absent'+sessionTag):'No students in this class yet.';
 $('submitRegister').disabled=!classId||!list.length;
 $('exportRegisterCsv').disabled=!classId||!list.length;
 if($('clearRegisterBtn'))$('clearRegisterBtn').disabled=!classId||(!currentRegisterSession?.id&&markedCount===0);
 analyticsCentre.renderModuleStrips('attendance',{classId,marks,list,session:currentRegisterSession,sessions:overviewState.sessions,records:overviewState.records});
}
$('exportRegisterCsv').addEventListener('click',()=>{const classId=$('registerClass').value;const list=getRegisterStudents(classId);if(!classId||!list.length){msg('Choose a class with students before exporting attendance.','error');return}const cl=classes.find(c=>c.id===classId);const date=$('registerDate').value||today();const className=cl?.name||'Class';const rows=list.map(s=>{const raw=marks[s.id]||'unmarked';const status=raw[0].toUpperCase()+raw.slice(1);return [date,className,s.full_name,s.student_code||'',status]});downloadCsv('attendance-'+slugifyFilename(className)+'-'+date+'.csv',['Date','Class','Student Name','Admission Number','Status'],rows);msg('Attendance CSV exported.','success')});

let voiceDraft=null;
function activeRegisterStudents(){return getRegisterStudents()}
function voiceMessage(text){$('voiceStatus').textContent=text}
function normalizeVoiceText(value){return ' '+String(value||'').toLowerCase().replace(/[^a-z0-9\s'-]/g,' ').replace(/\s+/g,' ').trim()+' '}
function interpretVoiceAttendance(raw){
 const list=activeRegisterStudents();if(!list.length)throw new Error('Choose a class with active students first.');
 const text=normalizeVoiceText(raw).trim();if(!text)throw new Error('Say an attendance instruction first.');
 const draft={};let defaultStatus=null;
 if(/\b(everyone|everybody|all students|all of them|the whole class)\b/.test(text)){
  if(/\b(absent|away)\b/.test(text)&&!/\bpresent\b/.test(text))defaultStatus='absent';
  else if(/\bpresent\b/.test(text))defaultStatus='present';
 }
 if(defaultStatus)list.forEach(s=>draft[s.id]=defaultStatus);
 const statusWords=['present','late','absent'];
 const exceptionMatch=/\b(except|excluding|but not)\b/.exec(text);
 const targetText=exceptionMatch?text.slice(exceptionMatch.index+exceptionMatch[0].length):text;
 const parts=targetText.split(/\b(present|late|absent)\b/g);let namesBeforeStatus='';
 for(const partRaw of parts){
  const part=partRaw.trim();
  if(statusWords.includes(part)){
   const chunk=normalizeVoiceText(namesBeforeStatus);
   list.forEach(s=>{const name=normalizeVoiceText(s.full_name).trim();if(name&&chunk.includes(' '+name+' '))draft[s.id]=part});
   namesBeforeStatus='';
  }else namesBeforeStatus+=' '+part;
 }
 const matched=Object.keys(draft).length;
 if(!matched)throw new Error('I could not match a student or clear status. Try “Mark everyone present except [full name] absent and [full name] late.”');
 const listLines=list.filter(s=>Object.prototype.hasOwnProperty.call(draft,s.id)).map(s=>s.full_name+': '+draft[s.id]);
 $('voicePreview').textContent='Review '+matched+' student status(es): '+listLines.join(' · ')+(matched<list.length?' · '+(list.length-matched)+' student(s) not changed':'');
 return {draft,matched,total:list.length,defaultStatus};
}
function showVoicePreview(){
 try{const result=interpretVoiceAttendance($('voiceTranscript').value);voiceDraft=result.draft;$('applyVoiceAttendance').disabled=false;voiceMessage('Instruction interpreted. Review the preview, then apply it to the register.')}
 catch(err){voiceDraft=null;$('applyVoiceAttendance').disabled=true;$('voicePreview').textContent=err.message;voiceMessage('Could not interpret that instruction. Edit the text or try recording again.')}
}
$('previewVoiceAttendance').addEventListener('click',showVoicePreview);
$('applyVoiceAttendance').addEventListener('click',async()=>{if(!voiceDraft)return;const draftToApply={...voiceDraft};$('applyVoiceAttendance').disabled=true;try{await saveBulkAttendanceMarks(draftToApply,{submit:false});voiceMessage('Voice statuses applied and saved to Supabase. Review every student, then tap Submit attendance when ready.');}catch(err){voiceMessage(err.message||'Could not save voice statuses.');$('applyVoiceAttendance').disabled=false;}});
const attendanceVoiceRecorder=createAudioRecorder({
 context:'attendance',
 onStateChange(state){
  if(state==='recording'){
   $('startVoiceAttendance').disabled=true;
   $('startVoiceAttendance').classList.add('mic-recording');
   $('stopVoiceAttendance').disabled=false;
   voiceDraft=null;
   $('applyVoiceAttendance').disabled=true;
   voiceMessage('Recording… speak your roll-call instruction, then tap Stop & transcribe.');
  }else if(state==='transcribing'){
   $('startVoiceAttendance').disabled=true;
   $('startVoiceAttendance').classList.remove('mic-recording');
   $('stopVoiceAttendance').disabled=true;
   voiceMessage('Transcribing audio with Gemini…');
  }else{
   $('startVoiceAttendance').disabled=false;
   $('startVoiceAttendance').classList.remove('mic-recording');
   $('stopVoiceAttendance').disabled=true;
  }
 },
 onTranscript(transcript){
  $('voiceTranscript').value=transcript;
  showVoicePreview();
 },
 onError(err){
  voiceMessage((err?.message||'Could not transcribe audio.')+' You can edit the text below or continue with manual marking.');
 }
});
$('startVoiceAttendance').addEventListener('click',async()=>{
 if(!$('registerClass').value){voiceMessage('Choose your class before starting voice attendance.');return}
 $('voiceTranscript').value='';
 $('voicePreview').textContent='';
 try{await attendanceVoiceRecorder.start()}catch(err){voiceMessage(err.message||'Could not start the microphone.')}
});
$('stopVoiceAttendance').addEventListener('click',()=>attendanceVoiceRecorder.stop());
async function ensureAttendanceSession(classId,date,targetStatus=null){
 if(!profile?.school_id||!user?.id)throw new Error('Your staff session is not ready. Please sign in again.');
 if(!classId||!date)throw new Error('Choose both a class and attendance date first.');
 let session=currentRegisterSession&&currentRegisterSession.class_id===classId&&currentRegisterSession.attendance_date===date?currentRegisterSession:null;
 if(!session){
  const {data:existing,error:findErr}=await db.from('attendance_sessions').select('id,class_id,attendance_date,status').eq('school_id',profile.school_id).eq('class_id',classId).eq('attendance_date',date).maybeSingle();
  if(findErr)throw findErr;
  session=existing||null;
 }
 if(session){
  if(targetStatus==='submitted'){
   const {data:updated,error:updErr}=await db.from('attendance_sessions').update({marked_by:user.id,status:'submitted',submitted_at:new Date().toISOString()}).eq('id',session.id).select('id,class_id,attendance_date,status').single();
   if(updErr)throw updErr;
   session=updated;
  }
  currentRegisterSession=session;
  return session;
 }
 const initialStatus=targetStatus||'draft';
 const payload={school_id:profile.school_id,class_id:classId,attendance_date:date,marked_by:user.id,status:initialStatus,...(initialStatus==='submitted'?{submitted_at:new Date().toISOString()}:{})};
 let {data:created,error:insErr}=await db.from('attendance_sessions').insert(payload).select('id,class_id,attendance_date,status').single();
 if(insErr&&insErr.code==='23514'&&initialStatus!=='submitted'){
  const retry=await db.from('attendance_sessions').insert({school_id:profile.school_id,class_id:classId,attendance_date:date,marked_by:user.id,status:'submitted',submitted_at:new Date().toISOString()}).select('id,class_id,attendance_date,status').single();
  created=retry.data;insErr=retry.error;
 }
 if(insErr&&insErr.code==='23505'){
  const existing=await db.from('attendance_sessions').select('id,class_id,attendance_date,status').eq('school_id',profile.school_id).eq('class_id',classId).eq('attendance_date',date).single();
  if(existing.error)throw existing.error;
  created=existing.data;insErr=null;
 }
 if(insErr)throw insErr;
 currentRegisterSession=created;
 subscribeStaffAttendanceRealtime();
 return created;
}

function subscribeStaffAttendanceRealtime(){
 teardownStaffAttendanceRealtime();
 if(!profile?.school_id)return;
 const classId=$('registerClass')?.value||'';
 const date=$('registerDate')?.value||'';
 const sessionId=currentRegisterSession?.id||null;
 const channelName='staff-attendance-'+profile.school_id+'-'+(classId||'all')+'-'+(sessionId||'nosess');
 let ch=db.channel(channelName).on(
  'postgres_changes',
  {event:'*',schema:'public',table:'attendance_sessions',filter:'school_id=eq.'+profile.school_id},
  payload=>{
   const row=payload.new&&Object.keys(payload.new).length?payload.new:payload.old;
   const sameRegister=row&&row.class_id===classId&&row.attendance_date===date;
   const sameSessionId=sessionId&&row&&row.id===sessionId;
   if(sameRegister||sameSessionId||payload.eventType==='DELETE'){
    loadRegister({silent:true}).then(()=>renderRegister()).catch(()=>{});
   }
   if(activeTab==='reports')loadReports().catch(()=>{});
   if(activeTab==='overview')loadOverviewAnalytics().catch(()=>{});
   analyticsCentre.invalidate(['attendance']);
  }
 );
 if(sessionId){
  ch=ch.on(
   'postgres_changes',
   {event:'*',schema:'public',table:'attendance_records',filter:'session_id=eq.'+sessionId},
   payload=>{
    if(payload.eventType==='INSERT'||payload.eventType==='UPDATE'){
     const rec=payload.new;
     if(!rec?.student_id)return;
     if(rec.id)markRecordIds.set(rec.id,rec.student_id);
     if(!pendingStudentMarks.has(rec.student_id)){
      marks[rec.student_id]=rec.status;
      renderRegister();
      if(activeTab==='overview')loadOverviewAnalytics().catch(()=>{});
     }
    }else if(payload.eventType==='DELETE'){
     const old=payload.old||{};
     const sid=old.student_id||(old.id?markRecordIds.get(old.id):null);
     if(old.id)markRecordIds.delete(old.id);
     if(sid){
      if(!pendingStudentMarks.has(sid)){
       delete marks[sid];
       renderRegister();
       if(activeTab==='overview')loadOverviewAnalytics().catch(()=>{});
      }
     }else{
      loadRegister({silent:true}).then(()=>renderRegister()).catch(()=>{});
     }
    }
    if(activeTab==='reports')loadReports().catch(()=>{});
    analyticsCentre.invalidate(['attendance']);
   }
  );
 }
 staffAttendanceChannel=ch.subscribe();
}

function renderAttendanceHistory(){
 const box=$('attendanceHistory');if(!box)return;
 const classFilter=$('attendanceHistoryClass')?.value||'';
 const dateFilter=$('attendanceHistoryDate')?.value||'';
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const rows=attendanceHistorySessions.filter(s=>{
  if(classFilter&&s.class_id!==classFilter)return false;
  if(dateFilter&&String(s.attendance_date||'').slice(0,10)!==dateFilter)return false;
  return true;
 });
 const openClass=$('registerClass')?.value||'';
 const openDate=$('registerDate')?.value||'';
 if(!rows.length){
  box.innerHTML=attendanceHistorySessions.length
   ?'<p class="muted">No attendance sessions match this class or date filter. Click <strong>Show all</strong> to see all '+attendanceHistorySessions.length+' saved registers.</p>'
   :'<p class="muted">No previous attendance sessions have been recorded in this school yet.</p>';
  return;
 }
 box.innerHTML=rows.map(s=>{
  const clsName=classById.get(s.class_id)||'Class unavailable';
  const dateStr=String(s.attendance_date||'').slice(0,10);
  const counts=attendanceHistoryCounts.get(s.id)||{total:0,present:0,late:0,absent:0};
  const isOpen=openClass===s.class_id&&openDate===dateStr;
  const statusLabel=s.status==='submitted'?'Submitted':'Draft';
  const countLine=counts.total
   ?(counts.total+' marked · '+counts.present+' present · '+counts.late+' late · '+counts.absent+' absent')
   :'0 students marked yet';
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(dateStr)+' · '+esc(clsName)+'</strong>'+(isOpen?' <small class="muted">(currently open)</small>':'')+'<br><small>'+esc(countLine)+'</small><br><span class="status">'+esc(statusLabel)+'</span></div><button type="button" class="'+(isOpen?'':'secondary ')+'btn-sm" data-att-history-class="'+esc(s.class_id)+'" data-att-history-date="'+esc(dateStr)+'">'+(isOpen?'Reload register':'Open register')+'</button></div>';
 }).join('');
}

async function loadAttendanceHistory(){
 const box=$('attendanceHistory');if(!box||!profile?.school_id)return;
 const isTeacher=profile.role==='teacher';
 const teacherClassId=isTeacher?(classes.find(c=>c.teacher_id===user?.id)?.id||''):'';
 const {rows}=await fetchAllRows(()=>{
  let q=db.from('attendance_sessions').select('id,class_id,attendance_date,status,submitted_at,created_at').eq('school_id',profile.school_id).order('attendance_date',{ascending:false}).order('id',{ascending:false});
  if(isTeacher&&teacherClassId)q=q.eq('class_id',teacherClassId);
  return q;
 });
 attendanceHistorySessions=rows||[];
 const nextCounts=new Map();
 const ids=attendanceHistorySessions.map(s=>s.id);
 if(ids.length){
  const recRes=await fetchByChunkedIn(db,'attendance_records','session_id,status','session_id',ids);
  for(const r of (recRes.rows||[])){
   let bucket=nextCounts.get(r.session_id);
   if(!bucket){bucket={total:0,present:0,late:0,absent:0};nextCounts.set(r.session_id,bucket);}
   bucket.total++;
   if(r.status==='present')bucket.present++;
   else if(r.status==='late')bucket.late++;
   else if(r.status==='absent')bucket.absent++;
  }
 }
 attendanceHistoryCounts=nextCounts;
 renderAttendanceHistory();
}

$('attendanceHistoryClass')?.addEventListener('change',renderAttendanceHistory);
$('attendanceHistoryDate')?.addEventListener('change',renderAttendanceHistory);
$('attendanceHistoryReset')?.addEventListener('click',()=>{
 if($('attendanceHistoryClass'))$('attendanceHistoryClass').value='';
 if($('attendanceHistoryDate'))$('attendanceHistoryDate').value='';
 renderAttendanceHistory();
});
$('attendanceHistory')?.addEventListener('click',async e=>{
 const b=e.target.closest('[data-att-history-date]');if(!b)return;
 const targetClass=b.dataset.attHistoryClass||'';
 const targetDate=b.dataset.attHistoryDate||'';
 if(targetClass&&!$('registerClass').disabled)$('registerClass').value=targetClass;
 if(targetDate)$('registerDate').value=targetDate;
 marks={};currentRegisterSession=null;
 try{
  await loadRegister({refreshHistory:false});
  renderRegister();
  renderAttendanceHistory();
  $('registerList')?.scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(err){msg(err.message||'Could not load that attendance session.','error')}
});

async function loadRegister({silent=false,refreshHistory=true}={}){
 const seq=++registerLoadSeq;
 const classId=$('registerClass').value;
 const date=$('registerDate').value;
 if(refreshHistory)await loadAttendanceHistory();
 if(!classId||!date){
  currentRegisterSession=null;marks={};markRecordIds.clear();
  subscribeStaffAttendanceRealtime();
  renderAttendanceHistory();
  return;
 }
 const {data:session,error}=await db.from('attendance_sessions').select('id,class_id,attendance_date,status').eq('school_id',profile.school_id).eq('class_id',classId).eq('attendance_date',date).maybeSingle();
 if(error)throw error;
 if(seq!==registerLoadSeq)return;
 currentRegisterSession=session||null;
 marks={};markRecordIds.clear();
 if(session){
  const {data,error:e}=await db.from('attendance_records').select('id,student_id,status').eq('session_id',session.id);
  if(e)throw e;
  if(seq!==registerLoadSeq)return;
  (data||[]).forEach(r=>{marks[r.student_id]=r.status;if(r.id)markRecordIds.set(r.id,r.student_id);});
 }
 subscribeStaffAttendanceRealtime();
 renderAttendanceHistory();
 if(silent&&activeTab==='overview')renderWorkspaceOverview();
}

async function saveSingleAttendanceMark(studentId,status){
 const classId=$('registerClass').value,date=$('registerDate').value;
 if(!classId||!date)return;
 const prev=marks[studentId];
 marks[studentId]=status;
 pendingStudentMarks.add(studentId);
 renderRegister();
 try{
  const session=await ensureAttendanceSession(classId,date);
  const {data,error}=await db.from('attendance_records').upsert({session_id:session.id,student_id:studentId,status,marked_by:user.id,marked_at:new Date().toISOString()},{onConflict:'session_id,student_id'}).select('id,student_id,status').single();
  if(error)throw error;
  if(data?.id)markRecordIds.set(data.id,data.student_id);
  analyticsCentre.invalidate(['attendance']);
  loadAttendanceHistory().catch(()=>{});
  if(activeTab==='overview')renderWorkspaceOverview();
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(studentId).catch(()=>{});
  }
 }catch(err){
  if(prev===undefined)delete marks[studentId];
  else marks[studentId]=prev;
  msg(err.message||'Could not save attendance mark.','error');
 }finally{
  pendingStudentMarks.delete(studentId);
  renderRegister();
 }
}

async function clearSingleAttendanceMark(studentId){
 const prev=marks[studentId];
 if(prev===undefined)return;
 delete marks[studentId];
 pendingStudentMarks.add(studentId);
 renderRegister();
 try{
  if(currentRegisterSession?.id){
   const {error}=await db.from('attendance_records').delete().eq('session_id',currentRegisterSession.id).eq('student_id',studentId);
   if(error)throw error;
  }
  for(const [recId,sid] of markRecordIds.entries()){if(sid===studentId)markRecordIds.delete(recId);}
  analyticsCentre.invalidate(['attendance']);
  loadAttendanceHistory().catch(()=>{});
  if(activeTab==='overview')renderWorkspaceOverview();
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(studentId).catch(()=>{});
  }
 }catch(err){
  marks[studentId]=prev;
  msg(err.message||'Could not clear attendance mark.','error');
 }finally{
  pendingStudentMarks.delete(studentId);
  renderRegister();
 }
}

async function saveBulkAttendanceMarks(updatesMap,{submit=false}={}){
 const classId=$('registerClass').value,date=$('registerDate').value;
 if(!classId||!date)throw new Error('Choose a class and date first.');
 const entries=Object.entries(updatesMap).filter(([,st])=>['present','late','absent'].includes(st));
 if(!entries.length)throw new Error('No attendance marks to save.');
 const prevSnapshot={...marks};
 entries.forEach(([id,st])=>{marks[id]=st;pendingStudentMarks.add(id);});
 renderRegister();
 try{
  const session=await ensureAttendanceSession(classId,date,submit?'submitted':null);
  const nowIso=new Date().toISOString();
  const payload=entries.map(([student_id,status])=>({session_id:session.id,student_id,status,marked_by:user.id,marked_at:nowIso}));
  const {data,error}=await db.from('attendance_records').upsert(payload,{onConflict:'session_id,student_id'}).select('id,student_id,status');
  if(error)throw error;
  (data||[]).forEach(r=>{if(r.id)markRecordIds.set(r.id,r.student_id);});
  analyticsCentre.invalidate(['attendance']);
  loadAttendanceHistory().catch(()=>{});
  if(activeTab==='overview')renderWorkspaceOverview();
  if(activeProfileStudentId&&Object.prototype.hasOwnProperty.call(updatesMap,activeProfileStudentId)&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(activeProfileStudentId).catch(()=>{});
  }
 }catch(err){
  marks=prevSnapshot;
  throw err;
 }finally{
  entries.forEach(([id])=>pendingStudentMarks.delete(id));
  renderRegister();
 }
}

$('registerList').addEventListener('click',e=>{
 const clearBtn=e.target.closest('button[data-clear-student]');
 if(clearBtn){clearSingleAttendanceMark(clearBtn.dataset.clearStudent);return}
 const b=e.target.closest('button[data-student]');
 if(!b)return;
 saveSingleAttendanceMark(b.dataset.student,b.dataset.status);
});
$('registerClass').addEventListener('change',async()=>{try{marks={};currentRegisterSession=null;await loadRegister({refreshHistory:false});renderRegister()}catch(e){msg(e.message||'Unable to load register.','error')}});
$('registerDate').addEventListener('change',async()=>{try{marks={};currentRegisterSession=null;await loadRegister({refreshHistory:false});renderRegister()}catch(e){msg(e.message||'Unable to load register.','error')}});
$('allPresent').addEventListener('click',async()=>{
 const list=getRegisterStudents();if(!list.length)return;
 const b=$('allPresent');b.disabled=true;
 try{
  const updates={};list.forEach(s=>{updates[s.id]='present'});
  await saveBulkAttendanceMarks(updates,{submit:false});
 }catch(e){msg(e.message||'Unable to mark all present.','error')}
 finally{b.disabled=false}
});
$('allAbsent').addEventListener('click',async()=>{
 const list=getRegisterStudents();if(!list.length)return;
 const b=$('allAbsent');b.disabled=true;
 try{
  const updates={};list.forEach(s=>{updates[s.id]='absent'});
  await saveBulkAttendanceMarks(updates,{submit:false});
 }catch(e){msg(e.message||'Unable to mark all absent.','error')}
 finally{b.disabled=false}
});
$('clearRegisterBtn')?.addEventListener('click',async()=>{
 const classId=$('registerClass').value,date=$('registerDate').value;
 if(!classId||!date)return;
 const extraWarning=currentRegisterSession?.status==='submitted'?' This register has already been SUBMITTED — clearing it will permanently remove its submitted marks.':'';
 if(!confirm('Clear all saved attendance marks for this class on '+date+'?'+extraWarning))return;
 const b=$('clearRegisterBtn');b.disabled=true;
 const prevMarks={...marks};const prevSession=currentRegisterSession;
 try{
  if(currentRegisterSession?.id){
   const {error:recErr}=await db.from('attendance_records').delete().eq('session_id',currentRegisterSession.id);
   if(recErr)throw recErr;
   const {error:sessErr}=await db.from('attendance_sessions').delete().eq('id',currentRegisterSession.id);
   if(!sessErr)currentRegisterSession=null;
  }
  marks={};markRecordIds.clear();
  subscribeStaffAttendanceRealtime();
  renderRegister();
  loadAttendanceHistory().catch(()=>{});
  if(activeProfileStudentId&&!$('studentProfilePanel').classList.contains('hidden'))loadStudentProfileAttendance(activeProfileStudentId).catch(()=>{});
  msg('Attendance register cleared for '+date+'.','success');
 }catch(e){
  marks=prevMarks;currentRegisterSession=prevSession;renderRegister();
  msg(e.message||'Unable to clear register.','error');
 }finally{b.disabled=false;renderRegister()}
});
$('submitRegister').addEventListener('click',async()=>{
 const b=$('submitRegister');b.disabled=true;
 try{
  const classId=$('registerClass').value,date=$('registerDate').value;
  const list=getRegisterStudents(classId);
  const missing=list.filter(s=>!marks[s.id]);
  if(missing.length)throw new Error('Mark attendance for every student before submitting. Missing: '+missing.map(s=>s.full_name).join(', '));
  const updates={};list.forEach(s=>{updates[s.id]=marks[s.id]});
  await saveBulkAttendanceMarks(updates,{submit:true});
  await loadAttendanceHistory();
  msg('Attendance submitted for '+date+'. School leadership can view the shared register.','success');
 }catch(e){msg(e.message||'Unable to submit attendance.','error')}
 finally{b.disabled=false}
});
async function loadReports(){
 const from=$('reportFrom').value,to=$('reportTo').value,classId=$('reportClass').value;
 if(!from||!to)throw new Error('Choose both a start and end date.');
 if(from>to)throw new Error('The start date must be on or before the end date.');
 $('reportSummary').textContent='Loading attendance records…';
 let query=db.from('attendance_sessions').select('id,attendance_date,class_id,status,submitted_at,classes(name)').eq('school_id',profile.school_id).gte('attendance_date',from).lte('attendance_date',to).order('attendance_date',{ascending:false});
 if(classId)query=query.eq('class_id',classId);
 const {data:sessions,error}=await query;if(error)throw error;
 const ids=(sessions||[]).map(s=>s.id);let records=[];
 if(ids.length){const recRes=await fetchByChunkedIn(db,'attendance_records','session_id,status','session_id',ids);records=recRes.rows||[]}
 const counts={present:0,late:0,absent:0},recordCounts={};
 records.forEach(r=>{counts[r.status]=(counts[r.status]||0)+1;recordCounts[r.session_id]=(recordCounts[r.session_id]||0)+1});
 $('reportKpis').innerHTML='<div class="report-kpi">Registers<strong>'+sessions.length+'</strong></div><div class="report-kpi">Students marked<strong>'+records.length+'</strong></div><div class="report-kpi">Present<strong>'+counts.present+'</strong></div><div class="report-kpi">Absent<strong>'+counts.absent+'</strong></div>';
 $('reportSummary').textContent=records.length?('Showing '+sessions.length+' register(s) from '+from+' to '+to+'. Late: '+counts.late+'.'):'No saved attendance records found for this date range.';
 reportRows=(sessions||[]).map(s=>({date:s.attendance_date,className:s.classes?.name||'Class',status:s.status||'submitted',marked:recordCounts[s.id]||0}));
 $('reportTable').innerHTML=reportRows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Class</th><th>Register status</th><th>Students marked</th></tr></thead><tbody>'+reportRows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.className)+'</td><td><span class="status">'+esc(r.status)+'</span></td><td>'+r.marked+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No registers match these filters yet.</p>';
}
$('applyReport').addEventListener('click',()=>loadReports().catch(e=>msg(e.message||'Unable to load reports.','error')));
$('exportReport').addEventListener('click',()=>{if(!reportRows.length){msg('There are no report rows to export. Apply filters first.','error');return}const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csv=['Date,Class,Register status,Students marked',...reportRows.map(r=>[r.date,r.className,r.status,r.marked].map(quote).join(','))].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='schoolflow-attendance-report.csv';a.click();URL.revokeObjectURL(url);msg('CSV report exported.','success')});
$('classForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const name=$('className').value.trim(),teacherId=$('classTeacher').value||null;if(classes.some(c=>c.name.trim().toLowerCase()===name.toLowerCase()))throw new Error('That class already exists. Select it below to assign or change its teacher.');const {error}=await db.from('classes').insert({school_id:profile.school_id,name,teacher_id:teacherId});if(error){if(error.code==='23505')throw new Error('That class already exists. Select it below to assign or change its teacher.');throw error}$('className').value='';$('classTeacher').value='';await loadClasses();renderClasses();analyticsCentre.invalidate(['enrolment','staff']);msg('Class created.','success')}catch(e){msg(e.message||'Could not create class.','error')}finally{busy(f,false)}});
$('studentForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const {error}=await db.from('students').insert({school_id:profile.school_id,class_id:$('studentClass').value,full_name:$('studentName').value.trim(),student_code:$('studentCode').value.trim()||null,admission_status:'admitted',active:true});if(error)throw error;$('studentName').value='';$('studentCode').value='';await loadStudents();renderClasses();renderRegister();renderAdmissions();analyticsCentre.invalidate(['enrolment']);msg('Student added.','success')}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('admissionForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const fullName=$('admissionFullName').value.trim(),guardianName=$('guardianName').value.trim(),guardianPhone=$('guardianPhone').value.trim(),guardianEmail=$('guardianEmail').value.trim().toLowerCase()||null,admissionDate=$('admissionDate').value,busZone=$('admissionBusZone')?.value.trim()||'',fallbackAddr=$('admissionAddressFallback')?.value.trim()||'';if(!fullName||!guardianName||!guardianPhone||!admissionDate||!$('admissionClass').value)throw new Error('Complete the student, guardian, class, and admission date fields.');const {data,error}=await db.rpc('schoolflow_submit_admission',{p_class_id:$('admissionClass').value,p_full_name:fullName,p_admission_date:admissionDate,p_date_of_birth:$('admissionDob').value||null,p_guardian_name:guardianName,p_guardian_phone:guardianPhone,p_guardian_email:guardianEmail});if(error)throw error;const createdCode=data?.[0]?.student_code||null;const createdId=data?.[0]?.student_id||data?.[0]?.id||null;f.reset();$('admissionDate').value=today();await loadStudents();await loadAdmissions();analyticsCentre.invalidate(['enrolment','guardians']);const locationToSave=pendingAdmissionPlace||(fallbackAddr?{formattedAddress:fallbackAddr,name:fallbackAddr,lat:null,lng:null,placeId:''}:null);if(locationToSave){const matched=students.find(s=>(createdId&&s.id===createdId)||(createdCode&&s.student_code===createdCode)||s.full_name.toLowerCase()===fullName.toLowerCase());const locKey=matched?.id||createdId||('admission:'+fullName.toLowerCase());saveStudentLocation(profile?.school_id,locKey,{...locationToSave,busZone,studentName:fullName,updatedAt:new Date().toISOString()});pendingAdmissionPlace=null;if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Optional address saved for transport planning and catchment records.';syncCatchmentMapData();}msg('Admission application saved. Generated admission number: '+(createdCode||'created')+'. It remains pending until approved.','success')}catch(err){msg(err.message||'Could not submit admission.','error')}finally{busy(f,false)}});
$('admissionSearch').addEventListener('input',renderAdmissions);$('admissionStatusFilter').addEventListener('change',renderAdmissions);
$('admissionsList').addEventListener('click',async e=>{const b=e.target.closest('button[data-admission-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;const action=b.dataset.admissionAction;if(!['approve','reject'].includes(action))return;if(!confirm((action==='approve'?'Approve admission for ':'Reject admission for ')+s.full_name+'?'))return;b.disabled=true;try{const {error}=await db.rpc('schoolflow_review_admission',{p_student_id:s.id,p_decision:action});if(error)throw error;await loadStudents();renderAdmissions();renderClasses();renderRegister();renderWorkspaceOverview();analyticsCentre.invalidate(['enrolment','guardians']);msg(action==='approve'?'Admission approved. Student is now active in the class.':'Admission rejected. Student remains inactive.','success')}catch(err){msg(err.message||'Could not update admission status.','error')}finally{b.disabled=false}});
$('studentSearch').addEventListener('input',renderStudentDirectory);
$('directoryClass').addEventListener('change',renderStudentDirectory);
$('directoryStatus').addEventListener('change',renderStudentDirectory);
$('closeStudentProfile').addEventListener('click',()=>{$('studentProfilePanel').classList.add('hidden');activeProfileStudentId=null;teardownProfileAttendanceRealtime();});
let studentAttendanceExport=null,activeProfileStudentId=null;
$('exportStudentAttendanceCsv').addEventListener('click',()=>{if(!studentAttendanceExport||!studentAttendanceExport.records.length){msg('There are no attendance records to export for this student.','error');return}const {student,records}=studentAttendanceExport;const rows=records.map(r=>{const session=r.attendance_sessions;const sessionClass=classes.find(x=>x.id===session.class_id);return [student.full_name,student.student_code||'',session.attendance_date||'',sessionClass?.name||'',session.status||'',String(r.status||'unknown').replace(/^./,m=>m.toUpperCase())]});downloadCsv('student-attendance-'+slugifyFilename(student.full_name)+'.csv',['Student Name','Admission Number','Date','Class','Register Status','Attendance Status'],rows);msg('Student attendance CSV exported.','success')});
async function refreshStudentProfileScoreTrend(studentId,studentName){
 const el=$('studentProfileScoreTrend');
 if(!el)return;
 el.innerHTML='<div class="score-trend-empty"><p class="muted">Loading term score trends…</p></div>';
 const {data,error}=await db.from('student_results').select('academic_year,term,subject,percentage,total_score,total_max,created_at,updated_at').eq('school_id',profile.school_id).eq('student_id',studentId);
 if(activeProfileStudentId!==studentId)return;
 if(error){
  el.innerHTML='<div class="score-trend-empty"><strong>Score trends unavailable</strong><p class="muted">'+esc(error.message||'Please try again.')+'</p></div>';
  return;
 }
 el.innerHTML=renderTermScoreTrendHtml(data||[],{studentName});
}
function renderStudentProfileSummary(s,records){
 const cl=classes.find(x=>x.id===s.class_id);
 let html='<div class="report-kpi">Enrollment<strong>'+(s.active?'Active':'Archived')+'</strong></div><div class="report-kpi">Class<strong>'+esc(cl?.name||'Unavailable')+'</strong></div><div class="report-kpi">Admission number<strong>'+esc(s.student_code||'Not set')+'</strong></div><div class="report-kpi">Record created<strong>'+esc(s.created_at?s.created_at.slice(0,10):'Unknown')+'</strong></div>';
 if(Array.isArray(records)){
  const counts={present:0,late:0,absent:0};
  records.forEach(r=>{if(Object.prototype.hasOwnProperty.call(counts,r.status))counts[r.status]++});
  html+='<div class="report-kpi">Registers<strong>'+records.length+'</strong></div><div class="report-kpi">Present<strong>'+counts.present+'</strong></div><div class="report-kpi">Late<strong>'+counts.late+'</strong></div><div class="report-kpi">Absent<strong>'+counts.absent+'</strong></div>';
 }
 $('studentProfileSummary').innerHTML=html;
}
async function loadStudentProfileAttendance(studentId){
 const s=students.find(x=>x.id===studentId);if(!s)return;
 const {data,error}=await db.from('attendance_records').select('id,session_id,student_id,status,marked_at,attendance_sessions(id,attendance_date,status,class_id)').eq('student_id',studentId).order('marked_at',{ascending:false});
 if(activeProfileStudentId!==studentId)return;
 if(error){
  $('studentProfileAttendance').innerHTML='<p class="muted">Could not load attendance history: '+esc(error.message||'Please try again.')+'</p>';
  return;
 }
 const records=(data||[]).filter(r=>r.attendance_sessions);
 studentAttendanceExport={student:s,records};
 $('exportStudentAttendanceCsv').disabled=!records.length;
 renderStudentProfileSummary(s,records);
 $('studentProfileAttendance').innerHTML=records.map(r=>{
  const session=r.attendance_sessions;
  const sessionClass=classes.find(x=>x.id===session.class_id);
  const current=String(r.status||'present').toLowerCase();
  const statusOptions=['present','late','absent'].map(v=>'<option value="'+v+'"'+(current===v?' selected':'')+'>'+v[0].toUpperCase()+v.slice(1)+'</option>').join('');
  return '<div class="item"><div><strong>'+esc(session.attendance_date||'Date unavailable')+'</strong><br><small>'+esc(sessionClass?.name||'Class unavailable')+' · '+esc(session.status||'submitted')+'</small></div><div class="attendance-actions"><select class="att-status-select" aria-label="Attendance status for '+esc(session.attendance_date||'')+'" data-profile-att-edit="'+esc(r.id)+'" data-session-id="'+esc(r.session_id)+'" data-prev-status="'+esc(current)+'">'+statusOptions+'</select><button type="button" class="secondary btn-sm" data-profile-att-delete="'+esc(r.id)+'" data-session-id="'+esc(r.session_id)+'">Delete</button></div></div>';
 }).join('')||'<p class="muted">No accessible attendance records were found for this student yet.</p>';
}
function subscribeProfileAttendanceRealtime(studentId){
 teardownProfileAttendanceRealtime();
 if(!studentId)return;
 profileAttendanceChannel=db.channel('staff-profile-attendance-'+studentId).on(
  'postgres_changes',
  {event:'*',schema:'public',table:'attendance_records',filter:'student_id=eq.'+studentId},
  ()=>{if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden'))loadStudentProfileAttendance(studentId).catch(()=>{})}
 ).subscribe();
}
$('studentProfileAttendance').addEventListener('change',async e=>{
 const sel=e.target.closest('select[data-profile-att-edit]');if(!sel||!activeProfileStudentId)return;
 const recordId=sel.dataset.profileAttEdit,sessionId=sel.dataset.sessionId,prev=sel.dataset.prevStatus,next=sel.value;
 if(!['present','late','absent'].includes(next)||next===prev)return;
 sel.disabled=true;
 try{
  const {error}=await db.from('attendance_records').update({status:next,marked_by:user.id,marked_at:new Date().toISOString()}).eq('id',recordId);
  if(error)throw error;
  sel.dataset.prevStatus=next;
  if(currentRegisterSession?.id===sessionId){marks[activeProfileStudentId]=next;renderRegister();}
  await loadStudentProfileAttendance(activeProfileStudentId);
  msg('Attendance record updated.','success');
 }catch(err){
  sel.value=prev;
  msg(err.message||'Could not update attendance record.','error');
 }finally{sel.disabled=false}
});
$('studentProfileAttendance').addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-profile-att-delete]');if(!btn||!activeProfileStudentId)return;
 const recordId=btn.dataset.profileAttDelete,sessionId=btn.dataset.sessionId;
 if(!confirm('Delete this attendance record from the student\'s history?'))return;
 btn.disabled=true;
 try{
  const {error}=await db.from('attendance_records').delete().eq('id',recordId);
  if(error)throw error;
  if(currentRegisterSession?.id===sessionId){delete marks[activeProfileStudentId];markRecordIds.delete(recordId);renderRegister();}
  await loadStudentProfileAttendance(activeProfileStudentId);
  msg('Attendance record deleted.','success');
 }catch(err){
  msg(err.message||'Could not delete attendance record.','error');
  btn.disabled=false;
 }
});
function renderStudentProfileGuardians(studentId){
 const box=$('studentProfileGuardians');
 if(!box)return;
 if(!['admin','head_teacher'].includes(profile?.role)){
  box.innerHTML='';
  return;
 }
 const gs=guardians.filter(g=>g.student_id===studentId);
 box.innerHTML='<div class="row-tight" style="justify-content:space-between;margin-bottom:8px"><h4 style="margin:0">Parents &amp; guardians</h4><span class="status">'+gs.length+(gs.length===1?' guardian':' guardians')+'</span></div>'+(gs.length
  ?gs.map(g=>{
   const badge=g.guardian_user_id?'Parent account linked':g.guardian_email?'Email saved · ready to invite':'Email needed';
   return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(g.guardian_name||'Unnamed guardian')+'</strong><br><small>Phone: '+esc(g.guardian_phone||'No phone recorded')+' · Email: '+esc(g.guardian_email||'No email recorded')+'</small>'+(g.date_of_birth?'<br><small>Student DOB: '+esc(g.date_of_birth)+'</small>':'')+'<br><span class="status">'+esc(badge)+'</span></div><button type="button" class="secondary btn-sm" data-profile-manage-guardian="'+esc(g.student_id)+'">Manage in Parents &amp; guardians</button></div>';
  }).join('')
  :'<p class="muted">No guardian record is attached to this student yet.</p>');
}
$('studentProfileGuardians')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-profile-manage-guardian]');
 if(!btn)return;
 const g=guardians.find(x=>x.student_id===btn.dataset.profileManageGuardian);
 setTab('parents');
 if(g){
  selectGuardianForEditing(g);
  $('parentLinkEmail')?.focus();
 }
});
async function openStudentProfile(studentId){
 const s=students.find(x=>x.id===studentId);if(!s)return;
 const cl=classes.find(x=>x.id===s.class_id);
 activeProfileStudentId=studentId;studentAttendanceExport=null;
 $('exportStudentAttendanceCsv').disabled=true;
 $('studentProfilePanel').classList.remove('hidden');
 $('studentProfileTitle').textContent=s.full_name;
 $('studentProfileSub').textContent=(s.student_code||'No admission number')+' · '+(cl?.name||'Class unavailable')+' · '+((s.admission_status||'admitted')==='pending'?'Pending admission':(s.admission_status||'admitted')==='rejected'?'Admission rejected':s.active?'Active enrollment':'Archived');
 renderStudentProfileSummary(s,null);
 renderStudentProfileGuardians(studentId);
 refreshProfileLocationDisplay(studentId);
 initProfileAutocomplete();
 subscribeProfileAttendanceRealtime(studentId);
 $('studentProfileAttendance').innerHTML='<p class="muted">Loading attendance history…</p>';
 $('studentProfilePanel').scrollIntoView({behavior:'smooth',block:'start'});
 await Promise.allSettled([loadStudentProfileAttendance(studentId),refreshStudentProfileScoreTrend(studentId,s.full_name)]);
}
$('studentDirectory').addEventListener('click',async e=>{const b=e.target.closest('button[data-student-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;try{if(b.dataset.studentAction==='view'){await openStudentProfile(s.id);return}if(b.dataset.studentAction==='toggle'){const next=!s.active;const action=next?'restore':'archive';if(!confirm((next?'Restore':'Archive')+' '+s.full_name+'? '+(next?'The student will appear in active lists again.':'The student will be hidden from active lists, but their attendance history will be preserved.')))return;b.disabled=true;const {error}=await db.from('students').update({active:next}).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderRegister();msg('Student '+(next?'restored':'archived')+'. Attendance history was preserved.','success');return}
if(b.dataset.studentAction==='edit'){const row=b.closest('[data-student-row]');row.innerHTML='<form data-student-edit="'+esc(s.id)+'" class="grid" style="width:100%"><div class="field"><label>Full name</label><input name="full_name" required maxlength="160" value="'+esc(s.full_name)+'"></div><div class="field"><label>Admission number</label><input name="student_code" maxlength="80" value="'+esc(s.student_code||'')+'"></div><div class="field"><label>Class</label><select name="class_id" required>'+classes.map(cl=>'<option value="'+esc(cl.id)+'" '+(cl.id===s.class_id?'selected':'')+'>'+esc(cl.name)+'</option>').join('')+'</select></div><div class="row"><button type="submit">Save changes</button><button type="button" class="secondary" data-student-action="cancel" data-student-id="'+esc(s.id)+'">Cancel</button></div></form>';return}
if(b.dataset.studentAction==='cancel'){renderStudentDirectory()}
}catch(err){msg(err.message||'Student action failed.','error')}});
$('studentDirectory').addEventListener('submit',async e=>{const form=e.target.closest('form[data-student-edit]');if(!form)return;e.preventDefault();const s=students.find(x=>x.id===form.dataset.studentEdit);if(!s)return;const data=new FormData(form),name=String(data.get('full_name')||'').trim(),code=String(data.get('student_code')||'').trim()||null,classId=String(data.get('class_id')||'');if(!name||!classId){msg('Full name and class are required.','error');return}const save=form.querySelector('button[type="submit"]');save.disabled=true;try{const {error}=await db.from('students').update({full_name:name,student_code:code,class_id:classId}).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderRegister();msg('Student details updated.','success')}catch(err){msg(err.message||'Could not update student.','error')}finally{save.disabled=false}});
function refreshParentInviteStudents(){
 const email=$('inviteEmail').value.trim().toLowerCase();
 const matches=email?guardians.filter(g=>g.guardian_email&&g.guardian_email.trim().toLowerCase()===email):[];
 const ids=[...new Set(matches.map(g=>g.student_id))];
 if(!email){
  $('inviteParentStudent').innerHTML='<option value="">Enter guardian email first</option>';
  return;
 }
 if(!ids.length){
  $('inviteParentStudent').innerHTML='<option value="">No guardian record matches this email — save it in Parent Accounts first</option>';
  return;
 }
 $('inviteParentStudent').innerHTML='<option value="">Choose a student</option>'+ids.map(id=>{const s=students.find(x=>x.id===id);return s?'<option value="'+esc(id)+'">'+esc(s.full_name)+'</option>':''}).join('');
 if(ids.length===1)$('inviteParentStudent').value=ids[0];
}
 $('inviteRole').addEventListener('change',()=>{const parent=$('inviteRole').value==='parent';$('inviteParentStudentWrap').classList.toggle('hidden',!parent);if(parent)refreshParentInviteStudents()});$('inviteEmail').addEventListener('input',()=>{if($('inviteRole').value==='parent')refreshParentInviteStudents()});
 $('inviteForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);const status=$('inviteStatus');status.className='message hidden';try{const email=$('inviteEmail').value.trim().toLowerCase(),role=$('inviteRole').value;let body;if(role==='parent'){if(profile.role!=='admin')throw new Error('Only the school administrator can invite parents.');const student_id=$('inviteParentStudent').value;if(!student_id)throw new Error('Choose a child whose guardian record contains this email.');body={email,role,student_id};}else{const {error:inviteError}=await db.rpc('schoolflow_create_invite',{p_email:email,p_role:role});if(inviteError)throw inviteError;body={email,role};}const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body});if(emailError)throw new Error(emailError.message||'The invitation could not be sent.');if(emailData?.error)throw new Error(emailData.error);$('inviteEmail').value='';if(role==='parent'){$('inviteParentStudent').value='';status.textContent=emailData.message||'Parent account is ready and linked to matching children.';status.className='message success';await loadParentLinks();loadInvitations().catch(()=>{})}else{await loadStaff();await loadInvitations();status.textContent='Invitation email sent to '+email+'. Ask the staff member to check their inbox and spam folder.';status.className='message success';}status.classList.remove('hidden')}catch(err){status.textContent=err.message||'Could not send invitation.';status.className='message error';status.classList.remove('hidden')}finally{busy(f,false)}});
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('loginEmail').value.trim().toLowerCase();if(!email){msg('Enter your account email address first, then select Forgot password again.','error');$('loginEmail').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:staffPortalRedirectUrl()});if(error)throw error;msg('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){msg(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;recoveryMode=false;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();msg('Your password has been updated. You can now use it to sign in.','success');await loadProfile()}catch(e){msg(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('signInForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);msg('Checking your sign-in details…');try{const {data,error}=await db.auth.signInWithPassword({email:$('loginEmail').value.trim().toLowerCase(),password:$('loginPassword').value});if(error)throw error;user=data.user;await loadProfile()}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg(e.message||'Sign-in failed. Please check your details and try again.','error')}}finally{busy(f,false)}});
$('signUpForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);clearMsg();try{const {data,error}=await db.auth.signUp({email:$('newEmail').value.trim().toLowerCase(),password:$('newPassword').value,options:{data:{full_name:$('newName').value.trim()},emailRedirectTo:staffPortalRedirectUrl()}});if(error)throw error;if(!data.session){msg('Account created. Check your email to confirm it, then sign in. After sign-in, use the first-administrator setup option only if you are creating a new school.','success')}else{user=data.user;if($('firstAdmin').checked){show('setupView');$('setupFullName').value=$('newName').value.trim()}else{const {error:inviteError}=await db.rpc('schoolflow_accept_invite',{p_full_name:$('newName').value.trim()});if(inviteError){show('authView');msg('Account was created, but the invitation could not be accepted: '+inviteError.message+'. Confirm that the invitation exists for this exact email, then sign in again.','error')}else{await loadProfile()}}}}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('setupForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const {data,error}=await db.rpc('schoolflow_setup_school',{p_school_name:$('schoolName').value.trim(),p_full_name:$('setupFullName').value.trim()});if(error)throw error;await loadProfile();msg('School workspace created.','success')}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('acceptInviteBtn').addEventListener('click',async()=>{const b=$('acceptInviteBtn');b.disabled=true;try{const fullName=$('setupFullName').value.trim();if(!fullName)throw new Error('Enter your full name first.');const {error}=await db.rpc('schoolflow_accept_invite',{p_full_name:fullName});if(error)throw error;await loadProfile();msg('Staff invitation accepted.','success')}catch(e){msg(e.message,'error')}finally{b.disabled=false}});
$('signOutBtn').addEventListener('click',async()=>{closeTopUserMenu();teardownAllAttendanceRealtime();resetMapsAvailabilityCache();await db.auth.signOut();user=null;profile=null;currentRegisterSession=null;marks={};markRecordIds.clear();resetWorkspaceState();show('authView');msg('Signed out.','success')});
const analyticsCentre=createAnalyticsCentre(()=>({
 db,
 user,
 profile,
 classes,
 students,
 staff,
 guardians,
 feeRecords,
 financeOwner,
 financeGrants,
 financeSymbol,
 financeCurrency,
 schoolDisplayName,
 setTab,
 openStudentProfile
}));
async function start(){if(recoveryMode)return;applyStaffFeatureFlags().catch(()=>{});try{const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(recoveryMode)return;if(!session){show('authView');return}user=session.user;await loadProfile()}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg('Unable to check your sign-in session: '+(e.message||'Please refresh and try again.'),'error')}}}
db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('authView').classList.add('hidden');$('setupView').classList.add('hidden');$('appView').classList.add('hidden');$('recoveryView').classList.remove('hidden');msg('Choose a new password to finish recovering your account.','');return}if(event==='SIGNED_OUT'){recoveryMode=false;teardownAllAttendanceRealtime();resetMapsAvailabilityCache();user=null;profile=null;currentRegisterSession=null;marks={};markRecordIds.clear();classes=[];students=[];staff=[];guardians=[];resetWorkspaceState();show('authView')}});
/* Gemini dictation add-ons for Teacher remarks and Staff messages */
attachMicDictationButton($('dictateRemarkBtn'),$('resultRemarks'),{context:'remarks',statusEl:$('dictateRemarkStatus'),append:true});
attachMicDictationButton($('dictateStaffChatBtn'),$('staffChatBody'),{context:'general',statusEl:$('staffChatStatus'),append:true});

/* Slide-over Staff Gemini Assistant (role-aware + Live Google Search grounding) */
const staffAssistant=mountGeminiAssistant({
 portal:'staff',
 title:'SchoolFlow Assistant',
 subtitle:'Role-aware school assistant with optional Live Google Search.',
 allowSearch:true,
 triggerButtons:[$('openStaffAssistant')],
 getContext:()=>({
  role:profile?.role||'staff',
  fullName:profile?.full_name||'',
  schoolName:schoolDisplayName,
  activeTab,
  totalStudents:students.filter(s=>s.active!==false).length,
  totalClasses:classes.length,
  pendingAdmissions:students.filter(s=>(s.admission_status||'admitted')==='pending').length,
  selectedRegisterClass:classes.find(c=>c.id===$('registerClass')?.value)?.name||'',
  attendanceMarkedToday:Object.values(marks).filter(Boolean).length,
  feeRecordsCount:feeRecords.length,
  outstandingFeeNaira:feeRecords.reduce((s,r)=>s+Math.max(0,Number(r.amount_due||0)-Number(r.amount_paid||0)),0)
 }),
 getQuickPrompts:()=>{
  if(profile?.role==='teacher'){
   return [
    {label:'Draft lesson note',prompt:'Draft a structured 40-minute lesson note aligned with the Nigerian NERDC curriculum for my class. Include objectives, starter activity, teaching steps, and quick classwork.',useSearch:false},
    {label:'Parent message',prompt:'Draft a warm, concise message to a parent celebrating their child\'s progress while gently noting areas to practice at home.',useSearch:false},
    {label:'Report card remarks',prompt:'Write 6 varied, encouraging teacher report card remarks covering A, B, C, and students who need extra support.',useSearch:false},
    {label:'Live: WAEC / BECE dates',prompt:'Look up current WAEC, NECO, and BECE exam dates and Nigerian public holidays for the current academic year.',useSearch:true}
   ];
  }
  return [
   {label:'Draft school circular',prompt:'Draft a polite school-wide circular to parents about morning resumption punctuality, school uniform standards, and mid-term test dates.',useSearch:false},
   {label:'Fee follow-up message',prompt:'Draft a courteous fee balance reminder message for parents with part-paid or unpaid term balances.',useSearch:false},
   {label:'Attendance action plan',prompt:'Based on our school workspace overview, suggest practical steps for improving morning punctuality and following up with absent students.',useSearch:false},
   {label:'Live: School calendar & holidays',prompt:'Search for current Nigerian federal and state school term dates, public holidays, and WAEC/NECO exam timetable notices.',useSearch:true},
   {label:'Live: Budget & statutory info',prompt:'Look up current Nigerian school statutory compliance reminders and practical benchmark prices for budgeting utilities, diesel, and stationery.',useSearch:true}
  ];
 }
});

$('financeSearchAssistantBtn')?.addEventListener('click',()=>{
 staffAssistant.open({
  useSearch:true,
  presetPrompt:'Look up current Nigerian school statutory compliance guidelines and benchmark budgeting tips for utilities, transport fuel, and learning supplies.'
 });
});

/* Optional Google Maps Platform: Graceful plain-text fallback when API key is unavailable */
let pendingAdmissionPlace=null,admissionsAutocompleteReady=false;
let pendingProfilePlace=null,profileAutocompleteReady=false;
let pendingCampusPlace=null,pendingMapStudentPlace=null;
let catchmentMap=null,catchmentInitStarted=false,catchmentMarkers=[],catchmentRoutePolylines=[];
let staffMapsEnabled=false;

function setMapStatus(text){
 const el=$('mapStatusText');
 if(el)el.textContent=text||'';
}

function toggleAddressFallback(hostId,fallbackId,useFallback){
 $(hostId)?.classList.toggle('hidden',useFallback);
 $(fallbackId)?.classList.toggle('hidden',!useFallback);
}

async function initAdmissionsAutocomplete(){
 if(admissionsAutocompleteReady||!$('admissionAddressAutocomplete'))return;
 admissionsAutocompleteReady=true;
 const flags=await fetchFeatureFlags();
 if(!flags.maps){
  staffMapsEnabled=false;
  toggleAddressFallback('admissionAddressAutocomplete','admissionAddressFallback',true);
  if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Enter a plain-text home address or landmark (optional). Google Maps autocomplete is disabled.';
  return;
 }
 const availability=await checkMapsAvailability();
 staffMapsEnabled=availability.enabled;
 if(!availability.enabled){
  toggleAddressFallback('admissionAddressAutocomplete','admissionAddressFallback',true);
  if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Enter a plain-text home address or landmark (optional). Google Maps autocomplete is disabled.';
  return;
 }
 toggleAddressFallback('admissionAddressAutocomplete','admissionAddressFallback',false);
 try{
  await mountPlaceAutocomplete($('admissionAddressAutocomplete'),{
   placeholder:'Search guardian/student home address or landmark…',
   onSelect(place){
    pendingAdmissionPlace=place;
    if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Selected address: '+place.formattedAddress;
   },
   onError(err){
    if($('admissionAddressPreview'))$('admissionAddressPreview').textContent=err.message||'Could not load address details.';
   }
  });
 }catch(err){
  toggleAddressFallback('admissionAddressAutocomplete','admissionAddressFallback',true);
  if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Using plain-text address entry (Maps autocomplete unavailable).';
 }
}

function refreshProfileLocationDisplay(studentId){
 const loc=loadStudentLocations(profile?.school_id)[studentId];
 const display=$('profileAddressDisplay');
 const zoneInput=$('profileBusZone');
 const fallbackInput=$('profileAddressFallback');
 if(display){
  display.textContent=loc?.formattedAddress
   ?(loc.formattedAddress+(loc.busZone?' · Bus zone: '+loc.busZone:''))
   :'No home address saved yet.';
 }
 if(zoneInput)zoneInput.value=loc?.busZone||'';
 if(fallbackInput)fallbackInput.value=loc?.formattedAddress||'';
 pendingProfilePlace=null;
}

async function initProfileAutocomplete(){
 if(profileAutocompleteReady||!$('profileAddressAutocomplete'))return;
 profileAutocompleteReady=true;
 const flags=await fetchFeatureFlags();
 if(!flags.maps){
  staffMapsEnabled=false;
  toggleAddressFallback('profileAddressAutocomplete','profileAddressFallback',true);
  return;
 }
 const availability=await checkMapsAvailability();
 staffMapsEnabled=availability.enabled;
 if(!availability.enabled){
  toggleAddressFallback('profileAddressAutocomplete','profileAddressFallback',true);
  return;
 }
 toggleAddressFallback('profileAddressAutocomplete','profileAddressFallback',false);
 try{
  await mountPlaceAutocomplete($('profileAddressAutocomplete'),{
   placeholder:'Search student home or pickup address…',
   onSelect(place){
    pendingProfilePlace=place;
    if($('profileAddressDisplay'))$('profileAddressDisplay').textContent='Ready to save: '+place.formattedAddress;
   },
   onError(err){
    msg(err.message||'Could not fetch address details.','error');
   }
  });
 }catch(err){
  toggleAddressFallback('profileAddressAutocomplete','profileAddressFallback',true);
 }
}

$('saveProfileAddressBtn')?.addEventListener('click',()=>{
 if(!activeProfileStudentId)return;
 const existing=loadStudentLocations(profile?.school_id)[activeProfileStudentId];
 const fallbackText=$('profileAddressFallback')?.value.trim()||'';
 const base=pendingProfilePlace||(fallbackText?{...(existing||{}),formattedAddress:fallbackText,name:fallbackText,lat:existing?.formattedAddress===fallbackText?existing.lat:null,lng:existing?.formattedAddress===fallbackText?existing.lng:null}:existing);
 if(!base||!base.formattedAddress){msg('Enter or select a home address first.','error');return}
 const st=students.find(x=>x.id===activeProfileStudentId);
 saveStudentLocation(profile?.school_id,activeProfileStudentId,{
  ...base,
  busZone:$('profileBusZone')?.value.trim()||'',
  studentName:st?.full_name||base.studentName||'',
  updatedAt:new Date().toISOString()
 });
 refreshProfileLocationDisplay(activeProfileStudentId);
 syncCatchmentMapData();
 msg('Student home location saved.','success');
});

$('clearProfileAddressBtn')?.addEventListener('click',()=>{
 if(!activeProfileStudentId)return;
 removeStudentLocation(profile?.school_id,activeProfileStudentId);
 refreshProfileLocationDisplay(activeProfileStudentId);
 syncCatchmentMapData();
 msg('Student location cleared.','success');
});

$('openCatchmentFromAdmissions')?.addEventListener('click',()=>{
 setTab('classes');
 setTimeout(()=>$('catchmentMapPanel')?.scrollIntoView({behavior:'smooth',block:'start'}),80);
});

function clearCatchmentRoute(){
 catchmentRoutePolylines.forEach(p=>p.setMap(null));
 catchmentRoutePolylines=[];
 if($('catchmentRouteInfo')){
  $('catchmentRouteInfo').classList.add('hidden');
  $('catchmentRouteInfo').textContent='';
 }
}

async function showStudentToCampusRoute(studentLabel,loc){
 const campus=loadCampusLocation(profile?.school_id);
 if(!campus||typeof campus.lat!=='number'||typeof campus.lng!=='number'){
  setMapStatus('Save a mapped school campus address above first to calculate driving routes.');
  return;
 }
 if(typeof loc.lat!=='number'||typeof loc.lng!=='number'){
  setMapStatus('This student has a plain-text address without map coordinates.');
  return;
 }
 clearCatchmentRoute();
 setMapStatus('Calculating driving route to school…');
 try{
  const result=await computeSchoolRoute({
   origin:{lat:loc.lat,lng:loc.lng},
   destination:{lat:campus.lat,lng:campus.lng},
   travelMode:'DRIVE',
   map:catchmentMap
  });
  if(!result){setMapStatus('No driving route found for this pin.');return}
  catchmentRoutePolylines=result.polylines||[];
  const info=$('catchmentRouteInfo');
  if(info){
   info.textContent=studentLabel+' → '+(campus.name||schoolDisplayName)+': '+result.distanceText+' · Approx. '+result.durationText+' drive'+(loc.busZone?' · Zone: '+loc.busZone:'');
   info.classList.remove('hidden');
  }
  setMapStatus('Route displayed on map.');
 }catch(err){
  setMapStatus(err.message||'Could not calculate driving route.');
 }
}

function getFilteredPinnedStudents(){
 const locs=loadStudentLocations(profile?.school_id);
 const classFilter=$('mapClassFilter')?.value||'';
 const entries=[];
 for(const [key,loc] of Object.entries(locs)){
  if(!loc||!loc.formattedAddress)continue;
  const student=students.find(s=>s.id===key);
  if(classFilter&&student&&student.class_id!==classFilter)continue;
  if(classFilter&&!student)continue;
  const cls=student?classes.find(c=>c.id===student.class_id):null;
  entries.push({key,loc,student,className:cls?.name||'Unassigned',label:student?.full_name||loc.studentName||'Student'});
 }
 return entries;
}

function renderCatchmentPinsList(){
 const entries=getFilteredPinnedStudents();
 const campus=loadCampusLocation(profile?.school_id);
 if($('catchmentPinCount'))$('catchmentPinCount').textContent=entries.length+(entries.length===1?' student recorded':' students recorded');
 if($('campusLocationDisplay')){
  $('campusLocationDisplay').textContent=campus?.formattedAddress
   ?'Campus address: '+campus.formattedAddress+(campus.dropoffNote?' · '+campus.dropoffNote:'')
   :'Set your school\'s address so transport planning & parent directions work.';
 }
 if($('campusAddressFallback')&&!$('campusAddressFallback').value&&campus?.formattedAddress){
  $('campusAddressFallback').value=campus.formattedAddress;
 }
 if($('campusDropoffNote')&&!$('campusDropoffNote').value&&campus?.dropoffNote){
  $('campusDropoffNote').value=campus.dropoffNote;
 }
 const listEl=$('catchmentPinsList');
 if(!listEl)return;
 listEl.innerHTML=entries.length
  ?entries.map(({key,loc,className,label})=>{
   const canRoute=staffMapsEnabled&&catchmentMap&&typeof loc.lat==='number'&&typeof loc.lng==='number';
   return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(label)+'</strong> <small>· '+esc(className)+'</small><br><small>'+esc(loc.formattedAddress)+(loc.busZone?' · Zone: '+esc(loc.busZone):'')+'</small></div><div class="row-tight">'+(canRoute?'<button type="button" class="secondary btn-sm" data-route-student="'+esc(key)+'">Route to school</button>':'')+'<button type="button" class="secondary btn-sm" data-unpin-student="'+esc(key)+'">Remove</button></div></div>';
  }).join('')
  :'<p class="muted">No student addresses recorded for this filter yet. Add an address above, during Admissions, or from a Student Profile.</p>';
}

async function renderCatchmentMarkers(){
 if(!catchmentMap)return;
 catchmentMarkers.forEach(m=>{m.map=null});
 catchmentMarkers=[];
 const campus=loadCampusLocation(profile?.school_id);
 const entries=getFilteredPinnedStudents().filter(({loc})=>typeof loc.lat==='number'&&typeof loc.lng==='number');
 const boundsPoints=[];

 if(campus&&typeof campus.lat==='number'&&typeof campus.lng==='number'){
  const campusMarker=await createPinMarker({
   map:catchmentMap,
   position:{lat:campus.lat,lng:campus.lng},
   title:(campus.name||schoolDisplayName)+' (School Campus)',
   glyphText:'SCH',
   background:'#15803d',
   borderColor:'#0f573c',
   glyphColor:'#ffffff',
   onClick:()=>{
    setMapStatus('Campus: '+campus.formattedAddress+(campus.dropoffNote?' · '+campus.dropoffNote:''));
   }
  });
  catchmentMarkers.push(campusMarker);
  boundsPoints.push({lat:campus.lat,lng:campus.lng});
 }

 for(const {label,loc} of entries){
  const initials=label.trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase()||'ST';
  const marker=await createPinMarker({
   map:catchmentMap,
   position:{lat:loc.lat,lng:loc.lng},
   title:label+' · '+loc.formattedAddress,
   glyphText:initials,
   background:'#241e5c',
   borderColor:'#191445',
   glyphColor:'#ffffff',
   onClick:()=>showStudentToCampusRoute(label,loc)
  });
  catchmentMarkers.push(marker);
  boundsPoints.push({lat:loc.lat,lng:loc.lng});
 }

 if(boundsPoints.length===1){
  catchmentMap.setCenter(boundsPoints[0]);
  catchmentMap.setZoom(14);
 }else if(boundsPoints.length>1&&window.google?.maps?.LatLngBounds){
  const bounds=new window.google.maps.LatLngBounds();
  boundsPoints.forEach(pt=>bounds.extend(pt));
  catchmentMap.fitBounds(bounds,60);
 }
}

function syncCatchmentMapData(){
 renderCatchmentPinsList();
 if(catchmentMap)renderCatchmentMarkers().catch(err=>setMapStatus(err.message||'Could not refresh map pins.'));
}

function enableStaffCatchmentFallback(){
 staffMapsEnabled=false;
 $('catchmentMap')?.classList.add('hidden');
 $('catchmentMapsFallbackNote')?.classList.remove('hidden');
 toggleAddressFallback('campusAddressAutocomplete','campusAddressFallback',true);
 toggleAddressFallback('mapStudentAddressAutocomplete','mapStudentAddressFallback',true);
 setMapStatus('');
 renderCatchmentPinsList();
}

async function initCatchmentMapPanel(){
 renderCatchmentPinsList();
 if(catchmentInitStarted||!$('catchmentMap'))return;
 catchmentInitStarted=true;
 const flags=await fetchFeatureFlags();
 if(!flags.maps){
  enableStaffCatchmentFallback();
  return;
 }
 const availability=await checkMapsAvailability();
 staffMapsEnabled=availability.enabled;
 if(!availability.enabled){
  enableStaffCatchmentFallback();
  return;
 }
 $('catchmentMap')?.classList.remove('hidden');
 $('catchmentMapsFallbackNote')?.classList.add('hidden');
 toggleAddressFallback('campusAddressAutocomplete','campusAddressFallback',false);
 toggleAddressFallback('mapStudentAddressAutocomplete','mapStudentAddressFallback',false);
 setMapStatus('Loading Google Maps…');
 try{
  const campus=loadCampusLocation(profile?.school_id);
  const hasCampusCoords=campus&&typeof campus.lat==='number'&&typeof campus.lng==='number';
  catchmentMap=await createSchoolMap($('catchmentMap'),{
   center:hasCampusCoords?{lat:campus.lat,lng:campus.lng}:DEFAULT_NG_CENTER,
   zoom:hasCampusCoords?14:11
  });
  await Promise.all([
   mountPlaceAutocomplete($('campusAddressAutocomplete'),{
    placeholder:'Search your school campus address…',
    onSelect(place){
     pendingCampusPlace=place;
     if($('campusLocationDisplay'))$('campusLocationDisplay').textContent='Selected campus: '+place.formattedAddress+' (tap Save campus location)';
    },
    onError(err){setMapStatus(err.message||'Could not read campus place.')}
   }),
   mountPlaceAutocomplete($('mapStudentAddressAutocomplete'),{
    placeholder:'Search selected student\'s home address…',
    onSelect(place){
     pendingMapStudentPlace=place;
     setMapStatus('Address ready: '+place.formattedAddress);
    },
    onError(err){setMapStatus(err.message||'Could not read student address.')}
   })
  ]);
  await renderCatchmentMarkers();
  renderCatchmentPinsList();
  setMapStatus('Click any student pin or "Route to school" to measure driving distance.');
 }catch(err){
  enableStaffCatchmentFallback();
 }
}

$('saveCampusBtn')?.addEventListener('click',()=>{
 const existing=loadCampusLocation(profile?.school_id);
 const fallbackText=$('campusAddressFallback')?.value.trim()||'';
 const base=pendingCampusPlace||(fallbackText?{...(existing||{}),formattedAddress:fallbackText,name:schoolDisplayName,lat:existing?.formattedAddress===fallbackText?existing.lat:null,lng:existing?.formattedAddress===fallbackText?existing.lng:null}:existing);
 if(!base||!base.formattedAddress){setMapStatus('Enter or select the school campus address first.');return}
 saveCampusLocation(profile?.school_id,{
  ...base,
  name:schoolDisplayName,
  dropoffNote:$('campusDropoffNote')?.value.trim()||'',
  updatedAt:new Date().toISOString()
 });
 pendingCampusPlace=null;
 clearCatchmentRoute();
 syncCatchmentMapData();
 setMapStatus('School campus location saved. Parents can now see campus details in the Parent Portal.');
});

$('saveMapStudentPinBtn')?.addEventListener('click',()=>{
 const studentId=$('mapPinStudent')?.value;
 if(!studentId){setMapStatus('Choose a student first.');return}
 const fallbackText=$('mapStudentAddressFallback')?.value.trim()||'';
 const placeToSave=pendingMapStudentPlace||(fallbackText?{formattedAddress:fallbackText,name:fallbackText,lat:null,lng:null,placeId:''}:null);
 if(!placeToSave){setMapStatus('Enter or select an address for this student first.');return}
 const st=students.find(s=>s.id===studentId);
 saveStudentLocation(profile?.school_id,studentId,{
  ...placeToSave,
  studentName:st?.full_name||'',
  updatedAt:new Date().toISOString()
 });
 pendingMapStudentPlace=null;
 if($('mapStudentAddressFallback'))$('mapStudentAddressFallback').value='';
 syncCatchmentMapData();
 setMapStatus('Saved address for '+(st?.full_name||'student')+'.');
});

$('mapClassFilter')?.addEventListener('change',()=>{
 clearCatchmentRoute();
 syncCatchmentMapData();
});

$('catchmentPinsList')?.addEventListener('click',e=>{
 const routeBtn=e.target.closest('[data-route-student]');
 if(routeBtn){
  const key=routeBtn.dataset.routeStudent;
  const loc=loadStudentLocations(profile?.school_id)[key];
  const st=students.find(s=>s.id===key);
  if(loc)showStudentToCampusRoute(st?.full_name||loc.studentName||'Student',loc);
  return;
 }
 const removeBtn=e.target.closest('[data-unpin-student]');
 if(removeBtn){
  removeStudentLocation(profile?.school_id,removeBtn.dataset.unpinStudent);
  clearCatchmentRoute();
  syncCatchmentMapData();
  setMapStatus('Student pin removed.');
 }
});

/* Quick Add Modal (Student, Teacher Invite, Attendance Entry) */
function quickAddStatus(text,type=''){
 const el=$('quickAddStatus');
 if(!el)return;
 if(!text){el.textContent='';el.className='message hidden';return}
 el.textContent=text;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}

function getAllowedQuickAddModes(){
 if(profile?.role==='admin')return ['student','teacher','attendance'];
 if(profile?.role==='head_teacher')return ['teacher','attendance'];
 return ['attendance'];
}

function populateQuickAddStudents(){
 const classSel=$('qaAttClass'),studentSel=$('qaAttStudent');
 if(!classSel||!studentSel)return;
 const classId=classSel.value;
 const prev=studentSel.value;
 if(!classId){
  studentSel.innerHTML='<option value="">Choose a class first</option>';
  return;
 }
 const list=getRegisterStudents(classId);
 if(!list.length){
  studentSel.innerHTML='<option value="">No admitted students in this class</option>';
  return;
 }
 studentSel.innerHTML='<option value="">Choose a student</option>'+list.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');
 if(prev&&list.some(s=>s.id===prev))studentSel.value=prev;
}

function populateQuickAddOptions(){
 const classOpts='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 const stuClass=$('qaStudentClass');
 if(stuClass){
  const prev=stuClass.value;
  stuClass.innerHTML=classOpts;
  if(prev&&classes.some(c=>c.id===prev))stuClass.value=prev;
  else if(classes.length)stuClass.value=$('registerClass')?.value||classes[0].id;
 }
 const attDate=$('qaAttDate');
 if(attDate&&!attDate.value)attDate.value=$('registerDate')?.value||today();
 const attClass=$('qaAttClass');
 if(attClass){
  const prev=attClass.value;
  attClass.innerHTML=classOpts;
  if(profile?.role==='teacher'){
   const assigned=classes.find(c=>c.teacher_id===user?.id)?.id||'';
   attClass.value=assigned;
   attClass.disabled=true;
  }else{
   attClass.disabled=false;
   if(prev&&classes.some(c=>c.id===prev))attClass.value=prev;
   else if($('registerClass')?.value)attClass.value=$('registerClass').value;
   else if(classes.length)attClass.value=classes[0].id;
  }
 }
 populateQuickAddStudents();
}

function setQuickAddAttendanceStatus(status){
 const next=['present','late','absent'].includes(status)?status:'present';
 if($('qaAttStatus'))$('qaAttStatus').value=next;
 document.querySelectorAll('#qaAttStatusChoices [data-qa-status]').forEach(btn=>{
  const active=btn.dataset.qaStatus===next;
  btn.classList.toggle('selected',active);
  btn.setAttribute('aria-pressed',String(active));
 });
}

function setQuickAddMode(mode){
 const allowed=getAllowedQuickAddModes();
 const target=allowed.includes(mode)?mode:allowed[0];
 document.querySelectorAll('#quickAddTabs [data-qa-mode]').forEach(btn=>{
  const m=btn.dataset.qaMode;
  const visible=allowed.includes(m);
  btn.classList.toggle('hidden',!visible);
  const active=visible&&m===target;
  btn.classList.toggle('active',active);
  btn.setAttribute('aria-selected',String(active));
 });
 $('qaPanelStudent')?.classList.toggle('hidden',target!=='student');
 $('qaPanelTeacher')?.classList.toggle('hidden',target!=='teacher');
 $('qaPanelAttendance')?.classList.toggle('hidden',target!=='attendance');
 const sub=$('quickAddSub');
 if(sub){
  if(allowed.length===1)sub.textContent='Record an attendance entry for your assigned class.';
  else if(!allowed.includes('student'))sub.textContent='Invite a teacher or record an attendance entry.';
  else sub.textContent='Add a student, invite a teacher, or record an attendance entry.';
 }
 quickAddStatus('');
}

let quickAddCloseTimer=null;
const reducedMotionMq=window.matchMedia('(prefers-reduced-motion: reduce)');

function finishCloseQuickAddModal(){
 if(quickAddCloseTimer){clearTimeout(quickAddCloseTimer);quickAddCloseTimer=null;}
 const backdrop=$('quickAddBackdrop');
 if(!backdrop)return;
 backdrop.classList.remove('is-closing');
 backdrop.classList.add('hidden');
 backdrop.setAttribute('aria-hidden','true');
 document.body.classList.remove('modal-open');
 quickAddStatus('');
}

function closeQuickAddModal(immediate=false){
 const backdrop=$('quickAddBackdrop');
 if(!backdrop||backdrop.classList.contains('hidden'))return;
 if(immediate===true||reducedMotionMq.matches){
  finishCloseQuickAddModal();
  return;
 }
 if(backdrop.classList.contains('is-closing'))return;
 backdrop.classList.add('is-closing');
 backdrop.setAttribute('aria-hidden','true');
 document.body.classList.remove('modal-open');
 quickAddCloseTimer=window.setTimeout(finishCloseQuickAddModal,170);
}

function openQuickAddModal(preferredMode){
 if(!user||!profile)return;
 if(quickAddCloseTimer){clearTimeout(quickAddCloseTimer);quickAddCloseTimer=null;}
 closeMobileSidebar();
 closeGlobalSearch();
 populateQuickAddOptions();
 setQuickAddMode(preferredMode||getAllowedQuickAddModes()[0]);
 setQuickAddAttendanceStatus('present');
 const backdrop=$('quickAddBackdrop');
 if(!backdrop)return;
 backdrop.classList.remove('is-closing','hidden');
 backdrop.setAttribute('aria-hidden','false');
 document.body.classList.add('modal-open');
 requestAnimationFrame(()=>{
  const firstInput=backdrop.querySelector('.sf-modal-panel:not(.hidden) input:not([type="hidden"]):not(:disabled), .sf-modal-panel:not(.hidden) select:not(:disabled)');
  firstInput?.focus();
 });
}

async function ensureQuickAddAttendanceSession(classId,date){
 if(!profile?.school_id||!user?.id)throw new Error('Your staff session is not ready. Please sign in again.');
 if(!classId||!date)throw new Error('Choose both a class and attendance date first.');
 const sameAsRegister=classId===$('registerClass')?.value&&date===$('registerDate')?.value;
 if(sameAsRegister)return ensureAttendanceSession(classId,date);
 const {data:existing,error:findErr}=await db.from('attendance_sessions').select('id,class_id,attendance_date,status').eq('school_id',profile.school_id).eq('class_id',classId).eq('attendance_date',date).maybeSingle();
 if(findErr)throw findErr;
 if(existing)return existing;
 let {data:created,error:insErr}=await db.from('attendance_sessions').insert({school_id:profile.school_id,class_id:classId,attendance_date:date,marked_by:user.id,status:'draft'}).select('id,class_id,attendance_date,status').single();
 if(insErr&&insErr.code==='23514'){
  const retry=await db.from('attendance_sessions').insert({school_id:profile.school_id,class_id:classId,attendance_date:date,marked_by:user.id,status:'submitted',submitted_at:new Date().toISOString()}).select('id,class_id,attendance_date,status').single();
  created=retry.data;insErr=retry.error;
 }
 if(insErr&&insErr.code==='23505'){
  const again=await db.from('attendance_sessions').select('id,class_id,attendance_date,status').eq('school_id',profile.school_id).eq('class_id',classId).eq('attendance_date',date).single();
  if(again.error)throw again.error;
  created=again.data;insErr=null;
 }
 if(insErr)throw insErr;
 return created;
}

$('quickAddBtn')?.addEventListener('click',()=>{closeTopUserMenu();openQuickAddModal();});
$('quickAddSidebarBtn')?.addEventListener('click',e=>{e.stopPropagation();openQuickAddModal();});
$('closeQuickAddBtn')?.addEventListener('click',()=>closeQuickAddModal());
document.querySelectorAll('[data-qa-close]').forEach(b=>b.addEventListener('click',()=>closeQuickAddModal()));
$('quickAddBackdrop')?.addEventListener('click',e=>{if(e.target===$('quickAddBackdrop'))closeQuickAddModal();});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('quickAddBackdrop')?.classList.contains('hidden')){
  e.preventDefault();
  closeQuickAddModal();
 }
});
$('quickAddTabs')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-qa-mode]');
 if(btn&&!btn.classList.contains('hidden'))setQuickAddMode(btn.dataset.qaMode);
});
$('qaAttClass')?.addEventListener('change',populateQuickAddStudents);
$('qaAttStatusChoices')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-qa-status]');
 if(btn)setQuickAddAttendanceStatus(btn.dataset.qaStatus);
});

$('qaStudentForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(profile?.role!=='admin'){quickAddStatus('Only school administrators can add new students directly.','error');return}
 const form=e.currentTarget;
 const fullName=$('qaStudentName').value.trim();
 const classId=$('qaStudentClass').value;
 const code=$('qaStudentCode').value.trim()||null;
 if(!fullName||!classId){quickAddStatus('Enter the student\'s full name and select a class.','error');return}
 busy(form,true);
 quickAddStatus('');
 try{
  const {error}=await db.from('students').insert({school_id:profile.school_id,class_id:classId,full_name:fullName,student_code:code,admission_status:'admitted',active:true});
  if(error)throw error;
  $('qaStudentName').value='';
  $('qaStudentCode').value='';
  await loadStudents();
  renderClasses();
  renderRegister();
  renderAdmissions();
  renderWorkspaceOverview();
  analyticsCentre.invalidate(['enrolment']);
  populateQuickAddOptions();
  const className=classes.find(c=>c.id===classId)?.name||'selected class';
  quickAddStatus(fullName+' has been added to '+className+'.','success');
  msg('Student added.','success');
 }catch(err){
  quickAddStatus(err.message||'Could not add student.','error');
 }finally{
  busy(form,false);
 }
});

$('qaTeacherForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!['admin','head_teacher'].includes(profile?.role)){quickAddStatus('Only school leadership can invite teachers.','error');return}
 const form=e.currentTarget;
 const email=$('qaTeacherEmail').value.trim().toLowerCase();
 if(!email){quickAddStatus('Enter the teacher\'s email address.','error');return}
 busy(form,true);
 quickAddStatus('');
 try{
  const {error:inviteError}=await db.rpc('schoolflow_create_invite',{p_email:email,p_role:'teacher'});
  if(inviteError)throw inviteError;
  const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body:{email,role:'teacher'}});
  if(emailError)throw new Error(emailError.message||'The invitation email could not be sent.');
  if(emailData?.error)throw new Error(emailData.error);
   $('qaTeacherEmail').value='';
   await loadStaff();
   loadInvitations().catch(()=>{});
   renderStaff();
   renderClasses();
   renderWorkspaceOverview();
   analyticsCentre.invalidate(['staff']);
   quickAddStatus('Teacher invitation sent to '+email+'. Ask them to check their inbox and spam folder.','success');
   msg('Teacher invitation sent to '+email+'.','success');
  }catch(err){
   quickAddStatus(err.message||'Could not send teacher invitation.','error');
  }finally{
   busy(form,false);
  }
 });

$('qaAttendanceForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.currentTarget;
 const date=$('qaAttDate').value;
 const classId=profile?.role==='teacher'?(classes.find(c=>c.teacher_id===user?.id)?.id||''):$('qaAttClass').value;
 const studentId=$('qaAttStudent').value;
 const status=$('qaAttStatus').value;
 if(!date||!classId||!studentId||!['present','late','absent'].includes(status)){
  quickAddStatus('Choose a date, class, student, and attendance status.','error');
  return;
 }
 busy(form,true);
 quickAddStatus('');
 try{
  const session=await ensureQuickAddAttendanceSession(classId,date);
  const {data,error}=await db.from('attendance_records').upsert(
   {session_id:session.id,student_id:studentId,status,marked_by:user.id,marked_at:new Date().toISOString()},
   {onConflict:'session_id,student_id'}
  ).select('id,student_id,status').single();
  if(error)throw error;
  if(classId===$('registerClass')?.value&&date===$('registerDate')?.value){
   marks[studentId]=status;
   if(data?.id)markRecordIds.set(data.id,data.student_id);
   renderRegister();
  }
  loadAttendanceHistory().catch(()=>{});
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(studentId).catch(()=>{});
  }
  loadOverviewAnalytics().catch(()=>{});
  analyticsCentre.invalidate(['attendance']);
  renderWorkspaceOverview();
  const studentName=students.find(s=>s.id===studentId)?.full_name||'Student';
  quickAddStatus('Marked '+studentName+' as '+status+' for '+date+'.','success');
  msg('Attendance entry saved for '+studentName+'.','success');
 }catch(err){
  quickAddStatus(err.message||'Could not save attendance entry.','error');
 }finally{
  busy(form,false);
 }
});

window.__schoolflowModuleReady = true;
start();
