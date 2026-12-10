import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";
import { attachMicDictationButton, mountGeminiAssistant, setAiAuthTokenProvider, fetchFeatureFlags } from "./ai-helpers.js";
import { mountPwaInstallPrompt } from "./pwa-helper.js";
import { showToast } from "./toast.js";
import { openConfirmModal, printHtmlDocument } from "./dialog-helpers.js";
import { renderTermScoreTrendHtml } from "./score-trend-chart.js";
import { renderTermProgressWidget, getActiveTermForDate } from "./term-progress.js";
import { renderParentChildInsightsHtml } from "./analytics-centre.js";
import { renderMiniStripHtml } from "./analytics-charts.js";
import { formatCurrency } from "./currency.js";
import { applySchoolBrandLogo, fetchSchoolBrandLogo } from "./school-media.js";
import {
 formatWeightingSummary,
 normalizeGradeWeighting,
 renderWeightingBarHtml,
} from "./grade-weightings.js";
import {
 buildPrintableTimetableHtml,
 isHomeworkOverdue,
 normalizeHomeworkStatus,
} from "./academics-utils.js";
import {
 DEFAULT_GRADING_SCALE,
 formatGradingScaleSummary,
 gradeForPercentage,
 normalizeGradingScale,
} from "./grading-scales.js";
import {
 openMeetingRoom,
 closeActiveMeetingRoom,
 formatMeetingAudience,
 formatMeetingTime,
} from "./webrtc-meetings.js";
import {
 toLocalDateKey,
 getMeetingDateObj,
 parseMeetingDurationAndDesc,
 encodeMeetingDescription,
 combineDateAndTimeToIso,
 getQuickDateKey,
 findConflictingMeetings,
 formatRelativeCountdown,
 downloadMeetingIcs,
 buildGoogleCalendarUrl,
 renderSchedulerCalendarHtml,
 renderTimeSlotGridHtml,
 isCalendarAlertsEnabled,
 setCalendarAlertsEnabled,
 requestCalendarAlertPermission,
 createMeetingReminderEngine,
 renderUpcomingNotificationStripHtml,
} from "./meeting-scheduler.js";
import { mountAnnouncementTicker } from "./announcement-ticker.js";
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
let featureFlags={aiChat:false,aiChatReady:false,aiTranscribe:false,maps:false};
const $=id=>document.getElementById(id);let user=null,children=[],results=[],affectiveRatings=[],fees=[],feeProofs=[],attendance=[],timetables=[],homework=[],homeworkSubmissions=[],gradeWeightings=[],parentGradingScale=normalizeGradingScale(DEFAULT_GRADING_SCALE),academicsStorageMode='supabase',parentMeetings=[],parentMeetingsStorage='supabase',schoolId=null,activeConversation=null,chatChannel=null,parentAttendanceChannel=null,chatMode='parent_teacher',chatRecipients=[],parentConversationsCache=[],pendingChatMessageId=null,recoveryMode=false,activeProofFeeId=null;
let parentSchools=[],preferredParentSchoolId=null,parentSchoolCurrency={code:'NGN',symbol:'₦'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>formatCurrency(v,parentSchoolCurrency);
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
const PARENT_TAB_LABELS={children:'My Children',results:'Academic Results',attendance:'Attendance',academics:'Timetable & Homework',fees:'School Fees',messages:'Messages',meetings:'Meetings',campus:'Campus & Directions'};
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
 ['children','results','attendance','academics','fees','messages','meetings','campus'].forEach(id=>$(id)?.classList.toggle('hidden',id!==tab));
 const crumb=$('parentActiveCrumb');
 if(crumb){const strong=crumb.querySelector('strong');if(strong)strong.textContent=PARENT_TAB_LABELS[tab]||'Parent Portal';}
 if(tab==='meetings'){prepareParentBookForm();loadParentMeetings().catch(e=>message(e.message||'Could not load meetings.','error'));}
 if(tab==='campus')initParentCampusMap();
}
$('parentMessagesShortcut')?.addEventListener('click',()=>setParentTab('messages'));
$('parentOpenMeetingsFromChat')?.addEventListener('click',()=>setParentTab('meetings'));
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
 const chatReady=Boolean(featureFlags.aiChatReady);
 $('openParentAssistant')?.classList.toggle('hidden',!chatReady);
 $('dictateParentChatBtn')?.classList.toggle('hidden',!featureFlags.aiTranscribe);
 if(typeof parentAssistant!=='undefined'){
  if(typeof parentAssistant.setVisible==='function')parentAssistant.setVisible(chatReady);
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
  schoolId=null;children=[];results=[];fees=[];attendance=[];feeProofs=[];timetables=[];homework=[];gradeWeightings=[];
  renderParentWorkspaceSwitcher();showApp(true);await applyParentFeatureFlags();render();
  message('No children are linked to '+(user.email||'this account')+' yet. Ask the school administrator to link your parent account.','');
  return;
 }
 schoolId=preferredParentSchoolId&&availableSchoolIds.has(preferredParentSchoolId)
  ? preferredParentSchoolId
  : (availableSchoolIds.has(schoolId)?schoolId:parentSchools[0].school_id);
 preferredParentSchoolId=schoolId;
 parentSchoolCurrency={code:'NGN',symbol:'₦'};
 if($('parentCampusFallbackInput'))$('parentCampusFallbackInput').value='';
 renderParentWorkspaceSwitcher();
 const activeGuardianRows=(g.data||[]).filter(x=>x.school_id===schoolId);
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'';
 showApp(true);
 applySchoolBrandLogo({logoDataUrl:'',schoolName:activeSchoolName,defaultName:'SchoolFlow',updateBrandName:Boolean(activeSchoolName)});
 getSessionAccessToken().then(token=>fetchSchoolBrandLogo({token,schoolId})).then(logoDataUrl=>{
  if(schoolId)applySchoolBrandLogo({logoDataUrl,schoolName:activeSchoolName,defaultName:'SchoolFlow',updateBrandName:Boolean(activeSchoolName)});
 }).catch(()=>{});
 await applyParentFeatureFlags();
 try{
  const sc=await db.from('schools').select('currency_code,currency_symbol').eq('id',schoolId).maybeSingle();
  if(!sc.error&&sc.data&&(sc.data.currency_code||sc.data.currency_symbol)){
   parentSchoolCurrency={code:sc.data.currency_code||'NGN',symbol:sc.data.currency_symbol||'₦'};
  }
 }catch(_e){}
 const ids=[...new Set(activeGuardianRows.map(x=>x.student_id))];
 if(!ids.length){children=[];results=[];fees=[];attendance=[];render();message('No children are linked to '+(user.email||'this account')+' yet. Confirm your email address is saved on your child\'s guardian record, then ask the school administrator to verify and link your parent account.','');return}
 const [s,r,f,a]=await Promise.all([
  db.from('students').select('id,full_name,student_code,class_id,school_id,active').in('id',ids).eq('school_id',schoolId).eq('active',true),
  db.from('student_results').select('id,student_id,academic_year,term,subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,created_at').eq('school_id',schoolId).in('student_id',ids).order('created_at',{ascending:false}),
  db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,updated_at').eq('school_id',schoolId).in('student_id',ids).order('updated_at',{ascending:false}),
  db.from('attendance_records').select('id,student_id,status,marked_at,session_id').in('student_id',ids).order('marked_at',{ascending:false})
 ]);
 for(const x of [s,r,f,a])if(x.error)throw x.error;
 children=s.data||[];results=r.data||[];fees=f.data||[];attendance=a.data||[];affectiveRatings=[];
 try{
  const aff=await db.from('student_affective_ratings').select('student_id,academic_year,term,punctuality,neatness,politeness,honesty,attentiveness,handwriting,sports,teacher_comment,principal_comment').eq('school_id',schoolId).in('student_id',ids);
  if(!aff.error&&Array.isArray(aff.data))affectiveRatings=aff.data;
 }catch(_e){}
 const sessionIds=[...new Set(attendance.map(x=>x.session_id).filter(Boolean))];
 if(sessionIds.length){const ss=await db.from('attendance_sessions').select('id,attendance_date,class_id').in('id',sessionIds);if(ss.error)throw ss.error;const map=new Map((ss.data||[]).map(x=>[x.id,x]));attendance=attendance.map(x=>({...x,session:map.get(x.session_id)}));}
 await Promise.all([loadParentFeeProofs().catch(()=>{}),loadParentAcademics().catch(()=>{}),loadParentMeetings().catch(()=>{}),parentAnnouncementTicker.refresh().catch(()=>{})]);
 prepareParentBookForm();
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
 if(!token){timetables=[];homework=[];homeworkSubmissions=[];gradeWeightings=[];parentGradingScale=normalizeGradingScale(DEFAULT_GRADING_SCALE);academicsStorageMode='supabase';return}
 const res=await fetch('/api/academics/board',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
 const json=await res.json().catch(()=>({}));
 if(res.ok){
  timetables=Array.isArray(json.timetables)?json.timetables:[];
  homework=Array.isArray(json.homework)?json.homework:[];
  homeworkSubmissions=Array.isArray(json.homeworkSubmissions)?json.homeworkSubmissions:[];
  gradeWeightings=Array.isArray(json.weightings)?json.weightings:[];
  parentGradingScale=json.gradingScale?normalizeGradingScale(json.gradingScale):normalizeGradingScale(DEFAULT_GRADING_SCALE);
  academicsStorageMode=json.storage||'supabase';
 }else{
  timetables=[];homework=[];homeworkSubmissions=[];gradeWeightings=[];academicsStorageMode='supabase';
 }
}

