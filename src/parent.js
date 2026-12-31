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
import { buildFeePaymentReceiptModel } from "./finance-export-utils.js";
import { downloadFeePaymentReceiptPdf } from "./finance-pdf-export.js";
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
import { mountNotificationCenter, sanitizeMeetingExternalUrl } from "./notifications-center.js";
import { mountDailyPlanner } from "./daily-planner-ui.js";
import { mountSchoolCalendar } from "./school-calendar-ui.js";
import {
 computeParentFinancialDashboard,
 renderPaidVsOutstandingSvgChart,
 renderTermComparisonSvgChart,
} from "./parent-finance-utils.js";
import {
 buildMultiTermAcademicHistory,
 renderAcademicHistoryTrendHtml,
 buildPrintableReportCardHtml,
} from "./report-card-utils.js";
import { initPhotoShowcases } from "./photo-showcase.js";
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

import {
 sanitizeStudentPhotoUrl,
 getStudentInitials,
 scopeRecordsToChild,
 scopeConversationsToChild,
 scopeMeetingsToChild,
 computeFamilyFeeOverview,
 buildPaymentBreakdown,
 buildAttendanceAlerts,
 buildAcademicUpdates,
 buildParentHomeworkSummary,
 buildParentActionableAlerts,
 buildParentTodayBriefing,
} from "./parent-family-utils.js";
import { mountSchoolFlowLearn } from "./learn-library.jsx";
import { initThemeToggle } from "./theme-toggle.js";
import { mountParentRadioReceiver } from "./radio-ui.js";

installMapsQuotaDefense();
initPhotoShowcases();
initThemeToggle();

// Use production Supabase on production builds or canonical live hosts; Vercel previews, staging hosts, and local dev use staging.
const PROD_HOSTS=['mento-schoolflow.vercel.app','mento-schoolflow-mento-solutions.vercel.app','mento-schoolflow-git-main-mento-solutions.vercel.app'];
const currentHostname=String(window.location.hostname||'').toLowerCase();
const isKnownProdHost=PROD_HOSTS.includes(currentHostname);
const isReadOnlyProdPreview=typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__!=='undefined'&&__SCHOOLFLOW_READ_ONLY_PREVIEW__;
const isStagingOrLocalHost=!isKnownProdHost&&(currentHostname==='localhost'||currentHostname==='127.0.0.1'||currentHostname.endsWith('.run.app')||currentHostname.endsWith('.vercel.app')||currentHostname.includes('staging')||currentHostname.includes('preview')||currentHostname.includes('-git-'));
const isProductionHost=!isStagingOrLocalHost&&(__SCHOOLFLOW_ENV__==='production'||(__SCHOOLFLOW_ENV__!=='preview'&&isKnownProdHost));
const rawConfiguredUrl=typeof __SCHOOLFLOW_SUPABASE_URL__==='string'?__SCHOOLFLOW_SUPABASE_URL__.trim():'';
const rawConfiguredKey=typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__==='string'?__SCHOOLFLOW_SUPABASE_ANON_KEY__.trim():'';
const blockLeakedProdConfig=!isReadOnlyProdPreview&&(isStagingOrLocalHost||__SCHOOLFLOW_ENV__==='preview')&&rawConfiguredUrl.includes('rkwcfkkckfitcgvstekr.supabase.co');
const SUPABASE_URL=(blockLeakedProdConfig?'':rawConfiguredUrl)||(isProductionHost?'https://rkwcfkkckfitcgvstekr.supabase.co':'https://jzrxzbejnudzkhbjyxai.supabase.co');
const SUPABASE_PUBLISHABLE_KEY=(blockLeakedProdConfig?'':rawConfiguredKey)||(isProductionHost?'sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC':'sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o');
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{...schoolFlowSupabaseClientOptions(SUPABASE_URL),auth:{storageKey:'schoolflow-parent-auth-token'}});
const getSessionAccessToken=async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||''};
setAiAuthTokenProvider(getSessionAccessToken);
setMapsAuthTokenProvider(getSessionAccessToken);
let featureFlags={aiChat:false,aiChatReady:false,aiTranscribe:false,maps:false};
const $=id=>document.getElementById(id);let user=null,children=[],results=[],affectiveRatings=[],parentReportCards=[],fees=[],feePayments=[],feeProofs=[],attendance=[],timetables=[],homework=[],homeworkSubmissions=[],gradeWeightings=[],parentGradingScale=normalizeGradingScale(DEFAULT_GRADING_SCALE),academicsStorageMode='supabase',parentMeetings=[],parentMeetingsStorage='supabase',parentAnnouncements=[],parentAnnouncementsFilter='active',selectedChildId='all',classNameById=new Map(),schoolId=null,activeConversation=null,chatChannel=null,parentAttendanceChannel=null,chatMode='parent_teacher',chatRecipients=[],parentConversationsCache=[],pendingChatMessageId=null,recoveryMode=false,activeProofFeeId=null,pendingPaymentBreakdown=null;
let parentSchools=[],preferredParentSchoolId=null,parentSchoolCurrency={code:'NGN',symbol:'₦'},parentSchoolBankInfo=null;
let parentPushSubscribed=false,parentPushVapidKey='',parentPushAlertsCache=[],parentPushPollTimer=null;
let parentRadioSummary={isLive:false,unreadCount:0,totalCount:0,latestBroadcast:null};
const parentShownPushAlertIds=new Set();
const PARENT_LAST_PAYER_KEY='sf_parent_last_payer';
function readParentLastPayer(){
 try{
  const raw=localStorage.getItem(PARENT_LAST_PAYER_KEY);
  const parsed=raw?JSON.parse(raw):null;
  return {senderName:String(parsed?.senderName||'').slice(0,140),senderBank:String(parsed?.senderBank||'').slice(0,100)};
 }catch{return {senderName:'',senderBank:''}}
}
function saveParentLastPayer(senderName,senderBank){
 try{
  localStorage.setItem(PARENT_LAST_PAYER_KEY,JSON.stringify({senderName:String(senderName||'').trim().slice(0,140),senderBank:String(senderBank||'').trim().slice(0,100)}));
 }catch{/* ignore storage errors */}
}
function updateParentMobileNavBadges(briefing){
 const feesBadge=$('parentMobileFeesBadge');
 const menuBadge=$('parentMobileMenuBadge');
 const counts=briefing?.counts||{};
 if(feesBadge){
  if(counts.rejectedProofs>0){
   feesBadge.textContent='!';
   feesBadge.classList.remove('hidden','is-dot');
   feesBadge.classList.add('is-urgent');
  }else if(counts.totalOutstanding>0){
   feesBadge.textContent='';
   feesBadge.classList.remove('hidden','is-urgent');
   feesBadge.classList.add('is-dot');
  }else{
   feesBadge.textContent='';
   feesBadge.classList.add('hidden');
   feesBadge.classList.remove('is-urgent','is-dot');
  }
 }
 if(menuBadge){
  const total=Number(counts.totalUpdatesCount)||0;
  if(counts.liveBroadcast){
   menuBadge.textContent='LIVE';
   menuBadge.classList.remove('hidden','is-dot');
   menuBadge.classList.add('is-urgent');
  }else if(total>0){
   menuBadge.textContent=total>9?'9+':String(total);
   menuBadge.classList.remove('hidden','is-urgent','is-dot');
  }else{
   menuBadge.textContent='';
   menuBadge.classList.add('hidden');
   menuBadge.classList.remove('is-urgent','is-dot');
  }
 }
}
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
const PARENT_TAB_LABELS={overview:'Dashboard',planner:'Family Daily Planner',calendar:'School Calendar',children:'My Children',attendance:'Attendance',results:'Academic Results',academics:'Timetable & Homework',learn:'SchoolFlow Learn',fees:'School Fees & Receipts',announcements:'Announcements',radio:'School Broadcasts',messages:'Teacher Messages',meetings:'School Meetings',campus:'School Information'};
let unmountParentLearn=null,parentLearnMountedSchoolId='',parentRadioActiveSchoolId='';
async function syncParentLearnAvailability(){
 const navBtn=$('parentLearnNavBtn');
 if(!navBtn||!schoolId){navBtn?.classList.add('hidden');return;}
 try{
  const token=await getSessionAccessToken();
  if(!token){navBtn.classList.add('hidden');return;}
  const res=await fetch('/api/learn?view=entitlement',{
   headers:{Authorization:'Bearer '+token,Accept:'application/json','X-SchoolFlow-Portal':'parent','X-SchoolFlow-School-Id':schoolId}
  });
  const json=await res.json().catch(()=>({}));
  const visible=Boolean(res.ok&&json?.entitled&&json?.parentAccessEnabled);
  navBtn.classList.toggle('hidden',!visible);
  if(!visible&&typeof unmountParentLearn==='function'){
   unmountParentLearn();
   unmountParentLearn=null;
   parentLearnMountedSchoolId='';
  }
 }catch(_e){
  navBtn.classList.add('hidden');
 }
}
function mountParentLearnLibrary(){
 const root=$('parentLearnRoot');
 if(!root||!schoolId)return;
 if(parentLearnMountedSchoolId===schoolId&&typeof unmountParentLearn==='function')return;
 if(typeof unmountParentLearn==='function'){
  unmountParentLearn();
  unmountParentLearn=null;
 }
 parentLearnMountedSchoolId=schoolId;
 unmountParentLearn=mountSchoolFlowLearn(root,{
  portalMode:'parent',
  getAccessToken:getSessionAccessToken,
  getSchoolId:()=>schoolId||'',
  getUserName:()=>user?.user_metadata?.full_name||user?.email||'',
  getUserId:()=>user?.id||'',
  onNotify:(text,type)=>showToast(text,{type:type||'info'}),
 });
}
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
$('parentMobileMenuTrigger')?.addEventListener('click',e=>{e.stopPropagation();openParentMobileSidebar()});
$('closeParentSidebarBtn')?.addEventListener('click',e=>{e.stopPropagation();closeParentMobileSidebar()});
$('parentSidebarBackdrop')?.addEventListener('click',e=>{e.stopPropagation();closeParentMobileSidebar()});
$('parentSidebar')?.addEventListener('click',e=>e.stopPropagation());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('parentSidebar')?.classList.contains('mobile-open'))closeParentMobileSidebar()});
parentMobileMq.addEventListener?.('change',e=>{if(!e.matches)closeParentMobileSidebar()});
function setParentTab(tab){
 const targetTab=PARENT_TAB_LABELS[tab]?tab:'overview';
 closeParentMobileSidebar();
 document.querySelectorAll('[data-tab]').forEach(x=>{const isCur=x.dataset.tab===targetTab;x.classList.toggle('active',isCur);if(isCur)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
 document.querySelectorAll('[data-mobile-tab]').forEach(x=>{const isCur=x.dataset.mobileTab===targetTab;x.classList.toggle('active',isCur);if(isCur)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current');});
 ['overview','planner','calendar','children','results','attendance','academics','learn','fees','announcements','radio','messages','meetings','campus'].forEach(id=>$(id)?.classList.toggle('hidden',id!==targetTab));
 const crumb=$('parentActiveCrumb');
 if(crumb){const strong=crumb.querySelector('strong');if(strong)strong.textContent=PARENT_TAB_LABELS[targetTab]||'Parent Portal';}
 if(targetTab==='planner'){if(typeof parentDailyPlannerController!=='undefined')parentDailyPlannerController.refresh().catch(()=>{});}
 if(targetTab==='calendar'){if(typeof parentCalendarController!=='undefined')parentCalendarController.refresh().catch(()=>{});}
 if(targetTab==='learn'){mountParentLearnLibrary();}
 if(targetTab==='radio'){if(typeof parentRadioController!=='undefined')parentRadioController.refresh().catch(()=>{});}
 if(targetTab==='meetings'){prepareParentBookForm();loadParentMeetings().catch(e=>message(e.message||'Could not load meetings.','error'));}
 if(targetTab==='announcements'){loadParentAnnouncements().then(()=>render()).catch(()=>{});}
 if(targetTab==='campus'){renderParentSchoolInfo();initParentCampusMap();}
 window.scrollTo({top:0,behavior:'instant'});
}
$('parentMessagesShortcut')?.addEventListener('click',()=>setParentTab('messages'));
$('parentOpenMeetingsFromChat')?.addEventListener('click',()=>setParentTab('meetings'));
document.querySelectorAll('[data-mobile-tab]').forEach(btn=>btn.addEventListener('click',()=>setParentTab(btn.dataset.mobileTab)));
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
 $('parentNotificationsBtn')?.classList.toggle('hidden',!on);
 $('parentUserProfile')?.classList.toggle('hidden',!on);
 $('parentMobileNav')?.classList.toggle('hidden',!on);
 closeParentUserMenu();
 if(!on){
  closeParentMobileSidebar();
  if(typeof parentNotificationCenter!=='undefined')parentNotificationCenter.close();
 }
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
    if(newSid&&linkedIds.has(newSid)&&payload.new?.status==='absent'){
     const child=children.find(c=>c.id===newSid);
     const cls=child?childClassLabel(child):'';
     const alertKey='rt-'+String(payload.new?.id||newSid)+'-'+String(payload.new?.marked_at||'');
     showParentPushNotification({
      id:alertKey,
      title:'Absence Alert · '+(child?.full_name||'Your child'),
      body:(child?.full_name||'Your child')+(cls?' ('+cls+')':'')+' was marked ABSENT in today\'s attendance register.',
     });
     loadParentPushFeed().catch(()=>{});
    }
    refreshParentAttendance().catch(()=>{});
   }
  }
 ).subscribe();
}

function urlBase64ToUint8Array(base64String){
 const padding='='.repeat((4-(base64String.length%4))%4);
 const base64=(base64String+padding).replace(/-/g,'+').replace(/_/g,'/');
 const rawData=window.atob(base64);
 const outputArray=new Uint8Array(rawData.length);
 for(let i=0;i<rawData.length;i++)outputArray[i]=rawData.charCodeAt(i);
 return outputArray;
}

async function showParentPushNotification({id,title,body}){
 if(id&&parentShownPushAlertIds.has(id))return;
 if(id)parentShownPushAlertIds.add(id);
 showToast(body,{type:'warning',title:title||'Absence Alert',key:'parent-absence-push'});
 if(!parentPushSubscribed)return;
 if(typeof window==='undefined'||typeof Notification==='undefined'||Notification.permission!=='granted')return;
 try{
  if('serviceWorker' in navigator){
   const reg=await navigator.serviceWorker.ready;
   if(reg&&typeof reg.showNotification==='function'){
    await reg.showNotification(title||'SchoolFlow Absence Alert',{
     body:body||'A new attendance update has been recorded.',
     icon:'/pwa-192x192.png',
     badge:'/pwa-192x192.png',
     tag:id||'schoolflow-absence-alert',
     renotify:true,
     data:{url:'/parent.html#attendance'},
    });
    return;
   }
  }
  new Notification(title||'SchoolFlow Absence Alert',{body,icon:'/pwa-192x192.png'});
 }catch(_err){
  // In-app toast already shown
 }
}

async function loadParentPushFeed(){
 const token=await getSessionAccessToken().catch(()=>'');
 if(!token||!schoolId)return;
 try{
  const res=await fetch('/api/attendance/absent-alerts?feed=parent',{
   headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId}
  });
  const json=await res.json().catch(()=>({}));
  if(!res.ok||!json?.ok)return;
  parentPushSubscribed=Boolean(json.pushSubscribed)||(typeof Notification!=='undefined'&&Notification.permission==='granted'&&localStorage.getItem('schoolflow-parent-push:'+schoolId)==='1');
  parentPushVapidKey=String(json.vapidPublicKey||'');
  parentPushAlertsCache=Array.isArray(json.alerts)?json.alerts:[];
  for(const item of parentPushAlertsCache){
   if(!item.acknowledgedAt&&item.id){
    await showParentPushNotification({id:item.id,title:item.title,body:item.body});
    fetch('/api/attendance/absent-alerts',{
     method:'POST',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId},
     body:JSON.stringify({action:'ack_parent_alert',alertId:item.id})
    }).catch(()=>{});
   }
  }
 }catch(_err){
  // Ignore transient network errors
 }
}