let parentSchedCalYear=new Date().getFullYear();
let parentSchedCalMonth=new Date().getMonth();
let parentSchedSelectedDate='';
let parentBookSelectedTime='10:00';
let parentBookRecipients=[];
let parentLastBookedMeeting=null;

const parentReminderEngine=createMeetingReminderEngine({
 portalKey:'parent',
 getMeetings:()=>parentMeetings,
 onNotify:({title,body,bucket})=>{
  showToast(body,{type:bucket==='live'?'success':'info',title});
 }
});

function syncParentAlertsBtn(){
 const btn=$('parentToggleAlertsBtn');
 if(!btn)return;
 const on=isCalendarAlertsEnabled('parent');
 btn.textContent=on?'Calendar Alerts: On':'Enable Calendar Alerts';
 btn.classList.toggle('is-on',on);
 btn.setAttribute('aria-pressed',String(on));
}

$('parentToggleAlertsBtn')?.addEventListener('click',async()=>{
 if(isCalendarAlertsEnabled('parent')){
  setCalendarAlertsEnabled('parent',false);
  syncParentAlertsBtn();
  showToast('Browser popup reminders paused. In-app alerts remain active.',{type:'info',title:'Calendar Alerts'});
  return;
 }
 const res=await requestCalendarAlertPermission('parent');
 syncParentAlertsBtn();
 if(res.browserPermission==='granted'){
  showToast('Automatic calendar notifications enabled! You will be alerted 15 min and 5 min before calls.',{type:'success',title:'Calendar Alerts On'});
 }else if(res.browserPermission==='denied'){
  showToast('In-app reminders enabled. Allow browser notifications in settings to also get desktop alerts.',{type:'info',title:'In-App Alerts On'});
 }else{
  showToast('Automatic in-app meeting reminders enabled for this session.',{type:'success',title:'Calendar Alerts On'});
 }
 parentReminderEngine.checkNow();
});

function renderParentBookTimeSlots(){
 const grid=$('parentBookTimeSlots');
 const dateKey=$('parentBookDate')?.value||toLocalDateKey(new Date());
 const duration=Number($('parentBookDuration')?.value||30);
 if(grid){
  grid.innerHTML=renderTimeSlotGridHtml({
   meetings:parentMeetings,
   dateKey,
   selectedTime:parentBookSelectedTime,
   durationMinutes:duration
  });
 }
 const warnEl=$('parentBookConflictWarn');
 if(warnEl){
  const conflicts=findConflictingMeetings(parentMeetings,dateKey,parentBookSelectedTime,duration);
  if(conflicts.length){
   warnEl.textContent='Schedule overlap: "'+conflicts[0].title+'" is already scheduled at this time. Pick another slot or adjust duration.';
   warnEl.classList.remove('hidden');
  }else{
   warnEl.classList.add('hidden');
   warnEl.textContent='';
  }
 }
}

async function loadParentBookRecipients(){
 const studentId=$('parentBookStudent')?.value||'';
 const role=$('parentBookRole')?.value==='admin'?'admin':'teacher';
 const hostSel=$('parentBookHost');
 if(!hostSel)return;
 if($('parentBookRuleNote')){
  $('parentBookRuleNote').textContent=role==='teacher'
   ?'Only teachers assigned to your selected child\'s class are available here.'
   :'Book a private 1-on-1 call with your school administrator or head teacher.';
 }
 if(!studentId||!schoolId){
  parentBookRecipients=[];
  hostSel.innerHTML='<option value="">Link a child first to book appointments</option>';
  return;
 }
 hostSel.innerHTML='<option value="">Loading available staff…</option>';
 let rows=null;
 try{
  const {data,error}=await db.rpc('schoolflow_parent_message_recipients_for_student',{
   p_role:role,
   p_student_id:studentId,
   p_school_id:schoolId
  });
  if(!error&&Array.isArray(data))rows=data;
 }catch{}
 if(rows===null){
  try{
   const {data,error}=await db.rpc('schoolflow_parent_message_recipients',{p_role:role});
   if(!error&&Array.isArray(data)){
    rows=data;
    if(role==='teacher'&&studentId){
     const selectedChild=children.find(c=>c.id===studentId);
     if(selectedChild?.class_id){
      try{
       const {data:cls}=await db.from('classes').select('teacher_id').eq('id',selectedChild.class_id).maybeSingle();
       if(cls?.teacher_id)rows=rows.filter(r=>r.id===cls.teacher_id);
      }catch{}
     }
    }
   }
  }catch{}
 }
 parentBookRecipients=Array.isArray(rows)?rows:[];
 hostSel.innerHTML=parentBookRecipients.length
  ? parentBookRecipients.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.full_name)+(r.role==='head_teacher'?' (Head Teacher)':r.role==='admin'?' (Admin)':' (Class Teacher)')+'</option>').join('')
  : '<option value="">'+(role==='teacher'?'No teacher is assigned to this child\'s class yet':'No school administrators available')+'</option>';
}

function prepareParentBookForm(){
 const stuSel=$('parentBookStudent');
 if(stuSel){
  const prev=stuSel.value;
  stuSel.innerHTML=children.length
   ? children.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.full_name)+'</option>').join('')
   : '<option value="">No linked children</option>';
  if(prev&&children.some(c=>c.id===prev))stuSel.value=prev;
 }
 if($('parentBookDate')&&!$('parentBookDate').value){
  $('parentBookDate').value=toLocalDateKey(new Date());
 }
 if($('parentBookCustomTime')&&!$('parentBookCustomTime').value){
  $('parentBookCustomTime').value=parentBookSelectedTime;
 }
 syncParentAlertsBtn();
 renderParentBookTimeSlots();
 loadParentBookRecipients().catch(()=>{});
}

function showParentBookedBanner(meeting){
 const banner=$('parentBookedNotifyBanner');
 if(!banner||!meeting)return;
 parentLastBookedMeeting=meeting;
 const portalUrl=window.location.origin+'/parent.html';
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 const gcalUrl=buildGoogleCalendarUrl(meeting,{schoolName:activeSchoolName,portalUrl});
 banner.innerHTML='<div class="sf-booked-banner-copy"><strong>Appointment booked &amp; calendar alert ready</strong>'
  +'<span>'+esc(meeting.title)+' with '+esc(meeting.host_name||'School Staff')+' · '+esc(formatMeetingTime(meeting.scheduled_for||meeting.created_at))+' (15m &amp; 5m alerts included)</span></div>'
  +'<div class="sf-booked-banner-actions">'
  +'<button type="button" class="secondary btn-sm" data-parent-booked-ics="1">Download .ics Alert</button>'
  +'<a class="btn secondary btn-sm" href="'+esc(gcalUrl)+'" target="_blank" rel="noopener noreferrer">Add to Google Cal</a>'
  +'</div>';
 banner.classList.remove('hidden');
}

$('parentBookedNotifyBanner')?.addEventListener('click',e=>{
 if(!e.target.closest('[data-parent-booked-ics]'))return;
 if(!parentLastBookedMeeting)return;
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 downloadMeetingIcs(parentLastBookedMeeting,{schoolName:activeSchoolName,portalUrl:window.location.origin+'/parent.html'});
 showToast('Calendar alert (.ics) downloaded with 15m & 5m reminders.',{type:'success',title:'Saved to calendar'});
});

$('parentBookStudent')?.addEventListener('change',()=>{loadParentBookRecipients().catch(()=>{});});
$('parentBookRole')?.addEventListener('change',()=>{loadParentBookRecipients().catch(()=>{});});
$('parentBookDate')?.addEventListener('change',()=>{renderParentBookTimeSlots();});
$('parentBookDuration')?.addEventListener('change',()=>{renderParentBookTimeSlots();});
$('parentBookCustomTime')?.addEventListener('change',()=>{
 const val=$('parentBookCustomTime')?.value;
 if(val){parentBookSelectedTime=val;renderParentBookTimeSlots();}
});
$('parentBookTimeSlots')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-sched-slot]');
 if(!btn)return;
 parentBookSelectedTime=btn.dataset.schedSlot||'10:00';
 if($('parentBookCustomTime'))$('parentBookCustomTime').value=parentBookSelectedTime;
 renderParentBookTimeSlots();
});
document.querySelectorAll('[data-parent-quick-day]').forEach(btn=>btn.addEventListener('click',()=>{
 const key=getQuickDateKey(btn.dataset.parentQuickDay);
 if($('parentBookDate'))$('parentBookDate').value=key;
 const dt=new Date(key+'T12:00:00');
 if(!Number.isNaN(dt.getTime())){
  parentSchedCalYear=dt.getFullYear();
  parentSchedCalMonth=dt.getMonth();
 }
 renderParentBookTimeSlots();
 renderParentMeetings();
}));

$('parentBookMeetingForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const statusEl=$('parentBookStatus');
 const setStatus=t=>{if(statusEl)statusEl.textContent=t||'';};
 const studentId=$('parentBookStudent')?.value||'';
 const recipientRole=$('parentBookRole')?.value==='admin'?'admin':'teacher';
 const hostUserId=$('parentBookHost')?.value||'';
 const callMode=$('parentBookCallMode')?.value==='audio'?'audio':'video';
 const title=($('parentBookTitle')?.value||'').trim();
 const dateKey=$('parentBookDate')?.value||toLocalDateKey(new Date());
 const timeVal=$('parentBookCustomTime')?.value||parentBookSelectedTime||'10:00';
 const durationMinutes=Number($('parentBookDuration')?.value||30);
 const scheduledFor=combineDateAndTimeToIso(dateKey,timeVal);
 const notes=($('parentBookNotes')?.value||'').trim();
 const autoIcs=Boolean($('parentBookAutoIcs')?.checked);
 if(!studentId){setStatus('Select a child first.');return;}
 if(!hostUserId){setStatus(recipientRole==='teacher'?'No class teacher is available for this child yet.':'No school administrator is available.');return;}
 if(title.length<2){setStatus('Enter an appointment topic.');return;}
 if(!scheduledFor){setStatus('Choose a valid date and time slot.');return;}

 const submitBtn=$('parentBookSubmitBtn');
 if(submitBtn)submitBtn.disabled=true;
 setStatus('Booking appointment & generating calendar alert…');
 try{
  const token=await getSessionAccessToken();
  if(!token)throw new Error('Sign in is required to book appointments.');
  const res=await fetch('/api/meetings',{
   method:'POST',
   headers:{
    'Authorization':'Bearer '+token,
    'Content-Type':'application/json',
    'x-schoolflow-school-id':schoolId||''
   },
   body:JSON.stringify({
    action:'book_parent_appointment',
    studentId,
    hostUserId,
    recipientRole,
    title,
    callMode,
    scheduledFor,
    description:encodeMeetingDescription(notes,durationMinutes)
   })
  });
  const json=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(json.error||'Could not book appointment.');
  $('parentBookMeetingForm')?.reset();
  if($('parentBookStudent'))$('parentBookStudent').value=studentId;
  if($('parentBookRole'))$('parentBookRole').value=recipientRole;
  if($('parentBookDate'))$('parentBookDate').value=dateKey;
  if($('parentBookCustomTime'))$('parentBookCustomTime').value=timeVal;
  if($('parentBookDuration'))$('parentBookDuration').value='30';
  if($('parentBookAutoIcs'))$('parentBookAutoIcs').checked=autoIcs;
  await loadParentBookRecipients();
  setStatus('Appointment booked! Your calendar notification is ready.');
  await loadParentMeetings();
  if(json?.meeting){
   showParentBookedBanner(json.meeting);
   if(autoIcs){
    const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
    downloadMeetingIcs(json.meeting,{schoolName:activeSchoolName,portalUrl:window.location.origin+'/parent.html'});
   }
  }
  showToast('Video call appointment booked & calendar notification (.ics) generated.',{type:'success',title:'Appointment Booked'});
 }catch(err){
  setStatus(err.message||'Could not book appointment.');
  showToast(err.message||'Could not book appointment.',{type:'error',title:'Booking Failed'});
 }finally{
  if(submitBtn)submitBtn.disabled=false;
 }
});