async function toggleParentPushAlerts(){
 if(typeof window==='undefined'||typeof Notification==='undefined'){
  showToast('Push notifications are not supported in this browser.',{type:'warning',title:'Not supported'});
  return;
 }
 const token=await getSessionAccessToken().catch(()=>'');
 if(!token||!schoolId)return;
 if(parentPushSubscribed){
  parentPushSubscribed=false;
  try{localStorage.removeItem('schoolflow-parent-push:'+schoolId)}catch{}
  await fetch('/api/attendance/absent-alerts',{
   method:'POST',
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId},
   body:JSON.stringify({action:'unregister_push'})
  }).catch(()=>{});
  showToast('Browser push alerts for absences turned off.',{type:'info',title:'Push alerts off'});
  render();
  return;
 }
 let perm=Notification.permission;
 if(perm==='default'){
  perm=await Notification.requestPermission().catch(()=>'denied');
 }
 if(perm!=='granted'){
  showToast('Notification permission was blocked. Allow notifications in your browser settings to receive instant absence alerts.',{type:'warning',title:'Permission needed'});
  return;
 }
 let pushSubJson=null;
 if(parentPushVapidKey&&'serviceWorker' in navigator&&'PushManager' in window){
  try{
   const reg=await navigator.serviceWorker.ready;
   const existing=await reg.pushManager.getSubscription();
   const sub=existing||await reg.pushManager.subscribe({
    userVisibleOnly:true,
    applicationServerKey:urlBase64ToUint8Array(parentPushVapidKey),
   });
   pushSubJson=sub?.toJSON?sub.toJSON():null;
  }catch(_err){
   // Fallback to ServiceWorker showNotification channel
  }
 }
 const res=await fetch('/api/attendance/absent-alerts',{
  method:'POST',
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId},
  body:JSON.stringify({action:'register_push',permission:perm,subscription:pushSubJson})
 });
 if(res.ok){
  parentPushSubscribed=true;
  try{localStorage.setItem('schoolflow-parent-push:'+schoolId,'1')}catch{}
  showToast('Instant absence push alerts are now enabled on this device.',{type:'success',title:'Push alerts enabled'});
  render();
 }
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
 if(typeof parentDailyPlannerController!=='undefined')parentDailyPlannerController.reset();
 select.disabled=true;
 try{
  await load();
  if(!$('planner')?.classList.contains('hidden')&&typeof parentDailyPlannerController!=='undefined'){
   parentDailyPlannerController.refresh().catch(()=>{});
  }
 }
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
  schoolId=null;children=[];results=[];fees=[];feePayments=[];attendance=[];feeProofs=[];timetables=[];homework=[];gradeWeightings=[];parentAnnouncements=[];selectedChildId='all';
  if(typeof parentRadioController!=='undefined'){parentRadioController.stop();parentRadioActiveSchoolId='';}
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
 syncParentLearnAvailability().catch(()=>{});
 applySchoolBrandLogo({logoDataUrl:'',schoolName:activeSchoolName,defaultName:'SchoolFlow',updateBrandName:Boolean(activeSchoolName)});
 getSessionAccessToken().then(token=>fetchSchoolBrandLogo({token,schoolId})).then(logoDataUrl=>{
  if(schoolId)applySchoolBrandLogo({logoDataUrl,schoolName:activeSchoolName,defaultName:'SchoolFlow',updateBrandName:Boolean(activeSchoolName)});
 }).catch(()=>{});
 await applyParentFeatureFlags();
 parentSchoolBankInfo=null;
 try{
  let sc=await db.from('schools').select('currency_code,currency_symbol,bank_name,bank_account_name,bank_account_number,payment_instructions').eq('id',schoolId).maybeSingle();
  if(sc.error&&/column|bank_|payment_instructions/i.test(String(sc.error?.message||''))){
   sc=await db.from('schools').select('currency_code,currency_symbol').eq('id',schoolId).maybeSingle();
  }
  if(!sc.error&&sc.data){
   if(sc.data.currency_code||sc.data.currency_symbol){
    parentSchoolCurrency={code:sc.data.currency_code||'NGN',symbol:sc.data.currency_symbol||'₦'};
   }
   if(sc.data.bank_name||sc.data.bank_account_name||sc.data.bank_account_number||sc.data.payment_instructions){
    parentSchoolBankInfo={
     bankName:sc.data.bank_name||'',
     accountName:sc.data.bank_account_name||'',
     accountNumber:sc.data.bank_account_number||'',
     instructions:sc.data.payment_instructions||''
    };
   }
  }
 }catch(_e){}
 const ids=[...new Set(activeGuardianRows.map(x=>x.student_id))];
 if(!ids.length){children=[];results=[];fees=[];attendance=[];parentReportCards=[];if(typeof parentRadioController!=='undefined'){parentRadioController.stop();parentRadioActiveSchoolId='';}render();message('No children are linked to '+(user.email||'this account')+' yet. Confirm your email address is saved on your child\'s guardian record, then ask the school administrator to verify and link your parent account.','');return}
 const fetchLinkedStudents=async()=>{
  const withPhoto=await db.from('students').select('id,full_name,student_code,class_id,school_id,active,photo_url').in('id',ids).eq('school_id',schoolId).eq('active',true).order('full_name',{ascending:true});
  if(!withPhoto.error)return withPhoto;
  const errMsg=String(withPhoto.error?.message||'');
  if(/photo_url|column/i.test(errMsg)){
   return db.from('students').select('id,full_name,student_code,class_id,school_id,active').in('id',ids).eq('school_id',schoolId).eq('active',true).order('full_name',{ascending:true});
  }
  return withPhoto;
 };
 const fetchFeeRecords=async()=>{
  const extended=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,due_date,fee_items,updated_at').eq('school_id',schoolId).in('student_id',ids).order('updated_at',{ascending:false});
  if(!extended.error)return extended;
  if(/due_date|fee_items|column/i.test(String(extended.error?.message||''))){
   return db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,updated_at').eq('school_id',schoolId).in('student_id',ids).order('updated_at',{ascending:false});
  }
  return extended;
 };
 const [s,r,f,a]=await Promise.all([
  fetchLinkedStudents(),
  db.from('student_results').select('id,student_id,academic_year,term,subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,created_at').eq('school_id',schoolId).in('student_id',ids).order('created_at',{ascending:false}),
  fetchFeeRecords(),
  db.from('attendance_records').select('id,student_id,status,marked_at,session_id').in('student_id',ids).order('marked_at',{ascending:false})
 ]);
 for(const x of [s,r,f,a])if(x.error)throw x.error;
 children=s.data||[];results=r.data||[];fees=f.data||[];attendance=a.data||[];affectiveRatings=[];parentReportCards=[];feePayments=[];classNameById=new Map();pendingPaymentBreakdown=null;
 const linkedClassIds=[...new Set(children.map(c=>c.class_id).filter(Boolean))];
 if(linkedClassIds.length){
  try{
   const clsRes=await db.from('classes').select('id,name').in('id',linkedClassIds);
   if(!clsRes.error&&Array.isArray(clsRes.data)){
    for(const cl of clsRes.data)if(cl?.id)classNameById.set(cl.id,cl.name||'');
   }
  }catch(_e){}
 }
 children=children.map(c=>({...c,class_name:classNameById.get(c.class_id)||c.class_name||''}));
 if(selectedChildId!=='all'&&!children.some(c=>c.id===selectedChildId))selectedChildId='all';
 try{
  let payRes=await db.from('school_fee_payments').select('id,fee_record_id,student_id,amount,payment_method,reference,note,paid_at,is_reversed,status,reversed_at,reversal_reason').eq('school_id',schoolId).in('student_id',ids).order('paid_at',{ascending:false}).limit(200);
  if(payRes.error&&/status|reversed_at|reversal_reason|column/i.test(String(payRes.error?.message||''))){
   payRes=await db.from('school_fee_payments').select('id,fee_record_id,student_id,amount,payment_method,reference,note,paid_at,is_reversed').eq('school_id',schoolId).in('student_id',ids).order('paid_at',{ascending:false}).limit(200);
  }
  if(!payRes.error&&Array.isArray(payRes.data))feePayments=payRes.data;
 }catch(_e){}
 try{
  const aff=await db.from('student_affective_ratings').select('student_id,academic_year,term,punctuality,neatness,politeness,honesty,attentiveness,handwriting,sports,teacher_comment,principal_comment').eq('school_id',schoolId).in('student_id',ids);
  if(!aff.error&&Array.isArray(aff.data))affectiveRatings=aff.data;
 }catch(_e){}
 const sessionIds=[...new Set(attendance.map(x=>x.session_id).filter(Boolean))];
 if(sessionIds.length){const ss=await db.from('attendance_sessions').select('id,attendance_date,class_id').in('id',sessionIds);if(ss.error)throw ss.error;const map=new Map((ss.data||[]).map(x=>[x.id,x]));attendance=attendance.map(x=>({...x,session:map.get(x.session_id)}));}
 await Promise.all([loadParentFeeProofs().catch(()=>{}),loadParentAcademics().catch(()=>{}),loadParentReportCards().catch(()=>{}),loadParentMeetings().catch(()=>{}),loadParentAnnouncements().catch(()=>{}),parentAnnouncementTicker.refresh().catch(()=>{})]);
 prepareParentBookForm();
 await loadConversations().catch(()=>{});
 await loadParentPushFeed().catch(()=>{});
 render();
 subscribeParentAttendanceRealtime();
 if(typeof parentNotificationCenter!=='undefined')parentNotificationCenter.start();
 if(typeof parentRadioController!=='undefined'){
  if(schoolId&&children.length){
   if(parentRadioActiveSchoolId&&parentRadioActiveSchoolId!==schoolId)parentRadioController.stop();
   parentRadioActiveSchoolId=schoolId;
   parentRadioController.start().catch(()=>{});
  }else{
   parentRadioController.stop();
   parentRadioActiveSchoolId='';
  }
 }
 if(parentPushPollTimer)clearInterval(parentPushPollTimer);
 parentPushPollTimer=setInterval(()=>{
  if(document.visibilityState==='visible'&&schoolId&&user)loadParentPushFeed().catch(()=>{});
 },45000);
}
async function loadParentReportCards(){
 const token=await getSessionAccessToken();
 if(!token||!schoolId){parentReportCards=[];return;}
 try{
  const res=await fetch('/api/report-cards',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
  const json=await res.json().catch(()=>({}));
  if(res.ok&&Array.isArray(json.reportCards))parentReportCards=json.reportCards;
  else parentReportCards=[];
 }catch(_e){
  parentReportCards=[];
 }
}
async function loadParentAnnouncements(){
 const token=await getSessionAccessToken();
 if(!token||!schoolId){parentAnnouncements=[];return;}
 const res=await fetch('/api/announcements?includeArchive=1',{headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':schoolId||''}});
 const json=await res.json().catch(()=>({}));
 if(res.ok&&Array.isArray(json.announcements)){
  parentAnnouncements=json.announcements;
 }else{
  parentAnnouncements=[];
 }
 const unread=parentAnnouncements.filter(a=>a.active!==false&&!a.is_read_by_me).length;
 const navBadge=$('parentNavUnreadCount');
 if(navBadge){
  navBadge.textContent=String(unread);
  navBadge.classList.toggle('hidden',unread===0);
 }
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

const parentNotificationCenter=mountNotificationCenter({
 db,
 portal:'parent',
 bellBtnEl:$('parentNotificationsBtn'),
 badgeEl:$('parentNotificationCount'),
 dropdownEl:$('parentNotificationPanel'),
 bannerHostEl:$('parentLiveMeetingBannerHost'),
 getSchoolId:()=>schoolId||'',
 getUserId:()=>user?.id||'',
 getAccessToken:getSessionAccessToken,
 onNavigateToMeetings:()=>{
  setParentTab('meetings');
 },
 onNavigateTab:(tabKey)=>{
  const map={fees:'fees',results:'results',attendance:'attendance',academics:'academics',announcements:'announcements',messages:'messages',meetings:'meetings',calendar:'calendar',planner:'planner'};
  setParentTab(map[tabKey]||'overview');
 },
 onMeetingsChanged:()=>{
  loadParentMeetings().catch(()=>{});
 },
 onJoinMeeting:async(meetingPayload)=>{
  try{
   let target=parentMeetings.find(m=>m.id===meetingPayload.id);
   if(!target){
    await loadParentMeetings().catch(()=>{});
    target=parentMeetings.find(m=>m.id===meetingPayload.id)||meetingPayload;
   }
   const safeUrl=sanitizeMeetingExternalUrl(target.external_url);
   if(safeUrl){
    window.open(safeUrl,'_blank','noopener,noreferrer');
    return;
   }
   const parentDisplayName=user?.user_metadata?.full_name||(user?.email?user.email.split('@')[0]:'Parent');
   const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
   await openMeetingRoom({
    db,
    meeting:target,
    participant:{userId:user?.id||'',name:parentDisplayName,role:'parent'},
    isHost:false,
    schoolName:activeSchoolName,
    onLeave:()=>{loadParentMeetings().catch(()=>{});}
   });
  }catch(err){
   message(err?.message||'Could not join virtual classroom.','error');
  }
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
   ? children.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.full_name)+(childClassLabel(c)?' ('+esc(childClassLabel(c))+')':'')+'</option>').join('')
   : '<option value="">No linked children</option>';
  if(selectedChildId&&selectedChildId!=='all'&&children.some(c=>c.id===selectedChildId)){
   stuSel.value=selectedChildId;
  }else if(prev&&children.some(c=>c.id===prev)){
   stuSel.value=prev;
  }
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

async function postParentMeetingParticipation(action,meetingId){
 if(!meetingId||!schoolId)return;
 try{
  const token=await getSessionAccessToken();
  if(!token)return;
  await fetch('/api/meetings',{
   method:'POST',
   headers:{
    Authorization:'Bearer '+token,
    'Content-Type':'application/json',
    'x-schoolflow-school-id':schoolId||''
   },
   body:JSON.stringify({action,id:meetingId})
  });
 }catch{}
}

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
 if(typeof parentNotificationCenter!=='undefined'){
  parentNotificationCenter.setLiveMeetings(parentMeetings);
 }
 syncParentAlertsBtn();
 renderParentMeetings();
 parentReminderEngine.start();
}

function renderParentMeetings(){
 const listEl=$('parentMeetingsList');
 const noticeEl=$('parentMeetingsNotice');
 const calEl=$('parentSchedulerCalendar');
 const stripEl=$('parentUpcomingAlertStrip');
 const scopedMeetings=scopeMeetingsToChild(parentMeetings,selectedChildId,children);
 const liveCount=scopedMeetings.filter(m=>m.status==='live').length;
 $('parentMeetingsLiveDot')?.classList.toggle('hidden',liveCount===0);
 if($('parentMeetingsCount'))$('parentMeetingsCount').textContent=scopedMeetings.length+' meeting'+(scopedMeetings.length===1?'':'s');
 if(stripEl){
  stripEl.innerHTML=renderUpcomingNotificationStripHtml(scopedMeetings,{scope:'parent'});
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
   meetings:scopedMeetings,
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
   $('parentAgendaHeading').textContent=selectedChildId!=='all'?'Meetings for '+childName(selectedChildId):'Scheduled meetings';
  }
 }
 if(!listEl)return;
 const visible=scopedMeetings.filter(m=>{
  if(!parentSchedSelectedDate)return true;
  const dt=getMeetingDateObj(m);
  return dt&&toLocalDateKey(dt)===parentSchedSelectedDate;
 });
 if(!visible.length){
  listEl.innerHTML='<p class="muted">'+(parentSchedSelectedDate?'No invited meetings scheduled on this date. Click "Show all dates" to view your full schedule.':'No meetings scheduled'+(selectedChildId!=='all'?' for '+esc(childName(selectedChildId)):' for your family')+' right now. Meetings hosted by your child\'s teachers and school administrators will appear here.')+'</p>';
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
  const actions=[];
  if(m.status==='live'){
   if(m.external_url){
    actions.push('<a class="btn btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">Join External Meeting</a>');
   }else{
    actions.push('<button type="button" class="btn-sm" data-parent-join-meeting="'+esc(m.id)+'">'+(m.can_rejoin?'Rejoin Meeting':(m.call_mode==='audio'?'Join Audio Call':'Join Meeting'))+'</button>');
   }
  }else if(m.status==='scheduled'){
   if(m.external_url){
    actions.push('<a class="btn secondary btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">View External Link</a>');
   }else{
    actions.push('<span class="muted" style="font-size:12px">Waiting for host to start…</span>');
   }
   actions.push('<button type="button" class="secondary btn-sm" data-parent-ics-meeting="'+esc(m.id)+'">Calendar Alert (.ics)</button>');
   actions.push('<a class="btn secondary btn-sm" href="'+esc(gcalUrl)+'" target="_blank" rel="noopener noreferrer">Google Cal</a>');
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
   isRejoin:Boolean(meeting.can_rejoin),
   schoolName:activeSchoolName,
   onJoinedRoom:()=>{
    if(typeof parentNotificationCenter!=='undefined')parentNotificationCenter.setActiveRoomMeetingId(meeting.id);
    postParentMeetingParticipation('join',meeting.id).catch(()=>{});
   },
   onLeave:({endedByHost,joinedRoom}={})=>{
    if(typeof parentNotificationCenter!=='undefined'){
     parentNotificationCenter.setActiveRoomMeetingId('');
     if(!endedByHost&&joinedRoom)parentNotificationCenter.markLeftLiveMeeting(meeting.id);
    }
    if(!endedByHost&&joinedRoom){
     postParentMeetingParticipation('leave',meeting.id)
      .catch(()=>{})
      .finally(()=>loadParentMeetings().catch(()=>{}));
    }else{
     loadParentMeetings().catch(()=>{});
    }
   }
  });
 }catch(err){
  if(typeof parentNotificationCenter!=='undefined')parentNotificationCenter.setActiveRoomMeetingId('');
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
 const scopedConvs=scopeConversationsToChild(parentConversationsCache,selectedChildId);
 const rows=q
  ?scopedConvs.filter(x=>{
   const cname=x.student_id?childName(x.student_id):'';
   return String(x.subject||'').toLowerCase().includes(q)||String(x.conversation_type||'').toLowerCase().includes(q)||cname.toLowerCase().includes(q);
  })
  :scopedConvs;
 const scopeBanner=selectedChildId!=='all'&&children.length>1
  ?('<div class="sf-chat-scope-note"><span>Showing messages for <strong>'+esc(childName(selectedChildId))+'</strong></span><button type="button" class="secondary btn-sm" data-select-child-inline="all">Show all children</button></div>')
  :'';
 $('conversationList').innerHTML=scopeBanner+(rows.length?rows.map(x=>{
  const cname=x.student_id?childName(x.student_id):'';
  const ccls=x.student_id?childClassLabel(x.student_id):'';
  return '<button type="button" class="chat-item '+(x.id===activeConversation?'active':'')+'" data-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong>'+(cname?'<div class="sf-chat-child-tag">'+esc(cname)+(ccls?' · '+esc(ccls):'')+'</div>':'')+'<small class="sf-chat-badge sf-chat-badge-'+esc(x.conversation_type)+'">'+esc(formatParentConvType(x.conversation_type))+'</small></button>';
 }).join(''):'<p class="notice">'+(q?'No conversations match your search.':selectedChildId!=='all'?'No conversations yet for '+esc(childName(selectedChildId))+'. Start a new message above.':'No conversations yet.')+'</p>');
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
 $('chatStudent').innerHTML=children.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.full_name)+(childClassLabel(x)?' ('+esc(childClassLabel(x))+')':'')+'</option>').join('');
 if(selectedChildId&&selectedChildId!=='all'&&children.some(c=>c.id===selectedChildId)){
  $('chatStudent').value=selectedChildId;
 }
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
 const {data:conv,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id').eq('id',id).single();
 if(error)throw error;
 const cLabel=conv.student_id?childName(conv.student_id):'';
 $('chatTitle').textContent=conv.subject+(cLabel?' — '+cLabel:'');$('chatBody').disabled=false;$('sendChatMessage').disabled=false;$('dictateParentChatBtn').disabled=false;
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
$('conversationList').addEventListener('click',e=>{
 const sw=e.target.closest('[data-select-child-inline]');
 if(sw){selectedChildId=sw.dataset.selectChildInline||'all';render();return;}
 const b=e.target.closest('[data-conversation]');
 if(b)openConversation(b.dataset.conversation).catch(x=>chatStatus(x.message));
});

function childName(id){return children.find(c=>c.id===id)?.full_name||'Student'}
function childClassLabel(studentOrId){
 const stu=typeof studentOrId==='string'?children.find(c=>c.id===studentOrId):studentOrId;
 if(!stu)return '';
 return stu.class_name||classNameById.get(stu.class_id)||'';
}
function childToneIndex(child){
 const idx=children.findIndex(c=>c.id===child?.id);
 return idx>=0?(idx%5):0;
}
function renderStudentAvatarHtml(child,size='md'){
 const photo=sanitizeStudentPhotoUrl(child?.photo_url);
 const initials=getStudentInitials(child?.full_name||'Student');
 const tone=childToneIndex(child);
 const sizeCls=size==='sm'?' is-sm':size==='lg'?' is-lg':'';
 if(photo){
  return '<div class="sf-student-avatar'+sizeCls+' has-photo"><img src="'+esc(photo)+'" alt="Photograph of '+esc(child?.full_name||'student')+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>';
 }
 return '<div class="sf-student-avatar'+sizeCls+' is-tone-'+tone+'" aria-hidden="true">'+esc(initials)+'</div>';
}
function getActiveChildren(){
 if(selectedChildId&&selectedChildId!=='all'){
  const found=children.filter(c=>c.id===selectedChildId);
  if(found.length)return found;
 }
 return children;
}
function filterBySelectedChild(list,key='student_id'){
 return scopeRecordsToChild(list,selectedChildId,key);
}
function formatPaymentMethodLabel(raw){
 const map={bank_transfer:'Bank Transfer',cash:'Cash',pos:'POS Terminal',online:'Online Payment',cheque:'Cheque',other:'Other'};
 const k=String(raw||'').toLowerCase().replace(/[\s-]+/g,'_');
 return map[k]||(raw?String(raw):'Recorded payment');
}
function renderParentChildSwitcher(){
 const bar=$('parentChildSwitcherBar');
 if(!bar)return;
 if(children.length<2){
  bar.classList.add('hidden');
  bar.innerHTML='';
  return;
 }
 bar.classList.remove('hidden');
 const focusedChild=selectedChildId!=='all'?children.find(c=>c.id===selectedChildId):null;
 const contextNote=focusedChild
  ?'<div class="sf-child-switcher-context"><span>Viewing individual records for <strong>'+esc(focusedChild.full_name)+'</strong>'+(childClassLabel(focusedChild)?' · '+esc(childClassLabel(focusedChild)):'')+(focusedChild.student_code?' · <span class="sf-mono">'+esc(focusedChild.student_code)+'</span>':'')+'</span><button type="button" class="secondary btn-sm" data-select-child="all">Back to family overview</button></div>'
  :'';
 bar.innerHTML='<div class="sf-child-switcher-row"><span class="sf-child-switcher-label">Switch student:</span><div class="sf-child-switcher-pills">'
  +'<button type="button" class="sf-child-pill'+(selectedChildId==='all'?' is-active':'')+'" data-select-child="all">All children ('+children.length+')</button>'
  +children.map(c=>{
   const cls=childClassLabel(c);
   const isActive=selectedChildId===c.id;
   return '<button type="button" class="sf-child-pill'+(isActive?' is-active':'')+'" data-select-child="'+esc(c.id)+'">'+renderStudentAvatarHtml(c,'sm')+'<span class="sf-child-pill-copy"><span>'+esc(c.full_name)+'</span>'+(cls?'<small>'+esc(cls)+'</small>':'')+'</span></button>';
  }).join('')
  +'</div></div>'+contextNote;
}
$('parentChildSwitcherBar')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-select-child]');
 if(!btn)return;
 selectedChildId=btn.dataset.selectChild||'all';
 activeProofFeeId=null;
 pendingPaymentBreakdown=null;
 render();
 if(!$('planner')?.classList.contains('hidden')&&typeof parentDailyPlannerController!=='undefined'){
  parentDailyPlannerController.refresh().catch(()=>{});
 }
});
function renderParentSchoolInfo(){
 const el=$('parentSchoolInfoSummary');
 if(!el)return;
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'Your School';
 const activeTermFallback=getActiveTermForDate();
 const latestTermRef=results[0]||fees[0]||null;
 const sessionStr=(latestTermRef?.academic_year||activeTermFallback.academicYear)+' · '+(latestTermRef?.term||activeTermFallback.term);
 el.innerHTML='<article class="sf-school-info-card"><span>School Workspace</span><strong>'+esc(activeSchoolName)+'</strong><small>Verified parent portal</small></article>'
  +'<article class="sf-school-info-card"><span>Active Academic Term</span><strong>'+esc(sessionStr)+'</strong><small>Grading scale: '+esc(parentGradingScale.scaleName||'Standard')+'</small></article>'
  +'<article class="sf-school-info-card"><span>Linked Children</span><strong class="sf-num">'+children.length+'</strong><small>'+esc(children.map(c=>c.full_name).join(', ')||'Pending school office link')+'</small></article>'
  +'<article class="sf-school-info-card"><span>Billing Currency</span><strong class="sf-num">'+esc(parentSchoolCurrency.code)+' ('+esc(parentSchoolCurrency.symbol)+')</strong><small>100% free parent access</small></article>';
}
function renderParentAnnouncementsSection(){
 const el=$('announcements');
 if(!el)return;
 const visible=parentAnnouncementsFilter==='all'
  ?parentAnnouncements
  :parentAnnouncements.filter(a=>a.active!==false);
 const unreadCount=parentAnnouncements.filter(a=>a.active!==false&&!a.is_read_by_me).length;
 const navBadge=$('parentNavUnreadCount');
 if(navBadge){navBadge.textContent=String(unreadCount);navBadge.classList.toggle('hidden',unreadCount===0);}
 el.innerHTML='<div class="section-bar"><div><h2>School announcements</h2><p class="muted">Official school notices, term dates, and urgent updates from your school administration.</p></div>'
  +'<div class="segmented-tabs" style="margin:0">'
  +'<button type="button" class="'+(parentAnnouncementsFilter==='active'?'active':'')+'" data-ann-filter="active">Active'+(unreadCount>0?' ('+unreadCount+' unread)':'')+'</button>'
  +'<button type="button" class="'+(parentAnnouncementsFilter==='all'?'active':'')+'" data-ann-filter="all">All &amp; Archive ('+parentAnnouncements.length+')</button>'
  +'</div></div>'
  +(visible.length
   ?('<div class="sf-ann-feed">'+visible.map(a=>{
    const sev=a.severity==='urgent'?'Urgent':a.severity==='warning'?'Important':'Notice';
    const dt=a.created_at?new Date(a.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'';
    const isRead=Boolean(a.is_read_by_me);
    return '<article class="sf-ann-card is-'+esc(a.severity||'info')+(isRead?' is-read':'')+'">'
     +'<div class="sf-ann-card-head">'
     +'<div class="sf-ann-meta-line"><strong class="sf-ann-sev is-'+esc(a.severity||'info')+'">'+esc(sev)+'</strong><span aria-hidden="true">·</span><span>'+esc(dt||'School notice')+'</span>'+(a.active===false?'<span aria-hidden="true">·</span><span>Archived</span>':'')+(isRead?'<span aria-hidden="true">·</span><span>Acknowledged</span>':'')+'</div>'
     +(!isRead&&a.active!==false?'<button type="button" class="secondary btn-sm" data-parent-ack-ann="'+esc(a.id)+'">Acknowledge</button>':'')
     +'</div>'
     +'<h3>'+esc(a.title)+'</h3>'
     +'<p>'+esc(a.body)+'</p>'
     +'</article>';
   }).join('')+'</div>')
   :'<div class="sf-empty-state"><strong>No school announcements right now</strong><p class="muted">When your school posts term updates, holiday notices, or urgent alerts, they will appear here immediately.</p></div>');
}
$('announcements')?.addEventListener('click',async e=>{
 const fBtn=e.target.closest('[data-ann-filter]');
 if(fBtn){parentAnnouncementsFilter=fBtn.dataset.annFilter||'active';renderParentAnnouncementsSection();return;}
 const ackBtn=e.target.closest('[data-parent-ack-ann]');
 if(!ackBtn)return;
 ackBtn.disabled=true;
 try{
  const token=await getSessionAccessToken();
  const res=await fetch('/api/announcements',{
   method:'POST',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','x-schoolflow-school-id':schoolId||''},
   body:JSON.stringify({action:'mark_read',id:ackBtn.dataset.parentAckAnn})
  });
  if(!res.ok)throw new Error('Could not acknowledge announcement.');
  await Promise.all([loadParentAnnouncements(),parentAnnouncementTicker.refresh().catch(()=>{})]);
  render();
  showToast('Announcement acknowledged.',{type:'success',title:'Announcements'});
 }catch(err){
  message(err.message||'Could not acknowledge announcement.','error');
 }finally{
  ackBtn.disabled=false;
 }
});
function renderParentDashboard(){
 const el=$('overview');
 if(!el)return;
 const scopedChildren=getActiveChildren();
 const scopedResults=filterBySelectedChild(results);
 const scopedAttendance=filterBySelectedChild(attendance);
 const scopedFees=filterBySelectedChild(fees);
 const scopedPayments=filterBySelectedChild(feePayments).filter(p=>!p.is_reversed);
 const scopedProofs=filterBySelectedChild(feeProofs);
 const scopedMeetings=scopeMeetingsToChild(parentMeetings,selectedChildId,children);
 const scopedConvs=scopeConversationsToChild(parentConversationsCache,selectedChildId);
 const familyOverview=computeFamilyFeeOverview({children,fees,payments:feePayments,proofs:feeProofs});
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 const dueTotal=scopedFees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)),0);
 const paidTotal=scopedFees.reduce((n,x)=>n+Math.max(0,Number(x.amount_paid||0)),0);
 const balTotal=Math.max(0,dueTotal-paidTotal);
 const feePct=dueTotal>0?Math.min(100,Math.round((paidTotal/dueTotal)*100)):(scopedFees.length?100:0);
 const attPresent=scopedAttendance.filter(a=>a.status==='present'||a.status==='late').length;
 const attRate=scopedAttendance.length?Math.round((attPresent/scopedAttendance.length)*1000)/10:null;
 const validPcts=scopedResults.map(r=>Number(r.percentage)).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
 const avgPct=validPcts.length?Math.round((validPcts.reduce((s,v)=>s+v,0)/validPcts.length)*10)/10:null;
 const activeAnns=parentAnnouncements.filter(a=>a.active!==false);
 const unreadAnns=activeAnns.filter(a=>!a.is_read_by_me).length;
 const upcomingMeetings=scopedMeetings.filter(m=>m.status==='live'||m.status==='scheduled').slice(0,3);
 const recentConvs=scopedConvs.slice(0,3);
 const attendanceAlerts=buildAttendanceAlerts({children:scopedChildren,attendance:scopedAttendance});
 const academicUpdates=buildAcademicUpdates({children:scopedChildren,results:scopedResults,limit:4});
 const homeworkSummary=buildParentHomeworkSummary({children,selectedChildId,homework,homeworkSubmissions,limit:4});
 const todayBriefing=buildParentTodayBriefing({
  children,
  selectedChildId,
  attendance,
  homework,
  homeworkSubmissions,
  fees,
  proofs:feeProofs,
  announcements:parentAnnouncements,
  meetings:parentMeetings,
  radioSummary:parentRadioSummary,
 });
 updateParentMobileNavBadges(todayBriefing);
 const actionableAlerts=buildParentActionableAlerts({
  children,
  selectedChildId,
  fees,
  proofs:feeProofs,
  attendance,
  homework,
  homeworkSubmissions,
  announcements:parentAnnouncements,
  meetings:parentMeetings,
  radioSummary:parentRadioSummary,
 });
 const isFocusedChild=selectedChildId!=='all'&&scopedChildren.length===1;
 const focusedChild=isFocusedChild?scopedChildren[0]:null;

 const heroKicker=isFocusedChild
  ?(activeSchoolName+' · Student Overview')
  :(activeSchoolName+' · Family Overview'+(children.length>1?' ('+children.length+' Children)':''));
 const heroTitle=isFocusedChild
  ?(focusedChild.full_name+(childClassLabel(focusedChild)?' — '+childClassLabel(focusedChild):''))
  :(children.length>1?'All '+children.length+' of your children in one place':'Everything for your child\'s school day, clearly organised');
 const heroSub=isFocusedChild
  ?('Viewing attendance, academic updates, homework, fees, and teacher messages strictly for '+focusedChild.full_name+'. Switch children anytime above without signing out.')
  :('Track attendance alerts, academic updates, school announcements, teacher messages, and combined family school fees across all linked children.');

 const heroCta=balTotal>0
  ?'<button type="button" data-jump-tab="fees">'+(children.length>1&&!isFocusedChild?'Review Family Fees &amp; Pay':'View Fees &amp; Pay Balance')+'</button>'
  :'<button type="button" data-jump-tab="results">View Report Cards</button>';

 const childrenCardsHtml=children.length
  ?('<div class="sf-dash-children-grid">'+children.map(c=>{
   const cRes=results.filter(r=>r.student_id===c.id);
   const cPcts=cRes.map(r=>Number(r.percentage)).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
   const cAvg=cPcts.length?Math.round((cPcts.reduce((a,b)=>a+b,0)/cPcts.length)*10)/10:null;
   const cAtt=attendance.filter(a=>a.student_id===c.id);
   const cPres=cAtt.filter(a=>a.status==='present'||a.status==='late').length;
   const cAttRate=cAtt.length?Math.round((cPres/cAtt.length)*100):null;
   const cFees=fees.filter(f=>f.student_id===c.id);
   const cBal=cFees.reduce((n,x)=>n+Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)),0);
   const cls=childClassLabel(c);
   const isSelected=selectedChildId===c.id;
   return '<article class="sf-dash-child-card'+(isSelected?' is-focused':'')+'">'
    +'<div class="sf-dash-child-top">'
    +renderStudentAvatarHtml(c,'md')
    +'<div class="sf-dash-child-id"><strong>'+esc(c.full_name)+'</strong><span>'+(cls?esc(cls)+' · ':'')+'<span class="sf-mono">'+esc(c.student_code||'ID pending')+'</span></span></div>'
    +(children.length>1?'<button type="button" class="secondary btn-sm" data-focus-only="'+esc(isSelected?'all':c.id)+'">'+(isSelected?'Viewing':'Select')+'</button>':'')
    +'</div>'
    +'<div class="sf-dash-child-metrics">'
    +'<div><span>Attendance</span><strong class="sf-num">'+(cAttRate!==null?cAttRate+'%':'—')+'</strong></div>'
    +'<div><span>Avg Score</span><strong class="sf-num">'+(cAvg!==null?cAvg+'%':'—')+'</strong></div>'
    +'<div><span>Fee Balance</span><strong class="sf-num '+(cBal>0?'is-warn-txt':'is-good-txt')+'">'+(cFees.length?(cBal>0?money(cBal):'Settled'):'—')+'</strong></div>'
    +'</div>'
    +'<div class="sf-dash-child-actions">'
    +'<button type="button" class="secondary btn-sm" data-jump-tab="results" data-focus-child="'+esc(c.id)+'">Results</button>'
    +'<button type="button" class="secondary btn-sm" data-jump-tab="fees" data-focus-child="'+esc(c.id)+'">Fees &amp; Receipts</button>'
    +'<button type="button" class="secondary btn-sm" data-jump-tab="academics" data-focus-child="'+esc(c.id)+'">Timetable</button>'
    +'<button type="button" class="secondary btn-sm" data-jump-tab="messages" data-focus-child="'+esc(c.id)+'">Teacher Chat</button>'
    +'</div>'
    +'</article>';
  }).join('')+'</div>')
  :'<div class="sf-empty-state"><strong>No linked children yet</strong><p class="muted">Once the school office links your email to your child\'s student profile, their daily attendance, report cards, and school fees will appear here automatically.</p></div>';

 const recentPaymentItems=[];
 for(const p of scopedPayments.slice(0,3)){
  const cls=childClassLabel(p.student_id);
  recentPaymentItems.push({
   title:childName(p.student_id)+(cls?' ('+cls+')':'')+' · '+formatPaymentMethodLabel(p.payment_method),
   sub:(p.paid_at?new Date(p.paid_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'')+(p.reference?' · '+p.reference:''),
   amount:money(p.amount),
   tone:'paid',
   statusLabel:'Receipt issued'
  });
 }
 if(!recentPaymentItems.length){
  for(const pr of scopedProofs.slice(0,3)){
   const cls=childClassLabel(pr.student_id);
   recentPaymentItems.push({
    title:childName(pr.student_id)+(cls?' ('+cls+')':'')+' · '+(pr.sender_bank||'Bank transfer'),
    sub:(pr.transfer_date||'')+(pr.transfer_reference?' · '+pr.transfer_reference:''),
    amount:money(pr.amount_ngn),
    tone:pr.status==='approved'?'paid':pr.status==='rejected'?'unpaid':'part_payment',
    statusLabel:pr.status==='approved'?'Approved':pr.status==='rejected'?'Rejected':'Pending review'
   });
  }
 }

 const familyFeeMiniList=children.length>1&&!isFocusedChild
  ?('<div class="sf-dash-list" style="margin-bottom:8px">'+familyOverview.perChild.map(ch=>'<div class="sf-dash-list-row"><div><strong>'+esc(ch.studentName)+'</strong><span>'+esc(ch.className||'Class pending')+(ch.studentCode?' · '+esc(ch.studentCode):'')+'</span></div><div class="sf-dash-list-end"><strong class="sf-num '+(ch.outstanding>0?'is-warn-txt':'is-good-txt')+'">'+(ch.feeCount?(ch.outstanding>0?money(ch.outstanding):'Settled'):'No bill')+'</strong></div></div>').join('')+'</div>')
  :'';

 const todayDateLabel=new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
 const quickPayTarget=todayBriefing.firstUnpaidFee;
 const quickActionsHtml=''
  +'<div id="parentQuickActionsBar" class="sf-parent-quick-bar" role="region" aria-label="Quick parent actions">'
  +(quickPayTarget
   ?'<button type="button" class="sf-parent-quick-btn is-primary" data-jump-pay-fee="'+esc(quickPayTarget.id)+'"><strong>Pay Fees</strong><span>'+esc(money(quickPayTarget.balance))+'</span></button>'
   :'<button type="button" class="sf-parent-quick-btn" data-jump-tab="fees"><strong>Fees &amp; Receipts</strong><span>Settled</span></button>')
  +'<button type="button" class="sf-parent-quick-btn'+(todayBriefing.counts.liveBroadcast||todayBriefing.counts.unreadBroadcasts>0?' is-alert':'')+'" data-jump-tab="radio"><strong>Broadcasts</strong><span>'+(todayBriefing.counts.liveBroadcast?'Live now':todayBriefing.counts.unreadBroadcasts>0?(todayBriefing.counts.unreadBroadcasts+' unread'):'Listen')+'</span></button>'
  +'<button type="button" class="sf-parent-quick-btn'+(todayBriefing.counts.unreadAnnouncements>0?' is-info':'')+'" data-jump-tab="announcements"><strong>Notices</strong><span>'+(todayBriefing.counts.unreadAnnouncements>0?(todayBriefing.counts.unreadAnnouncements+' unread'):'Up to date')+'</span></button>'
  +'<button type="button" class="sf-parent-quick-btn" data-jump-tab="attendance"><strong>Attendance</strong><span>'+(attRate!==null?attRate+'%':'View log')+'</span></button>'
  +'<button type="button" class="sf-parent-quick-btn" data-jump-tab="messages"><strong>Teacher Chat</strong><span>Message</span></button>'
  +'</div>';

 const todayAttLabel=s=>s==='present'?'Present today':s==='late'?'Late today':s==='absent'?'Absent today':'Roll call pending';
 const todayAttTone=s=>s==='present'?'paid':s==='late'?'part_payment':s==='absent'?'unpaid':'neutral';
 const todayBriefingHtml=''
  +'<section id="parentTodayBriefing" class="sf-dash-card sf-parent-briefing-card" aria-label="Today at a glance">'
  +'<div class="sf-dash-card-head"><div><span class="sf-fees-eyebrow">Today at a glance · '+esc(todayDateLabel)+'</span><h3>'+(isFocusedChild?esc(focusedChild.full_name)+'\'s daily summary':'Family daily summary')+'</h3></div>'
  +(todayBriefing.counts.rejectedProofs>0
   ?'<button type="button" class="btn-sm" data-jump-tab="fees">Fix Rejected Proof</button>'
   :(quickPayTarget?'<button type="button" class="secondary btn-sm" data-jump-pay-fee="'+esc(quickPayTarget.id)+'">Quick Pay →</button>':''))
  +'</div>'
  +(todayBriefing.perChildToday.length
   ?('<div class="sf-parent-briefing-grid">'+todayBriefing.perChildToday.map(ch=>''
    +'<div class="sf-parent-briefing-child">'
    +'<div class="sf-parent-briefing-child-top"><strong>'+esc(ch.fullName)+'</strong>'+(ch.className?'<span class="sf-meta-quiet">'+esc(ch.className)+'</span>':'')+'</div>'
    +'<div class="sf-parent-today-chips">'
    +'<span class="sf-parent-today-chip fee-status fee-'+todayAttTone(ch.todayAttendanceStatus)+'">'+esc(todayAttLabel(ch.todayAttendanceStatus))+'</span>'
    +(ch.overdueHomeworkCount>0?'<span class="sf-parent-today-chip fee-status fee-unpaid">'+ch.overdueHomeworkCount+' overdue HW</span>':'')
    +(ch.dueTodayHomeworkCount>0?'<span class="sf-parent-today-chip fee-status fee-part_payment">'+ch.dueTodayHomeworkCount+' due today</span>':'')
    +(ch.pendingProofCount>0?'<span class="sf-parent-today-chip fee-status fee-part_payment">'+ch.pendingProofCount+' proof pending</span>':'')
    +(ch.rejectedProofCount>0?'<span class="sf-parent-today-chip fee-status fee-unpaid">'+ch.rejectedProofCount+' proof rejected</span>':'')
    +(ch.outstandingFee>0?'<span class="sf-parent-today-chip sf-num">Bal: '+esc(money(ch.outstandingFee))+'</span>':'<span class="sf-parent-today-chip fee-status fee-paid">Fees settled</span>')
    +'</div></div>').join('')+'</div>')
   :'<p class="muted" style="margin:0;font-size:13px">Your linked children\'s daily attendance, homework due today, and fee status will appear here.</p>')
  +'</section>';

 el.innerHTML=''
  +quickActionsHtml
  +todayBriefingHtml
  +(actionableAlerts.length
   ?('<section class="sf-dash-card sf-parent-alerts-card" aria-label="Actionable family notifications"><div class="sf-dash-card-head"><div><h3>Actionable notifications</h3><p class="sf-meta-line">'+(isFocusedChild?'Items needing attention for '+esc(focusedChild.full_name):'Important family items across your linked children')+'</p></div></div><div class="sf-admin-task-list">'+actionableAlerts.map(al=>'<div class="sf-admin-task-row is-'+esc(al.severity)+'"><div class="sf-admin-task-copy"><strong>'+esc(al.title)+'</strong><span>'+esc(al.detail)+'</span></div><button type="button" class="secondary btn-sm" data-jump-tab="'+esc(al.tab)+'">'+esc(al.cta)+'</button></div>').join('')+'</div></section>')
   :'')

  +'<div class="sf-parent-hero">'
  +'<div class="sf-parent-hero-copy">'
  +'<span class="sf-parent-hero-kicker">'+esc(heroKicker)+'</span>'
  +'<h2>'+esc(heroTitle)+'</h2>'
  +'<p>'+esc(heroSub)+'</p>'
  +'<div class="sf-parent-hero-actions">'
  +heroCta
  +(isFocusedChild?'<button type="button" class="secondary" data-focus-only="all">All Children Overview</button>':'<button type="button" class="secondary" data-jump-tab="messages">Message a Teacher</button>')
  +'</div>'
  +'</div>'
  +'<div class="sf-parent-hero-media">'
  +'<img src="/assets/school/parent-family-welcome.jpg" alt="Smiling African mother and father helping their cheerful children in crisp school uniforms get ready for school in a bright sunlit entryway" loading="eager" fetchpriority="high" decoding="async" referrerpolicy="no-referrer">'
  +'</div>'
  +'</div>'

  +'<div class="sf-parent-kpi-grid">'
  +'<article class="kpi-card"><div class="kpi-icon kpi-solid-blue" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div><div class="kpi-card-body"><div class="kpi-card-label">Linked Children</div><strong id="childCount" class="kpi-card-value sf-num">'+children.length+'</strong><div class="kpi-card-note">'+(isFocusedChild?'Focused on '+esc(focusedChild.full_name):'One verified parent account')+'</div></div></article>'
  +'<article class="kpi-card"><div class="kpi-icon '+(balTotal>0?'kpi-solid-amber':'kpi-solid-emerald')+'" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg></div><div class="kpi-card-body"><div class="kpi-card-label">'+(isFocusedChild?'Child Fee Balance':'Family Fee Balance')+'</div><strong id="balance" class="kpi-card-value sf-num">'+money(balTotal)+'</strong><div class="kpi-card-note">'+(balTotal===0&&scopedFees.length?'All balances cleared':scopedFees.length?feePct+'% of billed fees paid':'No fee bills posted yet')+'</div></div></article>'
  +'<article class="kpi-card"><div class="kpi-icon kpi-solid-emerald" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg></div><div class="kpi-card-body"><div class="kpi-card-label">Attendance Rate</div><strong class="kpi-card-value sf-num">'+(attRate!==null?attRate+'%':'—')+'</strong><div class="kpi-card-note">'+(attendanceAlerts.length?attendanceAlerts.length+' attendance alert'+(attendanceAlerts.length===1?'':'s'):scopedAttendance.length?scopedAttendance.length+' recorded days':'No days marked yet')+'</div></div></article>'
  +'<article class="kpi-card"><div class="kpi-icon kpi-solid-purple" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div><div class="kpi-card-body"><div class="kpi-card-label">Academic Average</div><strong id="resultCount" class="kpi-card-value sf-num">'+(avgPct!==null?avgPct+'%':String(scopedResults.length))+'</strong><div class="kpi-card-note">'+(scopedResults.length?scopedResults.length+' published subject scores':'No results published yet')+'</div></div></article>'
  +'</div>'

  +'<div class="sf-dash-section">'
  +'<div class="sf-dash-section-head"><div><h3>My children ('+children.length+')</h3><p class="sf-meta-line">Select any child to inspect only their attendance, results, timetable, fees, and teacher messages.</p></div><button type="button" class="secondary btn-sm" data-jump-tab="children">Full profiles →</button></div>'
  +childrenCardsHtml
  +'</div>'

  +'<div class="sf-dash-bento">'
  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>Homework &amp; upcoming assignments</h3><p class="sf-meta-line">'+(homeworkSummary.pendingCount>0?homeworkSummary.pendingCount+' pending'+(homeworkSummary.overdueCount>0?' · '+homeworkSummary.overdueCount+' overdue':''):'Deadlines and submission status per child')+'</p></div><button type="button" class="secondary btn-sm" data-jump-tab="academics">Timetable &amp; Homework</button></div>'
  +(homeworkSummary.items.length
   ?('<div class="sf-dash-list">'+homeworkSummary.items.map(hw=>{
    const tone=hw.isOverdue?'unpaid':hw.isSubmitted?'paid':'part_payment';
    return '<div class="sf-dash-list-row"><div><strong>'+esc(hw.title)+'</strong><span>'+esc(hw.studentName)+' · '+esc(hw.subject)+(hw.dueDate?' · Due '+esc(hw.dueDate):'')+'</span></div><div class="sf-dash-list-end"><span class="fee-status fee-'+tone+'">'+esc(hw.statusLabel)+'</span></div></div>';
   }).join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">No homework assignments posted yet for '+(isFocusedChild?esc(focusedChild.full_name):'your linked children')+'.</p>')
  +'</article>'
  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>'+(children.length>1&&!isFocusedChild?'Family school fees &amp; recent payments':'School fees &amp; recent payments')+'</h3><p class="sf-meta-line">Individual balances stay separate for every child.</p></div><button type="button" class="secondary btn-sm" data-jump-tab="fees">Open Fees</button></div>'
  +(scopedFees.length
   ?('<div class="sf-fee-progress-mini"><div class="sf-fee-progress-meta"><span>Paid '+money(paidTotal)+' of '+money(dueTotal)+'</span><strong class="sf-num">'+feePct+'%</strong></div><div class="sf-fee-bar"><div class="sf-fee-bar-fill" style="width:'+feePct+'%"></div></div></div>')
   :'<p class="muted" style="margin:0">No fee records posted yet for this term.</p>')
  +familyFeeMiniList
  +(recentPaymentItems.length
   ?('<div class="sf-dash-list">'+recentPaymentItems.map(item=>'<div class="sf-dash-list-row"><div><strong>'+esc(item.title)+'</strong><span>'+esc(item.sub)+'</span></div><div class="sf-dash-list-end"><strong class="sf-num">'+esc(item.amount)+'</strong><br><span class="fee-status fee-'+esc(item.tone)+'">'+esc(item.statusLabel)+'</span></div></div>').join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">Recent payment receipts and bank transfer proofs will appear here once recorded.</p>')
  +'</article>'

  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>Attendance alerts</h3><p class="sf-meta-line">Recent absences, late arrivals, or attendance below 90%.</p></div><div class="row-tight" style="gap:6px;flex-wrap:wrap"><button type="button" class="secondary btn-sm" data-toggle-parent-push="1">'+(parentPushSubscribed?'Push alerts: On':'Enable push alerts')+'</button><button type="button" class="secondary btn-sm" data-jump-tab="attendance">Attendance</button></div></div>'
  +(attendanceAlerts.length
   ?('<div class="sf-dash-list">'+attendanceAlerts.map(al=>'<div class="sf-dash-list-row"><div><strong>'+esc(al.title)+'</strong><span>'+esc(al.detail)+'</span></div><div class="sf-dash-list-end"><span class="fee-status fee-'+(al.severity==='urgent'?'unpaid':'part_payment')+'">'+esc(al.date||'Alert')+'</span></div></div>').join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">'+(scopedAttendance.length?'Great news — no attendance alerts across your recorded school days.':'Attendance alerts will appear here automatically once teachers submit roll call.')+'</p>')
  +'</article>'

  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>Academic updates</h3><p class="sf-meta-line">Latest published subject scores attributed per child.</p></div><button type="button" class="secondary btn-sm" data-jump-tab="results">All Results</button></div>'
  +(academicUpdates.length
   ?('<div class="sf-dash-list">'+academicUpdates.map(u=>'<div class="sf-dash-list-row"><div><strong>'+esc(u.studentName)+' · '+esc(u.subject)+'</strong><span>'+(u.className?esc(u.className)+' · ':'')+esc(u.termLabel||'Latest term')+'</span></div><div class="sf-dash-list-end"><strong class="sf-num">'+(Number.isFinite(u.percentage)?u.percentage+'%':'—')+'</strong>'+(u.grade?'<br><span class="sf-meta-quiet">Grade '+esc(u.grade)+'</span>':'')+'</div></div>').join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">Latest subject scores and report card updates will appear here as teachers publish them.</p>')
  +'</article>'

  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>School announcements</h3><p class="sf-meta-line">'+(unreadAnns>0?unreadAnns+' unread notice'+(unreadAnns===1?'':'s')+' from your school':'Official school notices and dates')+'</p></div><button type="button" class="secondary btn-sm" data-jump-tab="announcements">All notices</button></div>'
  +(activeAnns.length
   ?('<div class="sf-dash-list">'+activeAnns.slice(0,3).map(a=>{
    const dt=a.created_at?new Date(a.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short'}):'';
    return '<div class="sf-dash-list-row"><div><strong>'+esc(a.title)+'</strong><span>'+esc(String(a.body||'').slice(0,95))+(String(a.body||'').length>95?'…':'')+'</span></div><div class="sf-dash-list-end"><span class="sf-meta-quiet">'+esc(dt)+'</span></div></div>';
   }).join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">No active school announcements right now.</p>')
  +'</article>'

  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>Upcoming meetings &amp; events</h3><p class="sf-meta-line">Scheduled parent–teacher calls and school events.</p></div><button type="button" class="secondary btn-sm" data-jump-tab="meetings">Book / View</button></div>'
  +(upcomingMeetings.length
   ?('<div class="sf-dash-list">'+upcomingMeetings.map(m=>{
    const mChild=m.student_id?childName(m.student_id):'';
    return '<div class="sf-dash-list-row"><div><strong>'+esc(m.title)+'</strong><span>'+(mChild?esc(mChild)+' · ':'')+esc(m.host_name||'School Staff')+' · '+esc(formatMeetingTime(m.started_at||m.scheduled_for||m.created_at))+'</span></div><div class="sf-dash-list-end"><span class="sf-meeting-status is-'+esc(m.status)+'">'+esc(m.status==='live'?'Live Now':'Scheduled')+'</span></div></div>';
   }).join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">No upcoming meetings booked. Schedule a 1-on-1 call with any child\'s teacher anytime.</p>')
  +'</article>'

  +'<article class="sf-dash-card">'
  +'<div class="sf-dash-card-head"><div><h3>Recent teacher communication</h3><p class="sf-meta-line">Conversations clearly tagged by child.</p></div><button type="button" class="secondary btn-sm" data-jump-tab="messages">Open Messages</button></div>'
  +(recentConvs.length
   ?('<div class="sf-dash-list">'+recentConvs.map(cv=>{
    const dt=cv.updated_at?new Date(cv.updated_at).toLocaleDateString('en-GB',{day:'numeric',month:'short'}):'';
    const cLabel=cv.student_id?childName(cv.student_id):'';
    return '<div class="sf-dash-list-row"><div><strong>'+esc(cv.subject)+'</strong><span>'+(cLabel?esc(cLabel)+' · ':'')+esc(formatParentConvType(cv.conversation_type))+'</span></div><div class="sf-dash-list-end"><span class="sf-meta-quiet">'+esc(dt)+'</span></div></div>';
   }).join('')+'</div>')
   :'<p class="muted" style="font-size:13px;margin:0">No messages yet. Reach out to a class teacher or school office whenever needed.</p>')
  +'</article>'
  +'</div>';
}
$('overview')?.addEventListener('click',e=>{
 const pushBtn=e.target.closest('[data-toggle-parent-push]');
 if(pushBtn){
  toggleParentPushAlerts().catch(err=>showToast(err?.message||'Could not update push alert setting.',{type:'error'}));
  return;
 }
 const focusOnly=e.target.closest('[data-focus-only]');
 if(focusOnly){
  selectedChildId=focusOnly.dataset.focusOnly||'all';
  activeProofFeeId=null;
  pendingPaymentBreakdown=null;
  render();
  return;
 }
 const payFeeBtn=e.target.closest('[data-jump-pay-fee]');
 if(payFeeBtn){
  activeProofFeeId=payFeeBtn.dataset.jumpPayFee||null;
  pendingPaymentBreakdown=null;
  setParentTab('fees');
  renderParentFeesSection();
  setTimeout(()=>{($('parentProofForm')||$('fees'))?.scrollIntoView({behavior:'smooth',block:'nearest'});},60);
  return;
 }
 const btn=e.target.closest('[data-jump-tab]');
 if(!btn)return;
 if(btn.dataset.focusChild){
  selectedChildId=btn.dataset.focusChild;
  activeProofFeeId=null;
  pendingPaymentBreakdown=null;
  render();
 }
 setParentTab(btn.dataset.jumpTab);
});
function renderParentFeesSection(){
 const el=$('fees');
 if(!el)return;
 const normalizedProofs=feeProofs.map(p=>({...p,amount:p.amount??p.amount_ngn??0}));
 const dash=computeParentFinancialDashboard({
  children,
  fees,
  payments:feePayments,
  proofs:normalizedProofs,
  selectedChildId,
 });
 const scopedFees=dash.scopedFees;
 const scopedProofs=filterBySelectedChild(feeProofs);
 const isFocusedChild=selectedChildId!=='all'&&children.some(c=>c.id===selectedChildId);
 const focusedChild=isFocusedChild?children.find(c=>c.id===selectedChildId):null;
 const feeDueTotal=dash.kpis.totalCharged;
 const feePaidTotal=dash.kpis.totalPaid;
 const feeBalTotal=dash.kpis.outstandingBalance;
 const feePaidPct=dash.kpis.paymentProgressPct;
 const pendingProofCount=scopedProofs.filter(p=>p.status==='pending').length;
 const firstUnpaidFee=dash.outstandingItems[0]||null;
 const firstPaidFee=scopedFees.find(f=>Number(f.paid||0)>0)||null;
 const overallStatusLabel=!scopedFees.length?'No bills posted':feeBalTotal===0?'Fully Paid':feePaidTotal>0?'Part Payment':'Balance Due';
 const overallStatusTone=!scopedFees.length?'neutral':feeBalTotal===0?'paid':feePaidTotal>0?'part_payment':'unpaid';

 const heroActionHtml=firstUnpaidFee
  ?'<button type="button" data-open-proof="'+esc(firstUnpaidFee.id)+'">Pay '+esc(childName(firstUnpaidFee.student_id).split(' ')[0])+'\'s Fees (Bank Transfer)</button>'
  :(firstPaidFee?'<button type="button" data-parent-print-receipt="'+esc(firstPaidFee.id)+'">Download / Print Official Receipt</button>':'');

 const kpiRowHtml=''
  +'<div class="sf-pfin-kpi-grid" role="region" aria-label="Financial summary key metrics">'
  +'<article class="sf-pfin-kpi-card"><span class="sf-pfin-kpi-label">Total Fees Charged</span><strong class="sf-pfin-kpi-val sf-num">'+money(feeDueTotal)+'</strong><span class="sf-pfin-kpi-sub">'+scopedFees.length+' recorded '+(scopedFees.length===1?'term bill':'term bills')+'</span></article>'
  +'<article class="sf-pfin-kpi-card is-paid"><span class="sf-pfin-kpi-label">Total Amount Paid</span><strong class="sf-pfin-kpi-val sf-num">'+money(feePaidTotal)+'</strong><span class="sf-pfin-kpi-sub">'+dash.kpis.confirmedPaymentsCount+' confirmed '+(dash.kpis.confirmedPaymentsCount===1?'payment':'payments')+'</span></article>'
  +'<article class="sf-pfin-kpi-card '+(feeBalTotal>0?'is-outstanding':'is-settled')+'"><span class="sf-pfin-kpi-label">Outstanding Balance</span><strong class="sf-pfin-kpi-val sf-num">'+money(feeBalTotal)+'</strong><span class="sf-pfin-kpi-sub">'+(dash.kpis.overdueCount>0?(dash.kpis.overdueCount+' overdue · '+money(dash.kpis.overdueBalance)):feeBalTotal>0?'Remaining balance':'All bills settled')+'</span></article>'
  +'<article class="sf-pfin-kpi-card"><span class="sf-pfin-kpi-label">Payment Progress</span><strong class="sf-pfin-kpi-val sf-num">'+feePaidPct.toFixed(1)+'%</strong><div class="sf-fee-bar" style="margin-top:8px"><div class="sf-fee-bar-fill" style="width:'+Math.min(100,Math.max(0,feePaidPct))+'%"></div></div></article>'
  +'</div>';

 const termCompHtml=dash.termComparison
  ?('<div class="sf-pfin-comp-card">'
   +'<div class="sf-pfin-card-head"><h4>Previous vs Current Term</h4><span class="sf-meta-line">Verified from recorded term bills</span></div>'
   +'<div class="sf-pfin-comp-grid">'
   +'<div class="sf-pfin-comp-col"><span class="sf-pfin-comp-eyebrow">Previous Term</span><strong>'+esc(dash.termComparison.previousTerm.label)+'</strong><div class="sf-num">Billed: '+money(dash.termComparison.previousTerm.charged)+'</div><div class="sf-num is-good-txt">Paid: '+money(dash.termComparison.previousTerm.paid)+' ('+dash.termComparison.previousTerm.progressPct.toFixed(0)+'%)</div></div>'
   +'<div class="sf-pfin-comp-col is-current"><span class="sf-pfin-comp-eyebrow">Current Term</span><strong>'+esc(dash.termComparison.currentTerm.label)+'</strong><div class="sf-num">Billed: '+money(dash.termComparison.currentTerm.charged)+'</div><div class="sf-num is-good-txt">Paid: '+money(dash.termComparison.currentTerm.paid)+' ('+dash.termComparison.currentTerm.progressPct.toFixed(0)+'%)</div></div>'
   +'</div>'
   +'<div class="sf-pfin-comp-deltas">'
   +'<span>Billed change: <strong class="sf-num">'+(dash.termComparison.chargedDelta>=0?'+':'')+money(dash.termComparison.chargedDelta)+'</strong></span>'
   +'<span>Settlement change: <strong class="sf-num '+(dash.termComparison.progressDelta>=0?'is-good-txt':'is-warn-txt')+'">'+(dash.termComparison.progressDelta>=0?'+':'')+dash.termComparison.progressDelta.toFixed(1)+'%</strong></span>'
   +'</div></div>')
  :'';

 const analyticsSectionHtml=''
  +'<div class="sf-pfin-analytics-grid" style="margin-top:18px">'
  +'<section class="sf-pfin-panel"><div class="sf-pfin-card-head"><h3>Paid vs Outstanding</h3><span class="sf-meta-line">Confirmed payments only</span></div>'
  +renderPaidVsOutstandingSvgChart({totalCharged:feeDueTotal,totalPaid:feePaidTotal,outstandingBalance:feeBalTotal,progressPct:feePaidPct,currencySymbol:parentSchoolCurrency.symbol})
  +(dash.kpis.excludedPaymentsCount>0?'<p class="sf-pfin-integrity-note">'+dash.kpis.excludedPaymentsCount+' pending, rejected, failed, or reversed '+(dash.kpis.excludedPaymentsCount===1?'entry is':'entries are')+' excluded from your confirmed paid total.</p>':'')
  +'</section>'
  +'<section class="sf-pfin-panel"><div class="sf-pfin-card-head"><h3>Term-by-Term Financial Summary</h3><span class="sf-meta-line">'+dash.termSummaries.length+' academic '+(dash.termSummaries.length===1?'term':'terms')+'</span></div>'
  +renderTermComparisonSvgChart({termSummaries:dash.termSummaries,currencySymbol:parentSchoolCurrency.symbol})
  +termCompHtml
  +'</section>'
  +'</div>';

 const familyFeeBreakdownHtml=dash.childCount>=2
  ?('<div class="sf-family-fees-box" style="margin-top:18px">'
   +'<div class="sf-dash-section-head"><div><h3>Family Financial Summary ('+dash.childCount+' children)</h3><p class="sf-meta-line">Select any child to inspect their individual analytics, itemized fees, and receipts — or view your combined family totals.</p></div>'
   +(isFocusedChild?'<button type="button" class="secondary btn-sm" data-fees-select-child="all">Show all children</button>':'')
   +'</div>'
   +'<div class="sf-family-child-fee-grid">'+dash.perChildSummaries.map(ch=>{
    const childObj=children.find(c=>c.id===ch.studentId);
    const firstName=String(ch.fullName||'Student').split(' ')[0];
    const isSel=selectedChildId===ch.studentId;
    const stTone=ch.billCount===0?'neutral':ch.outstandingBalance===0?'paid':ch.totalPaid>0?'part_payment':'unpaid';
    const stLabel=ch.billCount===0?'No bills yet':ch.outstandingBalance===0?'Paid in full':ch.totalPaid>0?'Part payment':'Balance due';
    const unpaidForChild=fees.find(f=>String(f.student_id)===ch.studentId&&Math.max(0,Number(f.amount_due||0)-Number(f.amount_paid||0))>0);
    return '<article class="sf-family-child-fee-card'+(isSel?' is-selected':'')+'">'
     +'<div class="sf-family-child-fee-head">'
     +renderStudentAvatarHtml(childObj,'sm')
     +'<div class="sf-dash-child-id"><strong>'+esc(ch.fullName)+'</strong><span>'+(ch.className?esc(ch.className)+' · ':'')+'<span class="sf-mono">'+esc(ch.studentCode||'ID pending')+'</span></span></div>'
     +'<span class="fee-status fee-'+esc(stTone)+'">'+esc(stLabel)+'</span>'
     +'</div>'
     +'<div class="sf-family-child-fee-nums">'
     +'<div><span>Billed</span><strong class="sf-num">'+money(ch.totalCharged)+'</strong></div>'
     +'<div><span>Paid</span><strong class="sf-num is-good-txt">'+money(ch.totalPaid)+'</strong></div>'
     +'<div><span>Balance</span><strong class="sf-num '+(ch.outstandingBalance>0?'is-warn-txt':'is-good-txt')+'">'+money(ch.outstandingBalance)+'</strong></div>'
     +'</div>'
     +'<div class="sf-fee-stmt-actions">'
     +(unpaidForChild?'<button type="button" class="btn-sm" data-open-proof="'+esc(unpaidForChild.id)+'">Pay '+esc(firstName)+'\'s fees</button>':'')
     +'<button type="button" class="secondary btn-sm" data-fees-select-child="'+esc(isSel?'all':ch.studentId)+'">'+(isSel?'Showing '+esc(firstName):'Focus '+esc(firstName)+' ('+ch.progressPct.toFixed(0)+'% paid)')+'</button>'
     +'</div>'
     +'</article>';
   }).join('')+'</div></div>')
  :'';

 const breakdownSectionHtml=dash.feeBreakdown.length
  ?('<section class="sf-pfin-panel" style="margin-top:18px"><div class="sf-pfin-card-head"><div><h3>Fee Breakdown'+(focusedChild?' — '+esc(focusedChild.full_name):'')+'</h3><p class="sf-meta-line">'+(dash.hasItemizedBreakdown?'Itemized strictly from official school fee line items.':'Displayed from recorded term fee totals (no line-item split recorded by school yet).')+'</p></div></div>'
   +'<div class="sf-pfin-breakdown-list">'
   +dash.feeBreakdown.map(cat=>'<div class="sf-pfin-breakdown-row">'
    +'<div class="sf-pfin-breakdown-top"><strong>'+esc(cat.label)+'</strong><span class="sf-num"><strong>'+money(cat.amount)+'</strong> <small class="muted">('+cat.sharePct.toFixed(1)+'%)</small></span></div>'
    +'<div class="sf-fee-bar"><div class="sf-fee-bar-fill" style="width:'+Math.min(100,Math.max(2,cat.sharePct))+'%"></div></div>'
    +(cat.items&&cat.items.length?'<div class="sf-pfin-breakdown-items">'+cat.items.map(it=>'<span class="sf-pfin-breakdown-sub">'+esc(it.label)+' · <strong class="sf-num">'+money(it.amount)+'</strong> ('+esc(it.studentName)+')</span>').join('')+'</div>':'')
    +'</div>').join('')
   +'</div></section>')
  :'';

 const paymentInstructionsHtml=parentSchoolBankInfo
  ?('<section class="sf-pfin-panel sf-pfin-bank-box" style="margin-top:16px">'
   +'<div class="sf-pfin-card-head"><div><h3>Official School Payment Instructions</h3><p class="sf-meta-line">Copy the school account number below, make your bank transfer, then submit your transfer reference.</p></div>'
   +(parentSchoolBankInfo.accountNumber?'<button type="button" class="secondary btn-sm sf-parent-bank-copy-btn" id="copyParentBankAcctBtn" data-copy-acct="'+esc(parentSchoolBankInfo.accountNumber)+'">Copy Account Number</button>':'')
   +'</div>'
   +'<div class="sf-pfin-bank-grid">'
   +(parentSchoolBankInfo.bankName?'<div><span>Bank Name</span><strong>'+esc(parentSchoolBankInfo.bankName)+'</strong></div>':'')
   +(parentSchoolBankInfo.accountName?'<div><span>Account Name</span><strong>'+esc(parentSchoolBankInfo.accountName)+'</strong></div>':'')
   +(parentSchoolBankInfo.accountNumber?'<div><span>Account Number</span><strong class="sf-mono">'+esc(parentSchoolBankInfo.accountNumber)+'</strong></div>':'')
   +'</div>'
   +(parentSchoolBankInfo.instructions?'<p class="sf-meta-line" style="margin:10px 0 0">'+esc(parentSchoolBankInfo.instructions)+'</p>':'')
   +'</section>')
  :'';

 const activeFeeForProof=activeProofFeeId?fees.find(f=>f.id===activeProofFeeId):null;
 const activeChildForProof=activeFeeForProof?children.find(c=>c.id===activeFeeForProof.student_id):null;
 const todayIso=new Date().toISOString().slice(0,10);
 const lastPayer=readParentLastPayer();
 let proofFormHtml='';
 if(pendingPaymentBreakdown){
  const b=pendingPaymentBreakdown;
  proofFormHtml='<div id="parentPaymentConfirmCard" class="sf-proof-drawer sf-payment-review-card">'
   +'<div class="sf-proof-drawer-head"><div><span class="sf-fees-eyebrow">Step 2 of 2 · Review Payment Breakdown</span><h4>Confirm school fee payment for '+esc(b.studentName)+'</h4><p class="sf-meta-line">Please verify the child details and amounts below before submitting your transfer proof to the school bursar.</p></div><button type="button" class="secondary btn-sm" id="cancelParentProofBtn">Close</button></div>'
   +'<div class="sf-payment-breakdown-list">'
   +'<div class="sf-breakdown-row"><span>Student</span><strong>'+esc(b.studentName)+(b.className?' ('+esc(b.className)+')':'')+(b.studentCode?' · <span class="sf-mono">'+esc(b.studentCode)+'</span>':'')+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Academic Session &amp; Term</span><strong>'+esc(b.academicYear)+' · '+esc(b.term)+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Total Term Fees</span><strong class="sf-num">'+money(b.totalDue)+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Previously Paid</span><strong class="sf-num is-good-txt">'+money(b.alreadyPaid)+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Current Outstanding Balance</span><strong class="sf-num">'+money(b.currentBalance)+'</strong></div>'
   +'<div class="sf-breakdown-row is-highlight"><span>Amount You Are Paying Now</span><strong class="sf-num">'+money(b.payAmount)+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Projected Balance After Approval</span><strong class="sf-num '+(b.remainingAfter>0?'is-warn-txt':'is-good-txt')+'">'+money(b.remainingAfter)+(b.remainingAfter===0?' (Paid in full)':'')+'</strong></div>'
   +'<div class="sf-breakdown-row"><span>Bank Transfer Details</span><strong>'+esc(b.senderBank)+' · '+esc(b.senderName)+' · <span class="sf-mono">'+esc(b.transferReference)+'</span> ('+esc(b.transferDate)+')</strong></div>'
   +(b.note?'<div class="sf-breakdown-row"><span>Note</span><strong>'+esc(b.note)+'</strong></div>':'')
   +'</div>'
   +'<div class="row-tight" style="flex-wrap:wrap;gap:8px;margin-top:14px">'
   +'<button type="button" id="confirmParentPaymentBtn">Confirm &amp; submit payment proof</button>'
   +'<button type="button" class="secondary" id="editParentPaymentBtn">Edit details</button>'
   +'<button type="button" class="secondary" data-cancel-proof="1">Cancel</button>'
   +'</div></div>';
 }else if(activeFeeForProof&&activeChildForProof){
  const curBal=Math.max(0,Number(activeFeeForProof.amount_due||0)-Number(activeFeeForProof.amount_paid||0));
  const halfBal=Math.max(1,Math.round((curBal/2)*100)/100);
  proofFormHtml='<form id="parentProofForm" class="sf-proof-drawer">'
   +'<div class="sf-proof-drawer-head"><div><span class="sf-fees-eyebrow">Step 1 of 2 · Payment Details</span><h4>Pay school fees for '+esc(activeChildForProof.full_name)+'</h4><p class="sf-meta-line">'+(childClassLabel(activeChildForProof)?esc(childClassLabel(activeChildForProof))+' · ':'')+(activeChildForProof.student_code?'<span class="sf-mono">'+esc(activeChildForProof.student_code)+'</span> · ':'')+esc(activeFeeForProof.academic_year)+' '+esc(activeFeeForProof.term)+' · Remaining balance: <strong class="sf-num">'+money(curBal)+'</strong></p></div><button type="button" class="secondary btn-sm" id="cancelParentProofBtn">Close</button></div>'
   +'<p class="muted" style="margin:0 0 12px;font-size:13px">Transfer directly into your school\'s official bank account with zero gateway charges, then enter your transfer reference below. You will review the full payment breakdown before confirming.</p>'
   +'<div class="grid">'
   +'<div class="field"><label for="pProofAmount">Amount transferred ('+esc(parentSchoolCurrency.symbol)+')</label><input id="pProofAmount" type="number" min="1" max="'+esc(String(curBal))+'" step="0.01" required value="'+esc(String(Math.max(1,curBal)))+'"><div class="sf-proof-amount-presets"><button type="button" class="secondary btn-sm" data-proof-amount-preset="'+esc(String(Math.max(1,curBal)))+'">Full Balance ('+esc(money(curBal))+')</button>'+(curBal>=2?'<button type="button" class="secondary btn-sm" data-proof-amount-preset="'+esc(String(halfBal))+'">Half ('+esc(money(halfBal))+')</button>':'')+'</div></div>'
   +'<div class="field"><label for="pProofDate">Transfer date</label><input id="pProofDate" type="date" required value="'+esc(todayIso)+'"></div>'
   +'<div class="field"><label for="pProofSender">Sender account name</label><input id="pProofSender" required maxlength="140" value="'+esc(lastPayer.senderName)+'" placeholder="Name on the sending bank account"></div>'
   +'<div class="field"><label for="pProofBank">Sending bank</label><input id="pProofBank" required maxlength="100" value="'+esc(lastPayer.senderBank)+'" placeholder="e.g. GTBank, Access, Zenith, OPay"></div>'
   +'<div class="field"><label for="pProofRef">Transfer reference / Session ID</label><input id="pProofRef" required maxlength="120" placeholder="Receipt or bank session ID"></div>'
   +'<div class="field"><label for="pProofNote">Note (optional)</label><input id="pProofNote" maxlength="240" placeholder="e.g. Part payment for '+esc(activeChildForProof.full_name)+'"></div>'
   +'</div>'
   +'<div class="row-tight" style="flex-wrap:wrap;gap:8px;margin-top:8px"><button type="submit">Review payment breakdown →</button><button type="button" class="secondary" data-cancel-proof="1">Cancel</button></div>'
   +'</form>';
 }

 const statementsHtml=scopedFees.length
  ?('<div class="sf-fee-statement-grid">'+scopedFees.map(x=>{
   const stu=children.find(c=>c.id===x.student_id);
   const cls=childClassLabel(stu);
   const due=x.charged;
   const paid=x.paid;
   const bal=x.outstanding;
   const pct=due>0?Math.min(100,Math.round((paid/due)*100)):(paid>0?100:0);
   const stKey=bal===0&&due>0?'paid':paid>0?'part_payment':'unpaid';
   const stLabel=x.isOverdue?'Overdue':stKey==='paid'?'Paid in full':stKey==='part_payment'?'Part payment':'Balance due';
   const pendingForThis=scopedProofs.filter(p=>p.fee_record_id===x.id&&p.status==='pending').length;
   const firstName=String(stu?.full_name||'Student').split(' ')[0];
   return '<article class="sf-fee-statement-card'+(x.isOverdue?' is-overdue':'')+'">'
    +'<div class="sf-fee-stmt-head">'
    +'<div class="sf-dash-child-top">'+renderStudentAvatarHtml(stu,'sm')+'<div><h4>'+esc(stu?.full_name||'Student')+'</h4><div class="sf-meta-line">'+(cls?'<span>'+esc(cls)+'</span><span aria-hidden="true">·</span>':'')+'<span>'+esc(x.academic_year||'Session')+' · '+esc(x.term||'Term')+'</span>'+(x.dueDate?'<span aria-hidden="true">·</span><span>Due '+esc(x.dueDate)+'</span>':'')+'</div></div></div>'
    +'<span class="fee-status fee-'+(x.isOverdue?'unpaid':esc(stKey))+'">'+esc(stLabel)+'</span>'
    +'</div>'
    +'<div class="sf-fee-stmt-figures">'
    +'<div><span>Total school fees</span><strong class="sf-num">'+money(due)+'</strong></div>'
    +'<div><span>Amount paid</span><strong class="sf-num is-good-txt">'+money(paid)+'</strong></div>'
    +'<div><span>Outstanding balance</span><strong class="sf-num '+(bal>0?'is-warn-txt':'is-good-txt')+'">'+money(bal)+'</strong></div>'
    +'</div>'
    +'<div class="sf-fee-progress-mini"><div class="sf-fee-progress-meta"><span>Settlement progress</span><strong class="sf-num">'+pct+'%</strong></div><div class="sf-fee-bar"><div class="sf-fee-bar-fill" style="width:'+pct+'%"></div></div></div>'
    +(pendingForThis?'<div class="sf-fee-pending-note">'+pendingForThis+' transfer proof'+(pendingForThis===1?'':'s')+' awaiting school bursar verification for '+esc(firstName)+'.</div>':'')
    +'<div class="sf-fee-stmt-actions">'
    +(bal>0?'<button type="button" class="btn-sm" data-open-proof="'+esc(x.id)+'">Pay '+esc(firstName)+'\'s fees</button>':'')
    +(paid>0?'<button type="button" class="secondary btn-sm" data-parent-print-receipt="'+esc(x.id)+'">Print '+esc(firstName)+'\'s receipt</button>':'')
    +'</div>'
    +'</article>';
  }).join('')+'</div>')
  :'<div class="sf-empty-state"><strong>No fee bills recorded yet</strong><p class="muted">When your school posts term tuition or levy invoices for '+(focusedChild?esc(focusedChild.full_name):'your children')+', the breakdown and receipt options will appear here.</p></div>';

 const receiptsHistoryHtml=dash.paymentHistory.length
  ?('<div class="sub-section" style="margin-top:22px"><div class="sf-dash-section-head"><div><h3>Payment History &amp; Receipts'+(focusedChild?' — '+esc(focusedChild.full_name):'')+'</h3><p class="sf-meta-line">Deduplicated ledger showing confirmed payments, pending proofs, rejected submissions, and reversals transparently.</p></div></div>'
   +'<div class="tablewrap sf-responsive-table"><table><thead><tr><th>Date</th><th>Student</th><th>Method &amp; Reference</th><th class="sf-num">Amount</th><th>Status</th><th>Receipt</th></tr></thead><tbody>'
   +dash.paymentHistory.map(row=>{
    const dt=row.date?new Date(row.date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—';
    const toneClass=row.statusTone==='success'?'paid':row.statusTone==='warning'?'part_payment':'unpaid';
    return '<tr>'
     +'<td data-label="Date" class="sf-num">'+esc(dt)+'</td>'
     +'<td data-label="Student"><strong>'+esc(row.studentName)+'</strong>'+(row.termLabel?'<br><small class="muted">'+esc(row.termLabel)+'</small>':'')+'</td>'
     +'<td data-label="Method">'+esc(formatPaymentMethodLabel(row.method))+(row.reference&&row.reference!=='—'?'<br><small class="sf-mono muted">'+esc(row.reference)+'</small>':'')+(row.note&&!row.countsAsPaid?'<br><small class="muted">'+esc(row.note)+'</small>':'')+'</td>'
     +'<td data-label="Amount" class="sf-num"><strong>'+money(row.amount)+'</strong></td>'
     +'<td data-label="Status"><span class="fee-status fee-'+toneClass+'">'+esc(row.statusLabel)+'</span></td>'
     +'<td data-label="Receipt">'+(row.canDownloadReceipt?'<div class="sf-row-actions"><button type="button" class="secondary btn-sm" data-parent-download-payment-pdf="'+esc(row.id)+'">Download PDF</button><button type="button" class="secondary btn-sm" data-parent-print-payment="'+esc(row.id)+'">Print</button></div>':'<span class="muted">—</span>')+'</td>'
     +'</tr>';
   }).join('')
   +'</tbody></table></div></div>')
  :'<div class="sf-empty-state" style="margin-top:20px"><strong>No payments recorded yet</strong><p class="muted">Confirmed school fee payments and official receipts will appear here as soon as they are verified.</p></div>';

 const heroHeading=focusedChild
  ?('Financial Dashboard — '+focusedChild.full_name)
  :(children.length>1?'Family Financial Dashboard':'Parent Financial Dashboard');

 el.innerHTML=''
  +'<div class="sf-fees-hero">'
  +'<figure class="sf-fees-hero-photo">'
  +'<img src="/assets/school/parent-child-fees-payment.jpg" alt="Happy African mother sitting with her smiling child in school uniform in a sunlit modern living room while paying school fees effortlessly on her smartphone" loading="eager" decoding="async" referrerpolicy="no-referrer">'
  +'<figcaption><strong>School fees made clear and stress-free</strong><span>Verified school balances · Zero hidden charges · Instant official receipts</span></figcaption>'
  +'</figure>'
  +'<div class="sf-fees-hero-panel">'
  +'<div class="sf-fees-hero-top">'
  +'<div><span class="sf-fees-eyebrow">'+(focusedChild?esc(childClassLabel(focusedChild)||'Student Statement'):children.length>1?'Family Billing · '+children.length+' Children':'School Fees &amp; Analytics')+'</span><h2>'+esc(heroHeading)+'</h2></div>'
  +'<span class="fee-status fee-'+esc(overallStatusTone)+'">'+esc(overallStatusLabel)+'</span>'
  +'</div>'
  +'<p class="sf-fees-reassure">'+(feeBalTotal===0&&scopedFees.length?'All recorded school fee balances here are fully settled. You can download or print official receipts anytime below.':'Track billed fees, confirmed payments, outstanding balances, term history, and verified official receipts in one transparent dashboard.')+(pendingProofCount>0?' You currently have <strong>'+pendingProofCount+' pending proof'+(pendingProofCount===1?'':'s')+'</strong> under bursar verification (not yet counted as paid).':'')+'</p>'
  +(heroActionHtml?'<div class="sf-fees-hero-actions">'+heroActionHtml+'</div>':'')
  +'</div>'
  +'</div>'
  +kpiRowHtml
  +proofFormHtml
  +paymentInstructionsHtml
  +'<div class="sub-section" style="margin-top:20px"><div class="sf-dash-section-head"><div><h3>Fee statements &amp; outstanding bills'+(focusedChild?' — '+esc(focusedChild.full_name):'')+'</h3><p class="sf-meta-line">Review each child\'s billed fees, due dates, remaining balance, and submit transfer proofs.</p></div></div>'+statementsHtml+'</div>'
  +familyFeeBreakdownHtml
  +breakdownSectionHtml
  +analyticsSectionHtml
  +receiptsHistoryHtml;
}
function render(){
 const label=user?.user_metadata?.full_name||(user?.email?user.email.split('@')[0]:'Parent');
 const initials=String(label).replace(/[^a-zA-Z0-9]/g,' ').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n.charAt(0)).join('').toUpperCase()||'PA';
 if($('parentUserAvatar'))$('parentUserAvatar').textContent=initials;
 if($('parentUserName'))$('parentUserName').textContent=user?.user_metadata?.full_name||user?.email||'Parent';
 $('welcome').textContent='Welcome back'+(label?', '+label:'');
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'';
 if($('parentWelcomeSub')){
  $('parentWelcomeSub').textContent=(activeSchoolName?activeSchoolName+' · ':'')+'Live attendance, academic results, homework, announcements, and school fees in one trusted space.';
 }
 const activeTermFallback=getActiveTermForDate();
 const latestTermRef=results[0]||fees[0]||null;
 renderTermProgressWidget($('parentTermProgress'),{
  academicYear:latestTermRef?.academic_year||activeTermFallback.academicYear,
  term:latestTermRef?.term||activeTermFallback.term,
  schoolId:schoolId||'default',
  editable:false,
 });
 renderParentChildSwitcher();
 renderParentDashboard();
 renderParentSchoolInfo();
 renderParentAnnouncementsSection();
 renderParentConversationList();
 renderParentMeetings();
 prepareParentBookForm();

 const scopedChildren=getActiveChildren();
 const scopedResults=filterBySelectedChild(results);
 const scopedAffective=filterBySelectedChild(affectiveRatings);
 const scopedAttendance=filterBySelectedChild(attendance);

 $('children').innerHTML='<div class="section-head"><h2>My children'+(selectedChildId!=='all'&&scopedChildren[0]?' — '+esc(scopedChildren[0].full_name):'')+'</h2><p>Student profiles, attendance consistency, latest term summary, fee progress, and 3-term average score trends.</p></div>'+(scopedChildren.length?scopedChildren.map(c=>{const childResults=results.filter(r=>r.student_id===c.id);const childAtt=attendance.filter(a=>a.student_id===c.id);const childFees=fees.filter(f=>f.student_id===c.id);const cls=childClassLabel(c);return '<article class="student student-detailed"><div class="student-head">'+renderStudentAvatarHtml(c,'lg')+'<div class="student-copy"><h3>'+esc(c.full_name)+'</h3><div class="sf-meta-line">'+(cls?'<span>'+esc(cls)+'</span><span aria-hidden="true">·</span>':'')+'<span>Student ID: <span class="sf-mono">'+esc(c.student_code||'Not assigned')+'</span></span></div></div></div>'+renderParentChildInsightsHtml({child:c,results:childResults,attendance:childAtt,fees:childFees})+renderTermScoreTrendHtml(childResults,{studentName:c.full_name,compact:true})+'</article>'}).join(''):'<div class="sf-empty-state"><strong>No linked children found</strong><p class="muted">Please contact your school office to complete account linking.</p></div>');

 const validPcts=scopedResults.map(r=>Number(r.percentage)).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
 const avgPct=validPcts.length?Math.round((validPcts.reduce((s,v)=>s+v,0)/validPcts.length)*10)/10:null;
 const passRate=validPcts.length?Math.round((validPcts.filter(v=>v>=50).length/validPcts.length)*1000)/10:null;
 const resultsStrip=scopedResults.length?renderMiniStripHtml([
  {label:'Published Records',value:String(scopedResults.length),sub:`Across ${scopedChildren.length} linked ${scopedChildren.length===1?'child':'children'}`},
  {label:'Overall Average',value:avgPct!==null?`${avgPct}%`:'—',sub:validPcts.length?`Based on ${validPcts.length} graded subjects`:'No percentages yet',tone:avgPct!==null&&avgPct>=70?'green':'default'},
  {label:'Pass Rate (≥50%)',value:passRate!==null?`${passRate}%`:'—',sub:validPcts.length?`${validPcts.filter(v=>v>=50).length}/${validPcts.length} passed`:'',tone:passRate!==null&&passRate>=80?'green':passRate!==null&&passRate<60?'amber':'default'}
 ]):'';
 const sortedRes=[...scopedResults].filter(r=>Number.isFinite(Number(r.percentage))).sort((a,b)=>Number(b.percentage)-Number(a.percentage));
 const topSubj=sortedRes[0],lowSubj=sortedRes.length>1?sortedRes[sortedRes.length-1]:null;
 const resInsight=scopedResults.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(avgPct!==null&&avgPct>=70?'is-good':avgPct!==null&&avgPct<50?'is-alert':'is-neutral')+'"><span class="sf-insight-tag">What these scores mean</span><p>'+(topSubj?'Strongest subject: <strong>'+esc(topSubj.subject)+' ('+esc(topSubj.percentage)+'%)</strong>. ':'')+(lowSubj&&Number(lowSubj.percentage)<65?'Area to encourage at home: <strong>'+esc(lowSubj.subject)+' ('+esc(lowSubj.percentage)+'%)</strong>. ':'')+'School grading scale: <strong>'+esc(formatGradingScaleSummary(parentGradingScale))+'</strong>.</p></div></div>')
  : '';
 const termGroups=new Map();
 for(const r of scopedResults){
  const key=[r.student_id,r.academic_year||'Session',r.term||'Term'].join('||');
  if(!termGroups.has(key))termGroups.set(key,{studentId:r.student_id,year:r.academic_year||'Session',term:r.term||'Term',scores:[]});
  if(Number.isFinite(Number(r.percentage)))termGroups.get(key).scores.push(Number(r.percentage));
 }
 const termHistoryRows=[...termGroups.values()].sort((a,b)=>String(b.year).localeCompare(String(a.year))||String(a.term).localeCompare(String(b.term)));
 const academicHistory=buildMultiTermAcademicHistory(scopedResults,parentGradingScale);
 const academicHistoryTrendHtml=academicHistory.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Multi-Term Performance Trend</h3>'+renderAcademicHistoryTrendHtml(academicHistory)+'</div>')
  :'';
 const scopedPublishedCards=filterBySelectedChild(parentReportCards).filter(rc=>rc.is_published);
 const publishedRemarksHtml=scopedPublishedCards.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Published Report Card Remarks</h3><div class="sf-rc-cards-list">'
   +scopedPublishedCards.map(rc=>'<article class="sf-rc-remark-card">'
    +'<div class="sf-rc-remark-head"><strong>'+esc(childName(rc.student_id))+'</strong><span class="sf-meta-line">'+esc(rc.term)+' · '+esc(rc.academic_year)+(rc.next_term_begins?' · Next term: '+esc(rc.next_term_begins):'')+'</span></div>'
    +'<div class="sf-rc-remarks-grid">'
    +'<div><span class="sf-rc-remark-label">Class Teacher\'s Comment</span><p>'+esc(rc.teacher_comment||'No comment recorded.')+'</p></div>'
    +'<div><span class="sf-rc-remark-label">Principal\'s Comment</span><p>'+esc(rc.principal_comment||'No comment recorded.')+'</p></div>'
    +'</div></article>').join('')
   +'</div></div>')
  :'';
 const termHistoryHtml=termHistoryRows.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Multi-term academic history &amp; printable report cards</h3><div class="tablewrap sf-responsive-table"><table><thead><tr><th>Student</th><th>Academic Year</th><th>Term</th><th class="sf-num">Subjects</th><th class="sf-num">Term Average</th><th>Grade</th><th>Report Card</th></tr></thead><tbody>'
   +termHistoryRows.map(g=>{
    const avg=g.scores.length?g.scores.reduce((a,b)=>a+b,0)/g.scores.length:NaN;
    const cls=childClassLabel(g.studentId);
    return '<tr><td data-label="Student"><strong>'+esc(childName(g.studentId))+'</strong>'+(cls?'<br><small class="muted">'+esc(cls)+'</small>':'')+'</td><td data-label="Year">'+esc(g.year)+'</td><td data-label="Term">'+esc(g.term)+'</td><td data-label="Subjects" class="sf-num">'+g.scores.length+'</td><td data-label="Average" class="sf-num">'+(Number.isFinite(avg)?avg.toFixed(1)+'%':'—')+'</td><td data-label="Grade"><strong>'+esc(gradeForPercentage(avg,parentGradingScale))+'</strong></td><td data-label="Report Card"><button type="button" class="secondary btn-sm" data-parent-print-report="'+esc(g.studentId)+'||'+esc(g.year)+'||'+esc(g.term)+'">Print Report Card</button></td></tr>';
   }).join('')
   +'</tbody></table></div></div>')
  :'';
 const affectiveHtml=scopedAffective.length
  ?('<div class="sub-section" style="margin-top:16px"><h3>Character, Psychomotor Ratings &amp; Remarks</h3><div class="tablewrap sf-responsive-table"><table><thead><tr><th>Student</th><th>Year / Term</th><th class="sf-num">Punctuality</th><th class="sf-num">Neatness</th><th class="sf-num">Attentiveness</th><th>Teacher &amp; Principal Remarks</th></tr></thead><tbody>'
   +scopedAffective.map(af=>'<tr><td data-label="Student">'+esc(childName(af.student_id))+'</td><td data-label="Term">'+esc(af.academic_year)+' / '+esc(af.term)+'</td><td data-label="Punctuality" class="sf-num">'+esc(af.punctuality||'—')+'/5</td><td data-label="Neatness" class="sf-num">'+esc(af.neatness||'—')+'/5</td><td data-label="Attentiveness" class="sf-num">'+esc(af.attentiveness||'—')+'/5</td><td data-label="Remarks">'+(af.teacher_comment?'<div><strong>Teacher:</strong> '+esc(af.teacher_comment)+'</div>':'')+(af.principal_comment?'<div><strong>Principal:</strong> '+esc(af.principal_comment)+'</div>':'')+'</td></tr>').join('')
   +'</tbody></table></div></div>')
  :'';
 $('results').innerHTML='<div class="section-bar"><div><h2>Academic results'+(selectedChildId!=='all'&&scopedChildren[0]?' — '+esc(scopedChildren[0].full_name):'')+'</h2><p class="muted">Subject scores, printable term report cards, multi-term history, and character remarks.</p></div></div>'
  +'<div class="sf-section-photo-strip"><div class="sf-section-photo-media"><img src="/assets/school/school-report-cards.jpg" alt="Teacher reviewing term report cards and graded notebooks beside a smiling student in uniform at a sunlit classroom desk" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div><div class="sf-section-photo-copy"><strong>Clear Report Cards &amp; Term Progress</strong><p>Track subject grades, overall averages, teacher remarks, and print individual term report cards for each child.</p></div></div>'
  +resultsStrip+resInsight+(scopedResults.length?'<div class="tablewrap sf-responsive-table"><table><thead><tr><th>Student</th><th>Year / Term</th><th>Subject</th><th class="sf-num">CA / Exam</th><th class="sf-num">Total</th><th>Grade</th><th>Remarks</th></tr></thead><tbody>'+scopedResults.map(x=>'<tr><td data-label="Student"><strong>'+esc(childName(x.student_id))+'</strong>'+(childClassLabel(x.student_id)?'<br><small class="muted">'+esc(childClassLabel(x.student_id))+'</small>':'')+'</td><td data-label="Term">'+esc(x.academic_year)+' / '+esc(x.term)+'</td><td data-label="Subject"><strong>'+esc(x.subject)+'</strong></td><td data-label="CA / Exam" class="sf-num">'+esc(x.ca_score??0)+' / '+esc(x.exam_score??0)+'</td><td data-label="Total" class="sf-num">'+esc(x.total_score)+' / '+esc(x.total_max)+' ('+esc(x.percentage)+'%)</td><td data-label="Grade"><strong>'+esc(gradeForPercentage(x.percentage,parentGradingScale))+'</strong></td><td data-label="Remarks">'+esc(x.remarks||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<div class="sf-empty-state"><strong>No results published yet</strong><p class="muted">Subject scores and term grades will appear here as soon as teachers publish them.</p></div>')+academicHistoryTrendHtml+publishedRemarksHtml+termHistoryHtml+affectiveHtml;

 const attPresent=scopedAttendance.filter(a=>a.status==='present').length;
 const attLate=scopedAttendance.filter(a=>a.status==='late').length;
 const attAbsent=scopedAttendance.filter(a=>a.status==='absent').length;
 const attTotal=attPresent+attLate+attAbsent;
 const attRate=attTotal>0?Math.round(((attPresent+attLate)/attTotal)*1000)/10:null;
 const attStrip=scopedAttendance.length?renderMiniStripHtml([
  {label:'Attendance Rate',value:attRate!==null?`${attRate}%`:'—',sub:`${attTotal} recorded school days`,tone:attRate!==null&&attRate>=90?'green':attRate!==null&&attRate<80?'amber':'default'},
  {label:'Present & Late',value:String(attPresent+attLate),sub:`${attPresent} on time · ${attLate} late`,tone:'green'},
  {label:'Absences',value:String(attAbsent),sub:attAbsent===0?'Perfect presence':'Days marked absent',tone:attAbsent>0?'amber':'green'}
 ]):'';
 const attInsight=scopedAttendance.length
  ? ('<div class="sf-insight-strip"><div class="sf-insight-inner '+(attRate!==null&&attRate>=90?'is-good':attRate!==null&&attRate>=80?'is-warn':'is-alert')+'"><span class="sf-insight-tag">Attendance summary</span><p>Attendance rate counts days present (on time or late) out of all recorded school days. '+(attRate>=90?'Excellent consistency — above the 90% school target.':attRate>=80?'Good attendance — reducing late arrivals or absences will lift it above 90%.':'Below 80% — consider messaging the class teacher if your child has missed lessons.')+'</p></div></div>')
  : '';
 $('attendance').innerHTML='<div class="section-bar"><div><h2>Attendance history</h2><p class="muted">Daily roll-call presence, punctuality, and real-time school attendance updates.</p></div></div>'
  +attStrip+attInsight+(scopedAttendance.length?'<div class="tablewrap sf-responsive-table"><table><thead><tr><th>Student</th><th>Date</th><th>Status</th></tr></thead><tbody>'+scopedAttendance.map(x=>{const st=String(x.status||'present').toLowerCase();const tone=st==='present'?'paid':st==='late'?'part_payment':'unpaid';return '<tr><td data-label="Student"><strong>'+esc(childName(x.student_id))+'</strong></td><td data-label="Date" class="sf-num">'+esc(x.session?.attendance_date||x.marked_at||'—')+'</td><td data-label="Status"><span class="fee-status fee-'+tone+'">'+esc(st.charAt(0).toUpperCase()+st.slice(1))+'</span></td></tr>';}).join('')+'</tbody></table></div>':'<div class="sf-empty-state"><strong>No attendance records yet</strong><p class="muted">Daily class attendance appears here automatically once teachers submit roll call.</p></div>');

 if($('academics')){
  const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday'];
  const acadHtml=scopedChildren.length?scopedChildren.map(c=>{
   const childTt=timetables.filter(t=>t.class_id===c.class_id);
   const childHw=homework.filter(h=>h.class_id===c.class_id);
   const rawW=gradeWeightings.find(w=>w.class_id===c.class_id)||null;
   const childW=normalizeGradeWeighting(rawW);
   const cls=childClassLabel(c);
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
      const badgeLabel=status==='submitted'?'Submitted':status==='missing'?'Missing':status==='excused'?'Excused':overdue?'Past due':'Pending';
      const tone=status==='submitted'?'paid':(status==='missing'||overdue)?'unpaid':'part_payment';
      return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(h.subject)+' · '+esc(h.title)+'</strong><br><small>Due: <strong class="sf-num">'+esc(h.due_date)+'</strong>'+(h.posted_by_name?' · '+esc(h.posted_by_name):'')+'</small>'+(h.instructions?'<br><small>'+esc(h.instructions)+'</small>':'')+'</div><span class="fee-status fee-'+tone+'">'+esc(badgeLabel)+'</span></div>';
     }).join('')+'</div>')
    :'<p class="muted">No homework assignments posted for this class yet.</p>';
   const printBtn=childTt.length?'<button type="button" class="secondary btn-sm" data-parent-print-tt="'+esc(c.id)+'">Print Timetable</button>':'';
   return '<div class="sub-section" style="margin-top:16px"><div class="row-tight" style="justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px"><h3 style="margin:0">'+esc(c.full_name)+(cls?' ('+esc(cls)+')':'')+' — Grading &amp; Weekly Timetable</h3>'+printBtn+'</div>'+gwHtml+ttHtml+'<h3 style="margin-top:16px">Homework &amp; Deadlines</h3>'+hwHtml+'</div>';
  }).join(''):'<div class="sf-empty-state"><strong>Link your child\'s account</strong><p class="muted">Class grade weightings, weekly timetables, and homework deadlines appear here once your child is linked.</p></div>';
  const acadFallbackNotice=academicsStorageMode==='preview_fallback'
   ?'<div class="message warning" style="margin-bottom:12px">Timetable &amp; Homework database tables are not yet active in this environment. Entries shown here are temporary preview data.</div>'
   :'';
  $('academics').innerHTML='<div class="section-bar"><div><h2>Timetable &amp; Homework</h2><p class="muted">Class grading rules, weekly Mon–Fri schedules, and active homework deadlines posted by teachers.</p></div></div>'
   +'<div class="sf-section-photo-strip"><div class="sf-section-photo-media"><img src="/assets/school/african-classroom-community.jpg" alt="Attentive Nigerian female teacher guiding three engaged secondary students in crisp school uniforms over open textbooks in a sunlit classroom" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div><div class="sf-section-photo-copy"><strong>Structured Weekly Learning &amp; Homework</strong><p>Review daily subject periods, classroom venues, grading breakdowns, and upcoming homework due dates together at home.</p></div></div>'
   +acadFallbackNotice+acadHtml;
 }
 renderParentFeesSection();
}
$('academics')?.addEventListener('click',async e=>{
 const printBtn=e.target.closest('button[data-parent-print-tt]');
 if(!printBtn)return;
 const child=children.find(c=>c.id===printBtn.dataset.parentPrintTt);
 if(!child)return;
 const entries=timetables.filter(t=>t.class_id===child.class_id);
 const activeSchoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow';
 const cls=childClassLabel(child);
 const title=child.full_name+(cls?' ('+cls+')':'')+' Weekly Timetable';
 const html=buildPrintableTimetableHtml({schoolName:activeSchoolName,title,periods:entries});
 try{
  await printHtmlDocument({title,bodyHtml:html});
 }catch(err){message(err.message||'Could not open timetable print preview.','error')}
});
$('results')?.addEventListener('click',async e=>{
 const reportBtn=e.target.closest('[data-parent-print-report]');
 if(!reportBtn)return;
 const [stuId,year,term]=String(reportBtn.dataset.parentPrintReport||'').split('||');
 const stu=children.find(c=>c.id===stuId);
 if(!stu)return;
 const rows=results.filter(r=>r.student_id===stuId&&String(r.academic_year||'Session')===year&&String(r.term||'Term')===term);
 const aff=affectiveRatings.find(a=>a.student_id===stuId&&String(a.academic_year||'Session')===year&&String(a.term||'Term')===term);
 const pubCard=parentReportCards.find(rc=>rc.student_id===stuId&&String(rc.academic_year||'')===year&&String(rc.term||'')===term&&rc.is_published);
 const mergedCard={
  teacher_comment:pubCard?.teacher_comment||aff?.teacher_comment||'',
  principal_comment:pubCard?.principal_comment||aff?.principal_comment||'',
  conduct_rating:pubCard?.conduct_rating||'',
  next_term_begins:pubCard?.next_term_begins||''
 };
 const schoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow School';
 const cls=childClassLabel(stu);
 const fullHtml=buildPrintableReportCardHtml({
  schoolName,
  studentName:stu.full_name,
  studentCode:stu.student_code||'',
  className:cls||'',
  academicYear:year,
  term,
  records:rows,
  gradingScale:parentGradingScale,
  reportCard:mergedCard,
 });
 try{
  const iframe=document.createElement('iframe');
  iframe.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  const doc=iframe.contentDocument||iframe.contentWindow?.document;
  doc.open();doc.write(fullHtml);doc.close();
  setTimeout(()=>{try{iframe.contentWindow?.focus();iframe.contentWindow?.print();}finally{setTimeout(()=>iframe.remove(),1500);}},250);
 }catch(err){message(err.message||'Could not open report card preview.','error')}
});
$('fees')?.addEventListener('click',async e=>{
 const copyAcctBtn=e.target.closest('#copyParentBankAcctBtn');
 if(copyAcctBtn){
  const acct=String(copyAcctBtn.dataset.copyAcct||'').trim();
  if(acct){
   try{
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(acct);}
    else{const ta=document.createElement('textarea');ta.value=acct;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();}
    showToast('Account number '+acct+' copied to clipboard.',{type:'success',title:'Copied'});
   }catch{
    showToast('Account number: '+acct,{type:'info',title:'School Bank Account'});
   }
  }
  return;
 }
 const presetBtn=e.target.closest('[data-proof-amount-preset]');
 if(presetBtn){
  const amtInput=$('pProofAmount');
  if(amtInput){
   amtInput.value=presetBtn.dataset.proofAmountPreset||'';
   amtInput.focus();
  }
  return;
 }
 const childFilterBtn=e.target.closest('[data-fees-select-child]');
 if(childFilterBtn){
  selectedChildId=childFilterBtn.dataset.feesSelectChild||'all';
  activeProofFeeId=null;
  pendingPaymentBreakdown=null;
  render();
  return;
 }
 const editPayBtn=e.target.closest('#editParentPaymentBtn');
 if(editPayBtn){
  pendingPaymentBreakdown=null;
  renderParentFeesSection();
  return;
 }
 const confirmPayBtn=e.target.closest('#confirmParentPaymentBtn');
 if(confirmPayBtn&&pendingPaymentBreakdown){
  const b=pendingPaymentBreakdown;
  confirmPayBtn.disabled=true;
  try{
   const token=await getSessionAccessToken();
   if(!token)throw new Error('Please sign in again.');
   const payload={
    action:'submit',
    studentId:b.studentId,
    feeRecordId:b.feeRecordId,
    academicYear:b.academicYear,
    term:b.term,
    amountNgn:b.payAmount,
    transferDate:b.transferDate,
    senderName:b.senderName,
    senderBank:b.senderBank,
    transferReference:b.transferReference,
    note:b.note
   };
   const res=await fetch('/api/fees/transfer-proof',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','x-schoolflow-school-id':schoolId||''},
    body:JSON.stringify(payload)
   });
   const json=await res.json().catch(()=>({}));
   if(!res.ok)throw new Error(json.error||'Could not submit transfer proof.');
   saveParentLastPayer(b.senderName,b.senderBank);
   activeProofFeeId=null;
   pendingPaymentBreakdown=null;
   await loadParentFeeProofs();
   render();
   message('Bank transfer proof for '+b.studentName+' submitted! Your school office will verify and credit their balance shortly.','success');
  }catch(err){
   message(err.message||'Could not submit transfer proof.','error');
  }finally{
   confirmPayBtn.disabled=false;
  }
  return;
 }
 const pdfPayBtn=e.target.closest('[data-parent-download-payment-pdf]');
 if(pdfPayBtn){
  const pay=feePayments.find(p=>String(p.id)===String(pdfPayBtn.dataset.parentDownloadPaymentPdf));
  if(!pay)return;
  const rec=fees.find(f=>f.id===pay.fee_record_id)||null;
  const stu=children.find(c=>c.id===pay.student_id)||null;
  const clsName=childClassLabel(stu);
  const schoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow School';
  const model=buildFeePaymentReceiptModel({
   payment:pay,
   feeRecord:rec,
   student:stu,
   classObj:clsName?{name:clsName}:null,
   schoolName,
   currencyCode:parentSchoolCurrency?.code||'NGN',
  });
  try{
   downloadFeePaymentReceiptPdf(model);
   message('PDF receipt '+model.receiptNo+' downloaded.','success');
  }catch(err){
   message(err.message||'Could not generate PDF receipt.','error');
  }
  return;
 }
 const printPayBtn=e.target.closest('[data-parent-print-payment]');
 if(printPayBtn){
  const pay=feePayments.find(p=>p.id===printPayBtn.dataset.parentPrintPayment);
  if(!pay)return;
  const rec=fees.find(f=>f.id===pay.fee_record_id);
  const stu=children.find(c=>c.id===pay.student_id);
  const cls=childClassLabel(stu);
  const schoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow School';
  const issued=pay.paid_at?new Date(pay.paid_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const receiptNo='SF-PAY-'+String(pay.id||'').slice(0,8).toUpperCase();
  const bodyHtml=`
   <div style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:20px auto;padding:24px;border:1px solid #cbd5e1;border-radius:10px;color:#0f172a">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px">
     <div><h1 style="margin:0;font-size:20px">${esc(schoolName)}</h1><p style="margin:4px 0 0;color:#475569;font-size:13px">Official School Fee Payment Receipt</p></div>
     <div style="text-align:right;font-size:12px;color:#475569"><strong>Receipt #: ${esc(receiptNo)}</strong><br>Date Paid: ${esc(issued)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px">
     <tr><td style="padding:6px 0;color:#64748b">Student Name</td><td style="padding:6px 0;font-weight:700;text-align:right">${esc(stu?.full_name||'Student')}</td></tr>
     <tr><td style="padding:6px 0;color:#64748b">Admission ID</td><td style="padding:6px 0;text-align:right">${esc(stu?.student_code||'—')}</td></tr>
     ${cls?`<tr><td style="padding:6px 0;color:#64748b">Class</td><td style="padding:6px 0;text-align:right">${esc(cls)}</td></tr>`:''}
     ${rec?`<tr><td style="padding:6px 0;color:#64748b">Academic Session &amp; Term</td><td style="padding:6px 0;text-align:right">${esc((rec.academic_year||'')+' · '+(rec.term||''))}</td></tr>`:''}
     <tr style="border-top:1px solid #e2e8f0"><td style="padding:8px 0;font-weight:700">Payment Amount</td><td style="padding:8px 0;font-weight:700;color:#15803d;text-align:right;font-variant-numeric:tabular-nums">${esc(money(pay.amount))}</td></tr>
     <tr><td style="padding:8px 0;color:#64748b">Payment Method</td><td style="padding:8px 0;text-align:right">${esc(formatPaymentMethodLabel(pay.payment_method))}</td></tr>
     ${pay.reference?`<tr><td style="padding:8px 0;color:#64748b">Reference</td><td style="padding:8px 0;text-align:right;font-family:monospace">${esc(pay.reference)}</td></tr>`:''}
    </table>
    <p style="margin:14px 0 0;font-size:12px;color:#64748b;border-top:1px dashed #cbd5e1;padding-top:10px">Official receipt generated from the SchoolFlow Parent Portal. Verify directly with the school bursar office if required.</p>
   </div>`;
  try{await printHtmlDocument({title:'Fee Receipt '+receiptNo,bodyHtml});}
  catch(err){message(err.message||'Could not open receipt print preview.','error')}
  return;
 }
 const printBtn=e.target.closest('[data-parent-print-receipt]');
 if(printBtn){
  const rec=fees.find(f=>f.id===printBtn.dataset.parentPrintReceipt);
  if(!rec)return;
  const stu=children.find(c=>c.id===rec.student_id);
  const cls=childClassLabel(stu);
  const schoolName=parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow School';
  const due=Math.max(0,Number(rec.amount_due||0));
  const paid=Math.max(0,Number(rec.amount_paid||0));
  const bal=Math.max(0,due-paid);
  const issued=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const receiptNo='SF-RCP-'+String(rec.id||'').slice(0,8).toUpperCase();
  const bodyHtml=`
   <div style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:20px auto;padding:24px;border:1px solid #cbd5e1;border-radius:10px;color:#0f172a">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px">
     <div><h1 style="margin:0;font-size:20px">${esc(schoolName)}</h1><p style="margin:4px 0 0;color:#475569;font-size:13px">Official School Fee Statement &amp; Receipt</p></div>
     <div style="text-align:right;font-size:12px;color:#475569"><strong>Receipt #: ${esc(receiptNo)}</strong><br>Issued: ${esc(issued)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px">
     <tr><td style="padding:6px 0;color:#64748b">Student Name</td><td style="padding:6px 0;font-weight:700;text-align:right">${esc(stu?.full_name||'Student')}</td></tr>
     <tr><td style="padding:6px 0;color:#64748b">Admission ID</td><td style="padding:6px 0;text-align:right">${esc(stu?.student_code||'—')}</td></tr>
     ${cls?`<tr><td style="padding:6px 0;color:#64748b">Class</td><td style="padding:6px 0;text-align:right">${esc(cls)}</td></tr>`:''}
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
 if(openBtn){
  activeProofFeeId=openBtn.dataset.openProof;
  pendingPaymentBreakdown=null;
  renderParentFeesSection();
  $('parentProofForm')?.scrollIntoView({behavior:'smooth',block:'nearest'});
  return;
 }
 if(e.target.closest('#cancelParentProofBtn')||e.target.closest('[data-cancel-proof]')){
  activeProofFeeId=null;
  pendingPaymentBreakdown=null;
  renderParentFeesSection();
 }
});
$('fees')?.addEventListener('submit',async e=>{
 if(e.target?.id!=='parentProofForm')return;
 e.preventDefault();
 const feeRec=fees.find(f=>f.id===activeProofFeeId);
 const child=feeRec?children.find(c=>c.id===feeRec.student_id):null;
 const check=buildPaymentBreakdown({
  feeRecord:feeRec,
  child,
  amount:Number($('pProofAmount')?.value||0),
  senderName:$('pProofSender')?.value||'',
  senderBank:$('pProofBank')?.value||'',
  transferReference:$('pProofRef')?.value||'',
  transferDate:$('pProofDate')?.value||'',
  note:$('pProofNote')?.value||''
 });
 if(!check.ok){
  message(check.error||'Please check your payment details.','error');
  return;
 }
 pendingPaymentBreakdown=check.breakdown;
 renderParentFeesSection();
 $('parentPaymentConfirmCard')?.scrollIntoView({behavior:'smooth',block:'nearest'});
});
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
const parentPortalRedirectUrl=()=>new URL('parent.html',window.location.origin).href;
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('email').value.trim().toLowerCase();if(!email){message('Enter your account email address first, then select Forgot password again.','error');$('email').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:parentPortalRedirectUrl()});if(error)throw error;message('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){message(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;recoveryMode=false;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();message('Your password has been updated. You can now use it to sign in.','success');await load()}catch(e){message(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('login').addEventListener('submit',async e=>{e.preventDefault();try{const {error}=await db.auth.signInWithPassword({email:$('email').value.trim().toLowerCase(),password:$('password').value});if(error)throw error;message('Signed in successfully.','success');await load()}catch(e){message(e.message||'Unable to sign in.','error')}});
$('signup').addEventListener('submit',async e=>{e.preventDefault();try{const email=$('newEmail').value.trim().toLowerCase();const {data,error}=await db.auth.signUp({email,password:$('newPassword').value,options:{emailRedirectTo:parentPortalRedirectUrl()}});if(error)throw error;if(data.session){message('Account created. Loading your dashboard.','success');await load()}else message('Account created for '+email+'. Check your email to verify your address, then sign in so the school can link your account.','success')}catch(e){message(e.message||'Unable to create account.','error')}});
$('signOut').addEventListener('click',async()=>{closeParentUserMenu();closeChatChannel();closeParentAttendanceChannel();parentNotificationCenter.stop();if(typeof parentRadioController!=='undefined'){parentRadioController.stop();parentRadioActiveSchoolId='';}if(typeof parentDailyPlannerController!=='undefined')parentDailyPlannerController.reset();resetMapsAvailabilityCache();await db.auth.signOut();user=null;applySchoolBrandLogo({logoDataUrl:'',defaultName:'SchoolFlow',updateBrandName:true});showApp(false);applyParentFeatureFlags().catch(()=>{});message('You have signed out.')});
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

const parentDailyPlannerController=mountDailyPlanner({
 containerEl:$('parentDailyPlannerMount'),
 portal:'parent',
 getRole:()=>'parent',
 getSchoolId:()=>schoolId||'',
 getUserId:()=>user?.id||'',
 getAccessToken:getSessionAccessToken,
 getSelectedChildId:()=>selectedChildId==='all'?'':selectedChildId,
 onOpenCalendar:()=>setParentTab('calendar'),
 onToast:(text,opts)=>showToast(text,opts)
});

const parentCalendarController=mountSchoolCalendar({
 containerEl:$('parentCalendarMount'),
 portal:'parent',
 getSchoolId:()=>schoolId||'',
 getSchoolName:()=>parentSchools.find(s=>s.school_id===schoolId)?.school_name||'SchoolFlow',
 getUserId:()=>user?.id||'',
 getRole:()=>'parent',
 getAccessToken:getSessionAccessToken,
 onOpenDateInPlanner:(dateKey)=>{
  setParentTab('planner');
  if(typeof parentDailyPlannerController!=='undefined'&&typeof parentDailyPlannerController.setDate==='function'){
   parentDailyPlannerController.setDate(dateKey);
  }
 },
 onToast:(text,opts)=>showToast(text,opts)
});

const parentRadioController=mountParentRadioReceiver({
 containerEl:$('parentBroadcastRadioMount'),
 navBtnEl:$('parentRadioNavBtn'),
 alertHostEl:$('parentRadioAlertHost'),
 db,
 getSchoolId:()=>schoolId||'',
 getUserId:()=>user?.id||'',
 getAccessToken:getSessionAccessToken,
 onNavigateToRadio:()=>setParentTab('radio'),
 onSummaryChange:(summary)=>{
  parentRadioSummary=summary||{isLive:false,unreadCount:0,totalCount:0,latestBroadcast:null};
  if(user)renderParentDashboard();
 },
 onToast:(text,opts)=>showToast(text,opts)
});

db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('auth').classList.add('hidden');$('dashboard').classList.add('hidden');$('recoveryView').classList.remove('hidden');message('Choose a new password to finish recovering your account.');return}if(recoveryMode)return;if(session)setTimeout(()=>load().catch(e=>message(e.message||'Unable to load parent data. Check database permissions.','error')),0);else{closeParentAttendanceChannel();closeChatChannel();closeActiveMeetingRoom();parentReminderEngine.stop();parentNotificationCenter.stop();parentAnnouncementTicker.clear();if(typeof parentRadioController!=='undefined'){parentRadioController.stop();parentRadioActiveSchoolId='';}if(typeof parentDailyPlannerController!=='undefined')parentDailyPlannerController.reset();if(typeof parentCalendarController!=='undefined')parentCalendarController.reset();resetMapsAvailabilityCache();user=null;parentMeetings=[];$('parentBookedNotifyBanner')?.classList.add('hidden');showApp(false);applyParentFeatureFlags().catch(()=>{})}});
mountPwaInstallPrompt($('installParentPwaBtn'),{onInstalled:()=>message('SchoolFlow Parent App installed on your device.','success')});
applyParentFeatureFlags().catch(()=>{});
load().catch(e=>message(e.message||'Unable to load parent data. Database permissions may not be configured yet.','error'))