async function loadParentMeetings(){
 const token=await getSessionAccessToken();
 if(!token||!schoolId){parentMeetings=[];parentMeetingsStorage='supabase';renderParentMeetings();return;}
 const res=await fetch('/api/meetings',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
 const json=await res.json().catch(()=>({}));
 if(res.ok){
  parentMeetings=Array.isArray(json.meetings)?json.meetings:[];
  parentMeetingsStorage=json.storage||'supabase';
 }else{
  parentMeetings=[];
  parentMeetingsStorage='supabase';
 }
 syncParentAlertsBtn();
 renderParentMeetings();
 renderParentBookTimeSlots();
 parentReminderEngine.start();
}

function renderParentMeetings(){
 const listEl=$('parentMeetingsList');
 const noticeEl=$('parentMeetingsNotice');
 const calEl=$('parentSchedulerCalendar');
 const stripEl=$('parentUpcomingAlertStrip');
 const liveCount=parentMeetings.filter(m=>m.status==='live').length;
 $('parentMeetingsLiveDot')?.classList.toggle('hidden',liveCount===0);
 if($('parentMeetingsCount'))$('parentMeetingsCount').textContent=parentMeetings.length+' meeting'+(parentMeetings.length===1?'':'s');
 if(stripEl){
  stripEl.innerHTML=renderUpcomingNotificationStripHtml(parentMeetings,{scope:'parent'});
 }
 if(noticeEl){
  if(parentMeetingsStorage==='preview_fallback'){
   noticeEl.textContent='Meetings are currently stored in temporary preview memory until the latest Supabase meetings migration is applied.';
   noticeEl.classList.remove('hidden');
  }else{
   noticeEl.classList.add('hidden');
  }
 }
 if(calEl){
  calEl.innerHTML=renderSchedulerCalendarHtml({
   meetings:parentMeetings,
   year:parentSchedCalYear,
   month:parentSchedCalMonth,
   selectedDateKey:parentSchedSelectedDate,
   scopeAttr:'parent'
  });
 }
 if($('parentAgendaHeading')){
  if(parentSchedSelectedDate){
   const d=new Date(parentSchedSelectedDate+'T12:00:00');
   $('parentAgendaHeading').textContent='Meetings on '+d.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});
  }else{
   $('parentAgendaHeading').textContent='Scheduled meetings';
  }
 }
 if(!listEl)return;
 const visible=parentMeetings.filter(m=>{
  if(!parentSchedSelectedDate)return true;
  const dt=getMeetingDateObj(m);
  return dt&&toLocalDateKey(dt)===parentSchedSelectedDate;
 });
 if(!visible.length){
  listEl.innerHTML='<p class="muted">'+(parentSchedSelectedDate?'No meetings scheduled on this date. Pick a time slot on the left to book one for this day, or click "Show all dates".':'No meetings scheduled for your family right now. Use the scheduler on the left to book a 1-on-1 call with your child\'s class teacher or school administrator.')+'</p>';
  return;
 }
 const portalUrl=window.location.origin+'/parent.html';
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 listEl.innerHTML=visible.map(m=>{
  const childLabel=m.student_id?(children.find(c=>c.id===m.student_id)?.full_name||''):'';
  const statusLabel=m.status==='live'?'Live Now':m.status==='scheduled'?'Scheduled':m.status==='ended'?'Ended':'Cancelled';
  const modeLabel=m.external_url?'External Link':(m.call_mode==='audio'?'Audio-Only':'Video & Audio');
  const {durationMinutes,cleanDescription}=parseMeetingDurationAndDesc(m.description);
  const countdown=formatRelativeCountdown(m);
  const gcalUrl=buildGoogleCalendarUrl(m,{schoolName:activeSchoolName,portalUrl});
  const canParentCancel=m.status==='scheduled'&&m.audience_type==='direct_parent'&&m.target_user_id===user?.id;
  const actions=[];
  if(m.status==='live'){
   if(m.external_url){
    actions.push('<a class="btn btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">Join External Meeting</a>');
   }else{
    actions.push('<button type="button" class="btn-sm" data-parent-join-meeting="'+esc(m.id)+'">'+(m.call_mode==='audio'?'Join Audio Call':'Join Video Call')+'</button>');
   }
  }else if(m.status==='scheduled'){
   if(m.external_url){
    actions.push('<a class="btn secondary btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">View External Link</a>');
   }else{
    actions.push('<span class="muted" style="font-size:12px">Waiting for host to start…</span>');
   }
   actions.push('<button type="button" class="secondary btn-sm" data-parent-ics-meeting="'+esc(m.id)+'">Calendar Alert (.ics)</button>');
   actions.push('<a class="btn secondary btn-sm" href="'+esc(gcalUrl)+'" target="_blank" rel="noopener noreferrer">Google Cal</a>');
   if(canParentCancel){
    actions.push('<button type="button" class="secondary btn-sm" data-parent-cancel-meeting="'+esc(m.id)+'">Cancel</button>');
   }
  }
  return '<article class="sf-meeting-card is-'+esc(m.status)+'">'
   +'<div class="sf-meeting-card-top">'
   +'<div><h4>'+esc(m.title)+'</h4>'
   +'<div class="sf-meeting-meta"><span>'+esc(formatMeetingAudience(m.audience_type))+'</span>'
   +(childLabel?'<span>· '+esc(childLabel)+'</span>':'')
   +'<span>· '+esc(modeLabel)+'</span>'
   +'<span>· '+esc(durationMinutes)+' min</span></div></div>'
   +'<div class="sf-meeting-badges"><span class="sf-meeting-status is-'+esc(m.status)+'">'+esc(statusLabel)+'</span>'
   +(m.status==='scheduled'&&countdown?'<span class="sf-meeting-countdown">'+esc(countdown)+'</span>':'')
   +'</div>'
   +'</div>'
   +(cleanDescription?'<p class="sf-meeting-desc">'+esc(cleanDescription)+'</p>':'')
   +'<div class="sf-meeting-foot">'
   +'<small class="muted">Hosted by '+esc(m.host_name||'School Staff')+' · '+esc(formatMeetingTime(m.started_at||m.scheduled_for||m.created_at))+'</small>'
   +(actions.length?'<div class="sf-meeting-actions">'+actions.join('')+'</div>':'')
   +'</div>'
   +'</article>';
 }).join('');
}

$('parentSchedulerCalendar')?.addEventListener('click',e=>{
 const navBtn=e.target.closest('button[data-sched-nav]');
 if(navBtn){
  const dir=navBtn.dataset.schedNav;
  if(dir==='prev'){
   parentSchedCalMonth-=1;
   if(parentSchedCalMonth<0){parentSchedCalMonth=11;parentSchedCalYear-=1;}
  }else if(dir==='next'){
   parentSchedCalMonth+=1;
   if(parentSchedCalMonth>11){parentSchedCalMonth=0;parentSchedCalYear+=1;}
  }else if(dir==='today'){
   const now=new Date();
   parentSchedCalYear=now.getFullYear();
   parentSchedCalMonth=now.getMonth();
   parentSchedSelectedDate=toLocalDateKey(now);
   if($('parentBookDate'))$('parentBookDate').value=parentSchedSelectedDate;
   renderParentBookTimeSlots();
  }
  renderParentMeetings();
  return;
 }
 const clearBtn=e.target.closest('button[data-sched-clear]');
 if(clearBtn){
  parentSchedSelectedDate='';
  renderParentMeetings();
  return;
 }
 const dayBtn=e.target.closest('button[data-sched-date]');
 if(dayBtn){
  const key=dayBtn.dataset.schedDate||'';
  parentSchedSelectedDate=parentSchedSelectedDate===key?'':key;
  if(key&&$('parentBookDate')){
   $('parentBookDate').value=key;
   renderParentBookTimeSlots();
  }
  renderParentMeetings();
 }
});

async function joinParentMeetingById(meetingId,btn){
 const meeting=parentMeetings.find(m=>m.id===meetingId);
 if(!meeting||meeting.status!=='live')return;
 if(btn)btn.disabled=true;
 try{
  const parentDisplayName=user?.user_metadata?.full_name||(user?.email?user.email.split('@')[0]:'Parent');
  const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
  await openMeetingRoom({
   db,
   meeting,
   participant:{userId:user?.id||'',name:parentDisplayName,role:'parent'},
   isHost:false,
   schoolName:activeSchoolName,
   onLeave:()=>{loadParentMeetings().catch(()=>{});}
  });
 }catch(err){
  message(err.message||'Could not join virtual classroom.','error');
 }finally{
  if(btn)btn.disabled=false;
 }
}

$('parentUpcomingAlertStrip')?.addEventListener('click',async e=>{
 const icsBtn=e.target.closest('button[data-alert-ics]');
 if(icsBtn){
  const m=parentMeetings.find(x=>x.id===icsBtn.dataset.alertIcs);
  if(m){
   const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
   downloadMeetingIcs(m,{schoolName:activeSchoolName,portalUrl:window.location.origin+'/parent.html'});
   showToast('Calendar alert (.ics) downloaded with 15m & 5m reminders.',{type:'success',title:'Saved to calendar'});
  }
  return;
 }
 const joinBtn=e.target.closest('button[data-alert-join]');
 if(joinBtn){
  await joinParentMeetingById(joinBtn.dataset.alertJoin,joinBtn);
 }
});

$('parentRefreshMeetingsBtn')?.addEventListener('click',()=>loadParentMeetings().catch(e=>message(e.message||'Could not refresh meetings.','error')));
$('parentMeetingsList')?.addEventListener('click',async e=>{
 const icsBtn=e.target.closest('button[data-parent-ics-meeting]');
 if(icsBtn){
  const meeting=parentMeetings.find(m=>m.id===icsBtn.dataset.parentIcsMeeting);
  if(meeting){
   const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
   downloadMeetingIcs(meeting,{schoolName:activeSchoolName,portalUrl:window.location.origin+'/parent.html'});
   showToast('Calendar alert (.ics) downloaded with 15m & 5m reminders.',{type:'success',title:'Saved to calendar'});
  }
  return;
 }
 const cancelBtn=e.target.closest('button[data-parent-cancel-meeting]');
 if(cancelBtn){
  const meeting=parentMeetings.find(m=>m.id===cancelBtn.dataset.parentCancelMeeting);
  if(!meeting)return;
  const ok=await openConfirmModal({title:'Cancel booked appointment?',message:'Cancel "'+meeting.title+'" with '+(meeting.host_name||'School Staff')+'?',confirmLabel:'Cancel appointment',danger:true});
  if(!ok)return;
  cancelBtn.disabled=true;
  try{
   const token=await getSessionAccessToken();
   const res=await fetch('/api/meetings',{
    method:'POST',
    headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json','x-schoolflow-school-id':schoolId||''},
    body:JSON.stringify({action:'cancel_parent_appointment',id:meeting.id})
   });
   const json=await res.json().catch(()=>({}));
   if(!res.ok)throw new Error(json.error||'Could not cancel appointment.');
   await loadParentMeetings();
   showToast('Appointment cancelled.',{type:'info',title:'Meetings'});
  }catch(err){
   message(err.message||'Could not cancel appointment.','error');
  }finally{
   cancelBtn.disabled=false;
  }
  return;
 }
 const btn=e.target.closest('button[data-parent-join-meeting]');
 if(!btn)return;
 await joinParentMeetingById(btn.dataset.parentJoinMeeting,btn);
});

function chatStatus(t){$('chatStatus').textContent=t||''}
function closeChatChannel(){if(chatChannel){db.removeChannel(chatChannel);chatChannel=null}}
function formatParentConvType(t){
 const map={parent_teacher:'Parent–Teacher',parent_admin:'Parent–Admin',school_community:'School Community'};
 return map[t]||String(t||'').replaceAll('_',' ');
}
function renderParentConversationList(){
 const q=($('parentChatSearch')?.value||'').trim().toLowerCase();
 const rows=q
  ?parentConversationsCache.filter(x=>String(x.subject||'').toLowerCase().includes(q)||String(x.conversation_type||'').toLowerCase().includes(q))
  :parentConversationsCache;
 $('conversationList').innerHTML=rows.length?rows.map(x=>'<button type="button" class="chat-item '+(x.id===activeConversation?'active':'')+'" data-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong><br><small class="sf-chat-badge sf-chat-badge-'+esc(x.conversation_type)+'">'+esc(formatParentConvType(x.conversation_type))+'</small></button>').join(''):'<p class="notice">'+(q?'No conversations match your search.':'No conversations yet.')+'</p>';
}
$('parentChatSearch')?.addEventListener('input',renderParentConversationList);
async function loadConversations(){
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id,updated_at').eq('school_id',schoolId).order('updated_at',{ascending:false});
 if(error)throw error;
 parentConversationsCache=data||[];
 renderParentConversationList();
}
async function loadParentChatRecipients(){
 const studentId=$('chatStudent')?.value||'';
 const table=chatMode==='parent_teacher'?'teacher':'admin';
 $('chatRecipient').innerHTML='<option value="">Loading recipients…</option>';
 if($('parentChatRuleNote')){
  $('parentChatRuleNote').textContent=table==='teacher'
   ?'Only teachers assigned to the selected child\'s class can be messaged here.'
   :'Message your school administrator privately about enrollment, fees, or general school matters.';
 }
 let rows=null;
 try{
  const {data,error}=await db.rpc('schoolflow_parent_message_recipients_for_student',{
   p_role:table,
   p_student_id:studentId||null,
   p_school_id:schoolId||null
  });
  if(!error&&Array.isArray(data))rows=data;
 }catch{}
 if(rows===null){
  // Backwards-compatible fallback if the latest SQL migration is not applied yet:
  const {data,error}=await db.rpc('schoolflow_parent_message_recipients',{p_role:table});
  if(error)throw error;
  rows=Array.isArray(data)?data:[];
  // Client-side guard: if teacher mode and we know the selected child's class teacher, restrict to them!
  if(table==='teacher'&&studentId){
   const selectedChild=children.find(c=>c.id===studentId);
   if(selectedChild?.class_id){
    try{
     const {data:cls}=await db.from('classes').select('teacher_id').eq('id',selectedChild.class_id).maybeSingle();
     if(cls?.teacher_id){
      rows=rows.filter(r=>r.id===cls.teacher_id);
     }
    }catch{}
   }
  }
 }
 chatRecipients=rows||[];
 $('chatRecipient').innerHTML=chatRecipients.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.full_name)+'</option>').join('')
  ||'<option value="">'+(table==='teacher'?'No teacher is assigned to this child\'s class yet':'No school administrators available')+'</option>';
}
async function startNewChat(type){
 chatMode=type;$('newConversation').classList.remove('hidden');$('chatActive').classList.add('hidden');
 $('chatStudent').innerHTML=children.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.full_name)+'</option>').join('');
 await loadParentChatRecipients();
}
$('chatStudent')?.addEventListener('change',()=>{
 if(!$('newConversation')?.classList.contains('hidden')){
  loadParentChatRecipients().catch(e=>chatStatus(e.message));
 }
});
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
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(avgPct!==null&&avgPct>=70?'is-good':avgPct!==null&&avgPct<50?'is-alert':'is-neutral')+'"><span class="sf-insight-tag">What these scores mean</span><p>'+(topSubj?'Strongest subject: <strong>'+esc(topSubj.subject)+' ('+esc(topSubj.percentage)+'%)</strong>. ':'')+(lowSubj&&Number(lowSubj.percentage)<65?'Area to encourage at home: <strong>'+esc(lowSubj.subject)+' ('+esc(lowSubj.percentage)+'%)</strong>. ':'')+'School grading scale: <strong>'+esc(formatGradingScaleSummary(parentGradingScale))+'</strong>.</p></div></div>')
  : '';
 // Multi-Term Academic History grouped by Child + Academic Year + Term
 const termGroups=new Map();
 for(const r of results){
  const key=[r.student_id,r.academic_year||'Session',r.term||'Term'].join('||');
  if(!termGroups.has(key))termGroups.set(key,{studentId:r.student_id,year:r.academic_year||'Session',term:r.term||'Term',scores:[]});
  if(Number.isFinite(Number(r.percentage)))termGroups.get(key).scores.push(Number(r.percentage));
 }
 const termHistoryRows=[...termGroups.values()].sort((a,b)=>String(b.year).localeCompare(String(a.year))||String(a.term).localeCompare(String(b.term)));
 const termHistoryHtml=termHistoryRows.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Multi-term academic history</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Academic Year</th><th>Term</th><th class="sf-num">Subjects</th><th class="sf-num">Term Average</th><th>Grade</th></tr></thead><tbody>'
   +termHistoryRows.map(g=>{
    const avg=g.scores.length?g.scores.reduce((a,b)=>a+b,0)/g.scores.length:NaN;
    return '<tr><td>'+esc(childName(g.studentId))+'</td><td>'+esc(g.year)+'</td><td>'+esc(g.term)+'</td><td class="sf-num">'+g.scores.length+'</td><td class="sf-num">'+(Number.isFinite(avg)?avg.toFixed(1)+'%':'—')+'</td><td><strong>'+esc(gradeForPercentage(avg,parentGradingScale))+'</strong></td></tr>';
   }).join('')
   +'</tbody></table></div></div>')
  :'';
 const affectiveHtml=affectiveRatings.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Character, Psychomotor Ratings &amp; Remarks</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th class="sf-num">Punctuality</th><th class="sf-num">Neatness</th><th class="sf-num">Attentiveness</th><th>Teacher &amp; Principal Remarks</th></tr></thead><tbody>'
   +affectiveRatings.map(af=>'<tr><td>'+esc(childName(af.student_id))+'</td><td>'+esc(af.academic_year)+' / '+esc(af.term)+'</td><td class="sf-num">'+esc(af.punctuality||'—')+'/5</td><td class="sf-num">'+esc(af.neatness||'—')+'/5</td><td class="sf-num">'+esc(af.attentiveness||'—')+'/5</td><td>'+(af.teacher_comment?'<div><strong>Teacher:</strong> '+esc(af.teacher_comment)+'</div>':'')+(af.principal_comment?'<div><strong>Principal:</strong> '+esc(af.principal_comment)+'</div>':'')+'</td></tr>').join('')
   +'</tbody></table></div></div>')
  :'';
 $('results').innerHTML='<h2>Academic results</h2>'+resultsStrip+resInsight+(results.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Subject</th><th>Score</th><th>Grade</th><th>Remarks</th></tr></thead><tbody>'+results.map(x=>'<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td>'+esc(x.subject)+'</td><td class="sf-num">'+esc(x.total_score)+' / '+esc(x.total_max)+' ('+esc(x.percentage)+'%)</td><td><strong>'+esc(x.grade||gradeForPercentage(x.percentage,parentGradingScale))+'</strong></td><td>'+esc(x.remarks||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>No results have been published for your linked children yet.</p>')+termHistoryHtml+affectiveHtml;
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
   const rawW=gradeWeightings.find(w=>w.class_id===c.class_id)||null;
   const childW=normalizeGradeWeighting(rawW);
   const gwHtml='<div class="sf-gw-parent-card">'
    +'<div class="sf-gw-parent-head"><strong>Class grade weightings</strong><span class="sf-num">'+esc(formatWeightingSummary(childW))+'</span></div>'
    +renderWeightingBarHtml(childW)
    +'<div class="sf-gw-legend">'
    +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-tests"></span>Tests: <strong>'+childW.testsPct+'%</strong></span>'
    +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-homework"></span>Homework: <strong>'+childW.homeworkPct+'%</strong></span>'
    +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-exams"></span>Exams: <strong>'+childW.examsPct+'%</strong></span>'
    +'</div></div>';
   const ttHtml=childTt.length
    ?('<div class="sf-timetable-grid">'+DAYS.map(d=>{
      const slots=childTt.filter(x=>x.day_of_week===d).sort((a,b)=>String(a.start_time||'').localeCompare(String(b.start_time||'')));
      return '<div class="sf-tt-day-col"><h4>'+esc(d)+'</h4>'+(slots.length?slots.map(s=>{
       const meta=[s.teacher_name,s.room?('Room: '+s.room):''].filter(Boolean).join(' · ');
       return '<div class="sf-tt-slot"><div class="sf-tt-time sf-num">'+esc(s.start_time)+' – '+esc(s.end_time)+'</div><strong>'+esc(s.subject)+'</strong>'+(meta?'<small class="muted">'+esc(meta)+'</small>':'')+'</div>';
      }).join(''):'<p class="muted" style="font-size:12px;margin:4px 0 0">No classes</p>')+'</div>';
     }).join('')+'</div>')
    :'<p class="muted">No weekly timetable published for this class yet.</p>';
   const hwHtml=childHw.length
    ?('<div class="list">'+childHw.map(h=>{
      const subRow=homeworkSubmissions.find(s=>s.homework_id===h.id&&s.student_id===c.id);
      const status=normalizeHomeworkStatus(subRow?.status||'pending');
      const overdue=status==='pending'&&isHomeworkOverdue(h.due_date);
      const badgeLabel=status==='submitted'?'Submitted ✓':status==='missing'?'Missing':status==='excused'?'Excused':overdue?'Past due':'Pending';
      const badgeStyle=status==='submitted'?'border-color:#86efac;color:#15803d':(status==='missing'||overdue)?'border-color:#fca5a5;color:#b91c1c':'';
      return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(h.subject)+' · '+esc(h.title)+'</strong><br><small>Due: <strong class="sf-num">'+esc(h.due_date)+'</strong>'+(h.posted_by_name?' · '+esc(h.posted_by_name):'')+'</small>'+(h.instructions?'<br><small>'+esc(h.instructions)+'</small>':'')+'</div><span class="status" style="'+badgeStyle+'">'+esc(badgeLabel)+'</span></div>';
     }).join('')+'</div>')
    :'<p class="muted">No homework assignments posted for this class yet.</p>';
   const printBtn=childTt.length?'<button type="button" class="secondary btn-sm" data-parent-print-tt="'+esc(c.id)+'">Print Timetable</button>':'';
   return '<div class="sub-section" style="margin-top:16px"><div class="row-tight" style="justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px"><h3 style="margin:0">'+esc(c.full_name)+' — Grading &amp; Weekly Timetable</h3>'+printBtn+'</div>'+gwHtml+ttHtml+'<h3 style="margin-top:16px">Homework &amp; Deadlines</h3>'+hwHtml+'</div>';
  }).join(''):'<p class="muted">Link your child\'s account to view class grade weightings, timetables, and homework.</p>';
  const acadFallbackNotice=academicsStorageMode==='preview_fallback'
   ?'<div class="message warning" style="margin-bottom:12px">Timetable &amp; Homework database tables are not yet active in this environment. Entries shown here are temporary preview data.</div>'
   :'';
  $('academics').innerHTML='<h2>Academics, Timetable &amp; Homework</h2><p class="muted" style="margin-top:0">Class grading rules, weekly Mon–Fri schedules, and active homework deadlines posted by your child\'s teachers.</p>'+acadFallbackNotice+acadHtml;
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
 const proofsListHtml=feeProofs.length?('<div class="sub-section" style="margin-top:18px"><h3 style="margin-bottom:8px">Submitted bank-transfer proofs</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Term</th><th>Amount</th><th>Bank &amp; Reference</th><th>Status</th></tr></thead><tbody>'+feeProofs.map(p=>'<tr><td>'+esc(childName(p.student_id))+'</td><td>'+esc(p.academic_year)+' / '+esc(p.term)+'</td><td class="sf-num">'+money(p.amount_ngn)+'</td><td>'+esc(p.sender_bank)+' · <span class="sf-mono">'+esc(p.transfer_reference)+'</span><br><small class="muted">'+esc(p.sender_name)+' · '+esc(p.transfer_date)+'</small></td><td><span class="fee-status fee-'+(p.status==='approved'?'paid':p.status==='rejected'?'unpaid':'part_payment')+'">'+esc(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Pending review')+'</span>'+(p.review_note?'<br><small class="muted">'+esc(p.review_note)+'</small>':'')+'</td></tr>').join('')+'</tbody></table></div></div>'):'';
 const pendingProofCount=feeProofs.filter(p=>p.status==='pending').length;
 const feeInsight=fees.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(feeBalTotal===0?'is-good':'is-neutral')+'"><span class="sf-insight-tag">Payment guide</span><p>'+(feeBalTotal===0?'All recorded school fee balances are fully settled.':('<strong>'+money(feeBalTotal)+'</strong> remaining across recorded bills. Transfer directly to your school\'s bank account and tap <strong>Submit transfer proof</strong> so the bursar can credit your balance with zero transaction charges.'))+(pendingProofCount>0?' You have <strong>'+pendingProofCount+' pending proof'+(pendingProofCount===1?'':'s')+'</strong> under school review.':'')+'</p></div></div>')
  : '';
 $('fees').innerHTML='<h2>School fees</h2><p class="notice" style="margin:0 0 12px">Parent Portal access is <strong>100% free for parents</strong>. After transferring to your school\'s bank account, upload your transfer reference below for quick verification and receipt issuance.</p>'+feeStrip+feeInsight+proofFormHtml+(fees.length?'<div class="tablewrap"><table><thead><tr><th>Student</th><th>Year / Term</th><th class="sf-num">Amount due</th><th class="sf-num">Paid</th><th class="sf-num">Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>'+fees.map(x=>{const paidAmt=Math.max(0,Number(x.amount_paid||0));const bal=Math.max(0,Number(x.amount_due||0)-paidAmt);const acts=[];if(bal>0)acts.push('<button type="button" class="secondary btn-sm" data-open-proof="'+esc(x.id)+'">Submit transfer proof</button>');if(paidAmt>0)acts.push('<button type="button" class="secondary btn-sm" data-parent-print-receipt="'+esc(x.id)+'">Print receipt</button>');return '<tr><td>'+esc(childName(x.student_id))+'</td><td>'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td class="sf-num">'+money(x.amount_due)+'</td><td class="sf-num">'+money(paidAmt)+'</td><td class="sf-num">'+money(bal)+'</td><td><span class="fee-status fee-'+esc(x.payment_status||'unpaid')+'">'+esc((x.payment_status||'unpaid').replace('_',' '))+'</span></td><td><div class="row-tight" style="flex-wrap:wrap;gap:6px">'+(acts.join('')||'<span class="muted">—</span>')+'</div></td></tr>'}).join('')+'</tbody></table></div>':'<p>No fee records available yet.</p>')+proofsListHtml;
}
$('academics')?.addEventListener('click',async e=>{
 const printBtn=e.target.closest('button[data-parent-print-tt]');
 if(!printBtn)return;
 const child=children.find(c=>c.id===printBtn.dataset.parentPrintTt);
 if(!child)return;
 const entries=timetables.filter(t=>t.class_id===child.class_id);
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 const title=child.full_name+' Weekly Timetable';
 const html=buildPrintableTimetableHtml({schoolName:activeSchoolName,title,entries});
 try{
  await printHtmlDocument({title,bodyHtml:html});
 }catch(err){message(err.message||'Could not open timetable print preview.','error')}
});
$('fees')?.addEventListener('click',async e=>{
 const printBtn=e.target.closest('[data-parent-print-receipt]');
 if(printBtn){
  const rec=fees.find(f=>f.id===printBtn.dataset.parentPrintReceipt);
  if(!rec)return;
  const stu=children.find(c=>c.id===rec.student_id);
  const schoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow School';
  const due=Math.max(0,Number(rec.amount_due||0));
  const paid=Math.max(0,Number(rec.amount_paid||0));
  const bal=Math.max(0,due-paid);
  const issued=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const receiptNo='SF-RCP-'+String(rec.id||'').slice(0,8).toUpperCase();
  const bodyHtml=`
   <div style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:20px auto;padding:24px;border:1px solid #cbd5e1;border-radius:10px;color:#0f172a">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px">
     <div><h1 style="margin:0;font-size:20px">${esc(schoolName)}</h1><p style="margin:4px 0 0;color:#475569;font-size:13px">Official School Fee Payment Receipt</p></div>
     <div style="text-align:right;font-size:12px;color:#475569"><strong>Receipt #: ${esc(receiptNo)}</strong><br>Issued: ${esc(issued)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px">
     <tr><td style="padding:6px 0;color:#64748b">Student Name</td><td style="padding:6px 0;font-weight:700;text-align:right">${esc(stu?.full_name||'Student')}</td></tr>
     <tr><td style="padding:6px 0;color:#64748b">Admission ID</td><td style="padding:6px 0;text-align:right">${esc(stu?.student_code||'—')}</td></tr>
     <tr><td style="padding:6px 0;color:#64748b">Academic Session &amp; Term</td><td style="padding:6px 0;text-align:right">${esc((rec.academic_year||'')+' · '+(rec.term||''))}</td></tr>
     <tr style="border-top:1px solid #e2e8f0"><td style="padding:8px 0;color:#64748b">Total Fee Billed</td><td style="padding:8px 0;text-align:right;font-variant-numeric:tabular-nums">${esc(money(due))}</td></tr>
     <tr><td style="padding:8px 0;font-weight:700">Total Amount Paid</td><td style="padding:8px 0;font-weight:700;color:#15803d;text-align:right;font-variant-numeric:tabular-nums">${esc(money(paid))}</td></tr>
     <tr><td style="padding:8px 0;color:#64748b">Remaining Balance</td><td style="padding:8px 0;font-weight:700;text-align:right;font-variant-numeric:tabular-nums">${esc(money(bal))}</td></tr>
     <tr><td style="padding:8px 0;color:#64748b">Payment Status</td><td style="padding:8px 0;text-align:right;text-transform:capitalize">${esc(String(rec.payment_status||'unpaid').replace('_',' '))}</td></tr>
    </table>
    <p style="margin:14px 0 0;font-size:12px;color:#64748b;border-top:1px dashed #cbd5e1;padding-top:10px">Generated securely from the SchoolFlow Parent Portal. Verify status directly with the school bursar office if required.</p>
   </div>`;
  try{
   await printHtmlDocument({title:'Fee Receipt '+receiptNo,bodyHtml});
  }catch(err){message(err.message||'Could not open receipt print preview.','error')}
  return;
 }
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
$('signOut').addEventListener('click',async()=>{closeParentUserMenu();closeChatChannel();closeParentAttendanceChannel();resetMapsAvailabilityCache();await db.auth.signOut();user=null;applySchoolBrandLogo({logoDataUrl:'',defaultName:'SchoolFlow',updateBrandName:true});showApp(false);applyParentFeatureFlags().catch(()=>{});message('You have signed out.')});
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
  $('parentCampusAddress').textContent=campus?.formattedAddress||'No campus address saved on this device yet. Enter your school address below to get quick directions.';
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

const parentAnnouncementTicker=mountAnnouncementTicker({
 containerEl:$('parentAnnouncementTicker'),
 db,
 getSchoolId:()=>schoolId||'',
 portal:'parent',
 getCanManage:()=>false,
 getAccessToken:getSessionAccessToken,
 onToast:(text,opts)=>showToast(text,opts)
});

db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('auth').classList.add('hidden');$('dashboard').classList.add('hidden');$('recoveryView').classList.remove('hidden');message('Choose a new password to finish recovering your account.');return}if(recoveryMode)return;if(session)setTimeout(()=>load().catch(e=>message(e.message||'Unable to load parent data. Check database permissions.','error')),0);else{closeParentAttendanceChannel();closeChatChannel();closeActiveMeetingRoom();parentReminderEngine.stop();parentAnnouncementTicker.clear();resetMapsAvailabilityCache();user=null;parentMeetings=[];$('parentBookedNotifyBanner')?.classList.add('hidden');showApp(false);applyParentFeatureFlags().catch(()=>{})}});
mountPwaInstallPrompt($('installParentPwaBtn'),{onInstalled:()=>message('SchoolFlow Parent App installed on your device.','success')});
applyParentFeatureFlags().catch(()=>{});
load().catch(e=>message(e.message||'Unable to load parent data. Database permissions may not be configured yet.','error'))
