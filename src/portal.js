import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";
import { createAudioRecorder, attachMicDictationButton, mountGeminiAssistant, setAiAuthTokenProvider, fetchFeatureFlags } from "./ai-helpers.js";
import { mountPwaInstallPrompt } from "./pwa-helper.js";
import { showToast } from "./toast.js";
import { openConfirmModal, openPromptModal, printHtmlDocument } from "./dialog-helpers.js";
import { mountSchoolFlowRadio } from "./radio-ui.js";
import { formatRadioRoleLabel, isRadioStaffRole } from "./radio-utils.js";
import { mountDailyPlanner } from "./daily-planner-ui.js";
import { mountSchoolCalendar } from "./school-calendar-ui.js";
import {
 DEFAULT_GATE_LATE_CUTOFF,
 normalizeGateCutoffTime,
 resolveGateCheckinStatus,
 computeGateSessionStats,
 buildGateCheckinCsv,
 buildStudentQrPayload,
 matchStudentFromQr,
 playScanTone,
 generateStudentQrDataUrl,
 decodeQrFromImageFile,
 createCameraQrScanner,
 printHtmlInHiddenIframe,
} from "./qr-attendance.js";
import { renderTermScoreTrendHtml } from "./score-trend-chart.js";
import { renderTermProgressWidget } from "./term-progress.js";
import { createGradeBookController } from "./gradebook.js";
import {
 DEFAULT_GRADE_WEIGHTING,
 computeCaAndExamMax,
 computeWeightedExample,
 formatWeightingSummary,
 loadCachedSchoolWeightings,
 mergeWeightingRecords,
 normalizeGradeWeighting,
 renderWeightingBarHtml,
 saveCachedClassWeighting,
 validateGradeWeighting,
} from "./grade-weightings.js";
import {
 buildPrintableTimetableHtml,
 computeHomeworkProgress,
 detectTimetableConflicts,
 isHomeworkOverdue,
 normalizeHomeworkStatus,
} from "./academics-utils.js";
import {
 buildFeePaymentReceiptModel,
 buildFeePaymentsCsv,
 computeDateRangePreset,
 computeFeeCollectionStats,
 extractDistinctTerms,
 filterFeePayments,
 isPaymentReversed,
 normalizeFeePaymentExportRows,
} from "./finance-export-utils.js";
import {
 downloadClassCollectionAndDebtorsPdf,
 downloadFeePaymentReceiptPdf,
 downloadFeePaymentsPdf,
} from "./finance-pdf-export.js";
import {
 buildBursarCommandSummary,
 buildClassCollectionCsv,
 buildDebtorsListCsv,
 computeQuickPayPreview,
} from "./bursar-command-utils.js";
import {
 buildSubscriptionInvoiceModel,
 downloadSubscriptionInvoicePdf,
} from "./subscription-invoice-pdf.js";
import {
 buildAdminOperationalOverview,
 buildTeacherDailyWorkspace,
 renderRoleWorkspacePanelHtml,
} from "./dashboard-role-views.js";
import { mountFinanceCollectionChart } from "./finance-collection-chart.jsx";
import { calculateFeeDiscount, getDiscountTypeLabel } from "./finance-discount-utils.js";
import {
 DEFAULT_ADMISSION_NUMBER_CONFIG,
 computeSequenceKey,
 formatAdmissionNumber,
 getDefaultAcademicYearLabel,
 getResetPolicyDescription,
 normalizeAcademicYearLabel,
 normalizeAdmissionNumberConfig,
 validateAdmissionNumberConfig,
} from "./admission-number-utils.js";
import {
 DEFAULT_GRADING_SCALE,
 GRADING_SCALE_PRESETS,
 formatGradingScaleSummary,
 gradeForPercentage,
 loadCachedGradingScale,
 normalizeGradingScale,
 saveCachedGradingScale,
 validateGradingScale,
} from "./grading-scales.js";
import { computeClassRankings } from "./report-card-utils.js";
 import {
 applySchoolBrandLogo,
 compressIdCardWatermarkToDataUrl,
 compressReceiptImageToDataUrl,
 compressSchoolLogoToDataUrl,
 compressSignatureImageToDataUrl,
 compressStudentPhotoToDataUrl,
 estimateDataUrlKb,
 fetchSchoolBrandLogo,
 getCachedSchoolLogo,
 getCachedStudentPhoto,
 getCachedStudentSignature,
 isSafeImageDataUrl,
 prepareStaffProfilePhotoBlob,
 saveOfficialSchoolNameApi,
 saveSchoolBrandLogo,
 setCachedStudentPhoto,
 setCachedStudentSignature,
} from "./school-media.js";
import { validateSchoolName } from "./school-name-utils.js";
import {
 STAFF_PROFILE_PHOTO_BUCKET,
 MAX_PROFILE_PHOTO_BYTES,
 STAFF_STORAGE_MAX_OBJECT_BYTES,
 STAFF_PHOTO_SIGNED_URL_TTL_SECONDS,
 ALLOWED_PROFILE_PHOTO_MIME_TYPES,
 validateProfilePhotoFile,
 buildStaffPhotoObjectPath,
 buildStaffPhotoUploadCandidates,
 isOwnedStaffPhotoPath,
 isStorageRlsOrPolicyError,
 isStorageDuplicateError,
 formatProfilePhotoError,
 canManageOwnStaffPhoto,
 canManageStudentProfilePhoto,
 sanitizeDisplayPhotoUrl,
 pickLatestStaffStorageFile,
 getProfileInitials,
 renderAvatarInnerHtml,
} from "./profile-photo-utils.js";
import {
 DEFAULT_ID_CARD_CUSTOMIZATION,
 ID_CARD_THEMES,
 buildPrintableIdCardsSheetHtml,
 buildQrCodeSvg,
 buildStudentIdCardHtml,
 checkIdCardPrintReadiness,
 getDefaultValidThruLabel,
 getStudentIdCardPrintCss,
 getStudentInitials,
 loadSchoolIdCardSettings,
 normalizeHexColor,
 normalizeIdCardCustomization,
 resolveIdCardTheme,
 resolveStudentBarcodeValue,
 resolveStudentQrPayload,
 sanitizeStudentPhotoSource,
 saveSchoolIdCardSettings,
} from "./student-id-card.js";
import { downloadStudentIdCardsPdf } from "./student-id-card-pdf.js";
import { createSignaturePad } from "./signature-pad.js";
import {
 buildMonthlyAttendanceReportModel,
 downloadMonthlyAttendancePdf,
 formatMonthLabel,
 normalizeMonthKey,
} from "./attendance-monthly-pdf.js";
import {
 buildVerificationLogCsv,
 computeVerificationSessionStats,
 createCameraBarcodeScanner,
 createHardwareScannerBuffer,
 decodeBarcodeFromImageFile,
 formatScanFormatLabel,
 lookupStudentByBarcode,
 normalizeScanMode,
} from "./id-card-scanner.js";
import {
 STANDARD_CLASSES,
 canonicalClassKey,
 dedupeClassRows,
 findDuplicateClassMatch,
 sortClassesList,
} from "./class-utils.js";
import {
 openMeetingRoom,
 closeActiveMeetingRoom,
 formatMeetingAudience,
 formatMeetingTime,
} from "./webrtc-meetings.js";
import {
 MEETING_TEMPLATES,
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
 getBrowserNotificationSupport,
 isCalendarAlertsEnabled,
 setCalendarAlertsEnabled,
 requestCalendarAlertPermission,
 createMeetingReminderEngine,
 renderUpcomingNotificationStripHtml,
} from "./meeting-scheduler.js";
import { mountAnnouncementTicker } from "./announcement-ticker.js";
import { mountNotificationCenter, sanitizeMeetingExternalUrl } from "./notifications-center.js";
import { initPhotoShowcases } from "./photo-showcase.js";
import {
 DEFAULT_ABSENT_ALERT_SETTINGS,
 normalizeAbsentAlertSettings,
 renderAbsentAlertMessage,
 loadLocalAbsentAlertSettings,
 saveLocalAbsentAlertSettings,
 buildAbsentAlertDispatchSummary,
} from "./attendance-alerts.js";
import {
 getDashboardShortcutsForRole,
 matchDashboardShortcutHotkey,
 renderDashboardShortcutBarHtml,
} from "./dashboard-shortcuts.js";
import {
 buildAttendanceSeries,
 renderAttendanceOverviewChartHtml,
 resolveWeeklyTrendDateRange,
 shiftWeeklyTrendDateRange,
 buildWeeklyAttendanceTrend,
 renderWeeklyAttendanceTrendHtml,
 bindWeeklyAttendancePopovers,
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
import { mountSchoolFlowLearn } from "./learn-library.jsx";
import { initThemeToggle } from "./theme-toggle.js";

installMapsQuotaDefense();
initPhotoShowcases();
initThemeToggle();

// Use production Supabase on production builds or canonical live hosts; Vercel previews, staging hosts, and local dev use staging.
const PROD_HOSTS=new Set(['mento-schoolflow.vercel.app','mento-schoolflow-mento-solutions.vercel.app','mento-schoolflow-git-main-mento-solutions.vercel.app']);
const currentHostname=String(window.location.hostname||'').toLowerCase();
const isKnownProdHost=PROD_HOSTS.has(currentHostname);
const isReadOnlyProdPreview=typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__!=='undefined'&&__SCHOOLFLOW_READ_ONLY_PREVIEW__;
const isStagingOrLocalHost=!isKnownProdHost&&(currentHostname==='localhost'||currentHostname==='127.0.0.1'||currentHostname.endsWith('.run.app')||currentHostname.endsWith('.vercel.app')||currentHostname.includes('staging')||currentHostname.includes('preview')||currentHostname.includes('-git-'));
const isProductionHost=!isStagingOrLocalHost&&(__SCHOOLFLOW_ENV__==='production'||(__SCHOOLFLOW_ENV__!=='preview'&&isKnownProdHost));
const rawConfiguredUrl=typeof __SCHOOLFLOW_SUPABASE_URL__==='string'?__SCHOOLFLOW_SUPABASE_URL__.trim():'';
const rawConfiguredKey=typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__==='string'?__SCHOOLFLOW_SUPABASE_ANON_KEY__.trim():'';
const blockLeakedProdConfig=!isReadOnlyProdPreview&&(isStagingOrLocalHost||__SCHOOLFLOW_ENV__==='preview')&&rawConfiguredUrl.includes('rkwcfkkckfitcgvstekr.supabase.co');
const configuredSupabaseUrl=blockLeakedProdConfig?'':rawConfiguredUrl;
const configuredSupabaseAnonKey=blockLeakedProdConfig?'':rawConfiguredKey;
const SUPABASE_URL=configuredSupabaseUrl||(isProductionHost?'https://rkwcfkkckfitcgvstekr.supabase.co':'https://jzrxzbejnudzkhbjyxai.supabase.co');
const SUPABASE_PUBLISHABLE_KEY=configuredSupabaseAnonKey||(isProductionHost?'sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC':'sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o');
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,schoolFlowSupabaseClientOptions(SUPABASE_URL));
const getStaffAccessToken=async()=>{const {data}=await db.auth.getSession();return data?.session?.access_token||null};
setAiAuthTokenProvider(getStaffAccessToken);
setMapsAuthTokenProvider(getStaffAccessToken);
const $=id=>document.getElementById(id);
let user=null,profile=null,classes=[],students=[],staff=[],guardians=[],invitations=[],marks={},reportRows=[],activeTab='overview',recoveryMode=false;
let workspaceMemberships=[];
let staffProfilePhotoPath='',staffProfilePhotoUrl='',staffPhotoBusy=false,staffPhotoSignedRefreshTried=false;
let attendanceHistorySessions=[],attendanceHistoryCounts=new Map(),attendanceHistoryRecordsBySession=new Map(),studentPreviousAttendance=new Map(),expandedHistorySessions=new Set(),attendanceHistoryError='',lastWorkspaceError=null;
let attendanceViewMode='register',histAttendanceLens='classes',histAttendanceRange='all',expandedHistoricalStudents=new Set();
const staffPortalRedirectUrl=()=>new URL('portal.html',window.location.origin).href;
function hasDebugQueryFlag(){try{const p=new URLSearchParams(window.location.search);return p.get('debug')==='1'||p.get('debug')==='true'}catch(_e){return false}}
function getSupabaseProjectRef(){try{return new URL(SUPABASE_URL).hostname.split('.')[0]||''}catch(_e){return ''}}
function logAuthSessionMetadata(stage,{session=null,authUser=null,profileRecord=null,profileError=null}={}){
 try{
  const activeUser=authUser||session?.user||user||null;
  const activeProfile=profileRecord!==undefined?profileRecord:profile;
  const appMetaSchoolId=activeUser?.app_metadata?.school_id??null;
  const userMetaSchoolId=activeUser?.user_metadata?.school_id??null;
  const profileSchoolId=activeProfile?.school_id??null;
  const payload={
   stage,
   timestamp:new Date().toISOString(),
   user_id:activeUser?.id||null,
   email:activeUser?.email||null,
   email_confirmed:Boolean(activeUser?.email_confirmed_at||activeUser?.confirmed_at),
   profile_role:activeProfile?.role||null,
   profile_school_id:profileSchoolId,
   app_metadata_school_id:appMetaSchoolId,
   user_metadata_school_id:userMetaSchoolId,
   supabase_project_ref:getSupabaseProjectRef(),
   session_expires_at:session?.expires_at?new Date(session.expires_at*1000).toISOString():null,
   ...(profileError?{profile_error:profileError}:{})
  };
  console.info('[SchoolFlow Auth]',stage,payload);
  if(stage==='profile_loaded'){
   if(profileError){
    console.warn('[SchoolFlow Auth] Profile lookup error:',profileError);
   }else if(!activeProfile){
    console.warn('[SchoolFlow Auth] No staff profile found for authenticated user:',payload.user_id);
   }else if(!profileSchoolId){
    console.warn('[SchoolFlow Auth] Authenticated staff profile has no school_id assigned!',payload);
   }else if((appMetaSchoolId&&appMetaSchoolId!==profileSchoolId)||(userMetaSchoolId&&userMetaSchoolId!==profileSchoolId)){
    console.warn('[SchoolFlow Auth] school_id mismatch between profile and JWT/user metadata:',payload);
   }
  }
 }catch(_e){}
}
async function applyStaffFeatureFlags(){
 const flags=await fetchFeatureFlags();
 const inApp=Boolean(user&&profile&&!$('appView')?.classList.contains('hidden'));
 const chatReady=Boolean(flags.aiChatReady);
 $('openStaffAssistant')?.classList.toggle('hidden',!chatReady);
 $('financeSearchAssistantBtn')?.classList.toggle('hidden',!(inApp&&chatReady));
 $('aiAcademicStudio')?.classList.toggle('hidden',!(inApp&&chatReady));
 $('aiStudentInsightsBtn')?.classList.toggle('hidden',!(inApp&&chatReady));
 $('voiceAttendance')?.classList.toggle('hidden',!(inApp&&flags.aiTranscribe));
 $('dictateRemarkBtn')?.classList.toggle('hidden',!flags.aiTranscribe);
 $('dictateRemarkStatus')?.classList.toggle('hidden',!flags.aiTranscribe);
 $('dictateStaffChatBtn')?.classList.toggle('hidden',!flags.aiTranscribe);
 if(typeof staffAssistant!=='undefined'){
  if(typeof staffAssistant.setMicEnabled==='function')staffAssistant.setMicEnabled(Boolean(flags.aiTranscribe));
  if(typeof staffAssistant.setVisible==='function')staffAssistant.setVisible(chatReady);
  if(typeof staffAssistant.setStorageKey==='function')staffAssistant.setStorageKey(user?.id?'staff-'+user.id:'staff-guest');
 }
 return flags;
}
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
$('registerDate').value=today();const monthAgo=new Date();monthAgo.setDate(monthAgo.getDate()-29);$('reportFrom').value=[monthAgo.getFullYear(),String(monthAgo.getMonth()+1).padStart(2,'0'),String(monthAgo.getDate()).padStart(2,'0')].join('-');$('reportTo').value=today();
function msg(text,type='',toastOpts={}){
 const el=$('message');
 if(el){el.textContent=text;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 if(text&&toastOpts?.toast!==false){
  showToast(text,{type:type||'info',...(toastOpts||{})});
 }
}
function workspaceLoadFailed(error){lastWorkspaceError=error?.message||String(error);show('authView');msg('Your sign-in is still active, but SchoolFlow could not finish loading your workspace. '+lastWorkspaceError+' You can retry without signing in again.','error');$('retryWorkspaceBtn').classList.remove('hidden');$('sessionDebugBtn')?.classList.toggle('hidden',!(user&&(Boolean(billingState?.isPlatformOwner)||hasDebugQueryFlag())))}
$('retryWorkspaceBtn').addEventListener('click',async()=>{const b=$('retryWorkspaceBtn');b.disabled=true;b.textContent='Retrying…';try{let activeSession=null;const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(!session)throw new Error('Your session has expired. Please sign in again.');activeSession=session;user=session.user;await loadProfile(activeSession);b.classList.add('hidden');b.textContent='Retry loading workspace';}catch(error){workspaceLoadFailed(error)}finally{b.disabled=false}});
function clearMsg(){$('message').classList.add('hidden')}
function busy(form,on){form.querySelectorAll('button').forEach(b=>b.disabled=on)}
const TAB_LABELS={overview:'Dashboard',planner:'Daily Planner',calendar:'School Calendar',analytics:'Analytics Centre',attendance:'Attendance',admissions:'Admissions',intake:'My Class Intake',classes:'Classes & Students',results:'Results & Report Cards',academics:'Timetable & Homework',learn:'SchoolFlow Learn',fees:'Fees & Payments',staff:'Staff & Invitations',parents:'Parent Accounts',messages:'Messages',meetings:'Meetings',radio:'SchoolFlow Radio',reports:'Reports',finance:'Finance Ledger',billing:'Subscription & Billing',settings:'Account & Settings'};
let unmountStaffLearnLibrary=null,staffLearnMountedSchoolId='';
function mountStaffLearnLibrary(){
 const root=$('learnLibraryRoot');
 if(!root||!profile?.school_id)return;
 if(staffLearnMountedSchoolId===profile.school_id&&typeof unmountStaffLearnLibrary==='function')return;
 if(typeof unmountStaffLearnLibrary==='function'){
  unmountStaffLearnLibrary();
  unmountStaffLearnLibrary=null;
 }
 staffLearnMountedSchoolId=profile.school_id;
 unmountStaffLearnLibrary=mountSchoolFlowLearn(root,{
  portalMode:'staff',
  getAccessToken:getStaffAccessToken,
  getSchoolId:()=>profile?.school_id||'',
  getUserName:()=>profile?.full_name||user?.user_metadata?.full_name||user?.email||'',
  getUserId:()=>user?.id||profile?.id||'',
  onNotify:(text,type)=>showToast(text,{type:type||'info'}),
 });
}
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
$('topRadioBtn')?.addEventListener('click',()=>setTab('radio'));

function getTeacherAssignedClasses(){
 if(profile?.role!=='teacher')return classes;
 return classes.filter(c=>c.teacher_id===user?.id);
}
function getSearchableStudents(){
 if(profile?.role==='teacher'){
  const assignedIds=new Set(getTeacherAssignedClasses().map(c=>c.id));
  return students.filter(s=>assignedIds.has(s.class_id));
 }
 return students;
}
function syncStudentSearchScopeUi(){
 const globalInput=$('globalSearchInput');
 const dirInput=$('studentSearch');
 const isTeacher=profile?.role==='teacher';
 const assigned=getTeacherAssignedClasses();
 const classLabel=assigned.length?assigned.map(c=>c.name).join(', '):'your assigned class';
 if(globalInput){
  globalInput.placeholder=isTeacher
   ?('Search students in '+classLabel+'… (Ctrl+K)')
   :'Search any student in the school… (Ctrl+K)';
 }
 if(dirInput){
  dirInput.placeholder=isTeacher
   ?('Search student name or ID in '+classLabel)
   :'Search any student name, admission ID, class, or guardian';
 }
}
let globalSearchFocusIdx=-1;
function closeGlobalSearch(){
 globalSearchFocusIdx=-1;
 $('globalSearchResults')?.classList.add('hidden');
}
function renderGlobalSearch(query){
 const box=$('globalSearchResults');
 if(!box)return;
 const q=String(query||'').trim().toLowerCase();
 if(!q){globalSearchFocusIdx=-1;box.classList.add('hidden');box.innerHTML='';return}
 const isTeacher=profile?.role==='teacher';
 const searchableStudents=getSearchableStudents();
 const assignedClasses=getTeacherAssignedClasses();
 const guardiansByStudent=new Map();
 if(!isTeacher){
  for(const g of guardians){
   if(!guardiansByStudent.has(g.student_id))guardiansByStudent.set(g.student_id,[]);
   guardiansByStudent.get(g.student_id).push(g);
  }
 }
 const items=[];
 searchableStudents.filter(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  const gs=guardiansByStudent.get(s.id)||[];
  const hay=[s.full_name,s.student_code,cl?.name,...gs.flatMap(g=>[g.guardian_name,g.guardian_phone,g.guardian_email])].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(q);
 }).slice(0,8).forEach(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  const stateTag=s.active===false?' · Archived':((s.admission_status||'admitted')==='pending'?' · Pending':'');
  items.push({type:'Student'+(cl?' · '+cl.name:'')+stateTag,label:s.full_name+(s.student_code?' ('+s.student_code+')':''),action:'student',id:s.id});
 });
 if(['admin','head_teacher'].includes(profile?.role)){
  guardians.filter(g=>(g.guardian_name||'').toLowerCase().includes(q)||(g.guardian_phone||'').toLowerCase().includes(q)||(g.guardian_email||'').toLowerCase().includes(q)).slice(0,4).forEach(g=>{
   const st=students.find(s=>s.id===g.student_id);
   items.push({type:'Guardian'+(st?' · '+st.full_name:''),label:(g.guardian_name||'Guardian')+(g.guardian_phone?' · '+g.guardian_phone:''),action:'guardian',id:g.student_id});
  });
 }
 assignedClasses.filter(c=>c.name?.toLowerCase().includes(q)).slice(0,4).forEach(c=>{
  items.push({type:'Class',label:c.name,action:'class',id:c.id});
 });
 if(!isTeacher){
  staff.filter(p=>p.full_name?.toLowerCase().includes(q)).slice(0,4).forEach(p=>{
   items.push({type:(p.role||'staff').replace('_',' '),label:p.full_name,action:'staff',id:p.id});
  });
 }
 const visibleTabs=Object.keys(TAB_LABELS).filter(t=>{
  const btn=document.querySelector('#staffSidebar [data-tab="'+t+'"]');
  return btn&&!btn.classList.contains('hidden');
 });
 visibleTabs.forEach(t=>{
  if(TAB_LABELS[t].toLowerCase().includes(q)||t.includes(q)){
   items.push({type:'Section',label:TAB_LABELS[t],action:'tab',id:t});
  }
 });
 const scopeCaption=isTeacher
  ?('Class scope · '+(assignedClasses.length?assignedClasses.map(c=>c.name).join(', '):'Assigned class')+' ('+searchableStudents.length+' students)')
  :('School-wide search · '+searchableStudents.length+' students');
 globalSearchFocusIdx=-1;
 box.innerHTML='<div class="sf-search-scope-head"><span>'+esc(scopeCaption)+'</span><span>Esc to close</span></div>'
  +(items.length
   ?items.slice(0,12).map(item=>'<button type="button" class="search-result-item" role="option" data-search-action="'+esc(item.action)+'" data-search-id="'+esc(item.id)+'"><span>'+esc(item.label)+'</span><span class="search-result-type">'+esc(item.type)+'</span></button>').join('')
   :'<div class="search-empty">No matching '+(isTeacher?'students in your class':'students, guardians, classes, or staff')+' for "'+esc(query.trim())+'".</div>');
 box.classList.remove('hidden');
}
$('globalSearchInput')?.addEventListener('input',e=>renderGlobalSearch(e.target.value));
$('globalSearchInput')?.addEventListener('focus',e=>{if(e.target.value.trim())renderGlobalSearch(e.target.value)});
$('globalSearchInput')?.addEventListener('keydown',e=>{
 const box=$('globalSearchResults');
 if(!box||box.classList.contains('hidden'))return;
 const opts=Array.from(box.querySelectorAll('.search-result-item'));
 if(e.key==='Escape'){closeGlobalSearch();return}
 if(!opts.length)return;
 if(e.key==='ArrowDown'){
  e.preventDefault();
  globalSearchFocusIdx=(globalSearchFocusIdx+1)%opts.length;
  opts.forEach((el,i)=>el.classList.toggle('is-focused',i===globalSearchFocusIdx));
 }else if(e.key==='ArrowUp'){
  e.preventDefault();
  globalSearchFocusIdx=(globalSearchFocusIdx-1+opts.length)%opts.length;
  opts.forEach((el,i)=>el.classList.toggle('is-focused',i===globalSearchFocusIdx));
 }else if(e.key==='Enter'&&globalSearchFocusIdx>=0&&opts[globalSearchFocusIdx]){
  e.preventDefault();
  opts[globalSearchFocusIdx].click();
 }
});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&String(e.key||'').toLowerCase()==='k'){
  const inp=$('globalSearchInput');
  if(inp&&!$('topSearchWrap')?.classList.contains('hidden')){
   e.preventDefault();
   inp.focus();
   inp.select();
  }
 }
});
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

function syncStaffSignUpMode(mode){
 const isAdminMode=mode==='admin';
 if($('firstAdmin'))$('firstAdmin').checked=isAdminMode;
 document.querySelectorAll('[data-signup-mode]').forEach(btn=>{
  const active=btn.dataset.signupMode===(isAdminMode?'admin':'invite');
  btn.classList.toggle('is-selected',active);
  btn.setAttribute('aria-pressed',String(active));
 });
 const notice=$('signUpModeNotice');
 if(notice){
  notice.textContent=isAdminMode
   ? 'You will launch a new school workspace as its first administrator with a 14-day free trial. Parents and invited teachers remain 100% free.'
   : 'Use the exact email address your school administrator invited. Invited teachers and staff never pay for SchoolFlow.';
 }
 const submitBtn=document.querySelector('#signUpForm button[type="submit"]');
 if(submitBtn){
  submitBtn.textContent=isAdminMode?'Start 14-day free trial':'Accept invite & create account';
 }
}
document.querySelectorAll('[data-signup-mode]').forEach(btn=>{
 btn.addEventListener('click',()=>syncStaffSignUpMode(btn.dataset.signupMode));
});
try{
 const initAuthParams=new URLSearchParams(window.location.search);
 if(initAuthParams.get('mode')==='signup'){
  setStaffAuthTab('signup');
  const requestedRole=initAuthParams.get('role')==='invite'?'invite':'admin';
  syncStaffSignUpMode(requestedRole);
 }
}catch(_){}

function updatePasswordStrengthMeter(inputEl,meterEl){
 if(!inputEl||!meterEl)return;
 const val=String(inputEl.value||'');
 if(!val.length){meterEl.classList.add('hidden');return;}
 meterEl.classList.remove('hidden');
 let score=0;
 if(val.length>=8)score++;
 if(val.length>=11)score++;
 if(/[A-Z]/.test(val)&&/[a-z]/.test(val))score++;
 if(/\d/.test(val)||/[^A-Za-z0-9]/.test(val))score++;
 const fill=meterEl.querySelector('.sf-pwd-fill');
 const lbl=meterEl.querySelector('.sf-pwd-label');
 let tone='weak',pct=25,text='Too short — use at least 8 characters';
 if(val.length>=8&&score<=2){tone='fair';pct=55;text='Fair — add uppercase letters or numbers for stronger security';}
 else if(val.length>=8&&score===3){tone='good';pct=80;text='Good password';}
 else if(val.length>=8&&score>=4){tone='strong';pct=100;text='Strong password';}
 meterEl.dataset.strength=tone;
 if(fill)fill.style.width=pct+'%';
 if(lbl)lbl.textContent=text;
}
$('newPassword')?.addEventListener('input',()=>updatePasswordStrengthMeter($('newPassword'),$('staffPwdStrength')));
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
 ['authView','setupView','appView','subscriptionLockoutView'].forEach(id=>$(id)?.classList.toggle('hidden',id!==view));
 $('signOutBtn').classList.toggle('hidden',!signedIn);
 $('mobileMenuBtn')?.classList.toggle('hidden',!inApp);
 $('activeSectionCrumb')?.classList.toggle('hidden',!inApp||activeTab==='overview');
 $('topSearchWrap')?.classList.toggle('hidden',!inApp);
 $('quickAddBtn')?.classList.toggle('hidden',!inApp);
 $('editStaffPhotoMenuBtn')?.classList.toggle('hidden',!inApp);
 $('openAccountSettingsMenuBtn')?.classList.toggle('hidden',!inApp);
 $('schoolBrandBtn')?.classList.toggle('hidden',!(inApp&&['admin','head_teacher'].includes(profile?.role)));
 $('sessionDebugBtn')?.classList.toggle('hidden',!(signedIn&&(Boolean(billingState?.isPlatformOwner)||hasDebugQueryFlag())));
 $('topNotificationsBtn')?.classList.toggle('hidden',!inApp);
 $('topRadioBtn')?.classList.toggle('hidden',!inApp);
 $('topMessagesBtn')?.classList.toggle('hidden',!inApp);
 $('topUserProfile')?.classList.toggle('hidden',!signedIn);
 if(view==='setupView'&&user){
  if($('topUserName'))$('topUserName').textContent=user.user_metadata?.full_name||user.email||'Account';
  if($('topUserRole'))$('topUserRole').textContent='Setup';
 }
  closeTopUserMenu();
  if(!inApp){
   $('financeSearchAssistantBtn')?.classList.add('hidden');
   $('voiceAttendance')?.classList.add('hidden');
   closeMobileSidebar();
   if(typeof closeQuickAddModal==='function')closeQuickAddModal(true);
   if(typeof closeFeeReceiptModal==='function')closeFeeReceiptModal();
   if(typeof closeStaffPhotoModal==='function')closeStaffPhotoModal();
  }
   if(typeof syncFloatingQuickActions==='function')syncFloatingQuickActions(inApp);
   $('staffMobileBottomNav')?.classList.toggle('hidden',!inApp);
   applyStaffFeatureFlags().catch(()=>{});
}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setTab(tab){if(billingState?.subscription?.isLocked&&tab!=='billing'){renderSubscriptionEnforcement();return}if(tab!=='classes'&&typeof stopRosterInlineScanner==='function')stopRosterInlineScanner();activeTab=tab;closeMobileSidebar();closeGlobalSearch();closeTopUserMenu();if(typeof staffAssistant!=='undefined'&&typeof staffAssistant.refreshPrompts==='function')staffAssistant.refreshPrompts();const crumb=$('activeSectionCrumb');if(crumb){const strong=crumb.querySelector('strong');if(strong)strong.textContent=TAB_LABELS[tab]||'Workspace';crumb.classList.toggle('hidden',tab==='overview');}$('workspaceContextBar')?.classList.toggle('hidden',tab==='overview'||tab==='analytics'||tab==='planner'||tab==='calendar');document.querySelectorAll('[data-tab]').forEach(b=>{const isCur=b.dataset.tab===tab;b.classList.toggle('active',isCur);if(isCur)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});['overview','planner','calendar','analytics','attendance','admissions','intake','fees','results','academics','learn','classes','staff','parents','reports','messages','meetings','radio','finance','billing','settings'].forEach(t=>$('tab-'+t)?.classList.toggle('hidden',t!==tab));if(tab==='overview'){renderWorkspaceOverview();loadOverviewAnalytics().catch(()=>{});}if(tab==='planner'){if(typeof staffDailyPlannerController!=='undefined')staffDailyPlannerController.refresh().catch(()=>{});}if(tab==='calendar'){if(typeof staffCalendarController!=='undefined')staffCalendarController.refresh().catch(()=>{});}if(tab==='analytics'){analyticsCentre.render().catch(()=>{});}if(tab==='attendance'){loadRegister().then(()=>renderRegister()).catch(e=>msg(e.message||'Unable to load attendance.','error'));if(typeof loadAbsentAlertState==='function')loadAbsentAlertState().catch(()=>{});}if(tab==='messages'){prepareStaffNewChat();loadStaffConversations().catch(e=>staffChatStatus(e.message));}if(tab==='meetings'){prepareStaffMeetingForm();loadStaffMeetings().catch(e=>msg(e.message||'Unable to load meetings.','error'));}if(tab==='radio'){if(typeof staffRadioController!=='undefined')staffRadioController.refresh().catch(()=>{});}if(tab==='parents'&&['admin','head_teacher'].includes(profile?.role))loadParentLinks().catch(e=>parentLinkMessage(e.message,'error'));if(tab==='staff'){applyStaffProfilePhotoUi();if(['admin','head_teacher'].includes(profile?.role))loadInvitations().catch(e=>msg(e.message||'Unable to load invitations.','error'));}if(tab==='reports')loadReports().catch(e=>msg(e.message||'Unable to load reports.','error'));if(tab==='admissions'){loadAdmissions().catch(e=>msg(e.message||'Unable to load admissions.','error'));initAdmissionsAutocomplete();if(['admin','head_teacher'].includes(profile?.role))loadAdmissionNumberConfig({silent:true}).catch(()=>{});}if(tab==='classes'){initCatchmentMapPanel();renderClasses();renderStudentDirectory();if(['admin','head_teacher'].includes(profile?.role))loadAdmissionNumberConfig({silent:true}).catch(()=>{});}if(tab==='intake')renderIntake();if(tab==='fees'&&canManageStaffFees()){loadFeeRecords().catch(e=>msg(e.message||'Unable to load school fees.','error'));if(typeof loadStaffFinanceSettings==='function')loadStaffFinanceSettings().catch(()=>{});if(typeof ensureFeeRealtimeChannel==='function')ensureFeeRealtimeChannel();}if(tab==='results')loadResults().catch(e=>msg(e.message||'Unable to load results.','error'));if(tab==='academics')loadAcademicsBoard().catch(e=>msg(e.message||'Unable to load timetable & homework.','error'));if(tab==='learn')mountStaffLearnLibrary();if(tab==='finance')loadFinanceSection(activeFinanceTab).catch(e=>financeMsg(e.message||'Unable to load finance data.','error'));if(tab==='billing')loadBillingStatus().catch(e=>billingMsg(e.message||'Unable to load subscription status.','error'));if(tab==='settings'){applyStaffProfilePhotoUi();syncOfficialSchoolNameUi();if(profile?.role==='admin')loadAdmissionNumberConfig().catch(e=>admCfgStatusMsg(e.message||'Unable to load admission number configuration.','error'));}}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));document.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
$('staffMobileMoreBtn')?.addEventListener('click',()=>{const menuBtn=$('mobileMenuBtn');if(menuBtn)menuBtn.click();else toggleSidebarNavigation();});

let staffActiveConversation=null,staffActiveConversationMeta=null,staffChatChannel=null,staffPendingMessageId=null,staffChatComposeMode='staff';
function staffChatStatus(t){$('staffChatStatus').textContent=t||''}
function staffNewStatus(t){$('staffNewChatStatus').textContent=t||''}
function formatConversationTypeLabel(type){
 const labels={staff_direct:'Staff Direct',parent_teacher:'Parent–Teacher',parent_admin:'Parent–Admin',school_community:'School Community',staff_group:'Staff Group'};
 return labels[type]||String(type||'').replaceAll('_',' ');
}
function getStaffScopedStudents(){
 const active=students.filter(s=>s.active);
 if(profile?.role==='teacher'){
  const myClassIds=new Set(classes.filter(c=>c.teacher_id===user?.id).map(c=>c.id));
  return active.filter(s=>myClassIds.has(s.class_id));
 }
 return active;
}
function setStaffChatComposeMode(mode){
 staffChatComposeMode=mode==='parent'?'parent':'staff';
 document.querySelectorAll('[data-staff-chat-mode]').forEach(btn=>{
  const active=btn.dataset.staffChatMode===staffChatComposeMode;
  btn.classList.toggle('active',active);
  btn.setAttribute('aria-selected',String(active));
 });
 $('staffColleagueChatFields')?.classList.toggle('hidden',staffChatComposeMode!=='staff');
 $('staffParentChatFields')?.classList.toggle('hidden',staffChatComposeMode!=='parent');
 staffNewStatus('');
}
document.querySelectorAll('[data-staff-chat-mode]').forEach(btn=>btn.addEventListener('click',()=>setStaffChatComposeMode(btn.dataset.staffChatMode)));
let staffConversationsCache=[];
function renderStaffConversationList(){
 const q=($('staffChatSearch')?.value||'').trim().toLowerCase();
 const list=q
  ?staffConversationsCache.filter(x=>String(x.subject||'').toLowerCase().includes(q)||String(x.conversation_type||'').toLowerCase().includes(q))
  :staffConversationsCache;
 if($('staffConversationCount'))$('staffConversationCount').textContent=String(list.length);
 $('staffConversationList').innerHTML=list.map(x=>'<button type="button" class="chat-item'+(x.id===staffActiveConversation?' active':'')+'" data-staff-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong><small class="sf-chat-badge sf-chat-badge-'+esc(x.conversation_type)+'">'+esc(formatConversationTypeLabel(x.conversation_type))+'</small></button>').join('')||'<p class="notice">'+(q?'No conversations match your search.':'No conversations yet.')+'</p>';
}
$('staffChatSearch')?.addEventListener('input',renderStaffConversationList);
async function loadStaffConversations(){
 if(!profile?.school_id)return;
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id,updated_at').eq('school_id',profile.school_id).order('updated_at',{ascending:false});
 if(error)throw error;
 staffConversationsCache=data||[];
 renderStaffConversationList();
}
async function prepareStaffNewChat(){
 const activeProfile=profile;
 if(!activeProfile){staffNewStatus('Your staff profile is not ready. Please sign in again, then reopen Messages.');return;}
 $('staffGroupActions').classList.toggle('hidden',!['admin','head_teacher'].includes(activeProfile.role));
 // Populate colleagues (teachers, head teachers, admins excluding self)
 const colleagueSel=$('staffChatColleague');
 if(colleagueSel){
  let colleagues=[];
  try{
   const {data,error}=await db.rpc('schoolflow_staff_message_recipients');
   if(!error&&Array.isArray(data))colleagues=data;
  }catch{}
  if(!colleagues.length&&Array.isArray(staff)){
   colleagues=staff.filter(s=>s.id&&s.id!==user?.id&&isRadioStaffRole(s.role));
  }
  const roleLabel=r=>formatRadioRoleLabel(r);
  colleagueSel.innerHTML='<option value="">Choose a colleague</option>'+colleagues.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.full_name||'Staff Member')+' · '+esc(roleLabel(c.role))+'</option>').join('');
  if(!colleagues.length){
   colleagueSel.innerHTML='<option value="">No other staff members in this school yet</option>';
  }
 }
 // Scope students for Parent messaging: Teachers see only their assigned class(es); Admins/Head Teachers see all active students.
 const scopedStudents=getStaffScopedStudents();
 const scopeHint=$('staffParentScopeHint');
 if(scopeHint){
  scopeHint.textContent=activeProfile.role==='teacher'
   ?(scopedStudents.length?'Showing students in your assigned class(es). You can message their linked parents.':'No students are currently assigned to your class. Ask an admin to assign your class first.')
   :'School administrators can message any linked parent in the school.';
 }
 $('staffChatStudent').innerHTML='<option value="">Choose a student</option>'+scopedStudents.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+'</option>').join('');
 $('staffChatParent').innerHTML='<option value="">Choose a student first</option>';
 setStaffChatComposeMode(staffChatComposeMode);
}
$('staffStartColleagueChat')?.addEventListener('click',async()=>{
 const b=$('staffStartColleagueChat');b.disabled=true;
 try{
  const activeProfile=profile;
  if(!activeProfile)throw new Error('Your staff profile is no longer available. Please sign in again.');
  const recipient=$('staffChatColleague').value;
  const subject=($('staffColleagueSubject').value||'').trim()||'Staff message';
  if(!recipient)throw new Error('Choose a teacher or administrator to message.');
  const {data,error}=await db.rpc('schoolflow_create_conversation',{p_type:'staff_direct',p_student_id:null,p_recipient_user_id:recipient,p_subject:subject});
  if(error)throw error;
  $('staffColleagueSubject').value='';
  staffNewStatus('Staff conversation ready.');
  await loadStaffConversations();
  await openStaffConversation(data);
 }catch(e){
  const msgText=e?.message||'Could not start staff conversation.';
  staffNewStatus(msgText.includes('Unsupported conversation type')||msgText.includes('check constraint')
   ?'Direct staff messaging requires the latest database update (20261209120000_schoolflow_role_messaging_and_meetings.sql) to be applied in Supabase.'
   :msgText);
 }finally{b.disabled=false}
});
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
 const {data,error}=await db.rpc('schoolflow_create_conversation',{p_type:['admin','head_teacher'].includes(activeProfile.role)?'parent_admin':'parent_teacher',p_student_id:studentId,p_recipient_user_id:recipient,p_subject:subject});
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
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,student_id').eq('id',id).single();if(error)throw error;
 staffActiveConversationMeta=data;
 $('staffChatTitle').textContent=data.subject;
 const participant=await db.from('school_conversation_participants').select('user_id').eq('conversation_id',id).eq('user_id',user.id).maybeSingle();
 const canReply=!!participant.data;
 $('staffChatBody').disabled=!canReply;$('staffSendMessage').disabled=!canReply;$('dictateStaffChatBtn').disabled=!canReply;
 $('staffChatInstantCallBtn')?.classList.toggle('hidden',!canReply);
 await renderStaffMessages();
 staffChatChannel=db.channel('staff-chat-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'school_messages',filter:'conversation_id=eq.'+id},()=>{analyticsCentre.invalidate(['communication']);renderStaffMessages().catch(e=>staffChatStatus(e.message));}).subscribe();
}
$('staffChatInstantCallBtn')?.addEventListener('click',async()=>{
 if(!staffActiveConversationMeta||!profile)return;
 const btn=$('staffChatInstantCallBtn');btn.disabled=true;
 try{
  const conv=staffActiveConversationMeta;
  const audience=conv.conversation_type==='staff_direct'||conv.conversation_type==='staff_group'
   ?'staff_only'
   :conv.conversation_type==='school_community'&&['admin','head_teacher'].includes(profile.role)
    ?'school_community'
    :conv.student_id?'direct_parent':'staff_only';
  const payload={
   action:'create',
   title:('Call: '+(conv.subject||'SchoolFlow Discussion')).slice(0,160),
   audienceType:audience,
   studentId:audience==='direct_parent'?conv.student_id:'',
   callMode:'video',
   startNow:true,
  };
  const json=await meetingsApiFetch('/api/meetings',{method:'POST',body:payload});
  if(json?.meeting){
   // Notify participants inside the chat thread so they know the call is live in Meetings!
   try{
    await db.from('school_messages').insert({
     conversation_id:conv.id,
     sender_id:user.id,
     client_message_id:crypto.randomUUID(),
     body:'Started a live SchoolFlow call ("'+json.meeting.title+'"). Open the Meetings tab to join.',
    });
    await renderStaffMessages();
   }catch{}
   upsertStaffMeetingLocal(json.meeting);
   loadStaffMeetings().catch(()=>{});
   await joinStaffMeetingRoom(json.meeting);
  }
 }catch(e){
  const errMsg=e?.message||'Could not start instant call.';
  staffChatStatus(errMsg);
  showToast(errMsg,{type:'error',title:'Live Call'});
 }finally{btn.disabled=false}
});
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
 weeklyPreset:'last_7d',
 weeklyStartDate:'',
 weeklyEndDate:'',
 weeklyRangeLabel:'Last 7 days',
 weeklyClassId:'',
 weeklyOverviewFromIso:'',
 weeklyLoadedRangeKey:'',
 weeklyExtraSessions:[],
 weeklyExtraRecords:[],
 loaded:false
};

function resetWorkspaceState(){
 feeRecords=[];
 feePayments=[];
 feePaymentsError='';
 if(typeof teardownFeeRealtimeChannel==='function')teardownFeeRealtimeChannel();
 if(typeof closeQuickPayModal==='function')closeQuickPayModal();
 if(typeof latestBursarSummary!=='undefined')latestBursarSummary=null;
 if(typeof bursarActiveView!=='undefined')bursarActiveView='classes';
 if(typeof parentFeeProofs!=='undefined'){parentFeeProofs=[];parentFeeProofsLoadedOnce=false;}
 invitations=[];
 attendanceHistorySessions=[];
 attendanceHistoryCounts=new Map();
 attendanceHistoryRecordsBySession=new Map();
 studentPreviousAttendance=new Map();
 expandedHistorySessions=new Set();
 expandedHistoricalStudents=new Set();
 attendanceHistoryError='';
 if(typeof billingState!=='undefined')billingState=null;
 if(typeof admissionNumberConfigState!=='undefined')admissionNumberConfigState=null;
 if($('subscriptionBanner'))$('subscriptionBanner').classList.add('hidden');
 if($('registerStudentSearch'))$('registerStudentSearch').value='';
 if(typeof setAttendanceViewMode==='function')setAttendanceViewMode('register',{skipLoad:true});
 if(typeof closeAttStatusOverlay==='function')closeAttStatusOverlay();
 yearResultRecords=[];
 resultRecords=[];
 activeResultId=null;
 staffActiveConversation=null;
 staffActiveConversationMeta=null;
 $('staffChatInstantCallBtn')?.classList.add('hidden');
 closeActiveMeetingRoom();
 if(typeof staffReminderEngine!=='undefined')staffReminderEngine.stop();
 if(typeof staffAnnouncementTicker!=='undefined')staffAnnouncementTicker.clear();
 if(typeof staffNotificationCenter!=='undefined')staffNotificationCenter.stop();
 if(typeof staffRadioController!=='undefined')staffRadioController.stop();
 if(typeof staffDailyPlannerController!=='undefined')staffDailyPlannerController.reset();
 if(typeof staffCalendarController!=='undefined')staffCalendarController.reset();
 if(typeof staffMeetings!=='undefined'){staffMeetings=[];staffMeetingsStorage='supabase';}
 $('staffBookedNotifyBanner')?.classList.add('hidden');
 if(typeof acadStorageMode!=='undefined')acadStorageMode='supabase';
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
 overviewState.weeklyPreset='last_7d';
 overviewState.weeklyStartDate='';
 overviewState.weeklyEndDate='';
 overviewState.weeklyRangeLabel='Last 7 days';
 overviewState.weeklyClassId='';
 overviewState.weeklyOverviewFromIso='';
 overviewState.weeklyLoadedRangeKey='';
 overviewState.weeklyExtraSessions=[];
 overviewState.weeklyExtraRecords=[];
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
 if(['term_1','term_2','term_3'].includes(overviewState.weeklyPreset)){
  const termRange=resolveWeeklyTrendDateRange(overviewState.weeklyPreset,{academicYear:y});
  applyWeeklyTrendRange(termRange,{skipRender:true});
 }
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

function getActiveWeeklyTrendRange(){
 const ay=$('overviewYearSelect')?.value||currentAcademicYear();
 return resolveWeeklyTrendDateRange(overviewState.weeklyPreset||'last_7d',{
  startDate:overviewState.weeklyStartDate,
  endDate:overviewState.weeklyEndDate,
  academicYear:ay
 });
}

function syncWeeklyTrendClassFilterOptions(){
 const classSel=$('weeklyTrendClassFilter');
 if(!classSel)return null;
 const available=(profile?.role==='teacher'&&typeof getTeacherAssignedClasses==='function')
  ? (getTeacherAssignedClasses().length?getTeacherAssignedClasses():classes)
  : classes;
 const list=Array.isArray(available)?available:[];
 const prevVal=overviewState.weeklyClassId||classSel.value||'';
 const opts='<option value="">All classes</option>'+list.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(classSel.innerHTML!==opts)classSel.innerHTML=opts;
 const validVal=list.some(c=>c.id===prevVal)?prevVal:'';
 if(classSel.value!==validVal)classSel.value=validVal;
 overviewState.weeklyClassId=validVal;
 classSel.classList.toggle('is-filtered',Boolean(validVal));
 return list.find(c=>c.id===validVal)||null;
}

function syncWeeklyTrendFilterControls(resolved){
 const now=new Date();
 const todayIso=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 const presetSel=$('weeklyTrendPreset');
 const startInput=$('weeklyTrendStartDate');
 const endInput=$('weeklyTrendEndDate');
 const nextBtn=$('weeklyTrendNextBtn');
 const resetBtn=$('weeklyTrendResetBtn');
 if(presetSel&&presetSel.value!==resolved.preset)presetSel.value=resolved.preset;
 if(startInput&&startInput.value!==resolved.startDate)startInput.value=resolved.startDate;
 if(endInput&&endInput.value!==resolved.endDate)endInput.value=resolved.endDate;
 if(nextBtn)nextBtn.disabled=Boolean(resolved.invalidRange||!resolved.endDate||resolved.endDate>=todayIso);
 if(resetBtn)resetBtn.classList.toggle('hidden',Boolean(resolved.isDefault));
}

async function ensureWeeklyTrendHistoricalData(startIso,endIso,prevStartIso){
 if(!profile?.school_id||!startIso||!endIso)return;
 const neededFrom=prevStartIso&&prevStartIso<startIso?prevStartIso:startIso;
 const overviewFloor=overviewState.weeklyOverviewFromIso;
 if(overviewFloor&&neededFrom>=overviewFloor)return;
 const rangeKey=profile.school_id+'|'+neededFrom+'|'+endIso;
 if(overviewState.weeklyLoadedRangeKey===rangeKey)return;
 const activeSchoolId=profile.school_id;
 try{
  const {data:extraSess,error:sessErr}=await db
   .from('attendance_sessions')
   .select('id,attendance_date,class_id,status,submitted_at,classes(name)')
   .eq('school_id',activeSchoolId)
   .gte('attendance_date',neededFrom)
   .lte('attendance_date',endIso)
   .order('attendance_date',{ascending:false})
   .limit(800);
  if(sessErr||!profile||profile.school_id!==activeSchoolId)return;
  const sessionsList=extraSess||[];
  let recordsList=[];
  const sessIds=sessionsList.map(s=>s.id).filter(Boolean);
  if(sessIds.length){
   const recRes=await fetchByChunkedIn(db,'attendance_records','session_id,student_id,status,marked_at','session_id',sessIds);
   if(!profile||profile.school_id!==activeSchoolId)return;
   recordsList=recRes.rows||[];
  }
  overviewState.weeklyExtraSessions=sessionsList;
  overviewState.weeklyExtraRecords=recordsList;
  overviewState.weeklyLoadedRangeKey=rangeKey;
  if(activeTab==='overview')renderOverviewChartAndCalendar();
 }catch(_){}
}

function applyWeeklyTrendRange(resolved,{skipRender=false}={}){
 overviewState.weeklyPreset=resolved.preset;
 overviewState.weeklyStartDate=resolved.startDate;
 overviewState.weeklyEndDate=resolved.endDate;
 overviewState.weeklyRangeLabel=resolved.rangeLabel;
 syncWeeklyTrendFilterControls(resolved);
 if(!skipRender){
  renderOverviewChartAndCalendar();
 }
}

$('weeklyTrendClassFilter')?.addEventListener('change',e=>{
 overviewState.weeklyClassId=e.target.value||'';
 e.target.classList.toggle('is-filtered',Boolean(overviewState.weeklyClassId));
 renderOverviewChartAndCalendar();
});
$('weeklyTrendPreset')?.addEventListener('change',e=>{
 const preset=e.target.value||'last_7d';
 const ay=$('overviewYearSelect')?.value||currentAcademicYear();
 const resolved=resolveWeeklyTrendDateRange(preset,{
  startDate:$('weeklyTrendStartDate')?.value||overviewState.weeklyStartDate,
  endDate:$('weeklyTrendEndDate')?.value||overviewState.weeklyEndDate,
  academicYear:ay
 });
 applyWeeklyTrendRange(resolved);
});
$('weeklyTrendStartDate')?.addEventListener('change',()=>{
 const startVal=$('weeklyTrendStartDate')?.value||'';
 const endVal=$('weeklyTrendEndDate')?.value||overviewState.weeklyEndDate||startVal;
 const resolved=resolveWeeklyTrendDateRange('custom',{startDate:startVal,endDate:endVal});
 applyWeeklyTrendRange(resolved);
});
$('weeklyTrendEndDate')?.addEventListener('change',()=>{
 const endVal=$('weeklyTrendEndDate')?.value||'';
 const startVal=$('weeklyTrendStartDate')?.value||overviewState.weeklyStartDate||endVal;
 const resolved=resolveWeeklyTrendDateRange('custom',{startDate:startVal,endDate:endVal});
 applyWeeklyTrendRange(resolved);
});
$('weeklyTrendPrevBtn')?.addEventListener('click',()=>{
 const cur=getActiveWeeklyTrendRange();
 applyWeeklyTrendRange(shiftWeeklyTrendDateRange(cur.startDate,cur.endDate,-1));
});
$('weeklyTrendNextBtn')?.addEventListener('click',()=>{
 const cur=getActiveWeeklyTrendRange();
 applyWeeklyTrendRange(shiftWeeklyTrendDateRange(cur.startDate,cur.endDate,1));
});
$('weeklyTrendResetBtn')?.addEventListener('click',()=>{
 applyWeeklyTrendRange(resolveWeeklyTrendDateRange('last_7d'));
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
 overviewState.weeklyOverviewFromIso=fromIso;
 const canViewGuardians=['admin','head_teacher'].includes(profile.role);
 const isAdmin=profile.role==='admin';

 const [sessRes,convRes,guardRes,resultsRes,feesRes]=await Promise.allSettled([
  db.from('attendance_sessions').select('id,attendance_date,class_id,status,submitted_at,classes(name)').eq('school_id',activeSchoolId).gte('attendance_date',fromIso).order('attendance_date',{ascending:false}).limit(300),
  db.from('school_conversations').select('id,subject,conversation_type,updated_at').eq('school_id',activeSchoolId).order('updated_at',{ascending:false}).limit(6),
  canViewGuardians?fetchAllRows(()=>db.from('student_guardians').select('student_id,guardian_user_id,guardian_email').eq('school_id',activeSchoolId).order('student_id')):Promise.resolve({rows:null}),
  db.from('student_results').select('id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,updated_at').eq('school_id',activeSchoolId).order('updated_at',{ascending:false}).limit(1500),
  isAdmin?fetchAllRows(()=>db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,updated_at').eq('school_id',activeSchoolId).order('id')):Promise.resolve({rows:null})
 ]);

 if(!profile||profile.school_id!==activeSchoolId)return;

 if(sessRes.status==='fulfilled'&&!sessRes.value.error){
  overviewState.sessions=sessRes.value.data||[];
  const sessIds=overviewState.sessions.map(s=>s.id);
  if(sessIds.length){
   const recRes=await fetchByChunkedIn(db,'attendance_records','session_id,student_id,status,marked_at','session_id',sessIds);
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

 // Fetch live role-specific operational feeds (academics for teachers; announcements, meetings, and admin transfer proofs)
 try{
  const {data:{session:roleSess}}=await db.auth.getSession();
  const roleToken=roleSess?.access_token||'';
  if(roleToken&&profile?.school_id===activeSchoolId){
   const roleHeaders={Authorization:'Bearer '+roleToken,'x-schoolflow-school-id':activeSchoolId};
   const [annOut,acadOut,meetOut,proofOut]=await Promise.allSettled([
    fetch('/api/announcements',{headers:roleHeaders}).then(r=>r.ok?r.json():null),
    profile.role==='teacher'?fetch('/api/academics/board',{headers:roleHeaders}).then(r=>r.ok?r.json():null):Promise.resolve(null),
    ['admin','head_teacher'].includes(profile.role)?fetch('/api/meetings',{headers:roleHeaders}).then(r=>r.ok?r.json():null):Promise.resolve(null),
    isAdmin?fetch('/api/fees/transfer-proof',{headers:roleHeaders}).then(r=>r.ok?r.json():null):Promise.resolve(null)
   ]);
   if(profile?.school_id===activeSchoolId){
    if(annOut.status==='fulfilled'&&Array.isArray(annOut.value?.announcements)){
     overviewState.announcements=annOut.value.announcements;
    }
    if(acadOut.status==='fulfilled'&&acadOut.value){
     overviewState.timetables=Array.isArray(acadOut.value.allTimetables)&&acadOut.value.allTimetables.length?acadOut.value.allTimetables:(acadOut.value.timetables||[]);
     overviewState.homework=acadOut.value.homework||[];
     overviewState.homeworkSubmissions=acadOut.value.homeworkSubmissions||[];
     overviewState.subjectAssignments=acadOut.value.subjectAssignments||[];
    }
    if(meetOut.status==='fulfilled'&&Array.isArray(meetOut.value?.meetings)){
     overviewState.meetings=meetOut.value.meetings;
    }
    if(isAdmin&&proofOut.status==='fulfilled'&&Array.isArray(proofOut.value?.proofs)){
     overviewState.feeProofs=proofOut.value.proofs;
    }
   }
  }
 }catch(_){}

 initOverviewTermSelectors();
 overviewState.loaded=true;
 if(activeTab==='overview')renderWorkspaceOverview();
}

function renderOverviewChartAndCalendar(){
 const period=overviewState.periodDays||14;
 const effectiveSessions=overviewState.sessions.length?overviewState.sessions:attendanceHistorySessions;
 let effectiveRecords=overviewState.records;
 if(!effectiveRecords.length&&attendanceHistoryRecordsBySession.size){
  effectiveRecords=[];
  for(const [sessId,recMap] of attendanceHistoryRecordsBySession.entries()){
   for(const rec of recMap.values()){
    effectiveRecords.push({session_id:sessId,student_id:rec.student_id,status:rec.status,marked_at:rec.marked_at});
   }
  }
 }
 const series=buildAttendanceSeries(effectiveSessions,effectiveRecords,period);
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
 const weeklyTrendEl=$('quickActionsWeeklyTrend');
 if(weeklyTrendEl){
  const activeRange=getActiveWeeklyTrendRange();
  syncWeeklyTrendFilterControls(activeRange);
  const selectedWeeklyClass=syncWeeklyTrendClassFilterOptions();
  let mergedSessions=effectiveSessions;
  let mergedRecords=effectiveRecords;
  if(overviewState.weeklyExtraSessions.length){
   const sessById=new Map();
   for(const s of effectiveSessions){if(s?.id)sessById.set(s.id,s);}
   for(const s of overviewState.weeklyExtraSessions){if(s?.id&&!sessById.has(s.id))sessById.set(s.id,s);}
   mergedSessions=[...sessById.values()];
  }
  if(overviewState.weeklyExtraRecords.length){
   const recKey=r=>String(r?.session_id||'')+'::'+String(r?.student_id||'');
   const recByKey=new Map();
   for(const r of effectiveRecords){recByKey.set(recKey(r),r);}
   for(const r of overviewState.weeklyExtraRecords){const k=recKey(r);if(!recByKey.has(k))recByKey.set(k,r);}
   mergedRecords=[...recByKey.values()];
  }
  const weeklyTrend=buildWeeklyAttendanceTrend(mergedSessions,mergedRecords,{
   preset:activeRange.preset,
   startDate:activeRange.startDate,
   endDate:activeRange.endDate,
   rangeLabel:activeRange.rangeLabel,
   classId:overviewState.weeklyClassId||'',
   className:selectedWeeklyClass?.name||'',
   students,
   classes
  });
  weeklyTrendEl.innerHTML=renderWeeklyAttendanceTrendHtml(weeklyTrend);
  weeklyTrendEl.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.openTab==='attendance'&&overviewState.weeklyClassId&&$('registerClass')){
    const regSel=$('registerClass');
    if([...regSel.options].some(o=>o.value===overviewState.weeklyClassId))regSel.value=overviewState.weeklyClassId;
   }
   setTab(b.dataset.openTab);
  }));
  weeklyTrendEl.querySelectorAll('[data-weekly-reset]').forEach(b=>b.addEventListener('click',()=>{
   applyWeeklyTrendRange(resolveWeeklyTrendDateRange('last_7d'));
  }));
  weeklyTrendEl.querySelectorAll('[data-weekly-clear-class]').forEach(b=>b.addEventListener('click',()=>{
   overviewState.weeklyClassId='';
   const sel=$('weeklyTrendClassFilter');
   if(sel){sel.value='';sel.classList.remove('is-filtered');}
   renderOverviewChartAndCalendar();
  }));
  bindWeeklyAttendancePopovers(weeklyTrendEl,weeklyTrend,{
   onOpenRegister:(dateStr)=>{
    if(dateStr&&$('registerDate'))$('registerDate').value=dateStr;
    if(overviewState.weeklyClassId&&$('registerClass')){
     const regSel=$('registerClass');
     if([...regSel.options].some(o=>o.value===overviewState.weeklyClassId))regSel.value=overviewState.weeklyClassId;
    }
    setTab('attendance');
   }
  });
  if(!weeklyTrend.invalidRange){
   ensureWeeklyTrendHistoricalData(weeklyTrend.startIso,weeklyTrend.endIso,weeklyTrend.prevStartIso);
  }
 }
 const attInsightEl=$('attendanceInsightStrip');
 if(attInsightEl){
  const pts=series.points||[];
  if(!pts.length){
   attInsightEl.innerHTML='<div class="sf-insight-inner"><span class="sf-insight-tag">How to read</span><p>Daily rate = <strong>(Present + Late) ÷ Marked Students</strong>. Once teachers save registers, this panel highlights trend direction, peak attendance days, and dips below the 90% school benchmark.</p></div>';
  }else{
   const avg=Number(series.avgRate)||0;
   const sorted=[...pts].sort((a,b)=>b.rate-a.rate);
   const best=sorted[0],low=sorted[sorted.length-1];
   const mid=Math.floor(pts.length/2);
   let trendCopy='Steady across recorded days';
   if(pts.length>=4){
    const firstAvg=pts.slice(0,mid).reduce((s,p)=>s+p.rate,0)/Math.max(1,mid);
    const recentAvg=pts.slice(mid).reduce((s,p)=>s+p.rate,0)/Math.max(1,pts.length-mid);
    const delta=Math.round((recentAvg-firstAvg)*10)/10;
    if(delta>=1)trendCopy='Trending up (+'+delta.toFixed(1)+' pts vs earlier half)';
    else if(delta<=-1)trendCopy='Trending down ('+delta.toFixed(1)+' pts vs earlier half)';
   }
   const benchTone=avg>=90?'is-good':avg>=80?'is-warn':'is-alert';
   const benchCopy=avg>=90?'Above the 90% school benchmark.':avg>=80?'Slightly below the 90% target — review chronic absences.':'Below 80% — immediate attendance follow-up recommended.';
   attInsightEl.innerHTML='<div class="sf-insight-inner '+benchTone+'"><span class="sf-insight-tag">Analytical takeaway</span><p><strong>'+avg+'% average</strong> over '+pts.length+' recorded '+(pts.length===1?'day':'days')+' · '+esc(trendCopy)+'. Peak: <strong>'+best.rate+'%</strong> ('+esc(best.label)+')'+(pts.length>1?' · Lowest: <strong>'+low.rate+'%</strong> ('+esc(low.label)+')':'')+'. '+esc(benchCopy)+'</p></div>';
  }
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
 const perfInsightEl=$('performanceInsightStrip');
 if(perfInsightEl){
  const bars=perfData.bars||[];
  if(!bars.length){
   perfInsightEl.innerHTML='<div class="sf-insight-inner"><span class="sf-insight-tag">How to read</span><p>Compares mean percentage scores (CA + Exam) against Nigerian grading bands: <strong>≥70% Distinction (A)</strong>, <strong>50–69% Pass (B–C)</strong>, and <strong>&lt;50% Needs Support</strong>.</p></div>';
  }else{
   const sorted=[...bars].sort((a,b)=>b.avg-a.avg);
   const topBar=sorted[0],lowBar=sorted[sorted.length-1];
   const overallAvg=Math.round((bars.reduce((s,b)=>s+b.avg,0)/bars.length)*10)/10;
   const tone=overallAvg>=70?'is-good':overallAvg>=50?'is-neutral':'is-alert';
   const focusNote=bars.length>1&&lowBar.avg<60
    ? ' Focus academic support on <strong>'+esc(lowBar.label)+'</strong> ('+lowBar.avg+'%).'
    : ' All visible groups are above the 50% pass threshold.';
   perfInsightEl.innerHTML='<div class="sf-insight-inner '+tone+'"><span class="sf-insight-tag">Analytical takeaway</span><p>Overall mean: <strong>'+overallAvg+'%</strong>. Top group: <strong>'+esc(topBar.label)+'</strong> ('+topBar.avg+'%)'+(bars.length>1?' · Lowest: <strong>'+esc(lowBar.label)+'</strong> ('+lowBar.avg+'%)':'')+'.'+focusNote+'</p></div>';
  }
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
 const feesInsightEl=$('feesInsightStrip');
 if(feesInsightEl){
  if(!isAdmin){
   feesInsightEl.innerHTML='<div class="sf-insight-inner"><span class="sf-insight-tag">Role privacy</span><p>Detailed school fee collections and receivables are visible exclusively to School Administrators.</p></div>';
  }else if(!feeSummary.recordCount||feeSummary.expected<=0){
   feesInsightEl.innerHTML='<div class="sf-insight-inner"><span class="sf-insight-tag">How to read</span><p>Tracks <strong>Collected ÷ Total Billed</strong> across active students. Record term fee bills in Fees &amp; Payments to monitor collection rate and outstanding balances here.</p></div>';
  }else{
   const pct=Math.round(feeSummary.collectionPct*10)/10;
   const outstanding=Math.max(0,Number(feeSummary.expected||0)-Number(feeSummary.collected||0));
   const tone=pct>=85?'is-good':pct>=50?'is-warn':'is-alert';
   const pendingProofsCount=(typeof parentFeeProofs!=='undefined'&&Array.isArray(parentFeeProofs))?parentFeeProofs.filter(p=>p.status==='pending').length:0;
   const proofNote=pendingProofsCount>0?' <strong>'+pendingProofsCount+' parent transfer '+(pendingProofsCount===1?'proof':'proofs')+'</strong> awaiting your approval in Fees.':'';
   feesInsightEl.innerHTML='<div class="sf-insight-inner '+tone+'"><span class="sf-insight-tag">Analytical takeaway</span><p><strong>'+pct+'% collected</strong> ('+money(feeSummary.collected)+' of '+money(feeSummary.expected)+') · <strong>'+money(outstanding)+'</strong> still receivable.'+(pct>=85?' Healthy collection pace for this billing cycle.':pct>=50?' Follow up on part-paid and unpaid accounts to close the balance.':' Early collection stage — send payment reminders or approve parent bank-transfer proofs.')+proofNote+'</p></div>';
  }
 }
 if(typeof syncDashboardExportMenuLabels==='function')syncDashboardExportMenuLabels();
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

 renderTermProgressWidget($('dashboardTermProgress'),{
  academicYear:selectedYear,
  term:selectedTerm,
  schoolId:profile?.school_id||'default',
  editable:true,
  onFeedback:(text,type)=>showToast(text,{type:type||'info'}),
 });
 if(typeof syncFloatingQuickActions==='function')syncFloatingQuickActions(true);

 // Update top bar notification badge combining unread live notifications & pending admissions
 if(typeof staffNotificationCenter!=='undefined'){
  staffNotificationCenter.refreshBadge();
 }else{
  const notifBadge=$('topNotificationCount');
  if(notifBadge){
   const showCount=['admin','head_teacher'].includes(profile?.role)&&pendingAdmissions>0;
   notifBadge.textContent=String(pendingAdmissions);
   notifBadge.classList.toggle('hidden',!showCount);
  }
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
  {label:'My Students',value:classStudents.length,note:assignedClass?assignedClass.name+' roster':'No class assigned',tip:'Active admitted students currently assigned to your homeroom class.',tone:'kpi-solid-blue',icon:icons.students,trend:classStudents.length>0?'up':'neutral',visual:activeStudents.length>0?renderKpiProgressHtml((classStudents.length/activeStudents.length)*100,'blue'):''},
  {label:'Total Teachers',value:teacherCount,note:staff.length+' staff profiles',tip:'Teaching staff with active SchoolFlow profiles in your school.',tone:'kpi-solid-green',icon:icons.teachers,trend:'neutral',visual:staff.length>0?renderKpiProgressHtml(teacherSharePct,'green'):''},
  {label:'Attendance Today',value:todayRate,note:todayNote,tip:'Calculated as (Present + Late) ÷ Total students marked today. Target benchmark: ≥90%.',tone:'kpi-solid-royal',icon:icons.attendance,trend:todayTrend,visual:attSparkValues.length>=2?renderKpiSparklineHtml(attSparkValues,'#2563EB'):''},
  {label:'Assigned Class',value:assignedClass?.name||'Unassigned',note:'Active teaching class',tip:'Your primary class for daily attendance, results entry, timetable, and homework.',tone:'kpi-solid-emerald',icon:icons.classes,trend:assignedClass?'up':'neutral',visual:''},
  {label:'Accessible Classes',value:classes.length,note:'Classes in scope',tip:'Classes visible to your staff account based on your role permissions.',tone:'kpi-solid-purple',icon:icons.reports,trend:'neutral',visual:''}
 ]:[
  {label:'Total Students',value:displayedStudentCount,note:studentNote,tip:'Active admitted students across all classes. Pending admissions enter once approved.',tone:'kpi-solid-blue',icon:icons.students,trend:newStudents30d>0?'up':'neutral',visual:studentHasGrowth?renderKpiSparklineHtml(studentMonthBuckets,'#2563EB'):(displayedStudentCount>0?renderKpiProgressHtml(Math.round((activeStudents.length/Math.max(1,students.length))*100),'blue'):'')},
  {label:'Total Teachers',value:teacherCount,note:ratioText,tip:'Active teachers and student-to-teacher ratio. Invited teachers always use SchoolFlow free.',tone:'kpi-solid-green',icon:icons.teachers,trend:'neutral',visual:staff.length>0?renderKpiProgressHtml(teacherSharePct,'green'):''},
  {label:'Attendance Today',value:todayRate,note:todayNote,tip:'Calculated as (Present + Late) ÷ Total students marked today, compared against your period average (target ≥90%).',tone:'kpi-solid-royal',icon:icons.attendance,trend:todayTrend,visual:attSparkValues.length>=2?renderKpiSparklineHtml(attSparkValues,'#2563EB'):''},
  isAdmin
   ? {label:'Fees Collection',value:money(kpiFeeSummary.collected),note:feeNote,tip:'Total Naira collected divided by total fees billed for the selected term or academic year.',tone:'kpi-solid-emerald',icon:icons.fees,trend:kpiFeeSummary.collected>0?'up':'neutral',visual:kpiFeeSummary.expected>0?renderKpiProgressHtml(kpiFeeSummary.collectionPct,'emerald'):''}
   : {label:'Pending Admissions',value:pendingAdmissions,note:'Awaiting leadership review',tip:'Online and office applications waiting for approval before joining active class registers.',tone:'kpi-solid-amber',icon:icons.addUser,trend:pendingAdmissions>0?'down':'neutral',visual:(activeStudents.length+pendingAdmissions)>0?renderKpiProgressHtml(Math.round((activeStudents.length/(activeStudents.length+pendingAdmissions))*100),'amber'):''},
  {label:'Parents',value:totalParents,note:totalParents>0?(linkedParents+' of '+totalParents+' portal linked ('+parentLinkPct+'%)'):'Recorded guardians',tip:'Share of student guardians linked to the free Parent Portal for live results, attendance, and messages.',tone:'kpi-solid-purple',icon:icons.parents,trend:linkedParents>0?'up':'neutral',visual:totalParents>0?renderKpiProgressHtml(parentLinkPct,'purple'):''}
 ];

 $('overviewMetrics').innerHTML=kpis.map(k=>{
  const trendCls=k.trend==='up'?' is-positive':k.trend==='down'?' is-negative':'';
  const arrow=k.trend==='up'?'<span class="kpi-trend-arrow" aria-hidden="true">↑</span> ':k.trend==='down'?'<span class="kpi-trend-arrow is-down" aria-hidden="true">↓</span> ':'';
  const tipHtml=k.tip?'<span class="sf-kpi-tip" tabindex="0" role="note" aria-label="'+esc(k.tip)+'" data-tip="'+esc(k.tip)+'">?</span>':'';
  return '<article class="kpi-card"><div class="kpi-card-top"><div class="kpi-icon '+esc(k.tone)+'" aria-hidden="true">'+k.icon+'</div><div class="kpi-card-body"><div class="kpi-card-label-row"><span class="kpi-card-label">'+esc(k.label)+'</span>'+tipHtml+'</div><strong class="kpi-card-value">'+esc(k.value)+'</strong><div class="kpi-card-note'+trendCls+'">'+arrow+esc(k.note)+'</div></div></div>'+(k.visual?'<div class="kpi-card-visual">'+k.visual+'</div>':'')+'</article>';
 }).join('');

 const firstName=(profile?.full_name||'').trim().split(/\s+/)[0]||'there';
 $('overviewGreeting').innerHTML='Welcome back, <strong>'+esc(firstName)+'!</strong>';
 $('overviewDescription').textContent=(schoolDisplayName||'SchoolFlow')+' · '+selectedTerm+' ('+selectedYear+') · '+new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

 const gateQrIcon='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3z"/><path d="M20 14v3h-3"/><path d="M14 20h6"/></svg>';
 const actions=isTeacher?[
  {title:'Gate Check-In',action:'gate_qr',tone:'qa-tile-green',icon:gateQrIcon},
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-sky',icon:icons.attendance},
  {title:'My Class Intake',tab:'intake',tone:'qa-tile-blue',icon:icons.classes},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Send Message',tab:'messages',tone:'qa-tile-mint',icon:icons.messages},
  {title:'View Reports',tab:'reports',tone:'qa-tile-amber',icon:icons.reports}
 ]:isAdmin?[
  {title:'Gate Check-In',action:'gate_qr',tone:'qa-tile-green',icon:gateQrIcon},
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-sky',icon:icons.attendance},
  {title:'Add Student',tab:'classes',tone:'qa-tile-blue',icon:icons.addUser},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Collect Fees',tab:'fees',tone:'qa-tile-amber',icon:icons.fees},
  {title:'Send Notice',tab:'messages',tone:'qa-tile-mint',icon:icons.messages}
 ]:[
  {title:'Gate Check-In',action:'gate_qr',tone:'qa-tile-green',icon:gateQrIcon},
  {title:'Take Attendance',tab:'attendance',tone:'qa-tile-sky',icon:icons.attendance},
  {title:'Admissions',tab:'admissions',tone:'qa-tile-amber',icon:icons.addUser},
  {title:'Students',tab:'classes',tone:'qa-tile-blue',icon:icons.classes},
  {title:'Record Results',tab:'results',tone:'qa-tile-purple',icon:icons.results},
  {title:'Send Notice',tab:'messages',tone:'qa-tile-mint',icon:icons.messages}
 ];

 $('overviewActions').innerHTML=actions.map(a=>{
  const attr=a.action?'data-open-action="'+esc(a.action)+'"':'data-open-tab="'+esc(a.tab)+'"';
  return '<button type="button" class="quick-action-card" '+attr+'><span class="quick-action-tile '+esc(a.tone)+'" aria-hidden="true">'+a.icon+'</span><span class="quick-action-title">'+esc(a.title)+'</span></button>';
 }).join('');
 $('overviewActions').querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
 $('overviewActions').querySelectorAll('[data-open-action="gate_qr"]').forEach(b=>b.addEventListener('click',()=>{
  openQrScannerModal({scope:'gate'}).catch(e=>showToast(e?.message||'Could not open gate QR scanner.',{type:'error',title:'Gate QR scanner'}));
 }));

 const shortcutHost=$('dashboardShortcutActions');
 if(shortcutHost){
  shortcutHost.innerHTML=renderDashboardShortcutBarHtml(profile?.role);
 }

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

 const roleHost=$('overviewRoleWorkspace');
 if(roleHost){
  const roleKey=String(profile?.role||'staff').toLowerCase();
  if(roleKey==='teacher'){
   const td=buildTeacherDailyWorkspace({
    userId:user?.id||'',
    teacherName:profile?.full_name||'',
    classes,
    students,
    sessions:effectiveSessions,
    results:overviewState.results||[],
    timetables:overviewState.timetables||[],
    homework:overviewState.homework||[],
    homeworkSubmissions:overviewState.homeworkSubmissions||[],
    subjectAssignments:overviewState.subjectAssignments||[],
    announcements:overviewState.announcements||[]
   });
   roleHost.innerHTML=renderRoleWorkspacePanelHtml({role:'teacher',teacherData:td});
  }else{
   const ad=buildAdminOperationalOverview({
    role:roleKey,
    classes,
    students,
    sessions:effectiveSessions,
    records:overviewState.records||[],
    feeSummary:isAdmin?kpiFeeSummary:null,
    pendingFeeProofs:isAdmin?(overviewState.feeProofs||[]):[],
    announcements:overviewState.announcements||[],
    meetings:overviewState.meetings||staffMeetings||[]
   });
   roleHost.innerHTML=renderRoleWorkspacePanelHtml({role:roleKey,adminData:ad,formatMoney:money});
  }
  roleHost.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
 }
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
function financeMsg(t,type=''){
 const el=$('financeNotice');
 if(el){el.textContent=t||'';el.className='message'+(type?' '+type:'');el.classList.toggle('hidden',!t);}
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Finance error':'Finance ledger',key:'finance-notice'});
 }
}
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
 const canFees=canManageStaffFees();
 document.querySelector('[data-tab="fees"]')?.classList.toggle('hidden',!canFees);
 $('bulkFeeDetails')?.classList.toggle('hidden',!canFees);
 $('staffFinanceSettingsSection')?.classList.toggle('hidden',!canFees);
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
let latestFinanceFeeRecords=[];
let latestFinanceFeePayments=[];
let latestFilteredFinancePayments=[];
let latestFilteredSchoolFeePayments=[];
function getExportSchoolName(){
 return (profile?.schools?.name||(typeof schoolDisplayName==='string'&&schoolDisplayName)||'SchoolFlow').trim();
}
function buildPaymentFilterSubtitle({status='all',term='all',dateFrom='',dateTo=''}={}){
 const parts=[];
 const statusLabels={posted:'Posted',reversed:'Reversed',paid:'Paid in full',part_payment:'Part payment'};
 if(status&&status!=='all')parts.push(statusLabels[status]||status);
 if(term&&term!=='all')parts.push(term);
 if(dateFrom&&dateTo)parts.push(dateFrom+' to '+dateTo);
 else if(dateFrom)parts.push('From '+dateFrom);
 else if(dateTo)parts.push('Up to '+dateTo);
 return parts.join(' · ');
}
function populateTermSelect(selectEl,recordsList=[],paymentsList=[]){
 if(!selectEl)return;
 const prev=selectEl.value||'all';
 const terms=extractDistinctTerms(recordsList,paymentsList);
 selectEl.innerHTML='<option value="all">All terms</option>'+terms.map(t=>'<option value="'+esc(t)+'">'+esc(t)+'</option>').join('');
 selectEl.value=(prev==='all'||terms.includes(prev))?prev:'all';
}
function setPresetGroupActive(selector,activeKey){
 document.querySelectorAll(selector).forEach(btn=>{
  const key=btn.dataset.finPayPreset||btn.dataset.feePayPreset||'';
  const active=Boolean(activeKey)&&key===activeKey;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });
}
function triggerSinglePaymentReceiptPdf({payment,feeRecord=null,notify=financeMsg}={}){
 if(!payment){
  notify('Could not find that fee payment receipt.','error');
  return;
 }
 const studentId=payment.student_id||feeRecord?.student_id||null;
 const student=studentId?students.find(s=>s.id===studentId):null;
 const classId=student?.class_id||feeRecord?.class_id||null;
 const classObj=classId?classes.find(c=>c.id===classId):null;
 const tpl=typeof loadReportTemplate==='function'?loadReportTemplate():{primaryColor:'#0f172a',logoDataUrl:'',address:''};
 const model=buildFeePaymentReceiptModel({
  payment,
  feeRecord,
  student,
  classObj,
  schoolName:getExportSchoolName(),
  schoolAddress:tpl?.address||'',
  currencyCode:financeCurrency||'NGN',
 });
 downloadFeePaymentReceiptPdf(model,{
  logoDataUrl:tpl?.logoDataUrl||'',
  brandColor:tpl?.primaryColor||'#0f172a',
 });
 notify('PDF fee receipt '+model.receiptNo+' downloaded.','success');
}
function triggerFeePaymentsExport({format='csv',payments=[],records=[],title='School Fee Payments Ledger',filenamePrefix='schoolflow-fee-payments',filterNote='',notify=financeMsg}={}){
 const list=Array.isArray(payments)?payments:[];
 if(!list.length){
  notify('No matching fee payment receipts available to export.','error');
  return;
 }
 const {rows,summary}=normalizeFeePaymentExportRows({
  payments:list,
  feeRecords:records,
  students,
  classes,
  currencyCode:financeCurrency||'NGN',
 });
 const stamp=today();
 if(format==='pdf'){
  const baseSub=`${summary.totalCount} ${summary.totalCount===1?'receipt':'receipts'} · ${financeCurrency||'NGN'}`;
  downloadFeePaymentsPdf({
   filename:`${filenamePrefix}-${stamp}.pdf`,
   schoolName:getExportSchoolName(),
   reportTitle:title,
   subtitle:filterNote?`${baseSub} · ${filterNote}`:baseSub,
   currencyCode:financeCurrency||'NGN',
   rows,
   summary,
  });
  notify('Fee payments PDF exported.','success');
  return;
 }
 const csv=buildFeePaymentsCsv({rows,currencyCode:financeCurrency||'NGN'});
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download=`${filenamePrefix}-${stamp}.csv`;
 a.click();
 URL.revokeObjectURL(url);
 notify('Fee payments CSV exported.','success');
}
function renderFinanceCollectionVisuals({records=[],payments=[]}={}){
 const canViewFees=financeCan('finance.fees.view');
 const stats=canViewFees
  ?computeFeeCollectionStats({feeRecords:records,payments,students,classes})
  :null;
 const props={
  stats,
  currencySymbol:financeSymbol||'₦',
  canExport:Boolean(canViewFees&&payments.length),
  onExportCsv:()=>triggerFeePaymentsExport({
   format:'csv',
   payments:latestFinanceFeePayments.length?latestFinanceFeePayments:payments,
   records:latestFinanceFeeRecords.length?latestFinanceFeeRecords:records,
   title:'School Fee Payments Ledger',
   filenamePrefix:'schoolflow-fee-payments',
   notify:financeMsg,
  }),
  onExportPdf:()=>triggerFeePaymentsExport({
   format:'pdf',
   payments:latestFinanceFeePayments.length?latestFinanceFeePayments:payments,
   records:latestFinanceFeeRecords.length?latestFinanceFeeRecords:records,
   title:'School Fee Payments Ledger',
   filenamePrefix:'schoolflow-fee-payments',
   notify:financeMsg,
  }),
 };
 const overviewMount=$('financeCollectionChartRoot');
 if(overviewMount){
  if(canViewFees)mountFinanceCollectionChart(overviewMount,props);
  else overviewMount.innerHTML='';
 }
 const feesMount=$('financeFeesChartRoot');
 if(feesMount){
  if(canViewFees)mountFinanceCollectionChart(feesMount,props);
  else feesMount.innerHTML='';
 }
}
async function queryFinanceFeePayments(){
 if(!financeCan('finance.fees.view'))return [];
 try{
  return await financeQuery('school_fee_payments','id,fee_record_id,amount,paid_at,payment_method,reference,note,status,is_reversed,reversal_reason','finance.fees.view','paid_at');
 }catch{
  return await financeQuery('school_fee_payments','id,fee_record_id,amount,paid_at,payment_method,reference,note,status','finance.fees.view','paid_at');
 }
}
async function loadFinanceOverview(){
 const [fee,income,expense,salary]=await Promise.all([
 queryFinanceFeePayments(),
 financeQuery('school_income_records','id,amount,received_at,description,category,status','finance.income.view','received_at'),
 financeQuery('school_expenses','id,amount,expense_date,description,category,status','finance.expenses.view','expense_date'),
 financeQuery('school_salary_payments','id,amount,paid_at,status','finance.payroll.view','paid_at')
 ]);
 const isPosted=x=>!x.is_reversed&&((x.status||'posted')==='posted');
 const sum=(a,k='amount')=>a.filter(isPosted).reduce((s,x)=>s+Number(x[k]||0),0);
 $('financeKpis').innerHTML=[['Collections',sum(fee)],['Other income',sum(income)],['Expenses',expense.filter(x=>['approved','paid'].includes(x.status)).reduce((s,x)=>s+Number(x.amount||0),0)],['Payroll paid',sum(salary)]].map(x=>'<div class="report-kpi">'+esc(x[0])+'<strong>'+esc(money(x[1]))+'</strong></div>').join('');
 let overviewFeeRecords=[];
 $('openOverviewDiscountModalBtn')?.classList.toggle('hidden',!financeCan('finance.fees.record'));
 if(financeCan('finance.fees.view')){const {data,error}=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,note').eq('school_id',profile.school_id).limit(500);if(error)throw error;overviewFeeRecords=data||[];const due=overviewFeeRecords.reduce((s,x)=>s+Math.max(0,Number(x.amount_due||0)-Number(x.amount_paid||0)),0);$('financeOutstanding').textContent=money(due)+' outstanding across '+overviewFeeRecords.length+' fee records'}else $('financeOutstanding').textContent='You do not have permission to view fee balances.';
 latestFinanceFeeRecords=overviewFeeRecords;
 latestFinanceFeePayments=fee;
 renderFinanceCollectionVisuals({records:overviewFeeRecords,payments:fee});
 const recent=[...fee.filter(isPosted).map(x=>({date:x.paid_at,label:'Fee payment',amount:x.amount})),...income.filter(x=>x.status==='posted').map(x=>({date:x.received_at,label:x.description||x.category,amount:x.amount})),...expense.filter(x=>x.status!=='void').map(x=>({date:x.expense_date,label:x.description||x.category,amount:-Number(x.amount)}))].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8);
 $('financeRecent').innerHTML=recent.map(x=>'<div class="item"><div><strong>'+esc(x.label)+'</strong><br><small>'+esc(new Date(x.date).toLocaleDateString('en-GB'))+'</small></div><strong>'+esc(money(x.amount))+'</strong></div>').join('')||'<p class="muted">No finance transactions recorded yet.</p>';
 const totalIn=sum(fee)+sum(income);
 const paidExp=expense.filter(x=>x.status==='paid').reduce((s,x)=>s+Number(x.amount||0),0);
 const totalOut=paidExp+sum(salary);
 const pendingExp=expense.filter(x=>x.status==='submitted');
 analyticsCentre.renderModuleStrips('finance',{totalIn,totalOut,pendingExpCount:pendingExp.length,pendingExpVal:pendingExp.reduce((s,x)=>s+Number(x.amount||0),0)});
}
async function loadFinanceFees(){
 const canRecordFees=financeCan('finance.fees.record');
 $('financeFeeForm').classList.toggle('hidden',!canRecordFees);
 $('openDiscountModalBtn')?.classList.toggle('hidden',!canRecordFees);
 if(!financeCan('finance.fees.view')){$('financeFeeRows').textContent='You do not have permission to view fee balances.';$('financeFeePayments').textContent='';renderFinanceCollectionVisuals({records:[],payments:[]});return}
 const {data:records,error}=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,note').eq('school_id',profile.school_id).order('academic_year',{ascending:false}).limit(500);if(error)throw error;
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 $('financeFeeStudent').innerHTML='<option value="">Choose a student fee record</option>'+records.map(r=>'<option value="'+esc(r.id)+'">'+esc(names.get(r.student_id)||'Student')+' · '+esc(r.academic_year)+' · '+esc(r.term)+' · balance '+esc(money(Math.max(0,Number(r.amount_due)-Number(r.amount_paid))))+'</option>').join('');
 $('financeFeeRows').innerHTML=records.length?'<table class="report-table"><thead><tr><th>Student</th><th>Year / term</th><th class="sf-num">Due</th><th class="sf-num">Paid</th><th class="sf-num">Balance</th>'+(canRecordFees?'<th>Action</th>':'')+'</tr></thead><tbody>'+records.map(r=>{
  const bal=Math.max(0,Number(r.amount_due||0)-Number(r.amount_paid||0));
  const actionCell=canRecordFees
   ?('<td>'+(bal>0?'<button type="button" class="secondary btn-sm" data-open-discount="'+esc(r.id)+'">Waiver / discount</button>':'<span class="muted">Settled</span>')+'</td>')
   :'';
  return '<tr><td><strong>'+esc(names.get(r.student_id)||'Student')+'</strong>'+(r.note?'<br><small class="muted">'+esc(String(r.note).slice(0,90))+'</small>':'')+'</td><td>'+esc(r.academic_year)+' · '+esc(r.term)+'</td><td class="sf-num">'+esc(money(r.amount_due))+'</td><td class="sf-num">'+esc(money(r.amount_paid))+'</td><td class="sf-num">'+esc(money(bal))+'</td>'+actionCell+'</tr>';
 }).join('')+'</tbody></table>':'<p class="muted">No fee records have been created yet. Add fee obligations in School fees first.</p>';
 const pays=await queryFinanceFeePayments();
 latestFinanceFeeRecords=records||[];
 latestFinanceFeePayments=pays||[];
 renderFinanceCollectionVisuals({records:latestFinanceFeeRecords,payments:latestFinanceFeePayments});
 populateTermSelect($('finPayFilterTerm'),latestFinanceFeeRecords,latestFinanceFeePayments);
 renderFinanceFeePaymentsTable();
 $('financeFeeForm').classList.toggle('hidden',!canRecordFees);
 loadFinanceReconciliation().catch(()=>{});
}
function getFinancePaymentsFilterState(){
 return {
  status:$('finPayFilterStatus')?.value||'all',
  term:$('finPayFilterTerm')?.value||'all',
  dateFrom:$('finPayDateFrom')?.value||'',
  dateTo:$('finPayDateTo')?.value||'',
 };
}
function resetFinancePaymentFilters(){
 if($('finPayFilterStatus'))$('finPayFilterStatus').value='all';
 if($('finPayFilterTerm'))$('finPayFilterTerm').value='all';
 if($('finPayDateFrom'))$('finPayDateFrom').value='';
 if($('finPayDateTo'))$('finPayDateTo').value='';
 setPresetGroupActive('[data-fin-pay-preset]','all');
 renderFinanceFeePaymentsTable();
}
function renderFinanceFeePaymentsTable(){
 const box=$('financeFeePayments');
 if(!box)return;
 const summaryEl=$('finPayFilterSummary');
 const resetBtn=$('finPayFilterResetBtn');
 const state=getFinancePaymentsFilterState();
 const result=filterFeePayments({
  payments:latestFinanceFeePayments,
  feeRecords:latestFinanceFeeRecords,
  students,
  ...state,
 });
 latestFilteredFinancePayments=result.items;
 if(resetBtn)resetBtn.classList.toggle('hidden',result.activeCount===0);
 if(summaryEl){
  summaryEl.classList.toggle('is-error',result.invalidDateRange);
  if(result.invalidDateRange){
   summaryEl.textContent='From date must be on or before To date.';
  }else if(result.activeCount>0){
   summaryEl.textContent='Showing '+result.summary.totalCount+' of '+result.totalCount+' receipts · Net collected '+money(result.summary.netCollected);
  }else{
   summaryEl.textContent=result.totalCount+(result.totalCount===1?' receipt':' receipts')+' · Net collected '+money(result.summary.netCollected);
  }
 }
 if(!latestFinanceFeePayments.length){
  box.innerHTML='<p class="muted">No fee receipts recorded yet.</p>';
  return;
 }
 if(result.invalidDateRange){
  box.innerHTML='<div class="sf-pay-empty-filter"><p>Start date cannot be after end date. Adjust the date range or reset filters to view receipts.</p><button type="button" class="secondary btn-sm" data-reset-fin-pay-filters>Reset filters</button></div>';
  return;
 }
 if(!result.items.length){
  box.innerHTML='<div class="sf-pay-empty-filter"><p>No fee receipts match the selected status, term, or date range.</p><button type="button" class="secondary btn-sm" data-reset-fin-pay-filters>Reset filters</button></div>';
  return;
 }
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 const byId=new Map(latestFinanceFeeRecords.map(r=>[r.id,r]));
 box.innerHTML='<table class="report-table"><thead><tr><th>Date</th><th>Student</th><th>Year / term</th><th class="sf-num">Amount</th><th>Method</th><th>Reference</th><th>Status</th><th>Receipt</th></tr></thead><tbody>'+result.items.map(p=>{
  const fee=byId.get(p.fee_record_id)||{};
  const reversed=isPaymentReversed(p);
  const dt=p.paid_at?new Date(p.paid_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—';
  const termLabel=[fee.academic_year||p.academic_year||'',fee.term||p.term||''].filter(Boolean).join(' · ')||'—';
  const statusText=reversed?'Reversed':'Posted';
  return '<tr><td class="sf-num">'+esc(dt)+'</td><td>'+esc(names.get(fee.student_id)||p.student_name||'Student')+'</td><td>'+esc(termLabel)+'</td><td class="sf-num">'+esc(money(p.amount))+'</td><td>'+esc(String(p.payment_method||'other').replaceAll('_',' '))+'</td><td>'+esc(p.reference||'—')+'</td><td>'+esc(statusText)+'</td><td><div class="sf-row-actions"><button type="button" class="secondary btn-sm" data-download-finance-receipt-pdf="'+esc(p.id)+'">Download PDF</button></div></td></tr>';
 }).join('')+'</tbody></table>';
}
let latestReconciliationData=null;
async function loadFinanceReconciliation(){
 const panel=$('financeReconciliationPanel');
 if(!panel||!profile)return;
 const canView=['admin','head_teacher'].includes(profile.role);
 panel.classList.toggle('hidden',!canView);
 if(!canView)return;
 const kpiEl=$('reconKpis'),methodEl=$('reconMethodBreakdown'),tableEl=$('reconPaymentsTable');
 try{
  const json=await academicsApiFetch('/api/finance/reconciliation');
  latestReconciliationData=json;
  const s=json.summary||{};
  if(kpiEl){
   kpiEl.innerHTML=[
    ['Total billed',money(s.totalBilled||0)],
    ['Net collected',money(s.netCollected||0)],
    ['Reversed',money(s.totalReversed||0)],
    ['Outstanding',money(s.outstandingBalance||0)],
    ['Collection rate',String(s.collectionRatePct||0)+'%'],
    ['Pending proofs',String(s.proofsSummary?.pending||0)],
   ].map(([k,v])=>'<div class="report-kpi">'+esc(k)+'<strong class="sf-num">'+esc(v)+'</strong></div>').join('');
  }
  if(methodEl){
   const methods=Object.entries(s.byMethod||{}).filter(([,v])=>v.count>0||v.amount>0);
   methodEl.innerHTML=methods.length
    ?'<table class="report-table"><thead><tr><th>Payment channel</th><th class="sf-num">Receipts</th><th class="sf-num">Net amount</th></tr></thead><tbody>'+methods.map(([m,v])=>'<tr><td>'+esc(m.replaceAll('_',' '))+'</td><td class="sf-num">'+v.count+'</td><td class="sf-num">'+esc(money(v.amount))+'</td></tr>').join('')+'</tbody></table>'
    :'<p class="muted" style="margin:0;font-size:13px">No posted fee receipts recorded by payment channel yet.</p>';
  }
  if(tableEl){
   const payments=Array.isArray(json.payments)?json.payments:[];
   const canReverse=Boolean(json.canReverse&&profile.role==='admin');
   tableEl.innerHTML=payments.length
    ?'<table class="report-table"><thead><tr><th>Date</th><th>Student</th><th>Method</th><th class="sf-num">Amount</th><th>Status &amp; Audit</th><th>Action</th></tr></thead><tbody>'+payments.map(p=>{
     const dt=p.paid_at?new Date(p.paid_at).toLocaleDateString('en-GB'):'—';
     const statusText=p.is_reversed
      ?('<span class="status" style="border-color:#fca5a5;color:#b91c1c">Reversed</span>'+(p.reversal_reason?'<br><small class="muted">'+esc(p.reversal_reason)+'</small>':''))
      :'<span class="status">Posted</span>';
     const pdfBtn='<button type="button" class="secondary btn-sm" data-download-recon-receipt-pdf="'+esc(p.id)+'">PDF receipt</button>';
     const revBtn=canReverse&&!p.is_reversed
      ?'<button type="button" class="sf-btn-danger-ghost btn-sm" data-reverse-payment="'+esc(p.id)+'" data-reverse-student="'+esc(p.student_name||'Student')+'" data-reverse-amount="'+esc(money(p.amount))+'">Reverse</button>'
      :'';
     return '<tr><td>'+esc(dt)+'</td><td><strong>'+esc(p.student_name||'Student')+'</strong>'+(p.class_name?'<br><small class="muted">'+esc(p.class_name)+'</small>':'')+'</td><td>'+esc(String(p.payment_method||'other').replaceAll('_',' '))+(p.reference?'<br><small class="muted">'+esc(p.reference)+'</small>':'')+'</td><td class="sf-num">'+esc(money(p.amount))+'</td><td>'+statusText+'</td><td><div class="sf-row-actions">'+pdfBtn+revBtn+'</div></td></tr>';
    }).join('')+'</tbody></table>'
    :'<p class="muted">No posted fee payments to reconcile yet.</p>';
  }
 }catch(err){
  if(tableEl)tableEl.innerHTML='<p class="muted">'+esc(err.message||'Could not load reconciliation ledger.')+'</p>';
 }
}
$('refreshReconciliationBtn')?.addEventListener('click',()=>loadFinanceReconciliation().catch(e=>financeMsg(e.message,'error')));
$('exportReconciliationCsvBtn')?.addEventListener('click',()=>{
 triggerFeePaymentsExport({
  format:'csv',
  payments:latestReconciliationData?.payments||[],
  records:latestFinanceFeeRecords,
  title:'Financial Reconciliation Ledger',
  filenamePrefix:'schoolflow-finance-reconciliation',
  notify:financeMsg,
 });
});
$('exportReconciliationPdfBtn')?.addEventListener('click',()=>{
 triggerFeePaymentsExport({
  format:'pdf',
  payments:latestReconciliationData?.payments||[],
  records:latestFinanceFeeRecords,
  title:'Financial Reconciliation Ledger',
  filenamePrefix:'schoolflow-finance-reconciliation',
  notify:financeMsg,
 });
});
$('exportFinanceFeePaymentsCsvBtn')?.addEventListener('click',()=>{
 const filterState=getFinancePaymentsFilterState();
 const activeRows=filterFeePayments({payments:latestFinanceFeePayments,feeRecords:latestFinanceFeeRecords,students,...filterState});
 triggerFeePaymentsExport({
  format:'csv',
  payments:activeRows.items,
  records:latestFinanceFeeRecords,
  title:'School Fee Payments Ledger',
  filenamePrefix:'schoolflow-fee-payments',
  filterNote:buildPaymentFilterSubtitle(filterState),
  notify:financeMsg,
 });
});
$('exportFinanceFeePaymentsPdfBtn')?.addEventListener('click',()=>{
 const filterState=getFinancePaymentsFilterState();
 const activeRows=filterFeePayments({payments:latestFinanceFeePayments,feeRecords:latestFinanceFeeRecords,students,...filterState});
 triggerFeePaymentsExport({
  format:'pdf',
  payments:activeRows.items,
  records:latestFinanceFeeRecords,
  title:'School Fee Payments Ledger',
  filenamePrefix:'schoolflow-fee-payments',
  filterNote:buildPaymentFilterSubtitle(filterState),
  notify:financeMsg,
 });
});
$('exportFeePaymentsCsvBtn')?.addEventListener('click',()=>{
 const filterState=getSchoolFeePaymentsFilterState();
 const activeRows=filterFeePayments({payments:feePayments,feeRecords,students,...filterState});
 triggerFeePaymentsExport({
  format:'csv',
  payments:activeRows.items,
  records:feeRecords,
  title:'School Fee Payment Receipts',
  filenamePrefix:'schoolflow-fee-payments',
  filterNote:buildPaymentFilterSubtitle(filterState),
  notify:msg,
 });
});
$('exportFeePaymentsPdfBtn')?.addEventListener('click',()=>{
 const filterState=getSchoolFeePaymentsFilterState();
 const activeRows=filterFeePayments({payments:feePayments,feeRecords,students,...filterState});
 triggerFeePaymentsExport({
  format:'pdf',
  payments:activeRows.items,
  records:feeRecords,
  title:'School Fee Payment Receipts',
  filenamePrefix:'schoolflow-fee-payments',
  filterNote:buildPaymentFilterSubtitle(filterState),
  notify:msg,
 });
});
['finPayFilterStatus','finPayFilterTerm'].forEach(id=>{
 $(id)?.addEventListener('change',renderFinanceFeePaymentsTable);
});
['finPayDateFrom','finPayDateTo'].forEach(id=>{
 $(id)?.addEventListener('change',()=>{
  const hasAny=Boolean($('finPayDateFrom')?.value||$('finPayDateTo')?.value);
  setPresetGroupActive('[data-fin-pay-preset]',hasAny?'':'all');
  renderFinanceFeePaymentsTable();
 });
});
document.querySelectorAll('[data-fin-pay-preset]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const preset=btn.dataset.finPayPreset||'all';
  const {dateFrom,dateTo}=computeDateRangePreset(preset);
  if($('finPayDateFrom'))$('finPayDateFrom').value=dateFrom;
  if($('finPayDateTo'))$('finPayDateTo').value=dateTo;
  setPresetGroupActive('[data-fin-pay-preset]',preset);
  renderFinanceFeePaymentsTable();
 });
});
$('finPayFilterResetBtn')?.addEventListener('click',resetFinancePaymentFilters);
$('financeFeePayments')?.addEventListener('click',e=>{
 if(e.target.closest('[data-reset-fin-pay-filters]')){resetFinancePaymentFilters();return}
 const pdfBtn=e.target.closest('button[data-download-finance-receipt-pdf]');
 if(!pdfBtn)return;
 const pay=latestFinanceFeePayments.find(p=>String(p.id)===String(pdfBtn.dataset.downloadFinanceReceiptPdf));
 const rec=pay?latestFinanceFeeRecords.find(r=>String(r.id)===String(pay.fee_record_id)):null;
 triggerSinglePaymentReceiptPdf({payment:pay,feeRecord:rec,notify:financeMsg});
});
$('reconPaymentsTable')?.addEventListener('click',async e=>{
 const pdfBtn=e.target.closest('button[data-download-recon-receipt-pdf]');
 if(pdfBtn){
  const list=Array.isArray(latestReconciliationData?.payments)?latestReconciliationData.payments:[];
  const pay=list.find(p=>String(p.id)===String(pdfBtn.dataset.downloadReconReceiptPdf));
  const rec=pay?latestFinanceFeeRecords.find(r=>String(r.id)===String(pay.fee_record_id)):null;
  triggerSinglePaymentReceiptPdf({payment:pay,feeRecord:rec,notify:financeMsg});
  return;
 }
 const btn=e.target.closest('button[data-reverse-payment]');
 if(!btn)return;
 if(profile?.role!=='admin'){financeMsg('Only a School Administrator can reverse posted payments.','error');return}
 const paymentId=btn.dataset.reversePayment;
 const studentName=btn.dataset.reverseStudent||'Student';
 const amountLabel=btn.dataset.reverseAmount||'';
 const reason=await openPromptModal({
  title:'Reverse posted payment?',
  subtitle:`Reversing ${amountLabel} for ${studentName} deducts this payment from the fee record and records an immutable audit trail.`,
  label:'Mandatory audit reason (min 10 characters)',
  placeholder:'e.g. Duplicate bank transfer entry posted twice on 12 Oct',
  required:true,
  minLength:10,
  maxLength:300,
  submitLabel:'Reverse payment',
  danger:true
 });
 if(!reason)return;
 btn.disabled=true;
 try{
  const json=await academicsApiFetch('/api/finance/reconciliation',{
   method:'POST',
   body:{action:'reverse_payment',paymentId,reason}
  });
  financeMsg(json.notice||'Payment reversed and audit reason recorded.','success');
  analyticsCentre.invalidate(['finance','fees']);
  await Promise.allSettled([loadFinanceReconciliation(),loadFinanceFees(),loadFeeRecords(),loadOverviewAnalytics()]);
 }catch(err){
  financeMsg(err.message||'Could not reverse payment.','error');
  btn.disabled=false;
 }
});
$('financeFeeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const amount=Number($('financeFeeAmount').value);const {error}=await db.rpc('schoolflow_record_fee_payment',{p_fee_record_id:$('financeFeeStudent').value,p_amount:amount,p_payment_method:$('financeFeeMethod').value,p_reference:$('financeFeeReference').value.trim()||null,p_note:$('financeFeeNote').value.trim()||null});if(error)throw error;e.currentTarget.reset();financeMsg('Fee payment saved. A receipt entry has been added to the ledger.','success');analyticsCentre.invalidate(['finance','fees']);await loadFinanceFees();if(profile?.role==='admin')loadFeeRecords().catch(()=>{});loadOverviewAnalytics().catch(()=>{})}catch(err){financeMsg(err.message||'Could not record fee payment.','error')}finally{b.disabled=false}});
$('financeRefreshFees').addEventListener('click',()=>loadFinanceFees().catch(e=>financeMsg(e.message,'error')));

// ── Fee Waivers & Scholarships Discount Management Modal ─────────────────────
let latestFeeDiscounts=[];
function setDiscountModalStatus(text,type='info'){
 const box=$('discountModalStatus');
 if(!box)return;
 if(!text){box.textContent='';box.className='message hidden';return}
 box.textContent=text;
 box.className='message '+(type||'info');
}
function setDiscountCalcMode(mode){
 const normalized=mode==='percent'?'percent':'fixed';
 const hidden=$('discountCalcMode');
 if(hidden)hidden.value=normalized;
 document.querySelectorAll('[data-discount-mode]').forEach(btn=>{
  const active=btn.dataset.discountMode===normalized;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });
 const label=$('discountValueLabel');
 const input=$('discountValue');
 if(label){
  label.textContent=normalized==='percent'
   ?'Discount percentage (%) *'
   :'Discount amount ('+(financeSymbol||'₦')+') *';
 }
 if(input){
  input.placeholder=normalized==='percent'?'e.g. 25':'e.g. 25000';
  if(normalized==='percent')input.setAttribute('max','100');
  else input.removeAttribute('max');
 }
}
function getSelectedDiscountFeeRecord(){
 const id=$('discountFeeRecordSelect')?.value||'';
 if(!id)return null;
 return latestFinanceFeeRecords.find(r=>String(r.id)===String(id))||null;
}
function populateDiscountFeeRecordSelect(preferredId=''){
 const select=$('discountFeeRecordSelect');
 if(!select)return;
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 const classMap=new Map(classes.map(c=>[c.id,c.name]));
 const studentClass=new Map(students.map(s=>[s.id,classMap.get(s.class_id)||'']));
 const sorted=[...latestFinanceFeeRecords].sort((a,b)=>{
  const balA=Math.max(0,Number(a.amount_due||0)-Number(a.amount_paid||0));
  const balB=Math.max(0,Number(b.amount_due||0)-Number(b.amount_paid||0));
  if((balA>0)!==(balB>0))return balA>0?-1:1;
  return String(names.get(a.student_id)||'').localeCompare(String(names.get(b.student_id)||''));
 });
 select.innerHTML='<option value="">Choose a student fee record</option>'+sorted.map(r=>{
  const bal=Math.max(0,Number(r.amount_due||0)-Number(r.amount_paid||0));
  const studentLabel=names.get(r.student_id)||'Student';
  const cls=studentClass.get(r.student_id);
  const statusTag=bal>0?'Balance '+money(bal):'Settled';
  return '<option value="'+esc(r.id)+'">'+esc(studentLabel+(cls?' ('+cls+')':'')+' · '+r.academic_year+' '+r.term+' · '+statusTag)+'</option>';
 }).join('');
 if(preferredId&&sorted.some(r=>String(r.id)===String(preferredId))){
  select.value=String(preferredId);
 }else{
  const firstOpen=sorted.find(r=>Math.max(0,Number(r.amount_due||0)-Number(r.amount_paid||0))>0);
  if(firstOpen)select.value=String(firstOpen.id);
 }
}
function updateDiscountPreview(){
 const previewBox=$('discountPreviewBox');
 const submitBtn=$('submitFeeDiscountBtn');
 if(!previewBox)return;
 const rec=getSelectedDiscountFeeRecord();
 if(!rec){
  previewBox.className='sf-discount-preview';
  previewBox.innerHTML='<p class="muted" style="margin:0;font-size:13px">Select a student fee record and enter an amount or percentage to preview the adjusted balance.</p>';
  if(submitBtn)submitBtn.disabled=true;
  return;
 }
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 const studentName=names.get(rec.student_id)||'Student';
 const amountDue=Number(rec.amount_due||0);
 const amountPaid=Number(rec.amount_paid||0);
 const currentBalance=Math.max(0,amountDue-amountPaid);
 const calcMode=$('discountCalcMode')?.value||'fixed';
 const discountType=$('discountType')?.value||'scholarship';
 const rawVal=String($('discountValue')?.value??'').trim();

 if(!rawVal){
  previewBox.className='sf-discount-preview';
  previewBox.innerHTML=
   '<div class="sf-discount-preview-head"><strong>'+esc(studentName)+'</strong><span>'+esc(rec.academic_year+' · '+rec.term)+'</span></div>'+
   '<div class="sf-discount-preview-grid">'+
   '<div class="sf-discount-preview-cell"><span>Current billed</span><strong>'+esc(money(amountDue))+'</strong></div>'+
   '<div class="sf-discount-preview-cell"><span>Already paid</span><strong>'+esc(money(amountPaid))+'</strong></div>'+
   '<div class="sf-discount-preview-cell is-balance"><span>Current balance</span><strong>'+esc(money(currentBalance))+'</strong></div>'+
   '</div>'+
   (currentBalance<=0?'<p class="sf-discount-preview-error">This fee record is already fully settled.</p>':'');
  if(submitBtn)submitBtn.disabled=currentBalance<=0;
  return;
 }

 const calc=calculateFeeDiscount({
  amountDue,
  amountPaid,
  calcMode,
  discountValue:Number(rawVal),
  discountType,
  reason:'Preview calculation',
 });
 if(!calc.ok){
  previewBox.className='sf-discount-preview is-warning';
  previewBox.innerHTML=
   '<div class="sf-discount-preview-head"><strong>'+esc(studentName)+'</strong><span>'+esc(rec.academic_year+' · '+rec.term)+'</span></div>'+
   '<div class="sf-discount-preview-grid">'+
   '<div class="sf-discount-preview-cell"><span>Current billed</span><strong>'+esc(money(amountDue))+'</strong></div>'+
   '<div class="sf-discount-preview-cell"><span>Already paid</span><strong>'+esc(money(amountPaid))+'</strong></div>'+
   '<div class="sf-discount-preview-cell"><span>Current balance</span><strong>'+esc(money(currentBalance))+'</strong></div>'+
   '</div>'+
   '<p class="sf-discount-preview-error">'+esc(calc.error)+'</p>';
  if(submitBtn)submitBtn.disabled=true;
  return;
 }

 const p=calc.preview;
 const pctNote=p.calcMode==='percent'?' ('+p.discountValue+'% of balance)':'';
 previewBox.className='sf-discount-preview is-valid';
 previewBox.innerHTML=
  '<div class="sf-discount-preview-head"><strong>'+esc(studentName)+' · '+esc(p.discountLabel)+'</strong><span>'+esc(rec.academic_year+' · '+rec.term)+'</span></div>'+
  '<div class="sf-discount-preview-grid">'+
  '<div class="sf-discount-preview-cell"><span>Current billed</span><strong>'+esc(money(p.previousAmountDue))+'</strong></div>'+
  '<div class="sf-discount-preview-cell"><span>Already paid</span><strong>'+esc(money(p.amountPaid))+'</strong></div>'+
  '<div class="sf-discount-preview-cell"><span>Current balance</span><strong>'+esc(money(p.currentBalance))+'</strong></div>'+
  '<div class="sf-discount-preview-cell is-deduction"><span>Waiver deduction'+esc(pctNote)+'</span><strong>−'+esc(money(p.discountAmount))+'</strong></div>'+
  '<div class="sf-discount-preview-cell"><span>New fee due</span><strong>'+esc(money(p.newAmountDue))+'</strong></div>'+
  '<div class="sf-discount-preview-cell is-balance"><span>New balance</span><strong>'+esc(p.newBalance<=0?money(0)+' (Settled)':money(p.newBalance))+'</strong></div>'+
  '</div>';
 if(submitBtn)submitBtn.disabled=false;
}
function renderDiscountHistory(rows=[]){
 const list=$('discountHistoryList');
 const scope=$('discountHistoryScope');
 if(!list)return;
 const selectedId=$('discountFeeRecordSelect')?.value||'';
 const names=new Map(students.map(s=>[s.id,s.full_name]));
 const matching=selectedId?rows.filter(r=>String(r.fee_record_id)===String(selectedId)):[];
 const shown=matching.length?matching:rows.slice(0,12);
 if(scope){
  scope.textContent=matching.length
   ?'Showing '+matching.length+' adjustment'+(matching.length===1?'':'s')+' for selected student'
   :'Recent school ledger adjustments';
 }
 if(!shown.length){
  list.innerHTML='<p class="muted" style="margin:0;font-size:13px">No fee waivers or scholarships have been applied yet.</p>';
  return;
 }
 list.innerHTML=shown.map(item=>{
  const studentName=names.get(item.student_id)||'Student';
  const label=getDiscountTypeLabel(item.discount_type);
  const dt=item.created_at?new Date(item.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'';
  const amountHtml=item.discount_amount!=null
   ?'<strong>−'+esc(money(item.discount_amount))+'</strong><small>Due: '+esc(money(item.new_amount_due))+'</small>'
   :'<strong>Adjusted</strong><small>Due: '+esc(money(item.new_amount_due))+'</small>';
  return '<div class="sf-discount-history-item"><div class="sf-discount-history-meta"><strong>'+esc(studentName)+' · '+esc(label)+'</strong><small>'+esc(item.reason||'Waiver applied')+(dt?' · '+esc(dt):'')+'</small></div><div class="sf-discount-history-amount">'+amountHtml+'</div></div>';
 }).join('');
}
async function loadFeeDiscountHistory(){
 const list=$('discountHistoryList');
 if(list)list.innerHTML='<p class="muted" style="margin:0;font-size:13px">Loading recent waivers…</p>';
 try{
  const json=await academicsApiFetch('/api/finance/discounts');
  latestFeeDiscounts=Array.isArray(json.discounts)?json.discounts:[];
  renderDiscountHistory(latestFeeDiscounts);
 }catch(err){
  if(list)list.innerHTML='<p class="muted" style="margin:0;font-size:13px">'+esc(err.message||'Could not load waiver history.')+'</p>';
 }
}
async function openFeeDiscountModal(preselectedFeeRecordId=''){
 if(!financeCan('finance.fees.record')){
  financeMsg('Only authorized finance staff can apply fee waivers or scholarships.','error');
  return;
 }
 if(!latestFinanceFeeRecords.length&&profile?.school_id){
  try{
   const {data,error}=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,note').eq('school_id',profile.school_id).order('academic_year',{ascending:false}).limit(500);
   if(!error&&Array.isArray(data))latestFinanceFeeRecords=data;
  }catch{}
 }
 setDiscountModalStatus('');
 if($('discountType'))$('discountType').value='scholarship';
 setDiscountCalcMode('fixed');
 if($('discountValue'))$('discountValue').value='';
 if($('discountReason'))$('discountReason').value='';
 populateDiscountFeeRecordSelect(preselectedFeeRecordId);
 updateDiscountPreview();
 const backdrop=$('feeDiscountBackdrop');
 if(backdrop){
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden','false');
  document.body.classList.add('sf-modal-open');
 }
 loadFeeDiscountHistory();
 if($('discountFeeRecordSelect')?.value){
  $('discountValue')?.focus();
 }else{
  $('discountFeeRecordSelect')?.focus();
 }
}
function closeFeeDiscountModal(){
 const backdrop=$('feeDiscountBackdrop');
 if(!backdrop)return;
 backdrop.classList.add('hidden');
 backdrop.setAttribute('aria-hidden','true');
 if(!document.querySelector('.sf-modal-backdrop:not(.hidden)')){
  document.body.classList.remove('sf-modal-open');
 }
}
$('openDiscountModalBtn')?.addEventListener('click',()=>openFeeDiscountModal());
$('openOverviewDiscountModalBtn')?.addEventListener('click',()=>openFeeDiscountModal());
$('financeFeeRows')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-open-discount]');
 if(!btn)return;
 openFeeDiscountModal(btn.dataset.openDiscount);
});
$('closeFeeDiscountBtn')?.addEventListener('click',closeFeeDiscountModal);
$('cancelFeeDiscountBtn')?.addEventListener('click',closeFeeDiscountModal);
$('feeDiscountBackdrop')?.addEventListener('click',e=>{
 if(e.target===$('feeDiscountBackdrop'))closeFeeDiscountModal();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&$('feeDiscountBackdrop')&&!$('feeDiscountBackdrop').classList.contains('hidden')){
  closeFeeDiscountModal();
 }
});
document.querySelectorAll('[data-discount-mode]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  setDiscountCalcMode(btn.dataset.discountMode);
  updateDiscountPreview();
  $('discountValue')?.focus();
 });
});
document.querySelectorAll('[data-discount-preset]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const pct=btn.dataset.discountPreset;
  setDiscountCalcMode('percent');
  if($('discountValue'))$('discountValue').value=pct;
  if(pct==='100'&&$('discountType')&&$('discountType').value==='scholarship'){
   $('discountType').value='fee_waiver';
  }
  updateDiscountPreview();
  if(!$('discountReason')?.value.trim()){
   $('discountReason')?.focus();
  }
 });
});
$('discountFeeRecordSelect')?.addEventListener('change',()=>{
 updateDiscountPreview();
 renderDiscountHistory(latestFeeDiscounts);
});
$('discountType')?.addEventListener('change',updateDiscountPreview);
$('discountValue')?.addEventListener('input',updateDiscountPreview);
$('discountReason')?.addEventListener('input',()=>setDiscountModalStatus(''));
$('feeDiscountForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 setDiscountModalStatus('');
 const rec=getSelectedDiscountFeeRecord();
 if(!rec){
  setDiscountModalStatus('Select a student fee record first.','error');
  return;
 }
 const discountType=$('discountType')?.value||'scholarship';
 const calcMode=$('discountCalcMode')?.value||'fixed';
 const discountValue=Number($('discountValue')?.value);
 const reason=String($('discountReason')?.value||'').trim();
 if(reason.length<5||reason.length>240){
  setDiscountModalStatus('Enter a clear waiver or scholarship reason (5 to 240 characters).','error');
  $('discountReason')?.focus();
  return;
 }
 const check=calculateFeeDiscount({
  amountDue:rec.amount_due,
  amountPaid:rec.amount_paid,
  calcMode,
  discountValue,
  discountType,
  reason,
 });
 if(!check.ok){
  setDiscountModalStatus(check.error,'error');
  return;
 }
 const submitBtn=$('submitFeeDiscountBtn');
 if(submitBtn){submitBtn.disabled=true;submitBtn.textContent='Applying…'}
 try{
  const json=await academicsApiFetch('/api/finance/discounts',{
   method:'POST',
   body:{
    feeRecordId:rec.id,
    discountType,
    calcMode,
    discountValue,
    reason,
   },
  });
  const appliedAmt=json?.discount?.discount_amount??check.preview.discountAmount;
  const label=getDiscountTypeLabel(discountType);
  closeFeeDiscountModal();
  const successText=label+' of '+money(appliedAmt)+' applied. Student fee balance and collection statistics updated.';
  financeMsg(successText,'success');
  showToast(successText,'success');
  analyticsCentre.invalidate(['finance','fees']);
  const refreshes=[loadFinanceFees(),loadFinanceOverview(),loadFinanceReconciliation(),loadOverviewAnalytics()];
  if(profile?.role==='admin')refreshes.push(loadFeeRecords());
  await Promise.allSettled(refreshes);
 }catch(err){
  setDiscountModalStatus(err.message||'Could not apply fee waiver or scholarship.','error');
 }finally{
  if(submitBtn){submitBtn.disabled=false;submitBtn.textContent='Apply waiver / scholarship'}
 }
});
async function loadFinanceIncome(){
 const rows=await financeQuery('school_income_records','id,category,description,amount,received_at,source,reference,note,status','finance.income.view','received_at');
 $('financeIncomeRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(new Date(r.received_at).toLocaleDateString('en-GB'))+'</td><td>'+esc(r.description)+'</td><td>'+esc(r.category)+'</td><td>'+esc(money(r.amount))+'</td><td>'+esc(r.status)+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No other income entries recorded yet.</p>';
 $('financeIncomeForm').classList.toggle('hidden',!financeCan('finance.income.record'));
}
$('financeIncomeDate').value=today();
$('financeIncomeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_income_records').insert({school_id:profile.school_id,category:$('financeIncomeCategory').value,description:$('financeIncomeDescription').value.trim(),amount:Number($('financeIncomeAmount').value),received_at:new Date($('financeIncomeDate').value+'T12:00:00').toISOString(),source:$('financeIncomeSource').value.trim()||null,reference:$('financeIncomeReference').value.trim()||null,note:$('financeIncomeNote').value.trim()||null,recorded_by:user.id});if(error)throw error;e.currentTarget.reset();$('financeIncomeDate').value=today();financeMsg('Income entry saved.','success');analyticsCentre.invalidate(['finance']);await loadFinanceIncome()}catch(err){financeMsg(err.message||'Could not save income.','error')}finally{b.disabled=false}});
let financeExpenseMap=new Map();
let activeExpenseReceiptRow=null;
function clearFinanceExpenseReceipt(){
 if($('financeExpenseReceipt'))$('financeExpenseReceipt').value='';
 if($('financeExpenseReceiptFile'))$('financeExpenseReceiptFile').value='';
 if($('financeExpenseReceiptPreview'))$('financeExpenseReceiptPreview').src='';
 if($('financeExpenseReceiptMeta'))$('financeExpenseReceiptMeta').textContent='Receipt attached';
 $('financeExpenseReceiptPreviewWrap')?.classList.add('hidden');
}
function openExpenseReceiptModal(row){
 if(!row||!isSafeImageDataUrl(row.receipt_path,250000))return;
 activeExpenseReceiptRow=row;
 if($('expenseReceiptTitle'))$('expenseReceiptTitle').textContent=row.description||'Expense Receipt';
 if($('expenseReceiptSub'))$('expenseReceiptSub').textContent=(row.category||'Expense')+(row.supplier?' · '+row.supplier:'')+' · '+String(row.expense_date||'');
 if($('expenseReceiptMeta')){
  $('expenseReceiptMeta').innerHTML=
   '<span>Amount: <strong>'+esc(money(row.amount))+'</strong></span>'+
   '<span>Date: <strong>'+esc(row.expense_date||'—')+'</strong></span>'+
   '<span>Status: <strong>'+esc(row.status||'draft')+'</strong></span>'+
   (row.supplier?'<span>Supplier: <strong>'+esc(row.supplier)+'</strong></span>':'');
 }
 if($('expenseReceiptImg'))$('expenseReceiptImg').src=row.receipt_path;
 const dl=$('downloadExpenseReceiptBtn');
 if(dl){
  dl.href=row.receipt_path;
  dl.download='expense-receipt-'+slugifyFilename(row.description||row.id||'receipt')+'.jpg';
 }
 $('expenseReceiptBackdrop')?.classList.remove('hidden');
 $('expenseReceiptBackdrop')?.setAttribute('aria-hidden','false');
}
function closeExpenseReceiptModal(){
 activeExpenseReceiptRow=null;
 $('expenseReceiptBackdrop')?.classList.add('hidden');
 $('expenseReceiptBackdrop')?.setAttribute('aria-hidden','true');
 if($('expenseReceiptImg'))$('expenseReceiptImg').src='';
}
$('closeExpenseReceiptBtn')?.addEventListener('click',closeExpenseReceiptModal);
document.querySelectorAll('[data-expense-receipt-close]').forEach(el=>el.addEventListener('click',closeExpenseReceiptModal));
$('expenseReceiptBackdrop')?.addEventListener('click',e=>{if(e.target===$('expenseReceiptBackdrop'))closeExpenseReceiptModal()});
$('printExpenseReceiptBtn')?.addEventListener('click',()=>{
 const r=activeExpenseReceiptRow;
 if(!r||!isSafeImageDataUrl(r.receipt_path,250000))return;
 const html='<div style="font-family:system-ui,sans-serif;padding:18px;max-width:760px;margin:0 auto">'
  +'<h2 style="margin:0 0 6px">'+esc(schoolDisplayName)+' — Expense Receipt</h2>'
  +'<p style="margin:0 0 14px;color:#475569;font-size:13px">'+esc(r.description)+' · '+esc(r.category)+(r.supplier?' · '+esc(r.supplier):'')+' · '+esc(r.expense_date)+' · <strong>'+esc(money(r.amount))+'</strong> ('+esc(r.status)+')</p>'
  +'<img src="'+esc(r.receipt_path)+'" alt="Expense receipt" style="max-width:100%;max-height:780px;object-fit:contain;border:1px solid #cbd5e1;border-radius:8px">'
  +'</div>';
 printHtmlViaHiddenFrame('Expense Receipt — '+(r.description||'SchoolFlow'),html,'');
});
$('financeExpenseReceiptFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file){clearFinanceExpenseReceipt();return}
 try{
  if($('financeExpenseReceiptMeta'))$('financeExpenseReceiptMeta').textContent='Compressing receipt photo…';
  $('financeExpenseReceiptPreviewWrap')?.classList.remove('hidden');
  const dataUrl=await compressReceiptImageToDataUrl(file);
  if($('financeExpenseReceipt'))$('financeExpenseReceipt').value=dataUrl;
  if($('financeExpenseReceiptPreview'))$('financeExpenseReceiptPreview').src=dataUrl;
  if($('financeExpenseReceiptMeta'))$('financeExpenseReceiptMeta').textContent='Receipt ready · '+estimateDataUrlKb(dataUrl)+' KB';
 }catch(err){
  clearFinanceExpenseReceipt();
  financeMsg(err.message||'Could not process receipt photo.','error');
 }
});
$('financeExpenseReceiptClear')?.addEventListener('click',clearFinanceExpenseReceipt);
async function loadFinanceExpenses(){
 let rows=[];if(financeCan('finance.expenses.view'))rows=await financeQuery('school_expenses','id,category,description,amount,expense_date,supplier,receipt_path,status,requested_by','finance.expenses.view','expense_date');else if(financeCan('finance.expenses.record')){const {data,error}=await db.from('school_expenses').select('id,category,description,amount,expense_date,supplier,receipt_path,status,requested_by').eq('school_id',profile.school_id).eq('requested_by',user.id).order('expense_date',{ascending:false});if(error)throw error;rows=data||[]}
 financeExpenseMap=new Map(rows.map(r=>[String(r.id),r]));
 $('financeExpenseRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Receipt</th><th>Status</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>{const hasImg=isSafeImageDataUrl(r.receipt_path,250000);const receiptCell=hasImg?'<button type="button" class="sf-expense-receipt-btn" data-expense-receipt-view="'+esc(r.id)+'" title="View attached receipt photo"><img class="sf-expense-receipt-thumb" src="'+esc(r.receipt_path)+'" alt="Receipt" referrerpolicy="no-referrer"><span>View</span></button>':(r.receipt_path?'<small class="muted">'+esc(String(r.receipt_path).slice(0,48))+'</small>':'<span class="muted">—</span>');return '<tr><td>'+esc(r.expense_date)+'</td><td>'+esc(r.description)+'<br><small>'+esc(r.category)+(r.supplier?' · '+esc(r.supplier):'')+'</small></td><td>'+esc(money(r.amount))+'</td><td>'+receiptCell+'</td><td>'+esc(r.status)+'</td><td>'+(r.requested_by===user.id&&r.status==='draft'?'<button class="secondary" data-expense-action="submit" data-expense-id="'+esc(r.id)+'">Submit</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='submitted'?'<button class="secondary" data-expense-action="approve" data-expense-id="'+esc(r.id)+'">Approve</button> <button class="secondary" data-expense-action="reject" data-expense-id="'+esc(r.id)+'">Reject</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='approved'?'<button data-expense-action="mark_paid" data-expense-id="'+esc(r.id)+'">Mark paid</button>':'')+'</td></tr>'}).join('')+'</tbody></table>':'<p class="muted">No expense records yet.</p>';
 $('financeExpenseForm').classList.toggle('hidden',!financeCan('finance.expenses.record'));
}
$('financeExpenseDate').value=today();
$('financeExpenseForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const receiptVal=$('financeExpenseReceipt')?.value.trim()||null;const {error}=await db.from('school_expenses').insert({school_id:profile.school_id,category:$('financeExpenseCategory').value,description:$('financeExpenseDescription').value.trim(),amount:Number($('financeExpenseAmount').value),expense_date:$('financeExpenseDate').value,supplier:$('financeExpenseSupplier').value.trim()||null,receipt_path:receiptVal,requested_by:user.id,status:'draft'});if(error)throw error;e.currentTarget.reset();clearFinanceExpenseReceipt();$('financeExpenseDate').value=today();financeMsg('Draft expense saved. Submit it for approval from the expense list.','success');analyticsCentre.invalidate(['finance']);await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not save expense.','error')}finally{b.disabled=false}});
$('financeExpenseRows').addEventListener('click',async e=>{const viewBtn=e.target.closest('[data-expense-receipt-view]');if(viewBtn){const row=financeExpenseMap.get(String(viewBtn.dataset.expenseReceiptView));if(row)openExpenseReceiptModal(row);return}const b=e.target.closest('[data-expense-action]');if(!b)return;b.disabled=true;try{let reason=null;if(b.dataset.expenseAction==='reject')reason=prompt('Reason for rejecting this expense:');const {error}=await db.rpc('schoolflow_transition_expense',{p_expense_id:b.dataset.expenseId,p_action:b.dataset.expenseAction,p_reason:reason,p_payment_reference:null});if(error)throw error;financeMsg('Expense status updated.','success');analyticsCentre.invalidate(['finance']);await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not update expense.','error')}finally{b.disabled=false}});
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

function renderWorkspaceSwitcher(){
 const wrap=$('workspaceSwitcherWrap');
 const select=$('workspaceSwitcher');
 if(!wrap||!select)return;
 select.innerHTML=workspaceMemberships.map(m=>{
  const label=(m.organization_name?m.organization_name+' · ':'')+(m.school_name||'School workspace');
  return '<option value="'+esc(m.school_id)+'">'+esc(label)+'</option>';
 }).join('');
 select.value=profile?.school_id||'';
 wrap.classList.toggle('hidden',workspaceMemberships.length<2);
}
$('workspaceSwitcher')?.addEventListener('change',async()=>{
 const select=$('workspaceSwitcher');
 const next=workspaceMemberships.find(m=>m.school_id===select.value);
 if(!next||next.school_id===profile?.school_id)return;
 select.disabled=true;
 try{
  const {error}=await db.rpc('schoolflow_set_active_school',{p_school_id:next.school_id});
  if(error)throw error;
  profile={...profile,school_id:next.school_id,role:next.school_role};
  renderWorkspaceSwitcher();
  await loadWorkspace();
  await refreshFinanceAccess();
 }catch(error){
  select.value=profile?.school_id||'';
  msg(error.message||'Could not switch school workspace.','error');
 }finally{select.disabled=false}
});
async function loadProfile(authSession=null){
 msg('Credentials accepted. Checking your account role…');
 const {data,error}=await db.from('profiles').select('id,school_id,full_name,role').eq('id',user.id).maybeSingle();
 if(error){logAuthSessionMetadata('profile_loaded',{session:authSession,authUser:user,profileRecord:null,profileError:error.message});throw new Error('Profile lookup failed: '+error.message)}
 profile=data;
 logAuthSessionMetadata('profile_loaded',{session:authSession,authUser:user,profileRecord:profile});
 if(!profile){
  const guardian=await db.from('student_guardians').select('student_id').eq('guardian_user_id',user.id).limit(1);
  if(guardian.error)throw new Error('Account role lookup failed: '+guardian.error.message);
  if(guardian.data?.length){await db.auth.signOut();user=null;show('authView');msg('This account is registered as a parent. Please sign in through the Parents Portal.','error');return}
  show('setupView');$('setupFullName').value=user.user_metadata?.full_name||'';clearMsg();return;
 }
 const {data:memberships,error:membershipError}=await db.rpc('schoolflow_my_school_memberships');
 if(membershipError)throw new Error('Workspace membership lookup failed: '+membershipError.message);
 workspaceMemberships=Array.isArray(memberships)?memberships:[];
 if(!workspaceMemberships.length)throw new Error('Your account has no active school workspace membership. Ask a school administrator to restore your access.');
 const selected=workspaceMemberships.find(m=>m.school_id===profile.school_id)||workspaceMemberships[0];
 const {error:contextError}=await db.rpc('schoolflow_set_active_school',{p_school_id:selected.school_id});
 if(contextError)throw new Error('Could not activate your school workspace: '+contextError.message);
 profile={...profile,school_id:selected.school_id,role:selected.school_role};
 renderWorkspaceSwitcher();
 if(!isRadioStaffRole(profile.role)){
  await db.auth.signOut();user=null;profile=null;show('authView');
  msg('This account does not have a staff role. Please use the portal assigned to your account.','error');return;
 }
 await loadWorkspace();
 await refreshFinanceAccess();
}
async function workspaceStep(label,task){msg('Signed in. '+label+'…');try{return await task()}catch(error){throw new Error(label+' failed: '+(error?.message||String(error)))}}
async function loadWorkspace(){
 if(!user||!profile){show('authView');throw new Error('Your staff profile could not be loaded. Please sign in again.')}
 if(typeof unmountStaffLearnLibrary==='function'){unmountStaffLearnLibrary();unmountStaffLearnLibrary=null;staffLearnMountedSchoolId='';}
 resetWorkspaceState();show('appView');
 $('welcomeTitle').textContent=profile.full_name;
 const initials=getProfileInitials(profile.full_name,'SF');
 if($('topUserAvatar'))$('topUserAvatar').innerHTML=renderAvatarInnerHtml({photoUrl:staffProfilePhotoUrl,name:profile.full_name||'Staff',fallbackInitials:initials});
 if($('topUserName'))$('topUserName').textContent=profile.full_name||'Staff';
 if($('topUserRole'))$('topUserRole').textContent=formatRadioRoleLabel(profile.role||'staff');
 const {data:school,error:schoolError}=await workspaceStep('Loading school details',()=>db.from('schools').select('name,is_demo').eq('id',profile.school_id).maybeSingle());
 if(schoolError)throw new Error('School details failed: '+schoolError.message);
 schoolDisplayName=(school?.name||'').trim()||'SchoolFlow';
 profile={...profile,schools:{...(profile.schools||{}),name:schoolDisplayName}};
 workspaceMemberships=workspaceMemberships.map(m=>m.school_id===profile.school_id?{...m,school_name:schoolDisplayName}:m);
 renderWorkspaceSwitcher();
 $('welcomeSub').textContent=(school?.name||'School workspace')+' · '+formatRadioRoleLabel(profile.role||'staff');
 $('roleBadge').textContent=formatRadioRoleLabel(profile.role||'staff');
 $('demoWorkspaceBadge')?.classList.toggle('hidden',!Boolean(school?.is_demo));
 const canManageLeadership=['admin','head_teacher'].includes(profile.role);
 const isTeachingOrLead=['admin','head_teacher','teacher'].includes(profile.role);
 const isFinanceManager=canManageStaffFees();
 $('schoolBrandBtn')?.classList.toggle('hidden',!canManageLeadership);
 $('schoolNameSettingsSection')?.classList.toggle('hidden',profile.role!=='admin');
 $('schoolBrandNameEditWrap')?.classList.toggle('hidden',profile.role!=='admin');
 syncOfficialSchoolNameUi();
 loadAndApplySchoolBrandLogo().catch(()=>{});
 applyStaffProfilePhotoUi();
 loadMyStaffProfilePhoto().catch(()=>{});
 document.querySelector('[data-tab="admissions"]')?.classList.toggle('hidden',!canManageLeadership);
 document.querySelector('[data-tab="intake"]')?.classList.toggle('hidden',profile.role!=='teacher');
 document.querySelector('[data-tab="fees"]')?.classList.toggle('hidden',!isFinanceManager);
 document.querySelector('[data-tab="parents"]')?.classList.toggle('hidden',!canManageLeadership);
 ['classes','attendance','results','academics','learn','reports'].forEach(t=>{
  document.querySelector('[data-tab="'+t+'"]')?.classList.toggle('hidden',!isTeachingOrLead);
 });
 document.querySelector('[data-tab="radio"]')?.classList.toggle('hidden',!isRadioStaffRole(profile.role));
 document.querySelector('[data-tab="settings"]')?.classList.toggle('hidden',!isRadioStaffRole(profile.role));
 $('admCfgSectionWrap')?.classList.toggle('hidden',profile.role!=='admin');
 $('openAdmissionNumberSettingsBtn')?.classList.toggle('hidden',profile.role!=='admin');
 $('admissionAutoCodeConfigureBtn')?.classList.toggle('hidden',profile.role!=='admin');
 $('studentAutoCodeConfigureBtn')?.classList.toggle('hidden',profile.role!=='admin');
 $('classCreateArea').classList.toggle('hidden',!canManageLeadership);
 $('studentForm').classList.toggle('hidden',profile.role!=='admin');
 $('studentCsvImportSection')?.classList.toggle('hidden',profile.role!=='admin');
 $('classPromotionDetails')?.classList.toggle('hidden',profile.role!=='admin');
 $('bulkFeeDetails')?.classList.toggle('hidden',!isFinanceManager);
 $('staffFinanceSettingsSection')?.classList.toggle('hidden',!isFinanceManager);
 $('inviteForm').classList.toggle('hidden',!canManageLeadership);
 $('inviteRole').querySelector('option[value="admin"]').disabled=profile.role!=='admin';
 $('inviteRole').querySelector('option[value="parent"]').disabled=profile.role!=='admin';
 $('inviteParentStudentWrap').classList.add('hidden');
 $('admissionForm').classList.toggle('hidden',profile.role!=='admin');
 if($('saveGuardianEmail'))$('saveGuardianEmail').classList.toggle('hidden',profile.role!=='admin');
 if($('sendParentInviteFromTab'))$('sendParentInviteFromTab').classList.toggle('hidden',profile.role!=='admin');
 $('admissionDate').value=today();
 staffAnnouncementTicker.refresh().catch(()=>{});
 if(typeof staffNotificationCenter!=='undefined')staffNotificationCenter.start();
 if(typeof staffRadioController!=='undefined'&&isRadioStaffRole(profile.role))staffRadioController.start().catch(()=>{});
 await workspaceStep('Loading staff',loadStaff).catch(()=>{});
 if(isTeachingOrLead||isFinanceManager){
  await workspaceStep('Loading classes',loadClasses).catch(()=>{});
  await workspaceStep('Loading students',loadStudents).catch(()=>{});
  if(canManageLeadership||isFinanceManager){
   await workspaceStep('Loading guardians',loadGuardians).catch(()=>{});
   if(canManageLeadership)renderStudentDirectory();
  }
  if(isTeachingOrLead){
   await workspaceStep('Loading attendance',loadRegister);
   await workspaceStep('Loading admissions',loadAdmissions);
  }
 }
 renderRegister();renderClasses();renderStaff();renderIntake();
 if(canManageLeadership){
  renderParentLinks();
  loadInvitations().catch(()=>{});
  loadAdmissionNumberConfig({silent:true}).catch(()=>{});
 }
 if(isFinanceManager){
  await workspaceStep('Loading fee records',loadFeeRecords).catch(()=>{});
  if(typeof loadStaffFinanceSettings==='function')loadStaffFinanceSettings().catch(()=>{});
 }
 if(typeof staffAssistant!=='undefined')staffAssistant.refreshPrompts();
 if(typeof syncReportTemplateUi==='function')syncReportTemplateUi();
 syncStudentSearchScopeUi();
 lastWorkspaceError=null;
 $('sessionDebugBtn')?.classList.toggle('hidden',!(Boolean(billingState?.isPlatformOwner)||hasDebugQueryFlag()));
 await loadBillingStatus({checkReturnRef:true}).catch(()=>{});
 if(!billingState?.subscription?.isLocked){
  setTab('overview');
  msg('You are signed in. Your school workspace is ready.','success');
 }
 if(hasDebugQueryFlag()&&typeof openSessionDebugModal==='function'){
  openSessionDebugModal().catch(()=>{});
 }
}

let rawClasses=[];
let classDuplicateGroups=[];
let classDuplicateRedirectMap=new Map();

function getClassesInitializedKey(schoolId){
 return 'schoolflow-classes-initialized:'+(schoolId||'default');
}
function markClassesInitialized(schoolId){
 if(!schoolId)return;
 try{localStorage.setItem(getClassesInitializedKey(schoolId),'1')}catch(_e){}
}
function wereClassesInitialized(schoolId){
 if(!schoolId)return false;
 try{return localStorage.getItem(getClassesInitializedKey(schoolId))==='1'}catch(_e){return false}
}
function resolveCanonicalClassId(classId){
 return classDuplicateRedirectMap.get(classId)||classId;
}
function countStudentsInClass(classId,{activeOnly=false}={}){
 return students.filter(s=>{
  const resolved=resolveCanonicalClassId(s.class_id);
  if(resolved!==classId)return false;
  return activeOnly?Boolean(s.active):true;
 }).length;
}
function renderClassDuplicateBanner(){
 const banner=$('classDuplicateBanner');
 if(!banner)return;
 const canManage=['admin','head_teacher'].includes(profile?.role);
 if(!canManage||!classDuplicateGroups.length){
  banner.classList.add('hidden');
  return;
 }
 const totalExtra=classDuplicateGroups.reduce((sum,g)=>sum+g.duplicates.length,0);
 const sampleNames=classDuplicateGroups.slice(0,4).map(g=>g.keep.name+' ('+g.duplicates.map(d=>d.name).join(', ')+')').join(' · ');
 if($('classDuplicateBannerText')){
  $('classDuplicateBannerText').textContent=totalExtra+' duplicate class record'+(totalExtra===1?'':'s')+' detected ('+sampleNames+(classDuplicateGroups.length>4?'…':'')+') and hidden from dropdowns. Click to merge them permanently.';
 }
 banner.classList.remove('hidden');
}
async function manageClassViaApi(payload){
 const {data}=await db.auth.getSession().catch(()=>({data:null}));
 const token=data?.session?.access_token||'';
 if(!token)return null;
 const res=await fetch('/api/classes/manage',{
  method:'POST',
  headers:{
   'Content-Type':'application/json',
   Authorization:'Bearer '+token,
   'x-schoolflow-school-id':profile?.school_id||''
  },
  body:JSON.stringify(payload)
 });
 const json=await res.json().catch(()=>({}));
 if(!res.ok){
  const err=new Error(json?.error||'Could not complete class operation.');
  err.status=res.status;
  throw err;
 }
 return json;
}
function syncAllClassDropdowns(){
 const opts='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 const allOpts='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 const preserveSelect=(id,html,fallback='')=>{
  const el=$(id);
  if(!el)return;
  const prev=el.value;
  el.innerHTML=html;
  if(prev&&classes.some(c=>c.id===prev))el.value=prev;
  else if(fallback)el.value=fallback;
 };
 const prevRegClass=$('registerClass')?.value||'';
 preserveSelect('registerClass',opts);
 preserveSelect('studentClass',opts);
 preserveSelect('admissionClass',opts);
 preserveSelect('qaStudentClass',opts);
 preserveSelect('qaAttClass',opts);
 preserveSelect('meetingClassId',opts);
 if($('classTeacher')){
  const prevT=$('classTeacher').value;
  $('classTeacher').innerHTML='<option value="">Unassigned</option>'+staff.filter(p=>p.role==='teacher').map(p=>'<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');
  if(prevT)$('classTeacher').value=prevT;
 }
 preserveSelect('reportClass','<option value="">All accessible classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join(''));
 preserveSelect('attendanceHistoryClass',allOpts);
 preserveSelect('directoryClass',allOpts);
 preserveSelect('mapClassFilter',allOpts);
 preserveSelect('feeFilterClass','<option value="all">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join(''),'all');
 preserveSelect('studentCsvDefaultClass','<option value="">Require class_name in CSV</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join(''));
 if($('acadClassSelect')){
  const prevAcad=$('acadClassSelect').value;
  $('acadClassSelect').innerHTML=opts;
  if(prevAcad&&classes.some(c=>c.id===prevAcad))$('acadClassSelect').value=prevAcad;
  else if(classes.length)$('acadClassSelect').value=classes[0].id;
 }
 if($('resultClass')){
  const prevRes=$('resultClass').value;
  $('resultClass').innerHTML=opts;
  if(prevRes&&classes.some(c=>c.id===prevRes))$('resultClass').value=prevRes;
  else if(classes.length)$('resultClass').value=classes[0].id;
 }
 if($('histAttClass')){
  const prevHistCls=$('histAttClass').value;
  $('histAttClass').innerHTML=allOpts;
  if(profile?.role==='teacher'){
   $('histAttClass').value=classes.find(c=>c.teacher_id===user.id)?.id||'';
   $('histAttClass').disabled=true;
  }else{
   $('histAttClass').disabled=false;
   if(prevHistCls&&classes.some(c=>c.id===prevHistCls))$('histAttClass').value=prevHistCls;
  }
 }
 if($('attMonthlyReportClass')){
  const prevMonthlyCls=$('attMonthlyReportClass').value;
  $('attMonthlyReportClass').innerHTML=allOpts;
  if(profile?.role==='teacher'){
   $('attMonthlyReportClass').value=classes.find(c=>c.teacher_id===user.id)?.id||'';
   $('attMonthlyReportClass').disabled=true;
  }else{
   $('attMonthlyReportClass').disabled=false;
   if(prevMonthlyCls&&classes.some(c=>c.id===prevMonthlyCls))$('attMonthlyReportClass').value=prevMonthlyCls;
  }
  if(typeof updateMonthlyAttendanceReportBar==='function')updateMonthlyAttendanceReportBar();
 }
 if($('bulkFeeClass')){
  const prevBulkClass=$('bulkFeeClass').value;
  $('bulkFeeClass').innerHTML='<option value="all">All active classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  if(prevBulkClass&&(prevBulkClass==='all'||classes.some(c=>c.id===prevBulkClass)))$('bulkFeeClass').value=prevBulkClass;
  if(typeof updateBulkFeePreview==='function')updateBulkFeePreview();
 }
 if($('feeStructClass')){
  const prevStructClass=$('feeStructClass').value;
  $('feeStructClass').innerHTML='<option value="all">All active classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  if(prevStructClass&&(prevStructClass==='all'||classes.some(c=>c.id===prevStructClass)))$('feeStructClass').value=prevStructClass;
 }
 if($('registerClass')){
  if(profile?.role==='teacher'){
   $('registerClass').value=classes.find(c=>c.teacher_id===user.id)?.id||'';
   $('registerClass').disabled=true;
  }else{
   $('registerClass').disabled=false;
   if(prevRegClass&&classes.some(c=>c.id===prevRegClass))$('registerClass').value=prevRegClass;
  }
 }
}
async function loadClasses({allowInitialSeed=true}={}){
 const activeProfile=profile;
 if(!activeProfile?.role||!activeProfile?.school_id)throw new Error('Your staff session or school is no longer available while classes are loading. Please sign in again.');
 let {data:existingClasses,error:loadError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');
 if(loadError)throw loadError;
 existingClasses=existingClasses||[];
 if(existingClasses.length>0){
  markClassesInitialized(activeProfile.school_id);
 }else if(allowInitialSeed&&!wereClassesInitialized(activeProfile.school_id)&&['admin','head_teacher'].includes(activeProfile.role)){
  const existingKeys=new Set(existingClasses.map(c=>canonicalClassKey(c.name)));
  const missingClasses=STANDARD_CLASSES.filter(name=>!existingKeys.has(canonicalClassKey(name)));
  if(missingClasses.length){
   const {error:seedError}=await db.from('classes').upsert(missingClasses.map(name=>({school_id:activeProfile.school_id,name,teacher_id:null})),{onConflict:'school_id,name',ignoreDuplicates:true});
   if(seedError)throw seedError;
   markClassesInitialized(activeProfile.school_id);
   const {data:refreshedClasses,error:refreshError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');
   if(refreshError)throw refreshError;
   existingClasses=refreshedClasses||[];
  }
 }
 rawClasses=sortClassesList(existingClasses);
 recomputeDeduplicatedClasses();
}

function recomputeDeduplicatedClasses(){
 const studentCounts=new Map();
 for(const st of students){
  if(!st?.class_id)continue;
  studentCounts.set(st.class_id,(studentCounts.get(st.class_id)||0)+1);
 }
 const deduped=dedupeClassRows(rawClasses,studentCounts);
 classes=deduped.unique;
 classDuplicateGroups=deduped.duplicateGroups;
 classDuplicateRedirectMap=deduped.redirectMap;
 syncAllClassDropdowns();
 renderClassDuplicateBanner();
}

async function loadStudents(){
 let loadedRows=[];
 try{
  const {rows}=await fetchAllRows(()=>db.from('students').select('id,full_name,student_code,class_id,active,created_at,admission_date,admission_status,photo_url').eq('school_id',profile.school_id).order('full_name').order('id'));
  loadedRows=rows||[];
 }catch(_photoColErr){
  const {rows}=await fetchAllRows(()=>db.from('students').select('id,full_name,student_code,class_id,active,created_at,admission_date,admission_status').eq('school_id',profile.school_id).order('full_name').order('id'));
  loadedRows=rows||[];
 }
 students=loadedRows.map(s=>{
  const dbPhoto=sanitizeStudentPhotoSource(s.photo_url||'',240000);
  const cachedPhoto=!dbPhoto?getCachedStudentPhoto(profile?.school_id,s.id):'';
  return dbPhoto||cachedPhoto?{...s,photo_url:dbPhoto||cachedPhoto}:s;
 });
 if(rawClasses.length)recomputeDeduplicatedClasses();
 const prevDirClass=$('directoryClass').value;
 const isTeacher=profile?.role==='teacher';
 const assignedClasses=getTeacherAssignedClasses();
 if(isTeacher){
  $('directoryClass').innerHTML=assignedClasses.length
   ?assignedClasses.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('')
   :'<option value="">No class assigned yet</option>';
  $('directoryClass').value=assignedClasses[0]?.id||'';
  $('directoryClass').disabled=assignedClasses.length<=1;
 }else{
  $('directoryClass').disabled=false;
  $('directoryClass').innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
  if(prevDirClass&&classes.some(c=>c.id===prevDirClass))$('directoryClass').value=prevDirClass;
 }
 if($('mapPinStudent'))$('mapPinStudent').innerHTML='<option value="">Choose a student to pin</option>'+getSearchableStudents().filter(s=>s.active!==false).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');
 syncStudentSearchScopeUi();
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
 const {rows}=await fetchAllRows(()=>db.from('student_guardians').select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id').eq('school_id',profile.school_id).order('guardian_name').order('student_id'));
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
 const {rows}=await fetchAllRows(()=>db.from('school_invites').select('*').eq('school_id',profile.school_id).order('created_at',{ascending:false}));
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
 const canLinkExisting=['admin','head_teacher'].includes(profile?.role);
 const familyByEmail=new Map();
 for(const g of guardians){
  const em=String(g.guardian_email||'').trim().toLowerCase();
  if(!em)continue;
  if(!familyByEmail.has(em))familyByEmail.set(em,{count:0,linkedUserId:null,studentNames:[]});
  const entry=familyByEmail.get(em);
  entry.count+=1;
  if(g.guardian_user_id)entry.linkedUserId=g.guardian_user_id;
  const st=studentMap.get(g.student_id);
  if(st?.full_name)entry.studentNames.push(st.full_name);
 }
 $('parentLinksList').innerHTML=filtered.map(g=>{
  const st=studentMap.get(g.student_id);
  const cl=st?classMap.get(st.class_id):null;
  const cleanEm=String(g.guardian_email||'').trim().toLowerCase();
  const hasEmail=Boolean(cleanEm);
  const isLinked=Boolean(g.guardian_user_id);
  const fam=cleanEm?familyByEmail.get(cleanEm):null;
  const hasExistingParentAccount=!isLinked&&Boolean(fam?.linkedUserId);
  const badge=isLinked?'Parent account linked':hasExistingParentAccount?'Existing parent account found · ready to link':hasEmail?'Email saved · ready to invite':'Email needed';
  const siblingNote=fam&&fam.count>1?(' · Multi-child household ('+fam.count+' children share this parent email)'):'';
  const studentLine=(st?.full_name||'Student record')+(st?.student_code?' · '+st.student_code:'')+(cl?' · '+cl.name:'');
  const inlineEmailForm=isAdmin&&!hasEmail
   ?'<form class="sf-inline-email-form" data-quick-email-form="'+esc(g.student_id)+'"><input type="email" name="email" required placeholder="Enter parent email…" aria-label="Guardian email for '+esc(g.guardian_name||'guardian')+'"><button type="submit" class="btn-sm">Save email</button></form>'
   :'';
  const actionBtn=hasExistingParentAccount&&canLinkExisting
   ?'<button type="button" class="btn-sm" data-parent-link-existing="'+esc(g.student_id)+'">Link to existing account</button>'
   :(isAdmin&&hasEmail&&!isLinked?'<button type="button" class="btn-sm" data-parent-invite="'+esc(g.student_id)+'">Invite parent</button>':'');
  const stPhoto=st?(sanitizeStudentPhotoSource(st.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,st.id)):'';
  const stAvatarHtml=st
   ?'<span class="sf-record-avatar'+(stPhoto?' has-photo':'')+'" aria-hidden="true">'+renderAvatarInnerHtml({photoUrl:stPhoto,name:st.full_name,fallbackInitials:getStudentInitials(st.full_name)})+'</span>'
   :'';
  return '<div class="item"><div class="sf-record-identity-wrap">'+stAvatarHtml+'<div style="flex:1;min-width:0"><strong>'+esc(g.guardian_name||'Unnamed guardian')+'</strong> <small class="muted">· Guardian of '+esc(studentLine)+'</small><br><small>Phone: '+esc(g.guardian_phone||'No phone recorded')+' · Email: '+esc(g.guardian_email||'No email recorded')+esc(siblingNote)+'</small><br><span class="status">'+esc(badge)+'</span>'+inlineEmailForm+'</div></div><div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end">'+(isAdmin?'<button type="button" class="secondary btn-sm" data-parent-select="'+esc(g.student_id)+'">'+(hasEmail?'Edit email':'Select')+'</button>':'')+actionBtn+'<button type="button" class="secondary btn-sm" data-parent-whatsapp="'+esc(g.student_id)+'">Copy WhatsApp msg</button>'+(st?'<button type="button" class="secondary btn-sm" data-parent-view-student="'+esc(st.id)+'">View student</button>':'')+'</div></div>';
 }).join('')||'<p class="muted">'+(total?'No guardian records match your current search or filter.':'No guardian records found for this school.')+'</p>';
 const bulkBtn=$('bulkInviteParentsBtn');
 if(bulkBtn){
  const readyCount=isAdmin?guardians.filter(g=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(g.guardian_email||'').trim())&&!g.guardian_user_id).length:0;
  bulkBtn.classList.toggle('hidden',!isAdmin||readyCount===0);
  if(readyCount>0)bulkBtn.textContent='Invite all ready parents ('+readyCount+')';
 }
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

async function linkSiblingToExistingAccount({studentId,email}){
 if(!['admin','head_teacher'].includes(profile?.role))throw new Error('Only school leadership can link parent accounts.');
 const cleanEmail=String(email||'').trim().toLowerCase();
 if(!studentId||!cleanEmail)throw new Error('Choose a student and enter the guardian email.');
 const {data,error}=await db.rpc('schoolflow_link_parent_account',{p_student_id:studentId,p_parent_email:cleanEmail});
 if(error)throw error;
 analyticsCentre.invalidate(['guardians','communication']);
 await loadParentLinks();
 loadOverviewAnalytics().catch(()=>{});
 return 'Linked directly to the parent\'s existing SchoolFlow account ('+cleanEmail+') without creating a duplicate account. Guardian records linked: '+data+'.';
}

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
  const {data:updated,error:updErr}=await db.from('student_guardians').update({guardian_email:cleanEmail}).eq('student_id',target.student_id).eq('school_id',profile.school_id).select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id').single();
  if(updErr)throw updErr;
  guardians=guardians.map(g=>g.student_id===updated.student_id?updated:g);
 }
 // Reuse an already-verified parent account if this email is linked to a sibling in this school!
 const existingSiblingLink=guardians.find(g=>g.guardian_user_id&&String(g.guardian_email||'').trim().toLowerCase()===cleanEmail);
 if(existingSiblingLink){
  try{
   return await linkSiblingToExistingAccount({studentId,email:cleanEmail});
  }catch(_linkErr){
   // Fall back to invite flow only if RPC cannot link yet
  }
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
 const linkExistingBtn=e.target.closest('[data-parent-link-existing]');
 if(linkExistingBtn){
  const g=guardians.find(x=>x.student_id===linkExistingBtn.dataset.parentLinkExisting);
  if(!g)return;
  linkExistingBtn.disabled=true;
  try{
   const summary=await linkSiblingToExistingAccount({studentId:g.student_id,email:g.guardian_email});
   parentLinkMessage(summary,'success');
  }catch(err){
   parentLinkMessage(err.message||'Could not link sibling to existing parent account.','error');
  }finally{
   linkExistingBtn.disabled=false;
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
  return;
 }
 const waBtn=e.target.closest('[data-parent-whatsapp]');
 if(waBtn){
  const g=guardians.find(x=>x.student_id===waBtn.dataset.parentWhatsapp);
  if(g&&typeof copyParentWhatsappMessage==='function')await copyParentWhatsappMessage(g);
 }
});

$('parentLinksList')?.addEventListener('submit',async e=>{
 const form=e.target.closest('form[data-quick-email-form]');
 if(!form)return;
 e.preventDefault();
 if(profile?.role!=='admin'){parentLinkMessage('Only the school administrator can update guardian contact details.','error');return}
 const g=guardians.find(x=>x.student_id===form.dataset.quickEmailForm);
 if(!g)return;
 const input=form.querySelector('input[name="email"]');
 const btn=form.querySelector('button[type="submit"]');
 const email=String(input?.value||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){parentLinkMessage('Enter a valid guardian email address.','error');input?.focus();return}
 if(btn)btn.disabled=true;
 try{
  const {data,error}=await db.from('student_guardians').update({guardian_email:email}).eq('student_id',g.student_id).eq('school_id',profile.school_id).select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id').single();
  if(error)throw error;
  guardians=guardians.map(item=>item.student_id===data.student_id?data:item);
  selectGuardianForEditing(data);
  parentLinkMessage('Saved email '+email+' for '+(data.guardian_name||'guardian')+'. Click "Invite parent" whenever you are ready to send their Parent Portal invitation.','success');
  renderParentLinks();
  renderStudentDirectory();
  refreshParentInviteStudents();
 }catch(err){
  parentLinkMessage(err.message||'Could not save guardian email.','error');
 }finally{
  if(btn)btn.disabled=false;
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
   const confirmed=await openConfirmModal({
    title:'Update linked guardian email?',
    message:'This guardian already has a linked parent account. The existing linked user ID will remain unchanged until re-linked.',
    details:[
     {label:'Current email',value:prevEmail},
     {label:'New email',value:email}
    ],
    confirmLabel:'Update email'
   });
   if(!confirmed)return;
  }
  const {data,error}=await db.from('student_guardians').update({guardian_email:email}).eq('student_id',target.student_id).eq('school_id',profile.school_id).select('school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email,guardian_user_id').single();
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
  const admPhoto=sanitizeStudentPhotoSource(s.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,s.id);
  const admAvatarHtml=admPhoto
   ?'<img class="sf-dir-avatar" src="'+esc(admPhoto)+'" alt="'+esc(s.full_name)+'" loading="lazy">'
   :'<span class="sf-dir-avatar sf-dir-avatar--initials" aria-hidden="true">'+esc(getStudentInitials(s.full_name))+'</span>';
  return '<div class="item"><div class="sf-dir-student-wrap">'+admAvatarHtml+'<div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Admission number pending')+' · '+esc(cl?.name||'Class unavailable')+'</small><br><small>Admission date: '+esc(s.admission_date||'Not set')+' · Guardian: '+esc(g?.guardian_name||'Not provided')+' · '+esc(g?.guardian_phone||'No phone')+(g?.guardian_email?' · '+esc(g.guardian_email):'')+'</small>'+(g?.date_of_birth?'<br><small>Date of birth: '+esc(g.date_of_birth)+'</small>':'')+'<br><span class="status">'+esc(status)+'</span></div></div>'+(canReview&&status==='pending'?'<div class="row"><button type="button" data-admission-action="approve" data-student-id="'+esc(s.id)+'">Approve</button><button type="button" class="danger" data-admission-action="reject" data-student-id="'+esc(s.id)+'">Reject</button></div>':'')+'</div>';
 }).join('')||'<p class="muted">No applications match this filter.</p>';
 syncPublicAdmissionLinkCard();
 analyticsCentre.renderModuleStrips('admissions');
}
function syncPublicAdmissionLinkCard(){
 const card=$('publicAdmissionLinkCard'),input=$('publicAdmissionLinkInput'),wa=$('sharePublicAdmissionWaLink');
 if(!card||!input||!profile?.school_id)return;
 const url=new URL('/apply.html?school='+encodeURIComponent(profile.school_id),window.location.origin).href;
 input.value=url;
 if(wa){
  const text='Admissions are now open at '+(schoolDisplayName||'our school')+'! Apply online in 2 minutes using our official SchoolFlow link: '+url;
  wa.href='https://wa.me/?text='+encodeURIComponent(text);
 }
}
$('copyPublicAdmissionLinkBtn')?.addEventListener('click',async()=>{
 const input=$('publicAdmissionLinkInput');
 if(!input?.value)return;
 try{
  if(navigator.clipboard?.writeText){
   await navigator.clipboard.writeText(input.value);
  }else{
   input.select();
   document.execCommand('copy');
  }
  msg('Public admissions link copied to clipboard.','success');
 }catch(_e){
  input.select();
  msg('Select and copy the public admissions link above.','');
 }
});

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

function canManageStaffFees(){
 return ['admin','bursar','finance'].includes(profile?.role)
  || Boolean(financeOwner)
  || (Array.isArray(financeGrants)&&financeGrants.some(g=>g?.user_id===user?.id&&(g?.permission_key==='finance.fees.manage'||g?.permission_key==='finance.manage')&&!g?.revoked_at));
}

async function loadFeeRecords(){
 if(!canManageStaffFees())return;
 let rows=[];
 try{
  const extended=await fetchAllRows(()=>db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,due_date,fee_items,updated_at').eq('school_id',profile.school_id).order('updated_at',{ascending:false}).order('id'));
  rows=extended.rows||[];
 }catch(_extErr){
  const legacy=await fetchAllRows(()=>db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,updated_at').eq('school_id',profile.school_id).order('updated_at',{ascending:false}).order('id'));
  rows=legacy.rows||[];
 }
 feeRecords=rows||[];
 populateFeeYearFilter();
 if(!$('feeAcademicYear').value){
  $('feeAcademicYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
 }
 if($('feeStructYear')&&!$('feeStructYear').value){
  $('feeStructYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
 }
 const feeStudentIds=new Set(feeRecords.map(r=>r.student_id));
 const eligibleStudents=students.filter(s=>(s.active!==false&&(s.admission_status||'admitted')==='admitted')||feeStudentIds.has(s.id));
 const prevFeeStudent=$('feeStudent').value;
 $('feeStudent').innerHTML='<option value="">Choose a student</option>'+eligibleStudents.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+' · '+esc(classes.find(c=>c.id===s.class_id)?.name||'Class unavailable')+'</option>').join('');
 if(prevFeeStudent&&eligibleStudents.some(s=>s.id===prevFeeStudent))$('feeStudent').value=prevFeeStudent;

 feePaymentsError='';
 try{
  const payRes=await fetchAllRows(()=>db.from('school_fee_payments').select('id,fee_record_id,amount,paid_at,payment_method,reference,note,status,is_reversed,reversal_reason').eq('school_id',profile.school_id).order('paid_at',{ascending:false}).order('id'));
  feePayments=payRes.rows||[];
 }catch(payErr){
  try{
   const fallbackRes=await fetchAllRows(()=>db.from('school_fee_payments').select('id,fee_record_id,amount,paid_at,payment_method,reference,note,status,reversal_reason').eq('school_id',profile.school_id).order('paid_at',{ascending:false}).order('id'));
   feePayments=fallbackRes.rows||[];
  }catch(innerErr){
   feePayments=[];
   feePaymentsError=innerErr?.message||payErr?.message||'Payment receipt ledger could not be loaded.';
  }
 }
 populateTermSelect($('feePayFilterTerm'),feeRecords,feePayments);
 renderFeePaymentHistory();
 overviewState.feeRecords=feeRecords;
 overviewState.feeYear='all';
 initOverviewTermSelectors();
 renderFees();
 if(activeTab==='overview')renderWorkspaceOverview();
}

function getSchoolFeePaymentsFilterState(){
 return {
  status:$('feePayFilterStatus')?.value||'all',
  term:$('feePayFilterTerm')?.value||'all',
  dateFrom:$('feePayDateFrom')?.value||'',
  dateTo:$('feePayDateTo')?.value||'',
 };
}
function resetSchoolFeePaymentFilters(){
 if($('feePayFilterStatus'))$('feePayFilterStatus').value='all';
 if($('feePayFilterTerm'))$('feePayFilterTerm').value='all';
 if($('feePayDateFrom'))$('feePayDateFrom').value='';
 if($('feePayDateTo'))$('feePayDateTo').value='';
 setPresetGroupActive('[data-fee-pay-preset]','all');
 renderFeePaymentHistory();
}

function renderFeePaymentHistory(){
 const box=$('feePaymentHistory'),countEl=$('feePaymentCount');
 const summaryEl=$('feePayFilterSummary'),resetBtn=$('feePayFilterResetBtn');
 if(!box)return;
 const state=getSchoolFeePaymentsFilterState();
 const result=filterFeePayments({
  payments:feePayments,
  feeRecords,
  students,
  ...state,
 });
 latestFilteredSchoolFeePayments=result.items;
 if(countEl){
  countEl.textContent=result.activeCount>0
   ?(result.summary.totalCount+' of '+result.totalCount+' receipts')
   :(result.totalCount+(result.totalCount===1?' receipt':' receipts'));
 }
 if(resetBtn)resetBtn.classList.toggle('hidden',result.activeCount===0);
 if(summaryEl){
  summaryEl.classList.toggle('is-error',result.invalidDateRange);
  if(result.invalidDateRange){
   summaryEl.textContent='From date must be on or before To date.';
  }else if(result.activeCount>0){
   summaryEl.textContent='Showing '+result.summary.totalCount+' of '+result.totalCount+' receipts · Net collected '+money(result.summary.netCollected);
  }else{
   summaryEl.textContent=result.totalCount+(result.totalCount===1?' receipt':' receipts')+' · Net collected '+money(result.summary.netCollected);
  }
 }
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
 if(result.invalidDateRange){
  box.innerHTML='<div class="sf-pay-empty-filter"><p>Start date cannot be after end date. Adjust the date range or reset filters to view receipts.</p><button type="button" class="secondary btn-sm" data-reset-fee-pay-filters>Reset filters</button></div>';
  return;
 }
 if(!result.items.length){
  box.innerHTML='<div class="sf-pay-empty-filter"><p>No payment receipts match the selected status, term, or date range.</p><button type="button" class="secondary btn-sm" data-reset-fee-pay-filters>Reset filters</button></div>';
  return;
 }
 const feeById=new Map(feeRecords.map(r=>[r.id,r]));
 const studentById=new Map(students.map(s=>[s.id,s]));
 box.innerHTML='<div class="table-wrap"><table class="report-table"><thead><tr><th>Date</th><th>Student</th><th>Year / term</th><th class="sf-num">Amount</th><th>Method</th><th>Reference</th><th>Note</th><th>Status</th><th>Receipt</th></tr></thead><tbody>'+result.items.map(p=>{
  const fee=feeById.get(p.fee_record_id)||{};
  const student=studentById.get(fee.student_id);
  const reversed=isPaymentReversed(p);
  const when=p.paid_at?new Date(p.paid_at).toLocaleString('en-GB'):'—';
  const noteText=p.reversal_reason?('Reversed: '+p.reversal_reason):(p.note||'—');
  return '<tr><td class="sf-num">'+esc(when)+'</td><td>'+esc(student?.full_name||'Student')+'</td><td>'+esc((fee.academic_year||'—')+' · '+(fee.term||'—'))+'</td><td class="sf-num">'+esc(money(p.amount))+'</td><td>'+esc(String(p.payment_method||'other').replaceAll('_',' '))+'</td><td>'+esc(p.reference||'—')+'</td><td>'+esc(noteText)+'</td><td>'+esc(reversed?'Reversed':'Posted')+'</td><td><div class="sf-row-actions"><button type="button" class="secondary btn-sm" data-download-payment-pdf="'+esc(p.id)+'">Download PDF</button><button type="button" class="secondary btn-sm" data-print-payment="'+esc(p.id)+'">Print</button></div></td></tr>';
 }).join('')+'</tbody></table></div>';
}
['feePayFilterStatus','feePayFilterTerm'].forEach(id=>{
 $(id)?.addEventListener('change',renderFeePaymentHistory);
});
['feePayDateFrom','feePayDateTo'].forEach(id=>{
 $(id)?.addEventListener('change',()=>{
  const hasAny=Boolean($('feePayDateFrom')?.value||$('feePayDateTo')?.value);
  setPresetGroupActive('[data-fee-pay-preset]',hasAny?'':'all');
  renderFeePaymentHistory();
 });
});
document.querySelectorAll('[data-fee-pay-preset]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const preset=btn.dataset.feePayPreset||'all';
  const {dateFrom,dateTo}=computeDateRangePreset(preset);
  if($('feePayDateFrom'))$('feePayDateFrom').value=dateFrom;
  if($('feePayDateTo'))$('feePayDateTo').value=dateTo;
  setPresetGroupActive('[data-fee-pay-preset]',preset);
  renderFeePaymentHistory();
 });
});
$('feePayFilterResetBtn')?.addEventListener('click',resetSchoolFeePaymentFilters);
$('feePaymentHistory')?.addEventListener('click',e=>{
 if(e.target.closest('[data-reset-fee-pay-filters]'))resetSchoolFeePaymentFilters();
});

function renderFees(){
 if(!canManageStaffFees())return;
 const year=$('feeFilterYear')?.value||'all';
 const term=$('feeFilterTerm')?.value||'all';
 const classFilter=$('feeFilterClass')?.value||'all';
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

 const scopedRows=classFilter==='all'
  ?rows
  :rows.filter(x=>(x.student.class_id||'__unassigned__')===classFilter);

 const filtered=scopedRows.filter(x=>{
  if(statusFilter==='has_record'&&!x.hasRecord)return false;
  if(statusFilter==='debtors'&&(!x.hasRecord||x.balance<=0))return false;
  if(['paid','part_payment','unpaid'].includes(statusFilter)&&x.status!==statusFilter)return false;
  if(query){
   const hay=[x.student.full_name,x.student.student_code,classById.get(x.student.class_id)?.name,x.record?.academic_year,x.record?.term,x.record?.note].filter(Boolean).join(' ').toLowerCase();
   if(!hay.includes(query))return false;
  }
  return true;
 });

 $('feePaidCount').textContent=String(scopedRows.filter(x=>x.status==='paid').length);
 $('feePartCount').textContent=String(scopedRows.filter(x=>x.status==='part_payment').length);
 $('feeUnpaidCount').textContent=String(scopedRows.filter(x=>x.status==='unpaid').length);
 $('feeCollected').textContent=money(scopedRows.reduce((sum,x)=>sum+(x.hasRecord?x.paid:0),0));
 const classScopeLabel=classFilter==='all'?'All classes':(classById.get(classFilter)?.name||'Selected class');
 const scopeLabel=(year==='all'?'All years':year)+' · '+(term==='all'?'All terms':term)+(classFilter==='all'?'':(' · '+classScopeLabel));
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
   notice.textContent='Showing '+scopedRows.filter(x=>x.hasRecord).length+' saved fee '+(scopedRows.filter(x=>x.hasRecord).length===1?'record':'records')+' across '+scopeLabel+' (out of '+feeRecords.length+' total in your school). Records with saved fees appear first.';
   notice.classList.remove('hidden');
  }else{
   notice.classList.add('hidden');
   notice.textContent='';
  }
 }

 const fallbackYear=year!=='all'?year:(feeRecords[0]?.academic_year||currentAcademicYear());
 const fallbackTerm=term!=='all'?term:'First Term';
 const guardianByStudent=new Map();
 for(const g of guardians){
  if(!guardianByStudent.has(g.student_id)||(!guardianByStudent.get(g.student_id)?.guardian_phone&&g.guardian_phone)){
   guardianByStudent.set(g.student_id,g);
  }
 }
 $('feeList').innerHTML=filtered.map(x=>{
  const clsName=classById.get(x.student.class_id)?.name||'Class unavailable';
  const periodTag=x.record?(x.record.academic_year+' · '+x.record.term):'No fee record for current filter';
  const editYear=x.record?.academic_year||fallbackYear;
  const editTerm=x.record?.term||fallbackTerm;
  const statusLabel=x.status==='part_payment'?'Part payment':x.status==='paid'?'Paid':'Unpaid';
  const g=guardianByStudent.get(x.student.id);
  const waHref=(x.record&&x.balance>0&&typeof buildFeeReminderWhatsappUrl==='function')
   ?buildFeeReminderWhatsappUrl({student:x.student,className:clsName,guardian:g,year:editYear,term:editTerm,due:x.due,paid:x.paid,balance:x.balance})
   :'';
  const todayIso=today();
  const dueDateVal=x.record?.due_date||'';
  const isOverdue=Boolean(x.record&&x.balance>0&&dueDateVal&&dueDateVal<todayIso);
  const itemsArr=Array.isArray(x.record?.fee_items)?x.record.fee_items:[];
  const dueTag=dueDateVal?(' · Due: '+(isOverdue?'<strong style="color:var(--danger,#b91c1c)">'+esc(dueDateVal)+' (Overdue)</strong>':esc(dueDateVal))):'';
  const itemTag=itemsArr.length?('<br><small class="muted">Itemized: '+itemsArr.map(it=>esc(it.label||it.category)+' '+esc(money(it.amount))).join(' · ')+'</small>'):'';
  return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(x.student.full_name)+'</strong> <small class="muted">· '+esc(periodTag)+'</small><br><small>'+esc(x.student.student_code||'No student ID')+' · '+esc(clsName)+dueTag+'</small><br><small class="sf-num">Due: '+(x.record?esc(money(x.due)):'Not set')+' · Paid: '+esc(money(x.paid))+' · Balance: '+(x.record?esc(money(x.balance)):'Not set')+'</small><br><span class="status">'+esc(statusLabel)+'</span>'+itemTag+(x.record?.note?'<br><small>Note: '+esc(x.record.note)+'</small>':'')+'</div><div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end">'+(waHref?'<a class="sf-wa-link" href="'+esc(waHref)+'" target="_blank" rel="noopener noreferrer">WhatsApp reminder</a>':'')+(x.record?'<button type="button" class="secondary btn-sm" data-print-statement="'+esc(x.record.id)+'">Statement</button>':'')+'<button type="button" class="btn-sm" data-quick-pay="'+esc(x.student.id)+'" data-qp-year="'+esc(editYear)+'" data-qp-term="'+esc(editTerm)+'">Quick pay</button><button type="button" class="secondary btn-sm" data-fee-edit="'+esc(x.student.id)+'" data-fee-record-id="'+esc(x.record?.id||'')+'" data-fee-year="'+esc(editYear)+'" data-fee-term="'+esc(editTerm)+'" data-fee-due="'+(x.record?esc(String(x.due)):'')+'" data-fee-due-date="'+esc(dueDateVal)+'" data-fee-paid="'+esc(String(x.paid))+'" data-fee-note="'+esc(x.record?.note||'')+'">Edit</button></div></div>';
 }).join('')||'<p class="muted">No students or fee records match this filter.</p>';
 if(typeof renderBursarCommandCentre==='function')renderBursarCommandCentre();
 if(typeof renderFeeReminderBar==='function')renderFeeReminderBar(filtered,classById,guardianByStudent);
 if(typeof updateBulkFeePreview==='function')updateBulkFeePreview();
 if(typeof updateArrearsPreview==='function')updateArrearsPreview();
 if(typeof loadParentFeeProofs==='function'&&!parentFeeProofsLoadedOnce){parentFeeProofsLoadedOnce=true;loadParentFeeProofs().catch(()=>{});}
 analyticsCentre.renderModuleStrips('fees',{filteredRows:matchingRecords});
}

$('feeAutoFilterNotice')?.addEventListener('click',e=>{
 if(!e.target.closest('[data-fee-show-all]'))return;
 if($('feeFilterYear'))$('feeFilterYear').value='all';
 if($('feeFilterTerm'))$('feeFilterTerm').value='all';
 if($('feeFilterClass'))$('feeFilterClass').value='all';
 if($('feeFilterStatus'))$('feeFilterStatus').value='all';
 renderFees();
});
$('feeFilterYear')?.addEventListener('change',renderFees);
['feeFilterTerm','feeFilterClass','feeFilterStatus'].forEach(id=>$(id)?.addEventListener('change',renderFees));
$('feeSearch')?.addEventListener('input',renderFees);
$('feePaymentHistory')?.addEventListener('click',e=>{
 const pdfBtn=e.target.closest('button[data-download-payment-pdf]');
 if(pdfBtn){
  const pay=feePayments.find(p=>String(p.id)===String(pdfBtn.dataset.downloadPaymentPdf));
  const rec=pay?feeRecords.find(r=>String(r.id)===String(pay.fee_record_id)):null;
  triggerSinglePaymentReceiptPdf({payment:pay,feeRecord:rec,notify:msg});
  return;
 }
 const pBtn=e.target.closest('button[data-print-payment]');
 if(pBtn&&typeof openFeeReceiptModal==='function')openFeeReceiptModal({paymentId:pBtn.dataset.printPayment});
});
$('feeList')?.addEventListener('click',e=>{
 const qpBtn=e.target.closest('button[data-quick-pay]');
 if(qpBtn&&typeof openQuickPayModal==='function'){
  openQuickPayModal({
   studentId:qpBtn.dataset.quickPay,
   year:qpBtn.dataset.qpYear||'',
   term:qpBtn.dataset.qpTerm||'',
  });
  return;
 }
 const stBtn=e.target.closest('button[data-print-statement]');
 if(stBtn&&typeof openFeeReceiptModal==='function'){openFeeReceiptModal({feeRecordId:stBtn.dataset.printStatement});return}
 const b=e.target.closest('button[data-fee-edit]');if(!b)return;
 $('feeStudent').value=b.dataset.feeEdit;
 $('feeAcademicYear').value=b.dataset.feeYear||currentAcademicYear();
 $('feeTerm').value=['First Term','Second Term','Third Term'].includes(b.dataset.feeTerm)?b.dataset.feeTerm:'First Term';
 $('feeAmountDue').value=b.dataset.feeDue||'';
 if($('feeDueDate'))$('feeDueDate').value=b.dataset.feeDueDate||'';
 $('feeAmountPaid').value='0';
 $('feePaymentMethod').value='bank_transfer';
 $('feePaymentReference').value='';
 $('feeNote').value=b.dataset.feeNote||'';
 const recObj=b.dataset.feeRecordId?feeRecords.find(r=>String(r.id)===String(b.dataset.feeRecordId)):null;
 populateFeeFormItemInputs(Array.isArray(recObj?.fee_items)?recObj.fee_items:[]);
 $('feeForm').scrollIntoView({behavior:'smooth',block:'start'});
});

let activeFeeItemsDraft=[];
function collectFeeFormItemizedItems(){
 const otherLabel=($('itemOtherLabel')?.value||'').trim()||'Other School Charges';
 const raw=[
  {category:'tuition',label:'Tuition',amount:Number($('itemTuition')?.value||0)},
  {category:'examination',label:'Examination Fees',amount:Number($('itemExam')?.value||0)},
  {category:'uniforms',label:'Uniforms',amount:Number($('itemUniform')?.value||0)},
  {category:'books',label:'Books & Learning Materials',amount:Number($('itemBooks')?.value||0)},
  {category:'transportation',label:'Transportation',amount:Number($('itemBus')?.value||0)},
  {category:'other',label:otherLabel,amount:Number($('itemPta')?.value||0)},
 ].filter(x=>Number.isFinite(x.amount)&&x.amount>0);
 return raw.length?raw:(Array.isArray(activeFeeItemsDraft)?activeFeeItemsDraft:[]);
}
function populateFeeFormItemInputs(items=[]){
 activeFeeItemsDraft=Array.isArray(items)?items.slice():[];
 const map={tuition:'',examination:'',uniforms:'',books:'',transportation:'',other:''};
 let otherLbl='';
 for(const it of activeFeeItemsDraft){
  const cat=String(it?.category||'other').toLowerCase();
  const amt=Number(it?.amount||0);
  if(!(amt>0))continue;
  if(Object.prototype.hasOwnProperty.call(map,cat)){
   map[cat]=String((Number(map[cat]||0))+amt);
   if(cat==='other'&&it.label)otherLbl=it.label;
  }else{
   map.other=String((Number(map.other||0))+amt);
   if(it.label)otherLbl=it.label;
  }
 }
 if($('itemTuition'))$('itemTuition').value=map.tuition;
 if($('itemExam'))$('itemExam').value=map.examination;
 if($('itemUniform'))$('itemUniform').value=map.uniforms;
 if($('itemBooks'))$('itemBooks').value=map.books;
 if($('itemBus'))$('itemBus').value=map.transportation;
 if($('itemPta'))$('itemPta').value=map.other;
 if($('itemOtherLabel'))$('itemOtherLabel').value=otherLbl;
}

async function callFinanceSettingsApi(method='GET',payload=null){
 const {data:{session}}=await db.auth.getSession();
 const token=session?.access_token||'';
 if(!token)throw new Error('Your session expired. Sign in again to manage Finance Settings.');
 const headers={Authorization:'Bearer '+token};
 if(profile?.school_id)headers['x-schoolflow-school-id']=profile.school_id;
 const opts={method,headers};
 if(payload!==null){
  opts.headers['Content-Type']='application/json';
  opts.body=JSON.stringify(payload);
 }
 const res=await fetch('/api/finance/settings',opts);
 const json=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(json?.error||'Finance settings request failed.');
 return json;
}

$('feeForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!canManageStaffFees()){msg('Only authorized school administrators and finance staff can manage fee records.','error');return}
 const f=e.currentTarget;busy(f,true);
 try{
  const studentId=$('feeStudent').value,year=$('feeAcademicYear').value.trim(),term=$('feeTerm').value;
  const due=Number($('feeAmountDue').value),payment=Number($('feeAmountPaid').value);
  const dueDate=($('feeDueDate')?.value||'').trim()||null;
  const feeItems=collectFeeFormItemizedItems();
  const method=$('feePaymentMethod').value,reference=$('feePaymentReference').value.trim()||null,note=$('feeNote').value.trim()||null;
  if(!studentId||!year||!Number.isFinite(due)||due<=0||!Number.isFinite(payment)||payment<0)throw new Error('Enter a valid student, academic year, total fee due, and new payment amount.');
  const existingRec=feeRecords.find(r=>r.student_id===studentId&&String(r.academic_year||'').trim().toLowerCase()===year.toLowerCase()&&String(r.term||'').trim().toLowerCase()===term.toLowerCase());
  if(existingRec&&due<(Number(existingRec.amount_paid)||0)){
   throw new Error('Total school fees due ('+money(due)+') cannot be less than already-confirmed payments ('+money(existingRec.amount_paid)+').');
  }

  let savedViaServerMeta=false;
  if(profile?.role==='admin'||payment>0){
   const {error}=await db.rpc('schoolflow_save_fee_record',{p_student_id:studentId,p_academic_year:year,p_term:term,p_amount_due:due,p_amount_paid_now:payment,p_payment_method:method,p_reference:reference,p_note:note});
   if(error){
    if(error.code==='42883'||error.code==='PGRST202'||/schoolflow_save_fee_record/i.test(error.message||'')){
     throw new Error('The atomic fee-record database function (schoolflow_save_fee_record) is not yet deployed on this Supabase project. Apply migration 20261201100000_schoolflow_atomic_fee_record_and_payment.sql first.');
    }
    if(payment===0&&profile?.role!=='admin'){
     await callFinanceSettingsApi('POST',{action:'upsert_fee_record',student_id:studentId,academic_year:year,term,amount_due:due,due_date:dueDate,fee_items:feeItems,note});
     savedViaServerMeta=true;
    }else{
     throw error;
    }
   }
  }else{
   await callFinanceSettingsApi('POST',{action:'upsert_fee_record',student_id:studentId,academic_year:year,term,amount_due:due,due_date:dueDate,fee_items:feeItems,note});
   savedViaServerMeta=true;
  }

  if(!savedViaServerMeta&&(dueDate!==null||feeItems.length>0||existingRec?.due_date||(Array.isArray(existingRec?.fee_items)&&existingRec.fee_items.length>0))){
   await callFinanceSettingsApi('POST',{
    action:'update_fee_record_meta',
    student_id:studentId,
    academic_year:year,
    term,
    due_date:dueDate,
    fee_items:feeItems,
   }).catch(()=>{});
  }

  $('feeAmountPaid').value='0';$('feePaymentReference').value='';
  analyticsCentre.invalidate(['fees','finance']);
  await loadFeeRecords();
  if($('feeFilterYear')&&[...$('feeFilterYear').options].some(o=>o.value===year))$('feeFilterYear').value=year;
  if($('feeFilterTerm'))$('feeFilterTerm').value=term;
  renderFees();
  msg(payment>0?'Fee record and payment receipt saved.':'Fee record saved and synced to Parent Portal.','success');
  if(typeof loadFinanceFees==='function')loadFinanceFees().catch(()=>{});
  loadOverviewAnalytics().catch(()=>{});
 }catch(err){msg(err.message||'Could not save fee record and payment.','error')}
 finally{busy(f,false)}
});

/* --- Milestone 3 & Phase 5: Fee Itemization Builder, Staff Finance Settings & Reusable Fee Structures --- */
$('applyFeeItemizationBtn')?.addEventListener('click',()=>{
 const items=collectFeeFormItemizedItems();
 if(!items.length){msg('Enter at least one itemized fee component above ₦0.','error');return}
 activeFeeItemsDraft=items;
 const total=items.reduce((sum,it)=>sum+Number(it.amount||0),0);
 if($('feeAmountDue'))$('feeAmountDue').value=String(total);
 const breakdown=items.map(it=>it.label+' '+money(it.amount)).join(' + ');
 if($('feeNote'))$('feeNote').value=breakdown.slice(0,240);
 msg('Applied itemized total ('+money(total)+') across '+items.length+' fee '+(items.length===1?'category':'categories')+'.','success');
});

let staffFinanceBankDetails={bank_name:'',bank_account_name:'',bank_account_number:'',payment_instructions:''};
let staffFeeStructures=[];
let staffFeeStructDeleteArmedId='';
let activeBulkFeeItems=[];

function setFinStatus(elId,text,kind=''){
 const el=$(elId);
 if(!el)return;
 if(!text){el.classList.add('hidden');el.textContent='';return}
 el.className='message'+(kind==='error'?' error':kind==='success'?' success':'');
 el.textContent=text;
 el.classList.remove('hidden');
}

function renderBankParentPreview(){
 const box=$('finBankParentPreview');
 if(!box)return;
 const bank=($('finBankName')?.value||'').trim();
 const accName=($('finBankAccountName')?.value||'').trim();
 const accNo=($('finBankAccountNumber')?.value||'').trim();
 const instr=($('finPaymentInstructions')?.value||'').trim();
 if(!bank&&!accName&&!accNo&&!instr){
  box.innerHTML='<span class="sf-finset-preview-label">Parent dashboard preview</span><p class="muted" style="margin:4px 0 0">No bank details configured yet. Parents will see a notice to contact the school bursar for payment instructions.</p>';
  return;
 }
 box.innerHTML='<span class="sf-finset-preview-label">Parent dashboard preview</span>'
  +(bank||accName||accNo?'<div class="sf-finset-preview-bank"><div><strong>'+esc(bank||'Bank not specified')+'</strong>'+(accName?' · '+esc(accName):'')+'</div>'+(accNo?'<div class="sf-num">Account: <strong>'+esc(accNo)+'</strong></div>':'')+'</div>':'')
  +(instr?'<p class="sf-finset-preview-instr">'+esc(instr)+'</p>':'');
}

['finBankName','finBankAccountName','finBankAccountNumber','finPaymentInstructions'].forEach(id=>{
 $(id)?.addEventListener('input',renderBankParentPreview);
});

function collectFeeStructureItems(){
 const otherLabel=($('feeStructOtherLabel')?.value||'').trim()||'Other School Charges';
 return [
  {category:'tuition',label:'Tuition',amount:Number($('feeStructTuition')?.value||0)},
  {category:'examination',label:'Examination Fees',amount:Number($('feeStructExam')?.value||0)},
  {category:'uniforms',label:'Uniforms',amount:Number($('feeStructUniform')?.value||0)},
  {category:'books',label:'Books & Learning Materials',amount:Number($('feeStructBooks')?.value||0)},
  {category:'transportation',label:'Transportation',amount:Number($('feeStructTransport')?.value||0)},
  {category:'other',label:otherLabel,amount:Number($('feeStructOther')?.value||0)},
 ].filter(x=>Number.isFinite(x.amount)&&x.amount>0);
}

function updateFeeStructComputedTotal(){
 const items=collectFeeStructureItems();
 const total=items.reduce((sum,it)=>sum+Number(it.amount||0),0);
 const el=$('feeStructComputedTotal');
 if(el)el.textContent=money(total);
}

['feeStructTuition','feeStructExam','feeStructUniform','feeStructBooks','feeStructTransport','feeStructOther'].forEach(id=>{
 $(id)?.addEventListener('input',updateFeeStructComputedTotal);
});

function resetFeeStructureForm(){
 if($('feeStructId'))$('feeStructId').value='';
 if($('feeStructName'))$('feeStructName').value='';
 if($('feeStructClass'))$('feeStructClass').value='all';
 if($('feeStructYear'))$('feeStructYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
 if($('feeStructTerm'))$('feeStructTerm').value='First Term';
 if($('feeStructDueDate'))$('feeStructDueDate').value='';
 if($('feeStructNotes'))$('feeStructNotes').value='';
 ['feeStructTuition','feeStructExam','feeStructUniform','feeStructBooks','feeStructTransport','feeStructOther','feeStructOtherLabel'].forEach(id=>{if($(id))$(id).value='';});
 if($('saveFeeStructBtn'))$('saveFeeStructBtn').textContent='Save fee structure';
 $('cancelFeeStructEditBtn')?.classList.add('hidden');
 updateFeeStructComputedTotal();
}

function populateBulkFeeStructureSelect(){
 const sel=$('bulkFeeStructureSelect');
 if(!sel)return;
 const prev=sel.value;
 sel.innerHTML='<option value="">Custom fee amount (enter manually below)</option>'+staffFeeStructures.map(st=>{
  const clsName=st.class_id?(classes.find(c=>c.id===st.class_id)?.name||'Selected class'):'All classes';
  return '<option value="'+esc(st.id)+'">'+esc(st.name)+' · '+esc(clsName)+' · '+esc(money(st.total_amount))+(st.due_date?' (Due '+esc(st.due_date)+')':'')+'</option>';
 }).join('');
 if(prev&&staffFeeStructures.some(s=>s.id===prev))sel.value=prev;
}

function renderStaffFeeStructures(){
 const list=$('feeStructuresList');
 const badge=$('feeStructuresCountBadge');
 if(badge)badge.textContent=staffFeeStructures.length+(staffFeeStructures.length===1?' structure':' structures');
 populateBulkFeeStructureSelect();
 if(!list)return;
 if(!staffFeeStructures.length){
  list.innerHTML='<div class="sf-empty-state"><p class="muted" style="margin:0">No itemized fee structures saved yet. Build one above to standardize term charges (Tuition, Exams, Uniforms, Books, Transportation, Other) and apply them to students or entire classes in one click.</p></div>';
  return;
 }
 const classById=new Map(classes.map(c=>[c.id,c]));
 list.innerHTML=staffFeeStructures.map(st=>{
  const clsName=st.class_id?(classById.get(st.class_id)?.name||'Class'):'All active classes';
  const items=Array.isArray(st.fee_items)?st.fee_items:[];
  const armed=staffFeeStructDeleteArmedId===st.id;
  return '<div class="item sf-finset-struct-item"><div style="flex:1;min-width:0"><strong>'+esc(st.name)+'</strong> <small class="muted">· '+esc(st.academic_year)+' · '+esc(st.term)+' · '+esc(clsName)+'</small><div class="sf-finset-struct-meta"><strong class="sf-num">'+esc(money(st.total_amount))+'</strong>'+(st.due_date?' <span>· Due '+esc(st.due_date)+'</span>':'')+'</div>'+(items.length?'<div class="sf-finset-struct-items">'+items.map(it=>'<span class="sf-finset-cat-line">'+esc(it.label||it.category)+': <strong class="sf-num">'+esc(money(it.amount))+'</strong></span>').join(' · ')+'</div>':'')+(st.notes?'<small class="muted">'+esc(st.notes)+'</small>':'')+'</div><div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end;gap:6px"><button type="button" class="secondary btn-sm" data-struct-load-single="'+esc(st.id)+'">Load in fee form</button><button type="button" class="btn-sm" data-struct-apply-bulk="'+esc(st.id)+'">Apply to class</button><button type="button" class="secondary btn-sm" data-struct-edit="'+esc(st.id)+'">Edit</button><button type="button" class="secondary btn-sm'+(armed?' danger':'')+'" data-struct-delete="'+esc(st.id)+'">'+(armed?'Confirm delete':'Delete')+'</button></div></div>';
 }).join('');
}

async function loadStaffFinanceSettings(){
 if(!canManageStaffFees())return;
 const list=$('feeStructuresList');
 if(list&&!staffFeeStructures.length){
  list.innerHTML='<p class="muted">Loading school finance settings and fee structures…</p>';
 }
 try{
  const data=await callFinanceSettingsApi('GET');
  staffFinanceBankDetails=data.bankDetails||staffFinanceBankDetails;
  staffFeeStructures=Array.isArray(data.feeStructures)?data.feeStructures:[];
  if($('finBankName'))$('finBankName').value=staffFinanceBankDetails.bank_name||'';
  if($('finBankAccountName'))$('finBankAccountName').value=staffFinanceBankDetails.bank_account_name||'';
  if($('finBankAccountNumber'))$('finBankAccountNumber').value=staffFinanceBankDetails.bank_account_number||'';
  if($('finPaymentInstructions'))$('finPaymentInstructions').value=staffFinanceBankDetails.payment_instructions||'';
  if($('feeStructYear')&&!$('feeStructYear').value)$('feeStructYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
  renderBankParentPreview();
  renderStaffFeeStructures();
  const badge=$('finSettingsStorageBadge');
  if(badge){
   badge.textContent=data.storageMode==='fallback'?'Preview storage (apply Staging SQL)':'Database synced';
   badge.classList.remove('hidden');
  }
 }catch(err){
  setFinStatus('staffBankSettingsStatus',err.message||'Could not load school finance settings.','error');
  if(list)list.innerHTML='<p class="muted">Could not load fee structures right now. Click Refresh settings to retry.</p>';
 }
}

$('refreshFinanceSettingsBtn')?.addEventListener('click',()=>{
 loadStaffFinanceSettings().then(()=>msg('Finance settings refreshed.','success')).catch(()=>{});
});

$('staffBankSettingsForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!canManageStaffFees()){setFinStatus('staffBankSettingsStatus','Only authorized finance staff can update school bank details.','error');return}
 const f=e.currentTarget;busy(f,true);
 setFinStatus('staffBankSettingsStatus','Saving school bank details and payment instructions…');
 try{
  const payload={
   action:'save_bank_details',
   bank_name:($('finBankName')?.value||'').trim(),
   bank_account_name:($('finBankAccountName')?.value||'').trim(),
   bank_account_number:($('finBankAccountNumber')?.value||'').trim(),
   payment_instructions:($('finPaymentInstructions')?.value||'').trim(),
  };
  const out=await callFinanceSettingsApi('POST',payload);
  staffFinanceBankDetails=out.bankDetails||payload;
  renderBankParentPreview();
  setFinStatus('staffBankSettingsStatus',out.message||'School bank details & payment instructions saved. Parents will see these updates automatically.','success');
  msg('School bank details updated.','success');
 }catch(err){
  setFinStatus('staffBankSettingsStatus',err.message||'Could not save bank details.','error');
 }finally{
  busy(f,false);
 }
});

$('feeStructureForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!canManageStaffFees()){setFinStatus('feeStructureStatus','Only authorized finance staff can manage fee structures.','error');return}
 const items=collectFeeStructureItems();
 if(!items.length){
  setFinStatus('feeStructureStatus','Enter an amount above ₦0 for at least one fee category (Tuition, Exams, Uniforms, Books, Transportation, or Other).','error');
  return;
 }
 const f=e.currentTarget;busy(f,true);
 setFinStatus('feeStructureStatus','Saving itemized fee structure…');
 try{
  const id=($('feeStructId')?.value||'').trim()||undefined;
  const payload={
   action:'save_fee_structure',
   id,
   name:($('feeStructName')?.value||'').trim(),
   class_id:$('feeStructClass')?.value||'all',
   academic_year:($('feeStructYear')?.value||'').trim(),
   term:$('feeStructTerm')?.value||'First Term',
   due_date:($('feeStructDueDate')?.value||'').trim()||null,
   notes:($('feeStructNotes')?.value||'').trim()||null,
   fee_items:items,
  };
  const out=await callFinanceSettingsApi('POST',payload);
  if(out.feeStructure){
   const idx=staffFeeStructures.findIndex(s=>s.id===out.feeStructure.id);
   if(idx>=0)staffFeeStructures[idx]=out.feeStructure;
   else staffFeeStructures.unshift(out.feeStructure);
  }
  resetFeeStructureForm();
  renderStaffFeeStructures();
  setFinStatus('feeStructureStatus',out.message||(id?'Fee structure updated.':'Itemized fee structure saved.'),'success');
  msg(id?'Fee structure updated.':'Itemized fee structure saved.','success');
 }catch(err){
  setFinStatus('feeStructureStatus',err.message||'Could not save fee structure.','error');
 }finally{
  busy(f,false);
 }
});

$('cancelFeeStructEditBtn')?.addEventListener('click',()=>{
 resetFeeStructureForm();
 setFinStatus('feeStructureStatus','');
});

$('feeStructuresList')?.addEventListener('click',async e=>{
 const loadBtn=e.target.closest('button[data-struct-load-single]');
 if(loadBtn){
  const st=staffFeeStructures.find(s=>s.id===loadBtn.dataset.structLoadSingle);
  if(!st)return;
  if($('feeAcademicYear'))$('feeAcademicYear').value=st.academic_year||currentAcademicYear();
  if($('feeTerm'))$('feeTerm').value=st.term||'First Term';
  if($('feeAmountDue'))$('feeAmountDue').value=String(st.total_amount||'');
  if($('feeDueDate'))$('feeDueDate').value=st.due_date||'';
  const items=Array.isArray(st.fee_items)?st.fee_items:[];
  populateFeeFormItemInputs(items);
  const breakdown=items.map(it=>(it.label||it.category)+' '+money(it.amount)).join(' + ');
  if($('feeNote'))$('feeNote').value=(st.name+(breakdown?' — '+breakdown:'')).slice(0,240);
  if($('feeItemizeDetails'))$('feeItemizeDetails').open=true;
  $('feeForm')?.scrollIntoView({behavior:'smooth',block:'start'});
  msg('Loaded "'+st.name+'" into the student fee form. Select a student and save.','success');
  return;
 }
 const bulkBtn=e.target.closest('button[data-struct-apply-bulk]');
 if(bulkBtn){
  const st=staffFeeStructures.find(s=>s.id===bulkBtn.dataset.structApplyBulk);
  if(!st)return;
  if($('bulkFeeDetails'))$('bulkFeeDetails').open=true;
  if($('bulkFeeStructureSelect'))$('bulkFeeStructureSelect').value=st.id;
  applyFeeStructureToBulkForm(st);
  $('bulkFeeDetails')?.scrollIntoView({behavior:'smooth',block:'start'});
  msg('Loaded "'+st.name+'" into Bulk Assign Class Fees. Review and click Assign fees to class.','success');
  return;
 }
 const editBtn=e.target.closest('button[data-struct-edit]');
 if(editBtn){
  const st=staffFeeStructures.find(s=>s.id===editBtn.dataset.structEdit);
  if(!st)return;
  if($('feeStructId'))$('feeStructId').value=st.id;
  if($('feeStructName'))$('feeStructName').value=st.name||'';
  if($('feeStructClass'))$('feeStructClass').value=st.class_id||'all';
  if($('feeStructYear'))$('feeStructYear').value=st.academic_year||currentAcademicYear();
  if($('feeStructTerm'))$('feeStructTerm').value=st.term||'First Term';
  if($('feeStructDueDate'))$('feeStructDueDate').value=st.due_date||'';
  if($('feeStructNotes'))$('feeStructNotes').value=st.notes||'';
  ['feeStructTuition','feeStructExam','feeStructUniform','feeStructBooks','feeStructTransport','feeStructOther','feeStructOtherLabel'].forEach(id=>{if($(id))$(id).value='';});
  for(const it of (Array.isArray(st.fee_items)?st.fee_items:[])){
   if(it.category==='tuition'&&$('feeStructTuition'))$('feeStructTuition').value=String(it.amount);
   else if(it.category==='examination'&&$('feeStructExam'))$('feeStructExam').value=String(it.amount);
   else if(it.category==='uniforms'&&$('feeStructUniform'))$('feeStructUniform').value=String(it.amount);
   else if(it.category==='books'&&$('feeStructBooks'))$('feeStructBooks').value=String(it.amount);
   else if(it.category==='transportation'&&$('feeStructTransport'))$('feeStructTransport').value=String(it.amount);
   else{
    if($('feeStructOther'))$('feeStructOther').value=String((Number($('feeStructOther').value||0))+(Number(it.amount||0)));
    if($('feeStructOtherLabel')&&it.label)$('feeStructOtherLabel').value=it.label;
   }
  }
  updateFeeStructComputedTotal();
  if($('saveFeeStructBtn'))$('saveFeeStructBtn').textContent='Update fee structure';
  $('cancelFeeStructEditBtn')?.classList.remove('hidden');
  $('feeStructureForm')?.scrollIntoView({behavior:'smooth',block:'start'});
  return;
 }
 const delBtn=e.target.closest('button[data-struct-delete]');
 if(delBtn){
  const id=delBtn.dataset.structDelete;
  if(staffFeeStructDeleteArmedId!==id){
   staffFeeStructDeleteArmedId=id;
   renderStaffFeeStructures();
   return;
  }
  staffFeeStructDeleteArmedId='';
  delBtn.disabled=true;
  try{
   await callFinanceSettingsApi('POST',{action:'delete_fee_structure',id});
   staffFeeStructures=staffFeeStructures.filter(s=>s.id!==id);
   if($('feeStructId')?.value===id)resetFeeStructureForm();
   renderStaffFeeStructures();
   msg('Fee structure deleted.','success');
  }catch(err){
   setFinStatus('feeStructureStatus',err.message||'Could not delete fee structure.','error');
   renderStaffFeeStructures();
  }
 }
});

function applyFeeStructureToBulkForm(st){
 if(!st){activeBulkFeeItems=[];return;}
 activeBulkFeeItems=Array.isArray(st.fee_items)?st.fee_items.slice():[];
 if($('bulkFeeClass'))$('bulkFeeClass').value=st.class_id||'all';
 if($('bulkFeeYear'))$('bulkFeeYear').value=st.academic_year||currentAcademicYear();
 if($('bulkFeeTerm'))$('bulkFeeTerm').value=st.term||'First Term';
 if($('bulkFeeAmountDue'))$('bulkFeeAmountDue').value=String(st.total_amount||'');
 if($('bulkFeeDueDate'))$('bulkFeeDueDate').value=st.due_date||'';
 const breakdown=activeBulkFeeItems.map(it=>(it.label||it.category)+' '+money(it.amount)).join(' + ');
 if($('bulkFeeNote'))$('bulkFeeNote').value=(st.name+(breakdown?' — '+breakdown:'')).slice(0,240);
 if(typeof updateBulkFeePreview==='function')updateBulkFeePreview();
}

$('bulkFeeStructureSelect')?.addEventListener('change',e=>{
 const id=e.target.value;
 if(!id){activeBulkFeeItems=[];return;}
 const st=staffFeeStructures.find(s=>s.id===id);
 if(st)applyFeeStructureToBulkForm(st);
});

let parentFeeProofs=[],parentFeeProofsLoadedOnce=false;
async function loadParentFeeProofs(){
 if(!canManageStaffFees())return;
 const panel=$('parentFeeProofsPanel');
 const list=$('parentFeeProofsList');
 if(!panel||!list)return;
 try{
  const {data:{session}}=await db.auth.getSession();
  const token=session?.access_token||'';
  if(!token)return;
  const headers={Authorization:'Bearer '+token};
  if(profile?.school_id)headers['x-schoolflow-school-id']=profile.school_id;
  const res=await fetch('/api/fees/transfer-proof',{headers});
  const json=await res.json().catch(()=>({}));
  if(!res.ok)return;
  parentFeeProofs=Array.isArray(json.proofs)?json.proofs:[];
  renderParentFeeProofs();
 }catch(_e){}
}
function renderParentFeeProofs(){
 const panel=$('parentFeeProofsPanel'),list=$('parentFeeProofsList'),badge=$('parentFeeProofCount');
 if(!panel||!list)return;
 if(!parentFeeProofs.length){
  panel.classList.add('hidden');
  if(typeof renderBursarCommandCentre==='function')renderBursarCommandCentre();
  return;
 }
 panel.classList.remove('hidden');
 const pendingCount=parentFeeProofs.filter(p=>p.status==='pending').length;
 if(badge)badge.textContent=pendingCount+' pending · '+parentFeeProofs.length+' total';
 const studentMap=new Map(students.map(s=>[s.id,s]));
 list.innerHTML=parentFeeProofs.map(p=>{
  const st=studentMap.get(p.student_id);
  const statusLabel=p.status==='approved'?'Approved & Credited':p.status==='rejected'?'Rejected':'Pending review';
  const actions=p.status==='pending'
   ?('<div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end">'
     +'<button type="button" class="btn-sm" data-proof-approve="'+esc(p.id)+'">Approve &amp; Credit '+esc(money(p.amount_ngn))+'</button>'
     +'<button type="button" class="secondary btn-sm" data-proof-reject="'+esc(p.id)+'">Reject</button>'
     +'</div>')
   :'<span class="status">'+esc(statusLabel)+'</span>';
  return '<div class="item"><div style="flex:1;min-width:0">'
   +'<strong>'+esc(st?.full_name||'Student')+' · '+esc(money(p.amount_ngn))+'</strong> <small class="muted">('+esc(p.academic_year)+' · '+esc(p.term)+')</small><br>'
   +'<small>Sender: '+esc(p.sender_name)+' ('+esc(p.sender_bank)+') · Ref: <span class="sf-mono">'+esc(p.transfer_reference)+'</span> · Date: '+esc(p.transfer_date)+'</small>'
   +(p.note?'<br><small>Parent note: '+esc(p.note)+'</small>':'')
   +(p.review_note?'<br><small>Admin note: '+esc(p.review_note)+'</small>':'')
   +'</div>'+actions+'</div>';
 }).join('');
 if(typeof renderBursarCommandCentre==='function')renderBursarCommandCentre();
}
$('refreshParentProofsBtn')?.addEventListener('click',()=>loadParentFeeProofs());
$('parentFeeProofsList')?.addEventListener('click',async e=>{
 const approveBtn=e.target.closest('button[data-proof-approve]');
 const rejectBtn=e.target.closest('button[data-proof-reject]');
 if(!approveBtn&&!rejectBtn)return;
 const proofId=(approveBtn||rejectBtn).dataset.proofApprove||(approveBtn||rejectBtn).dataset.proofReject;
 const proof=parentFeeProofs.find(p=>p.id===proofId);
 if(!proof)return;
 const btn=approveBtn||rejectBtn;
 btn.disabled=true;
 try{
  const {data:{session}}=await db.auth.getSession();
  const token=session?.access_token||'';
  if(!token)throw new Error('Please sign in again.');
  if(approveBtn){
   // Lock the transfer proof atomically on the server FIRST so concurrent clicks can never double-credit the ledger
   const res=await fetch('/api/fees/transfer-proof',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({action:'review',proofId:proof.id,decision:'approved',reviewNote:'Verified and credited to fee ledger'})
   });
   const j=await res.json().catch(()=>({}));
   if(!res.ok){
    if(res.status===409)await loadParentFeeProofs();
    throw new Error(j.error||'This transfer proof could not be approved.');
   }
   // Find existing fee record for this student/year/term so amount_due is preserved
   const existing=feeRecords.find(r=>r.student_id===proof.student_id&&String(r.academic_year||'').trim()===String(proof.academic_year||'').trim()&&String(r.term||'').trim()===String(proof.term||'').trim());
   const amountDue=Math.max(Number(existing?.amount_due||0),Number(proof.amount_ngn||0));
   const {error}=await db.rpc('schoolflow_save_fee_record',{
    p_student_id:proof.student_id,
    p_academic_year:proof.academic_year,
    p_term:proof.term,
    p_amount_due:amountDue,
    p_amount_paid_now:Number(proof.amount_ngn),
    p_payment_method:'bank_transfer',
    p_reference:proof.transfer_reference,
    p_note:(existing?.note?(existing.note+' · '):'')+'Parent bank transfer ('+proof.sender_name+', '+proof.sender_bank+')'
   });
   if(error){
    await loadParentFeeProofs();
    throw new Error('Transfer proof marked approved, but crediting the fee ledger failed ('+(error.message||'database error')+'). Please record ref '+proof.transfer_reference+' manually.');
   }
   analyticsCentre.invalidate(['fees','finance']);
   await Promise.all([loadFeeRecords(),loadParentFeeProofs()]);
   renderFees();
   msg('Approved transfer proof and credited '+money(proof.amount_ngn)+' with receipt ref '+proof.transfer_reference+'.','success');
  }else{
   const res=await fetch('/api/fees/transfer-proof',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({action:'review',proofId:proof.id,decision:'rejected',reviewNote:'Transfer could not be verified — please check reference and resubmit'})
   });
   const j=await res.json().catch(()=>({}));
   if(!res.ok)throw new Error(j.error||'Could not reject transfer proof.');
   await loadParentFeeProofs();
   msg('Transfer proof marked as rejected.','');
  }
 }catch(err){
  msg(err.message||'Could not process transfer proof.','error');
 }finally{
  btn.disabled=false;
 }
});

/* --- Carry Forward Unpaid Arrears --- */
function arrearsStatus(t,type=''){
 const el=$('arrearsCarryStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Arrears update failed':'Fee arrears updated',key:'arrears-status'});
 }
}
function getCarryForwardCandidates(){
 const fromYear=($('arrearsFromYear')?.value||'').trim();
 const fromTerm=$('arrearsFromTerm')?.value||'First Term';
 const toYear=($('arrearsToYear')?.value||'').trim();
 const toTerm=$('arrearsToTerm')?.value||'Second Term';
 if(!fromYear||!toYear||(fromYear===toYear&&fromTerm===toTerm))return [];
 const activeIds=new Set(students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted').map(s=>s.id));
 return feeRecords.filter(r=>{
  if(!activeIds.has(r.student_id))return false;
  if(String(r.academic_year||'').trim().toLowerCase()!==fromYear.toLowerCase())return false;
  if(String(r.term||'').trim().toLowerCase()!==fromTerm.toLowerCase())return false;
  const bal=Math.max(0,(Number(r.amount_due)||0)-(Number(r.amount_paid)||0));
  return bal>0;
 }).map(r=>({
  studentId:r.student_id,
  balance:Math.round(Math.max(0,(Number(r.amount_due)||0)-(Number(r.amount_paid)||0))*100)/100
 }));
}
function updateArrearsPreview(){
 const preview=$('arrearsPreviewText'),btn=$('runArrearsCarryBtn');
 if(!preview||!btn)return;
 if($('arrearsFromYear')&&!$('arrearsFromYear').value)$('arrearsFromYear').value=currentAcademicYear();
 if($('arrearsToYear')&&!$('arrearsToYear').value)$('arrearsToYear').value=currentAcademicYear();
 const fromYear=($('arrearsFromYear')?.value||'').trim();
 const fromTerm=$('arrearsFromTerm')?.value||'First Term';
 const toYear=($('arrearsToYear')?.value||'').trim();
 const toTerm=$('arrearsToTerm')?.value||'Second Term';
 if(!fromYear||!toYear){
  preview.textContent='Enter both source and target academic years.';
  btn.disabled=true;return;
 }
 if(fromYear===toYear&&fromTerm===toTerm){
  preview.textContent='Source term and target term must be different.';
  btn.disabled=true;return;
 }
 const list=getCarryForwardCandidates();
 if(!list.length){
  preview.textContent='No active students have unpaid arrears in '+fromYear+' · '+fromTerm+'.';
  btn.disabled=true;return;
 }
 const totalArrears=list.reduce((s,x)=>s+x.balance,0);
 preview.textContent='Found '+list.length+' student'+(list.length===1?'':'s')+' with '+money(totalArrears)+' total unpaid arrears in '+fromYear+' · '+fromTerm+'. Ready to add into '+toYear+' · '+toTerm+'.';
 btn.disabled=false;
}
['arrearsFromYear','arrearsFromTerm','arrearsToYear','arrearsToTerm'].forEach(id=>{
 $(id)?.addEventListener('input',updateArrearsPreview);
 $(id)?.addEventListener('change',updateArrearsPreview);
});
$('runArrearsCarryBtn')?.addEventListener('click',async()=>{
 if(profile?.role!=='admin'){arrearsStatus('Only the school administrator can carry forward arrears.','error');return}
 const fromYear=($('arrearsFromYear')?.value||'').trim();
 const fromTerm=$('arrearsFromTerm')?.value||'First Term';
 const toYear=($('arrearsToYear')?.value||'').trim();
 const toTerm=$('arrearsToTerm')?.value||'Second Term';
 const list=getCarryForwardCandidates();
 if(!list.length){arrearsStatus('No unpaid arrears to carry forward.','error');return}
 const totalArrears=list.reduce((s,x)=>s+x.balance,0);
 if(!confirm('Carry forward '+money(totalArrears)+' across '+list.length+' student(s) from '+fromYear+' '+fromTerm+' into '+toYear+' '+toTerm+'?'))return;
 const btn=$('runArrearsCarryBtn');
 btn.disabled=true;
 arrearsStatus('Carrying forward arrears for '+list.length+' student(s)…');
 let okCount=0,failCount=0;
 try{
  for(const item of list){
   const existingTarget=feeRecords.find(r=>r.student_id===item.studentId&&String(r.academic_year||'').trim().toLowerCase()===toYear.toLowerCase()&&String(r.term||'').trim().toLowerCase()===toTerm.toLowerCase());
   const marker='Arrears from '+fromYear+' '+fromTerm;
   if(existingTarget&&String(existingTarget.note||'').includes(marker)){
    continue; // Prevent duplicate carry-forward
   }
   const nextDue=(Number(existingTarget?.amount_due)||0)+item.balance;
   const nextNote=(existingTarget?.note?(existingTarget.note+' + '):'')+marker+' ('+money(item.balance)+')';
   const {error}=await db.rpc('schoolflow_save_fee_record',{
    p_student_id:item.studentId,
    p_academic_year:toYear,
    p_term:toTerm,
    p_amount_due:nextDue,
    p_amount_paid_now:0,
    p_payment_method:'other',
    p_reference:null,
    p_note:nextNote.slice(0,240)
   });
   if(error)failCount++;
   else okCount++;
  }
  analyticsCentre.invalidate(['fees','finance']);
  await loadFeeRecords();
  renderFees();
  arrearsStatus('Carried forward arrears for '+okCount+' student'+(okCount===1?'':'s')+(failCount?' ('+failCount+' skipped/failed)':'')+' into '+toYear+' · '+toTerm+'.',failCount?'':'success');
  msg('Carried forward arrears for '+okCount+' student'+(okCount===1?'':'s')+'.','success');
 }catch(err){
  arrearsStatus(err.message||'Could not complete arrears carry-forward.','error');
 }finally{
  updateArrearsPreview();
 }
});
function renderIntake(){const assignedClass=classes.find(c=>c.teacher_id===user?.id);const rows=students.filter(s=>assignedClass&&s.class_id===assignedClass.id&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));$('intakeCount').textContent=rows.length+' students';$('intakeList').innerHTML=rows.map(s=>{const photo=sanitizeStudentPhotoSource(s.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,s.id);const av=photo?'<img class="sf-dir-avatar" src="'+esc(photo)+'" alt="'+esc(s.full_name)+'" loading="lazy">':'<span class="sf-dir-avatar sf-dir-avatar--initials" aria-hidden="true">'+esc(getStudentInitials(s.full_name))+'</span>';return '<div class="item"><div class="sf-dir-student-wrap">'+av+'<div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Student ID pending')+' · '+esc(assignedClass.name)+'</small><br><small>Added '+esc(s.created_at?s.created_at.slice(0,10):'date unavailable')+'</small></div></div><button type="button" class="secondary" data-intake-student="'+esc(s.id)+'">View profile</button></div>'}).join('')||'<p class="muted">No students are currently assigned to your class.</p>'}
$('intakeList').addEventListener('click',async e=>{const b=e.target.closest('button[data-intake-student]');if(b)await openStudentProfile(b.dataset.intakeStudent)});
function renderClasses(){
 const teachers=staff.filter(p=>p.role==='teacher');
 const canManage=['admin','head_teacher'].includes(profile?.role);
 if($('classesListCount'))$('classesListCount').textContent=classes.length+' '+(classes.length===1?'class':'classes');
 renderClassDuplicateBanner();
 if(!classes.length){
  $('classesList').innerHTML=canManage
   ? '<div class="sf-class-empty-card"><div><strong>No classes created yet</strong><br><small class="muted">Add your own classes above, or load the standard Nigerian school levels (Pre-Nursery through SS 3) in one click.</small></div><button type="button" class="secondary btn-sm" data-seed-starter-classes="1">Add starter classes (Pre-Nursery – SS 3)</button></div>'
   : '<p class="muted">No classes created yet.</p>';
  if(typeof populateClassPromotionOptions==='function')populateClassPromotionOptions();
  analyticsCentre.renderModuleStrips('classes');
  return;
 }
 $('classesList').innerHTML=classes.map(c=>{
  const assigned=staff.find(p=>p.id===c.teacher_id);
  const activeCount=countStudentsInClass(c.id,{activeOnly:true});
  const totalCount=countStudentsInClass(c.id,{activeOnly:false});
  const countLabel=activeCount+' active student'+(activeCount===1?'':'s')+(totalCount>activeCount?' ('+totalCount+' total)':'');
  const options='<option value="">Unassigned</option>'+teachers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===c.teacher_id?'selected':'')+'>'+esc(p.full_name)+'</option>').join('');
  const manageBtns=canManage
   ? '<div class="sf-class-item-actions"><button type="button" class="secondary btn-sm" data-edit-class="'+esc(c.id)+'">Edit</button><button type="button" class="sf-btn-danger-ghost btn-sm" data-delete-class="'+esc(c.id)+'">Delete</button></div>'
   : '<span class="status">Active</span>';
  const teacherControls=canManage
   ? '<div class="row" style="flex:1;min-width:220px;gap:8px;align-items:end"><div class="field" style="flex:1;margin:0"><label for="teacher-'+esc(c.id)+'">Assigned teacher</label><select id="teacher-'+esc(c.id)+'" data-class-teacher="'+esc(c.id)+'">'+options+'</select></div><button type="button" class="secondary btn-sm" data-assign-class-teacher="'+esc(c.id)+'">Save teacher</button></div>'
   : '';
  const assignedSubjectsCount=(typeof acadSubjectAssignments!=='undefined'&&Array.isArray(acadSubjectAssignments))
   ?acadSubjectAssignments.filter(a=>a.class_id===c.id).length
   :0;
  const subjectSuffix=assignedSubjectsCount>0?(' · '+assignedSubjectsCount+' subject'+(assignedSubjectsCount===1?'':'s')):'';
  return '<div class="item"><div style="flex:1;min-width:200px"><strong>'+esc(c.name)+'</strong><br><small>'+esc(countLabel+subjectSuffix)+' · '+esc(assigned?.full_name||'Teacher unassigned')+'</small></div>'+teacherControls+manageBtns+'</div>';
 }).join('');
 if(typeof populateClassPromotionOptions==='function')populateClassPromotionOptions();
 analyticsCentre.renderModuleStrips('classes');
}

function editClassStatus(t,type=''){
 const el=$('editClassStatus');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}
function openEditClassModal(classId){
 const target=classes.find(c=>c.id===classId);
 if(!target)return;
 if(!['admin','head_teacher'].includes(profile?.role)){msg('Only school leadership can edit classes.','error');return}
 editClassStatus('');
 if($('editClassId'))$('editClassId').value=target.id;
 if($('editClassName'))$('editClassName').value=target.name;
 if($('editClassTeacher')){
  const teachers=staff.filter(p=>p.role==='teacher');
  $('editClassTeacher').innerHTML='<option value="">Unassigned</option>'+teachers.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');
  $('editClassTeacher').value=target.teacher_id||'';
 }
 $('editClassBackdrop')?.classList.remove('hidden');
 $('editClassBackdrop')?.setAttribute('aria-hidden','false');
 $('editClassName')?.focus();
}
function closeEditClassModal(){
 $('editClassBackdrop')?.classList.add('hidden');
 $('editClassBackdrop')?.setAttribute('aria-hidden','true');
 editClassStatus('');
}
$('closeEditClassBtn')?.addEventListener('click',closeEditClassModal);
document.querySelectorAll('[data-edit-class-close]').forEach(el=>el.addEventListener('click',closeEditClassModal));
$('editClassBackdrop')?.addEventListener('click',e=>{if(e.target===$('editClassBackdrop'))closeEditClassModal()});

$('editClassForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('editClassId')?.value||'';
 const name=($('editClassName')?.value||'').trim().replace(/\s+/g,' ');
 const teacherId=$('editClassTeacher')?.value||null;
 if(!classId||!name){editClassStatus('Enter a class name.','error');return}
 const dup=findDuplicateClassMatch(rawClasses,name,classId);
 if(dup){
  editClassStatus('Another class named "'+dup.name+'" already represents this level. Choose a distinct name (for example, add an arm like A or B).','error');
  return;
 }
 const btn=$('saveEditClassBtn');
 if(btn)btn.disabled=true;
 editClassStatus('');
 try{
  const apiRes=await manageClassViaApi({action:'update',classId,name,teacherId});
  if(!apiRes){
   const {error}=await db.from('classes').update({name,teacher_id:teacherId}).eq('id',classId).eq('school_id',profile.school_id);
   if(error)throw error;
  }
  await loadClasses({allowInitialSeed:false});
  renderClasses();
  renderStudentDirectory();
  renderRegister();
  renderAdmissions();
  analyticsCentre.invalidate(['enrolment','staff']);
  closeEditClassModal();
  msg('Class updated to "'+name+'".','success');
 }catch(err){
  editClassStatus(err.message||'Could not update class.','error');
 }finally{
  if(btn)btn.disabled=false;
 }
});

function deleteClassStatus(t,type=''){
 const el=$('deleteClassStatus');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}
function openDeleteClassModal(classId){
 const target=classes.find(c=>c.id===classId);
 if(!target)return;
 if(!['admin','head_teacher'].includes(profile?.role)){msg('Only school leadership can delete classes.','error');return}
 deleteClassStatus('');
 const totalStudents=countStudentsInClass(target.id,{activeOnly:false});
 const otherClasses=classes.filter(c=>c.id!==target.id);
 if($('deleteClassId'))$('deleteClassId').value=target.id;
 if($('deleteClassSubtitle'))$('deleteClassSubtitle').textContent='Class: '+target.name;
 const reassignWrap=$('deleteClassReassignWrap');
 const reassignSelect=$('deleteClassReassign');
 const confirmBtn=$('confirmDeleteClassBtn');
 if(totalStudents>0){
  if(otherClasses.length){
   if($('deleteClassSummary'))$('deleteClassSummary').textContent='"'+target.name+'" currently has '+totalStudents+' student'+(totalStudents===1?'':'s')+'. Choose another class below to transfer them safely before deleting this class.';
   if(reassignSelect){
    reassignSelect.innerHTML='<option value="">Choose destination class</option>'+otherClasses.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
    reassignSelect.required=true;
   }
   reassignWrap?.classList.remove('hidden');
   if(confirmBtn)confirmBtn.disabled=false;
  }else{
   if($('deleteClassSummary'))$('deleteClassSummary').textContent='"'+target.name+'" currently has '+totalStudents+' student'+(totalStudents===1?'':'s')+' and is your only class. Add another class first so those students can be moved before deleting.';
   if(reassignSelect){reassignSelect.innerHTML='<option value="">No other class available</option>';reassignSelect.required=false;}
   reassignWrap?.classList.add('hidden');
   if(confirmBtn)confirmBtn.disabled=true;
  }
 }else{
  if($('deleteClassSummary'))$('deleteClassSummary').textContent='Delete "'+target.name+'" from this school? No students are assigned to this class.';
  if(reassignSelect){reassignSelect.innerHTML='<option value="">None needed</option>';reassignSelect.value='';reassignSelect.required=false;}
  reassignWrap?.classList.add('hidden');
  if(confirmBtn)confirmBtn.disabled=false;
 }
 $('deleteClassBackdrop')?.classList.remove('hidden');
 $('deleteClassBackdrop')?.setAttribute('aria-hidden','false');
}
function closeDeleteClassModal(){
 $('deleteClassBackdrop')?.classList.add('hidden');
 $('deleteClassBackdrop')?.setAttribute('aria-hidden','true');
 deleteClassStatus('');
}
$('closeDeleteClassBtn')?.addEventListener('click',closeDeleteClassModal);
document.querySelectorAll('[data-delete-class-close]').forEach(el=>el.addEventListener('click',closeDeleteClassModal));
$('deleteClassBackdrop')?.addEventListener('click',e=>{if(e.target===$('deleteClassBackdrop'))closeDeleteClassModal()});

$('deleteClassForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('deleteClassId')?.value||'';
 const target=classes.find(c=>c.id===classId);
 if(!target)return;
 const totalStudents=countStudentsInClass(target.id,{activeOnly:false});
 const reassignClassId=totalStudents>0?($('deleteClassReassign')?.value||''):null;
 if(totalStudents>0&&!reassignClassId){
  deleteClassStatus('Choose a destination class for the '+totalStudents+' student'+(totalStudents===1?'':'s')+' first.','error');
  return;
 }
 const btn=$('confirmDeleteClassBtn');
 if(btn)btn.disabled=true;
 deleteClassStatus('');
 try{
  markClassesInitialized(profile.school_id);
  const apiRes=await manageClassViaApi({action:'delete',classId,reassignClassId:reassignClassId||null});
  if(!apiRes){
   const rpcRes=await db.rpc('schoolflow_delete_class',{p_class_id:classId,p_reassign_class_id:reassignClassId||null});
   if(rpcRes.error){
    if(reassignClassId){
     const {error:mvErr}=await db.from('students').update({class_id:reassignClassId}).eq('school_id',profile.school_id).eq('class_id',classId);
     if(mvErr)throw mvErr;
    }
    const {error:delErr}=await db.from('classes').delete().eq('id',classId).eq('school_id',profile.school_id);
    if(delErr)throw delErr;
   }
  }
  await loadStudents();
  await loadClasses({allowInitialSeed:false});
  renderClasses();
  renderStudentDirectory();
  renderRegister();
  renderAdmissions();
  renderWorkspaceOverview();
  analyticsCentre.invalidate(['enrolment','staff','attendance']);
  closeDeleteClassModal();
  const movedNote=totalStudents>0?' ('+totalStudents+' student'+(totalStudents===1?'':'s')+' moved safely).':'.';
  msg('Deleted class "'+target.name+'"'+movedNote,'success');
 }catch(err){
  deleteClassStatus(err.message||'Could not delete this class.','error');
 }finally{
  if(btn)btn.disabled=false;
 }
});

$('cleanDuplicateClassesBtn')?.addEventListener('click',async e=>{
 const btn=e.currentTarget;
 if(!classDuplicateGroups.length)return;
 const totalExtra=classDuplicateGroups.reduce((sum,g)=>sum+g.duplicates.length,0);
 const confirmed=await openConfirmModal({
  title:'Merge duplicate classes?',
  message:'Merge '+totalExtra+' duplicate class record'+(totalExtra===1?'':'s')+' (such as JSS 1 / JS 1) into a single clean class per level? Any students or records attached to duplicate rows will be moved safely to the kept class.',
  confirmLabel:'Merge duplicates'
 });
 if(!confirmed)return;
 btn.disabled=true;
 try{
  const apiRes=await manageClassViaApi({action:'dedupe'});
  let removed=apiRes?.removedDuplicates||0;
  if(!apiRes){
   const rpcRes=await db.rpc('schoolflow_dedupe_school_classes',{p_school_id:profile.school_id});
   if(!rpcRes.error){
    removed=Number(rpcRes.data?.removed_duplicates||0);
   }else{
    for(const group of classDuplicateGroups){
     for(const dup of group.duplicates){
      await db.from('students').update({class_id:group.keep.id}).eq('school_id',profile.school_id).eq('class_id',dup.id);
      const {error:delErr}=await db.from('classes').delete().eq('id',dup.id).eq('school_id',profile.school_id);
      if(delErr)throw delErr;
      removed+=1;
     }
    }
   }
  }
  await loadStudents();
  await loadClasses({allowInitialSeed:false});
  renderClasses();
  renderStudentDirectory();
  renderRegister();
  renderAdmissions();
  analyticsCentre.invalidate(['enrolment','staff','attendance']);
  msg('Cleaned up '+removed+' duplicate class record'+(removed===1?'':'s')+'.','success');
 }catch(err){
  msg(err.message||'Could not merge duplicate classes.','error');
 }finally{
  btn.disabled=false;
 }
});

$('classesList').addEventListener('click',async e=>{
 const seedBtn=e.target.closest('button[data-seed-starter-classes]');
 if(seedBtn){
  if(!['admin','head_teacher'].includes(profile?.role))return;
  seedBtn.disabled=true;
  try{
   const existingKeys=new Set(rawClasses.map(c=>canonicalClassKey(c.name)));
   const toAdd=STANDARD_CLASSES.filter(name=>!existingKeys.has(canonicalClassKey(name)));
   if(toAdd.length){
    const {error}=await db.from('classes').upsert(toAdd.map(name=>({school_id:profile.school_id,name,teacher_id:null})),{onConflict:'school_id,name',ignoreDuplicates:true});
    if(error)throw error;
   }
   markClassesInitialized(profile.school_id);
   await loadClasses({allowInitialSeed:false});
   renderClasses();
   analyticsCentre.invalidate(['enrolment','staff']);
   msg('Standard classes added (Pre-Nursery – SS 3).','success');
  }catch(err){
   msg(err.message||'Could not add starter classes.','error');
  }finally{
   seedBtn.disabled=false;
  }
  return;
 }
 const editBtn=e.target.closest('button[data-edit-class]');
 if(editBtn){openEditClassModal(editBtn.dataset.editClass);return}
 const delBtn=e.target.closest('button[data-delete-class]');
 if(delBtn){openDeleteClassModal(delBtn.dataset.deleteClass);return}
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
 const confirmedAssign=await openConfirmModal({
  title:'Confirm teacher assignment',
  message:'Do you want to '+action+' this class?',
  details:[
   {label:'Class',value:targetClass.name},
   {label:'Current teacher',value:currentName},
   {label:'New teacher',value:nextName}
  ],
  confirmLabel:'Save assignment'
 });
 if(!confirmedAssign){select.value=targetClass.teacher_id||'';return}
 b.disabled=true;
 try{
  const apiRes=await manageClassViaApi({action:'update',classId,name:targetClass.name,teacherId:select.value||null});
  if(!apiRes){
   const {error}=await db.from('classes').update({teacher_id:select.value||null}).eq('id',classId).eq('school_id',profile.school_id);
   if(error)throw error;
  }
  await loadClasses({allowInitialSeed:false});renderClasses();msg('Teacher assignment saved.','success');
 }catch(err){msg(err.message||'Could not save the teacher assignment.','error')}
 finally{b.disabled=false}
});
$('staffList').addEventListener('click',async e=>{
 const b=e.target.closest('button[data-remove-teacher]');if(!b)return;
 const teacher=staff.find(p=>p.id===b.dataset.removeTeacher);
 if(!teacher)return;
 if(profile?.role!=='admin'){msg('Only the school administrator can remove a teacher.','error');return}
 const confirmedRemove=await openConfirmModal({
  title:'Remove teacher from school?',
  message:'Remove '+teacher.full_name+' from this school? They will lose staff access, their classes will become unassigned, and historical records will be retained.',
  confirmLabel:'Remove teacher',
  danger:true
 });
 if(!confirmedRemove)return;
 b.disabled=true;
 try{
  const {error}=await db.rpc('schoolflow_remove_teacher',{p_teacher_id:teacher.id});
  if(error)throw error;
  await loadStaff();await loadClasses();renderStaff();renderClasses();
  msg(teacher.full_name+' has been removed from the school. Historical records were retained.','success');
 }catch(err){msg(err.message||'Could not remove this teacher.','error')}
 finally{b.disabled=false}
});

function getFilteredDirectoryStudents(){
 const q=$('studentSearch')?.value.trim().toLowerCase()||'';
 const classId=$('directoryClass')?.value||'';
 const statusEl=$('directoryStatus');
 let status=statusEl?.value||'active';
 const scopedStudents=getSearchableStudents();
 const activeCount=scopedStudents.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted').length;
 if(status==='active'&&!q&&!classId&&activeCount===0&&scopedStudents.length>0&&statusEl){
  status='all';
  statusEl.value='all';
 }
 const guardiansByStudent=new Map();
 for(const g of guardians){
  if(!guardiansByStudent.has(g.student_id))guardiansByStudent.set(g.student_id,[]);
  guardiansByStudent.get(g.student_id).push(g);
 }
 const rows=scopedStudents.filter(s=>{
  const adm=s.admission_status||'admitted';
  if(classId&&s.class_id!==classId)return false;
  if(status==='active'&&!(s.active!==false&&adm==='admitted'))return false;
  if(status==='pending'&&adm!=='pending')return false;
  if(status==='inactive'&&!(adm!=='pending'&&(s.active===false||adm==='rejected')))return false;
  if(q){
   const cl=classes.find(c=>c.id===s.class_id);
   const gs=guardiansByStudent.get(s.id)||[];
   const hay=[s.full_name,s.student_code,cl?.name,...gs.flatMap(g=>[g.guardian_name,g.guardian_phone,g.guardian_email])].filter(Boolean).join(' ').toLowerCase();
   if(!hay.includes(q))return false;
  }
  return true;
 });
 return {rows,scopedStudents,guardiansByStudent,status};
}

const rosterSelectedStudentIds=new Set();
let rosterViewMode='list';
let rosterQrCardsRenderSeq=0;

function syncRosterViewButtons(){
 const listBtn=$('rosterViewListBtn');
 const qrBtn=$('rosterViewQrBtn');
 const isQr=rosterViewMode==='qr_cards';
 if(listBtn){
  listBtn.classList.toggle('is-active',!isQr);
  listBtn.setAttribute('aria-selected',!isQr?'true':'false');
 }
 if(qrBtn){
  qrBtn.classList.toggle('is-active',isQr);
  qrBtn.setAttribute('aria-selected',isQr?'true':'false');
 }
}

function renderRosterQrCardsView(rows){
 const host=$('studentDirectory');
 if(!host)return;
 rosterQrCardsRenderSeq++;
 host.classList.add('sf-roster-qr-grid');
 if(!rows.length){
  host.innerHTML='<p class="muted" style="grid-column:1/-1;margin:8px 0">No students match these filters.</p>';
  return;
 }
 const schoolName=(profile?.schools?.name||schoolDisplayName||'SchoolFlow').trim();
 const savedCfg=loadSchoolIdCardSettings(profile?.school_id);
 const resolvedTheme=resolveIdCardTheme(savedCfg.theme,savedCfg.customColors);
 const academicSession=admissionNumberConfigState?.config?.academicYear||getDefaultAcademicYearLabel();
 const baseStyleVars=`--qr-primary:${resolvedTheme.primary};--qr-accent:${resolvedTheme.accent};--qr-header-ink:${resolvedTheme.headerInk};--qr-primary-soft:${resolvedTheme.primarySoft}`;

 host.innerHTML=rows.map((stu,idx)=>{
  const cl=classes.find(c=>c.id===stu.class_id);
  const className=cl?.name||'Unassigned';
  const code=String(stu.student_code||'').trim();
  const qrPayload=resolveStudentQrPayload(stu);
  const shortId=qrPayload.slice(0,12);
  const photoUrl=sanitizeStudentPhotoSource(stu.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,stu.id);
  const initials=getStudentInitials(stu.full_name);
  const isChecked=rosterSelectedStudentIds.has(stu.id);
  const delayMs=Math.min(idx,12)*35;
  const avatarHtml=photoUrl
   ?`<img class="sf-qr-badge-avatar" src="${esc(photoUrl)}" alt="${esc(stu.full_name)}" loading="lazy" referrerpolicy="no-referrer">`
   :`<span class="sf-qr-badge-avatar sf-qr-badge-avatar--initials" aria-hidden="true">${esc(initials)}</span>`;
  const qrSvg=buildQrCodeSvg(qrPayload,{quietModules:2,ariaLabel:`Gate check-in QR code for ${stu.full_name||'Student'}`});
  return `
  <article class="sf-qr-badge-card${isChecked?' is-selected':''}" data-student-row="${esc(stu.id)}" style="${baseStyleVars};--qr-card-delay:${delayMs}ms">
    <div class="sf-qr-badge-head">
      <span class="sf-qr-badge-school">${esc(schoolName)}</span>
      <span class="sf-qr-badge-session">${esc(academicSession||'Student ID')}</span>
    </div>
    <div class="sf-qr-badge-body">
      <div class="sf-qr-badge-select-row">
        <label class="sf-qr-badge-select-label">
          <input type="checkbox" class="sf-roster-select-cb" data-roster-select-id="${esc(stu.id)}" aria-label="Select ${esc(stu.full_name)} for ID cards"${isChecked?' checked':''}>
          <span>Select</span>
        </label>
        <button type="button" class="secondary btn-sm" data-student-action="view" data-student-id="${esc(stu.id)}" style="min-height:26px;padding:2px 8px;font-size:11.5px">Profile</button>
      </div>
      <div class="sf-qr-badge-identity">
        ${avatarHtml}
        <div style="min-width:0;flex:1">
          <div class="sf-qr-badge-name">${esc(stu.full_name)}</div>
          <div class="sf-qr-badge-meta">${esc(className)}${code?' · '+esc(code):''}</div>
        </div>
      </div>
      <div class="sf-qr-badge-img-wrap" style="width:144px;height:144px">
        ${qrSvg}
      </div>
      <div class="sf-qr-badge-code">${esc(code?code+' · '+shortId:shortId)}</div>
      <div class="sf-qr-badge-card-actions">
        <button type="button" class="secondary btn-sm" data-student-action="download_id_pdf" data-student-id="${esc(stu.id)}">Download PDF</button>
        <button type="button" class="secondary btn-sm" data-student-action="id_card" data-student-id="${esc(stu.id)}">ID Card / Print</button>
      </div>
    </div>
  </article>`;
 }).join('');
}

function renderStudentDirectory(){
 const {rows,scopedStudents,guardiansByStudent,status}=getFilteredDirectoryStudents();
 const isTeacher=profile?.role==='teacher';
 const activeCount=scopedStudents.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted').length;
 const pendingCount=scopedStudents.filter(s=>(s.admission_status||'admitted')==='pending').length;
 const archivedCount=scopedStudents.filter(s=>(s.admission_status||'admitted')!=='pending'&&(s.active===false||(s.admission_status||'admitted')==='rejected')).length;
 const scopeWord=isTeacher?'in your class':'in school';
 $('studentCount').textContent=rows.length===scopedStudents.length?(rows.length+' students '+scopeWord):(rows.length+' of '+scopedStudents.length+' students '+scopeWord);
 syncRosterViewButtons();
 const batchIdBtn=$('openBatchIdCardsBtn');
 if(batchIdBtn){
  batchIdBtn.disabled=rows.length===0;
  batchIdBtn.textContent=rows.length>0?('Print ID cards ('+rows.length+')'):'Print ID cards';
 }
 const batchPdfBtn=$('downloadBatchIdCardsPdfBtn');
 if(batchPdfBtn){
  batchPdfBtn.disabled=rows.length===0;
  batchPdfBtn.textContent=rows.length>0?('Download ID PDF ('+rows.length+')'):'Download ID PDF';
 }
 const customizeIdBtn=$('openIdCardCustomizeBtn');
 if(customizeIdBtn){
  customizeIdBtn.classList.toggle('hidden',profile?.role!=='admin');
 }
 const notice=$('studentDirectoryNotice');
 if(notice){
  if(scopedStudents.length>0&&(pendingCount>0||archivedCount>0||rows.length<scopedStudents.length)){
   const parts=[];
   if(activeCount)parts.push(activeCount+' active');
   if(pendingCount)parts.push(pendingCount+' pending admission');
   if(archivedCount)parts.push(archivedCount+' archived/rejected');
   notice.textContent=(isTeacher?'Class total: ':'School total: ')+scopedStudents.length+' students ('+parts.join(' · ')+').'+(status!=='all'&&rows.length<scopedStudents.length?' Switch Enrollment status to "All students" to view every record.':'');
   notice.classList.remove('hidden');
  }else{
   notice.classList.add('hidden');
   notice.textContent='';
  }
 }
 const canManage=profile?.role==='admin';
 const validVisibleIds=new Set(scopedStudents.map(s=>s.id));
 for(const sid of [...rosterSelectedStudentIds]){
  if(!validVisibleIds.has(sid))rosterSelectedStudentIds.delete(sid);
 }
 const dirHost=$('studentDirectory');
 if(rosterViewMode==='qr_cards'){
  renderRosterQrCardsView(rows);
  syncRosterSelectionUi();
  return;
 }
 rosterQrCardsRenderSeq++;
 dirHost?.classList.remove('sf-roster-qr-grid');
 dirHost.innerHTML=rows.map(s=>{
  const cl=classes.find(c=>c.id===s.class_id);
  const adm=s.admission_status||'admitted';
  const gs=guardiansByStudent.get(s.id)||[];
  const guardianSummary=gs.length
   ?gs.map(g=>esc(g.guardian_name||'Guardian')+(g.guardian_phone?' · '+esc(g.guardian_phone):'')+(g.guardian_email?' · '+esc(g.guardian_email):'')+(g.guardian_user_id?' (Linked)':'')).join(' / ')
   :'No guardian record attached';
  const safePhoto=sanitizeStudentPhotoSource(s.photo_url||'',240000);
  const avatarHtml=safePhoto
   ?'<img class="sf-dir-avatar" src="'+esc(safePhoto)+'" alt="'+esc(s.full_name)+'" loading="lazy">'
   :'<span class="sf-dir-avatar sf-dir-avatar--initials" aria-hidden="true">'+esc(getStudentInitials(s.full_name))+'</span>';
  const isChecked=rosterSelectedStudentIds.has(s.id);
  return '<div class="item" data-student-row="'+esc(s.id)+'"><div class="sf-dir-student-wrap"><label class="sf-roster-select-wrap"><input type="checkbox" class="sf-roster-select-cb" data-roster-select-id="'+esc(s.id)+'" aria-label="Select '+esc(s.full_name)+' for ID cards"'+(isChecked?' checked':'')+'></label>'+avatarHtml+'<div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'No admission number')+' · '+esc(cl?.name||'Class unavailable')+'</small><br><small>Guardian: '+guardianSummary+'</small><br><small>'+(adm==='pending'?'Pending admission':adm==='rejected'?'Admission rejected':s.active?'Active enrollment':'Archived')+(s.created_at?' · Added '+esc(s.created_at.slice(0,10)):'')+'</small></div></div><div class="row" style="flex-wrap:wrap;justify-content:flex-end"><button type="button" class="secondary" data-student-action="id_card" data-student-id="'+esc(s.id)+'">ID Card</button><button type="button" class="secondary" data-student-action="download_id_pdf" data-student-id="'+esc(s.id)+'">Download ID PDF</button><button type="button" class="secondary" data-student-action="view" data-student-id="'+esc(s.id)+'">View profile</button>'+(canManage?'<button type="button" class="secondary" data-student-action="edit" data-student-id="'+esc(s.id)+'">Edit</button><button type="button" class="secondary" data-student-action="toggle" data-student-id="'+esc(s.id)+'">'+(s.active?'Archive':'Restore')+'</button>':'')+'</div></div>';
 }).join('')||'<p class="muted">No students match these filters.</p>';
 syncRosterSelectionUi();
}

document.querySelectorAll('[data-roster-view]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const next=btn.dataset.rosterView==='qr_cards'?'qr_cards':'list';
  if(next===rosterViewMode)return;
  rosterViewMode=next;
  renderStudentDirectory();
 });
});

function getSelectedRosterStudents(){
 const scoped=getSearchableStudents();
 return scoped.filter(s=>rosterSelectedStudentIds.has(s.id));
}
function syncRosterSelectionUi(){
 const bar=$('rosterSelectionBar');
 const countEl=$('rosterSelectionCount');
 const previewBtn=$('rosterSelectedPreviewQrBtn');
 const downloadBtn=$('rosterSelectedDownloadQrPdfBtn');
 const selectAllBtn=$('rosterSelectAllVisibleBtn');
 const selected=getSelectedRosterStudents();
 const {rows}=getFilteredDirectoryStudents();
 if(bar)bar.classList.toggle('hidden',selected.length===0);
 if(countEl)countEl.textContent=selected.length+' '+(selected.length===1?'student':'students')+' selected';
 if(previewBtn){
  previewBtn.disabled=selected.length===0;
  previewBtn.textContent=selected.length>0?('Preview / Print ID cards ('+selected.length+')'):'Preview / Print ID cards';
 }
 if(downloadBtn){
  downloadBtn.disabled=selected.length===0;
  downloadBtn.textContent=selected.length>0?('Download ID PDF ('+selected.length+')'):'Download ID PDF';
 }
 if(selectAllBtn){
  const allVisibleSelected=rows.length>0&&rows.every(r=>rosterSelectedStudentIds.has(r.id));
  selectAllBtn.textContent=allVisibleSelected?'All visible selected':'Select all visible ('+rows.length+')';
  selectAllBtn.disabled=rows.length===0||allVisibleSelected;
 }
}

$('studentDirectory')?.addEventListener('change',e=>{
 const cb=e.target.closest('input[data-roster-select-id]');
 if(!cb)return;
 const sid=cb.dataset.rosterSelectId;
 if(!sid)return;
 if(cb.checked)rosterSelectedStudentIds.add(sid);
 else rosterSelectedStudentIds.delete(sid);
 cb.closest('.sf-qr-badge-card')?.classList.toggle('is-selected',cb.checked);
 syncRosterSelectionUi();
});

$('rosterSelectAllVisibleBtn')?.addEventListener('click',()=>{
 const {rows}=getFilteredDirectoryStudents();
 rows.forEach(s=>rosterSelectedStudentIds.add(s.id));
 renderStudentDirectory();
});

$('rosterClearSelectionBtn')?.addEventListener('click',()=>{
 rosterSelectedStudentIds.clear();
 renderStudentDirectory();
});

$('rosterSelectedPreviewQrBtn')?.addEventListener('click',()=>{
 const selected=getSelectedRosterStudents();
 if(!selected.length){
  showToast('Select at least one student from the roster first.',{type:'warning',title:'No students selected'});
  return;
 }
 openStudentIdCardModal(selected);
});

$('rosterSelectedDownloadQrPdfBtn')?.addEventListener('click',()=>{
 const selected=getSelectedRosterStudents();
 downloadRosterIdCardsPdfDirect(selected,{
  filenameSlug:'selected-id-cards-'+selected.length,
  buttonEl:$('rosterSelectedDownloadQrPdfBtn'),
 });
});

let resultRecords=[],activeResultId=null,schoolDisplayName='SchoolFlow';
function fillResultStudentOptions(){
 const classId=$('resultClass').value;
 const eligible=students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>a.full_name.localeCompare(b.full_name));
 const options='<option value="">Choose a student</option>'+eligible.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');
 $('resultStudent').innerHTML=options;$('cardStudent').innerHTML=options;
 if($('affStudent')){
  const prevAff=$('affStudent').value;
  $('affStudent').innerHTML=options;
  if(prevAff&&eligible.some(s=>s.id===prevAff))$('affStudent').value=prevAff;
 }
}
let yearResultRecords=[];
const studentGradeBook=createGradeBookController({
 container:$('studentGradeBookSection'),
 onEditResult:(rid)=>{
  const r=yearResultRecords.find(x=>x.id===rid)||resultRecords.find(x=>x.id===rid);
  if(!r)return;
  if($('resultTerm')&&r.term&&$('resultTerm').value!==r.term){
   $('resultTerm').value=r.term;
   resultRecords=yearResultRecords.filter(x=>x.term===r.term);
   renderResults();
  }
  activeResultId=r.id;
  if($('resultCa1Score'))$('resultCa1Score').value='';
  if($('resultCa2Score'))$('resultCa2Score').value='';
  $('resultStudent').value=r.student_id;
  $('resultSubject').value=r.subject;
  $('resultCaScore').value=r.ca_score;
  $('resultCaMax').value=r.ca_max;
  $('resultExamScore').value=r.exam_score;
  $('resultExamMax').value=r.exam_max;
  $('resultRemarks').value=r.remarks||'';
  $('resultForm')?.scrollIntoView({behavior:'smooth',block:'start'});
  $('resultCaScore')?.focus();
 },
 onFocusScoreEntry:()=>{
  $('resultForm')?.scrollIntoView({behavior:'smooth',block:'start'});
  $('resultStudent')?.focus();
 },
 onExportCsv:({className,academicYear,headers,rows})=>{
  if(!rows.length){msg('No grade book entries available to export yet.','error');return}
  downloadCsv('gradebook-'+slugifyFilename((className||'class')+'-'+(academicYear||'session'))+'.csv',headers,rows);
  msg('Exported Student Grade Book ('+rows.length+' students) to CSV.','success');
 },
});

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
 if(typeof ensureGradeWeightingsLoaded==='function'){
  ensureGradeWeightingsLoaded().then(()=>{if(typeof applyClassWeightingToResultsForm==='function')applyClassWeightingToResultsForm($('resultClass')?.value||'',{overwriteMax:!activeResultId});}).catch(()=>{});
 }
 if(typeof applyClassWeightingToResultsForm==='function'){
  applyClassWeightingToResultsForm(classId,{overwriteMax:!activeResultId});
 }
 if(!classId||!year){yearResultRecords=[];resultRecords=[];renderResults();return}
 const {data,error}=await db.from('student_results').select('id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,updated_at').eq('school_id',profile.school_id).eq('class_id',classId).eq('academic_year',year).order('subject');
 if(error)throw error;
 yearResultRecords=data||[];
 resultRecords=yearResultRecords.filter(r=>r.term===term);
 renderResults();
 if(typeof syncAffectiveFormForSelectedStudent==='function')syncAffectiveFormForSelectedStudent().catch(()=>{});
 if(typeof loadReportCardPublishBar==='function')loadReportCardPublishBar(classId,year,term).catch(()=>{});
}
function gradeFromPercent(pct){
 return gradeForPercentage(pct,typeof activeGradingScale!=='undefined'?activeGradingScale:DEFAULT_GRADING_SCALE);
}
function suggestSubjectRemark(pct){
 const n=Number(pct);
 if(!Number.isFinite(n))return '';
 if(n>=80)return 'Excellent mastery of the subject. Keep it up!';
 if(n>=70)return 'Very good performance; shows strong understanding.';
 if(n>=60)return 'Good effort; consistent practice will lift this to distinction.';
 if(n>=50)return 'Fair performance; more revision and class participation recommended.';
 if(n>=40)return 'Passable, but requires closer attention and extra study.';
 return 'Needs urgent improvement and structured revision support.';
}
function suggestTermRemarksFromAvg(avg,term=''){
 const n=Number(avg);
 const isThird=String(term).toLowerCase().includes('third');
 if(!Number.isFinite(n)){
  return {
   teacher:'An attentive student who participates well in class activities.',
   principal:'Keep working hard and stay focused throughout the academic session.'
  };
 }
 if(n>=80){
  return {
   teacher:'An outstanding and disciplined learner with excellent academic consistency.',
   principal:isThird?'Distinguished performance all year. Promoted to the next class with commendation.':'An exemplary result. Maintain this standard of excellence.'
  };
 }
 if(n>=70){
  return {
   teacher:'Very good term performance. Demonstrates strong focus and initiative in class.',
   principal:isThird?'Very commendable result. Promoted to the next class.':'Well done! Keep aiming even higher next term.'
  };
 }
 if(n>=60){
  return {
   teacher:'A good and steady performance. Greater consistency across subjects will yield top honours.',
   principal:isThird?'Good overall progress. Promoted to the next class.':'Encouraging performance. Put in a little more effort next term.'
  };
 }
 if(n>=50){
  return {
   teacher:'Satisfactory effort this term. Regular revision and homework follow-through will help.',
   principal:isThird?'Satisfactory performance. Promoted to the next class.':'Average performance; there is clear room for improvement.'
  };
 }
 if(n>=45){
  return {
   teacher:'Fair attempt, but struggles in core subjects. Extra guided practice is strongly advised.',
   principal:isThird?'Borderline average. Promoted on trial — close parental and teacher supervision advised.':'Needs stronger commitment to classwork and daily study.'
  };
 }
 return {
  teacher:'Below expected benchmark this term. Immediate remedial coaching and parent follow-up needed.',
  principal:isThird?'Academic benchmark not met. Advised to repeat or complete holiday remediation before promotion.':'Requires urgent academic support and closer supervision at home and school.'
 };
}
function computeClassBroadsheet(records=resultRecords){
 if(!Array.isArray(records)||!records.length)return {subjects:[],rows:[],classAverage:0};
 const subjects=[...new Set(records.map(r=>String(r.subject||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 const studentMap=new Map(students.map(s=>[s.id,s]));
 const byStudent=new Map();
 for(const r of records){
  const sid=r.student_id;
  if(!byStudent.has(sid)){
   const st=studentMap.get(sid);
   byStudent.set(sid,{
    studentId:sid,
    fullName:st?.full_name||('Student ('+String(sid).slice(0,8)+')'),
    studentCode:st?.student_code||'',
    scores:{},
    totalScore:0,
    totalMax:0,
    pctSum:0,
    subjectCount:0
   });
  }
  const entry=byStudent.get(sid);
  const subj=String(r.subject||'').trim();
  const pct=Number(r.percentage);
  entry.scores[subj]={
   total:Number(r.total_score??0),
   max:Number(r.total_max??100),
   pct:Number.isFinite(pct)?pct:0,
   grade:r.grade||gradeFromPercent(pct)
  };
  entry.totalScore+=Number(r.total_score||0);
  entry.totalMax+=Number(r.total_max||0);
  if(Number.isFinite(pct)){entry.pctSum+=pct;entry.subjectCount++;}
 }
 const rows=[...byStudent.values()].map(entry=>{
  const avg=entry.subjectCount?(entry.pctSum/entry.subjectCount):0;
  return {...entry,average:avg,grade:gradeFromPercent(avg),position:0};
 });
 rows.sort((a,b)=>b.average-a.average||b.totalScore-a.totalScore||a.fullName.localeCompare(b.fullName));
 let lastAvg=null,lastPos=0;
 rows.forEach((row,idx)=>{
  const rounded=Math.round(row.average*100)/100;
  if(lastAvg!==null&&rounded===lastAvg){row.position=lastPos}
  else{row.position=idx+1;lastPos=row.position;lastAvg=rounded}
 });
 const classAverage=rows.length?(rows.reduce((acc,r)=>acc+r.average,0)/rows.length):0;
 return {subjects,rows,classAverage};
}
function renderClassBroadsheet(){
 const wrap=$('classBroadsheetWrap');
 if(!wrap)return;
 const bs=computeClassBroadsheet(resultRecords);
 if(!bs.rows.length){
  wrap.innerHTML='<p class="muted" style="margin:0">No subject results recorded for this class, academic year, and term yet.</p>';
  return;
 }
 const headCells=['<th>Pos</th>','<th>Student</th>','<th>ID</th>']
  .concat(bs.subjects.map(s=>'<th class="sf-num">'+esc(s)+'</th>'))
  .concat(['<th class="sf-num">Total</th>','<th class="sf-num">Avg %</th>','<th>Grade</th>']);
 const bodyRows=bs.rows.map(r=>{
  const subjCells=bs.subjects.map(s=>{
   const cell=r.scores[s];
   return '<td class="sf-num">'+(cell?(esc(cell.total)+' <small class="muted">('+esc(cell.grade)+')</small>'):'—')+'</td>';
  }).join('');
  return '<tr>'
   +'<td><strong>'+esc(formatOrdinal(r.position))+'</strong></td>'
   +'<td><strong>'+esc(r.fullName)+'</strong></td>'
   +'<td class="sf-mono">'+esc(r.studentCode||'—')+'</td>'
   +subjCells
   +'<td class="sf-num">'+esc(Math.round(r.totalScore*10)/10)+' / '+esc(Math.round(r.totalMax*10)/10)+'</td>'
   +'<td class="sf-num"><strong>'+r.average.toFixed(1)+'%</strong></td>'
   +'<td><span class="status">'+esc(r.grade)+'</span></td>'
   +'</tr>';
 }).join('');
 wrap.innerHTML='<div class="sf-broadsheet-meta muted"><span>'+bs.rows.length+' student'+(bs.rows.length===1?'':'s')+' · '+bs.subjects.length+' subject'+(bs.subjects.length===1?'':'s')+'</span><span>Class average: <strong>'+bs.classAverage.toFixed(1)+'%</strong></span></div>'
  +'<table class="report-table sf-broadsheet-table"><thead><tr>'+headCells.join('')+'</tr></thead><tbody>'+bodyRows+'</tbody></table>';
}
function renderResults(){
 $('resultCount').textContent=resultRecords.length+' subject records';
 $('resultList').innerHTML=resultRecords.map(r=>{const s=students.find(x=>x.id===r.student_id);return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s?.full_name||'Student')+' · '+esc(r.subject)+'</strong><br><small>CA '+esc(r.ca_score)+'/'+esc(r.ca_max)+' · Exam '+esc(r.exam_score)+'/'+esc(r.exam_max)+' · Total '+esc(r.total_score)+'/'+esc(r.total_max)+' · '+esc(r.percentage)+'% · Grade '+esc(r.grade)+'</small>'+(r.remarks?'<br><small>Remark: '+esc(r.remarks)+'</small>':'')+'</div><div class="row-tight" style="gap:6px;flex-shrink:0"><button class="secondary btn-sm" type="button" data-result-edit="'+esc(r.id)+'">Edit score</button><button class="sf-btn-danger-ghost btn-sm" type="button" data-result-delete="'+esc(r.id)+'">Delete</button></div></div>'}).join('')||'<p class="muted">No scores recorded for this class, year and term yet.</p>';
 renderClassBroadsheet();
 const classId=$('resultClass')?.value||'';
 const clsName=classes.find(c=>c.id===classId)?.name||'Selected class';
 const year=$('resultYear')?.value.trim()||currentAcademicYear();
 const term=$('resultTerm')?.value||'First Term';
 studentGradeBook.update({
  className:clsName,
  academicYear:year,
  activeTerm:term,
  yearRecords:yearResultRecords,
  classStudents:classId?getRegisterStudents(classId):[],
  gradingScale:typeof activeGradingScale!=='undefined'?activeGradingScale:DEFAULT_GRADING_SCALE,
 });
 analyticsCentre.renderModuleStrips('results',{results:resultRecords});
}
let classReportCardRecords=[];
async function loadReportCardPublishBar(classId,year,term){
 const bar=$('reportCardPublishBar');
 if(!bar)return;
 if(!classId||!year||!term){bar.innerHTML='';return;}
 const classStudents=getRegisterStudents(classId);
 const clsName=classes.find(c=>c.id===classId)?.name||'Selected Class';
 const isLeadership=['admin','head_teacher'].includes(profile?.role);
 try{
  const json=await academicsApiFetch('/api/report-cards?academic_year='+encodeURIComponent(year)+'&term='+encodeURIComponent(term)+'&class_id='+encodeURIComponent(classId));
  classReportCardRecords=Array.isArray(json?.reportCards)?json.reportCards:[];
 }catch(_e){
  classReportCardRecords=[];
 }
 const pubCount=classReportCardRecords.filter(rc=>rc.is_published).length;
 const totalStudents=classStudents.length;
 const existingNextTerm=classReportCardRecords.find(rc=>rc.next_term_begins)?.next_term_begins||'';
 bar.innerHTML=''
  +'<div class="sf-rc-pub-card">'
  +'<div class="sf-rc-pub-info">'
  +'<strong>Report Card Publishing · '+esc(clsName)+' ('+esc(term)+' '+esc(year)+')</strong>'
  +'<p class="muted" style="margin:3px 0 0;font-size:13px"><strong class="sf-num">'+pubCount+'</strong> of <strong class="sf-num">'+totalStudents+'</strong> student report cards published to Parent &amp; Student portals.</p>'
  +'</div>'
  +(isLeadership
   ?('<div class="sf-rc-pub-actions">'
    +'<label class="sf-rc-pub-date"><span>Next term begins</span><input type="date" id="rcNextTermDate" value="'+esc(existingNextTerm)+'"></label>'
    +'<button type="button" class="btn-sm" data-rc-bulk-publish="1">Publish Class Report Cards</button>'
    +(pubCount>0?'<button type="button" class="secondary btn-sm" data-rc-bulk-publish="0">Unpublish</button>':'')
    +'</div>')
   :'<span class="muted" style="font-size:12px">Administrators or Head Teachers control final report card publishing.</span>')
  +'</div>';
 renderBulkClassRemarksEditor();
}
const CONDUCT_RATING_OPTIONS=['','Excellent','Very Good','Good','Fair','Needs Improvement'];
function renderBulkClassRemarksEditor(){
 const wrap=$('bulkClassRemarksWrap');
 if(!wrap)return;
 const classId=$('resultClass')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 if(!classId||!year){
  wrap.innerHTML='<p class="muted">Select a class, academic year, and term above to edit remarks for the entire class.</p>';
  if($('bulkClassRemarksStatus'))$('bulkClassRemarksStatus').textContent='';
  return;
 }
 const classStudents=getRegisterStudents(classId).slice().sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
 if(!classStudents.length){
  wrap.innerHTML='<p class="muted">No active students found in this class yet.</p>';
  return;
 }
 const isLeadership=['admin','head_teacher'].includes(profile?.role);
 const scale=normalizeGradingScale(typeof activeGradingScale!=='undefined'?activeGradingScale:DEFAULT_GRADING_SCALE);
 const rcByStudent=new Map((classReportCardRecords||[]).map(rc=>[rc.student_id,rc]));
 const affCache=readAffectiveCache();
 const scoresByStudent=new Map();
 for(const r of (resultRecords||[])){
  if(!scoresByStudent.has(r.student_id))scoresByStudent.set(r.student_id,[]);
  scoresByStudent.get(r.student_id).push(Number(r.percentage||0));
 }
 wrap.innerHTML='<div class="sf-bulk-rc-list">'+classStudents.map(st=>{
  const pcts=scoresByStudent.get(st.id)||[];
  const avg=pcts.length?(Math.round((pcts.reduce((s,v)=>s+v,0)/pcts.length)*10)/10):null;
  const grade=avg!==null?gradeForPercentage(avg,scale.bands):'—';
  const rc=rcByStudent.get(st.id)||{};
  const aff=affCache[affectiveEntryKey(st.id,year,term)]||{};
  const teacherVal=rc.teacher_comment||aff.teacher_comment||'';
  const principalVal=rc.principal_comment||aff.principal_comment||'';
  const conductVal=rc.conduct_rating||'';
  const conductOpts=CONDUCT_RATING_OPTIONS.map(opt=>'<option value="'+esc(opt)+'"'+(conductVal===opt?' selected':'')+'>'+(opt?esc(opt):'Conduct…')+'</option>').join('');
  return '<div class="sf-bulk-rc-card" data-bulk-rc-student="'+esc(st.id)+'" data-bulk-rc-avg="'+(avg!==null?String(avg):'')+'">'
   +'<div class="sf-bulk-rc-card-head">'
   +'<div><strong>'+esc(st.full_name)+'</strong>'+(st.student_code?' <small class="muted">· '+esc(st.student_code)+'</small>':'')+'</div>'
   +'<div class="sf-bulk-rc-score sf-num">'+(avg!==null?('<strong>'+avg.toFixed(1)+'%</strong> · '+esc(grade)+' ('+pcts.length+' subj)'):'<span class="muted">No scores yet</span>')+'</div>'
   +'</div>'
   +'<div class="sf-bulk-rc-fields">'
   +'<label class="sf-bulk-rc-field"><span>Conduct</span><select data-bulk-field="conduct">'+conductOpts+'</select></label>'
   +'<label class="sf-bulk-rc-field sf-bulk-rc-field--wide"><span>Class Teacher Remark</span><input type="text" maxlength="260" data-bulk-field="teacher" value="'+esc(teacherVal)+'" placeholder="Enter class teacher comment…"></label>'
   +(isLeadership
    ?'<label class="sf-bulk-rc-field sf-bulk-rc-field--wide"><span>Principal / Head Teacher Comment</span><input type="text" maxlength="260" data-bulk-field="principal" value="'+esc(principalVal)+'" placeholder="Enter principal comment…"></label>'
    :'')
   +'</div>'
   +'</div>';
 }).join('')+'</div>';
 if($('bulkClassRemarksStatus'))$('bulkClassRemarksStatus').textContent=classStudents.length+' students ready for batch editing.';
}
$('bulkAutoFillRemarksBtn')?.addEventListener('click',()=>{
 const wrap=$('bulkClassRemarksWrap');
 if(!wrap)return;
 const term=$('resultTerm')?.value||'First Term';
 const rows=wrap.querySelectorAll('[data-bulk-rc-student]');
 if(!rows.length){msg('Select a class with students first.','error');return;}
 let filled=0;
 rows.forEach(row=>{
  const avgRaw=row.dataset.bulkRcAvg;
  const avg=avgRaw!==''?Number(avgRaw):NaN;
  const suggested=suggestTermRemarksFromAvg(avg,term);
  const teacherInput=row.querySelector('[data-bulk-field="teacher"]');
  const principalInput=row.querySelector('[data-bulk-field="principal"]');
  const conductSel=row.querySelector('[data-bulk-field="conduct"]');
  if(teacherInput&&!teacherInput.value.trim()){teacherInput.value=suggested.teacher;filled++;}
  if(principalInput&&!principalInput.value.trim()){principalInput.value=suggested.principal;filled++;}
  if(conductSel&&!conductSel.value&&Number.isFinite(avg)){
   conductSel.value=avg>=75?'Excellent':avg>=60?'Very Good':'Good';
  }
 });
 if($('bulkClassRemarksStatus')){
  $('bulkClassRemarksStatus').textContent=filled>0?('Auto-filled '+filled+' empty remark fields. Review and tap Save all class remarks.'):'All students already have remarks entered.';
 }
 msg(filled>0?'Auto-filled empty remarks based on term averages. Review before saving.':'Every student already has remarks filled in.','success');
});
$('saveBulkClassRemarksBtn')?.addEventListener('click',async()=>{
 const btn=$('saveBulkClassRemarksBtn');
 const wrap=$('bulkClassRemarksWrap');
 const classId=$('resultClass')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 if(!classId||!year||!wrap){msg('Select a class and academic year first.','error');return;}
 const isLeadership=['admin','head_teacher'].includes(profile?.role);
 const rows=[...wrap.querySelectorAll('[data-bulk-rc-student]')];
 if(!rows.length){msg('No students available to save.','error');return;}
 const cards=rows.map(row=>{
  const sid=row.dataset.bulkRcStudent;
  const teacher_comment=(row.querySelector('[data-bulk-field="teacher"]')?.value||'').trim().slice(0,260);
  const conduct_rating=(row.querySelector('[data-bulk-field="conduct"]')?.value||'').trim().slice(0,60);
  const entry={student_id:sid,teacher_comment,conduct_rating};
  if(isLeadership){
   entry.principal_comment=(row.querySelector('[data-bulk-field="principal"]')?.value||'').trim().slice(0,260);
  }
  return entry;
 });
 btn.disabled=true;
 const orig=btn.textContent;
 btn.textContent='Saving…';
 try{
  const json=await academicsApiFetch('/api/report-cards',{
   method:'POST',
   body:{action:'bulk_save_cards',class_id:classId,academic_year:year,term,cards}
  });
  // Keep local affective cache in sync so single & bulk print immediately show updated comments
  const cache=readAffectiveCache();
  for(const c of cards){
   const key=affectiveEntryKey(c.student_id,year,term);
   const prev=cache[key]||{punctuality:4,neatness:4,politeness:4,honesty:4,attentiveness:4,handwriting:4,sports:4};
   cache[key]={
    ...prev,
    teacher_comment:c.teacher_comment,
    ...(isLeadership?{principal_comment:c.principal_comment}:{}),
    conduct_rating:c.conduct_rating,
   };
  }
  writeAffectiveCache(cache);
  if(Array.isArray(json?.reportCards))classReportCardRecords=json.reportCards;
  if($('bulkClassRemarksStatus'))$('bulkClassRemarksStatus').textContent='Saved remarks for '+(json?.count||cards.length)+' students.';
  msg('Saved report card remarks & conduct for '+(json?.count||cards.length)+' students.','success');
 }catch(err){
  msg(err?.message||'Could not save class remarks.','error');
 }finally{
  btn.disabled=false;
  btn.textContent=orig;
 }
});
$('reportCardPublishBar')?.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-rc-bulk-publish]');
 if(!btn)return;
 const publish=btn.dataset.rcBulkPublish==='1';
 const classId=$('resultClass')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 const nextTermBegins=$('rcNextTermDate')?.value||'';
 if(!classId||!year){msg('Select a class and academic year first.','error');return;}
 btn.disabled=true;
 try{
  const json=await academicsApiFetch('/api/report-cards',{
   method:'POST',
   body:{action:'bulk_publish',class_id:classId,academic_year:year,term,is_published:publish,next_term_begins:nextTermBegins||undefined}
  });
  msg(publish?('Published '+(json.count||0)+' report cards and notified parents & students.'):('Unpublished '+(json.count||0)+' report cards.'),'success');
  await loadReportCardPublishBar(classId,year,term);
 }catch(err){
  msg(err?.message||'Could not update report card publishing status.','error');
 }finally{
  btn.disabled=false;
 }
});
function clearResultForm(){
 activeResultId=null;$('resultForm').reset();
 if($('resultCa1Score'))$('resultCa1Score').value='';
 if($('resultCa2Score'))$('resultCa2Score').value='';
 const classId=$('resultClass')?.value||'';
 const w=typeof getActiveClassWeighting==='function'?getActiveClassWeighting(classId):DEFAULT_GRADE_WEIGHTING;
 const split=computeCaAndExamMax(w);
 $('resultCaScore').value='0';
 $('resultCaMax').value=String(split.caMax);
 $('resultExamScore').value='0';
 $('resultExamMax').value=String(split.examMax);
 if(typeof applyClassWeightingToResultsForm==='function')applyClassWeightingToResultsForm(classId,{overwriteMax:true});
}
function syncCaSplitInputs(){
 const v1=$('resultCa1Score')?.value;
 const v2=$('resultCa2Score')?.value;
 if((v1===''||v1==null)&&(v2===''||v2==null))return;
 const n1=Number(v1||0),n2=Number(v2||0);
 if(Number.isFinite(n1)&&Number.isFinite(n2)){
  const sum=Math.round((n1+n2)*100)/100;
  $('resultCaScore').value=String(sum);
 }
}
$('resultCa1Score')?.addEventListener('input',syncCaSplitInputs);
$('resultCa2Score')?.addEventListener('input',syncCaSplitInputs);
$('presetSplit4060')?.addEventListener('click',()=>{if($('resultCaMax'))$('resultCaMax').value='40';if($('resultExamMax'))$('resultExamMax').value='60';msg('Set 40 / 60 (CA / Exam) Nigerian grading split.','success')});
$('presetSplit3070')?.addEventListener('click',()=>{if($('resultCaMax'))$('resultCaMax').value='30';if($('resultExamMax'))$('resultExamMax').value='70';msg('Set 30 / 70 (CA / Exam) split.','success')});
$('presetSplit2080')?.addEventListener('click',()=>{if($('resultCaMax'))$('resultCaMax').value='20';if($('resultExamMax'))$('resultExamMax').value='80';msg('Set 20 / 80 (CA / Exam) split.','success')});
$('autoSuggestSubjectRemarkBtn')?.addEventListener('click',()=>{
 const ca=Number($('resultCaScore')?.value||0),caMax=Number($('resultCaMax')?.value||20);
 const ex=Number($('resultExamScore')?.value||0),exMax=Number($('resultExamMax')?.value||80);
 const totMax=caMax+exMax;
 const pct=totMax>0?((ca+ex)/totMax)*100:0;
 if($('resultRemarks'))$('resultRemarks').value=suggestSubjectRemark(pct);
});
$('exportBroadsheetCsvBtn')?.addEventListener('click',()=>{
 const bs=computeClassBroadsheet(resultRecords);
 if(!bs.rows.length){msg('No results available to export as a broadsheet.','error');return}
 const classId=$('resultClass')?.value||'';
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'';
 const headers=['Position','Student Name','Student ID',...bs.subjects,'Total Score','Total Max','Average %','Grade'];
 const rows=bs.rows.map(r=>[
  formatOrdinal(r.position),
  r.fullName,
  r.studentCode||'',
  ...bs.subjects.map(s=>r.scores[s]?r.scores[s].total:''),
  Math.round(r.totalScore*10)/10,
  Math.round(r.totalMax*10)/10,
  r.average.toFixed(1),
  r.grade
 ]);
 downloadCsv('broadsheet-'+slugifyFilename(clsName+'-'+year+'-'+term)+'.csv',headers,rows);
 msg('Exported class broadsheet ('+bs.rows.length+' students × '+bs.subjects.length+' subjects) to CSV.','success');
});
$('printBroadsheetBtn')?.addEventListener('click',()=>{
 const bs=computeClassBroadsheet(resultRecords);
 if(!bs.rows.length){msg('No results available to print as a broadsheet.','error');return}
 const classId=$('resultClass')?.value||'';
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'';
 const head='<tr><th>Pos</th><th>Student Name</th><th>ID</th>'+bs.subjects.map(s=>'<th>'+esc(s)+'</th>').join('')+'<th>Total</th><th>Avg %</th><th>Grade</th></tr>';
 const body=bs.rows.map(r=>'<tr><td><strong>'+esc(formatOrdinal(r.position))+'</strong></td><td>'+esc(r.fullName)+'</td><td>'+esc(r.studentCode||'—')+'</td>'+bs.subjects.map(s=>'<td>'+(r.scores[s]?esc(r.scores[s].total)+' ('+esc(r.scores[s].grade)+')':'—')+'</td>').join('')+'<td>'+esc(Math.round(r.totalScore*10)/10)+'/'+esc(Math.round(r.totalMax*10)/10)+'</td><td><strong>'+r.average.toFixed(1)+'%</strong></td><td><strong>'+esc(r.grade)+'</strong></td></tr>').join('');
 const html='<div class="sf-bs-print"><h1>'+esc(schoolDisplayName)+' — Class Broadsheet</h1><p class="sf-bs-sub"><strong>Class:</strong> '+esc(clsName)+' &nbsp;|&nbsp; <strong>Session:</strong> '+esc(year)+' · '+esc(term)+' &nbsp;|&nbsp; <strong>Students:</strong> '+bs.rows.length+' &nbsp;|&nbsp; <strong>Class Average:</strong> '+bs.classAverage.toFixed(1)+'%</p><table><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div>';
 const css='@page{size:A4 landscape;margin:10mm}.sf-bs-print h1{margin:0 0 4px;font-size:18px;color:#1e3a8a}.sf-bs-sub{margin:0 0 12px;font-size:12px;color:#374151}.sf-bs-print table{width:100%;border-collapse:collapse;font-size:11px}.sf-bs-print th{background:#1e3a8a;color:#fff;padding:6px 5px;border:1px solid #1e3a8a;text-align:left}.sf-bs-print td{padding:5px;border:1px solid #d1d5db}.sf-bs-print tbody tr:nth-child(even){background:#f8fafc}';
 printHtmlViaHiddenFrame(clsName+' Broadsheet — '+year+' '+term,html,css);
});

/* --- Affective & Psychomotor Domains + Term Comments (Supabase + Local Cache Fallback) --- */
const AFFECTIVE_FIELDS=[
 ['punctuality','Punctuality','affPunctuality'],
 ['neatness','Neatness','affNeatness'],
 ['politeness','Politeness','affPoliteness'],
 ['honesty','Honesty','affHonesty'],
 ['attentiveness','Attentiveness','affAttentiveness'],
 ['handwriting','Handwriting','affHandwriting'],
 ['sports','Sports & Games','affSports']
];
let affectiveTableAvailable=true;
function affectiveStorageKey(){
 return 'sf-affective-ratings:'+(profile?.school_id||'default');
}
function readAffectiveCache(){
 try{
  const raw=localStorage.getItem(affectiveStorageKey());
  return raw?JSON.parse(raw):{};
 }catch(_e){return {}}
}
function writeAffectiveCache(map){
 try{localStorage.setItem(affectiveStorageKey(),JSON.stringify(map))}catch(_e){}
}
function affectiveEntryKey(studentId,year,term){
 return [studentId,String(year||'').trim(),String(term||'').trim()].join('|');
}
async function getAffectiveRating(studentId,year,term){
 if(!studentId||!year||!term)return null;
 const key=affectiveEntryKey(studentId,year,term);
 const cached=readAffectiveCache()[key]||null;
 if(!affectiveTableAvailable||!profile?.school_id)return cached;
 try{
  const {data,error}=await db.from('student_affective_ratings').select('punctuality,neatness,politeness,honesty,attentiveness,handwriting,sports,teacher_comment,principal_comment').eq('school_id',profile.school_id).eq('student_id',studentId).eq('academic_year',year).eq('term',term).maybeSingle();
  if(error){
   if(String(error.message||'').toLowerCase().includes('does not exist')||String(error.code||'')==='42P01'||String(error.code||'')==='PGRST205'){
    affectiveTableAvailable=false;
   }
   return cached;
  }
  if(data){
   const cache=readAffectiveCache();
   cache[key]=data;
   writeAffectiveCache(cache);
   return data;
  }
 }catch(_e){}
 return cached;
}
async function saveAffectiveRatingRecord(studentId,year,term,record){
 const key=affectiveEntryKey(studentId,year,term);
 const cache=readAffectiveCache();
 cache[key]=record;
 writeAffectiveCache(cache);
 if(!affectiveTableAvailable||!profile?.school_id)return {savedToDb:false};
 try{
  const payload={
   school_id:profile.school_id,
   student_id:studentId,
   academic_year:year,
   term,
   ...record,
   updated_by:user?.id||null,
   updated_at:new Date().toISOString()
  };
  const {error}=await db.from('student_affective_ratings').upsert(payload,{onConflict:'student_id,academic_year,term'});
  if(error){
   if(String(error.message||'').toLowerCase().includes('does not exist')||String(error.code||'')==='42P01'||String(error.code||'')==='PGRST205'){
    affectiveTableAvailable=false;
   }
   return {savedToDb:false};
  }
  return {savedToDb:true};
 }catch(_e){return {savedToDb:false}}
}
async function syncAffectiveFormForSelectedStudent(){
 const studentId=$('affStudent')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 const statusEl=$('affectiveStatus');
 if(!studentId){if(statusEl)statusEl.textContent='';return}
 const rec=await getAffectiveRating(studentId,year,term);
 AFFECTIVE_FIELDS.forEach(([key,,elId])=>{
  if($(elId))$(elId).value=String(rec?.[key]||4);
 });
 if($('affTeacherComment'))$('affTeacherComment').value=rec?.teacher_comment||'';
 if($('affPrincipalComment'))$('affPrincipalComment').value=rec?.principal_comment||'';
 if(statusEl)statusEl.textContent=rec?'Loaded saved ratings for '+year+' · '+term+'.':'Default ratings (4 · Very Good). Save to customize.';
}
$('affStudent')?.addEventListener('change',()=>syncAffectiveFormForSelectedStudent().catch(()=>{}));
$('autoSuggestTermRemarksBtn')?.addEventListener('click',()=>{
 const studentId=$('affStudent')?.value||'';
 const term=$('resultTerm')?.value||'First Term';
 const studentRows=resultRecords.filter(r=>r.student_id===studentId);
 const avg=studentRows.length?(studentRows.reduce((s,r)=>s+Number(r.percentage||0),0)/studentRows.length):NaN;
 const suggested=suggestTermRemarksFromAvg(avg,term);
 if($('affTeacherComment'))$('affTeacherComment').value=suggested.teacher;
 if($('affPrincipalComment'))$('affPrincipalComment').value=suggested.principal;
 if($('affectiveStatus'))$('affectiveStatus').textContent=Number.isFinite(avg)?('Suggested remarks based on '+avg.toFixed(1)+'% term average.'):'Suggested standard remarks (no scores saved for this student yet).';
});
$('aiStudentInsightsBtn')?.addEventListener('click',async()=>{
 const studentId=$('affStudent')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 const outEl=$('aiStudentInsightsOut');
 const btn=$('aiStudentInsightsBtn');
 if(!studentId){msg('Select a student first.','error');return}
 const stu=students.find(s=>s.id===studentId);
 const cls=classes.find(c=>c.id===stu?.class_id);
 const studentRows=resultRecords.filter(r=>r.student_id===studentId);
 if(!studentRows.length){msg('Save at least one subject score for this student first so AI insights use real data.','error');return}
 const avg=studentRows.reduce((s,r)=>s+Number(r.percentage||0),0)/studentRows.length;
 btn.disabled=true;btn.textContent='Analyzing scores…';
 try{
  const json=await academicsApiFetch('/api/ai/academic',{
   method:'POST',
   body:{
    task:'student_insights',
    studentName:stu?.full_name||'Student',
    className:cls?.name||'',
    term,
    academicYear:year,
    overallAverage:Math.round(avg*10)/10,
    subjects:studentRows.map(r=>({subject:r.subject,percentage:Number(r.percentage||0),grade:gradeFromPercent(r.percentage)}))
   }
  });
  const d=json.data||{};
  if(outEl){
   outEl.innerHTML='<div class="sf-ai-box-head"><strong>AI Performance Insights · '+esc(stu?.full_name||'Student')+'</strong><button type="button" class="secondary btn-sm" id="applyAiRemarksBtn">Apply remarks to form</button></div>'
    +'<p style="margin:6px 0 8px">'+esc(d.summary||'')+'</p>'
    +'<div class="grid"><div><strong>Strengths</strong><ul>'+(Array.isArray(d.strengths)?d.strengths.map(x=>'<li>'+esc(x)+'</li>').join(''):'')+'</ul></div>'
    +'<div><strong>Focus areas</strong><ul>'+(Array.isArray(d.focusAreas)?d.focusAreas.map(x=>'<li>'+esc(x)+'</li>').join(''):'')+'</ul></div></div>'
    +(Array.isArray(d.actionSteps)&&d.actionSteps.length?'<div><strong>Recommended next steps</strong><ul>'+d.actionSteps.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'')
    +'<div style="margin-top:8px;font-size:13px"><strong>Teacher draft:</strong> '+esc(d.teacherRemarkDraft||'')+'<br><strong>Principal draft:</strong> '+esc(d.principalRemarkDraft||'')+'</div>';
   outEl.classList.remove('hidden');
   outEl.querySelector('#applyAiRemarksBtn')?.addEventListener('click',()=>{
    if($('affTeacherComment')&&d.teacherRemarkDraft)$('affTeacherComment').value=d.teacherRemarkDraft;
    if($('affPrincipalComment')&&d.principalRemarkDraft)$('affPrincipalComment').value=d.principalRemarkDraft;
    msg('AI remark drafts applied. Review and save when ready.','success');
   });
  }
 }catch(err){
  msg(err.message||'Could not generate AI insights right now.','error');
 }finally{
  btn.disabled=false;btn.textContent='AI insights & remark draft';
 }
});
$('affectiveRatingForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const studentId=$('affStudent')?.value||'';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'First Term';
 if(!studentId||!year){msg('Select a student and academic year first.','error');return}
 const rec={
  punctuality:Math.min(5,Math.max(1,Number($('affPunctuality')?.value||4))),
  neatness:Math.min(5,Math.max(1,Number($('affNeatness')?.value||4))),
  politeness:Math.min(5,Math.max(1,Number($('affPoliteness')?.value||4))),
  honesty:Math.min(5,Math.max(1,Number($('affHonesty')?.value||4))),
  attentiveness:Math.min(5,Math.max(1,Number($('affAttentiveness')?.value||4))),
  handwriting:Math.min(5,Math.max(1,Number($('affHandwriting')?.value||4))),
  sports:Math.min(5,Math.max(1,Number($('affSports')?.value||4))),
  teacher_comment:($('affTeacherComment')?.value||'').trim().slice(0,260),
  principal_comment:($('affPrincipalComment')?.value||'').trim().slice(0,260)
 };
 const res=await saveAffectiveRatingRecord(studentId,year,term,rec);
 academicsApiFetch('/api/report-cards',{
  method:'POST',
  body:{
   action:'save_card',
   student_id:studentId,
   academic_year:year,
   term,
   teacher_comment:rec.teacher_comment,
   principal_comment:rec.principal_comment,
  }
 }).catch(()=>{});
 if($('affectiveStatus'))$('affectiveStatus').textContent=res.savedToDb?'Saved to school records.':'Saved for report cards on this device.';
 if(activeReportCardContext&&activeReportCardContext.student?.id===studentId&&activeReportCardContext.year===year&&activeReportCardContext.term===term){
  activeReportCardContext.affective=rec;
  renderActiveReportCard();
 }
 msg('Affective & Psychomotor ratings saved.','success');
});
async function computeCumulativeSummaryForStudents(studentIds,year){
 const out=new Map();
 if(!studentIds.length||!year||!profile?.school_id)return out;
 try{
  const {data,error}=await db.from('student_results').select('student_id,term,percentage').eq('school_id',profile.school_id).eq('academic_year',year).in('student_id',studentIds);
  if(error||!Array.isArray(data)||!data.length)return out;
  const map=new Map();
  for(const row of data){
   if(!map.has(row.student_id))map.set(row.student_id,{first:[],second:[],third:[]});
   const b=map.get(row.student_id);
   const t=String(row.term||'').toLowerCase();
   const pct=Number(row.percentage);
   if(!Number.isFinite(pct))continue;
   if(t.includes('first')||t==='1st'||t==='term 1')b.first.push(pct);
   else if(t.includes('second')||t==='2nd'||t==='term 2')b.second.push(pct);
   else if(t.includes('third')||t==='3rd'||t==='term 3')b.third.push(pct);
  }
  const avgArr=arr=>arr.length?(arr.reduce((s,v)=>s+v,0)/arr.length):null;
  for(const [sid,b] of map.entries()){
   const t1=avgArr(b.first),t2=avgArr(b.second),t3=avgArr(b.third);
   const present=[t1,t2,t3].filter(v=>v!==null);
   if(!present.length)continue;
   const annualAvg=present.reduce((s,v)=>s+v,0)/present.length;
   const annualGrade=gradeFromPercent(annualAvg);
   const promotionStatus=annualAvg>=50?'Promoted':annualAvg>=45?'Promoted on Trial':'Advised to Repeat';
   out.set(sid,{term1:t1,term2:t2,term3:t3,termsCount:present.length,annualAvg,annualGrade,promotionStatus});
  }
 }catch(_e){}
 return out;
}
$('resultClass').addEventListener('change',()=>{fillResultStudentOptions();loadResults().catch(e=>msg(e.message||'Unable to load results.','error'))});
['resultYear','resultTerm'].forEach(id=>$(id).addEventListener('change',()=>loadResults().catch(e=>msg(e.message||'Unable to load results.','error'))));
$('resultList').addEventListener('click',async e=>{
 const editBtn=e.target.closest('button[data-result-edit]');
 if(editBtn){
  const r=resultRecords.find(x=>x.id===editBtn.dataset.resultEdit);if(!r)return;
  activeResultId=r.id;
  if($('resultCa1Score'))$('resultCa1Score').value='';
  if($('resultCa2Score'))$('resultCa2Score').value='';
  $('resultStudent').value=r.student_id;$('resultSubject').value=r.subject;$('resultCaScore').value=r.ca_score;$('resultCaMax').value=r.ca_max;$('resultExamScore').value=r.exam_score;$('resultExamMax').value=r.exam_max;$('resultRemarks').value=r.remarks||'';
  $('resultForm').scrollIntoView({behavior:'smooth',block:'start'});
  return;
 }
 const delBtn=e.target.closest('button[data-result-delete]');
 if(delBtn){
  const r=resultRecords.find(x=>x.id===delBtn.dataset.resultDelete);if(!r)return;
  const st=students.find(x=>x.id===r.student_id);
  const ok=await openConfirmModal({
   title:'Delete subject score',
   message:'Remove '+String(r.subject||'this subject')+' score for '+String(st?.full_name||'this student')+' ('+r.term+', '+r.academic_year+')? This cannot be undone.',
   confirmText:'Delete score',
   danger:true,
  });
  if(!ok)return;
  delBtn.disabled=true;
  try{
   const {error}=await db.from('student_results').delete().eq('id',r.id).eq('school_id',profile.school_id);
   if(error)throw error;
   if(activeResultId===r.id)clearResultForm();
   analyticsCentre.invalidate(['results']);
   await loadResults();
   loadOverviewAnalytics().catch(()=>{});
   msg('Subject score deleted.','');
  }catch(err){
   delBtn.disabled=false;
   msg(err.message||'Could not delete subject score.','error');
  }
 }
});
$('openGradeWeightingsFromResultsBtn')?.addEventListener('click',()=>{
 const classId=$('resultClass')?.value||'';
 if(typeof showTab==='function')showTab('academics');
 else document.querySelector('.nav-item[data-tab="academics"], button[data-tab="academics"]')?.click();
 setTimeout(()=>{
  if(classId&&$('acadClassSelect')&&[...$('acadClassSelect').options].some(o=>o.value===classId)){
   $('acadClassSelect').value=classId;
   loadAcademicsBoard().catch(()=>{});
  }
  $('gradeWeightingsPanel')?.scrollIntoView({behavior:'smooth',block:'start'});
 },60);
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
let activeReportCardContext=null;
$('exportClassResultsCsv')?.addEventListener('click',()=>{
 if(!resultRecords.length){msg('No subject results are loaded for this class, year, and term yet.','error');return}
 const classId=$('resultClass')?.value||'';
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const year=$('resultYear')?.value.trim()||'';
 const term=$('resultTerm')?.value||'';
 const studentMap=new Map(students.map(s=>[s.id,s]));
 const rows=resultRecords.map(r=>{
  const st=studentMap.get(r.student_id);
  return [st?.full_name||'Student',st?.student_code||'',clsName,year,term,r.subject||'',r.ca_score??'',r.ca_max??'',r.exam_score??'',r.exam_max??'',r.total_score??'',r.total_max??'',r.percentage??'',r.grade||'',r.remarks||''];
 });
 downloadCsv('results-'+slugifyFilename(clsName+'-'+year+'-'+term)+'.csv',['Student Name','Student ID','Class','Academic Year','Term','Subject','CA Score','CA Max','Exam Score','Exam Max','Total Score','Total Max','Percentage','Grade','Remarks'],rows);
 msg('Exported '+rows.length+' class result records to CSV.','success');
});
$('generateCard').addEventListener('click',async()=>{
 const btn=$('generateCard');
 btn.disabled=true;
 try{
  const studentId=$('cardStudent').value,year=$('cardYear').value.trim(),term=$('cardTerm').value;
  if(!studentId||!year)throw new Error('Choose a student and academic year first.');
  const s=students.find(x=>x.id===studentId);if(!s)throw new Error('Student not found in the selected class.');
  const {data,error}=await db.from('student_results').select('subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks').eq('school_id',profile.school_id).eq('student_id',studentId).eq('academic_year',year).eq('term',term).order('subject');
  if(error)throw error;if(!data?.length)throw new Error('No results found for this student, academic year and term.');
  const {data:school}=await db.from('schools').select('name').eq('id',profile.school_id).maybeSingle();schoolDisplayName=school?.name||'SchoolFlow';
  let classStats=null;
  if(s.class_id){
   const {data:classResults}=await db.from('student_results').select('student_id,percentage').eq('school_id',profile.school_id).eq('class_id',s.class_id).eq('academic_year',year).eq('term',term);
   if(Array.isArray(classResults)&&classResults.length){
    const byStudent=new Map();
    for(const row of classResults){
     const bucket=byStudent.get(row.student_id)||{sum:0,count:0};
     bucket.sum+=Number(row.percentage||0);
     bucket.count++;
     byStudent.set(row.student_id,bucket);
    }
    const ranked=[...byStudent.entries()].map(([id,b])=>({id,avg:b.count?b.sum/b.count:0})).sort((a,b)=>b.avg-a.avg);
    const rankIdx=ranked.findIndex(x=>x.id===studentId);
    const classAvg=ranked.reduce((acc,x)=>acc+x.avg,0)/ranked.length;
    classStats={position:rankIdx>=0?rankIdx+1:null,totalStudents:ranked.length,classAverage:classAvg};
   }
  }
  let attendanceSummary=null;
  try{
   const {data:attRows}=await db.from('attendance_records').select('status,attendance_sessions!inner(school_id)').eq('student_id',studentId).eq('attendance_sessions.school_id',profile.school_id);
   if(Array.isArray(attRows)&&attRows.length){
    const summary={total:attRows.length,present:0,late:0,absent:0};
    for(const r of attRows){
     if(r.status==='present')summary.present++;
     else if(r.status==='late')summary.late++;
     else if(r.status==='absent')summary.absent++;
    }
    attendanceSummary=summary;
   }
  }catch(_e){}
  const cls=classes.find(c=>c.id===s.class_id)?.name||'Class';
  const [cumulativeMap,affective]=await Promise.all([
   computeCumulativeSummaryForStudents([studentId],year),
   getAffectiveRating(studentId,year,term)
  ]);
  activeReportCardContext={
   student:s,
   className:cls,
   year,
   term,
   rows:data,
   schoolName:schoolDisplayName,
   classStats,
   attendanceSummary,
   cumulativeSummary:cumulativeMap.get(studentId)||null,
   affective:affective||null
  };
  if(typeof renderActiveReportCard==='function'){
   renderActiveReportCard({scroll:true});
  }
 }catch(err){msg(err.message||'Could not generate report card.','error')}
 finally{btn.disabled=false}
});
$('printReportCard').addEventListener('click',()=>{
 const html=$('printReportCard').dataset.html;
 if(!html){msg('Generate a report card first.','error');return}
 const css=typeof getReportCardPrintCss==='function'?getReportCardPrintCss():'';
 const title=(activeReportCardContext?.student?.full_name||'Student')+' — Report Card';
 if(typeof printHtmlViaHiddenFrame==='function'){
  printHtmlViaHiddenFrame(title,html,css);
 }
});

function renderStaff(){
 const activeStaff=staff.filter(p=>isRadioStaffRole(p.role));
 $('staffList').innerHTML=activeStaff.map(p=>{
  const isSelf=Boolean(user?.id&&p.id===user.id);
  const photoUrl=isSelf?staffProfilePhotoUrl:'';
  const avatarInner=renderAvatarInnerHtml({photoUrl,name:p.full_name||'Staff',fallbackInitials:getProfileInitials(p.full_name,'SF')});
  const roleLabel=formatRadioRoleLabel(p.role||'staff');
  return '<div class="item"><div class="sf-staff-row-identity"><div class="sf-staff-avatar'+(photoUrl?' has-photo':'')+'" aria-hidden="true">'+avatarInner+'</div><div style="flex:1;min-width:0"><strong>'+esc(p.full_name)+(isSelf?' <span class="status" style="margin-left:6px">You</span>':'')+'</strong><br><small>'+esc(roleLabel)+'</small></div></div><div class="row-tight" style="gap:8px;flex-wrap:wrap">'+(isSelf?'<button type="button" class="secondary btn-sm" data-edit-own-staff-photo="1">Edit Profile Photo</button>':'')+(profile?.role==='admin'&&p.role==='teacher'?'<button type="button" class="danger btn-sm" data-remove-teacher="'+esc(p.id)+'">Remove from school</button>':'')+'</div></div>';
 }).join('')||'<p class="muted">No staff profiles found.</p>';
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
function getRegisterDisplayStudents(classId=$('registerClass')?.value||''){
 const base=getRegisterStudents(classId);
 const seen=new Set(base.map(s=>s.id));
 const extra=[];
 for(const sid of Object.keys(marks)){
  if(seen.has(sid))continue;
  seen.add(sid);
  const found=students.find(s=>s.id===sid);
  if(found)extra.push({...found,_outsideActiveClass:true});
  else extra.push({id:sid,full_name:'Student record ('+sid.slice(0,8)+')',student_code:'',class_id:classId,active:false,_outsideActiveClass:true});
 }
 return [...base,...extra];
}

function formatAttStatusLabel(status){
 if(status==='present')return 'Present';
 if(status==='late')return 'Late';
 if(status==='absent')return 'Absent';
 return 'Unmarked';
}

function buildAttStatusControlsHtml({studentId,status,isSaving,sessionId=''}){
 const safeStatus=['present','late','absent'].includes(status)?status:'unmarked';
 const label=isSaving?'Saving…':formatAttStatusLabel(safeStatus);
 const sessAttr=sessionId?(' data-att-session="'+esc(sessionId)+'"'):'';
 return '<div class="sf-att-status-cell">'
  +'<div class="sf-att-dropdown-wrap">'
  +'<button type="button" class="sf-att-status-trigger is-'+safeStatus+'" data-att-overlay-trigger="'+esc(studentId)+'"'+sessAttr+' data-att-current="'+safeStatus+'" aria-haspopup="menu" aria-expanded="false"'+(isSaving?' disabled':'')+'>'
  +'<span style="display:inline-flex;align-items:center;gap:7px"><span class="sf-att-dot is-'+safeStatus+'" aria-hidden="true"></span><span>'+esc(label)+'</span></span>'
  +'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
  +'</button>'
  +'</div>'
  +'<div class="sf-att-quick-bar" role="group" aria-label="Quick attendance status">'
  +[['present','P'],['late','L'],['absent','A']].map(([v,short])=>'<button type="button" class="sf-att-quick-btn is-'+v+(safeStatus===v?' selected':'')+'" data-student="'+esc(studentId)+'"'+sessAttr+' data-status="'+v+'" title="Mark '+formatAttStatusLabel(v)+'"'+(isSaving?' disabled':'')+'>'+short+'</button>').join('')
  +'</div>'
  +'</div>';
}

let activeAttOverlayCtx=null;
function ensureAttStatusOverlay(){
 let el=document.getElementById('sf-att-status-overlay');
 if(el)return el;
 el=document.createElement('div');
 el.id='sf-att-status-overlay';
 el.className='sf-att-overlay hidden';
 el.setAttribute('role','menu');
 el.setAttribute('aria-label','Update student attendance status');
 document.body.appendChild(el);
 el.addEventListener('click',async e=>{
  const opt=e.target.closest('[data-att-pick]');
  if(!opt||!activeAttOverlayCtx)return;
  const pick=opt.dataset.attPick;
  const {studentId,sessionId}=activeAttOverlayCtx;
  closeAttStatusOverlay();
  if(sessionId){
   if(pick==='clear')await clearHistoricalAttendanceMark(sessionId,studentId);
   else await saveHistoricalAttendanceMark(sessionId,studentId,pick);
  }else{
   if(pick==='clear')await clearSingleAttendanceMark(studentId);
   else await saveSingleAttendanceMark(studentId,pick);
  }
 });
 return el;
}

function closeAttStatusOverlay(){
 const el=document.getElementById('sf-att-status-overlay');
 if(el)el.classList.add('hidden');
 if(activeAttOverlayCtx?.trigger){
  activeAttOverlayCtx.trigger.setAttribute('aria-expanded','false');
 }
 activeAttOverlayCtx=null;
}

function openAttStatusOverlay(trigger){
 const studentId=trigger.dataset.attOverlayTrigger;
 const sessionId=trigger.dataset.attSession||'';
 const current=trigger.dataset.attCurrent||'unmarked';
 if(activeAttOverlayCtx&&activeAttOverlayCtx.trigger===trigger){
  closeAttStatusOverlay();
  return;
 }
 closeAttStatusOverlay();
 const el=ensureAttStatusOverlay();
 activeAttOverlayCtx={trigger,studentId,sessionId,current};
 trigger.setAttribute('aria-expanded','true');
 el.innerHTML=[
  ['present','Present'],
  ['late','Late'],
  ['absent','Absent']
 ].map(([v,lbl])=>'<button type="button" class="sf-att-overlay-option'+(current===v?' is-active':'')+'" role="menuitemradio" aria-checked="'+String(current===v)+'" data-att-pick="'+v+'"><span style="display:inline-flex;align-items:center;gap:8px"><span class="sf-att-dot is-'+v+'" aria-hidden="true"></span><span>'+lbl+'</span></span>'+(current===v?'<span aria-hidden="true">✓</span>':'')+'</button>').join('')
  +(current!=='unmarked'?'<button type="button" class="sf-att-overlay-option is-clear" role="menuitem" data-att-pick="clear"><span>Clear mark</span></button>':'');
 el.classList.remove('hidden');
 const rect=trigger.getBoundingClientRect();
 const menuHeight=el.offsetHeight||164;
 const menuWidth=el.offsetWidth||180;
 const spaceBelow=window.innerHeight-rect.bottom;
 const top=spaceBelow<menuHeight+12&&rect.top>menuHeight+12?(rect.top-menuHeight-6):(rect.bottom+6);
 const left=Math.max(8,Math.min(rect.left,window.innerWidth-menuWidth-8));
 el.style.top=Math.round(top)+'px';
 el.style.left=Math.round(left)+'px';
}

document.addEventListener('click',e=>{
 if(!activeAttOverlayCtx)return;
 if(e.target.closest('#sf-att-status-overlay')||e.target.closest('[data-att-overlay-trigger]'))return;
 closeAttStatusOverlay();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&activeAttOverlayCtx){e.preventDefault();closeAttStatusOverlay()}
});
window.addEventListener('scroll',()=>{if(activeAttOverlayCtx)closeAttStatusOverlay()},true);
window.addEventListener('resize',()=>{if(activeAttOverlayCtx)closeAttStatusOverlay()});

function renderAttendanceLastSessionBanner(){
 const banner=$('attendanceLastSessionBanner');
 if(!banner)return;
 const classId=$('registerClass')?.value||'';
 const date=$('registerDate')?.value||'';
 const markedNow=Object.keys(marks).length;
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const matchingLatest=classId
  ?(attendanceHistorySessions.find(s=>s.class_id===classId&&String(s.attendance_date||'').slice(0,10)!==date)||attendanceHistorySessions[0])
  :attendanceHistorySessions[0];
 if(markedNow===0&&matchingLatest){
  const latestDate=String(matchingLatest.attendance_date||'').slice(0,10);
  const latestCls=classById.get(matchingLatest.class_id)||'Class';
  const c=attendanceHistoryCounts.get(matchingLatest.id)||{total:0};
  banner.className='message';
  banner.innerHTML=(classId
   ?('No attendance has been marked yet for <strong>'+esc(classById.get(classId)||'this class')+'</strong> on <strong>'+esc(date)+'</strong>. ')
   :('Select a class above to mark today\'s register, or jump straight to a previous saved session. '))
   +'Most recent saved register: <strong>'+esc(latestCls)+' · '+esc(latestDate)+'</strong> ('+c.total+' marked). '
   +'<button type="button" class="secondary btn-sm" data-open-latest-att="'+esc(matchingLatest.class_id)+'" data-open-latest-date="'+esc(latestDate)+'" style="margin-left:8px">Open last saved register</button>';
  banner.classList.remove('hidden');
 }else{
  banner.classList.add('hidden');
  banner.textContent='';
 }
}

$('attendanceLastSessionBanner')?.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-open-latest-att]');
 if(!btn)return;
 const targetClass=btn.dataset.openLatestAtt||'';
 const targetDate=btn.dataset.openLatestDate||'';
 if(targetClass&&!$('registerClass').disabled)$('registerClass').value=targetClass;
 if(targetDate)$('registerDate').value=targetDate;
 marks={};currentRegisterSession=null;
 try{
  await loadRegister({refreshHistory:false});
  renderRegister();
  renderAttendanceHistory();
 }catch(err){msg(err.message||'Could not open that saved register.','error')}
});

function renderRegister(){
 closeAttStatusOverlay();
 const host=$('registerList');
 if(!host)return;
 const classId=$('registerClass').value;
 const list=getRegisterDisplayStudents(classId);
 const regQuery=String($('registerStudentSearch')?.value||'').trim().toLowerCase();
 const visibleList=regQuery?list.filter(s=>(s.full_name||'').toLowerCase().includes(regQuery)||(s.student_code||'').toLowerCase().includes(regQuery)):list;
 let presentCount=0,lateCount=0,absentCount=0,markedCount=0;
 list.forEach(s=>{
  const st=marks[s.id]||'unmarked';
  if(st==='present'){presentCount++;markedCount++;}
  else if(st==='late'){lateCount++;markedCount++;}
  else if(st==='absent'){absentCount++;markedCount++;}
 });
 if(!classId){
  host.innerHTML='<p class="muted" style="padding:14px 4px">Choose a class above to mark attendance, or select any saved session in <strong>Previous attendance sessions</strong> below.</p>';
 }else if(!list.length){
  host.innerHTML='<p class="muted" style="padding:14px 4px">No active students are assigned to this class yet.</p>';
 }else if(!visibleList.length){
  host.innerHTML='<p class="muted" style="padding:14px 4px">No students in this class match "'+esc($('registerStudentSearch')?.value?.trim()||'')+'".</p>';
 }else{
  const rowsHtml=visibleList.map(s=>{
   const status=marks[s.id]||'unmarked';
   const isSaving=pendingStudentMarks.has(s.id);
   const prev=studentPreviousAttendance.get(s.id);
   const prevHtml=prev
    ?('<span>Last: <strong>'+esc(formatAttStatusLabel(prev.lastStatus))+'</strong> · '+esc(prev.lastDate)+'</span><span class="sf-att-prev-counts">'+prev.present+'P · '+prev.late+'L · '+prev.absent+'A ('+prev.total+' total)</span><button type="button" class="sf-att-link-btn" data-open-student-history="'+esc(s.id)+'">View full log</button>')
    :'<span class="muted">No saved history yet</span>';
   const stuPhoto=sanitizeStudentPhotoSource(s.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,s.id);
   const stuAvatar='<span class="sf-record-avatar'+(stuPhoto?' has-photo':'')+'" aria-hidden="true">'+renderAvatarInnerHtml({photoUrl:stuPhoto,name:s.full_name,fallbackInitials:getStudentInitials(s.full_name)})+'</span>';
   return '<tr>'
    +'<td><div class="sf-att-student-cell">'+stuAvatar+'<div style="min-width:0"><span class="sf-att-student-name">'+esc(s.full_name)+(s._outsideActiveClass?' <small class="muted">(archived / moved)</small>':'')+'</span><span class="sf-att-student-meta">'+esc(s.student_code||'No admission number')+'</span></div></div></td>'
    +'<td class="sf-att-prev-cell">'+prevHtml+'</td>'
    +'<td>'+buildAttStatusControlsHtml({studentId:s.id,status,isSaving})+'</td>'
    +'</tr>';
  }).join('');
  host.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table"><thead><tr><th>Student</th><th>Previous Attendance</th><th>Status (Click to update)</th></tr></thead><tbody>'+rowsHtml+'</tbody></table></div>';
 }
 renderAttendanceLastSessionBanner();
 if(typeof renderSavedDateJumpOptions==='function')renderSavedDateJumpOptions();
 if(typeof renderAttendanceAutomationBar==='function')renderAttendanceAutomationBar(classId,list);
 if(typeof renderAbsentAlertPanelUi==='function')renderAbsentAlertPanelUi(classId,list);
 if(typeof renderAttendanceAlertsPanel==='function')renderAttendanceAlertsPanel();
 const sessionTag=currentRegisterSession?.status?' · Register '+currentRegisterSession.status:'';
 const filterTag=regQuery?(' · Showing '+visibleList.length+' matching'):'';
 $('registerSummary').textContent=list.length?(list.length+' students · '+presentCount+' present · '+lateCount+' late · '+absentCount+' absent'+sessionTag+filterTag):'No students in this class yet.';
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

function buildExpandedHistorySessionTableHtml(session){
 const recMap=attendanceHistoryRecordsBySession.get(session.id)||new Map();
 const activeInClass=getRegisterStudents(session.class_id);
 const seen=new Set(activeInClass.map(s=>s.id));
 const extra=[];
 for(const [sid] of recMap.entries()){
  if(seen.has(sid))continue;
  seen.add(sid);
  const found=students.find(s=>s.id===sid);
  if(found)extra.push({...found,_outsideActiveClass:true});
  else extra.push({id:sid,full_name:'Student record ('+sid.slice(0,8)+')',student_code:'',class_id:session.class_id,active:false,_outsideActiveClass:true});
 }
 const list=[...activeInClass,...extra];
 if(!list.length){
  return '<p class="muted" style="margin:0">No students found for this class session.</p>';
 }
 return '<div class="sf-att-table-wrap"><table class="sf-att-table"><thead><tr><th>Student</th><th>Status (Instant update)</th></tr></thead><tbody>'
  +list.map(s=>{
   const rec=recMap.get(s.id);
   const status=rec?.status||'unmarked';
   const isSaving=pendingStudentMarks.has(session.id+':'+s.id);
   return '<tr>'
    +'<td><span class="sf-att-student-name">'+esc(s.full_name)+(s._outsideActiveClass?' <small class="muted">(archived / moved)</small>':'')+'</span><span class="sf-att-student-meta">'+esc(s.student_code||'No admission number')+'</span></td>'
    +'<td>'+buildAttStatusControlsHtml({studentId:s.id,status,isSaving,sessionId:session.id})+'</td>'
    +'</tr>';
  }).join('')
  +'</tbody></table></div>';
}

function renderAttendanceHistory(){
 const box=$('attendanceHistory');if(!box)return;
 const countBadge=$('attendanceHistoryCount');
 const totalMarks=[...attendanceHistoryCounts.values()].reduce((acc,c)=>acc+(c.total||0),0);
 if(countBadge){
  countBadge.textContent=attendanceHistorySessions.length+' saved '+(attendanceHistorySessions.length===1?'register':'registers')+' · '+totalMarks+' '+(totalMarks===1?'mark':'marks');
 }
 if(attendanceHistoryError){
  box.innerHTML='<div class="message error">Could not load previous attendance sessions: '+esc(attendanceHistoryError)+'</div>';
  return;
 }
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
   :'<p class="muted">No saved attendance sessions were returned for your school yet. Once any student is marked in a class register, the session is saved here automatically across all dates.</p>';
  return;
 }
 box.innerHTML=rows.map(s=>{
  const clsName=classById.get(s.class_id)||'Class unavailable';
  const dateStr=String(s.attendance_date||'').slice(0,10);
  const counts=attendanceHistoryCounts.get(s.id)||{total:0,present:0,late:0,absent:0};
  const isOpen=openClass===s.class_id&&openDate===dateStr;
  const isExpanded=expandedHistorySessions.has(s.id);
  const statusLabel=s.status==='submitted'?'Submitted':'Draft';
  const countLine=counts.total
   ?(counts.total+' marked · '+counts.present+' present · '+counts.late+' late · '+counts.absent+' absent')
   :'0 students marked yet';
  return '<div class="sf-att-history-item">'
   +'<div class="sf-att-history-head">'
   +'<div style="flex:1;min-width:0"><strong>'+esc(dateStr)+' · '+esc(clsName)+'</strong>'+(isOpen?' <small class="muted">(open above)</small>':'')+'<br><small>'+esc(countLine)+'</small><br><span class="status">'+esc(statusLabel)+'</span></div>'
   +'<div class="row-tight" style="flex-wrap:wrap;justify-content:flex-end">'
   +'<button type="button" class="secondary btn-sm" data-att-history-expand="'+esc(s.id)+'">'+(isExpanded?'Hide students':'View / Edit students')+'</button>'
   +'<button type="button" class="'+(isOpen?'':'secondary ')+'btn-sm" data-att-history-class="'+esc(s.class_id)+'" data-att-history-date="'+esc(dateStr)+'">'+(isOpen?'Reload above':'Open in register')+'</button>'
   +'</div></div>'
   +(isExpanded?'<div class="sf-att-history-drawer">'+buildExpandedHistorySessionTableHtml(s)+'</div>':'')
   +'</div>';
 }).join('');
 if(typeof renderAttendanceAlertsPanel==='function')renderAttendanceAlertsPanel();
}

async function saveHistoricalAttendanceMark(sessionId,studentId,status){
 const lockKey=sessionId+':'+studentId;
 pendingStudentMarks.add(lockKey);
 renderAttendanceHistory();
 if(typeof renderHistoricalAttendanceView==='function')renderHistoricalAttendanceView();
 try{
  const {data,error}=await db.from('attendance_records').upsert(
   {session_id:sessionId,student_id:studentId,status,marked_by:user.id,marked_at:new Date().toISOString()},
   {onConflict:'session_id,student_id'}
  ).select('id,session_id,student_id,status,marked_at').single();
  if(error)throw error;
  if(currentRegisterSession?.id===sessionId){
   marks[studentId]=status;
   if(data?.id)markRecordIds.set(data.id,studentId);
  }
  analyticsCentre.invalidate(['attendance']);
  await loadAttendanceHistory();
  renderRegister();
  if(activeTab==='overview')loadOverviewAnalytics().catch(()=>{});
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(studentId).catch(()=>{});
  }
  const stuName=students.find(s=>s.id===studentId)?.full_name||'Student';
  showToast('Updated past attendance: '+stuName+' marked '+formatAttStatusLabel(status)+'.',{type:'success',title:'Attendance updated',key:'att-hist'});
 }catch(err){
  msg(err.message||'Could not update attendance status.','error');
 }finally{
  pendingStudentMarks.delete(lockKey);
  renderAttendanceHistory();
  if(typeof renderHistoricalAttendanceView==='function')renderHistoricalAttendanceView();
 }
}

async function clearHistoricalAttendanceMark(sessionId,studentId){
 const lockKey=sessionId+':'+studentId;
 pendingStudentMarks.add(lockKey);
 renderAttendanceHistory();
 if(typeof renderHistoricalAttendanceView==='function')renderHistoricalAttendanceView();
 try{
  const {error}=await db.from('attendance_records').delete().eq('session_id',sessionId).eq('student_id',studentId);
  if(error)throw error;
  if(currentRegisterSession?.id===sessionId){
   delete marks[studentId];
   for(const [recId,sid] of markRecordIds.entries()){if(sid===studentId)markRecordIds.delete(recId);}
  }
  analyticsCentre.invalidate(['attendance']);
  await loadAttendanceHistory();
  renderRegister();
  if(activeTab==='overview')loadOverviewAnalytics().catch(()=>{});
  if(activeProfileStudentId===studentId&&!$('studentProfilePanel').classList.contains('hidden')){
   loadStudentProfileAttendance(studentId).catch(()=>{});
  }
  const stuName=students.find(s=>s.id===studentId)?.full_name||'Student';
  showToast('Cleared past attendance mark for '+stuName+'.',{type:'info',title:'Attendance cleared',key:'att-hist'});
 }catch(err){
  msg(err.message||'Could not clear attendance mark.','error');
 }finally{
  pendingStudentMarks.delete(lockKey);
  renderAttendanceHistory();
  if(typeof renderHistoricalAttendanceView==='function')renderHistoricalAttendanceView();
 }
}

async function loadAttendanceHistory(){
 const box=$('attendanceHistory');if(!box||!profile?.school_id)return;
 attendanceHistoryError='';
 try{
  const isTeacher=profile.role==='teacher';
  const teacherClassId=isTeacher?(classes.find(c=>c.teacher_id===user?.id)?.id||''):'';
  const {rows}=await fetchAllRows(()=>{
   let q=db.from('attendance_sessions').select('id,class_id,attendance_date,status,submitted_at').eq('school_id',profile.school_id).order('attendance_date',{ascending:false}).order('id',{ascending:false});
   if(isTeacher&&teacherClassId)q=q.eq('class_id',teacherClassId);
   return q;
  });
  attendanceHistorySessions=rows||[];
  const sessionDateById=new Map(attendanceHistorySessions.map(s=>[s.id,String(s.attendance_date||'').slice(0,10)]));
  const nextCounts=new Map();
  const nextBySession=new Map();
  const nextStudentHist=new Map();
  const ids=attendanceHistorySessions.map(s=>s.id);
  if(ids.length){
   const recRes=await fetchByChunkedIn(db,'attendance_records','id,session_id,student_id,status,marked_at','session_id',ids);
   for(const r of (recRes.rows||[])){
    let bucket=nextCounts.get(r.session_id);
    if(!bucket){bucket={total:0,present:0,late:0,absent:0};nextCounts.set(r.session_id,bucket);}
    bucket.total++;
    if(r.status==='present')bucket.present++;
    else if(r.status==='late')bucket.late++;
    else if(r.status==='absent')bucket.absent++;

    let sessMap=nextBySession.get(r.session_id);
    if(!sessMap){sessMap=new Map();nextBySession.set(r.session_id,sessMap);}
    sessMap.set(r.student_id,r);

    const sDate=sessionDateById.get(r.session_id)||'';
    let stAgg=nextStudentHist.get(r.student_id);
    if(!stAgg){stAgg={lastDate:'',lastStatus:'',total:0,present:0,late:0,absent:0};nextStudentHist.set(r.student_id,stAgg);}
    stAgg.total++;
    if(r.status==='present')stAgg.present++;
    else if(r.status==='late')stAgg.late++;
    else if(r.status==='absent')stAgg.absent++;
    if(sDate&&(!stAgg.lastDate||sDate>=stAgg.lastDate)){
     stAgg.lastDate=sDate;
     stAgg.lastStatus=r.status;
    }
   }
  }
  attendanceHistoryCounts=nextCounts;
  attendanceHistoryRecordsBySession=nextBySession;
  studentPreviousAttendance=nextStudentHist;
 }catch(err){
  attendanceHistoryError=err?.message||String(err);
 }
 renderAttendanceHistory();
 renderAttendanceLastSessionBanner();
 if(typeof renderSavedDateJumpOptions==='function')renderSavedDateJumpOptions();
 if(typeof renderHistoricalAttendanceView==='function')renderHistoricalAttendanceView();
 if(typeof updateMonthlyAttendanceReportBar==='function')updateMonthlyAttendanceReportBar();
}

$('attendanceHistoryClass')?.addEventListener('change',renderAttendanceHistory);
$('attendanceHistoryDate')?.addEventListener('change',renderAttendanceHistory);
$('attendanceHistoryReset')?.addEventListener('click',()=>{
 if($('attendanceHistoryClass'))$('attendanceHistoryClass').value='';
 if($('attendanceHistoryDate'))$('attendanceHistoryDate').value='';
 renderAttendanceHistory();
});
$('attendanceHistory')?.addEventListener('click',async e=>{
 const trig=e.target.closest('[data-att-overlay-trigger]');
 if(trig){e.stopPropagation();openAttStatusOverlay(trig);return}
 const quickBtn=e.target.closest('button[data-student][data-att-session]');
 if(quickBtn){
  await saveHistoricalAttendanceMark(quickBtn.dataset.attSession,quickBtn.dataset.student,quickBtn.dataset.status);
  return;
 }
 const expBtn=e.target.closest('[data-att-history-expand]');
 if(expBtn){
  const sid=expBtn.dataset.attHistoryExpand;
  if(expandedHistorySessions.has(sid))expandedHistorySessions.delete(sid);
  else expandedHistorySessions.add(sid);
  renderAttendanceHistory();
  return;
 }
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

/* --- Offline Attendance Sync Queue (Zero-Cost Resilience for Poor Connectivity) --- */
function offlineAttQueueKey(){
 return 'sf-offline-att-queue:'+(profile?.school_id||'default');
}
function readOfflineAttQueue(){
 try{
  const raw=localStorage.getItem(offlineAttQueueKey());
  const parsed=raw?JSON.parse(raw):[];
  return Array.isArray(parsed)?parsed:[];
 }catch(_e){return []}
}
function writeOfflineAttQueue(items){
 try{localStorage.setItem(offlineAttQueueKey(),JSON.stringify(items))}catch(_e){}
 updateOfflineBannerUi();
}
function enqueueOfflineAttMarks(classId,date,entries,submit=false){
 const queue=readOfflineAttQueue();
 const byKey=new Map(queue.map(item=>[item.classId+'|'+item.date+'|'+item.studentId,item]));
 const nowIso=new Date().toISOString();
 for(const [studentId,status] of entries){
  byKey.set(classId+'|'+date+'|'+studentId,{
   classId,date,studentId,status,submit:Boolean(submit),markedAt:nowIso
  });
 }
 writeOfflineAttQueue([...byKey.values()]);
}
function isLikelyNetworkError(err){
 if(typeof navigator!=='undefined'&&navigator.onLine===false)return true;
 const m=String(err?.message||err||'').toLowerCase();
 return m.includes('failed to fetch')||m.includes('networkerror')||m.includes('network request failed')||m.includes('load failed')||m.includes('offline')||m.includes('fetch');
}
function updateNetworkStatusIndicator(){
 const btn=$('networkStatusBtn');
 const lbl=$('networkStatusLabel');
 if(!btn||!lbl)return;
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 const queue=readOfflineAttQueue();
 btn.classList.remove('is-online','is-offline','is-syncing');
 if(offline){
  btn.classList.add('is-offline');
  lbl.textContent=queue.length?('Offline · '+queue.length+' queued'):'Offline';
  const tip=queue.length
   ?('Offline — '+queue.length+' attendance mark'+(queue.length===1?'':'s')+' queued on this device for auto-sync.')
   :'Offline — attendance marks will be queued locally until internet returns.';
  btn.title=tip;
  btn.setAttribute('aria-label',tip);
 }else if(flushingOfflineAtt||queue.length>0){
  btn.classList.add('is-syncing');
  lbl.textContent=flushingOfflineAtt?('Syncing '+queue.length):(queue.length+' queued');
  const tip=flushingOfflineAtt
   ?'Back online — syncing queued attendance marks to your school register.'
   :(queue.length+' queued attendance mark'+(queue.length===1?'':'s')+' ready to sync. Click to sync now.');
  btn.title=tip;
  btn.setAttribute('aria-label',tip);
 }else{
  btn.classList.add('is-online');
  lbl.textContent='Online';
  const tip='Connected to SchoolFlow — attendance updates save directly to your school register.';
  btn.title=tip;
  btn.setAttribute('aria-label',tip);
 }
}
function updateOfflineBannerUi(){
 updateNetworkStatusIndicator();
 const banner=$('sfOfflineBanner');
 if(!banner)return;
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 const queue=readOfflineAttQueue();
 const titleEl=$('sfOfflineTitle');
 const descEl=$('sfOfflineDesc');
 const syncBtn=$('sfSyncOfflineAttBtn');
 if(!offline&&queue.length===0){
  banner.classList.add('hidden');
  return;
 }
 banner.classList.remove('hidden');
 if(offline){
  banner.classList.add('is-offline');
  if(titleEl)titleEl.textContent='Working offline';
  if(descEl)descEl.textContent=queue.length
   ?(queue.length+' attendance mark'+(queue.length===1?'':'s')+' saved on this device. They will sync automatically when internet returns.')
   :'No internet connection detected. Attendance marks you tap will queue safely on this device.';
  syncBtn?.classList.add('hidden');
 }else{
  banner.classList.remove('is-offline');
  if(titleEl)titleEl.textContent='Back online · '+queue.length+' queued mark'+(queue.length===1?'':'s');
  if(descEl)descEl.textContent='Syncing offline attendance marks to your school register…';
  syncBtn?.classList.remove('hidden');
 }
}
let flushingOfflineAtt=false;
async function flushOfflineAttendanceQueue({silent=false}={}){
 if(flushingOfflineAtt||!profile?.school_id||!user?.id)return;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){updateOfflineBannerUi();return}
 const queue=readOfflineAttQueue();
 if(!queue.length){updateOfflineBannerUi();return}
 flushingOfflineAtt=true;
 updateNetworkStatusIndicator();
 const syncBtn=$('sfSyncOfflineAttBtn');
 if(syncBtn){syncBtn.disabled=true;syncBtn.textContent='Syncing…'}
 try{
  const bySession=new Map();
  for(const item of queue){
   const k=item.classId+'|'+item.date;
   if(!bySession.has(k))bySession.set(k,{classId:item.classId,date:item.date,submit:false,items:[]});
   const grp=bySession.get(k);
   if(item.submit)grp.submit=true;
   grp.items.push(item);
  }
  const remaining=[];
  let syncedCount=0;
  for(const grp of bySession.values()){
   try{
    const session=await ensureAttendanceSession(grp.classId,grp.date,grp.submit?'submitted':null);
    const payload=grp.items.map(it=>({
     session_id:session.id,
     student_id:it.studentId,
     status:it.status,
     marked_by:user.id,
     marked_at:it.markedAt||new Date().toISOString()
    }));
    const {error}=await db.from('attendance_records').upsert(payload,{onConflict:'session_id,student_id'});
    if(error)throw error;
    syncedCount+=grp.items.length;
   }catch(_err){
    remaining.push(...grp.items);
   }
  }
  writeOfflineAttQueue(remaining);
  if(syncedCount>0){
   analyticsCentre.invalidate(['attendance']);
   loadAttendanceHistory().catch(()=>{});
   if(activeTab==='overview')renderWorkspaceOverview();
   if(!silent)msg('Synced '+syncedCount+' offline attendance mark'+(syncedCount===1?'':'s')+' to your school register.','success');
  }
 }finally{
  flushingOfflineAtt=false;
  if(syncBtn){syncBtn.disabled=false;syncBtn.textContent='Sync queued marks'}
  updateOfflineBannerUi();
 }
}
$('networkStatusBtn')?.addEventListener('click',()=>{
 const offline=typeof navigator!=='undefined'&&navigator.onLine===false;
 const queue=readOfflineAttQueue();
 if(offline){
  showToast(
   queue.length
    ?('You are currently offline with '+queue.length+' queued attendance mark'+(queue.length===1?'':'s')+'. They will upload automatically when internet returns.')
    :'You are currently offline. Any attendance marks you record will be queued safely on this device and synced once internet returns.',
   {type:'warning',title:'Offline mode',key:'net-status'}
  );
 }else if(queue.length>0){
  showToast('Syncing '+queue.length+' queued attendance mark'+(queue.length===1?'':'s')+' now…',{type:'info',title:'Syncing attendance',key:'net-status'});
  flushOfflineAttendanceQueue().catch(e=>msg(e.message||'Could not sync queued attendance marks yet.','error'));
 }else{
  showToast('Connected to SchoolFlow. Attendance updates save directly to your school register.',{type:'success',title:'Online',key:'net-status'});
 }
});
window.addEventListener('online',()=>{
 updateOfflineBannerUi();
 const queued=readOfflineAttQueue().length;
 showToast(
  queued
   ?('Back online. Syncing '+queued+' queued attendance mark'+(queued===1?'':'s')+' to your school register.')
   :'Connection restored. Attendance updates will now save directly to your school register.',
  {type:'success',title:'Back online',key:'net-status'}
 );
 flushOfflineAttendanceQueue().catch(()=>{});
});
window.addEventListener('offline',()=>{
 updateOfflineBannerUi();
 showToast('You are offline. Attendance marks will be queued on this device and synced automatically once your connection returns.',{type:'warning',title:'Offline mode',key:'net-status'});
});
$('sfSyncOfflineAttBtn')?.addEventListener('click',()=>{
 flushOfflineAttendanceQueue().catch(e=>msg(e.message||'Could not sync queued attendance marks yet.','error'));
});
mountPwaInstallPrompt($('installPwaBtn'),{
 onInstalled:()=>msg('SchoolFlow app installed on your device.','success')
});
updateOfflineBannerUi();
if(typeof navigator!=='undefined'&&navigator.onLine===false){
 showToast('You are currently offline. Attendance marks will be queued locally until internet returns.',{type:'warning',title:'Offline mode',key:'net-status'});
}

async function saveSingleAttendanceMark(studentId,status){
 const classId=$('registerClass').value,date=$('registerDate').value;
 if(!classId||!date)return;
 const stuName=students.find(s=>s.id===studentId)?.full_name||'Student';
 const prev=marks[studentId];
 marks[studentId]=status;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  enqueueOfflineAttMarks(classId,date,[[studentId,status]],false);
  renderRegister();
  msg('Offline: saved '+stuName+' as '+formatAttStatusLabel(status)+' locally. It will sync automatically once internet returns.','warning',{title:'Saved offline',key:'att-mark'});
  return;
 }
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
  showToast(stuName+' marked '+formatAttStatusLabel(status)+' ('+date+').',{type:'success',title:'Attendance saved',key:'att-mark'});
  if(status==='absent'&&typeof maybeAutoDispatchAbsentAlerts==='function'){
   const stuObj=students.find(s=>s.id===studentId)||{id:studentId,full_name:stuName};
   maybeAutoDispatchAbsentAlerts([stuObj],{classId,date,trigger:'on_mark'}).catch(()=>{});
  }
 }catch(err){
  if(isLikelyNetworkError(err)){
   enqueueOfflineAttMarks(classId,date,[[studentId,status]],false);
   msg('Connection dropped: '+stuName+' queued safely on this device and will sync automatically.','warning',{title:'Saved offline',key:'att-mark'});
  }else{
   if(prev===undefined)delete marks[studentId];
   else marks[studentId]=prev;
   msg(err.message||'Could not save attendance mark.','error');
  }
 }finally{
  pendingStudentMarks.delete(studentId);
  renderRegister();
 }
}

async function clearSingleAttendanceMark(studentId){
 const prev=marks[studentId];
 if(prev===undefined)return;
 const stuName=students.find(s=>s.id===studentId)?.full_name||'Student';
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
  showToast('Cleared attendance mark for '+stuName+'.',{type:'info',title:'Mark cleared',key:'att-mark'});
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
 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  entries.forEach(([id,st])=>{marks[id]=st});
  enqueueOfflineAttMarks(classId,date,entries,submit);
  renderRegister();
  msg('Offline: queued '+entries.length+' attendance mark'+(entries.length===1?'':'s')+' locally. They will sync automatically once internet returns.','');
  return;
 }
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
  if(isLikelyNetworkError(err)){
   enqueueOfflineAttMarks(classId,date,entries,submit);
   msg('Connection dropped: queued '+entries.length+' attendance mark'+(entries.length===1?'':'s')+' on this device for automatic sync.','');
   return;
  }
  marks=prevSnapshot;
  throw err;
 }finally{
  entries.forEach(([id])=>pendingStudentMarks.delete(id));
  renderRegister();
 }
}

$('registerList').addEventListener('click',e=>{
 const histLink=e.target.closest('[data-open-student-history]');
 if(histLink){openStudentInHistoricalView(histLink.dataset.openStudentHistory);return}
 const trig=e.target.closest('[data-att-overlay-trigger]');
 if(trig){e.stopPropagation();openAttStatusOverlay(trig);return}
 const clearBtn=e.target.closest('button[data-clear-student]');
 if(clearBtn){clearSingleAttendanceMark(clearBtn.dataset.clearStudent);return}
 const b=e.target.closest('button[data-student]');
 if(!b)return;
 saveSingleAttendanceMark(b.dataset.student,b.dataset.status);
});
$('registerClass').addEventListener('change',async()=>{try{marks={};currentRegisterSession=null;await loadRegister({refreshHistory:false});renderRegister()}catch(e){msg(e.message||'Unable to load register.','error')}});
$('registerDate').addEventListener('change',async()=>{try{marks={};currentRegisterSession=null;await loadRegister({refreshHistory:false});renderRegister()}catch(e){msg(e.message||'Unable to load register.','error')}});

function shiftIsoDate(iso,deltaDays){
 const base=iso&&/^\d{4}-\d{2}-\d{2}$/.test(iso)?new Date(iso+'T12:00:00'):new Date();
 base.setDate(base.getDate()+deltaDays);
 return [base.getFullYear(),String(base.getMonth()+1).padStart(2,'0'),String(base.getDate()).padStart(2,'0')].join('-');
}

async function openRegisterForClassAndDate(classId,dateStr){
 if(classId&&$('registerClass')&&!$('registerClass').disabled)$('registerClass').value=classId;
 if(dateStr&&$('registerDate'))$('registerDate').value=dateStr;
 marks={};currentRegisterSession=null;
 setAttendanceViewMode('register',{skipLoad:true});
 try{
  await loadRegister({refreshHistory:false});
  renderRegister();
  renderAttendanceHistory();
  if(typeof loadAbsentAlertState==='function')loadAbsentAlertState().catch(()=>{});
 }catch(e){msg(e.message||'Unable to load register.','error')}
}

$('registerDatePrev')?.addEventListener('click',()=>{
 const next=shiftIsoDate($('registerDate')?.value||today(),-1);
 openRegisterForClassAndDate($('registerClass')?.value||'',next);
});
$('registerDateNext')?.addEventListener('click',()=>{
 const next=shiftIsoDate($('registerDate')?.value||today(),1);
 openRegisterForClassAndDate($('registerClass')?.value||'',next);
});
$('registerDateToday')?.addEventListener('click',()=>{
 openRegisterForClassAndDate($('registerClass')?.value||'',today());
});

function renderSavedDateJumpOptions(){
 const sel=$('registerSavedDateJump');
 if(!sel)return;
 const activeClassId=$('registerClass')?.value||'';
 const activeDate=$('registerDate')?.value||'';
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const scoped=activeClassId
  ?attendanceHistorySessions.filter(s=>s.class_id===activeClassId)
  :attendanceHistorySessions;
 const list=scoped.length?scoped:attendanceHistorySessions;
 if(!list.length){
  sel.innerHTML='<option value="">No saved register dates yet</option>';
  sel.disabled=true;
  return;
 }
 sel.disabled=false;
 const placeholder=activeClassId&&scoped.length
  ?('Jump to saved date ('+scoped.length+' saved)…')
  :('Jump to any saved register ('+list.length+' saved)…');
 sel.innerHTML='<option value="">'+esc(placeholder)+'</option>'+list.map(s=>{
  const d=String(s.attendance_date||'').slice(0,10);
  const cName=classById.get(s.class_id)||'Class';
  const cnt=attendanceHistoryCounts.get(s.id)||{total:0,present:0,late:0,absent:0};
  const label=(activeClassId&&scoped.length?d:(d+' · '+cName))+' ('+cnt.present+'P/'+cnt.late+'L/'+cnt.absent+'A)';
  const val=s.class_id+'|'+d;
  const selected=(s.class_id===activeClassId&&d===activeDate)?' selected':'';
  return '<option value="'+esc(val)+'"'+selected+'>'+esc(label)+'</option>';
 }).join('');
}

$('registerSavedDateJump')?.addEventListener('change',e=>{
 const raw=String(e.target.value||'');
 if(!raw||!raw.includes('|'))return;
 const [clsId,d]=raw.split('|');
 openRegisterForClassAndDate(clsId,d);
});

function setAttendanceViewMode(mode,{skipLoad=false}={}){
 attendanceViewMode=mode==='history'?'history':'register';
 const isHistory=attendanceViewMode==='history';
 $('attendanceRegisterPanel')?.classList.toggle('hidden',isHistory);
 $('attendanceHistoricalPanel')?.classList.toggle('hidden',!isHistory);
 $('attDateStepperWrap')?.classList.toggle('hidden',isHistory);
 $('attModeRegisterBtn')?.classList.toggle('is-active',!isHistory);
 $('attModeRegisterBtn')?.setAttribute('aria-selected',String(!isHistory));
 $('attModeHistoryBtn')?.classList.toggle('is-active',isHistory);
 $('attModeHistoryBtn')?.setAttribute('aria-selected',String(isHistory));
 closeAttStatusOverlay();
 if(isHistory){
  if(!skipLoad&&!attendanceHistorySessions.length&&profile?.school_id){
   loadAttendanceHistory().catch(()=>{});
  }else{
   renderHistoricalAttendanceView();
  }
 }
}

function setHistoricalLens(lens){
 histAttendanceLens=lens==='students'?'students':'classes';
 const isStudents=histAttendanceLens==='students';
 $('histAttClassesPane')?.classList.toggle('hidden',isStudents);
 $('histAttStudentsPane')?.classList.toggle('hidden',!isStudents);
 $('histLensClassesBtn')?.classList.toggle('is-active',!isStudents);
 $('histLensClassesBtn')?.setAttribute('aria-selected',String(!isStudents));
 $('histLensStudentsBtn')?.classList.toggle('is-active',isStudents);
 $('histLensStudentsBtn')?.setAttribute('aria-selected',String(isStudents));
 closeAttStatusOverlay();
 renderHistoricalAttendanceView();
}

function applyHistoricalDatePreset(rangeKey){
 histAttendanceRange=rangeKey||'all';
 document.querySelectorAll('[data-hist-range]').forEach(btn=>{
  btn.classList.toggle('is-active',btn.dataset.histRange===histAttendanceRange);
 });
 const fromInput=$('histAttFrom');
 const toInput=$('histAttTo');
 if(histAttendanceRange==='all'){
  if(fromInput)fromInput.value='';
  if(toInput)toInput.value='';
 }else{
  const days=Number(histAttendanceRange)||30;
  const end=today();
  const start=shiftIsoDate(end,-(days-1));
  if(fromInput)fromInput.value=start;
  if(toInput)toInput.value=end;
 }
 renderHistoricalAttendanceView();
}

function openStudentInHistoricalView(studentId){
 if(!studentId)return;
 const st=students.find(s=>s.id===studentId);
 if($('histAttClass')&&!$('histAttClass').disabled){
  $('histAttClass').value=st?.class_id||'';
 }
 if($('histAttSearch'))$('histAttSearch').value=st?.full_name||'';
 expandedHistoricalStudents.clear();
 expandedHistoricalStudents.add(studentId);
 applyHistoricalDatePreset('all');
 setHistoricalLens('students');
 setAttendanceViewMode('history',{skipLoad:false});
 $('attendanceHistoricalPanel')?.scrollIntoView({behavior:'smooth',block:'start'});
}

function getFilteredHistoricalData(){
 const fromVal=$('histAttFrom')?.value||'';
 const toVal=$('histAttTo')?.value||'';
 const classFilter=$('histAttClass')?.value||'';
 const searchQuery=String($('histAttSearch')?.value||'').trim().toLowerCase();
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const filteredSessions=attendanceHistorySessions.filter(s=>{
  const d=String(s.attendance_date||'').slice(0,10);
  if(classFilter&&s.class_id!==classFilter)return false;
  if(fromVal&&d&&d<fromVal)return false;
  if(toVal&&d&&d>toVal)return false;
  return true;
 });
 const classTotalsMap=new Map();
 const studentStatsMap=new Map();
 let totalPresent=0,totalLate=0,totalAbsent=0,totalMarks=0;

 const ensureClassAgg=cid=>{
  let agg=classTotalsMap.get(cid);
  if(!agg){
   agg={classId:cid,className:classById.get(cid)||'Class unavailable',sessions:0,present:0,late:0,absent:0,total:0,lastDate:''};
   classTotalsMap.set(cid,agg);
  }
  return agg;
 };

 const ensureStudentAgg=(sid,fallbackClassId)=>{
  let agg=studentStatsMap.get(sid);
  if(!agg){
   const found=students.find(x=>x.id===sid);
   const cid=found?.class_id||fallbackClassId||'';
   agg={
    studentId:sid,
    fullName:found?.full_name||('Student ('+sid.slice(0,8)+')'),
    studentCode:found?.student_code||'',
    classId:cid,
    className:classById.get(cid)||'Unassigned',
    archived:Boolean(!found||found.active===false),
    present:0,late:0,absent:0,total:0,lastDate:'',lastStatus:'',
    records:[]
   };
   studentStatsMap.set(sid,agg);
  }
  return agg;
 };

 for(const s of filteredSessions){
  const d=String(s.attendance_date||'').slice(0,10);
  const cAgg=ensureClassAgg(s.class_id);
  cAgg.sessions++;
  if(d&&(!cAgg.lastDate||d>cAgg.lastDate))cAgg.lastDate=d;
  const recMap=attendanceHistoryRecordsBySession.get(s.id)||new Map();
  for(const [sid,rec] of recMap.entries()){
   const st=rec?.status||'';
   if(st==='present'){cAgg.present++;totalPresent++;}
   else if(st==='late'){cAgg.late++;totalLate++;}
   else if(st==='absent'){cAgg.absent++;totalAbsent++;}
   else continue;
   cAgg.total++;totalMarks++;
   const stAgg=ensureStudentAgg(sid,s.class_id);
   if(st==='present')stAgg.present++;
   else if(st==='late')stAgg.late++;
   else if(st==='absent')stAgg.absent++;
   stAgg.total++;
   if(d&&(!stAgg.lastDate||d>=stAgg.lastDate)){stAgg.lastDate=d;stAgg.lastStatus=st;}
   stAgg.records.push({sessionId:s.id,date:d,classId:s.class_id,className:classById.get(s.class_id)||'Class',status:st});
  }
 }

 const rosterStudents=students.filter(s=>{
  if(s.active===false)return false;
  if(classFilter&&s.class_id!==classFilter)return false;
  return true;
 });
 for(const st of rosterStudents){
  ensureStudentAgg(st.id,st.class_id);
 }

 const classRows=Array.from(classTotalsMap.values()).sort((a,b)=>a.className.localeCompare(b.className));
 let studentRows=Array.from(studentStatsMap.values());
 if(classFilter){
  studentRows=studentRows.filter(r=>r.classId===classFilter||r.records.some(rec=>rec.classId===classFilter));
 }
 if(searchQuery){
  studentRows=studentRows.filter(r=>r.fullName.toLowerCase().includes(searchQuery)||r.studentCode.toLowerCase().includes(searchQuery)||r.className.toLowerCase().includes(searchQuery));
 }
 studentRows.forEach(r=>r.records.sort((a,b)=>b.date.localeCompare(a.date)));
 studentRows.sort((a,b)=>b.total-a.total||a.fullName.localeCompare(b.fullName));

 return {
  filteredSessions,
  classRows,
  studentRows,
  totals:{sessions:filteredSessions.length,totalMarks,present:totalPresent,late:totalLate,absent:totalAbsent}
 };
}

function formatAttRateCell(present,late,total){
 if(!total)return '<span class="muted">—</span>';
 const pct=Math.round(((present+late)/total)*100);
 const fillCls=pct>=85?'':(pct>=65?' is-warn':' is-low');
 return '<span class="sf-att-rate-wrap"><span class="sf-att-rate-track" aria-hidden="true"><span class="sf-att-rate-fill'+fillCls+'" style="width:'+pct+'%"></span></span><span>'+pct+'%</span></span>';
}

function renderHistoricalAttendanceView(){
 const strip=$('histAttSummaryStrip');
 const clsHost=$('histAttClassTableHost');
 const stHost=$('histAttStudentTableHost');
 if(!strip||!clsHost||!stHost)return;
 if(attendanceHistoryError){
  strip.innerHTML='';
  const errHtml='<div class="message error">Could not load historical attendance records: '+esc(attendanceHistoryError)+'</div>';
  clsHost.innerHTML=errHtml;
  stHost.innerHTML=errHtml;
  return;
 }
 const {classRows,studentRows,totals}=getFilteredHistoricalData();
 const overallPct=totals.totalMarks?Math.round(((totals.present+totals.late)/totals.totalMarks)*100)+'%':'—';
 strip.innerHTML=''
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Saved registers</span><span class="sf-att-kpi-val">'+totals.sessions+'</span></div>'
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Total marks</span><span class="sf-att-kpi-val">'+totals.totalMarks+'</span></div>'
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Attendance rate</span><span class="sf-att-kpi-val">'+overallPct+'</span></div>'
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Present</span><span class="sf-att-kpi-val is-present">'+totals.present+'</span></div>'
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Late</span><span class="sf-att-kpi-val is-late">'+totals.late+'</span></div>'
  +'<div class="sf-att-kpi-item"><span class="sf-att-kpi-label">Absent</span><span class="sf-att-kpi-val is-absent">'+totals.absent+'</span></div>';

 if(!classRows.length){
  clsHost.innerHTML='<p class="muted" style="padding:12px 4px">'+(attendanceHistorySessions.length?'No class attendance registers fall within this date range or class filter. Click <strong>All dates</strong> to view every saved register.':'No saved attendance registers exist for your school yet. Mark attendance in the Daily register view and class totals will appear here automatically.')+'</p>';
 }else{
  clsHost.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table sf-att-ledger"><thead><tr>'
   +'<th>Class</th><th class="sf-att-num">Registers</th><th class="sf-att-num">Present</th><th class="sf-att-num">Late</th><th class="sf-att-num">Absent</th><th class="sf-att-num">Total</th><th class="sf-att-num">Rate</th><th>Last saved</th><th>Actions</th>'
   +'</tr></thead><tbody>'
   +classRows.map(r=>'<tr>'
    +'<td><strong>'+esc(r.className)+'</strong></td>'
    +'<td class="sf-att-num">'+r.sessions+'</td>'
    +'<td class="sf-att-num sf-att-status-text is-present">'+r.present+'</td>'
    +'<td class="sf-att-num sf-att-status-text is-late">'+r.late+'</td>'
    +'<td class="sf-att-num sf-att-status-text is-absent">'+r.absent+'</td>'
    +'<td class="sf-att-num">'+r.total+'</td>'
    +'<td class="sf-att-num">'+formatAttRateCell(r.present,r.late,r.total)+'</td>'
    +'<td style="font-variant-numeric:tabular-nums">'+esc(r.lastDate||'—')+'</td>'
    +'<td><div class="row-tight" style="gap:6px;flex-wrap:wrap">'
     +'<button type="button" class="secondary btn-sm" data-hist-class-students="'+esc(r.classId)+'">Students</button>'
     +(r.lastDate?'<button type="button" class="secondary btn-sm" data-hist-open-class="'+esc(r.classId)+'" data-hist-open-date="'+esc(r.lastDate)+'">Open latest</button>':'')
    +'</div></td>'
    +'</tr>').join('')
   +'</tbody><tfoot><tr>'
    +'<td>School total ('+classRows.length+' '+(classRows.length===1?'class':'classes')+')</td>'
    +'<td class="sf-att-num">'+totals.sessions+'</td>'
    +'<td class="sf-att-num">'+totals.present+'</td>'
    +'<td class="sf-att-num">'+totals.late+'</td>'
    +'<td class="sf-att-num">'+totals.absent+'</td>'
    +'<td class="sf-att-num">'+totals.totalMarks+'</td>'
    +'<td class="sf-att-num">'+formatAttRateCell(totals.present,totals.late,totals.totalMarks)+'</td>'
    +'<td colspan="2">Present + Late / Total marks</td>'
   +'</tr></tfoot></table></div>';
 }

 if(!studentRows.length){
  stHost.innerHTML='<p class="muted" style="padding:12px 4px">No students match this filter. Clear the search box or select <strong>All classes</strong> to view individual student records.</p>';
 }else{
  stHost.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table sf-att-ledger"><thead><tr>'
   +'<th>Student</th><th>Class</th><th class="sf-att-num">Present</th><th class="sf-att-num">Late</th><th class="sf-att-num">Absent</th><th class="sf-att-num">Total</th><th class="sf-att-num">Rate</th><th>Last record</th><th>History</th>'
   +'</tr></thead><tbody>'
   +studentRows.map(r=>{
    const isExp=expandedHistoricalStudents.has(r.studentId);
    const lastHtml=r.lastDate
     ?('<span class="sf-att-status-text is-'+esc(r.lastStatus)+'">'+esc(formatAttStatusLabel(r.lastStatus))+'</span> · <span style="font-variant-numeric:tabular-nums">'+esc(r.lastDate)+'</span>')
     :'<span class="muted">Not marked in range</span>';
    const mainRow='<tr>'
     +'<td><span class="sf-att-student-name">'+esc(r.fullName)+(r.archived?' <small class="muted">(archived)</small>':'')+'</span><span class="sf-att-student-meta">'+esc(r.studentCode||'No admission number')+'</span></td>'
     +'<td>'+esc(r.className)+'</td>'
     +'<td class="sf-att-num sf-att-status-text is-present">'+r.present+'</td>'
     +'<td class="sf-att-num sf-att-status-text is-late">'+r.late+'</td>'
     +'<td class="sf-att-num sf-att-status-text is-absent">'+r.absent+'</td>'
     +'<td class="sf-att-num">'+r.total+'</td>'
     +'<td class="sf-att-num">'+formatAttRateCell(r.present,r.late,r.total)+'</td>'
     +'<td>'+lastHtml+'</td>'
     +'<td><button type="button" class="secondary btn-sm" data-hist-student-expand="'+esc(r.studentId)+'">'+(isExp?'Hide dates':'View dates ('+r.records.length+')')+'</button></td>'
     +'</tr>';
    if(!isExp)return mainRow;
    const drillInner=r.records.length
     ?('<div class="sf-att-table-wrap"><table class="sf-att-table"><thead><tr><th>Date</th><th>Class</th><th>Status (Instant update)</th><th>Register</th></tr></thead><tbody>'
      +r.records.map(rec=>{
       const isSaving=pendingStudentMarks.has(rec.sessionId+':'+r.studentId);
       return '<tr>'
        +'<td style="font-variant-numeric:tabular-nums"><strong>'+esc(rec.date)+'</strong></td>'
        +'<td>'+esc(rec.className)+'</td>'
        +'<td>'+buildAttStatusControlsHtml({studentId:r.studentId,status:rec.status,isSaving,sessionId:rec.sessionId})+'</td>'
        +'<td><button type="button" class="secondary btn-sm" data-hist-open-class="'+esc(rec.classId)+'" data-hist-open-date="'+esc(rec.date)+'">Open register</button></td>'
        +'</tr>';
      }).join('')
      +'</tbody></table></div>')
     :'<p class="muted" style="margin:0">No attendance marks recorded for '+esc(r.fullName)+' in the selected date range.</p>';
    return mainRow+'<tr class="sf-att-drill-row"><td colspan="9">'
     +'<div class="sf-att-drill-head"><strong>'+esc(r.fullName)+' · '+r.records.length+' recorded '+(r.records.length===1?'date':'dates')+'</strong>'
     +'<span class="sf-att-meta-text">'+r.present+' present · '+r.late+' late · '+r.absent+' absent</span></div>'
     +drillInner
     +'</td></tr>';
   }).join('')
   +'</tbody></table></div>';
 }
}

document.querySelectorAll('[data-att-mode]').forEach(btn=>{
 btn.addEventListener('click',()=>setAttendanceViewMode(btn.dataset.attMode));
});
document.querySelectorAll('[data-hist-lens]').forEach(btn=>{
 btn.addEventListener('click',()=>setHistoricalLens(btn.dataset.histLens));
});
document.querySelectorAll('[data-hist-range]').forEach(btn=>{
 btn.addEventListener('click',()=>applyHistoricalDatePreset(btn.dataset.histRange));
});
const onHistCustomDateChange=()=>{
 histAttendanceRange='custom';
 document.querySelectorAll('[data-hist-range]').forEach(b=>b.classList.remove('is-active'));
 renderHistoricalAttendanceView();
};
$('histAttFrom')?.addEventListener('change',onHistCustomDateChange);
$('histAttTo')?.addEventListener('change',onHistCustomDateChange);
$('histAttClass')?.addEventListener('change',renderHistoricalAttendanceView);
$('histAttSearch')?.addEventListener('input',renderHistoricalAttendanceView);

$('histAttClassTableHost')?.addEventListener('click',e=>{
 const stuBtn=e.target.closest('[data-hist-class-students]');
 if(stuBtn){
  const cid=stuBtn.dataset.histClassStudents||'';
  if($('histAttClass')&&!$('histAttClass').disabled)$('histAttClass').value=cid;
  setHistoricalLens('students');
  return;
 }
 const openBtn=e.target.closest('[data-hist-open-date]');
 if(openBtn){
  openRegisterForClassAndDate(openBtn.dataset.histOpenClass||'',openBtn.dataset.histOpenDate||'');
 }
});

$('histAttStudentTableHost')?.addEventListener('click',async e=>{
 const trig=e.target.closest('[data-att-overlay-trigger]');
 if(trig){e.stopPropagation();openAttStatusOverlay(trig);return}
 const quickBtn=e.target.closest('button[data-student][data-att-session]');
 if(quickBtn){
  await saveHistoricalAttendanceMark(quickBtn.dataset.attSession,quickBtn.dataset.student,quickBtn.dataset.status);
  return;
 }
 const openBtn=e.target.closest('[data-hist-open-date]');
 if(openBtn){
  openRegisterForClassAndDate(openBtn.dataset.histOpenClass||'',openBtn.dataset.histOpenDate||'');
  return;
 }
 const expBtn=e.target.closest('[data-hist-student-expand]');
 if(expBtn){
  const sid=expBtn.dataset.histStudentExpand;
  if(expandedHistoricalStudents.has(sid))expandedHistoricalStudents.delete(sid);
  else expandedHistoricalStudents.add(sid);
  renderHistoricalAttendanceView();
 }
});

$('histAttExportCsv')?.addEventListener('click',()=>{
 const {classRows,studentRows}=getFilteredHistoricalData();
 const fromVal=$('histAttFrom')?.value||'all-dates';
 const toVal=$('histAttTo')?.value||today();
 if(histAttendanceLens==='classes'){
  if(!classRows.length){msg('No class attendance totals available to export for this filter.','error');return}
  const rows=classRows.map(r=>[r.className,r.sessions,r.present,r.late,r.absent,r.total,r.total?Math.round(((r.present+r.late)/r.total)*100)+'%':'0%',r.lastDate||'']);
  downloadCsv('attendance-class-totals-'+fromVal+'-to-'+toVal+'.csv',['Class','Registers','Present','Late','Absent','Total Marks','Attendance Rate','Last Saved Date'],rows);
  msg('Class attendance totals CSV exported.','success');
 }else{
  if(!studentRows.length){msg('No student attendance records available to export for this filter.','error');return}
  const rows=studentRows.map(r=>[r.fullName,r.studentCode||'',r.className,r.present,r.late,r.absent,r.total,r.total?Math.round(((r.present+r.late)/r.total)*100)+'%':'0%',r.lastDate||'',r.lastStatus?formatAttStatusLabel(r.lastStatus):'']);
  downloadCsv('attendance-student-history-'+fromVal+'-to-'+toVal+'.csv',['Student Name','Admission Number','Class','Present','Late','Absent','Total Marked','Attendance Rate','Last Date','Last Status'],rows);
  msg('Student attendance history CSV exported.','success');
 }
});

function getDefaultMonthlyAttendanceKey(){
 const latestDate=attendanceHistorySessions[0]?.attendance_date?String(attendanceHistorySessions[0].attendance_date).slice(0,10):'';
 const regDate=$('registerDate')?.value||'';
 return normalizeMonthKey(latestDate||regDate||today());
}

function getActiveMonthlyAttendanceParams(){
 const monthInput=$('attMonthlyReportMonth');
 const classSelect=$('attMonthlyReportClass');
 const monthKey=normalizeMonthKey(monthInput?.value||getDefaultMonthlyAttendanceKey());
 if(monthInput&&!monthInput.value)monthInput.value=monthKey;
 const isTeacher=profile?.role==='teacher';
 const teacherClassId=isTeacher?(classes.find(c=>c.teacher_id===user?.id)?.id||''):'';
 const classId=isTeacher?teacherClassId:(classSelect?.value||'');
 return {monthKey,classId};
}

function updateMonthlyAttendanceReportBar(){
 const metaEl=$('attMonthlyReportMeta');
 if(!metaEl)return;
 const {monthKey,classId}=getActiveMonthlyAttendanceParams();
 const schoolName=(profile?.schools?.name||schoolDisplayName||'SchoolFlow').trim();
 const preparedBy=(profile?.full_name||user?.email||'').trim();
 const model=buildMonthlyAttendanceReportModel({
  monthKey,
  sessions:attendanceHistorySessions,
  recordsBySession:attendanceHistoryRecordsBySession,
  classes,
  students,
  classId,
  schoolName,
  preparedBy,
 });
 if(model.totals.sessionsCount>0){
  const rateText=model.totals.totalMarks>0?(model.totals.overallRatePct+'% attendance'):'No marks';
  metaEl.textContent=model.monthLabel+' · '+model.scopeClassName+' · '+model.totals.sessionsCount+' saved '+(model.totals.sessionsCount===1?'register':'registers')+' ('+model.totals.daysRecorded+' '+(model.totals.daysRecorded===1?'day':'days')+') · '+rateText+' ('+model.totals.present+' present, '+model.totals.late+' late, '+model.totals.absent+' absent)';
 }else{
  metaEl.textContent=model.monthLabel+' · '+model.scopeClassName+' · 0 saved registers in this month — pick another month or mark a daily register first.';
 }
}

async function triggerMonthlyAttendancePdfDownload(btnEl,{fromHistorical=false}={}){
 if(fromHistorical){
  const histRefDate=$('histAttTo')?.value||$('histAttFrom')?.value||'';
  if(histRefDate&&$('attMonthlyReportMonth')){
   $('attMonthlyReportMonth').value=normalizeMonthKey(histRefDate);
  }
  if($('histAttClass')&&$('attMonthlyReportClass')&&!$('attMonthlyReportClass').disabled){
   $('attMonthlyReportClass').value=$('histAttClass').value||'';
  }
 }
 const origHtml=btnEl?btnEl.innerHTML:'';
 if(btnEl)btnEl.disabled=true;
 try{
  if(!attendanceHistorySessions.length&&profile?.school_id){
   await loadAttendanceHistory();
  }
  const {monthKey,classId}=getActiveMonthlyAttendanceParams();
  const schoolName=(profile?.schools?.name||schoolDisplayName||'SchoolFlow').trim();
  const preparedBy=(profile?.full_name||user?.email||'').trim();
  const model=buildMonthlyAttendanceReportModel({
   monthKey,
   sessions:attendanceHistorySessions,
   recordsBySession:attendanceHistoryRecordsBySession,
   classes,
   students,
   classId,
   schoolName,
   preparedBy,
  });
  updateMonthlyAttendanceReportBar();
  if(!model.totals.sessionsCount&&!model.studentRows.length){
   showToast('No attendance registers or active students were found for '+formatMonthLabel(monthKey)+'.',{type:'warning',title:'No monthly data',key:'att-monthly-pdf'});
   return;
  }
  const themeCfg=getActiveQrBadgeThemeSettings();
  await downloadMonthlyAttendancePdf(model,{
   theme:themeCfg.theme,
   customColors:themeCfg.customColors,
   schoolLogoUrl:themeCfg.schoolLogoUrl,
  });
  showToast('Downloaded monthly attendance summary PDF for '+model.monthLabel+' ('+model.scopeClassName+').',{type:'success',title:'PDF report downloaded',key:'att-monthly-pdf'});
 }catch(err){
  showToast(err?.message||'Could not generate monthly attendance PDF.',{type:'error',title:'PDF export failed',key:'att-monthly-pdf'});
 }finally{
  if(btnEl){
   btnEl.disabled=false;
   if(origHtml)btnEl.innerHTML=origHtml;
  }
 }
}

$('attMonthlyReportMonth')?.addEventListener('change',updateMonthlyAttendanceReportBar);
$('attMonthlyReportClass')?.addEventListener('change',updateMonthlyAttendanceReportBar);
$('downloadMonthlyAttPdfBtn')?.addEventListener('click',()=>triggerMonthlyAttendancePdfDownload($('downloadMonthlyAttPdfBtn')));
$('histAttDownloadMonthlyPdfBtn')?.addEventListener('click',()=>triggerMonthlyAttendancePdfDownload($('histAttDownloadMonthlyPdfBtn'),{fromHistorical:true}));
updateMonthlyAttendanceReportBar();
$('allPresent').addEventListener('click',async()=>{
 const list=getRegisterStudents();if(!list.length)return;
 const b=$('allPresent');b.disabled=true;
 try{
  const updates={};list.forEach(s=>{updates[s.id]='present'});
  await saveBulkAttendanceMarks(updates,{submit:false});
  if(typeof navigator==='undefined'||navigator.onLine!==false){
   showToast('Marked all '+list.length+' student'+(list.length===1?'':'s')+' Present.',{type:'success',title:'Attendance updated',key:'att-bulk'});
  }
 }catch(e){msg(e.message||'Unable to mark all present.','error')}
 finally{b.disabled=false}
});
$('allAbsent').addEventListener('click',async()=>{
 const list=getRegisterStudents();if(!list.length)return;
 const b=$('allAbsent');b.disabled=true;
 try{
  const updates={};list.forEach(s=>{updates[s.id]='absent'});
  await saveBulkAttendanceMarks(updates,{submit:false});
  if(typeof navigator==='undefined'||navigator.onLine!==false){
   showToast('Marked all '+list.length+' student'+(list.length===1?'':'s')+' Absent.',{type:'success',title:'Attendance updated',key:'att-bulk'});
  }
 }catch(e){msg(e.message||'Unable to mark all absent.','error')}
 finally{b.disabled=false}
});
$('clearRegisterBtn')?.addEventListener('click',async()=>{
 const classId=$('registerClass').value,date=$('registerDate').value;
 if(!classId||!date)return;
 const extraWarning=currentRegisterSession?.status==='submitted'?' This register has already been SUBMITTED — clearing it will permanently remove its submitted marks.':'';
 const confirmedClear=await openConfirmModal({
  title:'Clear attendance register?',
  message:'Clear all saved attendance marks for this class on '+date+'?'+extraWarning,
  confirmLabel:'Clear register',
  danger:true
 });
 if(!confirmedClear)return;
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
  const absentOnSubmit=list.filter(s=>marks[s.id]==='absent');
  let autoNote='';
  if(absentOnSubmit.length&&typeof maybeAutoDispatchAbsentAlerts==='function'){
   const alertRes=await maybeAutoDispatchAbsentAlerts(absentOnSubmit,{classId,date,trigger:'on_submit'}).catch(()=>null);
   if(alertRes?.summaryText)autoNote=' '+alertRes.summaryText;
  }
  msg('Attendance submitted for '+date+'. School leadership can view the shared register.'+autoNote,'success');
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
 reportRows=(sessions||[]).map(s=>({id:s.id,classId:s.class_id,date:String(s.attendance_date||'').slice(0,10),className:s.classes?.name||'Class',status:s.status||'submitted',marked:recordCounts[s.id]||0}));
 $('reportTable').innerHTML=reportRows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Class</th><th>Register status</th><th>Students marked</th><th>Action</th></tr></thead><tbody>'+reportRows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.className)+'</td><td><span class="status">'+esc(r.status)+'</span></td><td>'+r.marked+'</td><td><button type="button" class="secondary btn-sm" data-report-open-class="'+esc(r.classId)+'" data-report-open-date="'+esc(r.date)+'">Open register</button></td></tr>').join('')+'</tbody></table>':'<p class="muted">No registers match these filters yet.</p>';
}
$('reportTable')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-report-open-date]');
 if(!btn)return;
 const targetClass=btn.dataset.reportOpenClass||'';
 const targetDate=btn.dataset.reportOpenDate||'';
 if(targetClass&&!$('registerClass').disabled)$('registerClass').value=targetClass;
 if(targetDate)$('registerDate').value=targetDate;
 marks={};currentRegisterSession=null;
 setTab('attendance');
 $('registerList')?.scrollIntoView({behavior:'smooth',block:'nearest'});
});
$('applyReport').addEventListener('click',()=>loadReports().catch(e=>msg(e.message||'Unable to load reports.','error')));
$('exportReport').addEventListener('click',()=>{if(!reportRows.length){msg('There are no report rows to export. Apply filters first.','error');return}const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csv=['Date,Class,Register status,Students marked',...reportRows.map(r=>[r.date,r.className,r.status,r.marked].map(quote).join(','))].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='schoolflow-attendance-report.csv';a.click();URL.revokeObjectURL(url);msg('CSV report exported.','success')});
$('classForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const name=$('className').value.trim().replace(/\s+/g,' '),teacherId=$('classTeacher').value||null;if(!name||!canonicalClassKey(name))throw new Error('Enter a valid class name.');const dup=findDuplicateClassMatch(rawClasses,name);if(dup)throw new Error('Class "'+dup.name+'" already exists. Use Edit in the class list below instead of adding a duplicate.');const apiRes=await manageClassViaApi({action:'create',name,teacherId});if(!apiRes){const {error}=await db.from('classes').insert({school_id:profile.school_id,name,teacher_id:teacherId});if(error){if(error.code==='23505')throw new Error('That class already exists. Use Edit in the class list below instead.');throw error}}markClassesInitialized(profile.school_id);$('className').value='';$('classTeacher').value='';await loadClasses({allowInitialSeed:false});renderClasses();renderStudentDirectory();analyticsCentre.invalidate(['enrolment','staff']);msg('Class "'+name+'" added.','success')}catch(e){msg(e.message||'Could not create class.','error')}finally{busy(f,false)}});
$('studentForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const fullName=$('studentName').value.trim();const classId=$('studentClass').value;if(!fullName||!classId)throw new Error('Enter the student full name and select a class.');const res=await registerStudentWithAutoAdmissionNumber({classId,fullName,admissionStatus:'admitted',admissionDate:today(),idempotencyKey:createRegistrationIdempotencyKey('student')});$('studentName').value='';await loadStudents();renderClasses();renderStudentDirectory();renderRegister();renderAdmissions();analyticsCentre.invalidate(['enrolment']);loadAdmissionNumberConfig({silent:true}).catch(()=>{});msg('Student added. Admission number: '+(res.studentCode||'assigned')+'.','success')}catch(err){msg(err.message||'Could not add student.','error')}finally{busy(f,false)}});
$('admissionForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const fullName=$('admissionFullName').value.trim(),guardianName=$('guardianName').value.trim(),guardianPhone=$('guardianPhone').value.trim(),guardianEmail=$('guardianEmail').value.trim().toLowerCase()||null,admissionDate=$('admissionDate').value,busZone=$('admissionBusZone')?.value.trim()||'',fallbackAddr=$('admissionAddressFallback')?.value.trim()||'';if(!fullName||!guardianName||!guardianPhone||!admissionDate||!$('admissionClass').value)throw new Error('Complete the student, guardian, class, and admission date fields.');const res=await registerStudentWithAutoAdmissionNumber({classId:$('admissionClass').value,fullName,admissionStatus:'pending',admissionDate,dateOfBirth:$('admissionDob').value||null,guardianName,guardianPhone,guardianEmail,idempotencyKey:createRegistrationIdempotencyKey('admission')});const createdCode=res.studentCode||null;const createdId=res.studentId||null;f.reset();$('admissionDate').value=today();await loadStudents();await loadAdmissions();analyticsCentre.invalidate(['enrolment','guardians']);loadAdmissionNumberConfig({silent:true}).catch(()=>{});const locationToSave=pendingAdmissionPlace||(fallbackAddr?{formattedAddress:fallbackAddr,name:fallbackAddr,lat:null,lng:null,placeId:''}:null);if(locationToSave){const matched=students.find(s=>(createdId&&s.id===createdId)||(createdCode&&s.student_code===createdCode)||s.full_name.toLowerCase()===fullName.toLowerCase());const locKey=matched?.id||createdId||('admission:'+fullName.toLowerCase());saveStudentLocation(profile?.school_id,locKey,{...locationToSave,busZone,studentName:fullName,updatedAt:new Date().toISOString()});pendingAdmissionPlace=null;if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Optional address saved for transport planning and catchment records.';syncCatchmentMapData();}msg('Admission application saved. Generated admission number: '+(createdCode||'created')+'. It remains pending until approved.','success')}catch(err){msg(err.message||'Could not submit admission.','error')}finally{busy(f,false)}});
$('admissionSearch').addEventListener('input',renderAdmissions);$('admissionStatusFilter').addEventListener('change',renderAdmissions);
$('admissionsList').addEventListener('click',async e=>{const b=e.target.closest('button[data-admission-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;const action=b.dataset.admissionAction;if(!['approve','reject'].includes(action))return;const confirmedAdm=await openConfirmModal({title:action==='approve'?'Approve student admission?':'Reject student admission?',message:(action==='approve'?'Approve admission for ':'Reject admission for ')+s.full_name+'?',confirmLabel:action==='approve'?'Approve admission':'Reject admission',danger:action==='reject'});if(!confirmedAdm)return;b.disabled=true;try{const {error}=await db.rpc('schoolflow_review_admission',{p_student_id:s.id,p_decision:action});if(error)throw error;await loadStudents();if(['admin','head_teacher'].includes(profile?.role))await loadGuardians().catch(()=>{});let autoInviteNote='';if(action==='approve'&&profile?.role==='admin'){const g=guardians.find(x=>x.student_id===s.id);const gEmail=String(g?.guardian_email||'').trim().toLowerCase();if(g&&!g.guardian_user_id&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail)){try{const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body:{email:gEmail,role:'parent',student_id:s.id}});if(emailError)throw emailError;if(emailData?.error)throw new Error(emailData.error);autoInviteNote=' Parent Portal invite automatically sent to '+gEmail+'.';loadInvitations().catch(()=>{});}catch(_invErr){autoInviteNote=' (Guardian email saved — invite manually from Parents & guardians if needed.)'}}}renderAdmissions();renderClasses();renderRegister();if(['admin','head_teacher'].includes(profile?.role))renderParentLinks();renderWorkspaceOverview();analyticsCentre.invalidate(['enrolment','guardians']);msg(action==='approve'?('Admission approved. Student is now active in the class.'+autoInviteNote):'Admission rejected. Student remains inactive.','success')}catch(err){msg(err.message||'Could not update admission status.','error')}finally{b.disabled=false}});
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
 const rows=Array.isArray(data)?data:[];
 let historyHtml='';
 if(rows.length){
  const byTerm=new Map();
  for(const r of rows){
   const key=(r.academic_year||'Session')+'||'+(r.term||'Term');
   if(!byTerm.has(key))byTerm.set(key,{year:r.academic_year||'Session',term:r.term||'Term',scores:[]});
   if(Number.isFinite(Number(r.percentage)))byTerm.get(key).scores.push(Number(r.percentage));
  }
  const summaryRows=[...byTerm.values()].sort((a,b)=>String(b.year).localeCompare(String(a.year))||String(a.term).localeCompare(String(b.term)));
  if(summaryRows.length){
   historyHtml='<div style="margin-top:14px"><h4 style="margin:0 0 8px">Multi-term academic history</h4><div class="report-table-wrap"><table class="report-table"><thead><tr><th>Academic Year</th><th>Term</th><th class="sf-num">Subjects</th><th class="sf-num">Term Average</th><th>Grade</th></tr></thead><tbody>'
    +summaryRows.map(g=>{
     const avg=g.scores.length?g.scores.reduce((a,b)=>a+b,0)/g.scores.length:NaN;
     return '<tr><td>'+esc(g.year)+'</td><td>'+esc(g.term)+'</td><td class="sf-num">'+g.scores.length+'</td><td class="sf-num">'+(Number.isFinite(avg)?avg.toFixed(1)+'%':'—')+'</td><td><strong>'+esc(gradeFromPercent(avg))+'</strong></td></tr>';
    }).join('')
    +'</tbody></table></div></div>';
  }
 }
 el.innerHTML=renderTermScoreTrendHtml(rows,{studentName})+historyHtml;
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
 const confirmedDel=await openConfirmModal({
  title:'Delete attendance record?',
  message:'Delete this attendance record from the student\'s history?',
  confirmLabel:'Delete record',
  danger:true
 });
 if(!confirmedDel)return;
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
function renderStudentProfilePhoto(student){
 const wrap=$('studentProfilePhotoWrap');
 const controls=$('studentProfilePhotoControls');
 const uploadBtn=$('studentProfileUploadPhotoBtn');
 const removeBtn=$('studentProfileRemovePhotoBtn');
 const statusEl=$('studentProfilePhotoStatus');
 if(!student||!wrap)return;
 const safePhoto=sanitizeStudentPhotoSource(student.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,student.id);
 wrap.classList.toggle('has-photo',Boolean(safePhoto));
 wrap.innerHTML=renderAvatarInnerHtml({
  photoUrl:safePhoto,
  name:student.full_name||'Student',
  fallbackInitials:getStudentInitials(student.full_name),
 });
 const canEdit=canManageStudentProfilePhoto(profile?.role);
 if(controls){
  controls.classList.remove('hidden');
 }
 if(uploadBtn){
  uploadBtn.classList.toggle('hidden',!canEdit);
  uploadBtn.disabled=!canEdit;
  uploadBtn.textContent=safePhoto?'Replace photo':'Upload photo';
 }
 if(removeBtn){
  removeBtn.classList.toggle('hidden',!(canEdit&&Boolean(safePhoto)));
  removeBtn.disabled=!canEdit;
 }
 if(statusEl){
  statusEl.className='muted';
  statusEl.textContent=canEdit
   ?'PNG, JPG, or WebP · Max 6 MB · Synced to student records & ID cards.'
   :'Student profile photos can be updated by school administrators or headteachers.';
 }
}
async function openStudentProfile(studentId){
 const s=students.find(x=>x.id===studentId);if(!s)return;
 const cl=classes.find(x=>x.id===s.class_id);
 activeProfileStudentId=studentId;studentAttendanceExport=null;
 $('exportStudentAttendanceCsv').disabled=true;
 $('studentProfilePanel').classList.remove('hidden');
 $('studentProfileTitle').textContent=s.full_name;
 $('studentProfileSub').textContent=(s.student_code||'No admission number')+' · '+(cl?.name||'Class unavailable')+' · '+((s.admission_status||'admitted')==='pending'?'Pending admission':(s.admission_status||'admitted')==='rejected'?'Admission rejected':s.active?'Active enrollment':'Archived');
 renderStudentProfilePhoto(s);
 renderStudentProfileSummary(s,null);
 renderStudentProfileGuardians(studentId);
 refreshProfileLocationDisplay(studentId);
 initProfileAutocomplete();
 subscribeProfileAttendanceRealtime(studentId);
 $('studentProfileAttendance').innerHTML='<p class="muted">Loading attendance history…</p>';
 $('studentProfilePanel').scrollIntoView({behavior:'smooth',block:'start'});
 await Promise.allSettled([loadStudentProfileAttendance(studentId),refreshStudentProfileScoreTrend(studentId,s.full_name)]);
}
$('studentProfileUploadPhotoBtn')?.addEventListener('click',()=>{
 if(!canManageStudentProfilePhoto(profile?.role))return;
 $('studentProfilePhotoInput')?.click();
});
$('studentProfilePhotoInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file||!activeProfileStudentId)return;
 const validation=validateProfilePhotoFile(file,{maxBytes:MAX_PROFILE_PHOTO_BYTES});
 if(!validation.ok){
  const stEl=$('studentProfilePhotoStatus');
  if(stEl){stEl.className='sf-inline-error-text';stEl.textContent=validation.error;}
  showToast(validation.error,{type:'error',title:'Invalid photo'});
  return;
 }
 try{
  const stEl=$('studentProfilePhotoStatus');
  if(stEl){stEl.className='muted';stEl.textContent='Optimizing and saving student photo…';}
  const compressed=await compressStudentPhotoToDataUrl(file);
  await saveStudentProfilePhoto(activeProfileStudentId,compressed,{source:'profile'});
 }catch(err){
  const stEl=$('studentProfilePhotoStatus');
  if(stEl){stEl.className='sf-inline-error-text';stEl.textContent=err?.message||'Could not process the selected photo.';}
  showToast(err?.message||'Could not process the selected photo.',{type:'error',title:'Photo upload failed'});
 }
});
$('studentProfileRemovePhotoBtn')?.addEventListener('click',async()=>{
 if(!activeProfileStudentId||!canManageStudentProfilePhoto(profile?.role))return;
 await saveStudentProfilePhoto(activeProfileStudentId,'',{source:'profile'});
});
$('studentDirectory').addEventListener('click',async e=>{const b=e.target.closest('button[data-student-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;try{if(b.dataset.studentAction==='download_id_pdf'){downloadRosterIdCardsPdfDirect([s],{filenameSlug:(s.full_name||'student')+'-id-card',buttonEl:b});return}if(b.dataset.studentAction==='id_card'){openStudentIdCardModal([s]);return}if(b.dataset.studentAction==='view'){await openStudentProfile(s.id);return}if(b.dataset.studentAction==='toggle'){const next=!s.active;const confirmedToggle=await openConfirmModal({title:next?'Restore student?':'Archive student?',message:(next?'Restore ':'Archive ')+s.full_name+'? '+(next?'The student will appear in active lists again.':'The student will be hidden from active lists, but their attendance history will be preserved.'),confirmLabel:next?'Restore student':'Archive student',danger:!next});if(!confirmedToggle)return;b.disabled=true;const {error}=await db.from('students').update({active:next}).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderRegister();msg('Student '+(next?'restored':'archived')+'. Attendance history was preserved.','success');return}
if(b.dataset.studentAction==='edit'){const row=b.closest('[data-student-row]');const hasAssignedCode=Boolean(String(s.student_code||'').trim());row.innerHTML='<form data-student-edit="'+esc(s.id)+'" class="grid" style="width:100%"><div class="field"><label>Full name</label><input name="full_name" required maxlength="160" value="'+esc(s.full_name)+'"></div><div class="field"><label>Admission number'+(hasAssignedCode?' (permanent)':' (legacy blank)')+'</label><input name="student_code" maxlength="80" value="'+esc(s.student_code||'')+'"'+(hasAssignedCode?' readonly aria-readonly="true" title="Assigned admission numbers are permanent and cannot be modified"':' placeholder="Leave blank unless assigning manually"')+'></div><div class="field"><label>Class</label><select name="class_id" required>'+classes.map(cl=>'<option value="'+esc(cl.id)+'" '+(cl.id===s.class_id?'selected':'')+'>'+esc(cl.name)+'</option>').join('')+'</select></div><div class="row"><button type="submit">Save changes</button><button type="button" class="secondary" data-student-action="cancel" data-student-id="'+esc(s.id)+'">Cancel</button></div></form>';return}
if(b.dataset.studentAction==='cancel'){renderStudentDirectory()}
}catch(err){msg(err.message||'Student action failed.','error')}});
$('studentDirectory').addEventListener('submit',async e=>{const form=e.target.closest('form[data-student-edit]');if(!form)return;e.preventDefault();const s=students.find(x=>x.id===form.dataset.studentEdit);if(!s)return;const data=new FormData(form),name=String(data.get('full_name')||'').trim(),code=String(data.get('student_code')||'').trim()||null,classId=String(data.get('class_id')||'');if(!name||!classId){msg('Full name and class are required.','error');return}const save=form.querySelector('button[type="submit"]');save.disabled=true;try{const hasAssignedCode=Boolean(String(s.student_code||'').trim());const patch={full_name:name,class_id:classId};if(!hasAssignedCode&&code){patch.student_code=code;}const {error}=await db.from('students').update(patch).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderStudentDirectory();renderRegister();msg('Student details updated.','success')}catch(err){msg(err.message||'Could not update student.','error')}finally{save.disabled=false}});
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
 $('inviteForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);const status=$('inviteStatus');status.className='message hidden';try{const email=$('inviteEmail').value.trim().toLowerCase(),role=$('inviteRole').value;let body;if(role==='parent'){if(profile.role!=='admin')throw new Error('Only the school administrator can invite parents.');const student_id=$('inviteParentStudent').value;if(!student_id)throw new Error('Choose a child whose guardian record contains this email.');body={email,role,student_id};}else{const {error:inviteError}=await db.rpc('schoolflow_create_invite',{p_email:email,p_role:role});if(inviteError)throw inviteError;body={email,role};}const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body});if(emailError)throw new Error(emailError.message||'The invitation could not be sent.');if(emailData?.error)throw new Error(emailData.error);$('inviteEmail').value='';let okText='';if(role==='parent'){$('inviteParentStudent').value='';okText=emailData.message||'Parent account is ready and linked to matching children.';status.textContent=okText;status.className='message success';await loadParentLinks();loadInvitations().catch(()=>{})}else{await loadStaff();await loadInvitations();okText='Invitation email sent to '+email+'. Ask the staff member to check their inbox and spam folder.';status.textContent=okText;status.className='message success';}status.classList.remove('hidden');showToast(okText,{type:'success',title:'Invitation sent',key:'invite-status'})}catch(err){const errText=err.message||'Could not send invitation.';status.textContent=errText;status.className='message error';status.classList.remove('hidden');showToast(errText,{type:'error',title:'Invitation failed',key:'invite-status'})}finally{busy(f,false)}});
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('loginEmail').value.trim().toLowerCase();if(!email){msg('Enter your account email address first, then select Forgot password again.','error');$('loginEmail').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:staffPortalRedirectUrl()});if(error)throw error;msg('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){msg(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;recoveryMode=false;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();msg('Your password has been updated. You can now use it to sign in.','success');await loadProfile()}catch(e){msg(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('signInForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);msg('Checking your sign-in details…');try{const {data,error}=await db.auth.signInWithPassword({email:$('loginEmail').value.trim().toLowerCase(),password:$('loginPassword').value});if(error)throw error;user=data.user;logAuthSessionMetadata('sign_in',{session:data.session,authUser:data.user,profileRecord:null});await loadProfile(data.session)}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg(e.message||'Sign-in failed. Please check your details and try again.','error')}}finally{busy(f,false)}});
$('signUpForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);clearMsg();try{const {data,error}=await db.auth.signUp({email:$('newEmail').value.trim().toLowerCase(),password:$('newPassword').value,options:{data:{full_name:$('newName').value.trim()},emailRedirectTo:staffPortalRedirectUrl()}});if(error)throw error;if(!data.session){msg('Account created. Check your email to confirm it, then sign in. After sign-in, use the first-administrator setup option only if you are creating a new school.','success')}else{user=data.user;if($('firstAdmin').checked){show('setupView');$('setupFullName').value=$('newName').value.trim()}else{const {error:inviteError}=await db.rpc('schoolflow_accept_invite',{p_full_name:$('newName').value.trim()});if(inviteError){show('authView');msg('Account was created, but the invitation could not be accepted: '+inviteError.message+'. Confirm that the invitation exists for this exact email, then sign in again.','error')}else{await loadProfile(data.session)}}}}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('setupForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const {data,error}=await db.rpc('schoolflow_setup_school',{p_school_name:$('schoolName').value.trim(),p_full_name:$('setupFullName').value.trim()});if(error)throw error;await loadProfile();msg('School workspace created.','success')}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('acceptInviteBtn').addEventListener('click',async()=>{const b=$('acceptInviteBtn');b.disabled=true;try{const fullName=$('setupFullName').value.trim();if(!fullName)throw new Error('Enter your full name first.');const {error}=await db.rpc('schoolflow_accept_invite',{p_full_name:fullName});if(error)throw error;await loadProfile();msg('Staff invitation accepted.','success')}catch(e){msg(e.message,'error')}finally{b.disabled=false}});
$('signOutBtn').addEventListener('click',async()=>{closeTopUserMenu();if(typeof closeStaffPhotoModal==='function')closeStaffPhotoModal();if(typeof closeSessionDebugModal==='function')closeSessionDebugModal();if(typeof closeFeeReceiptModal==='function')closeFeeReceiptModal();if(typeof closeQuickPayModal==='function')closeQuickPayModal();if(typeof closeExpenseReceiptModal==='function')closeExpenseReceiptModal();if(typeof closeSchoolBrandModal==='function')closeSchoolBrandModal();if(typeof closeEditClassModal==='function')closeEditClassModal();if(typeof closeDeleteClassModal==='function')closeDeleteClassModal();if(typeof closeQrScannerModal==='function')closeQrScannerModal();if(typeof closeQrBadgesModal==='function')closeQrBadgesModal();if(typeof closeStudentIdCardModal==='function')closeStudentIdCardModal();if(typeof closeIdCardCustomizeModal==='function')closeIdCardCustomizeModal();if(typeof closeIdCardVerifyModal==='function')closeIdCardVerifyModal();if(typeof stopRosterInlineScanner==='function')stopRosterInlineScanner({hideDeck:true});teardownAllAttendanceRealtime();if(typeof teardownFeeRealtimeChannel==='function')teardownFeeRealtimeChannel();resetMapsAvailabilityCache();await db.auth.signOut();user=null;profile=null;staffProfilePhotoPath='';staffProfilePhotoUrl='';staffPhotoSignedRefreshTried=false;lastWorkspaceError=null;currentRegisterSession=null;marks={};markRecordIds.clear();resetWorkspaceState();applySchoolBrandLogo({logoDataUrl:'',defaultName:'SchoolFlow',updateBrandName:true});show('authView');msg('Signed out.','success')});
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
async function start(){if(recoveryMode)return;applyStaffFeatureFlags().catch(()=>{});try{const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(recoveryMode)return;if(!session){show('authView');return}user=session.user;logAuthSessionMetadata('session_restore',{session,authUser:session.user,profileRecord:null});await loadProfile(session)}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg('Unable to check your sign-in session: '+(e.message||'Please refresh and try again.'),'error')}}}
db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){recoveryMode=true;$('authView').classList.add('hidden');$('setupView').classList.add('hidden');$('appView').classList.add('hidden');$('recoveryView').classList.remove('hidden');msg('Choose a new password to finish recovering your account.','');return}if(event==='SIGNED_OUT'){recoveryMode=false;if(typeof closeSessionDebugModal==='function')closeSessionDebugModal();if(typeof closeFeeReceiptModal==='function')closeFeeReceiptModal();if(typeof closeQuickPayModal==='function')closeQuickPayModal();teardownAllAttendanceRealtime();if(typeof teardownFeeRealtimeChannel==='function')teardownFeeRealtimeChannel();resetMapsAvailabilityCache();user=null;profile=null;lastWorkspaceError=null;currentRegisterSession=null;marks={};markRecordIds.clear();classes=[];students=[];staff=[];guardians=[];resetWorkspaceState();show('authView')}});
/* Gemini dictation add-ons for Teacher remarks and Staff messages */
attachMicDictationButton($('dictateRemarkBtn'),$('resultRemarks'),{context:'remarks',statusEl:$('dictateRemarkStatus'),append:true});
attachMicDictationButton($('dictateStaffChatBtn'),$('staffChatBody'),{context:'general',statusEl:$('staffChatStatus'),append:true});

/* Slide-over Context-Aware Gemini Support & Staff Assistant */
const staffAssistant=mountGeminiAssistant({
 portal:'staff',
 title:'SchoolFlow Assistant',
 subtitle:'Context-aware support & school copilot with conversation memory.',
 allowSearch:true,
 showFloatingButton:true,
 floatingLabel:'Support Chat',
 storageKey:'staff-guest',
 triggerButtons:[$('openStaffAssistant')],
 getPortal:()=>(user&&profile?'staff':'support'),
 getContextLabel:()=>{
  if(!user||!profile){
   const onSetup=!$('setupView')?.classList.contains('hidden');
   return onSetup?'Context: School Onboarding & Setup':'Context: Staff Sign-In & Support';
  }
  const tabName=TAB_LABELS[activeTab]||'Dashboard';
  const clsName=activeTab==='attendance'?(classes.find(c=>c.id===$('registerClass')?.value)?.name||''):'';
  const schoolLabel=profile?.schools?.name||schoolDisplayName||'School Workspace';
  return 'Context: '+schoolLabel+' · '+tabName+(clsName?' · '+clsName:'');
 },
 getContext:()=>{
  if(!user||!profile){
   const onSetup=!$('setupView')?.classList.contains('hidden');
   return {
    page:'staff_portal',
    screen:onSetup?'school_setup_or_invite':'sign_in_or_register',
    signedIn:Boolean(user),
    online:typeof navigator==='undefined'?true:navigator.onLine!==false,
    pricingSummary:'Schools subscribe for portal access; invited teachers and linked parents use SchoolFlow free of charge.'
   };
  }
  return {
   role:profile?.role||'staff',
   fullName:profile?.full_name||'',
   schoolName:profile?.schools?.name||schoolDisplayName,
   activeTab,
   activeTabLabel:TAB_LABELS[activeTab]||'Dashboard',
   online:typeof navigator==='undefined'?true:navigator.onLine!==false,
   totalStudents:students.filter(s=>s.active!==false).length,
   totalClasses:classes.length,
   pendingAdmissions:students.filter(s=>(s.admission_status||'admitted')==='pending').length,
   selectedRegisterClass:classes.find(c=>c.id===$('registerClass')?.value)?.name||'',
   selectedRegisterDate:$('registerDate')?.value||'',
   attendanceMarkedToday:Object.values(marks).filter(Boolean).length,
   feeRecordsCount:feeRecords.length,
   outstandingFeeNaira:feeRecords.reduce((s,r)=>s+Math.max(0,Number(r.amount_due||0)-Number(r.amount_paid||0)),0),
   featuresAvailable:['QR badge attendance scanner','Printable student QR badges','Offline attendance queue','CSV exports','Branded report cards','Timetable & homework board']
  };
 },
 getWelcomeCopy:()=>{
  if(!user||!profile){
   return 'Need help setting up your school, accepting a staff invite, or troubleshooting sign-in? Pick a quick option above or describe what you need — I remember every step of our conversation.';
  }
  return 'Ask me to troubleshoot a workflow, walk you through QR attendance or admissions, draft circulars/lesson notes, or check live education updates. I remember our conversation across steps.';
 },
 getQuickPrompts:()=>{
  if(!user||!profile){
   return [
    {label:'Set up a new school',prompt:'Walk me step-by-step through creating a new school workspace on SchoolFlow as the first administrator.',useSearch:false},
    {label:'Accept teacher invite',prompt:'I was invited by my school as a teacher. How do I create my account and accept the invitation?',useSearch:false},
    {label:'Troubleshoot sign-in',prompt:'I am having trouble signing in to my SchoolFlow staff account. Help me troubleshoot step by step.',useSearch:false},
    {label:'How pricing works',prompt:'Explain how SchoolFlow billing works for schools, teachers, and parents.',useSearch:false}
   ];
  }
  if(profile?.role==='teacher'){
   return [
    {label:'QR attendance guide',prompt:'Walk me through printing student QR badges and scanning attendance quickly in my class, including when internet drops offline.',useSearch:false},
    {label:'Draft lesson note',prompt:'Draft a structured 40-minute lesson note aligned with the Nigerian NERDC curriculum for my class. Include objectives, starter activity, teaching steps, and quick classwork.',useSearch:false},
    {label:'Parent message',prompt:'Draft a warm, concise message to a parent celebrating their child\'s progress while gently noting areas to practice at home.',useSearch:false},
    {label:'Live: WAEC / BECE dates',prompt:'Look up current WAEC, NECO, and BECE exam dates and Nigerian public holidays for the current academic year.',useSearch:true}
   ];
  }
  return [
   {label:'Troubleshoot a workflow',prompt:'I need help troubleshooting something in the '+(TAB_LABELS[activeTab]||'Dashboard')+' section. Ask me what issue I am seeing so we can solve it step by step.',useSearch:false},
   {label:'Draft school circular',prompt:'Draft a polite school-wide circular to parents about morning resumption punctuality, school uniform standards, and mid-term test dates.',useSearch:false},
   {label:'Fee follow-up message',prompt:'Draft a courteous fee balance reminder message for parents with part-paid or unpaid term balances.',useSearch:false},
   {label:'Live: School calendar & holidays',prompt:'Search for current Nigerian federal and state school term dates, public holidays, and WAEC/NECO exam timetable notices.',useSearch:true}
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
 if(el){
  if(!text){el.textContent='';el.className='message hidden';}
  else{el.textContent=text;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(text&&(type==='success'||type==='error'||type==='warning')){
  showToast(text,{type,title:type==='error'?'Quick add failed':'Saved',key:'quick-add'});
 }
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
 syncAutoAdmissionPreviews();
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

/* Floating Quick Actions Bar (Dashboard & Workspace Dock) */
const FLOATING_DOCK_KEY='schoolflow:floating-dock-collapsed';
function setFloatingDockCollapsed(collapsed){
 const dock=$('floatingQuickActions');
 if(!dock)return;
 const isCol=Boolean(collapsed);
 dock.classList.toggle('is-collapsed',isCol);
 dock.querySelector('.sf-floating-dock-inner')?.classList.toggle('hidden',isCol);
 $('fqExpandBtn')?.classList.toggle('hidden',!isCol);
 $('fqCollapseBtn')?.setAttribute('aria-expanded',String(!isCol));
 $('fqExpandBtn')?.setAttribute('aria-expanded',String(!isCol));
 try{window.sessionStorage?.setItem(FLOATING_DOCK_KEY,isCol?'1':'0');}catch{}
}
function syncFloatingQuickActions(inApp){
 const dock=$('floatingQuickActions');
 if(!dock)return;
 const visible=Boolean(inApp&&user&&profile&&!billingState?.subscription?.isLocked);
 dock.classList.toggle('hidden',!visible);
 if(!visible)return;
 const role=profile?.role||'';
 const studentBtn=$('fqNewStudentBtn');
 const studentLabel=$('fqNewStudentLabel');
 if(studentBtn){
  const canCreateStudent=role==='admin'||role==='head_teacher';
  studentBtn.classList.toggle('hidden',!canCreateStudent);
  if(studentLabel)studentLabel.textContent=role==='admin'?'New Student':'New Admission';
  studentBtn.title=role==='admin'?'Create a new student record (Alt+Shift+N)':'Register a new student admission (Alt+Shift+N)';
 }
 let savedCol=false;
 try{savedCol=window.sessionStorage?.getItem(FLOATING_DOCK_KEY)==='1';}catch{}
 setFloatingDockCollapsed(savedCol);
}
$('fqNewStudentBtn')?.addEventListener('click',()=>{
 if(!user||!profile)return;
 if(profile.role==='admin'){
  openQuickAddModal('student');
 }else if(profile.role==='head_teacher'){
  setTab('admissions');
  requestAnimationFrame(()=>$('admissionFullName')?.focus());
 }
});
$('fqRecordAttendanceBtn')?.addEventListener('click',()=>{
 if(!user||!profile)return;
 openQuickAddModal('attendance');
});
$('fqOpenRegisterBtn')?.addEventListener('click',()=>{
 if(!user||!profile)return;
 setTab('attendance');
});
$('fqScanQrBtn')?.addEventListener('click',()=>{
 if(!user||!profile)return;
 openQrScannerModal({scope:'gate'}).catch(e=>showToast(e?.message||'Could not open gate QR scanner.',{type:'error',title:'Gate QR scanner'}));
});
$('fqCollapseBtn')?.addEventListener('click',()=>setFloatingDockCollapsed(true));
$('fqExpandBtn')?.addEventListener('click',()=>setFloatingDockCollapsed(false));
document.addEventListener('keydown',e=>{
 if(!e.altKey||!e.shiftKey||!user||!profile)return;
 if(!document.body.classList.contains('workspace-active'))return;
 const tag=(document.activeElement?.tagName||'').toLowerCase();
 if(tag==='input'||tag==='textarea'||tag==='select'||document.activeElement?.isContentEditable)return;
 const k=String(e.key||'').toLowerCase();
 if(k==='n'&&(profile.role==='admin'||profile.role==='head_teacher')){
  e.preventDefault();
  $('fqNewStudentBtn')?.click();
 }else if(k==='a'){
  e.preventDefault();
  openQuickAddModal('attendance');
 }else if(k==='g'){
  e.preventDefault();
  openQrScannerModal({scope:'gate'}).catch(err=>showToast(err?.message||'Could not open gate QR scanner.',{type:'error',title:'Gate QR scanner'}));
 }
});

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
 if(!fullName||!classId){quickAddStatus('Enter the student\'s full name and select a class.','error');return}
 busy(form,true);
 quickAddStatus('');
 try{
  const res=await registerStudentWithAutoAdmissionNumber({
   classId,
   fullName,
   admissionStatus:'admitted',
   admissionDate:today(),
   idempotencyKey:createRegistrationIdempotencyKey('quick-add')
  });
  $('qaStudentName').value='';
  await loadStudents();
  renderClasses();
  renderStudentDirectory();
  renderRegister();
  renderAdmissions();
  renderWorkspaceOverview();
  analyticsCentre.invalidate(['enrolment']);
  populateQuickAddOptions();
  loadAdmissionNumberConfig({silent:true}).catch(()=>{});
  const className=classes.find(c=>c.id===classId)?.name||'selected class';
  const assignedCode=res.studentCode||'assigned';
  quickAddStatus(fullName+' has been added to '+className+' (Admission No: '+assignedCode+').','success');
  msg('Student added. Admission number: '+assignedCode+'.','success');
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

/* =========================================================================
 * Same-origin hidden-iframe print helper (no window.open popups)
 * ========================================================================= */
function printHtmlViaHiddenFrame(title,bodyHtml,extraCss=''){
 const existing=document.getElementById('sf-print-iframe');
 if(existing)existing.remove();
 const iframe=document.createElement('iframe');
 iframe.id='sf-print-iframe';
 iframe.setAttribute('aria-hidden','true');
 iframe.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
 document.body.appendChild(iframe);
 const doc=iframe.contentDocument||iframe.contentWindow?.document;
 if(!doc){iframe.remove();msg('Printing is unavailable in this browser context.','error');return}
 doc.open();
 doc.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+esc(title||'SchoolFlow Document')+'</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#111827;background:#fff;line-height:1.45}@page{margin:14mm}@media print{body{padding:0}.no-print{display:none!important}}'+extraCss+'</style></head><body>'+bodyHtml+'</body></html>');
 doc.close();
 const triggerPrint=()=>{
  try{
   iframe.contentWindow?.focus();
   iframe.contentWindow?.print();
  }catch(_e){
   msg('Could not open the print dialog in this browser.','error');
  }
  setTimeout(()=>iframe.remove(),12000);
 };
 setTimeout(triggerPrint,260);
}

/* =========================================================================
 * Admin-Only Session Diagnostics Modal (read-only, zero tokens/secrets)
 * ========================================================================= */
let lastSessionDebugText='';
function sessionDebugStatus(t,type=''){
 const el=$('sessionDebugStatus');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}
function closeSessionDebugModal(){
 const backdrop=$('sessionDebugBackdrop');
 if(!backdrop)return;
 backdrop.classList.add('hidden');
 backdrop.setAttribute('aria-hidden','true');
 document.body.classList.remove('modal-open');
}
async function renderSessionDiagnostics(){
 const body=$('sessionDebugBody');
 if(!body)return;
 body.innerHTML='<p class="muted">Inspecting active browser session…</p>';
 sessionDebugStatus('');
 try{
  const {data:{session},error}=await db.auth.getSession();
  if(error)throw error;
  const authUser=session?.user||user||null;
  const appSchoolId=authUser?.app_metadata?.school_id??null;
  const userSchoolId=authUser?.user_metadata?.school_id??null;
  const profileSchoolId=profile?.school_id??null;
  const confirmed=Boolean(authUser?.email_confirmed_at||authUser?.confirmed_at);
  const expiresAt=session?.expires_at?new Date(session.expires_at*1000).toLocaleString('en-GB'):'No active session expiry';
  const projectRef=getSupabaseProjectRef()||'Unknown';
  const host=window.location.host;
  const mismatch=Boolean(profileSchoolId&&((appSchoolId&&appSchoolId!==profileSchoolId)||(userSchoolId&&userSchoolId!==profileSchoolId)));
  const totalAttendanceMarks=Array.from(attendanceHistoryCounts.values()).reduce((sum,c)=>sum+(c?.total||0),0);
  const latestAttendanceDate=attendanceHistorySessions[0]?.attendance_date?String(attendanceHistorySessions[0].attendance_date).slice(0,10):'';
  const attendanceSummary=attendanceHistorySessions.length+' registers · '+totalAttendanceMarks+' marks'+(latestAttendanceDate?' (latest: '+latestAttendanceDate+')':'');
  const rows=[
   ['Auth User ID',authUser?.id||'Not signed in'],
   ['Email',authUser?.email||'—'],
   ['Email Confirmed',authUser?(confirmed?'Confirmed':'Not confirmed'):'—'],
   ['Profile Role',profile?.role||'Not loaded'],
   ['Profile School ID',profileSchoolId||'Not assigned'],
   ['School Display Name',schoolDisplayName||'—'],
   ['JWT app_metadata.school_id',appSchoolId||'Not set in JWT'],
   ['user_metadata.school_id',userSchoolId||'Not set in user metadata'],
   ['Supabase Project Ref',projectRef],
   ['Supabase Endpoint',SUPABASE_URL],
   ['Portal Host',host],
   ['Session Expires',expiresAt],
   ['Loaded Counts','Classes: '+classes.length+' · Students: '+students.length+' · Staff: '+staff.length+' · Guardians: '+guardians.length+' · Fees: '+feeRecords.length],
   ['Saved Attendance',attendanceSummary],
   ['Attendance Load Error',attendanceHistoryError||'None'],
   ['Last Workspace Error',lastWorkspaceError||'None']
  ];
  lastSessionDebugText=rows.map(([k,v])=>k+': '+v).join('\n');
  body.innerHTML='<div class="sf-debug-grid">'+rows.map(([k,v])=>'<div class="sf-debug-row"><span class="sf-debug-label">'+esc(k)+'</span><code class="sf-debug-val">'+esc(String(v))+'</code></div>').join('')+'</div>';
  if(!authUser){
   sessionDebugStatus('No active browser authentication session was found.','error');
  }else if(mismatch){
   sessionDebugStatus('Warning: school_id differs between profiles and auth metadata.','error');
  }else if(!profileSchoolId){
   sessionDebugStatus('Warning: No school_id is loaded on the active staff profile.','error');
  }else if(attendanceHistoryError){
   sessionDebugStatus('Session verified, but attendance history reported an error: '+attendanceHistoryError,'error');
  }else{
   sessionDebugStatus('Session verified. Active profile school_id is '+profileSchoolId+'.','success');
  }
 }catch(err){
  body.innerHTML='<p class="muted">Unable to inspect session: '+esc(err?.message||String(err))+'</p>';
  sessionDebugStatus(err?.message||'Diagnostic check failed.','error');
 }
}
async function openSessionDebugModal(){
 if(!(profile?.role==='admin'||(user&&hasDebugQueryFlag())))return;
 closeTopUserMenu();
 const backdrop=$('sessionDebugBackdrop');
 if(!backdrop)return;
 backdrop.classList.remove('hidden');
 backdrop.setAttribute('aria-hidden','false');
 document.body.classList.add('modal-open');
 await renderSessionDiagnostics();
}
$('sessionDebugBtn')?.addEventListener('click',()=>{openSessionDebugModal().catch(()=>{})});
$('closeSessionDebugBtn')?.addEventListener('click',closeSessionDebugModal);
document.querySelectorAll('[data-debug-close]').forEach(b=>b.addEventListener('click',closeSessionDebugModal));
$('sessionDebugBackdrop')?.addEventListener('click',e=>{if(e.target===$('sessionDebugBackdrop'))closeSessionDebugModal()});
$('refreshSessionDebugBtn')?.addEventListener('click',()=>{renderSessionDiagnostics().catch(()=>{})});
$('copySessionDebugBtn')?.addEventListener('click',async()=>{
 if(!lastSessionDebugText){sessionDebugStatus('Run Refresh check first.','error');return}
 try{
  await navigator.clipboard.writeText(lastSessionDebugText);
  sessionDebugStatus('Non-secret session summary copied to clipboard.','success');
 }catch(_e){
  sessionDebugStatus('Clipboard access is unavailable in this browser.','error');
 }
});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.shiftKey&&String(e.key||'').toLowerCase()==='d'){
  if(profile?.role==='admin'||(user&&hasDebugQueryFlag())){
   e.preventDefault();
   if($('sessionDebugBackdrop')?.classList.contains('hidden'))openSessionDebugModal().catch(()=>{});
   else closeSessionDebugModal();
  }
 }else if(e.key==='Escape'&&!$('sessionDebugBackdrop')?.classList.contains('hidden')){
  e.preventDefault();
  closeSessionDebugModal();
 }
});

/* =========================================================================
 * CSV Student & Guardian Bulk Importer (Admin Tool)
 * ========================================================================= */
let parsedStudentCsvRows=[];
function studentCsvStatus(t,type=''){
 const el=$('studentCsvStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Student CSV import':'Student import',key:'student-csv'});
 }
}
function parseCsvText(raw){
 const text=String(raw||'').replace(/^\uFEFF/,'');
 const rows=[];
 let row=[],field='',inQuotes=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i],next=text[i+1];
  if(inQuotes){
   if(ch==='"'&&next==='"'){field+='"';i++}
   else if(ch==='"'){inQuotes=false}
   else{field+=ch}
  }else{
   if(ch==='"'){inQuotes=true}
   else if(ch===','){row.push(field.trim());field=''}
   else if(ch==='\r'&&next==='\n'){row.push(field.trim());rows.push(row);row=[];field='';i++}
   else if(ch==='\n'||ch==='\r'){row.push(field.trim());rows.push(row);row=[];field=''}
   else{field+=ch}
  }
 }
 if(field.length>0||row.length>0){row.push(field.trim());rows.push(row)}
 return rows.filter(r=>r.some(cell=>cell.length>0));
}
function normalizeCsvHeader(h){
 return String(h||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
}
function validateStudentCsvInput(){
 const raw=$('studentCsvPaste')?.value||'';
 const parsed=parseCsvText(raw);
 if(parsed.length<2){
  parsedStudentCsvRows=[];
  if($('runStudentCsvImport'))$('runStudentCsvImport').disabled=true;
  if($('studentCsvPreview')){$('studentCsvPreview').innerHTML='';$('studentCsvPreview').classList.add('hidden')}
  studentCsvStatus('Paste or upload a CSV with a header row and at least one student row.','error');
  return;
 }
 const headers=parsed[0].map(normalizeCsvHeader);
 const colIdx=(...aliases)=>{
  for(const a of aliases){const idx=headers.indexOf(a);if(idx>=0)return idx}
  return -1;
 };
 const iName=colIdx('full_name','student_name','name');
 const iClass=colIdx('class_name','class');
 const iCode=colIdx('student_code','admission_number','student_id','code');
 const iGName=colIdx('guardian_name','parent_name');
 const iGPhone=colIdx('guardian_phone','parent_phone','phone');
 const iGEmail=colIdx('guardian_email','parent_email','email');
 const iDob=colIdx('date_of_birth','dob');
 if(iName<0){
  parsedStudentCsvRows=[];
  if($('runStudentCsvImport'))$('runStudentCsvImport').disabled=true;
  studentCsvStatus('Missing required header column: full_name. Download the CSV template to see the expected format.','error');
  return;
 }
 const fallbackClassId=$('studentCsvDefaultClass')?.value||'';
 const skipDupes=$('studentCsvSkipDuplicates')?.checked!==false;
 const classByName=new Map(classes.map(c=>[c.name.trim().toLowerCase(),c]));
 const classById=new Map(classes.map(c=>[c.id,c]));
 const existingCodes=new Set(students.map(s=>String(s.student_code||'').trim().toLowerCase()).filter(Boolean));
 const existingNameClass=new Set(students.map(s=>s.full_name.trim().toLowerCase()+'|'+s.class_id));
 const batchCodes=new Set(),batchNameClass=new Set();

 const evaluated=[];
 for(let r=1;r<parsed.length;r++){
  const cells=parsed[r];
  const fullName=(cells[iName]||'').trim();
  const rawClass=iClass>=0?(cells[iClass]||'').trim():'';
  const studentCode=iCode>=0?(cells[iCode]||'').trim():'';
  const guardianName=iGName>=0?(cells[iGName]||'').trim():'';
  const guardianPhone=iGPhone>=0?(cells[iGPhone]||'').trim():'';
  const guardianEmail=iGEmail>=0?(cells[iGEmail]||'').trim().toLowerCase():'';
  const dob=iDob>=0?(cells[iDob]||'').trim():'';
  const cls=rawClass?classByName.get(rawClass.toLowerCase()):(fallbackClassId?classById.get(fallbackClassId):null);
  const errors=[];
  let status='valid';
  if(!fullName)errors.push('Missing full_name');
  if(!cls)errors.push(rawClass?('Unknown class "'+rawClass+'"'):'Missing class_name (or select a fallback class)');
  if(guardianEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail))errors.push('Invalid guardian_email');
  if(dob&&!/^\d{4}-\d{2}-\d{2}$/.test(dob))errors.push('date_of_birth must be YYYY-MM-DD');
  const codeKey=studentCode.toLowerCase();
  const ncKey=cls?(fullName.toLowerCase()+'|'+cls.id):'';
  if(!errors.length&&skipDupes){
   if((codeKey&&(existingCodes.has(codeKey)||batchCodes.has(codeKey)))||(ncKey&&(existingNameClass.has(ncKey)||batchNameClass.has(ncKey)))){
    status='duplicate';
    errors.push('Duplicate (will be skipped)');
   }
  }
  if(errors.length&&status!=='duplicate')status='invalid';
  if(status==='valid'){
   if(codeKey)batchCodes.add(codeKey);
   if(ncKey)batchNameClass.add(ncKey);
  }
  evaluated.push({line:r+1,fullName,classId:cls?.id||'',className:cls?.name||rawClass||'—',studentCode,guardianName,guardianPhone,guardianEmail,dob,status,reason:errors.join('; ')});
 }
 parsedStudentCsvRows=evaluated;
 const validCount=evaluated.filter(x=>x.status==='valid').length;
 const dupeCount=evaluated.filter(x=>x.status==='duplicate').length;
 const errCount=evaluated.filter(x=>x.status==='invalid').length;
 if($('runStudentCsvImport')){
  $('runStudentCsvImport').disabled=validCount===0;
  $('runStudentCsvImport').textContent='Import '+validCount+' valid '+(validCount===1?'row':'rows');
 }
 studentCsvStatus('Validated '+evaluated.length+' rows: '+validCount+' ready to import, '+dupeCount+' duplicates skipped, '+errCount+' with errors.',validCount>0?'success':'error');
 const preview=$('studentCsvPreview');
 if(preview){
  preview.innerHTML='<div class="table-wrap"><table class="report-table"><thead><tr><th>Row</th><th>Student</th><th>Class</th><th>Admission No.</th><th>Guardian</th><th>Status</th></tr></thead><tbody>'+evaluated.slice(0,100).map(item=>'<tr><td>'+item.line+'</td><td>'+esc(item.fullName||'—')+'</td><td>'+esc(item.className)+'</td><td>'+esc(item.studentCode||'Auto (school format)')+'</td><td>'+esc([item.guardianName,item.guardianPhone,item.guardianEmail].filter(Boolean).join(' · ')||'—')+'</td><td><span class="status">'+(item.status==='valid'?'Ready':esc(item.reason))+'</span></td></tr>').join('')+'</tbody></table></div>'+(evaluated.length>100?'<p class="muted" style="margin-top:8px">Showing first 100 of '+evaluated.length+' rows.</p>':'');
  preview.classList.remove('hidden');
 }
}
$('downloadStudentCsvTemplate')?.addEventListener('click',()=>{
 const sampleClass=classes[0]?.name||'Primary 1';
 downloadCsv('schoolflow-students-template.csv',['full_name','class_name','student_code','guardian_name','guardian_phone','guardian_email','date_of_birth'],[
  ['Adaeze Okafor',sampleClass,'','Ngozi Okafor','08031234567','ngozi.okafor@example.com','2016-05-14'],
  ['Chinedu Balogun',sampleClass,'','Tunde Balogun','08098765432','','2015-11-02']
 ]);
 studentCsvStatus('CSV template downloaded. Leave student_code blank to auto-generate numbers using your school configuration.','success');
});
$('studentCsvFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file)return;
 try{
  const text=await file.text();
  if($('studentCsvPaste'))$('studentCsvPaste').value=text;
  validateStudentCsvInput();
 }catch(err){
  studentCsvStatus(err.message||'Could not read the CSV file.','error');
 }
});
$('previewStudentCsvBtn')?.addEventListener('click',validateStudentCsvInput);
$('clearStudentCsvBtn')?.addEventListener('click',()=>{
 parsedStudentCsvRows=[];
 if($('studentCsvFile'))$('studentCsvFile').value='';
 if($('studentCsvPaste'))$('studentCsvPaste').value='';
 if($('studentCsvPreview')){$('studentCsvPreview').innerHTML='';$('studentCsvPreview').classList.add('hidden')}
 if($('runStudentCsvImport')){$('runStudentCsvImport').disabled=true;$('runStudentCsvImport').textContent='Import valid rows'}
 studentCsvStatus('');
});
$('runStudentCsvImport')?.addEventListener('click',async()=>{
 if(profile?.role!=='admin'){studentCsvStatus('Only school administrators can bulk import students.','error');return}
 const toImport=parsedStudentCsvRows.filter(r=>r.status==='valid');
 if(!toImport.length){studentCsvStatus('No valid rows to import.','error');return}
 const autoApprove=$('studentCsvAutoApprove')?.checked!==false;
 const btn=$('runStudentCsvImport');
 btn.disabled=true;
 let imported=0,failed=0;
 const failureNotes=[];
 const todayDate=today();
 const batchKey=createRegistrationIdempotencyKey('csv');
 try{
  for(const row of toImport){
   studentCsvStatus('Importing '+(imported+failed+1)+' of '+toImport.length+': '+row.fullName+'…');
   try{
    const hasGuardian=Boolean(row.guardianName&&row.guardianPhone);
    const targetStatus=hasGuardian&&!autoApprove?'pending':'admitted';
    await registerStudentWithAutoAdmissionNumber({
     classId:row.classId,
     fullName:row.fullName,
     admissionStatus:targetStatus,
     admissionDate:todayDate,
     dateOfBirth:row.dob||null,
     guardianName:hasGuardian?row.guardianName:null,
     guardianPhone:hasGuardian?row.guardianPhone:null,
     guardianEmail:hasGuardian?(row.guardianEmail||null):null,
     explicitStudentCode:row.studentCode||null,
     idempotencyKey:batchKey+':r'+row.line
    });
    imported++;
   }catch(rowErr){
    failed++;
    failureNotes.push('Row '+row.line+' ('+row.fullName+'): '+(rowErr?.message||String(rowErr)));
   }
  }
  await loadStudents();
  await loadGuardians();
  renderClasses();
  renderStudentDirectory();
  renderAdmissions();
  renderParentLinks();
  renderRegister();
  renderWorkspaceOverview();
  analyticsCentre.invalidate(['enrolment','guardians']);
  loadAdmissionNumberConfig({silent:true}).catch(()=>{});
  if(failed===0){
   studentCsvStatus('Imported '+imported+' '+(imported===1?'student':'students')+' successfully with automatic admission numbers.','success');
   msg('Bulk CSV import completed: '+imported+' students added.','success');
  }else{
   studentCsvStatus('Imported '+imported+' students; '+failed+' failed. '+failureNotes.slice(0,3).join(' | '),'error');
  }
  parsedStudentCsvRows=[];
  if($('studentCsvPreview'))$('studentCsvPreview').classList.add('hidden');
 }finally{
  btn.disabled=true;
  btn.textContent='Import valid rows';
 }
});

/* =========================================================================
 * Bulk Class Fee Assignment (Admin Tool)
 * ========================================================================= */
function bulkFeeStatus(t,type=''){
 const el=$('bulkFeeStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Fee assignment failed':'Fees updated',key:'bulk-fee'});
 }
}
function getBulkFeeTargets(){
 const targetClass=$('bulkFeeClass')?.value||'all';
 const year=($('bulkFeeYear')?.value||'').trim();
 const term=$('bulkFeeTerm')?.value||'First Term';
 const skipExisting=$('bulkFeeSkipExisting')?.checked!==false;
 const activeStudents=students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted'&&(targetClass==='all'||s.class_id===targetClass));
 const existingSet=new Set(
  feeRecords
   .filter(r=>String(r.academic_year||'').trim().toLowerCase()===year.toLowerCase()&&String(r.term||'').trim().toLowerCase()===term.toLowerCase())
   .map(r=>r.student_id)
 );
 const toUpdate=skipExisting?activeStudents.filter(s=>!existingSet.has(s.id)):activeStudents;
 return {activeStudents,toUpdate,skippedCount:activeStudents.length-toUpdate.length,year,term};
}
function updateBulkFeePreview(){
 const previewEl=$('bulkFeePreviewText');
 if(!previewEl)return;
 if($('bulkFeeYear')&&!$('bulkFeeYear').value)$('bulkFeeYear').value=feeRecords[0]?.academic_year||currentAcademicYear();
 const {activeStudents,toUpdate,skippedCount,year,term}=getBulkFeeTargets();
 const due=Number($('bulkFeeAmountDue')?.value||0);
 const clsLabel=$('bulkFeeClass')?.value==='all'?'all active classes':(classes.find(c=>c.id===$('bulkFeeClass')?.value)?.name||'selected class');
 if(!activeStudents.length){
  previewEl.textContent='No active admitted students found in '+clsLabel+'.';
  return;
 }
 previewEl.textContent=toUpdate.length+' of '+activeStudents.length+' students in '+clsLabel+' will be assigned '+(due>0?money(due):'this fee')+' for '+(year||'this year')+' · '+term+(skippedCount>0?' ('+skippedCount+' already have a record and will be skipped).':'.');
}
['bulkFeeClass','bulkFeeYear','bulkFeeTerm','bulkFeeAmountDue','bulkFeeSkipExisting'].forEach(id=>{
 $(id)?.addEventListener('change',updateBulkFeePreview);
 $(id)?.addEventListener('input',updateBulkFeePreview);
});
$('bulkFeeForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!canManageStaffFees()){bulkFeeStatus('Only authorized finance staff can assign class fees.','error');return}
 const due=Number($('bulkFeeAmountDue')?.value);
 const dueDate=($('bulkFeeDueDate')?.value||'').trim()||null;
 const note=($('bulkFeeNote')?.value||'').trim()||null;
 const {toUpdate,skippedCount,year,term}=getBulkFeeTargets();
 if(!year||!Number.isFinite(due)||due<=0){bulkFeeStatus('Enter a valid academic year and fee amount greater than zero.','error');return}
 if(!toUpdate.length){bulkFeeStatus('All students in this selection already have a fee record for '+year+' · '+term+'.','error');return}
 const btn=$('runBulkFeeBtn');
 btn.disabled=true;
 let saved=0,failed=0;
 try{
  const assignedStudentIds=[];
  if(profile?.role==='admin'){
   for(const st of toUpdate){
    bulkFeeStatus('Assigning fee '+(saved+failed+1)+' of '+toUpdate.length+': '+st.full_name+'…');
    const {error}=await db.rpc('schoolflow_save_fee_record',{
     p_student_id:st.id,
     p_academic_year:year,
     p_term:term,
     p_amount_due:due,
     p_amount_paid_now:0,
     p_payment_method:'other',
     p_reference:null,
     p_note:note
    });
    if(error)failed++;
    else{saved++;assignedStudentIds.push(st.id);}
   }
   if(assignedStudentIds.length&&(dueDate||activeBulkFeeItems.length)){
    bulkFeeStatus('Syncing due date and itemized breakdown to Parent Portal…');
    await callFinanceSettingsApi('POST',{
     action:'update_fee_record_meta',
     records:assignedStudentIds.map(sid=>({
      student_id:sid,
      academic_year:year,
      term,
      due_date:dueDate,
      fee_items:activeBulkFeeItems,
     })),
    }).catch(()=>{});
   }
  }else{
   bulkFeeStatus('Assigning fees to '+toUpdate.length+' students…');
   const batchOut=await callFinanceSettingsApi('POST',{
    action:'upsert_fee_record',
    records:toUpdate.map(st=>({
     student_id:st.id,
     academic_year:year,
     term,
     amount_due:due,
     due_date:dueDate,
     fee_items:activeBulkFeeItems,
     note,
    })),
   });
   saved=Number(batchOut.updatedCount||0);
   failed=Math.max(0,toUpdate.length-saved);
  }
  analyticsCentre.invalidate(['fees','finance']);
  await loadFeeRecords();
  if($('feeFilterYear')&&[...$('feeFilterYear').options].some(o=>o.value===year))$('feeFilterYear').value=year;
  if($('feeFilterTerm'))$('feeFilterTerm').value=term;
  renderFees();
  loadOverviewAnalytics().catch(()=>{});
  if(failed===0){
   bulkFeeStatus('Assigned '+money(due)+' to '+saved+' students for '+year+' · '+term+(dueDate?' (Due '+dueDate+')':'')+(skippedCount?' · '+skippedCount+' existing skipped':'')+'.','success');
   msg('Bulk fee assignment saved for '+saved+' students.','success');
  }else{
   bulkFeeStatus('Assigned to '+saved+' students; '+failed+' failed. Check permissions or retry.','error');
  }
 }catch(err){
  bulkFeeStatus(err.message||'Bulk fee assignment failed.','error');
 }finally{
  btn.disabled=false;
  updateBulkFeePreview();
 }
});

/* =========================================================================
 * Printable Fee Receipts & Statements Modal (hidden-iframe print)
 * ========================================================================= */
let activeFeeReceiptHtml='',activeFeeReceiptTitle='Fee Receipt';
function closeFeeReceiptModal(){
 const backdrop=$('feeReceiptBackdrop');
 if(!backdrop)return;
 backdrop.classList.add('hidden');
 backdrop.setAttribute('aria-hidden','true');
 document.body.classList.remove('modal-open');
}
function openFeeReceiptModal({paymentId=null,feeRecordId=null}={}){
 const payment=paymentId?feePayments.find(p=>p.id===paymentId):null;
 const fee=payment?feeRecords.find(r=>r.id===payment.fee_record_id):feeRecords.find(r=>r.id===feeRecordId);
 if(!fee&&!payment){msg('Could not find that fee record or payment receipt.','error');return}
 const student=students.find(s=>s.id===fee?.student_id);
 const cls=student?classes.find(c=>c.id===student.class_id):null;
 const tpl=typeof loadReportTemplate==='function'?loadReportTemplate():{primaryColor:'#1e3a8a',logoDataUrl:'',address:'',motto:''};
 const brandColor=tpl.primaryColor||'#1e3a8a';
 const relatedPayments=fee?feePayments.filter(p=>p.fee_record_id===fee.id):[];
 const due=Number(fee?.amount_due||0),paid=Number(fee?.amount_paid||0),balance=Math.max(0,due-paid);
 const isReceipt=Boolean(payment);
 const docTitle=isReceipt?'OFFICIAL FEE PAYMENT RECEIPT':'STUDENT FEE STATEMENT';
 const receiptNo=isReceipt?('RCP-'+String(payment.id||'').slice(0,8).toUpperCase()):('STM-'+String(fee?.id||'').slice(0,8).toUpperCase());
 const issuedDate=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
 const logoHtml=tpl.logoDataUrl?'<img src="'+esc(tpl.logoDataUrl)+'" alt="School logo" style="height:56px;width:56px;object-fit:contain;border-radius:6px">':'';
 const html='<div class="sf-receipt-sheet" style="border:1.5px solid '+esc(brandColor)+';border-radius:10px;padding:22px;background:#fff;color:#111827">'
  +'<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;border-bottom:2px solid '+esc(brandColor)+';padding-bottom:14px;margin-bottom:16px">'
  +'<div style="display:flex;align-items:center;gap:12px">'+logoHtml+'<div><h2 style="margin:0;color:'+esc(brandColor)+';font-size:20px">'+esc(schoolDisplayName)+'</h2>'+(tpl.address?'<div style="font-size:12px;color:#4b5563;margin-top:2px">'+esc(tpl.address)+'</div>':'')+'<div style="font-size:12px;font-weight:700;letter-spacing:.06em;margin-top:4px;color:#374151">'+docTitle+'</div></div></div>'
  +'<div style="text-align:right;font-size:12px;color:#4b5563"><div><strong>Ref:</strong> '+esc(receiptNo)+'</div><div><strong>Issued:</strong> '+esc(issuedDate)+'</div></div>'
  +'</div>'
  +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 18px;font-size:13px;margin-bottom:16px;background:#f8fafc;padding:12px 14px;border-radius:8px">'
  +'<div><strong>Student:</strong> '+esc(student?.full_name||'Student record')+'</div>'
  +'<div><strong>Student ID:</strong> '+esc(student?.student_code||'Not assigned')+'</div>'
  +'<div><strong>Class:</strong> '+esc(cls?.name||'Unassigned')+'</div>'
  +'<div><strong>Session &amp; Term:</strong> '+esc((fee?.academic_year||'—')+' · '+(fee?.term||'—'))+'</div>'
  +'</div>'
  +(isReceipt
   ?('<div style="border:1px solid #d1d5db;border-radius:8px;padding:14px;margin-bottom:16px">'
     +'<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><span style="font-size:13px;color:#4b5563">Amount Received</span><strong style="font-size:22px;color:'+esc(brandColor)+'">'+esc(money(payment.amount))+'</strong></div>'
     +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12.5px;color:#374151">'
     +'<div><strong>Date Paid:</strong> '+esc(payment.paid_at?new Date(payment.paid_at).toLocaleString('en-GB'):'—')+'</div>'
     +'<div><strong>Method:</strong> '+esc(String(payment.payment_method||'other').replaceAll('_',' '))+'</div>'
     +'<div><strong>Payment Ref:</strong> '+esc(payment.reference||'—')+'</div>'
     +'<div><strong>Status:</strong> '+esc(payment.status||'posted')+'</div>'
     +(payment.note?'<div style="grid-column:1/-1"><strong>Note:</strong> '+esc(payment.note)+'</div>':'')
     +'</div></div>')
   :'')
  +'<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px"><thead><tr style="background:#f3f4f6"><th style="border:1px solid #d1d5db;padding:8px;text-align:left">Summary</th><th style="border:1px solid #d1d5db;padding:8px;text-align:right">Amount</th></tr></thead><tbody>'
  +'<tr><td style="border:1px solid #d1d5db;padding:8px">Total Term Fee Due</td><td style="border:1px solid #d1d5db;padding:8px;text-align:right">'+esc(money(due))+'</td></tr>'
  +'<tr><td style="border:1px solid #d1d5db;padding:8px">Total Paid to Date</td><td style="border:1px solid #d1d5db;padding:8px;text-align:right;color:#15803d;font-weight:600">'+esc(money(paid))+'</td></tr>'
  +'<tr><td style="border:1px solid #d1d5db;padding:8px;font-weight:700">Outstanding Balance</td><td style="border:1px solid #d1d5db;padding:8px;text-align:right;font-weight:700;color:'+(balance>0?'#b91c1c':'#15803d')+'">'+esc(money(balance))+'</td></tr>'
  +'</tbody></table>'
  +(!isReceipt&&relatedPayments.length
   ?('<h4 style="margin:0 0 8px;font-size:13px;color:#374151">Recorded Payments</h4><table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px"><thead><tr style="background:#f9fafb"><th style="border:1px solid #e5e7eb;padding:6px;text-align:left">Date</th><th style="border:1px solid #e5e7eb;padding:6px;text-align:left">Method</th><th style="border:1px solid #e5e7eb;padding:6px;text-align:left">Ref</th><th style="border:1px solid #e5e7eb;padding:6px;text-align:right">Amount</th></tr></thead><tbody>'+relatedPayments.map(p=>'<tr><td style="border:1px solid #e5e7eb;padding:6px">'+esc(p.paid_at?new Date(p.paid_at).toLocaleDateString('en-GB'):'—')+'</td><td style="border:1px solid #e5e7eb;padding:6px">'+esc(String(p.payment_method||'other').replaceAll('_',' '))+'</td><td style="border:1px solid #e5e7eb;padding:6px">'+esc(p.reference||'—')+'</td><td style="border:1px solid #e5e7eb;padding:6px;text-align:right">'+esc(money(p.amount))+'</td></tr>').join('')+'</tbody></table>')
   :'')
  +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:28px;font-size:12px;color:#4b5563"><div style="border-top:1px solid #9ca3af;padding-top:6px">Bursar / Accounts Officer</div><div style="border-top:1px solid #9ca3af;padding-top:6px">School Stamp &amp; Date</div></div>'
  +'</div>';
 activeFeeReceiptHtml=html;
 activeFeeReceiptTitle=(student?.full_name||'Student')+' — '+(isReceipt?'Fee Receipt':'Fee Statement');
 if($('feeReceiptTitle'))$('feeReceiptTitle').textContent=isReceipt?'Official Fee Receipt':'Student Fee Statement';
 if($('feeReceiptBody'))$('feeReceiptBody').innerHTML=html;
 const backdrop=$('feeReceiptBackdrop');
 if(backdrop){
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
 }
}
$('closeFeeReceiptBtn')?.addEventListener('click',closeFeeReceiptModal);
document.querySelectorAll('[data-receipt-close]').forEach(b=>b.addEventListener('click',closeFeeReceiptModal));
$('feeReceiptBackdrop')?.addEventListener('click',e=>{if(e.target===$('feeReceiptBackdrop'))closeFeeReceiptModal()});
$('printFeeReceiptBtn')?.addEventListener('click',()=>{
 if(!activeFeeReceiptHtml)return;
 printHtmlViaHiddenFrame(activeFeeReceiptTitle,activeFeeReceiptHtml,'');
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('feeReceiptBackdrop')?.classList.contains('hidden')){
  e.preventDefault();
  closeFeeReceiptModal();
 }
 if(e.key==='Escape'&&!$('quickPayBackdrop')?.classList.contains('hidden')){
  e.preventDefault();
  closeQuickPayModal();
 }
});

/* =========================================================================
 * Bursar Command Centre: Class Collection, Debtors Desk, PDF/CSV Exports,
 * One-Tap Quick Pay Modal with Instant Receipt Preview & Real-Time Sync
 * ========================================================================= */
let bursarActiveView='classes';
let latestBursarSummary=null;
let feeRealtimeChannel=null;
let feeRealtimeDebounceTimer=null;
let activeQuickPayReceipt=null;

function teardownFeeRealtimeChannel(){
 if(feeRealtimeDebounceTimer){
  clearTimeout(feeRealtimeDebounceTimer);
  feeRealtimeDebounceTimer=null;
 }
 if(feeRealtimeChannel){
  try{db.removeChannel(feeRealtimeChannel);}catch(_e){}
  feeRealtimeChannel=null;
 }
}

function scheduleFeeRealtimeRefresh(){
 if(profile?.role!=='admin')return;
 if(feeRealtimeDebounceTimer)clearTimeout(feeRealtimeDebounceTimer);
 feeRealtimeDebounceTimer=setTimeout(()=>{
  feeRealtimeDebounceTimer=null;
  if(profile?.role!=='admin'||!profile?.school_id)return;
  analyticsCentre.invalidate(['fees','finance']);
  loadFeeRecords().catch(()=>{});
  if(typeof loadParentFeeProofs==='function')loadParentFeeProofs().catch(()=>{});
  if(activeTab==='finance'&&typeof loadFinanceFees==='function')loadFinanceFees().catch(()=>{});
 },350);
}

function ensureFeeRealtimeChannel(){
 if(profile?.role!=='admin'||!profile?.school_id)return;
 if(feeRealtimeChannel)return;
 try{
  const filter='school_id=eq.'+profile.school_id;
  feeRealtimeChannel=db
   .channel('schoolflow-fees-'+profile.school_id)
   .on('postgres_changes',{event:'*',schema:'public',table:'school_fee_records',filter},scheduleFeeRealtimeRefresh)
   .on('postgres_changes',{event:'*',schema:'public',table:'school_fee_payments',filter},scheduleFeeRealtimeRefresh)
   .on('postgres_changes',{event:'*',schema:'public',table:'school_fee_proofs',filter},scheduleFeeRealtimeRefresh)
   .subscribe();
 }catch(_e){
  feeRealtimeChannel=null;
 }
}

function downloadRawCsvFile(filename,csvContent){
 const blob=new Blob([csvContent],{type:'text/csv;charset=utf-8;'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download=filename;
 document.body.appendChild(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function setBursarView(view){
 bursarActiveView=view==='debtors'?'debtors':'classes';
 const clsTab=$('bursarTabClasses'),debTab=$('bursarTabDebtors');
 const clsPanel=$('bursarClassView'),debPanel=$('bursarDebtorsView');
 if(clsTab){
  const isCls=bursarActiveView==='classes';
  clsTab.classList.toggle('is-active',isCls);
  clsTab.setAttribute('aria-selected',isCls?'true':'false');
 }
 if(debTab){
  const isDeb=bursarActiveView==='debtors';
  debTab.classList.toggle('is-active',isDeb);
  debTab.setAttribute('aria-selected',isDeb?'true':'false');
 }
 clsPanel?.classList.toggle('hidden',bursarActiveView!=='classes');
 debPanel?.classList.toggle('hidden',bursarActiveView!=='debtors');
}

function getBursarScopeLabel(){
 const year=$('feeFilterYear')?.value||'all';
 const term=$('feeFilterTerm')?.value||'all';
 const classFilter=$('feeFilterClass')?.value||'all';
 const clsObj=classFilter!=='all'?classes.find(c=>c.id===classFilter):null;
 const yearTxt=year==='all'?'All years':year;
 const termTxt=term==='all'?'All terms':term;
 const clsTxt=classFilter==='all'?'All classes':(clsObj?.name||'Selected class');
 return yearTxt+' · '+termTxt+' · '+clsTxt;
}

function renderBursarCommandCentre(){
 const section=$('bursarCommandSection');
 if(!section||profile?.role!=='admin')return;
 const yearFilter=$('feeFilterYear')?.value||'all';
 const termFilter=$('feeFilterTerm')?.value||'all';
 const classFilter=$('feeFilterClass')?.value||'all';
 const searchQuery=($('feeSearch')?.value||'').trim();

 const summary=buildBursarCommandSummary({
  feeRecords,
  feePayments,
  students,
  classes,
  guardians,
  parentProofs:typeof parentFeeProofs!=='undefined'?parentFeeProofs:[],
  yearFilter,
  termFilter,
  classFilter,
  searchQuery,
 });
 latestBursarSummary=summary;

 const scopeLabel=getBursarScopeLabel();
 if($('bursarScopeMeta'))$('bursarScopeMeta').textContent=scopeLabel;
 if($('bursarDebtorTabCount'))$('bursarDebtorTabCount').textContent=String(summary.debtors.length);

 const activeBanner=$('bursarActiveClassBanner');
 if(activeBanner){
  if(classFilter!=='all'){
   const clsName=classes.find(c=>c.id===classFilter)?.name||'Selected class';
   if($('bursarActiveClassLabel'))$('bursarActiveClassLabel').textContent='Focused on '+clsName;
   activeBanner.classList.remove('hidden');
  }else{
   activeBanner.classList.add('hidden');
  }
 }

 const {totals,classBreakdown,debtors,pendingProofsCount,pendingProofsAmount,todayCashUp}=summary;
 const ratePct=Number(totals.collectionRate||0);
 const rateTone=ratePct>=80?'is-healthy':ratePct>=45?'is-warn':'';

 const summaryStrip=$('bursarSummaryStrip');
 if(summaryStrip){
  summaryStrip.innerHTML=''
   +'<div class="sf-bursar-stat">'
   +'<span class="sf-bursar-stat-label">Expected fees</span>'
   +'<strong class="sf-bursar-stat-value sf-num">'+esc(money(totals.expectedTotal))+'</strong>'
   +'<span class="sf-bursar-stat-sub sf-num">'+totals.billedCount+' billed · '+totals.unbilledCount+' unbilled</span>'
   +'</div>'
   +'<div class="sf-bursar-stat">'
   +'<span class="sf-bursar-stat-label">Collected</span>'
   +'<strong class="sf-bursar-stat-value is-positive sf-num">'+esc(money(totals.collectedTotal))+'</strong>'
   +'<span class="sf-bursar-stat-sub sf-num">'+totals.paidCount+' paid · '+totals.partPaidCount+' part-paid</span>'
   +'</div>'
   +'<div class="sf-bursar-stat">'
   +'<span class="sf-bursar-stat-label">Outstanding arrears</span>'
   +'<strong class="sf-bursar-stat-value '+(totals.outstandingTotal>0?'is-negative':'is-positive')+' sf-num">'+esc(money(totals.outstandingTotal))+'</strong>'
   +'<span class="sf-bursar-stat-sub sf-num">'+totals.debtorCount+' '+(totals.debtorCount===1?'student':'students')+' owing</span>'
   +'</div>'
   +'<div class="sf-bursar-stat">'
   +'<span class="sf-bursar-stat-label">Collection rate</span>'
   +'<strong class="sf-bursar-stat-value sf-num">'+ratePct.toFixed(1)+'%</strong>'
   +'<div class="sf-bursar-rate-track" aria-hidden="true"><div class="sf-bursar-rate-fill '+rateTone+'" style="width:'+Math.max(0,Math.min(100,ratePct))+'%"></div></div>'
   +'</div>';
 }

 const cashUpEl=$('bursarTodayCashUp');
 if(cashUpEl){
  const methodsHtml=todayCashUp.byMethod.length
   ?todayCashUp.byMethod.map(m=>esc(m.methodLabel)+' '+esc(money(m.amount))).join(' · ')
   :'No receipts recorded today yet';
  let alertHtml='';
  if(pendingProofsCount>0){
   alertHtml='<button type="button" class="sf-bursar-cashup-alert" data-bursar-jump="proofs">'
    +esc(pendingProofsCount+(pendingProofsCount===1?' pending bank transfer proof':' pending bank transfer proofs'))
    +(pendingProofsAmount>0?' ('+esc(money(pendingProofsAmount))+')':'')
    +' — Review →</button>';
  }else if(totals.unbilledCount>0){
   alertHtml='<button type="button" class="sf-bursar-cashup-alert" data-bursar-jump="bulk">'
    +esc(totals.unbilledCount+(totals.unbilledCount===1?' active student':' active students'))
    +' not yet billed — Bulk assign →</button>';
  }
  cashUpEl.innerHTML=''
   +'<div class="sf-bursar-cashup-left">'
   +'<span>Today’s cash-up: <strong class="sf-num">'+esc(money(todayCashUp.totalCollected))+'</strong>'
   +(todayCashUp.receiptCount?' <span class="sf-bursar-cashup-methods sf-num">('+todayCashUp.receiptCount+(todayCashUp.receiptCount===1?' receipt':' receipts')+')</span>':'')
   +'</span>'
   +'<span class="sf-bursar-cashup-methods sf-num">'+methodsHtml+'</span>'
   +'</div>'
   +alertHtml;
 }

 const classView=$('bursarClassView');
 if(classView){
  if(!classBreakdown.length){
   classView.innerHTML='<div class="sf-bursar-empty"><strong>No classes or fee records yet</strong><p>Create classes and assign term fees to track collection rates class by class.</p></div>';
  }else{
   classView.innerHTML='<div class="table-wrap"><table class="sf-bursar-table"><thead><tr>'
    +'<th>Class</th>'
    +'<th class="sf-num">Billed</th>'
    +'<th class="sf-num">Expected</th>'
    +'<th class="sf-num">Collected</th>'
    +'<th class="sf-num">Outstanding</th>'
    +'<th>Rate</th>'
    +'<th class="sf-num">Action</th>'
    +'</tr></thead><tbody>'
    +classBreakdown.map(c=>{
     const isFocused=classFilter!=='all'&&classFilter===c.classId;
     const fillCls=c.collectionRate>=80?'is-healthy':c.collectionRate>=45?'is-warn':'is-low';
     const subMeta=c.unbilledCount>0
      ?(c.paidCount+' paid · '+c.debtorCount+' owing · '+c.unbilledCount+' unbilled')
      :(c.paidCount+' paid · '+c.debtorCount+' owing');
     const canFocus=c.classId&&c.classId!=='__unassigned__';
     return '<tr class="'+(isFocused?'is-focused-class':'')+'">'
      +'<td><span class="sf-bursar-class-name">'+esc(c.className)+'</span><span class="sf-bursar-class-sub">'+esc(subMeta)+'</span></td>'
      +'<td class="sf-num">'+c.billedCount+' / '+Math.max(c.activeStudentCount,c.billedCount)+'</td>'
      +'<td class="sf-num">'+esc(money(c.expectedTotal))+'</td>'
      +'<td class="sf-num sf-bursar-paid-amt">'+esc(money(c.collectedTotal))+'</td>'
      +'<td class="sf-num '+(c.outstandingTotal>0?'sf-bursar-owe-amt':'sf-bursar-paid-amt')+'">'+esc(money(c.outstandingTotal))+'</td>'
      +'<td><div class="sf-bursar-inline-bar"><div class="sf-bursar-mini-track" aria-hidden="true"><div class="sf-bursar-mini-fill '+fillCls+'" style="width:'+Math.max(0,Math.min(100,c.collectionRate))+'%"></div></div><span class="sf-num">'+Number(c.collectionRate||0).toFixed(0)+'%</span></div></td>'
      +'<td class="sf-num">'+(canFocus?'<button type="button" class="secondary btn-sm" data-bursar-focus-class="'+esc(c.classId)+'">'+(c.debtorCount>0?'Debtors ('+c.debtorCount+')':'View class')+'</button>':'<span class="muted">—</span>')+'</td>'
      +'</tr>';
    }).join('')
    +'</tbody></table></div>';
  }
 }

 const debtorsView=$('bursarDebtorsView');
 if(debtorsView){
  if(!debtors.length){
   debtorsView.innerHTML='<div class="sf-bursar-empty"><strong>No outstanding balances in this view</strong>'
    +'<p>'+(classFilter!=='all'||searchQuery?'All billed students matching your current filters are settled.':'All billed student fee accounts for this period are paid in full.')+'</p>'
    +(classFilter!=='all'?'<button type="button" class="secondary btn-sm" data-bursar-clear-class>Show all classes</button>':'')
    +'</div>';
  }else{
   debtorsView.innerHTML='<div class="sf-bursar-debtor-list">'+debtors.map(d=>{
    const guardianLine=[d.guardianName,d.guardianPhone].filter(Boolean).join(' · ');
    const waHref=(d.guardianPhone&&typeof buildFeeReminderWhatsappUrl==='function')
     ?buildFeeReminderWhatsappUrl({
      student:{id:d.studentId,full_name:d.studentName},
      className:d.className,
      guardian:{guardian_name:d.guardianName,guardian_phone:d.guardianPhone},
      year:d.academicYear,
      term:d.term,
      due:d.due,
      paid:d.paid,
      balance:d.balance,
     })
     :'';
    return '<div class="sf-bursar-debtor-row">'
     +'<div class="sf-bursar-debtor-main">'
     +'<span class="sf-bursar-debtor-name">'+esc(d.studentName)+'</span>'
     +'<span class="sf-bursar-debtor-sub">'
     +esc([d.studentCode||'No ID',d.className,d.academicYear,d.term,d.statusLabel].filter(Boolean).join(' · '))
     +'</span>'
     +(guardianLine?'<span class="sf-bursar-debtor-sub">Guardian: '+esc(guardianLine)+'</span>':'')
     +'</div>'
     +'<div class="sf-bursar-debtor-amounts">'
     +'<span class="sf-bursar-debtor-bal sf-num">'+esc(money(d.balance))+'</span>'
     +'<span class="sf-bursar-debtor-due sf-num">Paid '+esc(money(d.paid))+' of '+esc(money(d.due))+'</span>'
     +'</div>'
     +'<div class="sf-bursar-debtor-actions">'
     +'<button type="button" class="btn-sm" data-quick-pay="'+esc(d.studentId)+'" data-qp-year="'+esc(d.academicYear)+'" data-qp-term="'+esc(d.term)+'">Quick pay</button>'
     +(waHref?'<a class="sf-wa-link" href="'+esc(waHref)+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>':'')
     +'<button type="button" class="secondary btn-sm" data-print-statement="'+esc(d.feeRecordId)+'">Statement</button>'
     +'</div>'
     +'</div>';
   }).join('')+'</div>';
  }
 }
}

document.querySelectorAll('[data-bursar-view]').forEach(btn=>{
 btn.addEventListener('click',()=>setBursarView(btn.dataset.bursarView||'classes'));
});

$('bursarClearClassFilterBtn')?.addEventListener('click',()=>{
 if($('feeFilterClass'))$('feeFilterClass').value='all';
 renderFees();
});

$('bursarCommandSection')?.addEventListener('click',e=>{
 const focusBtn=e.target.closest('[data-bursar-focus-class]');
 if(focusBtn){
  const cid=focusBtn.dataset.bursarFocusClass||'all';
  if($('feeFilterClass'))$('feeFilterClass').value=cid;
  setBursarView('debtors');
  renderFees();
  return;
 }
 if(e.target.closest('[data-bursar-clear-class]')){
  if($('feeFilterClass'))$('feeFilterClass').value='all';
  renderFees();
  return;
 }
 const jumpBtn=e.target.closest('[data-bursar-jump]');
 if(jumpBtn){
  const target=jumpBtn.dataset.bursarJump;
  if(target==='proofs'&&$('parentFeeProofsPanel')){
   $('parentFeeProofsPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }else if(target==='bulk'&&$('bulkFeeDetails')){
   $('bulkFeeDetails').open=true;
   $('bulkFeeDetails').scrollIntoView({behavior:'smooth',block:'start'});
  }
  return;
 }
 const qpBtn=e.target.closest('button[data-quick-pay]');
 if(qpBtn){
  openQuickPayModal({
   studentId:qpBtn.dataset.quickPay,
   year:qpBtn.dataset.qpYear||'',
   term:qpBtn.dataset.qpTerm||'',
  });
  return;
 }
 const stBtn=e.target.closest('button[data-print-statement]');
 if(stBtn&&typeof openFeeReceiptModal==='function'){
  openFeeReceiptModal({feeRecordId:stBtn.dataset.printStatement});
 }
});

$('bursarExportPdfBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin'){msg('Only a School Administrator can export bursar reports.','error');return}
 if(!latestBursarSummary)renderBursarCommandCentre();
 const summary=latestBursarSummary;
 if(!summary||(!summary.scopedClasses.length&&!summary.debtors.length)){
  msg('No class fee records are available in this view to export.','error');
  return;
 }
 const tpl=typeof loadReportTemplate==='function'?loadReportTemplate():{primaryColor:'#0f172a',logoDataUrl:''};
 const scopeLabel=getBursarScopeLabel();
 const stamp=today();
 downloadClassCollectionAndDebtorsPdf({
  filename:'schoolflow-class-collection-debtors-'+stamp+'.pdf',
  schoolName:getExportSchoolName(),
  scopeLabel,
  currencyCode:financeCurrency||'NGN',
  totals:summary.totals,
  classBreakdown:summary.scopedClasses,
  debtors:summary.debtors,
  logoDataUrl:tpl?.logoDataUrl||'',
  brandColor:tpl?.primaryColor||'#0f172a',
 });
 msg('Class Collection & Debtors PDF downloaded.','success');
});

$('bursarExportClassCsvBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin'){msg('Only a School Administrator can export bursar reports.','error');return}
 if(!latestBursarSummary)renderBursarCommandCentre();
 const summary=latestBursarSummary;
 if(!summary||!summary.scopedClasses.length){
  msg('No class collection data is available to export.','error');
  return;
 }
 const csv=buildClassCollectionCsv({
  classBreakdown:summary.scopedClasses,
  totals:summary.totals,
  currencyCode:financeCurrency||'NGN',
 });
 downloadRawCsvFile('schoolflow-class-collection-'+today()+'.csv',csv);
 msg('Class Collection CSV exported.','success');
});

$('bursarExportDebtorsCsvBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin'){msg('Only a School Administrator can export bursar reports.','error');return}
 if(!latestBursarSummary)renderBursarCommandCentre();
 const summary=latestBursarSummary;
 if(!summary||!summary.debtors.length){
  msg('No outstanding debtors in the current filter to export.','error');
  return;
 }
 const csv=buildDebtorsListCsv({
  debtors:summary.debtors,
  currencyCode:financeCurrency||'NGN',
 });
 downloadRawCsvFile('schoolflow-debtors-desk-'+today()+'.csv',csv);
 msg('Debtors Desk CSV exported ('+summary.debtors.length+' accounts).','success');
});

/* --- One-Tap Quick Record Payment Modal with Instant Receipt Preview --- */
function showQuickPayError(text=''){
 const el=$('quickPayError');
 if(!el)return;
 if(!text){
  el.textContent='';
  el.classList.add('hidden');
  return;
 }
 el.textContent=text;
 el.classList.remove('hidden');
}

function setQuickPayMethod(methodKey='bank_transfer'){
 const safe=String(methodKey||'bank_transfer').trim().toLowerCase();
 if($('quickPayMethod'))$('quickPayMethod').value=safe;
 document.querySelectorAll('[data-qp-method]').forEach(btn=>{
  const active=btn.dataset.qpMethod===safe;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });
}

function getQuickPayMatchedRecord(){
 const studentId=$('quickPayStudent')?.value||'';
 const year=($('quickPayYear')?.value||'').trim();
 const term=$('quickPayTerm')?.value||'First Term';
 if(!studentId||!year||!term)return null;
 return feeRecords.find(r=>
  r.student_id===studentId
  &&String(r.academic_year||'').trim().toLowerCase()===year.toLowerCase()
  &&String(r.term||'').trim().toLowerCase()===term.toLowerCase()
 )||null;
}

function updateQuickPayLivePreview(){
 const previewEl=$('quickPayLivePreview');
 const rec=getQuickPayMatchedRecord();
 const due=Number($('quickPayAmountDue')?.value||0);
 const alreadyPaid=Number(rec?.amount_paid||0);
 const payingNow=Number($('quickPayAmountNow')?.value||0);
 const calc=computeQuickPayPreview({due,alreadyPaid,payingNow});

 if($('quickPayAlreadyPaid'))$('quickPayAlreadyPaid').textContent=money(calc.alreadyPaid);
 if($('quickPayCurrentBalance'))$('quickPayCurrentBalance').textContent=money(calc.currentBalance);

 if(!previewEl)return;
 if(!due||due<=0){
  previewEl.className='sf-qp-preview is-pending';
  previewEl.innerHTML='<span>Enter the student’s total term fee due and payment amount to preview the new balance.</span>';
  return;
 }
 if(!payingNow||payingNow<=0){
  previewEl.className='sf-qp-preview is-pending';
  previewEl.innerHTML='<span>Current balance: <strong class="sf-num">'+esc(money(calc.currentBalance))+'</strong></span><span>Enter amount received now</span>';
  return;
 }
 if(calc.overpaymentAmount>0){
  previewEl.className='sf-qp-preview is-overpay';
  previewEl.innerHTML='<span>Payment exceeds remaining balance by <strong class="sf-num">'+esc(money(calc.overpaymentAmount))+'</strong>. Confirm total fee due if intentional.</span><span><strong>Paid in full</strong></span>';
  return;
 }
 previewEl.className='sf-qp-preview';
 previewEl.innerHTML='<span>After payment: <strong class="sf-num">'+esc(money(calc.projectedBalance))+'</strong> remaining (total paid <strong class="sf-num">'+esc(money(calc.projectedTotalPaid))+'</strong>)</span><span><strong>'+esc(calc.projectedStatus)+'</strong></span>';
}

function syncQuickPayAccountContext({prefillBalance=true}={}){
 const rec=getQuickPayMatchedRecord();
 const dueInput=$('quickPayAmountDue');
 const nowInput=$('quickPayAmountNow');
 const noteInput=$('quickPayNote');
 if(rec){
  const due=Number(rec.amount_due||0);
  const paid=Number(rec.amount_paid||0);
  const bal=Math.max(0,Math.round((due-paid)*100)/100);
  if(dueInput)dueInput.value=due>0?String(due):'';
  if(prefillBalance&&nowInput)nowInput.value=bal>0?String(bal):'';
  if(noteInput&&!noteInput.value&&rec.note)noteInput.value=rec.note;
 }else{
  if(dueInput&&prefillBalance)dueInput.value='';
  if(nowInput&&prefillBalance)nowInput.value='';
 }
 updateQuickPayLivePreview();
}

function populateQuickPayStudentSelect(selectedStudentId=''){
 const sel=$('quickPayStudent');
 if(!sel)return;
 const feeStudentIds=new Set(feeRecords.map(r=>r.student_id));
 const eligible=students
  .filter(s=>(s.active!==false&&(s.admission_status||'admitted')==='admitted')||feeStudentIds.has(s.id))
  .slice()
  .sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
 const classMap=new Map(classes.map(c=>[c.id,c.name]));
 sel.innerHTML='<option value="">Choose a student</option>'+eligible.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+' · '+esc(classMap.get(s.class_id)||'Class unavailable')+'</option>').join('');
 if(selectedStudentId&&eligible.some(s=>s.id===selectedStudentId))sel.value=selectedStudentId;
}

function closeQuickPayModal(){
 const backdrop=$('quickPayBackdrop');
 if(!backdrop)return;
 backdrop.classList.add('hidden');
 backdrop.setAttribute('aria-hidden','true');
 document.body.classList.remove('modal-open');
 activeQuickPayReceipt=null;
 showQuickPayError('');
}

function openQuickPayModal({studentId='',year='',term=''}={}){
 if(profile?.role!=='admin'){msg('Only a School Administrator can record school fee payments.','error');return}
 const backdrop=$('quickPayBackdrop');
 if(!backdrop)return;
 activeQuickPayReceipt=null;
 showQuickPayError('');
 $('quickPayForm')?.classList.remove('hidden');
 $('quickPayReceiptView')?.classList.add('hidden');
 if($('quickPayTitle'))$('quickPayTitle').textContent='Record fee payment';
 if($('quickPaySub'))$('quickPaySub').textContent='Save payment and generate an official receipt immediately.';

 populateQuickPayStudentSelect(studentId);
 const filterYear=$('feeFilterYear')?.value||'all';
 const filterTerm=$('feeFilterTerm')?.value||'all';
 const resolvedYear=year||(filterYear!=='all'?filterYear:(feeRecords[0]?.academic_year||currentAcademicYear()));
 const resolvedTerm=['First Term','Second Term','Third Term'].includes(term)
  ?term
  :(['First Term','Second Term','Third Term'].includes(filterTerm)?filterTerm:'First Term');

 if($('quickPayYear'))$('quickPayYear').value=resolvedYear;
 if($('quickPayTerm'))$('quickPayTerm').value=resolvedTerm;
 if($('quickPayReference'))$('quickPayReference').value='';
 if($('quickPayNote'))$('quickPayNote').value='';
 setQuickPayMethod('bank_transfer');
 syncQuickPayAccountContext({prefillBalance:true});

 backdrop.classList.remove('hidden');
 backdrop.setAttribute('aria-hidden','false');
 document.body.classList.add('modal-open');
 if(studentId){
  setTimeout(()=>{
   const target=$('quickPayAmountDue')?.value?$('quickPayAmountNow'):$('quickPayAmountDue');
   target?.focus();
   target?.select?.();
  },40);
 }else{
  setTimeout(()=>$('quickPayStudent')?.focus(),40);
 }
}

function buildQuickPayReceiptHtml({payment,feeRecord,student,cls}){
 const tpl=typeof loadReportTemplate==='function'?loadReportTemplate():{primaryColor:'#1e3a8a',logoDataUrl:'',address:''};
 const brandColor=tpl.primaryColor||'#1e3a8a';
 const due=Number(feeRecord?.amount_due||0);
 const paid=Number(feeRecord?.amount_paid||0);
 const balance=Math.max(0,due-paid);
 const receiptNo=payment?.id?('RCP-'+String(payment.id).slice(0,8).toUpperCase()):('RCP-'+today().replaceAll('-',''));
 const issuedDate=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
 const logoHtml=tpl.logoDataUrl?'<img src="'+esc(tpl.logoDataUrl)+'" alt="School logo" style="height:52px;width:52px;object-fit:contain;border-radius:6px">':'';
 return '<div class="sf-receipt-sheet" style="border:1.5px solid '+esc(brandColor)+';border-radius:10px;padding:20px;background:#fff;color:#111827">'
  +'<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:2px solid '+esc(brandColor)+';padding-bottom:12px;margin-bottom:14px">'
  +'<div style="display:flex;align-items:center;gap:10px">'+logoHtml+'<div><h2 style="margin:0;color:'+esc(brandColor)+';font-size:18px">'+esc(schoolDisplayName)+'</h2>'+(tpl.address?'<div style="font-size:11.5px;color:#4b5563;margin-top:2px">'+esc(tpl.address)+'</div>':'')+'<div style="font-size:11.5px;font-weight:700;letter-spacing:.06em;margin-top:4px;color:#374151">OFFICIAL FEE PAYMENT RECEIPT</div></div></div>'
  +'<div style="text-align:right;font-size:11.5px;color:#4b5563"><div><strong>Ref:</strong> '+esc(receiptNo)+'</div><div><strong>Issued:</strong> '+esc(issuedDate)+'</div></div>'
  +'</div>'
  +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;font-size:12.5px;margin-bottom:14px;background:#f8fafc;padding:10px 12px;border-radius:8px">'
  +'<div><strong>Student:</strong> '+esc(student?.full_name||'Student record')+'</div>'
  +'<div><strong>Student ID:</strong> '+esc(student?.student_code||'Not assigned')+'</div>'
  +'<div><strong>Class:</strong> '+esc(cls?.name||'Unassigned')+'</div>'
  +'<div><strong>Session &amp; Term:</strong> '+esc((feeRecord?.academic_year||'—')+' · '+(feeRecord?.term||'—'))+'</div>'
  +'</div>'
  +'<div style="border:1px solid #d1d5db;border-radius:8px;padding:12px 14px;margin-bottom:14px">'
  +'<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><span style="font-size:12.5px;color:#4b5563">Amount Received</span><strong style="font-size:21px;color:'+esc(brandColor)+'">'+esc(money(payment?.amount||0))+'</strong></div>'
  +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;color:#374151">'
  +'<div><strong>Date Paid:</strong> '+esc(payment?.paid_at?new Date(payment.paid_at).toLocaleString('en-GB'):new Date().toLocaleString('en-GB'))+'</div>'
  +'<div><strong>Method:</strong> '+esc(String(payment?.payment_method||'other').replaceAll('_',' '))+'</div>'
  +'<div><strong>Payment Ref:</strong> '+esc(payment?.reference||'—')+'</div>'
  +'<div><strong>Status:</strong> Posted</div>'
  +(payment?.note?'<div style="grid-column:1/-1"><strong>Note:</strong> '+esc(payment.note)+'</div>':'')
  +'</div></div>'
  +'<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:14px"><thead><tr style="background:#f3f4f6"><th style="border:1px solid #d1d5db;padding:7px 8px;text-align:left">Term Account Summary</th><th style="border:1px solid #d1d5db;padding:7px 8px;text-align:right">Amount</th></tr></thead><tbody>'
  +'<tr><td style="border:1px solid #d1d5db;padding:7px 8px">Total Term Fee Due</td><td style="border:1px solid #d1d5db;padding:7px 8px;text-align:right">'+esc(money(due))+'</td></tr>'
  +'<tr><td style="border:1px solid #d1d5db;padding:7px 8px">Total Paid to Date</td><td style="border:1px solid #d1d5db;padding:7px 8px;text-align:right;color:#15803d;font-weight:600">'+esc(money(paid))+'</td></tr>'
  +'<tr><td style="border:1px solid #d1d5db;padding:7px 8px;font-weight:700">Outstanding Balance</td><td style="border:1px solid #d1d5db;padding:7px 8px;text-align:right;font-weight:700;color:'+(balance>0?'#b91c1c':'#15803d')+'">'+esc(money(balance))+'</td></tr>'
  +'</tbody></table>'
  +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:22px;font-size:11.5px;color:#4b5563"><div style="border-top:1px solid #9ca3af;padding-top:5px">Bursar / Accounts Officer</div><div style="border-top:1px solid #9ca3af;padding-top:5px">School Stamp &amp; Date</div></div>'
  +'</div>';
}

$('openQuickPayBtn')?.addEventListener('click',()=>openQuickPayModal());
$('closeQuickPayBtn')?.addEventListener('click',closeQuickPayModal);
document.querySelectorAll('[data-quickpay-close]').forEach(btn=>btn.addEventListener('click',closeQuickPayModal));
$('quickPayBackdrop')?.addEventListener('click',e=>{
 if(e.target===$('quickPayBackdrop'))closeQuickPayModal();
});

$('quickPayStudent')?.addEventListener('change',()=>syncQuickPayAccountContext({prefillBalance:true}));
$('quickPayYear')?.addEventListener('change',()=>syncQuickPayAccountContext({prefillBalance:true}));
$('quickPayTerm')?.addEventListener('change',()=>syncQuickPayAccountContext({prefillBalance:true}));
$('quickPayAmountDue')?.addEventListener('input',updateQuickPayLivePreview);
$('quickPayAmountNow')?.addEventListener('input',updateQuickPayLivePreview);

document.querySelectorAll('[data-qp-preset]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const rec=getQuickPayMatchedRecord();
  const due=Number($('quickPayAmountDue')?.value||0);
  const alreadyPaid=Number(rec?.amount_paid||0);
  const calc=computeQuickPayPreview({due,alreadyPaid,payingNow:0});
  const presetKey=btn.dataset.qpPreset||'full';
  const presetAmt=calc.presets[presetKey]||0;
  if($('quickPayAmountNow')&&presetAmt>0){
   $('quickPayAmountNow').value=String(presetAmt);
   updateQuickPayLivePreview();
  }
 });
});

document.querySelectorAll('[data-qp-method]').forEach(btn=>{
 btn.addEventListener('click',()=>setQuickPayMethod(btn.dataset.qpMethod||'bank_transfer'));
});

$('quickPayForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(profile?.role!=='admin'){showQuickPayError('Only a School Administrator can record school fee payments.');return}
 showQuickPayError('');
 const form=e.currentTarget;
 const submitBtn=$('quickPaySubmitBtn');
 const origLabel=submitBtn?.textContent||'Save payment & preview receipt';
 if(submitBtn){submitBtn.disabled=true;submitBtn.textContent='Saving payment…';}
 busy(form,true);
 try{
  const studentId=$('quickPayStudent')?.value||'';
  const year=($('quickPayYear')?.value||'').trim();
  const term=$('quickPayTerm')?.value||'First Term';
  const due=Number($('quickPayAmountDue')?.value||0);
  const amountNow=Number($('quickPayAmountNow')?.value||0);
  const method=$('quickPayMethod')?.value||'bank_transfer';
  const reference=($('quickPayReference')?.value||'').trim()||null;
  const note=($('quickPayNote')?.value||'').trim()||null;

  if(!studentId)throw new Error('Select a student to record a payment.');
  if(!year)throw new Error('Enter the academic year (e.g. 2026/2027).');
  if(!Number.isFinite(due)||due<=0)throw new Error('Enter a valid total fee due above 0.');
  if(!Number.isFinite(amountNow)||amountNow<=0)throw new Error('Enter a valid payment amount received now.');

  const {error}=await db.rpc('schoolflow_save_fee_record',{
   p_student_id:studentId,
   p_academic_year:year,
   p_term:term,
   p_amount_due:due,
   p_amount_paid_now:amountNow,
   p_payment_method:method,
   p_reference:reference,
   p_note:note,
  });
  if(error){
   if(error.code==='42883'||error.code==='PGRST202'||/schoolflow_save_fee_record/i.test(error.message||'')){
    throw new Error('The atomic fee-record database function (schoolflow_save_fee_record) is not yet deployed on this Supabase project.');
   }
   throw error;
  }

  analyticsCentre.invalidate(['fees','finance']);
  await loadFeeRecords();
  if(typeof loadFinanceFees==='function')loadFinanceFees().catch(()=>{});
  loadOverviewAnalytics().catch(()=>{});

  const savedFee=feeRecords.find(r=>
   r.student_id===studentId
   &&String(r.academic_year||'').trim().toLowerCase()===year.toLowerCase()
   &&String(r.term||'').trim().toLowerCase()===term.toLowerCase()
  )||{id:'',student_id:studentId,academic_year:year,term,amount_due:due,amount_paid:amountNow};

  const savedPayment=feePayments.find(p=>p.fee_record_id===savedFee.id&&!isPaymentReversed(p))||{
   id:'REC-'+Date.now().toString(36).toUpperCase(),
   fee_record_id:savedFee.id,
   student_id:studentId,
   amount:amountNow,
   paid_at:new Date().toISOString(),
   payment_method:method,
   reference:reference||'',
   note:note||'',
   status:'posted',
  };

  const student=students.find(s=>s.id===studentId)||{id:studentId,full_name:'Student',student_code:'',class_id:null};
  const cls=student.class_id?classes.find(c=>c.id===student.class_id):null;
  const guardian=guardians.find(g=>g.student_id===studentId&&g.guardian_phone)||guardians.find(g=>g.student_id===studentId)||null;
  const receiptHtml=buildQuickPayReceiptHtml({payment:savedPayment,feeRecord:savedFee,student,cls});
  const remainingBal=Math.max(0,Number(savedFee.amount_due||0)-Number(savedFee.amount_paid||0));

  activeQuickPayReceipt={
   payment:savedPayment,
   feeRecord:savedFee,
   student,
   html:receiptHtml,
   title:(student.full_name||'Student')+' — Official Fee Receipt',
  };

  if($('quickPayTitle'))$('quickPayTitle').textContent='Official payment receipt';
  if($('quickPaySub'))$('quickPaySub').textContent=(student.full_name||'Student')+' · '+(cls?.name||'Class')+' · '+year+' · '+term;
  if($('quickPaySuccessBanner')){
   $('quickPaySuccessBanner').textContent='Recorded '+money(amountNow)+' for '+(student.full_name||'student')+'. Remaining balance: '+money(remainingBal)+'.';
  }
  if($('quickPayReceiptPreview'))$('quickPayReceiptPreview').innerHTML=receiptHtml;

  const waBtn=$('quickPayWhatsappBtn');
  if(waBtn){
   if(guardian?.guardian_phone&&typeof buildWhatsappUrl==='function'){
    const greet=guardian.guardian_name?('Dear '+guardian.guardian_name+',\n'):'Hello,\n';
    const waText=greet+'Official fee payment receipt from '+schoolDisplayName+' for '+student.full_name+(cls?' ('+cls.name+')':'')+' — '+year+' · '+term+'.\n'
     +'Amount Received: '+money(amountNow)+'\n'
     +'Total Paid to Date: '+money(savedFee.amount_paid)+'\n'
     +'Remaining Balance: '+money(remainingBal)+'\n'
     +(reference?'Reference: '+reference+'\n':'')
     +'Thank you.\n— '+schoolDisplayName;
    waBtn.href=buildWhatsappUrl(guardian.guardian_phone,waText);
    waBtn.classList.remove('hidden');
   }else{
    waBtn.classList.add('hidden');
   }
  }

  $('quickPayForm')?.classList.add('hidden');
  $('quickPayReceiptView')?.classList.remove('hidden');
  msg('Payment of '+money(amountNow)+' recorded for '+(student.full_name||'student')+'.','success');
 }catch(err){
  showQuickPayError(err.message||'Could not record payment.');
 }finally{
  busy(form,false);
  if(submitBtn){submitBtn.disabled=false;submitBtn.textContent=origLabel;}
 }
});

$('quickPayDownloadPdfBtn')?.addEventListener('click',()=>{
 if(!activeQuickPayReceipt?.payment)return;
 triggerSinglePaymentReceiptPdf({
  payment:activeQuickPayReceipt.payment,
  feeRecord:activeQuickPayReceipt.feeRecord,
  notify:msg,
 });
});

$('quickPayPrintReceiptBtn')?.addEventListener('click',()=>{
 if(!activeQuickPayReceipt?.html)return;
 printHtmlViaHiddenFrame(activeQuickPayReceipt.title||'Official Fee Receipt',activeQuickPayReceipt.html,'');
});

$('quickPayAnotherBtn')?.addEventListener('click',()=>{
 openQuickPayModal({
  studentId:'',
  year:$('quickPayYear')?.value||'',
  term:$('quickPayTerm')?.value||'',
 });
});

/* =========================================================================
 * Parent Onboarding Helpers (WhatsApp Messages & Guardian Directory CSV)
 * ========================================================================= */
async function copyTextToClipboard(text,successMsg){
 try{
  if(navigator.clipboard?.writeText){
   await navigator.clipboard.writeText(text);
   parentLinkMessage(successMsg,'success');
  }else{
   parentLinkMessage('Clipboard copy is unavailable in this browser.','error');
  }
 }catch(_e){
  parentLinkMessage('Could not copy to clipboard. Check browser clipboard permissions.','error');
 }
}
async function copyParentWhatsappMessage(g){
 const st=students.find(s=>s.id===g.student_id);
 const cl=st?classes.find(c=>c.id===st.class_id):null;
 const parentPortalUrl=new URL('parent.html',window.location.origin).href;
 const hasEmail=Boolean(String(g.guardian_email||'').trim());
 const greeting='Hello '+(g.guardian_name||'Parent/Guardian')+',';
 const studentPart=(st?.full_name||'your child')+(cl?' ('+cl.name+')':'');
 const text=hasEmail
  ?(greeting+'\n\n'+schoolDisplayName+' now uses SchoolFlow for attendance, results, and fee updates for '+studentPart+'.\n\nPlease open the Parent Portal:\n'+parentPortalUrl+'\n\nSign up or sign in using your email address: '+g.guardian_email+' (confirm your email if prompted) to view '+studentPart+'\'s records.\n\nThank you,\n'+schoolDisplayName)
  :(greeting+'\n\n'+schoolDisplayName+' is setting up our Parent Portal on SchoolFlow so you can view attendance, report cards, and fee records for '+studentPart+'.\n\nPlease reply with your active email address so we can send your secure Parent Portal invitation.\n\nThank you,\n'+schoolDisplayName);
 await copyTextToClipboard(text,'WhatsApp onboarding message copied for '+(g.guardian_name||'guardian')+'.');
}
$('copyParentWhatsappGuideBtn')?.addEventListener('click',async()=>{
 const parentPortalUrl=new URL('parent.html',window.location.origin).href;
 const guide='Dear Parents & Guardians,\n\n'+schoolDisplayName+' has launched our Parent Portal on SchoolFlow! You can now check daily attendance, term report cards, and school fee updates online.\n\nHow to join:\n1. Make sure the school office has your active email address.\n2. Open the Parent Portal: '+parentPortalUrl+'\n3. Create an account (or sign in) with that exact email address and verify your inbox.\n\nThank you,\n'+schoolDisplayName+' Administration';
 await copyTextToClipboard(guide,'General Parent Portal WhatsApp guide copied to clipboard.');
});
$('exportGuardiansCsvBtn')?.addEventListener('click',()=>{
 if(!guardians.length){parentLinkMessage('No guardian records available to export.','error');return}
 const studentMap=new Map(students.map(s=>[s.id,s]));
 const classMap=new Map(classes.map(c=>[c.id,c]));
 const rows=guardians.map(g=>{
  const st=studentMap.get(g.student_id);
  const cl=st?classMap.get(st.class_id):null;
  const status=g.guardian_user_id?'Linked':g.guardian_email?'Email saved':'Missing email';
  return [g.guardian_name||'',g.guardian_phone||'',g.guardian_email||'',st?.full_name||'',st?.student_code||'',cl?.name||'',status];
 });
 downloadCsv('schoolflow-guardians-'+slugifyFilename(schoolDisplayName)+'.csv',['Guardian Name','Phone','Email','Student Name','Student ID','Class','Portal Status'],rows);
 parentLinkMessage('Exported '+rows.length+' guardian records to CSV.','success');
});

/* =========================================================================
 * Per-School Report Card Branding & Template Customizer
 * ========================================================================= */
const VALID_RC_LAYOUTS=new Set(['classic','modern','minimal','framed']);
const SAFE_LOGO_DATA_URL_RE=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
function getDefaultReportTemplate(){
 return {
  layout:'classic',
  primaryColor:'#1e3a8a',
  accentColor:'#d97706',
  logoDataUrl:'',
  docTitle:'STUDENT REPORT CARD',
  motto:'',
  address:'',
  nextTermDate:'',
  sigLeft:"Class Teacher's Signature",
  sigRight:"Headteacher / Principal's Signature",
  gradingNote:'Grading scale: A 70%+, B 60%+, C 50%+, D 45%+, E 40%+, F below 40%.',
  showBreakdown:true,
  showClassStats:true,
  showCumulative:true,
  showAffective:true,
  showAttendance:true,
  showRemarks:true,
  showPrincipalBox:true,
  showGradingKey:true
 };
}
function getReportTemplateStorageKey(){
 return 'schoolflow-report-template:'+(profile?.school_id||'default');
}
function sanitizeHexColor(v,fallback){
 const s=String(v||'').trim();
 return /^#[0-9a-fA-F]{6}$/.test(s)?s:fallback;
}
function sanitizeReportTemplate(raw){
 const def=getDefaultReportTemplate();
 const src=raw&&typeof raw==='object'?raw:{};
 const logo=typeof src.logoDataUrl==='string'&&SAFE_LOGO_DATA_URL_RE.test(src.logoDataUrl)&&src.logoDataUrl.length<350000?src.logoDataUrl:'';
 return {
  layout:VALID_RC_LAYOUTS.has(src.layout)?src.layout:def.layout,
  primaryColor:sanitizeHexColor(src.primaryColor,def.primaryColor),
  accentColor:sanitizeHexColor(src.accentColor,def.accentColor),
  logoDataUrl:logo,
  docTitle:String(src.docTitle??def.docTitle).slice(0,80)||def.docTitle,
  motto:String(src.motto??'').slice(0,120),
  address:String(src.address??'').slice(0,180),
  nextTermDate:String(src.nextTermDate??'').slice(0,60),
  sigLeft:String(src.sigLeft??def.sigLeft).slice(0,60)||def.sigLeft,
  sigRight:String(src.sigRight??def.sigRight).slice(0,60)||def.sigRight,
  gradingNote:String(src.gradingNote??def.gradingNote).slice(0,200),
  showBreakdown:src.showBreakdown!==false,
  showClassStats:src.showClassStats!==false,
  showCumulative:src.showCumulative!==false,
  showAffective:src.showAffective!==false,
  showAttendance:src.showAttendance!==false,
  showRemarks:src.showRemarks!==false,
  showPrincipalBox:src.showPrincipalBox!==false,
  showGradingKey:src.showGradingKey!==false
 };
}
let currentReportTemplate=getDefaultReportTemplate();
function loadReportTemplate(){
 try{
  const raw=localStorage.getItem(getReportTemplateStorageKey());
  if(raw){
   currentReportTemplate=sanitizeReportTemplate(JSON.parse(raw));
   return currentReportTemplate;
  }
 }catch(_e){}
 currentReportTemplate=getDefaultReportTemplate();
 return currentReportTemplate;
}
function saveReportTemplate(tpl){
 currentReportTemplate=sanitizeReportTemplate(tpl);
 try{
  localStorage.setItem(getReportTemplateStorageKey(),JSON.stringify(currentReportTemplate));
 }catch(_e){
  reportTemplateStatus('Could not save template to browser storage (storage quota may be full). Try a smaller logo image.','error');
  return false;
 }
 return true;
}
function reportTemplateStatus(t,type=''){
 const el=$('reportTemplateStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Template error':'Report template',key:'rc-template'});
 }
}
function renderRcLogoPreview(dataUrl){
 const box=$('rcLogoPreview'),rem=$('rcRemoveLogoBtn');
 if(!box)return;
 if(dataUrl&&SAFE_LOGO_DATA_URL_RE.test(dataUrl)){
  box.innerHTML='<img src="'+esc(dataUrl)+'" alt="School logo preview">';
  rem?.classList.remove('hidden');
 }else{
  box.innerHTML='<span class="muted">No logo</span>';
  rem?.classList.add('hidden');
 }
}
function syncReportTemplateUi(){
 const tpl=loadReportTemplate();
 if($('rcLayout'))$('rcLayout').value=tpl.layout;
 if($('rcPrimaryColor'))$('rcPrimaryColor').value=tpl.primaryColor;
 if($('rcAccentColor'))$('rcAccentColor').value=tpl.accentColor;
 if($('rcDocTitle'))$('rcDocTitle').value=tpl.docTitle;
 if($('rcMotto'))$('rcMotto').value=tpl.motto;
 if($('rcNextTermDate'))$('rcNextTermDate').value=tpl.nextTermDate;
 if($('rcAddress'))$('rcAddress').value=tpl.address;
 if($('rcGradingNote'))$('rcGradingNote').value=tpl.gradingNote;
 if($('rcSigLeft'))$('rcSigLeft').value=tpl.sigLeft;
 if($('rcSigRight'))$('rcSigRight').value=tpl.sigRight;
 if($('rcShowBreakdown'))$('rcShowBreakdown').checked=tpl.showBreakdown;
 if($('rcShowClassStats'))$('rcShowClassStats').checked=tpl.showClassStats;
 if($('rcShowCumulative'))$('rcShowCumulative').checked=tpl.showCumulative;
 if($('rcShowAffective'))$('rcShowAffective').checked=tpl.showAffective;
 if($('rcShowAttendance'))$('rcShowAttendance').checked=tpl.showAttendance;
 if($('rcShowRemarks'))$('rcShowRemarks').checked=tpl.showRemarks;
 if($('rcShowPrincipalBox'))$('rcShowPrincipalBox').checked=tpl.showPrincipalBox;
 if($('rcShowGradingKey'))$('rcShowGradingKey').checked=tpl.showGradingKey;
 renderRcLogoPreview(tpl.logoDataUrl);
}
function readReportTemplateFromUi(){
 return sanitizeReportTemplate({
  layout:$('rcLayout')?.value,
  primaryColor:$('rcPrimaryColor')?.value,
  accentColor:$('rcAccentColor')?.value,
  logoDataUrl:currentReportTemplate.logoDataUrl||'',
  docTitle:$('rcDocTitle')?.value,
  motto:$('rcMotto')?.value,
  nextTermDate:$('rcNextTermDate')?.value,
  address:$('rcAddress')?.value,
  gradingNote:$('rcGradingNote')?.value,
  sigLeft:$('rcSigLeft')?.value,
  sigRight:$('rcSigRight')?.value,
  showBreakdown:$('rcShowBreakdown')?.checked!==false,
  showClassStats:$('rcShowClassStats')?.checked!==false,
  showCumulative:$('rcShowCumulative')?.checked!==false,
  showAffective:$('rcShowAffective')?.checked!==false,
  showAttendance:$('rcShowAttendance')?.checked!==false,
  showRemarks:$('rcShowRemarks')?.checked!==false,
  showPrincipalBox:$('rcShowPrincipalBox')?.checked!==false,
  showGradingKey:$('rcShowGradingKey')?.checked!==false
 });
}
function formatOrdinal(n){
 const num=Number(n);
 if(!Number.isFinite(num)||num<=0)return '—';
 const mod100=num%100;
 if(mod100>=11&&mod100<=13)return num+'th';
 return num+(['th','st','nd','rd'][num%10]||'th');
}
function getReportCardPrintCss(){
 return '.sf-rc-doc{--rc-primary:#1e3a8a;--rc-accent:#d97706;background:#fff;color:#111827;border-radius:10px;padding:26px;border:1px solid #d1d5db;max-width:860px;margin:0 auto}'
  +'.sf-rc-doc.sf-rc-framed{border:4px double var(--rc-primary);padding:28px;border-radius:4px}'
  +'.sf-rc-doc.sf-rc-minimal{border:1px solid #e5e7eb;box-shadow:none}'
  +'.sf-rc-header{display:flex;align-items:center;gap:16px;padding-bottom:16px;margin-bottom:18px;border-bottom:2.5px solid var(--rc-primary)}'
  +'.sf-rc-classic .sf-rc-header,.sf-rc-framed .sf-rc-header{flex-direction:column;text-align:center}'
  +'.sf-rc-modern .sf-rc-header{background:var(--rc-primary);color:#fff;padding:18px 22px;border-radius:8px;border-bottom:4px solid var(--rc-accent)}'
  +'.sf-rc-modern .sf-rc-header .sf-rc-sub,.sf-rc-modern .sf-rc-header .sf-rc-meta{color:rgba(255,255,255,.88)}'
  +'.sf-rc-logo{height:68px;width:68px;object-fit:contain;border-radius:8px;background:#fff;padding:4px}'
  +'.sf-rc-school{margin:0;font-size:22px;line-height:1.2;color:var(--rc-primary)}'
  +'.sf-rc-modern .sf-rc-school{color:#fff}'
  +'.sf-rc-motto{font-style:italic;font-size:12.5px;margin-top:3px;color:#4b5563}'
  +'.sf-rc-modern .sf-rc-motto{color:rgba(255,255,255,.9)}'
  +'.sf-rc-sub{font-size:12px;color:#4b5563;margin-top:3px}'
  +'.sf-rc-title{display:inline-block;margin-top:8px;padding:4px 12px;border-radius:4px;font-size:12px;font-weight:700;letter-spacing:.08em;background:rgba(0,0,0,.05);color:var(--rc-primary);border:1px solid rgba(0,0,0,.08)}'
  +'.sf-rc-modern .sf-rc-title{background:rgba(255,255,255,.16);color:#fff;border-color:rgba(255,255,255,.28)}'
  +'.sf-rc-info-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 20px;padding:12px 14px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;font-size:13px;margin-bottom:16px}'
  +'.sf-rc-table{width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px}'
  +'.sf-rc-table th{background:var(--rc-primary);color:#fff;padding:8px 9px;text-align:left;font-weight:600;border:1px solid var(--rc-primary)}'
  +'.sf-rc-minimal .sf-rc-table th{background:#f3f4f6;color:#111827;border-color:#d1d5db}'
  +'.sf-rc-table td{border:1px solid #d1d5db;padding:7px 9px}'
  +'.sf-rc-table tbody tr:nth-child(even){background:#f9fafb}'
  +'.sf-rc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px}'
  +'.sf-rc-kpi{border:1px solid #d1d5db;border-top:3px solid var(--rc-accent);border-radius:6px;padding:10px 12px;background:#fff;font-size:12px;color:#4b5563}'
  +'.sf-rc-kpi strong{display:block;font-size:19px;color:#111827;margin-top:3px}'
  +'.sf-rc-box{border:1px solid #d1d5db;border-radius:8px;padding:12px 14px;margin-bottom:14px;font-size:12.5px}'
  +'.sf-rc-box h4{margin:0 0 6px;font-size:13px;color:var(--rc-primary)}'
  +'.sf-rc-principal-grid{display:grid;grid-template-columns:2fr 1fr;gap:14px;margin-top:12px}'
  +'.sf-rc-stamp{border:1.5px dashed #9ca3af;border-radius:6px;min-height:76px;display:flex;align-items:center;justify-content:center;font-size:11.5px;color:#6b7280;text-align:center;padding:8px}'
  +'.sf-rc-sigs{display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:34px;font-size:12px;color:#374151}'
  +'.sf-rc-sig-line{border-top:1px solid #6b7280;padding-top:6px}'
  +'.sf-rc-cum-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-top:6px}'
  +'.sf-rc-cum-cell{background:#f8fafc;border:1px solid #e5e7eb;border-radius:6px;padding:7px 9px;font-size:11.5px;color:#4b5563}'
  +'.sf-rc-cum-cell strong{display:block;font-size:14px;color:#111827;margin-top:2px}'
  +'.sf-rc-domain-table{width:100%;border-collapse:collapse;font-size:11.5px;margin-top:6px}'
  +'.sf-rc-domain-table th,.sf-rc-domain-table td{border:1px solid #d1d5db;padding:5px 8px;text-align:left}'
  +'.sf-rc-domain-table th{background:#f3f4f6;color:#111827;font-weight:600}'
  +'.sf-rc-foot{font-size:11px;color:#6b7280;margin-top:16px;padding-top:10px;border-top:1px solid #e5e7eb}';
}
function buildReportCardHtml(ctx,tpl){
 const {student,className,year,term,rows,schoolName,classStats,attendanceSummary,cumulativeSummary,affective}=ctx;
 const sum=rows.reduce((a,r)=>a+Number(r.percentage||0),0);
 const average=rows.length?sum/rows.length:0;
 const activeScale=normalizeGradingScale(typeof activeGradingScale!=='undefined'?activeGradingScale:DEFAULT_GRADING_SCALE);
 const overall=rows.length?gradeForPercentage(average,activeScale.bands):'—';
 const logoHtml=tpl.logoDataUrl?'<img class="sf-rc-logo" src="'+esc(tpl.logoDataUrl)+'" alt="School crest">':'';
 const headerHtml='<div class="sf-rc-header">'+logoHtml+'<div style="flex:1;min-width:0"><h1 class="sf-rc-school">'+esc(schoolName)+'</h1>'+(tpl.motto?'<div class="sf-rc-motto">'+esc(tpl.motto)+'</div>':'')+(tpl.address?'<div class="sf-rc-sub">'+esc(tpl.address)+'</div>':'')+'<div class="sf-rc-title">'+esc(tpl.docTitle||'STUDENT REPORT CARD')+'</div><div class="sf-rc-sub sf-rc-meta">'+esc(year)+' · '+esc(term)+'</div></div></div>';
 const infoHtml='<div class="sf-rc-info-grid">'
  +'<div><strong>Student Name:</strong> '+esc(student.full_name)+'</div>'
  +'<div><strong>Class:</strong> '+esc(className)+'</div>'
  +'<div><strong>Student ID:</strong> '+esc(student.student_code||'Not assigned')+'</div>'
  +'<div><strong>Subjects Recorded:</strong> '+rows.length+'</div>'
  +(tpl.nextTermDate?'<div style="grid-column:1/-1"><strong>Next Term Begins:</strong> '+esc(tpl.nextTermDate)+'</div>':'')
  +'</div>';
 const tableHead=tpl.showBreakdown
  ?'<tr><th>Subject</th><th>CA</th><th>Exam</th><th>Total</th><th>%</th><th>Grade</th></tr>'
  :'<tr><th>Subject</th><th>Total</th><th>%</th><th>Grade</th></tr>';
 const tableBody=rows.map(r=>tpl.showBreakdown
  ?('<tr><td>'+esc(r.subject)+'</td><td>'+esc(r.ca_score)+'/'+esc(r.ca_max)+'</td><td>'+esc(r.exam_score)+'/'+esc(r.exam_max)+'</td><td>'+esc(r.total_score)+'/'+esc(r.total_max)+'</td><td>'+esc(r.percentage)+'%</td><td><strong>'+esc(r.grade)+'</strong></td></tr>')
  :('<tr><td>'+esc(r.subject)+'</td><td>'+esc(r.total_score)+'/'+esc(r.total_max)+'</td><td>'+esc(r.percentage)+'%</td><td><strong>'+esc(r.grade)+'</strong></td></tr>')
 ).join('');
 const kpiItems=[
  '<div class="sf-rc-kpi">Student Average<strong>'+average.toFixed(1)+'%</strong></div>',
  '<div class="sf-rc-kpi">Overall Grade<strong>'+overall+'</strong></div>'
 ];
 if(tpl.showClassStats&&classStats){
  kpiItems.push('<div class="sf-rc-kpi">Class Average<strong>'+classStats.classAverage.toFixed(1)+'%</strong></div>');
  if(classStats.position){
   kpiItems.push('<div class="sf-rc-kpi">Class Position<strong>'+esc(formatOrdinal(classStats.position))+' of '+classStats.totalStudents+'</strong></div>');
  }
 }
 if(tpl.showAttendance&&attendanceSummary){
  const rate=attendanceSummary.total?Math.round(((attendanceSummary.present+attendanceSummary.late)/attendanceSummary.total)*100):0;
  kpiItems.push('<div class="sf-rc-kpi">Attendance ('+rate+'%)<strong>'+attendanceSummary.present+'P · '+attendanceSummary.late+'L · '+attendanceSummary.absent+'A</strong></div>');
 }
 const showCum=tpl.showCumulative&&cumulativeSummary&&(String(term).toLowerCase().includes('third')||cumulativeSummary.termsCount>1);
 const cumulativeHtml=showCum
  ?('<div class="sf-rc-box"><h4>3-Term Cumulative Annual Summary ('+esc(year)+')</h4><div class="sf-rc-cum-grid">'
   +'<div class="sf-rc-cum-cell">1st Term Avg<strong>'+(cumulativeSummary.term1!==null?cumulativeSummary.term1.toFixed(1)+'%':'—')+'</strong></div>'
   +'<div class="sf-rc-cum-cell">2nd Term Avg<strong>'+(cumulativeSummary.term2!==null?cumulativeSummary.term2.toFixed(1)+'%':'—')+'</strong></div>'
   +'<div class="sf-rc-cum-cell">3rd Term Avg<strong>'+(cumulativeSummary.term3!==null?cumulativeSummary.term3.toFixed(1)+'%':'—')+'</strong></div>'
   +'<div class="sf-rc-cum-cell">Annual Cumulative<strong>'+cumulativeSummary.annualAvg.toFixed(1)+'% ('+esc(cumulativeSummary.annualGrade)+')</strong></div>'
   +(String(term).toLowerCase().includes('third')?'<div class="sf-rc-cum-cell">Promotion Status<strong>'+esc(cumulativeSummary.promotionStatus)+'</strong></div>':'')
   +'</div></div>')
  :'';
 const affectiveHtml=tpl.showAffective&&affective
  ?('<div class="sf-rc-box"><h4>Affective &amp; Psychomotor Domain Ratings (5 = Excellent · 1 = Needs Improvement)</h4><table class="sf-rc-domain-table"><thead><tr><th>Trait / Skill</th><th>Rating</th><th>Trait / Skill</th><th>Rating</th></tr></thead><tbody>'
   +'<tr><td>Punctuality</td><td><strong>'+esc(affective.punctuality||4)+' / 5</strong></td><td>Handwriting</td><td><strong>'+esc(affective.handwriting||4)+' / 5</strong></td></tr>'
   +'<tr><td>Neatness</td><td><strong>'+esc(affective.neatness||4)+' / 5</strong></td><td>Sports &amp; Games</td><td><strong>'+esc(affective.sports||4)+' / 5</strong></td></tr>'
   +'<tr><td>Politeness</td><td><strong>'+esc(affective.politeness||4)+' / 5</strong></td><td>Attentiveness</td><td><strong>'+esc(affective.attentiveness||4)+' / 5</strong></td></tr>'
   +'<tr><td>Honesty</td><td><strong>'+esc(affective.honesty||4)+' / 5</strong></td><td></td><td></td></tr>'
   +'</tbody></table></div>')
  :'';
 const remarksRows=rows.filter(r=>r.remarks);
 const teacherTermRemark=affective?.teacher_comment||'';
 const remarksHtml=tpl.showRemarks&&(remarksRows.length||teacherTermRemark)
  ?('<div class="sf-rc-box"><h4>Teacher Remarks</h4>'+(teacherTermRemark?'<p style="margin:4px 0 8px"><strong>Class Teacher:</strong> '+esc(teacherTermRemark)+'</p>':'')+remarksRows.map(r=>'<p style="margin:4px 0"><strong>'+esc(r.subject)+':</strong> '+esc(r.remarks)+'</p>').join('')+'</div>')
  :'';
 const principalComment=affective?.principal_comment||'';
 const principalHtml=tpl.showPrincipalBox
  ?('<div class="sf-rc-principal-grid"><div class="sf-rc-box" style="margin:0"><h4>Principal / Headteacher Comment</h4>'+(principalComment?'<p style="margin:6px 0 0;line-height:1.45">'+esc(principalComment)+'</p>':'<div style="min-height:46px;border-bottom:1px dotted #9ca3af;margin-bottom:10px"></div><div style="border-bottom:1px dotted #9ca3af"></div>')+'</div><div class="sf-rc-stamp">Official School Stamp</div></div>')
  :'';
 const sigsHtml='<div class="sf-rc-sigs"><div class="sf-rc-sig-line">'+esc(tpl.sigLeft||"Class Teacher's Signature")+'</div><div class="sf-rc-sig-line">'+esc(tpl.sigRight||"Headteacher / Principal's Signature")+'</div></div>';
 const footHtml=tpl.showGradingKey&&tpl.gradingNote?'<p class="sf-rc-foot">'+esc(tpl.gradingNote)+'</p>':'';
 return '<div class="sf-rc-doc sf-rc-'+esc(tpl.layout)+'" style="--rc-primary:'+esc(tpl.primaryColor)+';--rc-accent:'+esc(tpl.accentColor)+'">'
  +headerHtml+infoHtml
  +'<table class="sf-rc-table"><thead>'+tableHead+'</thead><tbody>'+tableBody+'</tbody></table>'
  +'<div class="sf-rc-kpis">'+kpiItems.join('')+'</div>'
  +cumulativeHtml+affectiveHtml+remarksHtml+principalHtml+sigsHtml+footHtml+'</div>';
}
function renderActiveReportCard({scroll=false}={}){
 if(!activeReportCardContext)return;
 const tpl=readReportTemplateFromUi();
 const html=buildReportCardHtml(activeReportCardContext,tpl);
 const styleTag='<style>'+getReportCardPrintCss()+'</style>';
 $('reportCardPreview').innerHTML=styleTag+html;
 $('printReportCard').classList.remove('hidden');
 $('printReportCard').dataset.html=html;
 if(scroll)$('reportCardPreview').scrollIntoView({behavior:'smooth',block:'start'});
}
function resizeLogoToDataUrl(file){
 return new Promise((resolve,reject)=>{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){
   reject(new Error('Please upload a PNG, JPG, or WebP logo image.'));
   return;
  }
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error('Could not read the selected image file.'));
  reader.onload=()=>{
   const img=new Image();
   img.onerror=()=>reject(new Error('The selected file is not a valid image.'));
   img.onload=()=>{
    const maxDim=240;
    const scale=Math.min(1,maxDim/Math.max(img.width||1,img.height||1));
    const w=Math.max(1,Math.round(img.width*scale));
    const h=Math.max(1,Math.round(img.height*scale));
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');
    if(!ctx){reject(new Error('Canvas rendering is unavailable.'));return}
    ctx.drawImage(img,0,0,w,h);
    const dataUrl=canvas.toDataURL('image/png');
    if(!SAFE_LOGO_DATA_URL_RE.test(dataUrl)){reject(new Error('Logo encoding failed.'));return}
    resolve(dataUrl);
   };
   img.src=String(reader.result||'');
  };
  reader.readAsDataURL(file);
 });
}
function schoolBrandStatus(t,type=''){
 const el=$('schoolBrandStatus');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}
function renderSchoolBrandModalPreview(dataUrl){
 const box=$('schoolBrandPreviewBox'),rem=$('schoolBrandRemoveBtn');
 if($('schoolBrandNameLabel'))$('schoolBrandNameLabel').textContent=schoolDisplayName||'SchoolFlow';
 if(!box)return;
 if(dataUrl&&isSafeImageDataUrl(dataUrl,220000)){
  box.innerHTML='<img src="'+esc(dataUrl)+'" alt="School crest preview" referrerpolicy="no-referrer">';
  rem?.classList.remove('hidden');
 }else{
  box.innerHTML='<span class="muted">No crest</span>';
  rem?.classList.add('hidden');
 }
}
async function loadAndApplySchoolBrandLogo(){
 const sid=profile?.school_id;
 if(!sid){
  applySchoolBrandLogo({logoDataUrl:'',defaultName:'SchoolFlow',updateBrandName:true});
  return '';
 }
 const cached=getCachedSchoolLogo(sid)||loadReportTemplate().logoDataUrl||'';
 applySchoolBrandLogo({logoDataUrl:cached,schoolName:schoolDisplayName,defaultName:'SchoolFlow',updateBrandName:Boolean(schoolDisplayName&&schoolDisplayName!=='SchoolFlow')});
 renderSchoolBrandModalPreview(cached);
 const {data}=await db.auth.getSession().catch(()=>({data:null}));
 const token=data?.session?.access_token||'';
 const serverLogo=await fetchSchoolBrandLogo({token,schoolId:sid});
 if(profile?.school_id!==sid)return '';
 const resolved=serverLogo||cached||'';
 applySchoolBrandLogo({logoDataUrl:resolved,schoolName:schoolDisplayName,defaultName:'SchoolFlow',updateBrandName:Boolean(schoolDisplayName&&schoolDisplayName!=='SchoolFlow')});
 renderSchoolBrandModalPreview(resolved);
 if(resolved&&!currentReportTemplate.logoDataUrl){
  currentReportTemplate={...loadReportTemplate(),logoDataUrl:resolved};
  saveReportTemplate(currentReportTemplate);
  renderRcLogoPreview(resolved);
 }
 return resolved;
}
async function applyAndSyncSchoolLogo(dataUrl,{source='report'}={}){
 const clean=isSafeImageDataUrl(dataUrl,220000)?dataUrl:'';
 currentReportTemplate={...readReportTemplateFromUi(),logoDataUrl:clean};
 renderRcLogoPreview(clean);
 renderSchoolBrandModalPreview(clean);
 saveReportTemplate(currentReportTemplate);
 applySchoolBrandLogo({logoDataUrl:clean,schoolName:schoolDisplayName,defaultName:'SchoolFlow',updateBrandName:Boolean(schoolDisplayName&&schoolDisplayName!=='SchoolFlow')});
 renderActiveReportCard();
 const {data}=await db.auth.getSession().catch(()=>({data:null}));
 const token=data?.session?.access_token||'';
 const syncRes=await saveSchoolBrandLogo({token,schoolId:profile?.school_id||'',logoDataUrl:clean});
 const text=clean
  ? (syncRes.persisted?'School crest updated across Staff Portal, Parent Portal, Admissions, Receipts & Report Cards.':'School crest applied across your portals.')
  : 'School crest removed across portals.';
 if(source==='modal'){
  schoolBrandStatus(text,'success');
  showToast(text,{type:'success',title:'School Crest',key:'school-brand'});
 }else{
  reportTemplateStatus(text,'success');
 }
}
function schoolNameSettingsStatus(t,type=''){
 const el=$('schoolNameStatus');
 if(!el)return;
 if(!t){el.textContent='';el.className='message hidden';return}
 el.textContent=t;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}
function updateSchoolNameCharCounter(){
 const input=$('schoolNameInput'),counter=$('schoolNameCharCount');
 if(!input||!counter)return;
 counter.textContent=String(input.value.trim().length)+'/120';
}
function syncOfficialSchoolNameUi(){
 const isAdmin=profile?.role==='admin';
 const currentName=(schoolDisplayName||profile?.schools?.name||'').trim();
 $('schoolNameSettingsSection')?.classList.toggle('hidden',!isAdmin);
 $('schoolBrandNameEditWrap')?.classList.toggle('hidden',!isAdmin);
 if($('schoolBrandNameLabel'))$('schoolBrandNameLabel').textContent=currentName||'SchoolFlow';
 if($('schoolNameInput'))$('schoolNameInput').value=currentName;
 if($('schoolBrandNameInput'))$('schoolBrandNameInput').value=currentName;
 updateSchoolNameCharCounter();
}
function applyOfficialSchoolName(newName){
 const cleanName=String(newName||'').trim();
 if(!cleanName)return;
 schoolDisplayName=cleanName;
 if(profile){
  profile={...profile,schools:{...(profile.schools||{}),name:cleanName}};
 }
 workspaceMemberships=workspaceMemberships.map(m=>m.school_id===profile?.school_id?{...m,school_name:cleanName}:m);
 renderWorkspaceSwitcher();
 const roleLabel=(profile?.role||'staff').replace('_',' ');
 if($('welcomeSub'))$('welcomeSub').textContent=cleanName+' · '+roleLabel;
 const currentLogo=currentReportTemplate?.logoDataUrl||getCachedSchoolLogo(profile?.school_id||'');
 applySchoolBrandLogo({logoDataUrl:currentLogo,schoolName:cleanName,defaultName:'SchoolFlow',updateBrandName:true});
 syncOfficialSchoolNameUi();
 applyStaffProfilePhotoUi();
 if(typeof renderActiveReportCard==='function')renderActiveReportCard();
 if(typeof renderStudentIdCardModal==='function'&&!$('idCardBackdrop')?.classList.contains('hidden'))renderStudentIdCardModal();
 if(typeof renderIdCardCustomizeLivePreview==='function')renderIdCardCustomizeLivePreview();
 if(typeof staffAssistant!=='undefined'&&typeof staffAssistant.refreshPrompts==='function')staffAssistant.refreshPrompts();
}
function extractSavedSchoolNameFromRpc(rpcData){
 if(typeof rpcData==='string'&&rpcData.trim())return rpcData.trim();
 const row=Array.isArray(rpcData)?rpcData[0]:rpcData;
 if(row&&typeof row==='object'){
  const candidate=row.name??row.school_name??row.schoolName??'';
  if(typeof candidate==='string'&&candidate.trim())return candidate.trim();
 }
 return '';
}
function isMissingSchoolNameRpcError(err){
 const code=String(err?.code||'');
 const message=String(err?.message||'');
 return code==='PGRST202'||message.includes('PGRST202')||message.includes('Could not find the function');
}
async function updateSchoolNameViaSupabaseClient(cleanName){
 // Use the exact same initialized `db` Supabase client (staging URL + publishable key + user JWT)
 // that powers the rest of the application. Staging deploys schoolflow_update_school_name(p_school_name).
 const attempts=[
  {p_school_name:cleanName},
  {p_school_id:profile?.school_id,p_name:cleanName},
 ];
 let lastErr=null;
 let missingRpc=false;
 for(const args of attempts){
  const {data,error}=await db.rpc('schoolflow_update_school_name',args);
  if(!error){
   let savedName=extractSavedSchoolNameFromRpc(data);
   if(!savedName&&profile?.school_id){
    const verifyRes=await db.from('schools').select('id,name').eq('id',profile.school_id).maybeSingle();
    if(!verifyRes.error&&verifyRes.data?.name){
     savedName=String(verifyRes.data.name).trim();
    }
   }
   if(savedName){
    return {ok:true,persisted:true,schoolName:savedName};
   }
   return {ok:false,persisted:false,error:'Supabase did not confirm the updated school name. Please try again.'};
  }
  lastErr=error;
  if(isMissingSchoolNameRpcError(error)){
   missingRpc=true;
   continue;
  }
  return {ok:false,persisted:false,error:error.message||'Could not save the school name.'};
 }
 return {ok:false,persisted:false,missingRpc,error:lastErr?.message||'School name update function is not available yet.'};
}
async function handleSaveOfficialSchoolName(rawValue,{source='settings'}={}){
 const setStatus=(text,type='')=>{
  if(source==='modal')schoolBrandStatus(text,type);
  else schoolNameSettingsStatus(text,type);
 };
 if(profile?.role!=='admin'){
  const errMsg='Only authorized school administrators can change the school\'s official name.';
  setStatus(errMsg,'error');
  showToast(errMsg,{type:'error',title:'Permission denied',key:'school-name'});
  return;
 }
 const validation=validateSchoolName(rawValue);
 if(!validation.ok){
  setStatus(validation.error,'error');
  showToast(validation.error,{type:'error',title:'Invalid school name',key:'school-name'});
  return;
 }
 const cleanName=validation.name;
 if(cleanName===(schoolDisplayName||'').trim()){
  syncOfficialSchoolNameUi();
  setStatus('This is already your school\'s saved official name.','success');
  return;
 }
 const btns=[$('saveSchoolNameBtn'),$('schoolBrandSaveNameBtn')].filter(Boolean);
 const prevLabels=btns.map(b=>b.textContent);
 btns.forEach(b=>{b.disabled=true;b.textContent='Saving…';});
 setStatus('Saving school name…');
 try{
  // Primary path: call the RPC via the same initialized `db` Supabase client as the rest of portal.js
  let result=await updateSchoolNameViaSupabaseClient(cleanName);
  // Secondary path: if neither RPC signature exists in DB yet, try the server API route
  if(!result.ok&&result.missingRpc){
   const {data}=await db.auth.getSession().catch(()=>({data:null}));
   const token=data?.session?.access_token||'';
   result=await saveOfficialSchoolNameApi({token,schoolId:profile?.school_id||'',schoolName:cleanName});
  }
  if(!result.ok||!result.persisted||!result.schoolName){
   throw new Error(result.error||'Could not save the school name. Please try again.');
  }
  applyOfficialSchoolName(result.schoolName);
  const successMsg='School name updated to "'+result.schoolName+'" across all portals and documents.';
  schoolNameSettingsStatus(successMsg,'success');
  if(source==='modal')schoolBrandStatus(successMsg,'success');
  showToast(successMsg,{type:'success',title:'School Name Updated',key:'school-name'});
 }catch(err){
  const errMsg=err?.message||'Could not save the school name. Please try again.';
  setStatus(errMsg,'error');
  showToast(errMsg,{type:'error',title:'Could not update school name',key:'school-name'});
 }finally{
  btns.forEach((b,idx)=>{b.disabled=false;b.textContent=prevLabels[idx]||'Save';});
 }
}
function openSchoolBrandModal(){
 closeTopUserMenu();
 schoolBrandStatus('');
 syncOfficialSchoolNameUi();
 const logo=currentReportTemplate.logoDataUrl||getCachedSchoolLogo(profile?.school_id||'');
 renderSchoolBrandModalPreview(logo);
 if($('schoolBrandLogoFile'))$('schoolBrandLogoFile').value='';
 $('schoolBrandBackdrop')?.classList.remove('hidden');
 $('schoolBrandBackdrop')?.setAttribute('aria-hidden','false');
}
function closeSchoolBrandModal(){
 $('schoolBrandBackdrop')?.classList.add('hidden');
 $('schoolBrandBackdrop')?.setAttribute('aria-hidden','true');
}
$('schoolBrandBtn')?.addEventListener('click',openSchoolBrandModal);
$('openSchoolBrandFromSettingsBtn')?.addEventListener('click',openSchoolBrandModal);
$('closeSchoolBrandBtn')?.addEventListener('click',closeSchoolBrandModal);
document.querySelectorAll('[data-school-brand-close]').forEach(el=>el.addEventListener('click',closeSchoolBrandModal));
$('schoolBrandBackdrop')?.addEventListener('click',e=>{if(e.target===$('schoolBrandBackdrop'))closeSchoolBrandModal()});
$('schoolNameInput')?.addEventListener('input',updateSchoolNameCharCounter);
$('schoolNameSettingsForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 await handleSaveOfficialSchoolName($('schoolNameInput')?.value||'',{source:'settings'});
});
$('schoolBrandNameEditWrap')?.addEventListener('submit',async e=>{
 e.preventDefault();
 await handleSaveOfficialSchoolName($('schoolBrandNameInput')?.value||'',{source:'modal'});
});
$('schoolBrandLogoFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file)return;
 try{
  schoolBrandStatus('Resizing and saving school crest…');
  const dataUrl=await compressSchoolLogoToDataUrl(file);
  await applyAndSyncSchoolLogo(dataUrl,{source:'modal'});
 }catch(err){
  schoolBrandStatus(err.message||'Could not process school crest.','error');
 }finally{
  e.target.value='';
 }
});
$('schoolBrandRemoveBtn')?.addEventListener('click',async()=>{
 if($('rcLogoFile'))$('rcLogoFile').value='';
 if($('schoolBrandLogoFile'))$('schoolBrandLogoFile').value='';
 await applyAndSyncSchoolLogo('',{source:'modal'});
});
function staffPhotoSetStatus(text,type=''){
 ['staffPhotoStatus','settingsStaffPhotoStatus'].forEach(id=>{
  const el=$(id);
  if(!el)return;
  if(!text){el.textContent='';el.className='message hidden';return}
  el.textContent=text;
  el.className='message'+(type?' '+type:'');
 });
}
function bindStaffAvatarErrorFallback(container){
 if(!container)return;
 const img=container.querySelector('img.sf-avatar-img');
 if(!img)return;
 img.addEventListener('error',()=>{
  const fallback=getProfileInitials(profile?.full_name||user?.user_metadata?.full_name||'SF','SF');
  container.classList.remove('has-photo');
  container.innerHTML=renderAvatarInnerHtml({photoUrl:'',name:profile?.full_name||'Staff',fallbackInitials:fallback});
  if(staffProfilePhotoPath&&!staffPhotoSignedRefreshTried){
   staffPhotoSignedRefreshTried=true;
   loadMyStaffProfilePhoto({forceRefresh:true}).catch(()=>{});
  }
 },{once:true});
}
function applyStaffProfilePhotoUi(){
 const fullName=profile?.full_name||user?.user_metadata?.full_name||'Staff';
 const roleLabel=(profile?.role||'workspace').replace('_',' ');
 const schoolLabel=schoolDisplayName&&schoolDisplayName!=='SchoolFlow'?schoolDisplayName:'School workspace';
 const initials=getProfileInitials(fullName,'SF');
 const safePhoto=sanitizeDisplayPhotoUrl(staffProfilePhotoUrl);
 const hasPhoto=Boolean(safePhoto);
 const avatarHtml=renderAvatarInnerHtml({photoUrl:safePhoto,name:fullName,fallbackInitials:initials});

 ['topUserAvatar','topUserMenuAvatar','dashboardStaffAvatar','staffTabSelfAvatar','settingsStaffPhotoPreview','staffPhotoModalPreview'].forEach(id=>{
  const el=$(id);
  if(!el)return;
  el.classList.toggle('has-photo',hasPhoto);
  el.innerHTML=avatarHtml;
  if(hasPhoto)bindStaffAvatarErrorFallback(el);
 });

 if($('topUserMenuName'))$('topUserMenuName').textContent=fullName;
 if($('topUserMenuRole'))$('topUserMenuRole').textContent=roleLabel;
 if($('dashboardStaffName'))$('dashboardStaffName').textContent=fullName;
 if($('dashboardStaffRoleMeta'))$('dashboardStaffRoleMeta').textContent=roleLabel.charAt(0).toUpperCase()+roleLabel.slice(1)+' · '+schoolLabel;
 if($('staffTabSelfName'))$('staffTabSelfName').textContent=fullName;
 if($('staffTabSelfMeta'))$('staffTabSelfMeta').textContent=roleLabel.charAt(0).toUpperCase()+roleLabel.slice(1)+' · '+schoolLabel+(user?.email?' · '+user.email:'');
 if($('settingsStaffPhotoHeading'))$('settingsStaffPhotoHeading').textContent=fullName;
 if($('settingsStaffPhotoRole'))$('settingsStaffPhotoRole').textContent=roleLabel.charAt(0).toUpperCase()+roleLabel.slice(1)+' · '+schoolLabel+(user?.email?' · '+user.email:'');
 if($('staffPhotoModalName'))$('staffPhotoModalName').textContent=fullName;
 if($('staffPhotoModalRole'))$('staffPhotoModalRole').textContent=roleLabel.charAt(0).toUpperCase()+roleLabel.slice(1)+' · '+schoolLabel;

 if($('staffPhotoUploadBtn'))$('staffPhotoUploadBtn').textContent=hasPhoto?'Replace Photo':'Upload Photo';
 if($('settingsUploadDirectPhotoBtn'))$('settingsUploadDirectPhotoBtn').textContent=hasPhoto?'Replace Photo':'Upload Photo';
 ['staffPhotoRemoveBtn','staffTabRemovePhotoBtn','settingsRemovePhotoBtn'].forEach(id=>{
  const el=$(id);
  if(el){
   el.classList.toggle('hidden',!hasPhoto);
   el.disabled=staffPhotoBusy;
  }
 });
 ['staffPhotoUploadBtn','settingsUploadDirectPhotoBtn','staffTabEditPhotoBtn','dashboardEditProfilePhotoBtn','settingsEditPhotoBtn'].forEach(id=>{
  const el=$(id);
  if(el)el.disabled=staffPhotoBusy;
 });
 if(staff.length)renderStaff();
}
async function fetchMyStaffPhotoRecord(){
 if(!user?.id)return {objectPath:'',error:null};
 const currentUid=user.id;
 const schoolId=String(profile?.school_id||'').trim();
 try{
  const {data,error}=await db
   .from('staff_profile_photos')
   .select('user_id,school_id,object_path,updated_at')
   .eq('user_id',currentUid)
   .order('updated_at',{ascending:false})
   .limit(5);
  if(error)return {objectPath:'',error};
  const rows=Array.isArray(data)?data:[];
  const preferred=rows.find(r=>schoolId&&r.school_id===schoolId&&isOwnedStaffPhotoPath(currentUid,r.object_path,schoolId))
   ||rows.find(r=>isOwnedStaffPhotoPath(currentUid,r.object_path,r.school_id||schoolId));
  return {objectPath:String(preferred?.object_path||'').trim(),error:null};
 }catch(err){
  return {objectPath:'',error:err};
 }
}
async function saveMyStaffPhotoRecord(objectPath,updatedAt){
 if(!user?.id)return {ok:false,error:new Error('No authenticated user session.')};
 const currentUid=user.id;
 const schoolId=String(profile?.school_id||'').trim()||null;
 try{
  let findQuery=db.from('staff_profile_photos').select('user_id,school_id').eq('user_id',currentUid);
  if(schoolId)findQuery=findQuery.eq('school_id',schoolId);
  const {data:existingRows,error:findError}=await findQuery.limit(1);
  if(findError){
   // Table may be inaccessible or not yet migrated in some environments
   return {ok:false,error:findError};
  }
  const hasExisting=Array.isArray(existingRows)&&existingRows.length>0;
  if(hasExisting){
   let updateQuery=db
    .from('staff_profile_photos')
    .update({object_path:objectPath,school_id:schoolId,updated_at:updatedAt})
    .eq('user_id',currentUid);
   if(schoolId)updateQuery=updateQuery.eq('school_id',schoolId);
   const {error:updateError}=await updateQuery;
   if(updateError)return {ok:false,error:updateError};
   return {ok:true,error:null};
  }
  const {error:insertError}=await db
   .from('staff_profile_photos')
   .insert({user_id:currentUid,school_id:schoolId,object_path:objectPath,updated_at:updatedAt});
  if(insertError){
   // If PK is (user_id) and another school's row already exists for this user, update by user_id
   if(String(insertError.code||'')==='23505'){
    const {error:retryUpdateErr}=await db
     .from('staff_profile_photos')
     .update({object_path:objectPath,school_id:schoolId,updated_at:updatedAt})
     .eq('user_id',currentUid);
    if(!retryUpdateErr)return {ok:true,error:null};
    return {ok:false,error:retryUpdateErr};
   }
   return {ok:false,error:insertError};
  }
  return {ok:true,error:null};
 }catch(err){
  return {ok:false,error:err};
 }
}
async function deleteMyStaffPhotoRecord(){
 if(!user?.id)return {ok:false,error:null};
 const currentUid=user.id;
 const schoolId=String(profile?.school_id||'').trim();
 try{
  let delQuery=db.from('staff_profile_photos').delete().eq('user_id',currentUid);
  if(schoolId)delQuery=delQuery.eq('school_id',schoolId);
  const {error}=await delQuery;
  return {ok:!error,error:error||null};
 }catch(err){
  return {ok:false,error:err};
 }
}
async function createPrivateStaffPhotoSignedUrl(objectPath){
 const schoolId=String(profile?.school_id||'').trim();
 if(!user?.id||!isOwnedStaffPhotoPath(user.id,objectPath,schoolId)){
  return {signedUrl:'',error:new Error('Profile photo path is not owned by the signed-in staff account.')};
 }
 const {data,error}=await db.storage
  .from(STAFF_PROFILE_PHOTO_BUCKET)
  .createSignedUrl(objectPath,STAFF_PHOTO_SIGNED_URL_TTL_SECONDS);
 if(error){
  return {signedUrl:'',error};
 }
 const safe=sanitizeDisplayPhotoUrl(data?.signedUrl||'');
 if(!safe){
  return {signedUrl:'',error:new Error('Supabase Storage returned an empty or invalid signed URL.')};
 }
 return {signedUrl:safe,error:null};
}
async function loadMyStaffProfilePhoto({forceRefresh=false}={}){
 if(!user?.id||!canManageOwnStaffPhoto(profile?.role,user.id,user.id))return '';
 const currentUid=user.id;
 const schoolId=String(profile?.school_id||'').trim();
 const candidates=[];

 // 1. Authoritative database record in public.staff_profile_photos
 const dbRec=await fetchMyStaffPhotoRecord();
 if(dbRec.objectPath&&isOwnedStaffPhotoPath(currentUid,dbRec.objectPath,schoolId)){
  candidates.push(dbRec.objectPath);
 }

 // 2. Secondary auth user_metadata pointer
 const metaPath=String(user.user_metadata?.staff_profile_photo_path||'').trim();
 if(metaPath&&isOwnedStaffPhotoPath(currentUid,metaPath,schoolId)&&!candidates.includes(metaPath)){
  candidates.push(metaPath);
 }

 let resolvedPath='';
 let signedUrl='';
 for(const pathCandidate of candidates){
  const res=await createPrivateStaffPhotoSignedUrl(pathCandidate);
  if(res.signedUrl){
   resolvedPath=pathCandidate;
   signedUrl=res.signedUrl;
   break;
  }
 }

 // 3. Fallback: discover latest owned file inside private bucket folders
 if(!signedUrl){
  const foldersToCheck=[];
  if(schoolId)foldersToCheck.push(`${schoolId}/${currentUid}`);
  foldersToCheck.push(currentUid);
  for(const folder of foldersToCheck){
   const {data:files,error:listError}=await db.storage
    .from(STAFF_PROFILE_PHOTO_BUCKET)
    .list(folder,{limit:10,sortBy:{column:'updated_at',order:'desc'}});
   if(!listError&&Array.isArray(files)){
    const discovered=pickLatestStaffStorageFile(folder,files,currentUid,schoolId);
    if(discovered){
     const res=await createPrivateStaffPhotoSignedUrl(discovered);
     if(res.signedUrl){
      resolvedPath=discovered;
      signedUrl=res.signedUrl;
      break;
     }
    }
   }
  }
 }

 if(user?.id!==currentUid)return '';
 staffProfilePhotoPath=signedUrl?resolvedPath:'';
 staffProfilePhotoUrl=signedUrl||'';
 if(signedUrl&&!forceRefresh)staffPhotoSignedRefreshTried=false;
 applyStaffProfilePhotoUi();
 return staffProfilePhotoUrl;
}
async function uploadMyStaffProfilePhoto(file){
 if(!user?.id||!canManageOwnStaffPhoto(profile?.role,user.id,user.id)){
  const errMsg='You can only manage your own staff profile photo.';
  staffPhotoSetStatus(errMsg,'error');
  showToast(errMsg,{type:'error',title:'Permission Required',key:'staff-photo'});
  return;
 }
 const validation=validateProfilePhotoFile(file,{maxBytes:MAX_PROFILE_PHOTO_BYTES});
 if(!validation.ok){
  staffPhotoSetStatus(validation.error,'error');
  showToast(validation.error,{type:'error',title:'Invalid Profile Photo',key:'staff-photo'});
  return;
 }

 staffPhotoBusy=true;
 applyStaffProfilePhotoUi();
 staffPhotoSetStatus('Preparing and compressing your profile photo…','');
 const previousPath=staffProfilePhotoPath;
 const schoolId=String(profile?.school_id||'').trim();
 let currentStage='auth';
 let activeAttemptPath='';

 try{
  // Stage 1: Confirm active authenticated session and active school workspace before uploading
  const {data:sessionData,error:sessionError}=await db.auth.getSession();
  if(sessionError)throw sessionError;
  const sessionUserId=String(sessionData?.session?.user?.id||'').trim();
  if(!sessionUserId||sessionUserId!==user.id){
   throw new Error('Your sign-in session has expired. Please refresh and sign in again.');
  }
  if(!schoolId){
   throw new Error('Your active school workspace is not loaded yet. Please refresh or select your school and try again.');
  }
  // Best-effort sync of session-scoped active school context before Storage & DB writes
  try{
   await db.rpc('schoolflow_set_active_school',{p_school_id:schoolId});
  }catch(_ctxSyncErr){}

  // Stage 2: Normalize MIME, square-crop, and compress under the 2 MB bucket ceiling
  currentStage='prepare';
  const prepared=await prepareStaffProfilePhotoBlob(file);
  if(!prepared?.bytes?.byteLength||prepared.bytes.byteLength>STAFF_STORAGE_MAX_OBJECT_BYTES){
   throw new Error('Prepared image exceeds the 2 MB storage limit. Please try a smaller photo.');
  }
  if(!ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(prepared.contentType)){
   throw new Error(`Unsupported prepared image MIME type (${prepared.contentType||'unknown'}). Only PNG, JPG, and WebP are accepted.`);
  }

  // Stage 3: Upload raw binary Uint8Array with explicit Content-Type to canonical {schoolId}/{authUid} folder
  currentStage='upload';
  staffPhotoSetStatus('Uploading photo to private storage…','');
  const uniqueTag=String(Date.now());
  const candidates=buildStaffPhotoUploadCandidates(sessionUserId,prepared.ext,{
   schoolId,
   existingPath:previousPath,
   uniqueTag,
  });
  let uploadedPath='';
  let lastUploadError=null;
  let firstCanonicalPath='';
  let firstCanonicalError=null;

  for(const candidate of candidates){
   if(!isOwnedStaffPhotoPath(sessionUserId,candidate.objectPath,schoolId))continue;
   if(!firstCanonicalPath)firstCanonicalPath=candidate.objectPath;
   activeAttemptPath=candidate.objectPath;
   let {error:uploadError}=await db.storage
    .from(STAFF_PROFILE_PHOTO_BUCKET)
    .upload(candidate.objectPath,prepared.bytes,{
     upsert:candidate.upsert,
     contentType:prepared.contentType,
     cacheControl:'3600',
    });

   // If canonical filename returned 409 Duplicate (e.g. stale object collision), remove and re-insert once
   if(uploadError&&isStorageDuplicateError(uploadError)){
    await db.storage.from(STAFF_PROFILE_PHOTO_BUCKET).remove([candidate.objectPath]).catch(()=>{});
    const retryRes=await db.storage
     .from(STAFF_PROFILE_PHOTO_BUCKET)
     .upload(candidate.objectPath,prepared.bytes,{
      upsert:false,
      contentType:prepared.contentType,
      cacheControl:'3600',
     });
    uploadError=retryRes.error||null;
   }

   if(!uploadError){
    uploadedPath=candidate.objectPath;
    lastUploadError=null;
    break;
   }

   if(!firstCanonicalError)firstCanonicalError=uploadError;
   lastUploadError=uploadError;
   console.warn('[SchoolFlow Staff Photo] Upload attempt failed:',{
    bucket:STAFF_PROFILE_PHOTO_BUCKET,
    objectPath:candidate.objectPath,
    schoolId,
    userId:sessionUserId,
    upsert:candidate.upsert,
    contentType:prepared.contentType,
    sizeBytes:prepared.bytes.byteLength,
    status:uploadError?.status||uploadError?.statusCode||null,
    code:uploadError?.code||uploadError?.error||null,
    message:uploadError?.message||String(uploadError),
   });

   // Only try alternative owned candidate when rejected by RLS policy; fail fast on 413/415/401/network
   if(!isStorageRlsOrPolicyError(uploadError)){
    break;
   }
  }

  if(!uploadedPath){
   activeAttemptPath=firstCanonicalPath||activeAttemptPath;
   throw firstCanonicalError||lastUploadError||new Error('No storage path accepted the profile photo upload.');
  }
  activeAttemptPath=uploadedPath;

  // Stage 4: Persist authoritative path in public.staff_profile_photos + auth user_metadata
  currentStage='database';
  staffPhotoSetStatus('Saving profile photo record…','');
  const updatedAt=new Date().toISOString();
  const dbSave=await saveMyStaffPhotoRecord(uploadedPath,updatedAt);
  if(!dbSave.ok&&dbSave.error){
   console.warn('[SchoolFlow Staff Photo] staff_profile_photos table save failed:',{
    code:dbSave.error?.code||null,
    message:dbSave.error?.message||String(dbSave.error),
    details:dbSave.error?.details||null,
    hint:dbSave.error?.hint||null,
    objectPath:uploadedPath,
   });
  }

  let metaSaved=false;
  let metaError=null;
  try{
   const {data:metaRes,error:authMetaErr}=await db.auth.updateUser({
    data:{
     staff_profile_photo_path:uploadedPath,
     staff_profile_photo_updated_at:updatedAt,
    },
   });
   if(authMetaErr){
    metaError=authMetaErr;
   }else{
    metaSaved=true;
    if(metaRes?.user){
     user=metaRes.user;
    }else if(user){
     user={...user,user_metadata:{...(user.user_metadata||{}),staff_profile_photo_path:uploadedPath,staff_profile_photo_updated_at:updatedAt}};
    }
   }
  }catch(e){
   metaError=e;
  }

  if(!dbSave.ok&&!metaSaved){
   throw dbSave.error||metaError||new Error('Could not persist profile photo path to your account.');
  }

  // Stage 5: Generate time-limited private signed URL for immediate display
  currentStage='signed-url';
  staffPhotoSetStatus('Loading private photo preview…','');
  const signedRes=await createPrivateStaffPhotoSignedUrl(uploadedPath);
  const previewFallback=sanitizeDisplayPhotoUrl(prepared.previewDataUrl);
  const displayUrl=signedRes.signedUrl||previewFallback;
  if(!displayUrl){
   throw signedRes.error||new Error('Photo uploaded, but a private signed preview URL could not be created.');
  }

  // Stage 6 (non-fatal): Remove stale older photo files in the user's own canonical & legacy folders
  try{
   const foldersToClean=[];
   if(schoolId)foldersToClean.push(`${schoolId}/${sessionUserId}`);
   foldersToClean.push(sessionUserId);
   const stalePaths=[];
   for(const folder of foldersToClean){
    const {data:existingFiles}=await db.storage.from(STAFF_PROFILE_PHOTO_BUCKET).list(folder,{limit:20});
    for(const f of (Array.isArray(existingFiles)?existingFiles:[])){
     const p=`${folder}/${f?.name||''}`;
     if(p!==uploadedPath&&isOwnedStaffPhotoPath(sessionUserId,p,schoolId)&&!stalePaths.includes(p)){
      stalePaths.push(p);
     }
    }
   }
   if(previousPath&&previousPath!==uploadedPath&&isOwnedStaffPhotoPath(user.id,previousPath,schoolId)&&!stalePaths.includes(previousPath)){
    stalePaths.push(previousPath);
   }
   if(stalePaths.length){
    await db.storage.from(STAFF_PROFILE_PHOTO_BUCKET).remove(stalePaths);
   }
  }catch(_cleanupErr){
   // Non-fatal: new photo is already uploaded and saved
  }

  staffProfilePhotoPath=uploadedPath;
  staffProfilePhotoUrl=displayUrl;
  staffPhotoSignedRefreshTried=false;

  if(signedRes.error){
   const warnMsg='Photo uploaded, but private signed URL returned an error: '+(signedRes.error?.message||'Please refresh to re-verify.');
   console.warn('[SchoolFlow Staff Photo] Signed URL warning after upload:',signedRes.error);
   staffPhotoSetStatus(warnMsg,'error');
   showToast(warnMsg,{type:'warning',title:'Photo Uploaded With Preview Warning',key:'staff-photo'});
  }else{
   const kb=Math.max(1,Math.round(prepared.bytes.byteLength/1024));
   const okMsg=`Profile photo updated (${kb} KB) and applied across your workspace.`;
   staffPhotoSetStatus(okMsg,'success');
   showToast('Your profile photo has been updated.',{type:'success',title:'Profile Photo Updated',key:'staff-photo'});
  }
 }catch(err){
  console.error('[SchoolFlow Staff Photo] Upload failed at stage:',currentStage,{
   bucket:STAFF_PROFILE_PHOTO_BUCKET,
   objectPath:activeAttemptPath,
   supabaseProject:getSupabaseProjectRef(),
   error:err,
  });
  const errMsg=formatProfilePhotoError(currentStage,err,{
   bucket:STAFF_PROFILE_PHOTO_BUCKET,
   objectPath:activeAttemptPath,
  });
  staffPhotoSetStatus(errMsg,'error');
  showToast(errMsg,{type:'error',title:'Profile Photo Upload Error',key:'staff-photo'});
 }finally{
  staffPhotoBusy=false;
  applyStaffProfilePhotoUi();
 }
}
async function removeMyStaffProfilePhoto(){
 if(!user?.id||!canManageOwnStaffPhoto(profile?.role,user.id,user.id)){
  staffPhotoSetStatus('You can only manage your own staff profile photo.','error');
  return;
 }
 staffPhotoBusy=true;
 applyStaffProfilePhotoUi();
 staffPhotoSetStatus('Removing your profile photo…','');
 const schoolId=String(profile?.school_id||'').trim();
 let currentStage='remove';
 try{
  const pathsToRemove=new Set();
  if(staffProfilePhotoPath&&isOwnedStaffPhotoPath(user.id,staffProfilePhotoPath,schoolId)){
   pathsToRemove.add(staffProfilePhotoPath);
  }
  const dbRec=await fetchMyStaffPhotoRecord();
  if(dbRec.objectPath&&isOwnedStaffPhotoPath(user.id,dbRec.objectPath,schoolId)){
   pathsToRemove.add(dbRec.objectPath);
  }
  const metaPath=String(user.user_metadata?.staff_profile_photo_path||'').trim();
  if(metaPath&&isOwnedStaffPhotoPath(user.id,metaPath,schoolId)){
   pathsToRemove.add(metaPath);
  }
  const foldersToCheck=[];
  if(schoolId)foldersToCheck.push(`${schoolId}/${user.id}`);
  foldersToCheck.push(user.id);
  for(const folder of foldersToCheck){
   try{
    const {data:existingFiles}=await db.storage.from(STAFF_PROFILE_PHOTO_BUCKET).list(folder,{limit:20});
    for(const f of (Array.isArray(existingFiles)?existingFiles:[])){
     const p=`${folder}/${f?.name||''}`;
     if(isOwnedStaffPhotoPath(user.id,p,schoolId))pathsToRemove.add(p);
    }
   }catch(_listErr){}
  }

  if(pathsToRemove.size){
   const {error:removeError}=await db.storage
    .from(STAFF_PROFILE_PHOTO_BUCKET)
    .remove([...pathsToRemove]);
   if(removeError)throw removeError;
  }

  currentStage='database';
  const dbDel=await deleteMyStaffPhotoRecord();
  if(!dbDel.ok&&dbDel.error){
   console.warn('[SchoolFlow Staff Photo] staff_profile_photos delete warning:',dbDel.error);
  }

  const updatedAt=new Date().toISOString();
  try{
   const {data:metaRes}=await db.auth.updateUser({
    data:{
     staff_profile_photo_path:null,
     staff_profile_photo_updated_at:updatedAt,
    },
   });
   if(metaRes?.user){
    user=metaRes.user;
   }else if(user){
    user={...user,user_metadata:{...(user.user_metadata||{}),staff_profile_photo_path:null,staff_profile_photo_updated_at:updatedAt}};
   }
  }catch(_metaErr){
   if(user){
    user={...user,user_metadata:{...(user.user_metadata||{}),staff_profile_photo_path:null,staff_profile_photo_updated_at:updatedAt}};
   }
  }

  staffProfilePhotoPath='';
  staffProfilePhotoUrl='';
  staffPhotoSignedRefreshTried=false;
  staffPhotoSetStatus('Profile photo removed. Your initials are now displayed.','success');
  showToast('Your profile photo was removed.',{type:'success',title:'Profile Photo Removed',key:'staff-photo'});
 }catch(err){
  console.error('[SchoolFlow Staff Photo] Remove failed at stage:',currentStage,{error:err});
  const errMsg=formatProfilePhotoError(currentStage,err,{bucket:STAFF_PROFILE_PHOTO_BUCKET});
  staffPhotoSetStatus(errMsg,'error');
  showToast(errMsg,{type:'error',title:'Could Not Remove Photo',key:'staff-photo'});
 }finally{
  staffPhotoBusy=false;
  applyStaffProfilePhotoUi();
 }
}
function openStaffPhotoModal(){
 closeTopUserMenu();
 staffPhotoSetStatus('');
 applyStaffProfilePhotoUi();
 if($('staffPhotoFileInput'))$('staffPhotoFileInput').value='';
 $('staffPhotoBackdrop')?.classList.remove('hidden');
 $('staffPhotoBackdrop')?.setAttribute('aria-hidden','false');
}
function closeStaffPhotoModal(){
 $('staffPhotoBackdrop')?.classList.add('hidden');
 $('staffPhotoBackdrop')?.setAttribute('aria-hidden','true');
 if($('staffPhotoFileInput'))$('staffPhotoFileInput').value='';
}
$('editStaffPhotoMenuBtn')?.addEventListener('click',openStaffPhotoModal);
$('openAccountSettingsMenuBtn')?.addEventListener('click',()=>{closeTopUserMenu();setTab('settings');});
$('dashboardEditProfilePhotoBtn')?.addEventListener('click',openStaffPhotoModal);
$('dashboardOpenAccountSettingsBtn')?.addEventListener('click',()=>setTab('settings'));
$('staffTabEditPhotoBtn')?.addEventListener('click',openStaffPhotoModal);
$('staffTabRemovePhotoBtn')?.addEventListener('click',()=>{removeMyStaffProfilePhoto();});
$('settingsEditPhotoBtn')?.addEventListener('click',openStaffPhotoModal);
$('settingsUploadDirectPhotoBtn')?.addEventListener('click',()=>{$('staffPhotoFileInput')?.click();});
$('settingsRemovePhotoBtn')?.addEventListener('click',()=>{removeMyStaffProfilePhoto();});
$('staffList')?.addEventListener('click',e=>{
 if(e.target.closest('[data-edit-own-staff-photo]')){
  openStaffPhotoModal();
 }
});
$('closeStaffPhotoModalBtn')?.addEventListener('click',closeStaffPhotoModal);
document.querySelectorAll('[data-staff-photo-close]').forEach(el=>el.addEventListener('click',closeStaffPhotoModal));
$('staffPhotoBackdrop')?.addEventListener('click',e=>{if(e.target===$('staffPhotoBackdrop'))closeStaffPhotoModal()});
$('staffPhotoUploadBtn')?.addEventListener('click',()=>{$('staffPhotoFileInput')?.click();});
$('staffPhotoRemoveBtn')?.addEventListener('click',()=>{removeMyStaffProfilePhoto();});
$('staffPhotoFileInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 await uploadMyStaffProfilePhoto(file);
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(!$('staffPhotoBackdrop')?.classList.contains('hidden')){e.preventDefault();closeStaffPhotoModal();}
  else if(!$('expenseReceiptBackdrop')?.classList.contains('hidden')){e.preventDefault();closeExpenseReceiptModal();}
  else if(!$('schoolBrandBackdrop')?.classList.contains('hidden')){e.preventDefault();closeSchoolBrandModal();}
  else if(!$('editClassBackdrop')?.classList.contains('hidden')){e.preventDefault();closeEditClassModal();}
  else if(!$('deleteClassBackdrop')?.classList.contains('hidden')){e.preventDefault();closeDeleteClassModal();}
 }
});
$('rcLogoFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file)return;
 try{
  const dataUrl=await compressSchoolLogoToDataUrl(file);
  await applyAndSyncSchoolLogo(dataUrl,{source:'report'});
 }catch(err){
  reportTemplateStatus(err.message||'Could not process school logo.','error');
 }
});
$('rcRemoveLogoBtn')?.addEventListener('click',async()=>{
 if($('rcLogoFile'))$('rcLogoFile').value='';
 await applyAndSyncSchoolLogo('',{source:'report'});
});
$('rcColorPresets')?.addEventListener('click',e=>{
 const btn=e.target.closest('[data-rc-swatch]');
 if(!btn)return;
 if($('rcPrimaryColor'))$('rcPrimaryColor').value=btn.dataset.rcSwatch;
 renderActiveReportCard();
});
['rcLayout','rcPrimaryColor','rcAccentColor','rcDocTitle','rcMotto','rcNextTermDate','rcAddress','rcGradingNote','rcSigLeft','rcSigRight','rcShowBreakdown','rcShowClassStats','rcShowCumulative','rcShowAffective','rcShowAttendance','rcShowRemarks','rcShowPrincipalBox','rcShowGradingKey'].forEach(id=>{
 $(id)?.addEventListener('change',()=>renderActiveReportCard());
 $(id)?.addEventListener('input',()=>renderActiveReportCard());
});
$('saveReportTemplateBtn')?.addEventListener('click',()=>{
 const tpl=readReportTemplateFromUi();
 if(saveReportTemplate(tpl)){
  renderActiveReportCard();
  reportTemplateStatus('Report card branding & layout saved for '+schoolDisplayName+'.','success');
 }
});
$('exportReportTemplateBtn')?.addEventListener('click',()=>{
 const tpl=readReportTemplateFromUi();
 const blob=new Blob([JSON.stringify(tpl,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download='schoolflow-report-template-'+slugifyFilename(schoolDisplayName)+'.json';
 a.click();
 URL.revokeObjectURL(url);
 reportTemplateStatus('Report card template settings exported as JSON.','success');
});
$('importReportTemplateFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file)return;
 try{
  const parsed=JSON.parse(await file.text());
  const clean=sanitizeReportTemplate(parsed);
  if(saveReportTemplate(clean)){
   syncReportTemplateUi();
   renderActiveReportCard();
   reportTemplateStatus('Imported report card template settings for '+schoolDisplayName+'.','success');
  }
 }catch(_err){
  reportTemplateStatus('Could not import template JSON. Confirm it is a valid SchoolFlow template file.','error');
 }finally{
  e.target.value='';
 }
});
$('resetReportTemplateBtn')?.addEventListener('click',async()=>{
 const confirmedReset=await openConfirmModal({
  title:'Reset report card template?',
  message:'Reset report card branding and layout back to SchoolFlow defaults?',
  confirmLabel:'Reset defaults',
  danger:true
 });
 if(!confirmedReset)return;
 const def=getDefaultReportTemplate();
 saveReportTemplate(def);
 if($('rcLogoFile'))$('rcLogoFile').value='';
 syncReportTemplateUi();
 renderActiveReportCard();
 reportTemplateStatus('Report card template reset to defaults.','success');
});

$('registerStudentSearch')?.addEventListener('input',()=>renderRegister());

let billingState=null;
let selectedBillingPlan='monthly';
let selectedBillingMethod='card';

function billingMsg(text,type=''){
 const el=$('billingMsg');
 if(el){
  if(!text){el.classList.add('hidden');el.textContent='';}
  else{el.textContent=text;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(text&&(type==='success'||type==='error'||type==='warning')){
  showToast(text,{type,title:type==='error'?'Billing notice':'Subscription & Billing',key:'billing-msg'});
 }
}

async function billingApiFetch(path,{method='GET',body=null}={}){
 const {data:{session}}=await db.auth.getSession();
 const token=session?.access_token||'';
 if(!token)throw new Error('Please sign in again to manage billing.');
 const res=await fetch(path,{
  method,
  headers:{
   Authorization:'Bearer '+token,
   ...(body?{'Content-Type':'application/json'}:{})
  },
  ...(body?{body:JSON.stringify(body)}:{})
 });
 const json=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(json?.error||'Billing request failed.');
 return json;
}

function formatNaira(amount){
 return '₦'+Number(amount||0).toLocaleString('en-NG');
}

function selectBillingPlan(planCode){
 selectedBillingPlan=planCode==='annual'?'annual':'monthly';
 const isAnnual=selectedBillingPlan==='annual';
 const amountText=isAnnual?'₦70,000':'₦10,000';
 const planName=isAnnual?'Annual Premium':'Monthly Plan';
 document.querySelectorAll('[data-bill-plan]').forEach(card=>{
  const active=card.dataset.billPlan===selectedBillingPlan;
  card.classList.toggle('is-selected',active);
  card.setAttribute('aria-checked',String(active));
  const btn=card.querySelector('[data-select-plan]');
  if(btn)btn.textContent=active?('Selected: '+(card.dataset.billPlan==='annual'?'Annual Premium':'Monthly')):('Choose '+(card.dataset.billPlan==='annual'?'Annual Premium':'Monthly'));
 });
 if($('billingCheckoutTitle'))$('billingCheckoutTitle').textContent='Pay for '+planName+' ('+amountText+')';
 if($('billingPayCardBtn'))$('billingPayCardBtn').textContent='Pay '+amountText+' with card';
 renderBillingBankDetails();
}

function selectBillingMethod(method){
 selectedBillingMethod=method==='bank_transfer'?'bank_transfer':'card';
 const isTransfer=selectedBillingMethod==='bank_transfer';
 $('billingCardPane')?.classList.toggle('hidden',isTransfer);
 $('billingTransferPane')?.classList.toggle('hidden',!isTransfer);
 $('billMethodCardBtn')?.classList.toggle('is-active',!isTransfer);
 $('billMethodCardBtn')?.setAttribute('aria-selected',String(!isTransfer));
 $('billMethodTransferBtn')?.classList.toggle('is-active',isTransfer);
 $('billMethodTransferBtn')?.setAttribute('aria-selected',String(isTransfer));
}

function renderBillingBankDetails(){
 const box=$('billingBankDetailsBox');
 if(!box)return;
 const bank=billingState?.bankDetails||{bankName:'Pending bank configuration',accountName:'Mento Solutions (SchoolFlow)',accountNumber:'Pending account configuration'};
 const amount=selectedBillingPlan==='annual'?70000:10000;
 const ref=billingState?.suggestedTransferRef||'SFTR-SCHOOL';
 box.innerHTML=''
  +'<div class="sf-bill-bank-field"><span>Bank name</span><strong>'+esc(bank.bankName)+'</strong></div>'
  +'<div class="sf-bill-bank-field"><span>Account name</span><strong>'+esc(bank.accountName)+'</strong></div>'
  +'<div class="sf-bill-bank-field"><span>Account number</span><strong>'+esc(bank.accountNumber)+'</strong></div>'
  +'<div class="sf-bill-bank-field"><span>Amount &amp; reference</span><strong>'+esc(formatNaira(amount)+' · '+ref)+'</strong></div>';
}

function buildBillingSummaryHtml(sub){
 if(!sub)return '';
 const stateLabel=sub.accessState==='active'?'Active':sub.accessState==='trialing'?'14-Day Free Trial':sub.accessState==='grace_period'?'Grace Period':'Access Paused';
 const stateClass=sub.accessState==='active'?' is-active':sub.accessState==='grace_period'?' is-grace':sub.accessState==='locked'?' is-locked':'';
 const expiryDate=sub.planCode==='trial'
  ?(sub.trialEndsAt?sub.trialEndsAt.slice(0,10):'—')
  :(sub.currentPeriodEnd?sub.currentPeriodEnd.slice(0,10):'—');
 const graceText=sub.planCode==='trial'
  ?'0 days (locks after day 14)'
  :(sub.graceDaysTotal+' days after expiry');
 return ''
  +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Current plan</span><span class="sf-bill-summary-val">'+esc(sub.planLabel)+'</span></div>'
  +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Status</span><span class="sf-bill-summary-val'+stateClass+'">'+esc(stateLabel)+'</span></div>'
  +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">'+(sub.planCode==='trial'?'Trial ends':'Period ends')+'</span><span class="sf-bill-summary-val">'+esc(expiryDate)+'</span></div>'
  +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Grace allowance</span><span class="sf-bill-summary-val">'+esc(graceText)+'</span></div>';
}

function renderBillingPaymentHistory(){
 const host=$('billingPaymentHistoryHost');
 if(!host)return;
 const list=billingState?.payments||[];
 const canApprove=Boolean(billingState?.isPlatformOwner);
 if(!list.length){
  host.innerHTML='<p class="muted">No subscription payments submitted yet.</p>';
  return;
 }
 host.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table sf-att-ledger"><thead><tr>'
  +'<th>Date</th><th>Plan</th><th>Method</th><th class="sf-att-num">Amount</th><th>Reference</th><th>Status</th><th>Document</th>'+(canApprove?'<th>Review</th>':'')
  +'</tr></thead><tbody>'
  +list.map((p,idx)=>{
   const dateStr=String(p.transfer_date||p.created_at||'').slice(0,10)||'—';
   const planName=p.plan_code==='annual'?'Annual Premium':'Monthly Plan';
   const methodName=p.payment_method==='card'?'Card (Paystack)':'Bank transfer';
   const stCls=p.status==='verified'?'is-present':p.status==='rejected'?'is-absent':'is-late';
   const stLabel=p.status==='verified'?'Verified':p.status==='rejected'?'Rejected':'Pending verification';
   const docCell=p.status==='rejected'
    ?'<td><span class="muted">—</span></td>'
    :'<td><button type="button" class="secondary btn-sm" data-bill-invoice-idx="'+idx+'">'+(p.status==='verified'?'Receipt PDF':'Invoice PDF')+'</button></td>';
   const reviewCell=canApprove
    ?('<td>'+(p.status==='pending'
     ?('<div class="row-tight" style="gap:6px"><button type="button" class="btn-sm" data-bill-approve="'+esc(p.reference)+'">Approve</button><button type="button" class="secondary btn-sm" data-bill-reject="'+esc(p.reference)+'">Reject</button></div>')
     :'<span class="muted">—</span>')+'</td>')
    :'';
   return '<tr>'
    +'<td style="font-variant-numeric:tabular-nums">'+esc(dateStr)+'</td>'
    +'<td>'+esc(planName)+'</td>'
    +'<td>'+esc(methodName)+(p.payer_name?'<br><small class="muted">'+esc(p.payer_name)+(p.payer_bank?' · '+esc(p.payer_bank):'')+'</small>':'')+'</td>'
    +'<td class="sf-att-num">'+esc(formatNaira(p.amount_ngn))+'</td>'
    +'<td style="font-variant-numeric:tabular-nums"><code>'+esc(p.reference)+'</code></td>'
    +'<td><span class="sf-att-status-text '+stCls+'">'+esc(stLabel)+'</span></td>'
    +docCell
    +reviewCell
    +'</tr>';
  }).join('')
  +'</tbody></table></div>';
}

function renderSubscriptionEnforcement(){
 const sub=billingState?.subscription;
 if(!sub)return;
 const summaryHtml=buildBillingSummaryHtml(sub);
 if($('billingStatusSummary'))$('billingStatusSummary').innerHTML=summaryHtml;
 if($('lockoutStatusStrip'))$('lockoutStatusStrip').innerHTML=summaryHtml;
 const canManage=Boolean(billingState?.canManageBilling);
 const adminControls=$('billingAdminControls');
 const billMsgEl=$('billingMsg');
 const billSummaryEl=$('billingStatusSummary');
 const staffNotice=$('billingStaffNotice');
 const lockoutMount=$('lockoutBillingMount');
 const tabBilling=$('tab-billing');

 if(adminControls&&tabBilling&&lockoutMount){
  if(sub.isLocked&&canManage){
   if(billMsgEl)lockoutMount.appendChild(billMsgEl);
   lockoutMount.appendChild(adminControls);
   adminControls.classList.remove('hidden');
  }else{
   if(billMsgEl&&billSummaryEl&&billSummaryEl.parentElement===tabBilling){
    tabBilling.insertBefore(billMsgEl,billSummaryEl);
   }
   if(staffNotice&&staffNotice.parentElement===tabBilling){
    tabBilling.insertBefore(adminControls,staffNotice);
   }
   adminControls.classList.toggle('hidden',!canManage);
  }
 }
 if(staffNotice)staffNotice.classList.toggle('hidden',canManage);

 const cardNotice=$('billingCardConfigNotice');
 if(cardNotice){
  if(!billingState?.cardCheckoutConfigured){
   cardNotice.textContent='Live card checkout will activate as soon as PAYSTACK_SECRET_KEY is configured on the server. Bank transfer is ready to use right now.';
   cardNotice.className='message';
   cardNotice.classList.remove('hidden');
  }else{
   cardNotice.classList.add('hidden');
  }
 }
 const webhookHint=$('billingWebhookHint');
 const webhookUrlEl=$('billingWebhookUrlText');
 if(webhookHint&&webhookUrlEl){
  const showWebhook=Boolean(billingState?.isPlatformOwner);
  webhookHint.classList.toggle('hidden',!showWebhook);
  if(showWebhook){
   webhookUrlEl.textContent=window.location.origin+(billingState?.webhookPath||'/api/billing/webhook');
  }
 }
 $('sessionDebugBtn')?.classList.toggle('hidden',!(user&&(Boolean(billingState?.isPlatformOwner)||hasDebugQueryFlag())));
 $('platformBillingConsole')?.classList.toggle('hidden',!billingState?.isPlatformOwner);

 const banner=$('subscriptionBanner');
 if(banner){
  const showBanner=!sub.isLocked&&(sub.accessState==='trialing'||sub.accessState==='grace_period');
  banner.classList.toggle('hidden',!showBanner);
  banner.classList.toggle('is-grace',sub.accessState==='grace_period');
  if($('subscriptionBannerTitle'))$('subscriptionBannerTitle').textContent=sub.statusHeadline;
  if($('subscriptionBannerText'))$('subscriptionBannerText').textContent=sub.statusDetail;
  if($('subscriptionBannerBtn')){
   $('subscriptionBannerBtn').textContent=canManage?(sub.accessState==='grace_period'?'Renew now':'Choose plan'):'View plan';
  }
 }

 renderBillingBankDetails();
 renderBillingPaymentHistory();
 if($('transferDate')&&!$('transferDate').value)$('transferDate').value=today();

 if(sub.isLocked){
  if($('lockoutTitle'))$('lockoutTitle').textContent=sub.statusHeadline;
  if($('lockoutDetail'))$('lockoutDetail').textContent=sub.statusDetail;
  $('lockoutAdminHint')?.classList.toggle('hidden',!canManage);
  $('lockoutStaffHint')?.classList.toggle('hidden',canManage);
  show('subscriptionLockoutView');
 }else if(!$('subscriptionLockoutView')?.classList.contains('hidden')){
  show('appView');
 }
}

async function loadBillingStatus({checkReturnRef=false}={}){
 if(!user||!profile?.school_id)return null;
 billingState=await billingApiFetch('/api/billing/status');
 selectBillingPlan(selectedBillingPlan);
 selectBillingMethod(selectedBillingMethod);
 renderSubscriptionEnforcement();
 if(billingState?.isPlatformOwner){
  loadPlatformBillingQueue().catch(()=>{});
 }
 if(checkReturnRef){
  try{
   const url=new URL(window.location.href);
   const ref=url.searchParams.get('billing_ref');
   if(ref&&billingState?.canManageBilling){
    url.searchParams.delete('billing_ref');
    window.history.replaceState({},document.title,url.pathname+url.search+url.hash);
    await verifyCardPaymentReference(ref);
   }
  }catch(_e){}
 }
 return billingState;
}

let platformBillingQueueState=null;

function platformBillingMsg(text,type=''){
 const el=$('platformBillingMsg');
 if(!el)return;
 if(!text){el.className='message hidden';el.textContent='';return}
 el.className='message'+(type?' '+type:'');
 el.textContent=text;
 el.classList.remove('hidden');
}

function renderPlatformBillingConsole(){
 const section=$('platformBillingConsole');
 if(!section)return;
 if(!billingState?.isPlatformOwner){
  section.classList.add('hidden');
  return;
 }
 section.classList.remove('hidden');
 const data=platformBillingQueueState;
 if(!data)return;
 const sum=data.summary||{};
 const kpiHost=$('platformBillingKpiStrip');
 if(kpiHost){
  kpiHost.innerHTML=''
   +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Total schools</span><span class="sf-bill-summary-val">'+esc(sum.totalSchools||0)+'</span></div>'
   +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Active paid</span><span class="sf-bill-summary-val is-ok">'+esc(sum.activePaidCount||0)+'</span></div>'
   +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">In trial / grace</span><span class="sf-bill-summary-val">'+esc((sum.trialingCount||0)+(sum.graceCount||0))+'</span></div>'
   +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Pending transfers</span><span class="sf-bill-summary-val'+((sum.pendingTransfersCount||0)>0?' is-warn':'')+'">'+esc(sum.pendingTransfersCount||0)+'</span></div>'
   +'<div class="sf-bill-summary-cell"><span class="sf-bill-summary-label">Verified revenue</span><span class="sf-bill-summary-val is-ok">'+esc(formatNaira(sum.totalVerifiedRevenueNgn||0))+'</span></div>';
 }

 const pending=Array.isArray(data.pendingTransfers)?data.pendingTransfers:[];
 if($('platformPendingCountLabel')){
  $('platformPendingCountLabel').textContent=pending.length+' pending';
 }
 const pendingHost=$('platformPendingTransfersHost');
 if(pendingHost){
  if(!pending.length){
   pendingHost.innerHTML='<p class="muted" style="margin:0">No pending bank transfers waiting for review across any school.</p>';
  }else{
   pendingHost.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table sf-att-ledger"><thead><tr>'
    +'<th>School</th><th>Date</th><th>Plan</th><th>Sender</th><th class="sf-att-num">Amount</th><th>Reference</th><th>Review</th>'
    +'</tr></thead><tbody>'
    +pending.map(p=>{
     const dateStr=String(p.transfer_date||p.created_at||'').slice(0,10)||'—';
     const planName=p.plan_code==='annual'?'Annual Premium':'Monthly Plan';
     return '<tr>'
      +'<td><strong>'+esc(p.school_name||'School')+'</strong></td>'
      +'<td style="font-variant-numeric:tabular-nums">'+esc(dateStr)+'</td>'
      +'<td>'+esc(planName)+'</td>'
      +'<td>'+esc(p.payer_name||'—')+(p.payer_bank?'<br><small class="muted">'+esc(p.payer_bank)+'</small>':'')+'</td>'
      +'<td class="sf-att-num">'+esc(formatNaira(p.amount_ngn))+'</td>'
      +'<td style="font-variant-numeric:tabular-nums"><code>'+esc(p.reference)+'</code></td>'
      +'<td><div class="row-tight" style="gap:6px"><button type="button" class="btn-sm" data-platform-approve="'+esc(p.reference)+'">Approve</button><button type="button" class="secondary btn-sm" data-platform-reject="'+esc(p.reference)+'">Reject</button></div></td>'
      +'</tr>';
    }).join('')
    +'</tbody></table></div>';
  }
 }

 const filterVal=String($('platformSchoolFilter')?.value||'all');
 const allSchools=Array.isArray(data.schools)?data.schools:[];
 const filteredSchools=filterVal==='all'?allSchools:allSchools.filter(s=>s?.subscription?.accessState===filterVal);
 if($('platformSchoolsCountLabel')){
  $('platformSchoolsCountLabel').textContent=filteredSchools.length+' of '+allSchools.length+' schools';
 }
 const schoolsHost=$('platformSchoolsDirectoryHost');
 if(schoolsHost){
  if(!filteredSchools.length){
   schoolsHost.innerHTML='<p class="muted" style="margin:0">No schools match this status filter.</p>';
  }else{
   schoolsHost.innerHTML='<div class="sf-att-table-wrap"><table class="sf-att-table sf-att-ledger"><thead><tr>'
    +'<th>School</th><th>Plan</th><th>Status</th><th>Ends</th><th>Support action</th>'
    +'</tr></thead><tbody>'
    +filteredSchools.map(item=>{
     const sub=item.subscription||{};
     const stCls=sub.accessState==='active'?'is-present':sub.accessState==='locked'?'is-absent':'is-late';
     const stLabel=sub.accessState==='active'?'Active':sub.accessState==='grace_period'?'Grace period':sub.accessState==='locked'?'Locked':'Free trial';
     const endIso=sub.planCode==='trial'?(sub.trialEndsAt||'').slice(0,10):(sub.currentPeriodEnd||'').slice(0,10);
     const canExtend=sub.planCode==='trial'||sub.accessState==='locked';
     return '<tr>'
      +'<td><strong>'+esc(item.schoolName||'School')+'</strong></td>'
      +'<td>'+esc(sub.planLabel||'Trial')+'</td>'
      +'<td><span class="sf-att-status-text '+stCls+'">'+esc(stLabel)+'</span></td>'
      +'<td style="font-variant-numeric:tabular-nums">'+esc(endIso||'—')+'</td>'
      +'<td>'+(canExtend
       ?'<div class="row-tight" style="gap:6px"><button type="button" class="secondary btn-sm" data-platform-extend-school="'+esc(item.schoolId)+'" data-platform-extend-days="7">+7d trial</button><button type="button" class="secondary btn-sm" data-platform-extend-school="'+esc(item.schoolId)+'" data-platform-extend-days="14">+14d trial</button></div>'
       :'<span class="muted">Active paid</span>')+'</td>'
      +'</tr>';
    }).join('')
    +'</tbody></table></div>';
  }
 }
}

async function loadPlatformBillingQueue(){
 if(!billingState?.isPlatformOwner)return null;
 try{
  platformBillingQueueState=await billingApiFetch('/api/billing/platform-queue');
  platformBillingMsg('');
  renderPlatformBillingConsole();
  return platformBillingQueueState;
 }catch(err){
  platformBillingMsg(err?.message||'Could not load platform billing queue.','error');
  return null;
 }
}

async function verifyCardPaymentReference(reference){
 const clean=String(reference||'').trim();
 if(!clean){billingMsg('Enter a Paystack payment reference to verify.','error');return}
 billingMsg('Verifying card payment with Paystack…');
 try{
  await billingApiFetch('/api/billing/verify',{method:'POST',body:{reference:clean}});
  billingMsg('Payment verified! Your SchoolFlow subscription is now active.','success');
  if($('billingVerifyRefInput'))$('billingVerifyRefInput').value='';
  await loadBillingStatus();
 }catch(err){
  billingMsg(err.message||'Could not verify payment reference.','error');
 }
}

document.querySelectorAll('[data-bill-plan]').forEach(card=>{
 card.addEventListener('click',()=>selectBillingPlan(card.dataset.billPlan));
 card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectBillingPlan(card.dataset.billPlan)}});
});
document.querySelectorAll('[data-bill-method]').forEach(btn=>{
 btn.addEventListener('click',()=>selectBillingMethod(btn.dataset.billMethod));
});
$('subscriptionBannerBtn')?.addEventListener('click',()=>setTab('billing'));
$('billingRefreshBtn')?.addEventListener('click',()=>{loadBillingStatus().then(()=>billingMsg('Subscription status refreshed.','success')).catch(e=>billingMsg(e.message||'Could not refresh billing status.','error'))});
$('lockoutRefreshBtn')?.addEventListener('click',()=>{loadBillingStatus().catch(e=>msg(e.message||'Could not check payment status.','error'))});
$('lockoutSignOutBtn')?.addEventListener('click',()=>$('signOutBtn')?.click());

$('billingPayCardBtn')?.addEventListener('click',async()=>{
 const btn=$('billingPayCardBtn');
 btn.disabled=true;
 billingMsg('Starting secure Paystack card checkout…');
 try{
  const res=await billingApiFetch('/api/billing/checkout',{
   method:'POST',
   body:{planCode:selectedBillingPlan,callbackUrl:window.location.origin+'/portal.html'}
  });
  if(res?.authorizationUrl){
   const parsed=new URL(String(res.authorizationUrl));
   if(parsed.protocol==='https:'&&(parsed.hostname==='paystack.com'||parsed.hostname.endsWith('.paystack.com'))){
    window.location.assign(parsed.href);
   }else{
    throw new Error('Blocked unexpected checkout redirect URL.');
   }
  }
 }catch(err){
  billingMsg(err.message||'Could not start card checkout.','error');
 }finally{
  btn.disabled=false;
 }
});

$('billingVerifyRefBtn')?.addEventListener('click',()=>{
 verifyCardPaymentReference($('billingVerifyRefInput')?.value||'');
});

$('billingTransferForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const btn=$('submitBankTransferBtn');
 btn.disabled=true;
 billingMsg('Submitting bank transfer details…');
 try{
  const res=await billingApiFetch('/api/billing/bank-transfer',{
   method:'POST',
   body:{
    planCode:selectedBillingPlan,
    payerName:$('transferPayerName')?.value||'',
    payerBank:$('transferPayerBank')?.value||'',
    transferReference:$('transferReference')?.value||'',
    transferDate:$('transferDate')?.value||today(),
    notes:$('transferNotes')?.value||''
   }
  });
  billingMsg(res?.message||'Bank transfer submitted for verification.','success');
  $('billingTransferForm')?.reset();
  if($('transferDate'))$('transferDate').value=today();
  await loadBillingStatus();
 }catch(err){
  billingMsg(err.message||'Could not submit bank transfer.','error');
 }finally{
  btn.disabled=false;
 }
});

$('billingPaymentHistoryHost')?.addEventListener('click',async e=>{
 const invoiceBtn=e.target.closest('[data-bill-invoice-idx]');
 if(invoiceBtn){
  const idx=Number(invoiceBtn.dataset.billInvoiceIdx);
  const payment=(billingState?.payments||[])[idx];
  if(!payment)return;
  try{
   const model=buildSubscriptionInvoiceModel(payment,{
    schoolName:school?.name||'SchoolFlow School',
    schoolId:school?.id||'',
    adminEmail:currentUser?.email||'',
    subscription:billingState?.subscription||null,
   });
   downloadSubscriptionInvoicePdf(model);
   showToast((payment.status==='verified'?'Downloaded official receipt ':'Downloaded proforma invoice ')+model.invoiceNumber,'success');
  }catch(err){
   billingMsg(err?.message||'Could not generate PDF subscription document.','error');
  }
  return;
 }
 const approveBtn=e.target.closest('[data-bill-approve]');
 const rejectBtn=e.target.closest('[data-bill-reject]');
 const btn=approveBtn||rejectBtn;
 if(!btn)return;
 const reference=approveBtn?approveBtn.dataset.billApprove:rejectBtn.dataset.billReject;
 const decision=approveBtn?'approve':'reject';
 btn.disabled=true;
 try{
  await billingApiFetch('/api/billing/approve',{method:'POST',body:{reference,decision}});
  billingMsg(decision==='approve'?'Transfer approved and subscription activated.':'Transfer marked as rejected.','success');
  await loadBillingStatus();
 }catch(err){
  billingMsg(err.message||'Could not update transfer status.','error');
 }finally{
  btn.disabled=false;
 }
});

$('platformQueueRefreshBtn')?.addEventListener('click',()=>{
 loadPlatformBillingQueue().then(d=>{if(d)platformBillingMsg('Platform queue refreshed.','success')});
});
$('platformSchoolFilter')?.addEventListener('change',()=>renderPlatformBillingConsole());
$('platformPendingTransfersHost')?.addEventListener('click',async e=>{
 const approveBtn=e.target.closest('[data-platform-approve]');
 const rejectBtn=e.target.closest('[data-platform-reject]');
 const btn=approveBtn||rejectBtn;
 if(!btn)return;
 const reference=approveBtn?approveBtn.dataset.platformApprove:rejectBtn.dataset.platformReject;
 const decision=approveBtn?'approve':'reject';
 btn.disabled=true;
 try{
  await billingApiFetch('/api/billing/approve',{method:'POST',body:{reference,decision}});
  platformBillingMsg(decision==='approve'?'Bank transfer approved and school subscription activated.':'Bank transfer rejected.','success');
  await loadBillingStatus();
 }catch(err){
  platformBillingMsg(err?.message||'Could not review bank transfer.','error');
 }finally{
  btn.disabled=false;
 }
});
$('platformSchoolsDirectoryHost')?.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-platform-extend-school]');
 if(!btn)return;
 const schoolId=btn.dataset.platformExtendSchool;
 const extraDays=Number(btn.dataset.platformExtendDays)||7;
 btn.disabled=true;
 try{
  await billingApiFetch('/api/billing/platform-queue',{method:'POST',body:{action:'extend_trial',schoolId,extraDays}});
  platformBillingMsg('Extended school trial by '+extraDays+' days.','success');
  await loadPlatformBillingQueue();
 }catch(err){
  platformBillingMsg(err?.message||'Could not extend school trial.','error');
 }finally{
  btn.disabled=false;
 }
});

/* =========================================================================
 * Zero-Cost Automations ($0/month):
 *   1. Paystack Webhook URL copy helper
 *   2. Attendance Absent/Late WhatsApp + In-App Parent Alerts + Watchers
 *   3. Bulk Parent Invitations
 *   4. Overdue Fee WhatsApp & In-App Portal Reminders
 *   5. Bulk Results CSV Import + 1-Click Batch Class Report Card Print/PDF
 *   6. End-of-Year Class Promotion & Graduation Tool
 * ========================================================================= */
function normalizeWhatsappPhone(raw){
 const digits=String(raw||'').replace(/\D+/g,'');
 if(!digits)return '';
 if(digits.length===11&&digits.startsWith('0'))return '234'+digits.slice(1);
 if(digits.length===10&&/^[789]/.test(digits))return '234'+digits;
 if(digits.length>=10&&digits.length<=15)return digits;
 return '';
}
function buildWhatsappUrl(phone,text){
 const clean=normalizeWhatsappPhone(phone);
 if(!clean)return '';
 return 'https://wa.me/'+clean+'?text='+encodeURIComponent(String(text||'').trim());
}
async function sendPortalNoticeToParent({studentId,guardianUserId,subject,body}){
 if(!profile?.school_id||!user?.id)throw new Error('Staff session not ready.');
 if(!studentId||!guardianUserId||!body)throw new Error('Missing parent recipient or message.');
 const convType=profile.role==='admin'?'parent_admin':'parent_teacher';
 const {data:convId,error:convErr}=await db.rpc('schoolflow_create_conversation',{
  p_type:convType,
  p_student_id:studentId,
  p_recipient_user_id:guardianUserId,
  p_subject:String(subject||'SchoolFlow Notice').slice(0,120)
 });
 if(convErr)throw convErr;
 if(!convId)throw new Error('Could not open parent conversation.');
 const {error:msgErr}=await db.from('school_messages').insert({
  conversation_id:convId,
  sender_id:user.id,
  client_message_id:crypto.randomUUID(),
  body:String(body).slice(0,1500)
 });
 if(msgErr)throw msgErr;
 analyticsCentre.invalidate(['communication']);
 return convId;
}

$('copyBillingWebhookBtn')?.addEventListener('click',async()=>{
 const txt=$('billingWebhookUrlText')?.textContent?.trim()||'';
 if(!txt)return;
 try{
  await navigator.clipboard.writeText(txt);
  billingMsg('Paystack webhook URL copied. Paste it into Paystack Dashboard → Settings → API Keys & Webhooks.','success');
 }catch(_e){
  billingMsg('Could not copy automatically. Select and copy the URL shown above.','error');
 }
});

/* --- Attendance Alerts & Missing-Register / Chronic-Absence Watchers --- */
let latestAttendanceAlertContext=null;
function buildAttendanceAlertText({studentName,className,date,status,guardianName}){
 const greet=guardianName?('Dear '+guardianName+',\n'):'Hello,\n';
 const verb=status==='absent'?'was marked ABSENT':'arrived LATE';
 return greet+'This is a notice from '+schoolDisplayName+'. '+studentName+' ('+className+') '+verb+' on '+date+'. Please contact the school if you have any questions or updates.\n— '+schoolDisplayName;
}
function renderAttendanceAutomationBar(classId,list){
 const bar=$('attendanceAutomationBar');
 if(!bar)return;
 const date=$('registerDate')?.value||today();
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const flagged=(list||[]).filter(s=>marks[s.id]==='absent'||marks[s.id]==='late');
 if(!classId||!flagged.length){
  latestAttendanceAlertContext=null;
  bar.classList.add('hidden');
  bar.innerHTML='';
  return;
 }
 const guardianByStudent=new Map();
 for(const g of guardians){
  if(!guardianByStudent.has(g.student_id)||(!guardianByStudent.get(g.student_id)?.guardian_phone&&g.guardian_phone)){
   guardianByStudent.set(g.student_id,g);
  }
 }
 latestAttendanceAlertContext={classId,className:clsName,date,flagged};
 const absentN=flagged.filter(s=>marks[s.id]==='absent').length;
 const lateN=flagged.filter(s=>marks[s.id]==='late').length;
 const rowsHtml=flagged.slice(0,12).map(s=>{
  const st=marks[s.id];
  const g=guardianByStudent.get(s.id);
  const msgText=buildAttendanceAlertText({studentName:s.full_name,className:clsName,date,status:st,guardianName:g?.guardian_name||''});
  const waUrl=g?.guardian_phone?buildWhatsappUrl(g.guardian_phone,msgText):'';
  const badgeCls=st==='absent'?'is-absent':'is-late';
  const contactHint=g?(g.guardian_name||'Guardian')+(g.guardian_user_id?' · Parent Portal linked':''):'No guardian loaded';
  return '<div class="sf-auto-row">'
   +'<div style="min-width:0"><strong>'+esc(s.full_name)+'</strong> <span class="sf-att-status-text '+badgeCls+'">'+esc(formatAttStatusLabel(st))+'</span><br><small class="muted">'+esc(contactHint)+'</small></div>'
   +'<div class="row-tight" style="gap:6px;flex-wrap:wrap">'
   +(waUrl?'<a class="sf-wa-link" href="'+esc(waUrl)+'" target="_blank" rel="noopener noreferrer">WhatsApp parent</a>':'')
   +'<button type="button" class="secondary btn-sm" data-copy-att-alert="'+esc(s.id)+'">Copy alert</button>'
   +'</div></div>';
 }).join('');
 const moreNote=flagged.length>12?('<small class="muted">+ '+(flagged.length-12)+' more marked absent/late. Use "Notify linked parents in-app" or "Copy all alerts" above.</small>'):'';
 bar.innerHTML=''
  +'<div class="sf-auto-bar-head">'
  +'<div><div class="sf-auto-bar-title">Automated parent alerts · '+absentN+' absent, '+lateN+' late ('+esc(date)+')</div>'
  +'<div class="sf-auto-bar-sub">Send free in-app Parent Portal alerts or open pre-filled WhatsApp messages with one click.</div></div>'
  +'<div class="row-tight" style="flex-wrap:wrap;gap:8px">'
  +'<button type="button" class="btn-sm" id="notifyAbsentParentsInAppBtn">Notify linked parents in-app</button>'
  +'<button type="button" class="secondary btn-sm" id="copyAllAttAlertsBtn">Copy all alerts</button>'
  +'</div></div>'
  +'<div class="sf-auto-list">'+rowsHtml+moreNote+'</div>';
 bar.classList.remove('hidden');
}

$('attendanceAutomationBar')?.addEventListener('click',async e=>{
 if(!latestAttendanceAlertContext)return;
 const {className,date,flagged}=latestAttendanceAlertContext;
 const copyOne=e.target.closest('[data-copy-att-alert]');
 if(copyOne){
  const s=flagged.find(x=>x.id===copyOne.dataset.copyAttAlert);
  if(!s)return;
  const g=guardians.find(x=>x.student_id===s.id);
  const text=buildAttendanceAlertText({studentName:s.full_name,className,date,status:marks[s.id],guardianName:g?.guardian_name||''});
  try{await navigator.clipboard.writeText(text);msg('Attendance alert copied for '+s.full_name+'.','success')}
  catch(_err){msg('Clipboard unavailable in this browser.','error')}
  return;
 }
 if(e.target.closest('#copyAllAttAlertsBtn')){
  const lines=flagged.map(s=>{
   const g=guardians.find(x=>x.student_id===s.id);
   return buildAttendanceAlertText({studentName:s.full_name,className,date,status:marks[s.id],guardianName:g?.guardian_name||''});
  }).join('\n\n---\n\n');
  try{await navigator.clipboard.writeText(lines);msg('Copied '+flagged.length+' attendance alert messages.','success')}
  catch(_err){msg('Clipboard unavailable in this browser.','error')}
  return;
 }
 const notifyBtn=e.target.closest('#notifyAbsentParentsInAppBtn');
 if(notifyBtn){
  notifyBtn.disabled=true;
  const origText=notifyBtn.textContent;
  notifyBtn.textContent='Checking linked parents…';
  try{
   const studentIds=flagged.map(s=>s.id);
   const {data:linkedRows,error:linkErr}=await db.from('student_guardians').select('student_id,guardian_name,guardian_user_id').eq('school_id',profile.school_id).in('student_id',studentIds).not('guardian_user_id','is',null);
   if(linkErr)throw linkErr;
   const targets=(linkedRows||[]).filter(r=>r.guardian_user_id);
   if(!targets.length){
    msg('None of the absent/late students have a linked Parent Portal account yet. Use the free WhatsApp or Copy alert buttons instead.','info');
    return;
   }
   const confirmedAlerts=await openConfirmModal({
    title:'Send attendance notifications?',
    message:'Send free Parent Portal attendance notifications to '+targets.length+' linked parent'+(targets.length===1?'':'s')+' for '+className+' ('+date+')?',
    confirmLabel:'Send notifications'
   });
   if(!confirmedAlerts)return;
   let sent=0,failed=0;
   for(let i=0;i<targets.length;i++){
    const t=targets[i];
    const st=flagged.find(x=>x.id===t.student_id);
    if(!st)continue;
    notifyBtn.textContent='Sending '+(i+1)+' of '+targets.length+'…';
    try{
     await sendPortalNoticeToParent({
      studentId:st.id,
      guardianUserId:t.guardian_user_id,
      subject:'Attendance Notice · '+st.full_name+' ('+date+')',
      body:buildAttendanceAlertText({studentName:st.full_name,className,date,status:marks[st.id],guardianName:t.guardian_name||''})
     });
     sent++;
    }catch(_e){failed++}
   }
   msg('Sent '+sent+' in-app attendance alert'+(sent===1?'':'s')+' to linked parents'+(failed?' ('+failed+' skipped).':'.'),'success');
  }catch(err){
   msg(err.message||'Could not send in-app attendance alerts.','error');
  }finally{
   notifyBtn.disabled=false;
   notifyBtn.textContent=origText;
  }
 }
});

/* --- Automated Push Notifications for Absent Students --- */
let absentAlertSettings={...DEFAULT_ABSENT_ALERT_SETTINGS};
let absentAlertProviders={pushConfigured:true};
let absentAlertLogs=[];
let absentAlertLoadedSchoolId='';

function renderAbsentAlertLogHtml(logs){
 if(!logs||!logs.length){
  return '<p class="muted" style="margin:0;font-size:13px">No push absence alerts dispatched for this date yet.</p>';
 }
 return logs.slice(0,24).map(item=>{
  const chLabel='Push';
  const statusMap={
   delivered:{label:'Push delivered',cls:'is-ok'},
   no_account:{label:'No parent app',cls:'is-muted'},
   failed:{label:'Failed',cls:'is-err'},
  };
  const stInfo=statusMap[item.status]||{label:item.status||'Logged',cls:'is-muted'};
  const timeTxt=item.createdAt?new Date(item.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
  const recipientLine=[item.guardianName,item.recipient].filter(Boolean).join(' · ');
  return '<div class="sf-att-notify-log-row">'
   +'<div class="sf-att-notify-log-main">'
   +'<div class="sf-att-notify-log-top"><strong>'+esc(item.studentName||'Student')+'</strong><span class="sf-att-notify-log-ch">'+esc(chLabel)+'</span>'
   +(recipientLine?'<span class="sf-att-notify-log-recip">'+esc(recipientLine)+'</span>':'')+'</div>'
   +'<div class="sf-att-notify-log-detail">'+esc(item.detail||'')+'</div>'
   +'</div>'
   +'<div class="sf-att-notify-log-end">'
   +'<span class="sf-att-notify-status '+stInfo.cls+'">'+esc(stInfo.label)+'</span>'
   +(timeTxt?'<span class="sf-att-notify-time">'+esc(timeTxt)+'</span>':'')
   +'</div>'
   +'</div>';
 }).join('');
}

function updateAbsentAlertPreview(){
 const previewEl=$('attAutoNotifyPreview');
 if(!previewEl)return;
 const tpl=$('attAutoNotifyTemplate')?.value||absentAlertSettings.messageTemplate;
 const clsName=classes.find(c=>c.id===$('registerClass')?.value)?.name||'JSS 2A';
 const dateStr=$('registerDate')?.value||today();
 const sample=renderAbsentAlertMessage(tpl,{
  guardianName:'Mrs. Adeyemi',
  studentName:'Tunde Adeyemi',
  className:clsName,
  date:dateStr,
  schoolName:schoolDisplayName||'SchoolFlow',
 });
 previewEl.textContent='Preview: "'+sample+'"';
}

function renderAbsentAlertPanelUi(classId,list){
 const panel=$('attendanceAutoNotifyPanel');
 if(!panel)return;
 const activeClassId=classId||$('registerClass')?.value||'';
 const studentsList=Array.isArray(list)?list:getRegisterStudents(activeClassId);
 const absentCount=studentsList.filter(s=>marks[s.id]==='absent').length;

 const toggleEl=$('attAutoNotifyToggle');
 const pushEl=$('attAutoNotifyPush');
 const triggerEl=$('attAutoNotifyTrigger');
 const tplEl=$('attAutoNotifyTemplate');
 const metaEl=$('attAutoNotifyMeta');
 const sendNowBtn=$('attAutoNotifySendNowBtn');
 const provEl=$('attAutoNotifyProviderInfo');
 const logListEl=$('attAutoNotifyLogList');

 if(toggleEl)toggleEl.checked=Boolean(absentAlertSettings.enabled);
 if(pushEl)pushEl.checked=Boolean(absentAlertSettings.pushEnabled);
 if(triggerEl)triggerEl.value=absentAlertSettings.triggerMode||'on_submit';
 if(tplEl&&document.activeElement!==tplEl){
  tplEl.value=absentAlertSettings.messageTemplate||DEFAULT_ABSENT_ALERT_SETTINGS.messageTemplate;
 }

 panel.classList.toggle('is-active',Boolean(absentAlertSettings.enabled));

 if(metaEl){
  if(absentAlertSettings.enabled){
   const timing=absentAlertSettings.triggerMode==='on_mark'?'immediately when marked Absent':'when register is submitted';
   metaEl.textContent='Active · Sends '+(absentAlertSettings.pushEnabled?'Push notification':'no channel selected')+' '+timing+'.';
  }else{
   metaEl.textContent='Off · Turn on to automatically send push alerts for absent students.';
  }
 }

 if(sendNowBtn){
  sendNowBtn.disabled=!activeClassId||absentCount===0||!absentAlertSettings.pushEnabled;
  sendNowBtn.textContent=absentCount>0
   ?('Send absent alerts now ('+absentCount+')')
   :'Send absent alerts now';
 }

 if(provEl){
  provEl.textContent='Parent Portal & browser push alerts ready';
 }

 if(logListEl){
  const curDate=$('registerDate')?.value||today();
  const dateLogs=absentAlertLogs.filter(l=>l.attendanceDate===curDate);
  logListEl.innerHTML=renderAbsentAlertLogHtml(dateLogs);
 }

 updateAbsentAlertPreview();
}

async function loadAbsentAlertState(){
 if(!profile?.school_id)return;
 if(absentAlertLoadedSchoolId!==profile.school_id){
  absentAlertSettings=loadLocalAbsentAlertSettings(profile.school_id);
  absentAlertLoadedSchoolId=profile.school_id;
  renderAbsentAlertPanelUi();
 }
 const token=await getStaffAccessToken().catch(()=>null);
 if(!token)return;
 const dateStr=$('registerDate')?.value||today();
 try{
  const res=await fetch('/api/attendance/absent-alerts?date='+encodeURIComponent(dateStr),{
   headers:{Authorization:'Bearer '+token,'x-schoolflow-school-id':profile.school_id}
  });
  const json=await res.json().catch(()=>({}));
  if(res.ok&&json?.ok){
   if(json.settings&&json.settings.updatedAt){
    absentAlertSettings=saveLocalAbsentAlertSettings(profile.school_id,json.settings);
   }
   if(json.providers)absentAlertProviders=json.providers;
   if(Array.isArray(json.logs))absentAlertLogs=json.logs;
   renderAbsentAlertPanelUi();
  }
 }catch(_err){
  // Keep local settings cleanly when offline
 }
}

async function persistAbsentAlertSettings(partial){
 const merged=saveLocalAbsentAlertSettings(profile?.school_id,{...absentAlertSettings,...partial});
 absentAlertSettings=merged;
 renderAbsentAlertPanelUi();
 const token=await getStaffAccessToken().catch(()=>null);
 if(!token||!profile?.school_id)return merged;
 try{
  const res=await fetch('/api/attendance/absent-alerts',{
   method:'POST',
   headers:{
    'Content-Type':'application/json',
    Authorization:'Bearer '+token,
    'x-schoolflow-school-id':profile.school_id,
   },
   body:JSON.stringify({action:'save_settings',...merged})
  });
  const json=await res.json().catch(()=>({}));
  if(res.ok&&json?.settings){
   absentAlertSettings=saveLocalAbsentAlertSettings(profile.school_id,json.settings);
   if(json.providers)absentAlertProviders=json.providers;
   renderAbsentAlertPanelUi();
  }
 }catch(_err){
  // Local preference already saved
 }
 return absentAlertSettings;
}

async function dispatchAbsentAlertsForStudents(absentList,{classId,date,forceResend=false,silentEmpty=false}={}){
 const targets=(Array.isArray(absentList)?absentList:[]).filter(s=>s&&s.id);
 if(!targets.length){
  if(!silentEmpty)showToast('No students are marked Absent in this class yet.',{type:'info',title:'No absent students',key:'att-absent-alert'});
  return null;
 }
 if(!absentAlertSettings.pushEnabled){
  if(!silentEmpty)showToast('Enable Push notification channel first.',{type:'warning',title:'Enable channel',key:'att-absent-alert'});
  return null;
 }
 const token=await getStaffAccessToken().catch(()=>null);
 if(!token||!profile?.school_id)return null;
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const dateStr=date||$('registerDate')?.value||today();
 const res=await fetch('/api/attendance/absent-alerts',{
  method:'POST',
  headers:{
   'Content-Type':'application/json',
   Authorization:'Bearer '+token,
   'x-schoolflow-school-id':profile.school_id,
  },
  body:JSON.stringify({
   action:'dispatch',
   attendanceDate:dateStr,
   classId:classId||'',
   className:clsName,
   students:targets.map(s=>({studentId:s.id,studentName:s.full_name||'Student'})),
   channels:{
    push:Boolean(absentAlertSettings.pushEnabled),
   },
   messageTemplate:absentAlertSettings.messageTemplate,
   forceResend:Boolean(forceResend),
  })
 });
 const json=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(json?.error||'Could not dispatch absence alerts.');
 if(json.providers)absentAlertProviders=json.providers;
 if(Array.isArray(json.logs))absentAlertLogs=json.logs;

 // Mirror push alerts into Parent Portal inbox threads when parent accounts are linked
 if(absentAlertSettings.pushEnabled){
  const sentStudentIds=new Set((json.results||[]).filter(r=>r.channel==='push'&&r.status==='delivered').map(r=>r.studentId));
  for(const stu of targets){
   if(!sentStudentIds.has(stu.id))continue;
   const linkedG=guardians.find(g=>g.student_id===stu.id&&g.guardian_user_id);
   if(!linkedG?.guardian_user_id)continue;
   const msgBody=renderAbsentAlertMessage(absentAlertSettings.messageTemplate,{
    guardianName:linkedG.guardian_name||'',
    studentName:stu.full_name||'Student',
    className:clsName,
    date:dateStr,
    schoolName:schoolDisplayName||'SchoolFlow',
   });
   sendPortalNoticeToParent({
    studentId:stu.id,
    guardianUserId:linkedG.guardian_user_id,
    subject:'Absence Alert · '+stu.full_name+' ('+dateStr+')',
    body:msgBody,
   }).catch(()=>{});
  }
 }

 renderAbsentAlertPanelUi(classId);
 const summaryText=buildAbsentAlertDispatchSummary(json.summary||{});
 showToast(summaryText,{type:'success',title:'Parent absence alerts',key:'att-absent-alert'});
 return {...json,summaryText};
}

async function maybeAutoDispatchAbsentAlerts(absentList,{classId,date,trigger='on_submit'}={}){
 if(!absentAlertSettings.enabled)return null;
 if(!absentAlertSettings.pushEnabled)return null;
 if(trigger==='on_mark'&&absentAlertSettings.triggerMode!=='on_mark')return null;
 return await dispatchAbsentAlertsForStudents(absentList,{classId,date,forceResend:false,silentEmpty:true});
}

$('attAutoNotifyToggle')?.addEventListener('change',async e=>{
 const enabled=Boolean(e.target.checked);
 if(enabled&&!absentAlertSettings.pushEnabled){
  await persistAbsentAlertSettings({enabled:true,pushEnabled:true});
 }else{
  await persistAbsentAlertSettings({enabled});
 }
 showToast(
  enabled?'Auto-notify for absent students is now ON.':'Auto-notify for absent students is now OFF.',
  {type:'info',title:'Absence alerts',key:'att-absent-toggle'}
 );
});

$('attAutoNotifyPush')?.addEventListener('change',e=>{
 persistAbsentAlertSettings({pushEnabled:Boolean(e.target.checked)}).catch(()=>{});
});

$('attAutoNotifyTrigger')?.addEventListener('change',e=>{
 persistAbsentAlertSettings({triggerMode:e.target.value==='on_mark'?'on_mark':'on_submit'}).catch(()=>{});
});

$('attAutoNotifyAdvancedToggle')?.addEventListener('click',()=>{
 const drawer=$('attAutoNotifyDrawer');
 const btn=$('attAutoNotifyAdvancedToggle');
 if(!drawer||!btn)return;
 const nextOpen=drawer.classList.contains('hidden');
 drawer.classList.toggle('hidden',!nextOpen);
 btn.setAttribute('aria-expanded',nextOpen?'true':'false');
 if(nextOpen){
  updateAbsentAlertPreview();
  loadAbsentAlertState().catch(()=>{});
 }
});

$('attAutoNotifyTemplate')?.addEventListener('input',updateAbsentAlertPreview);

$('attAutoNotifySaveTplBtn')?.addEventListener('click',async()=>{
 const tpl=String($('attAutoNotifyTemplate')?.value||'').trim();
 await persistAbsentAlertSettings({messageTemplate:tpl});
 showToast('Absence notification template saved.',{type:'success',title:'Template saved',key:'att-absent-tpl'});
});

$('attAutoNotifySendNowBtn')?.addEventListener('click',async()=>{
 const btn=$('attAutoNotifySendNowBtn');
 const classId=$('registerClass')?.value||'';
 const date=$('registerDate')?.value||today();
 const absentList=getRegisterStudents(classId).filter(s=>marks[s.id]==='absent');
 if(!absentList.length){
  showToast('Mark at least one student Absent before sending alerts.',{type:'info',title:'No absent students',key:'att-absent-alert'});
  return;
 }
 const confirmed=await openConfirmModal({
  title:'Send absent-student parent alerts?',
  message:'Send push notifications to parents of '+absentList.length+' absent student'+(absentList.length===1?'':'s')+' on '+date+'?',
  confirmLabel:'Send alerts'
 });
 if(!confirmed)return;
 btn.disabled=true;
 const origText=btn.textContent;
 btn.textContent='Sending…';
 try{
  await dispatchAbsentAlertsForStudents(absentList,{classId,date,forceResend:true});
  const drawer=$('attAutoNotifyDrawer');
  const advBtn=$('attAutoNotifyAdvancedToggle');
  if(drawer?.classList.contains('hidden')){
   drawer.classList.remove('hidden');
   advBtn?.setAttribute('aria-expanded','true');
  }
 }catch(err){
  showToast(err?.message||'Could not send absent student alerts.',{type:'error',title:'Alert dispatch failed',key:'att-absent-alert'});
 }finally{
  btn.disabled=false;
  btn.textContent=origText;
  renderAbsentAlertPanelUi(classId);
 }
});

function renderAttendanceAlertsPanel(){
 const host=$('attendanceAlertsPanel');
 if(!host||!profile)return;
 const todayStr=today();
 const accessibleClasses=profile.role==='teacher'?getTeacherAssignedClasses():classes;
 const classesWithStudents=accessibleClasses.filter(c=>students.some(s=>s.class_id===c.id&&s.active!==false&&(s.admission_status||'admitted')==='admitted'));
 const markedTodayClassIds=new Set(
  attendanceHistorySessions
   .filter(s=>String(s.attendance_date||'').slice(0,10)===todayStr&&(attendanceHistoryCounts.get(s.id)?.total||0)>0)
   .map(s=>s.class_id)
 );
 const missingToday=classesWithStudents.filter(c=>!markedTodayClassIds.has(c.id));

 const cutoffDate=new Date(Date.now()-30*24*60*60*1000).toISOString().slice(0,10);
 const absentCounts=new Map();
 const allowedClassIds=new Set(accessibleClasses.map(c=>c.id));
 for(const sess of attendanceHistorySessions){
  if(!allowedClassIds.has(sess.class_id))continue;
  const d=String(sess.attendance_date||'').slice(0,10);
  if(d<cutoffDate)continue;
  const recMap=attendanceHistoryRecordsBySession.get(sess.id);
  if(!recMap)continue;
  for(const [sid,rec] of recMap.entries()){
   if(rec?.status==='absent'){
    absentCounts.set(sid,(absentCounts.get(sid)||0)+1);
   }
  }
 }
 const chronicStudents=[...absentCounts.entries()]
  .filter(([,count])=>count>=3)
  .map(([sid,count])=>({student:students.find(s=>s.id===sid),count}))
  .filter(x=>x.student&&x.student.active!==false)
  .sort((a,b)=>b.count-a.count);

 if(!missingToday.length&&!chronicStudents.length){
  host.classList.add('hidden');
  host.innerHTML='';
  return;
 }
 const cards=[];
 if(missingToday.length){
  cards.push(
   '<div class="sf-auto-alert-card is-warn">'
   +'<div class="sf-auto-alert-head"><strong>Unmarked registers today ('+esc(todayStr)+')</strong><span class="sf-auto-alert-count">'+missingToday.length+' '+(missingToday.length===1?'class':'classes')+'</span></div>'
   +'<div class="sf-auto-alert-items">'
   +missingToday.slice(0,5).map(c=>'<div class="sf-auto-alert-row"><span>'+esc(c.name)+'</span><button type="button" class="secondary btn-sm" data-alert-open-class="'+esc(c.id)+'" data-alert-open-date="'+esc(todayStr)+'">Open register</button></div>').join('')
   +(missingToday.length>5?'<small class="muted">+ '+(missingToday.length-5)+' more classes unmarked today.</small>':'')
   +'</div></div>'
  );
 }
 if(chronicStudents.length){
  const classMap=new Map(classes.map(c=>[c.id,c.name]));
  cards.push(
   '<div class="sf-auto-alert-card is-danger">'
   +'<div class="sf-auto-alert-head"><strong>Chronic absence watch (last 30 days)</strong><span class="sf-auto-alert-count">'+chronicStudents.length+' '+(chronicStudents.length===1?'student':'students')+'</span></div>'
   +'<div class="sf-auto-alert-items">'
   +chronicStudents.slice(0,5).map(({student:st,count})=>'<div class="sf-auto-alert-row"><span><strong>'+esc(st.full_name)+'</strong> <small class="muted">· '+esc(classMap.get(st.class_id)||'')+' · '+count+' absences</small></span><button type="button" class="secondary btn-sm" data-alert-view-log="'+esc(st.id)+'">View log</button></div>').join('')
   +(chronicStudents.length>5?'<small class="muted">+ '+(chronicStudents.length-5)+' more students with 3+ absences.</small>':'')
   +'</div></div>'
  );
 }
 host.innerHTML=cards.join('');
 host.classList.remove('hidden');
}

$('attendanceAlertsPanel')?.addEventListener('click',e=>{
 const openBtn=e.target.closest('[data-alert-open-class]');
 if(openBtn&&typeof openRegisterForClassAndDate==='function'){
  openRegisterForClassAndDate(openBtn.dataset.alertOpenClass||'',openBtn.dataset.alertOpenDate||today());
  return;
 }
 const logBtn=e.target.closest('[data-alert-view-log]');
 if(logBtn&&typeof openStudentHistoricalLog==='function'){
  openStudentHistoricalLog(logBtn.dataset.alertViewLog||'');
 }
});

/* --- 1-Click Bulk Parent Invitations --- */
$('bulkInviteParentsBtn')?.addEventListener('click',async()=>{
 if(profile?.role!=='admin'){parentLinkMessage('Only the school administrator can send bulk parent invitations.','error');return}
 const ready=guardians.filter(g=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(g.guardian_email||'').trim())&&!g.guardian_user_id);
 if(!ready.length){parentLinkMessage('All guardians with saved emails are already linked.','info');return}
 const uniqueByEmail=new Map();
 for(const g of ready){
  const em=String(g.guardian_email||'').trim().toLowerCase();
  if(!uniqueByEmail.has(em))uniqueByEmail.set(em,g);
 }
 const queue=[...uniqueByEmail.entries()];
 const confirmedBulkInvite=await openConfirmModal({
  title:'Send Parent Portal invitations?',
  message:'Send Parent Portal invitation emails to '+queue.length+' unique guardian email'+(queue.length===1?'':'s')+'? Parents with multiple children receive one combined invite.',
  confirmLabel:'Send invitations'
 });
 if(!confirmedBulkInvite)return;
 const btn=$('bulkInviteParentsBtn');
 btn.disabled=true;
 const orig=btn.textContent;
 let sent=0,failed=0;
 try{
  for(let i=0;i<queue.length;i++){
   const [email,g]=queue[i];
   btn.textContent='Inviting '+(i+1)+' of '+queue.length+'…';
   try{
    const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body:{email,role:'parent',student_id:g.student_id}});
    if(emailError)throw emailError;
    if(emailData?.error)throw new Error(emailData.error);
    sent++;
   }catch(_err){failed++}
  }
  await loadParentLinks();
  loadInvitations().catch(()=>{});
  parentLinkMessage('Bulk invite complete: sent '+sent+' invitation'+(sent===1?'':'s')+(failed?' ('+failed+' could not be delivered).':'.'),sent>0?'success':'error');
 }catch(err){
  parentLinkMessage(err.message||'Bulk parent invitation stopped unexpectedly.','error');
 }finally{
  btn.disabled=false;
  btn.textContent=orig;
 }
});

/* --- Zero-Cost Overdue Fee Reminders (WhatsApp + In-App Portal Messages) --- */
let latestOverdueFeeRows=[];
function buildFeeReminderText({studentName,className,guardianName,year,term,due,paid,balance}){
 const greet=guardianName?('Dear '+guardianName+',\n'):'Hello,\n';
 return greet+'Friendly school fees reminder from '+schoolDisplayName+' for '+studentName+' ('+className+') — '+year+' · '+term+'.\nTotal Due: '+money(due)+'\nPaid: '+money(paid)+'\nOutstanding Balance: '+money(balance)+'\nPlease contact the school bursar or reply in the SchoolFlow Parent Portal once payment is made. Thank you.\n— '+schoolDisplayName;
}
function buildFeeReminderWhatsappUrl({student,className,guardian,year,term,due,paid,balance}){
 if(!guardian?.guardian_phone)return '';
 const text=buildFeeReminderText({studentName:student.full_name,className,guardianName:guardian.guardian_name||'',year,term,due,paid,balance});
 return buildWhatsappUrl(guardian.guardian_phone,text);
}
function renderFeeReminderBar(filteredRows,classById,guardianByStudent){
 const bar=$('feeReminderBar');
 if(!bar)return;
 const overdue=(filteredRows||[]).filter(x=>x.record&&x.balance>0).map(x=>{
  const clsName=classById.get(x.student.class_id)?.name||'Class';
  const g=guardianByStudent.get(x.student.id)||null;
  return {...x,className:clsName,guardian:g};
 });
 latestOverdueFeeRows=overdue;
 if(!overdue.length){
  bar.classList.add('hidden');
  bar.innerHTML='';
  return;
 }
 const totalBal=overdue.reduce((sum,x)=>sum+x.balance,0);
 const linkedCount=overdue.filter(x=>Boolean(x.guardian?.guardian_user_id)).length;
 bar.innerHTML=''
  +'<div class="sf-auto-bar-head">'
  +'<div><div class="sf-auto-bar-title">Automated fee reminders · '+overdue.length+' '+(overdue.length===1?'student':'students')+' owing '+esc(money(totalBal))+'</div>'
  +'<div class="sf-auto-bar-sub">'+linkedCount+' with linked Parent Portal accounts · Use WhatsApp links on any row below or send free in-app portal reminders in one click.</div></div>'
  +'<div class="row-tight" style="flex-wrap:wrap;gap:8px">'
  +(linkedCount?'<button type="button" class="btn-sm" id="sendBulkFeePortalRemindersBtn">Send portal reminders ('+linkedCount+')</button>':'')
  +'<button type="button" class="secondary btn-sm" id="copyOverdueFeeListBtn">Copy overdue list</button>'
  +'</div></div>';
 bar.classList.remove('hidden');
}

$('feeReminderBar')?.addEventListener('click',async e=>{
 if(!latestOverdueFeeRows.length)return;
 if(e.target.closest('#copyOverdueFeeListBtn')){
  const lines=latestOverdueFeeRows.map(x=>buildFeeReminderText({
   studentName:x.student.full_name,
   className:x.className,
   guardianName:x.guardian?.guardian_name||'',
   year:x.record.academic_year||'',
   term:x.record.term||'',
   due:x.due,
   paid:x.paid,
   balance:x.balance
  })).join('\n\n---\n\n');
  try{await navigator.clipboard.writeText(lines);msg('Copied '+latestOverdueFeeRows.length+' overdue fee reminder messages.','success')}
  catch(_err){msg('Clipboard unavailable in this browser.','error')}
  return;
 }
 const sendBtn=e.target.closest('#sendBulkFeePortalRemindersBtn');
 if(sendBtn){
  if(profile?.role!=='admin'){msg('Only the school administrator can send bulk fee reminders.','error');return}
  const linked=latestOverdueFeeRows.filter(x=>x.guardian?.guardian_user_id);
  if(!linked.length){msg('No overdue students currently have a linked Parent Portal account.','info');return}
  if(!confirm('Send free Parent Portal fee reminders to '+linked.length+' linked parent'+(linked.length===1?'':'s')+'?'))return;
  sendBtn.disabled=true;
  const orig=sendBtn.textContent;
  let sent=0,failed=0;
  try{
   for(let i=0;i<linked.length;i++){
    const x=linked[i];
    sendBtn.textContent='Sending '+(i+1)+' of '+linked.length+'…';
    try{
     await sendPortalNoticeToParent({
      studentId:x.student.id,
      guardianUserId:x.guardian.guardian_user_id,
      subject:'School Fees Reminder · '+x.student.full_name+' ('+(x.record.term||'Term')+')',
      body:buildFeeReminderText({
       studentName:x.student.full_name,
       className:x.className,
       guardianName:x.guardian?.guardian_name||'',
       year:x.record.academic_year||'',
       term:x.record.term||'',
       due:x.due,
       paid:x.paid,
       balance:x.balance
      })
     });
     sent++;
    }catch(_err){failed++}
   }
   msg('Sent '+sent+' free Parent Portal fee reminder'+(sent===1?'':'s')+(failed?' ('+failed+' failed).':'.'),sent>0?'success':'error');
  }finally{
   sendBtn.disabled=false;
   sendBtn.textContent=orig;
  }
 }
});

/* --- Bulk Results CSV Import & 1-Click Batch Class Report Card Print/PDF --- */
let parsedResultsCsvRows=[];
function resultsCsvStatus(t,type=''){
 const el=$('resultsCsvStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Results import failed':'Results import',key:'results-csv'});
 }
}
$('downloadResultsCsvTemplate')?.addEventListener('click',()=>{
 const classId=$('resultClass')?.value||'';
 if(!classId){resultsCsvStatus('Select a class at the top of Results first so we can pre-fill your student roster.','error');return}
 const clsName=classes.find(c=>c.id===classId)?.name||'Class';
 const subject=($('bulkResultSubject')?.value||$('resultSubject')?.value||'').trim()||'Mathematics';
 const caMax=Number($('bulkResultCaMax')?.value||20)||20;
 const examMax=Number($('bulkResultExamMax')?.value||80)||80;
 const roster=students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>a.full_name.localeCompare(b.full_name));
 if(!roster.length){resultsCsvStatus('No active students found in '+clsName+'.','error');return}
 const rows=roster.map(s=>[s.student_code||'',s.full_name,subject,'',caMax,'',examMax,'']);
 downloadCsv('scores-template-'+slugifyFilename(clsName+'-'+subject)+'.csv',['student_code','full_name','subject','ca_score','ca_max','exam_score','exam_max','remarks'],rows);
 resultsCsvStatus('Downloaded pre-filled CSV for '+roster.length+' students in '+clsName+'. Fill in ca_score, exam_score, and remarks, then upload below.','success');
});

function validateResultsCsvInput(){
 const classId=$('resultClass')?.value||'';
 const year=($('resultYear')?.value||'').trim();
 const term=$('resultTerm')?.value||'First Term';
 if(!classId||!year){
  parsedResultsCsvRows=[];
  if($('runResultsCsvImport'))$('runResultsCsvImport').disabled=true;
  resultsCsvStatus('Select a class and academic year at the top of the Results page first.','error');
  return;
 }
 const raw=$('resultsCsvPaste')?.value||'';
 const parsed=parseCsvText(raw);
 if(parsed.length<2){
  parsedResultsCsvRows=[];
  if($('runResultsCsvImport'))$('runResultsCsvImport').disabled=true;
  if($('resultsCsvPreview')){$('resultsCsvPreview').innerHTML='';$('resultsCsvPreview').classList.add('hidden')}
  resultsCsvStatus('Upload or paste a CSV with a header row and at least one student score row.','error');
  return;
 }
 const headers=parsed[0].map(normalizeCsvHeader);
 const colIdx=(...aliases)=>{for(const a of aliases){const i=headers.indexOf(a);if(i>=0)return i}return -1};
 const iCode=colIdx('student_code','student_id','admission_number','code');
 const iName=colIdx('full_name','student_name','name');
 const iSubject=colIdx('subject','subject_name');
 const iCa=colIdx('ca_score','ca');
 const iCaMax=colIdx('ca_max');
 const iExam=colIdx('exam_score','exam');
 const iExamMax=colIdx('exam_max');
 const iRemarks=colIdx('remarks','remark','teacher_remark');
 if((iCode<0&&iName<0)||iCa<0||iExam<0){
  parsedResultsCsvRows=[];
  if($('runResultsCsvImport'))$('runResultsCsvImport').disabled=true;
  resultsCsvStatus('CSV must include student_code or full_name, plus ca_score and exam_score columns.','error');
  return;
 }
 const classStudents=students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted');
 const byCode=new Map(classStudents.filter(s=>s.student_code).map(s=>[String(s.student_code).trim().toLowerCase(),s]));
 const byName=new Map(classStudents.map(s=>[String(s.full_name).trim().toLowerCase(),s]));
 const fallbackSubject=($('bulkResultSubject')?.value||$('resultSubject')?.value||'').trim();
 const fallbackCaMax=Number($('bulkResultCaMax')?.value||20)||20;
 const fallbackExamMax=Number($('bulkResultExamMax')?.value||80)||80;

 const evaluated=[];
 for(let r=1;r<parsed.length;r++){
  const cells=parsed[r];
  const code=(iCode>=0?cells[iCode]:'')||'';
  const name=(iName>=0?cells[iName]:'')||'';
  const student=(code?byCode.get(code.trim().toLowerCase()):null)||(name?byName.get(name.trim().toLowerCase()):null);
  const subject=(iSubject>=0&&cells[iSubject]?cells[iSubject].trim():fallbackSubject);
  const caRaw=cells[iCa]??'';
  const examRaw=cells[iExam]??'';
  if(!String(caRaw).trim()&&!String(examRaw).trim())continue;
  const ca=Number(caRaw);
  const exam=Number(examRaw);
  const caMax=iCaMax>=0&&String(cells[iCaMax]||'').trim()?Number(cells[iCaMax]):fallbackCaMax;
  const examMax=iExamMax>=0&&String(cells[iExamMax]||'').trim()?Number(cells[iExamMax]):fallbackExamMax;
  const remarks=iRemarks>=0?String(cells[iRemarks]||'').trim().slice(0,240):'';
  let error='';
  if(!student)error='Student not found in selected class';
  else if(!subject)error='Missing subject name';
  else if(!Number.isFinite(ca)||!Number.isFinite(exam)||!Number.isFinite(caMax)||!Number.isFinite(examMax)||caMax<=0||examMax<=0||ca<0||exam<0||ca>caMax||exam>examMax)error='Score out of valid range';
  evaluated.push({
   rowNum:r+1,
   student,
   label:student?.full_name||name||code||('Row '+(r+1)),
   subject,
   ca,caMax,exam,examMax,remarks,
   valid:!error,
   error,
   classId,year,term
  });
 }
 parsedResultsCsvRows=evaluated;
 const validRows=evaluated.filter(x=>x.valid);
 const invalidRows=evaluated.filter(x=>!x.valid);
 if($('runResultsCsvImport'))$('runResultsCsvImport').disabled=validRows.length===0;
 resultsCsvStatus('Validated '+evaluated.length+' row'+(evaluated.length===1?'':'s')+': '+validRows.length+' ready to import'+(invalidRows.length?', '+invalidRows.length+' with issues.':'.'),validRows.length>0?'success':'error');
 const preview=$('resultsCsvPreview');
 if(preview){
  preview.innerHTML='<div class="table-wrap"><table class="report-table"><thead><tr><th>Row</th><th>Student</th><th>Subject</th><th>CA</th><th>Exam</th><th>Status</th></tr></thead><tbody>'
   +evaluated.slice(0,30).map(x=>'<tr><td>'+x.rowNum+'</td><td>'+esc(x.label)+'</td><td>'+esc(x.subject||'—')+'</td><td>'+esc(Number.isFinite(x.ca)?x.ca+'/'+x.caMax:'—')+'</td><td>'+esc(Number.isFinite(x.exam)?x.exam+'/'+x.examMax:'—')+'</td><td>'+(x.valid?'<span class="status">Ready</span>':'<span class="sf-att-status-text is-absent">'+esc(x.error)+'</span>')+'</td></tr>').join('')
   +'</tbody></table></div>'+(evaluated.length>30?'<small class="muted">Showing first 30 of '+evaluated.length+' rows.</small>':'');
  preview.classList.remove('hidden');
 }
}
$('resultsCsvFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 if(!file)return;
 try{
  const text=await file.text();
  if($('resultsCsvPaste'))$('resultsCsvPaste').value=text;
  validateResultsCsvInput();
 }catch(_err){resultsCsvStatus('Could not read the selected CSV file.','error')}
 finally{e.target.value=''}
});
$('previewResultsCsvBtn')?.addEventListener('click',validateResultsCsvInput);
$('clearResultsCsvBtn')?.addEventListener('click',()=>{
 parsedResultsCsvRows=[];
 if($('resultsCsvPaste'))$('resultsCsvPaste').value='';
 if($('resultsCsvPreview')){$('resultsCsvPreview').innerHTML='';$('resultsCsvPreview').classList.add('hidden')}
 if($('runResultsCsvImport'))$('runResultsCsvImport').disabled=true;
 resultsCsvStatus('');
});
$('runResultsCsvImport')?.addEventListener('click',async()=>{
 const valid=parsedResultsCsvRows.filter(x=>x.valid);
 if(!valid.length)return;
 const btn=$('runResultsCsvImport');
 btn.disabled=true;
 const orig=btn.textContent;
 btn.textContent='Importing '+valid.length+' scores…';
 try{
  const nowIso=new Date().toISOString();
  const payloads=valid.map(x=>({
   school_id:profile.school_id,
   class_id:x.classId,
   student_id:x.student.id,
   academic_year:x.year,
   term:x.term,
   subject:x.subject,
   ca_score:x.ca,
   ca_max:x.caMax,
   exam_score:x.exam,
   exam_max:x.examMax,
   remarks:x.remarks||null,
   entered_by:user.id,
   updated_at:nowIso
  }));
  const chunkSize=50;
  for(let i=0;i<payloads.length;i+=chunkSize){
   const chunk=payloads.slice(i,i+chunkSize);
   const {error}=await db.from('student_results').upsert(chunk,{onConflict:'student_id,academic_year,term,subject'});
   if(error)throw error;
  }
  parsedResultsCsvRows=[];
  if($('resultsCsvPaste'))$('resultsCsvPaste').value='';
  if($('resultsCsvPreview')){$('resultsCsvPreview').innerHTML='';$('resultsCsvPreview').classList.add('hidden')}
  analyticsCentre.invalidate(['results']);
  await loadResults();
  loadOverviewAnalytics().catch(()=>{});
  resultsCsvStatus('Imported '+payloads.length+' subject score'+(payloads.length===1?'':'s')+' successfully.','success');
  msg('Bulk imported '+payloads.length+' subject scores.','success');
 }catch(err){
  resultsCsvStatus(err.message||'Bulk results import failed.','error');
 }finally{
  btn.disabled=parsedResultsCsvRows.filter(x=>x.valid).length===0;
  btn.textContent=orig;
 }
});

$('printAllClassCardsBtn')?.addEventListener('click',async()=>{
 const btn=$('printAllClassCardsBtn');
 btn.disabled=true;
 const orig=btn.textContent;
 btn.textContent='Preparing class report cards…';
 try{
  const classId=$('resultClass')?.value||'';
  const year=($('cardYear')?.value||$('resultYear')?.value||'').trim();
  const term=$('cardTerm')?.value||$('resultTerm')?.value||'First Term';
  const sortOrder=$('bulkPrintSortOrder')?.value||'rank';
  const includeCover=$('bulkPrintIncludeCover')?.checked!==false;
  const compactA4=$('bulkPrintCompactA4')?.checked!==false;
  if(!classId||!year)throw new Error('Select a class and academic year first.');
  const clsName=classes.find(c=>c.id===classId)?.name||'Class';
  const {data:allResults,error}=await db.from('student_results').select('student_id,subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks').eq('school_id',profile.school_id).eq('class_id',classId).eq('academic_year',year).eq('term',term).order('subject');
  if(error)throw error;
  if(!allResults?.length)throw new Error('No saved subject results found for '+clsName+' in '+year+' · '+term+'.');
  const byStudent=new Map();
  for(const row of allResults){
   if(!byStudent.has(row.student_id))byStudent.set(row.student_id,[]);
   byStudent.get(row.student_id).push(row);
  }
  const studentById=new Map(students.map(s=>[s.id,s]));
  const scale=normalizeGradingScale(typeof activeGradingScale!=='undefined'?activeGradingScale:DEFAULT_GRADING_SCALE);
  const lowestBand=scale.bands[scale.bands.length-1]?.grade||'F';
  const studentIds=[...byStudent.keys()];
  const rankingData=computeClassRankings(studentIds.map(sid=>{
   const rows=byStudent.get(sid)||[];
   const avg=rows.length?(rows.reduce((sum,r)=>sum+Number(r.percentage||0),0)/rows.length):0;
   return {studentId:sid,studentName:studentById.get(sid)?.full_name||'Student',averagePct:avg};
  }));
  const classAverage=rankingData.classAverage;

  // Fetch attendance, cumulative summaries, affective ratings, and saved report card remarks in parallel batches (ZERO N+1 queries!)
  const [attByStudent,cumulativeMap,affectiveByStudent,savedCardsRes]=await Promise.all([
   (async()=>{
    const map=new Map();
    try{
     const {data:attRows}=await db.from('attendance_records').select('student_id,status,attendance_sessions!inner(school_id)').in('student_id',studentIds).eq('attendance_sessions.school_id',profile.school_id);
     for(const r of (attRows||[])){
      const bucket=map.get(r.student_id)||{total:0,present:0,late:0,absent:0};
      bucket.total++;
      if(r.status==='present')bucket.present++;
      else if(r.status==='late')bucket.late++;
      else if(r.status==='absent')bucket.absent++;
      map.set(r.student_id,bucket);
     }
    }catch(_e){}
    return map;
   })(),
   computeCumulativeSummaryForStudents(studentIds,year),
   (async()=>{
    const map=new Map();
    const cache=readAffectiveCache();
    for(const sid of studentIds){
     const cached=cache[affectiveEntryKey(sid,year,term)];
     if(cached)map.set(sid,cached);
    }
    if(affectiveTableAvailable&&profile?.school_id){
     try{
      const {data:affRows,error:affErr}=await db.from('student_affective_ratings').select('student_id,punctuality,neatness,politeness,honesty,attentiveness,handwriting,sports,teacher_comment,principal_comment').eq('school_id',profile.school_id).eq('academic_year',year).eq('term',term).in('student_id',studentIds);
      if(affErr&&(String(affErr.message||'').toLowerCase().includes('does not exist')||String(affErr.code||'')==='42P01'||String(affErr.code||'')==='PGRST205')){
       affectiveTableAvailable=false;
      }else if(Array.isArray(affRows)){
       for(const row of affRows){
        map.set(row.student_id,row);
       }
      }
     }catch(_e){}
    }
    return map;
   })(),
   academicsApiFetch('/api/report-cards?academic_year='+encodeURIComponent(year)+'&term='+encodeURIComponent(term)+'&class_id='+encodeURIComponent(classId)).catch(()=>({reportCards:classReportCardRecords||[]})),
  ]);

  const rcByStudent=new Map((Array.isArray(savedCardsRes?.reportCards)?savedCardsRes.reportCards:[]).map(rc=>[rc.student_id,rc]));
  const tpl=readReportTemplateFromUi();
  const orderedRanked=sortOrder==='name'
   ?[...rankingData.ranked].sort((a,b)=>a.studentName.localeCompare(b.studentName))
   :rankingData.ranked;

  let coverHtml='';
  if(includeCover){
   const passCount=rankingData.ranked.filter(r=>gradeForPercentage(r.averagePct,scale.bands)!==lowestBand).length;
   const passRate=rankingData.totalStudents?Math.round((passCount/rankingData.totalStudents)*100):0;
   const coverRows=orderedRanked.map(r=>{
    const st=studentById.get(r.studentId)||{full_name:r.studentName,student_code:''};
    const rows=byStudent.get(r.studentId)||[];
    const grade=gradeForPercentage(r.averagePct,scale.bands);
    const rc=rcByStudent.get(r.studentId);
    return '<tr><td><strong>'+esc(formatOrdinal(r.position))+'</strong></td><td>'+esc(st.full_name)+'</td><td>'+esc(st.student_code||'—')+'</td><td style="text-align:right">'+rows.length+'</td><td style="text-align:right"><strong>'+r.averagePct.toFixed(1)+'%</strong></td><td style="text-align:center"><strong>'+esc(grade)+'</strong></td><td>'+esc(rc?.conduct_rating||'—')+'</td></tr>';
   }).join('');
   coverHtml='<div class="sf-rc-batch-page"><div class="sf-rc-doc sf-rc-'+esc(tpl.layout)+'" style="--rc-primary:'+esc(tpl.primaryColor)+';--rc-accent:'+esc(tpl.accentColor)+'">'
    +'<div class="sf-rc-header">'+(tpl.logoDataUrl?'<img class="sf-rc-logo" src="'+esc(tpl.logoDataUrl)+'" alt="School crest">':'')+'<div style="flex:1;min-width:0"><h1 class="sf-rc-school">'+esc(schoolDisplayName)+'</h1><div class="sf-rc-title">CLASS REPORT CARD SUMMARY · '+esc(clsName)+'</div><div class="sf-rc-sub sf-rc-meta">'+esc(year)+' · '+esc(term)+' · '+rankingData.totalStudents+' Students</div></div></div>'
    +'<div class="sf-rc-kpis">'
    +'<div class="sf-rc-kpi">Students<strong>'+rankingData.totalStudents+'</strong></div>'
    +'<div class="sf-rc-kpi">Class Average<strong>'+classAverage.toFixed(1)+'%</strong></div>'
    +'<div class="sf-rc-kpi">Highest Average<strong>'+rankingData.highestAverage.toFixed(1)+'%</strong></div>'
    +'<div class="sf-rc-kpi">Pass Rate<strong>'+passRate+'% ('+passCount+'/'+rankingData.totalStudents+')</strong></div>'
    +'</div>'
    +'<table class="sf-rc-table"><thead><tr><th>Pos</th><th>Student Name</th><th>ID</th><th style="text-align:right">Subjects</th><th style="text-align:right">Avg %</th><th style="text-align:center">Grade</th><th>Conduct</th></tr></thead><tbody>'+coverRows+'</tbody></table>'
    +'</div></div>';
  }

  const pagesHtml=coverHtml+orderedRanked.map(rankedItem=>{
   const sid=rankedItem.studentId;
   const st=studentById.get(sid)||{id:sid,full_name:'Student',student_code:''};
   const rows=byStudent.get(sid)||[];
   const aff=affectiveByStudent.get(sid)||null;
   const rc=rcByStudent.get(sid)||null;
   const mergedAffective=(aff||rc)?{
    punctuality:aff?.punctuality||4,
    neatness:aff?.neatness||4,
    politeness:aff?.politeness||4,
    honesty:aff?.honesty||4,
    attentiveness:aff?.attentiveness||4,
    handwriting:aff?.handwriting||4,
    sports:aff?.sports||4,
    teacher_comment:rc?.teacher_comment||aff?.teacher_comment||'',
    principal_comment:rc?.principal_comment||aff?.principal_comment||'',
    conduct_rating:rc?.conduct_rating||'',
   }:null;
   const effectiveTpl=rc?.next_term_begins&&!tpl.nextTermDate?{...tpl,nextTermDate:rc.next_term_begins}:tpl;
   const ctx={
    student:st,
    className:clsName,
    year,
    term,
    rows,
    schoolName:schoolDisplayName,
    classStats:{position:rankedItem.position,totalStudents:rankingData.totalStudents,classAverage},
    attendanceSummary:attByStudent.get(sid)||null,
    cumulativeSummary:cumulativeMap.get(sid)||null,
    affective:mergedAffective
   };
   return '<div class="sf-rc-batch-page">'+buildReportCardHtml(ctx,effectiveTpl)+'</div>';
  }).join('');

  const compactPrintCss=compactA4
   ?'@page{size:A4 portrait;margin:9mm}@media print{.sf-rc-doc{padding:14px 16px!important;border-radius:0!important;max-width:none!important}.sf-rc-header{padding-bottom:10px!important;margin-bottom:10px!important}.sf-rc-school{font-size:18px!important}.sf-rc-info-grid{padding:8px 10px!important;margin-bottom:10px!important;font-size:11.5px!important;gap:5px 14px!important}.sf-rc-table{font-size:11px!important;margin-bottom:10px!important}.sf-rc-table th,.sf-rc-table td{padding:4px 7px!important}.sf-rc-kpis{gap:7px!important;margin-bottom:10px!important}.sf-rc-kpi{padding:6px 9px!important;font-size:11px!important}.sf-rc-kpi strong{font-size:15px!important}.sf-rc-box{padding:8px 10px!important;margin-bottom:8px!important;font-size:11px!important}.sf-rc-sigs{margin-top:18px!important}.sf-rc-box,.sf-rc-principal-grid,.sf-rc-sigs,.sf-rc-table tr{break-inside:avoid;page-break-inside:avoid}}'
   :'@page{size:A4 portrait;margin:12mm}@media print{.sf-rc-box,.sf-rc-principal-grid,.sf-rc-sigs,.sf-rc-table tr{break-inside:avoid;page-break-inside:avoid}}';
  const batchCss=getReportCardPrintCss()+compactPrintCss+'.sf-rc-batch-page{margin-bottom:24px}@media print{.sf-rc-batch-page{margin-bottom:0;page-break-after:always;break-after:page}.sf-rc-batch-page:last-child{page-break-after:auto;break-after:auto}}';
  printHtmlViaHiddenFrame(clsName+' — '+year+' '+term+' Report Cards ('+orderedRanked.length+' students)',pagesHtml,batchCss);
  msg('Prepared '+orderedRanked.length+' branded report cards'+(includeCover?' + class summary cover sheet':'')+' for '+clsName+'. Choose "Save as PDF" or your printer in the print dialog.','success');
 }catch(err){
  msg(err.message||'Could not prepare batch class report cards.','error');
 }finally{
  btn.disabled=false;
  btn.textContent=orig;
 }
});

/* --- End-of-Year Class Promotion & Graduation Tool (Admin Only) --- */
function classPromotionStatus(t,type=''){
 const el=$('classPromotionStatus');
 if(el){
  if(!t){el.textContent='';el.className='message hidden';}
  else{el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
 }
 if(t&&(type==='success'||type==='error'||type==='warning')){
  showToast(t,{type,title:type==='error'?'Promotion failed':'Class promotion',key:'class-promo'});
 }
}
function populateClassPromotionOptions(){
 const fromSel=$('promoteFromClass'),toSel=$('promoteToClass');
 if(!fromSel||!toSel)return;
 const prevFrom=fromSel.value,prevTo=toSel.value;
 fromSel.innerHTML='<option value="">Choose source class</option>'+classes.map(c=>{
  const count=students.filter(s=>s.class_id===c.id&&s.active!==false&&(s.admission_status||'admitted')==='admitted').length;
  return '<option value="'+esc(c.id)+'">'+esc(c.name)+' ('+count+' active)</option>';
 }).join('');
 if(prevFrom&&classes.some(c=>c.id===prevFrom))fromSel.value=prevFrom;
 syncPromoteDestinationOptions(prevTo);
}
function syncPromoteDestinationOptions(preferred=''){
 const fromId=$('promoteFromClass')?.value||'';
 const toSel=$('promoteToClass');
 if(!toSel)return;
 const keep=preferred||toSel.value;
 const otherClasses=classes.filter(c=>c.id!==fromId);
 toSel.innerHTML='<option value="">Choose destination class or graduation</option>'
  +otherClasses.map(c=>'<option value="'+esc(c.id)+'">Move to '+esc(c.name)+'</option>').join('')
  +'<option value="__graduate__">Graduate &amp; archive students (keep all history)</option>';
 if(keep&&(keep==='__graduate__'||otherClasses.some(c=>c.id===keep)))toSel.value=keep;
 updateClassPromotionPreview();
}
function updateClassPromotionPreview(){
 const fromId=$('promoteFromClass')?.value||'';
 const toId=$('promoteToClass')?.value||'';
 const preview=$('promotePreviewText');
 const btn=$('runClassPromotionBtn');
 if(!preview||!btn)return;
 if(!fromId||!toId){
  preview.textContent='Select a source class and destination to preview affected students.';
  btn.disabled=true;
  btn.textContent='Promote class';
  return;
 }
 const affected=students.filter(s=>s.class_id===fromId&&s.active!==false&&(s.admission_status||'admitted')==='admitted');
 const fromName=classes.find(c=>c.id===fromId)?.name||'source class';
 if(!affected.length){
  preview.textContent='No active admitted students found in '+fromName+'.';
  btn.disabled=true;
  return;
 }
 const sample=affected.slice(0,4).map(s=>s.full_name).join(', ')+(affected.length>4?' + '+(affected.length-4)+' more':'');
 if(toId==='__graduate__'){
  preview.textContent='Ready to graduate & archive '+affected.length+' active student'+(affected.length===1?'':'s')+' from '+fromName+' ('+sample+'). All past attendance, results, and fee records stay intact.';
  btn.textContent='Graduate '+affected.length+' student'+(affected.length===1?'':'s');
 }else{
  const toName=classes.find(c=>c.id===toId)?.name||'destination class';
  preview.textContent='Ready to promote '+affected.length+' active student'+(affected.length===1?'':'s')+' from '+fromName+' → '+toName+' ('+sample+').';
  btn.textContent='Promote '+affected.length+' student'+(affected.length===1?'':'s');
 }
 btn.disabled=false;
}
$('promoteFromClass')?.addEventListener('change',()=>syncPromoteDestinationOptions());
$('promoteToClass')?.addEventListener('change',updateClassPromotionPreview);
$('runClassPromotionBtn')?.addEventListener('click',async()=>{
 if(profile?.role!=='admin'){classPromotionStatus('Only the school administrator can promote or graduate classes.','error');return}
 const fromId=$('promoteFromClass')?.value||'';
 const toId=$('promoteToClass')?.value||'';
 if(!fromId||!toId)return;
 const affected=students.filter(s=>s.class_id===fromId&&s.active!==false&&(s.admission_status||'admitted')==='admitted');
 if(!affected.length){classPromotionStatus('No active students to update in this class.','error');return}
 const fromName=classes.find(c=>c.id===fromId)?.name||'source class';
 const isGrad=toId==='__graduate__';
 const toName=isGrad?'Graduated / Archived':(classes.find(c=>c.id===toId)?.name||'destination class');
 const promptText=isGrad
  ?('Graduate and archive '+affected.length+' active students from '+fromName+'?\n\nThey will be hidden from active daily registers, while all historical attendance, results, and fee records remain permanently preserved.')
  :('Promote '+affected.length+' active students from '+fromName+' to '+toName+'?\n\nAll historical attendance, results, and fee records remain preserved.');
 const confirmedPromote=await openConfirmModal({
  title:isGrad?'Graduate and archive class?':'Promote class students?',
  message:promptText,
  details:[
   {label:'From class',value:fromName},
   {label:'Destination',value:toName},
   {label:'Students affected',value:String(affected.length)}
  ],
  confirmLabel:isGrad?'Graduate students':'Promote students',
  danger:isGrad
 });
 if(!confirmedPromote)return;
 const btn=$('runClassPromotionBtn');
 btn.disabled=true;
 classPromotionStatus(isGrad?'Graduating students…':'Promoting students…');
 try{
  const ids=affected.map(s=>s.id);
  const patch=isGrad?{active:false}:{class_id:toId};
  const {error}=await db.from('students').update(patch).eq('school_id',profile.school_id).in('id',ids);
  if(error)throw error;
  await loadStudents();
  renderClasses();
  renderStudentDirectory();
  renderRegister();
  renderAdmissions();
  renderWorkspaceOverview();
  analyticsCentre.invalidate(['enrolment','attendance']);
  classPromotionStatus(
   isGrad
    ?('Graduated and archived '+ids.length+' students from '+fromName+'. All historical records were preserved.')
    :('Promoted '+ids.length+' students from '+fromName+' to '+toName+'.'),
   'success'
  );
  msg(isGrad?('Graduated '+ids.length+' students from '+fromName+'.'):('Promoted '+ids.length+' students to '+toName+'.'),'success');
 }catch(err){
  classPromotionStatus(err.message||'Could not complete class promotion.','error');
 }finally{
  updateClassPromotionPreview();
 }
});

/* --- Dashboard Offline CSV Export (Attendance & Student Performance) --- */
function closeDashboardExportMenu(){
 const menu=$('dashboardExportMenu');
 const btn=$('dashboardExportBtn');
 if(menu)menu.classList.add('hidden');
 if(btn)btn.setAttribute('aria-expanded','false');
}

function syncDashboardExportMenuLabels(){
 const periodDays=overviewState.periodDays||14;
 const selectedYear=$('overviewYearSelect')?.value||currentAcademicYear();
 const selectedTerm=$('overviewTermSelect')?.value||'First Term';
 const perfMode=overviewState.perfMode||'class';
 const perfClassName=overviewState.perfClassId?(classes.find(c=>c.id===overviewState.perfClassId)?.name||''):'';
 const attSub=$('dashExportAttSub');
 const attSumSub=$('dashExportAttSumSub');
 const perfSub=$('dashExportPerfSub');
 if(attSub)attSub.textContent='Last '+periodDays+' days · student-level marks';
 if(attSumSub)attSumSub.textContent='Last '+periodDays+' days · daily class totals & rates';
 if(perfSub){
  const scope=perfMode==='term'?(selectedYear+' · All terms'):(selectedYear+' · '+selectedTerm);
  perfSub.textContent=scope+(perfClassName?(' · '+perfClassName):' · All classes');
 }
}

function exportDashboardAttendanceCsv({summaryOnly=false}={}){
 const periodDays=overviewState.periodDays||14;
 const cutoffDt=new Date();
 cutoffDt.setDate(cutoffDt.getDate()-(periodDays-1));
 const fromIso=[cutoffDt.getFullYear(),String(cutoffDt.getMonth()+1).padStart(2,'0'),String(cutoffDt.getDate()).padStart(2,'0')].join('-');
 const toIso=today();
 const effectiveSessions=(overviewState.sessions.length?overviewState.sessions:attendanceHistorySessions)
  .filter(s=>{
   const d=String(s.attendance_date||'').slice(0,10);
   return d&&d>=fromIso&&d<=toIso;
  })
  .sort((a,b)=>String(b.attendance_date||'').localeCompare(String(a.attendance_date||'')));
 if(!effectiveSessions.length){
  msg('No saved attendance sessions were found in the last '+periodDays+' days to export.','error');
  return;
 }
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const studentById=new Map(students.map(s=>[s.id,s]));
 const sessionById=new Map(effectiveSessions.map(s=>[s.id,s]));

 if(summaryOnly){
  const countsBySession=new Map();
  for(const r of overviewState.records){
   if(!sessionById.has(r.session_id))continue;
   const c=countsBySession.get(r.session_id)||{present:0,late:0,absent:0,total:0};
   if(r.status==='present')c.present++;
   else if(r.status==='late')c.late++;
   else if(r.status==='absent')c.absent++;
   c.total++;
   countsBySession.set(r.session_id,c);
  }
  const rows=effectiveSessions.map(s=>{
   const c=countsBySession.get(s.id)||attendanceHistoryCounts.get(s.id)||{present:0,late:0,absent:0,total:0};
   const clsName=s.classes?.name||classById.get(s.class_id)||'Class';
   const rate=c.total?Math.round(((c.present+c.late)/c.total)*100)+'%':'0%';
   return [String(s.attendance_date||'').slice(0,10),clsName,s.status||'draft',c.total,c.present,c.late,c.absent,rate];
  });
  downloadCsv('dashboard-attendance-summary-last-'+periodDays+'-days-'+toIso+'.csv',['Date','Class','Register Status','Total Marked','Present','Late','Absent','Attendance Rate'],rows);
  msg('Exported '+rows.length+' daily attendance summary row'+(rows.length===1?'':'s')+' (last '+periodDays+' days) to CSV.','success');
  return;
 }

 const detailRows=[];
 const recordsSource=overviewState.records.filter(r=>sessionById.has(r.session_id)&&r.student_id);
 if(recordsSource.length){
  for(const r of recordsSource){
   const s=sessionById.get(r.session_id);
   const st=studentById.get(r.student_id);
   const clsName=s?.classes?.name||classById.get(s?.class_id)||'Class';
   detailRows.push([
    String(s?.attendance_date||'').slice(0,10),
    clsName,
    st?.full_name||('Student ('+String(r.student_id).slice(0,8)+')'),
    st?.student_code||'',
    formatAttStatusLabel(r.status),
    s?.status||'draft'
   ]);
  }
 }else{
  for(const s of effectiveSessions){
   const recMap=attendanceHistoryRecordsBySession.get(s.id);
   if(!recMap)continue;
   const clsName=s.classes?.name||classById.get(s.class_id)||'Class';
   for(const [sid,rec] of recMap.entries()){
    const st=studentById.get(sid);
    detailRows.push([
     String(s.attendance_date||'').slice(0,10),
     clsName,
     st?.full_name||('Student ('+String(sid).slice(0,8)+')'),
     st?.student_code||'',
     formatAttStatusLabel(rec?.status),
     s.status||'draft'
    ]);
   }
  }
 }
 if(!detailRows.length){
  exportDashboardAttendanceCsv({summaryOnly:true});
  return;
 }
 detailRows.sort((a,b)=>b[0].localeCompare(a[0])||a[1].localeCompare(b[1])||a[2].localeCompare(b[2]));
 downloadCsv('dashboard-attendance-last-'+periodDays+'-days-'+toIso+'.csv',['Date','Class','Student Name','Admission Number','Attendance Status','Register Status'],detailRows);
 msg('Exported '+detailRows.length+' attendance record'+(detailRows.length===1?'':'s')+' (last '+periodDays+' days) to CSV.','success');
}

function exportDashboardPerformanceCsv(){
 const selectedYear=$('overviewYearSelect')?.value||currentAcademicYear();
 const selectedTerm=$('overviewTermSelect')?.value||'First Term';
 const perfMode=overviewState.perfMode||'class';
 const classId=overviewState.perfClassId||'';
 const allResults=overviewState.results||[];
 const filtered=allResults.filter(r=>{
  if(selectedYear&&String(r.academic_year||'').trim().toLowerCase()!==selectedYear.trim().toLowerCase())return false;
  if(perfMode!=='term'&&selectedTerm&&String(r.term||'').trim().toLowerCase()!==selectedTerm.trim().toLowerCase())return false;
  if(classId&&r.class_id!==classId)return false;
  return true;
 });
 if(!filtered.length){
  const scopeLabel=(perfMode==='term'?selectedYear:(selectedYear+' · '+selectedTerm))+(classId?(' · '+(classes.find(c=>c.id===classId)?.name||'Selected class')):'');
  msg('No student performance results found for '+scopeLabel+' to export.','error');
  return;
 }
 const classById=new Map(classes.map(c=>[c.id,c.name]));
 const studentById=new Map(students.map(s=>[s.id,s]));
 const rows=filtered.slice().sort((a,b)=>{
  const cA=classById.get(a.class_id)||'',cB=classById.get(b.class_id)||'';
  const sA=studentById.get(a.student_id)?.full_name||'',sB=studentById.get(b.student_id)?.full_name||'';
  return cA.localeCompare(cB)||sA.localeCompare(sB)||String(a.subject||'').localeCompare(String(b.subject||''));
 }).map(r=>{
  const st=studentById.get(r.student_id);
  const clsName=classById.get(r.class_id)||'Class';
  return [
   r.academic_year||'',
   r.term||'',
   clsName,
   st?.full_name||'Student',
   st?.student_code||'',
   r.subject||'',
   r.ca_score??'',
   r.ca_max??'',
   r.exam_score??'',
   r.exam_max??'',
   r.total_score??'',
   r.total_max??'',
   r.percentage??'',
   r.grade||'',
   r.remarks||''
  ];
 });
 const fileScope=perfMode==='term'?(selectedYear+'-all-terms'):(selectedYear+'-'+selectedTerm);
 const clsSlug=classId?('-'+(classById.get(classId)||'class')):'';
 downloadCsv('dashboard-student-performance-'+slugifyFilename(fileScope+clsSlug)+'.csv',['Academic Year','Term','Class','Student Name','Admission Number','Subject','CA Score','CA Max','Exam Score','Exam Max','Total Score','Total Max','Percentage (%)','Grade','Remarks'],rows);
 msg('Exported '+rows.length+' student performance record'+(rows.length===1?'':'s')+' to CSV.','success');
}

$('dashboardExportBtn')?.addEventListener('click',e=>{
 e.stopPropagation();
 const menu=$('dashboardExportMenu');
 const btn=$('dashboardExportBtn');
 if(!menu||!btn)return;
 const willOpen=menu.classList.contains('hidden');
 syncDashboardExportMenuLabels();
 menu.classList.toggle('hidden',!willOpen);
 btn.setAttribute('aria-expanded',String(willOpen));
});
$('dashboardExportMenu')?.addEventListener('click',e=>{
 const item=e.target.closest('[data-dash-export]');
 if(!item)return;
 const kind=item.dataset.dashExport;
 closeDashboardExportMenu();
 if(kind==='attendance')exportDashboardAttendanceCsv({summaryOnly:false});
 else if(kind==='attendance-summary')exportDashboardAttendanceCsv({summaryOnly:true});
 else if(kind==='performance')exportDashboardPerformanceCsv();
});
$('overviewExportAttendanceBtn')?.addEventListener('click',()=>exportDashboardAttendanceCsv({summaryOnly:false}));
$('overviewExportPerformanceBtn')?.addEventListener('click',()=>exportDashboardPerformanceCsv());
document.addEventListener('click',e=>{
 if(!$('dashboardExportMenu')||$('dashboardExportMenu').classList.contains('hidden'))return;
 if(e.target.closest('#dashboardExportWrap'))return;
 closeDashboardExportMenu();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&$('dashboardExportMenu')&&!$('dashboardExportMenu').classList.contains('hidden')){
  e.preventDefault();
  closeDashboardExportMenu();
  $('dashboardExportBtn')?.focus();
 }
});

/* --- Milestone 5 & Phase 2: Subjects, Grading Scales, Timetable, Homework & Grade Weightings --- */
const WEEK_DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday'];
let acadTimetables=[],acadAllTimetables=[],acadHomework=[],acadHomeworkSubmissions=[],acadSubjects=[],acadSubjectAssignments=[],acadStorageMode='supabase';
let acadTimetableView='class',activeSubmissionsHwId='',latestAiAcademicDraft=null;
let acadWeightingsMap=new Map(),acadWeightingsLoaded=false,acadWeightingsStorage='supabase';
let activeGradingScale=normalizeGradingScale(DEFAULT_GRADING_SCALE);
let gradingScaleDraft=normalizeGradingScale(DEFAULT_GRADING_SCALE);
let gwDraft={testsPct:DEFAULT_GRADE_WEIGHTING.testsPct,homeworkPct:DEFAULT_GRADE_WEIGHTING.homeworkPct,examsPct:DEFAULT_GRADE_WEIGHTING.examsPct};

async function academicsApiFetch(path,{method='GET',body=null}={}){
 const {data:{session}}=await db.auth.getSession();
 const token=session?.access_token||'';
 if(!token)throw new Error('Please sign in again.');
 const headers={Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})};
 if(profile?.school_id)headers['x-schoolflow-school-id']=profile.school_id;
 const res=await fetch(path,{
  method,
  headers,
  ...(body?{body:JSON.stringify(body)}:{})
 });
 const json=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(json.error||'Academics board request failed.');
 return json;
}
function getActiveClassWeighting(classId){
 const raw=classId?acadWeightingsMap.get(classId):null;
 return normalizeGradeWeighting(raw);
}
async function ensureGradeWeightingsLoaded(){
 if(!profile?.school_id)return;
 if(acadWeightingsLoaded)return;
 const cached=loadCachedSchoolWeightings(profile.school_id);
 acadWeightingsMap=mergeWeightingRecords([],cached);
 const cachedScale=loadCachedGradingScale(profile.school_id);
 if(cachedScale){activeGradingScale=normalizeGradingScale(cachedScale);gradingScaleDraft=normalizeGradingScale(cachedScale);}
 try{
  const json=await academicsApiFetch('/api/academics/board');
  acadWeightingsMap=mergeWeightingRecords(json.weightings||[],cached);
  acadWeightingsStorage=json.weightingsStorage||'supabase';
  if(Array.isArray(json.subjects)){acadSubjects=json.subjects;syncSubjectsDatalistAndSelects();}
  if(Array.isArray(json.subjectAssignments))acadSubjectAssignments=json.subjectAssignments;
  if(json.gradingScale){
   activeGradingScale=normalizeGradingScale(json.gradingScale);
   gradingScaleDraft=normalizeGradingScale(json.gradingScale);
   saveCachedGradingScale(profile.school_id,activeGradingScale);
  }
  acadWeightingsLoaded=true;
 }catch{
  // Keep local cache if offline
 }
}
function applyClassWeightingToResultsForm(classId,{overwriteMax=true}={}){
 const w=getActiveClassWeighting(classId);
 const split=computeCaAndExamMax(w);
 if($('resultWeightingSummary'))$('resultWeightingSummary').textContent=formatWeightingSummary(w);
 if($('resultWeightingSplitHint'))$('resultWeightingSplitHint').textContent='CA max '+split.caMax+' · Exam max '+split.examMax;
 if($('resultCa1Label'))$('resultCa1Label').textContent='Tests (max '+split.testsMax+')';
 if($('resultCa2Label'))$('resultCa2Label').textContent='Homework (max '+split.homeworkMax+')';
 if($('resultCa1Score'))$('resultCa1Score').max=String(split.testsMax);
 if($('resultCa2Score'))$('resultCa2Score').max=String(split.homeworkMax);
 if(overwriteMax){
  if($('resultCaMax'))$('resultCaMax').value=String(split.caMax);
  if($('resultExamMax'))$('resultExamMax').value=String(split.examMax);
  if($('bulkResultCaMax'))$('bulkResultCaMax').value=String(split.caMax);
  if($('bulkResultExamMax'))$('bulkResultExamMax').value=String(split.examMax);
 }
}
function canEditClassWeighting(classId){
 if(!profile||!classId)return false;
 if(profile.role==='admin'||profile.role==='head_teacher')return true;
 if(profile.role==='teacher'){
  const cls=classes.find(c=>c.id===classId);
  return Boolean(cls&&cls.teacher_id===user?.id);
 }
 return false;
}
function setGradeWeightingInputs(w){
 gwDraft={
  testsPct:Number.isFinite(Number(w.testsPct))?Math.round(Number(w.testsPct)):DEFAULT_GRADE_WEIGHTING.testsPct,
  homeworkPct:Number.isFinite(Number(w.homeworkPct))?Math.round(Number(w.homeworkPct)):DEFAULT_GRADE_WEIGHTING.homeworkPct,
  examsPct:Number.isFinite(Number(w.examsPct))?Math.round(Number(w.examsPct)):DEFAULT_GRADE_WEIGHTING.examsPct,
 };
 if($('gwTestsInput'))$('gwTestsInput').value=String(gwDraft.testsPct);
 if($('gwTestsRange'))$('gwTestsRange').value=String(Math.max(0,Math.min(100,gwDraft.testsPct)));
 if($('gwHomeworkInput'))$('gwHomeworkInput').value=String(gwDraft.homeworkPct);
 if($('gwHomeworkRange'))$('gwHomeworkRange').value=String(Math.max(0,Math.min(100,gwDraft.homeworkPct)));
 if($('gwExamsInput'))$('gwExamsInput').value=String(gwDraft.examsPct);
 if($('gwExamsRange'))$('gwExamsRange').value=String(Math.max(0,Math.min(100,gwDraft.examsPct)));
 renderGradeWeightingsLiveState();
}
function renderGradeWeightingsLiveState(){
 const classId=$('acadClassSelect')?.value||'';
 const cls=classes.find(c=>c.id===classId);
 const editable=canEditClassWeighting(classId);
 const check=validateGradeWeighting(gwDraft);
 const t=Math.max(0,Number(gwDraft.testsPct)||0);
 const h=Math.max(0,Number(gwDraft.homeworkPct)||0);
 const e=Math.max(0,Number(gwDraft.examsPct)||0);
 const sum=t+h+e;

 if($('gwClassNameLabel'))$('gwClassNameLabel').textContent=cls?.name||'the selected class';
 if($('gwActiveSummary')){
  const saved=getActiveClassWeighting(classId);
  $('gwActiveSummary').textContent=classId
   ?(formatWeightingSummary(saved)+(saved.isDefault?' (Default)':' (Custom)'))
   :'Select a class';
 }
 if($('gwVisualBarWrap')){
  const barW=check.ok?{testsPct:t,homeworkPct:h,examsPct:e}:(sum>0?{testsPct:Math.round((t/sum)*100),homeworkPct:Math.round((h/sum)*100),examsPct:Math.max(0,100-Math.round((t/sum)*100)-Math.round((h/sum)*100))}:DEFAULT_GRADE_WEIGHTING);
  $('gwVisualBarWrap').innerHTML=renderWeightingBarHtml(barW)
   +'<div class="sf-gw-legend">'
   +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-tests"></span>Tests: <strong>'+t+'%</strong></span>'
   +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-homework"></span>Homework: <strong>'+h+'%</strong></span>'
   +'<span class="sf-gw-legend-item"><span class="sf-gw-dot sf-gw-dot-exams"></span>Exams: <strong>'+e+'%</strong></span>'
   +'<span class="sf-gw-legend-item">Total CA: <strong>'+(t+h)+'%</strong></span>'
   +'</div>';
 }
 const valEl=$('gwValidationState');
 if(valEl){
  if(!classId){
   valEl.className='sf-gw-total sf-num muted';
   valEl.textContent='Choose a class above to configure its grade weightings.';
  }else if(check.ok){
   valEl.className='sf-gw-total is-valid sf-num';
   valEl.textContent='Total: 100% · CA '+check.caMax+'% / Exams '+check.examMax+'% · Ready to save';
  }else{
   valEl.className='sf-gw-total is-invalid sf-num';
   valEl.textContent=check.error;
  }
 }
 if($('gwSaveBtn'))$('gwSaveBtn').disabled=!classId||!editable||!check.ok;
 if($('gwResetBtn'))$('gwResetBtn').disabled=!classId||!editable;
 ['gwTestsInput','gwTestsRange','gwHomeworkInput','gwHomeworkRange','gwExamsInput','gwExamsRange'].forEach(id=>{
  if($(id))$(id).disabled=!classId||!editable;
 });
 if($('gwPreviewStrip')){
  if(check.ok){
   const ex=computeWeightedExample({testsScorePct:80,homeworkScorePct:90,examScorePct:75,weighting:{testsPct:t,homeworkPct:h,examsPct:e}});
   $('gwPreviewStrip').innerHTML='Example student (80% Tests, 90% Homework, 75% Exams): '
    +'<strong>'+ex.testsEarned+'/'+t+'</strong> Tests + '
    +'<strong>'+ex.homeworkEarned+'/'+h+'</strong> Homework + '
    +'<strong>'+ex.examsEarned+'/'+e+'</strong> Exams = '
    +'<strong>'+ex.total.toFixed(1)+'%</strong> (Grade <strong>'+gradeFromPercent(ex.total)+'</strong>)';
  }else{
   $('gwPreviewStrip').innerHTML='Adjust percentages to total <strong>100%</strong> to preview weighted term scores.';
  }
 }
}
function renderGradeWeightingsClassOverview(){
 const wrap=$('gwClassSummaryWrap');
 if(!wrap)return;
 const scoped=profile?.role==='teacher'?classes.filter(c=>c.teacher_id===user?.id||classes.length===1):classes;
 const list=scoped.length?scoped:classes;
 if(!list.length){wrap.innerHTML='';return}
 const activeId=$('acadClassSelect')?.value||'';
 const rows=list.map(c=>{
  const w=getActiveClassWeighting(c.id);
  const split=computeCaAndExamMax(w);
  const isSelected=c.id===activeId;
  return '<tr'+(isSelected?' style="background:rgba(37,99,235,0.05)"':'')+'>'
   +'<td><strong>'+esc(c.name)+'</strong></td>'
   +'<td class="sf-num">'+w.testsPct+'%</td>'
   +'<td class="sf-num">'+w.homeworkPct+'%</td>'
   +'<td class="sf-num">'+w.examsPct+'%</td>'
   +'<td class="sf-num">'+split.caMax+' / '+split.examMax+'</td>'
   +'<td>'+(w.isDefault?'<span class="muted">Default</span>':'Custom')+'</td>'
   +'<td><button type="button" class="secondary btn-sm" data-gw-select-class="'+esc(c.id)+'">'+(isSelected?'Editing':'Configure')+'</button></td>'
   +'</tr>';
 }).join('');
 wrap.innerHTML='<div class="sf-gw-overview-head"><h4>Class grading rules ('+list.length+' '+(list.length===1?'class':'classes')+')</h4><small class="muted">Syncs automatically to Results &amp; Parent Portal</small></div>'
  +'<div class="report-table-wrap"><table class="report-table"><thead><tr><th>Class</th><th class="sf-num">Tests</th><th class="sf-num">Homework</th><th class="sf-num">Exams</th><th class="sf-num">CA / Exam</th><th>Rule</th><th>Action</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function populateAcadClassOptions(){
 const sel=$('acadClassSelect');
 if(!sel)return;
 const prev=sel.value;
 const scoped=profile?.role==='teacher'?classes.filter(c=>c.teacher_id===user?.id||classes.length===1):classes;
 const list=scoped.length?scoped:classes;
 sel.innerHTML='<option value="">Choose a class</option>'+list.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(prev&&list.some(c=>c.id===prev))sel.value=prev;
 else if(list.length)sel.value=list[0].id;
 if($('hwDueDate')&&!$('hwDueDate').value){
  const dt=new Date();dt.setDate(dt.getDate()+2);
  $('hwDueDate').value=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');
 }
}
function syncSubjectsDatalistAndSelects(){
 const dl=$('schoolSubjectsDatalist');
 if(dl){
  dl.innerHTML=acadSubjects.map(s=>'<option value="'+esc(s.name)+'">').join('');
 }
 const assignSubSel=$('assignSubjectSelect');
 if(assignSubSel){
  const prev=assignSubSel.value;
  assignSubSel.innerHTML='<option value="">Choose a subject</option>'+acadSubjects.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+(s.code?' ('+esc(s.code)+')':'')+'</option>').join('');
  if(prev&&acadSubjects.some(s=>s.id===prev))assignSubSel.value=prev;
 }
 const staffTeachers=staff.filter(p=>['teacher','head_teacher','admin'].includes(p.role));
 const teacherOpts='<option value="">Unassigned</option>'+staffTeachers.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');
 if($('assignTeacherSelect')){
  const prev=$('assignTeacherSelect').value;
  $('assignTeacherSelect').innerHTML=teacherOpts;
  if(prev&&staffTeachers.some(p=>p.id===prev))$('assignTeacherSelect').value=prev;
 }
 if($('ttTeacherSelect')){
  const prev=$('ttTeacherSelect').value;
  $('ttTeacherSelect').innerHTML='<option value="">Choose staff or type below</option>'+staffTeachers.map(p=>'<option value="'+esc(p.id)+'" data-name="'+esc(p.full_name)+'">'+esc(p.full_name)+'</option>').join('');
  if(prev&&staffTeachers.some(p=>p.id===prev))$('ttTeacherSelect').value=prev;
 }
}
function renderSubjectsPanel(){
 const canManage=['admin','head_teacher'].includes(profile?.role);
 $('subjectsSeedActions')?.classList.toggle('hidden',!canManage);
 $('subjectAddForm')?.classList.toggle('hidden',!canManage);
 $('subjectAssignForm')?.classList.toggle('hidden',!canManage);
 syncSubjectsDatalistAndSelects();
 const listEl=$('schoolSubjectsList');
 if(listEl){
  if(!acadSubjects.length){
   listEl.innerHTML='<p class="muted" style="margin:0">'+(canManage?'No subjects added yet. Add subjects above or click Seed Primary / Secondary subjects.':'No subjects configured for this school yet.')+'</p>';
  }else{
   listEl.innerHTML=acadSubjects.map(s=>'<span class="sf-subject-chip"><strong>'+esc(s.name)+'</strong>'+(s.code?' <small class="muted">('+esc(s.code)+')</small>':'')+(canManage?' <button type="button" class="sf-chip-del" data-del-subject="'+esc(s.id)+'" aria-label="Delete '+esc(s.name)+'">×</button>':'')+'</span>').join('');
  }
 }
 const classId=$('acadClassSelect')?.value||'';
 const cls=classes.find(c=>c.id===classId);
 if($('subjectAssignClassName'))$('subjectAssignClassName').textContent=cls?.name||'selected class';
 const assignList=$('classSubjectAssignmentsList');
 if(assignList){
  const classAssigns=acadSubjectAssignments.filter(a=>a.class_id===classId);
  if(!classId){
   assignList.innerHTML='<p class="muted">Choose a class to manage subject teacher assignments.</p>';
  }else if(!classAssigns.length){
   assignList.innerHTML='<p class="muted">No subject teachers assigned for '+esc(cls?.name||'this class')+' yet.</p>';
  }else{
   assignList.innerHTML=classAssigns.map(a=>{
    const sub=acadSubjects.find(s=>s.id===a.subject_id);
    const teacher=staff.find(p=>p.id===a.teacher_id);
    return '<div class="item"><div><strong>'+esc(sub?.name||'Subject')+'</strong>'+(sub?.code?' <small class="muted">('+esc(sub.code)+')</small>':'')+'<br><small>Teacher: '+esc(teacher?.full_name||'Unassigned')+'</small></div>'+(canManage?'<button type="button" class="secondary btn-sm" data-del-subject-assign="'+esc(a.id)+'">Remove</button>':'')+'</div>';
   }).join('');
  }
 }
}
function renderGradingScaleEditor(){
 const canManage=['admin','head_teacher'].includes(profile?.role);
 if($('gradingScaleSummaryText'))$('gradingScaleSummaryText').textContent=formatGradingScaleSummary(activeGradingScale);
 if($('saveGradingScaleBtn'))$('saveGradingScaleBtn').disabled=!canManage;
 if($('resetGradingScaleBtn'))$('resetGradingScaleBtn').disabled=!canManage;
 const wrap=$('gradingScaleEditorWrap');
 if(!wrap)return;
 const bands=gradingScaleDraft.bands||[];
 wrap.innerHTML='<table class="report-table"><thead><tr><th>Grade</th><th class="sf-num">Minimum %</th><th>Remark label</th></tr></thead><tbody>'
  +bands.map((b,idx)=>'<tr><td><input type="text" maxlength="8" data-gs-field="grade" data-gs-idx="'+idx+'" value="'+esc(b.grade)+'" '+(canManage?'':'disabled')+' style="max-width:76px"></td>'
   +'<td class="sf-num"><input type="number" min="0" max="100" step="1" data-gs-field="minScore" data-gs-idx="'+idx+'" value="'+esc(String(b.minScore))+'" '+(canManage?'':'disabled')+' style="max-width:90px"></td>'
   +'<td><input type="text" maxlength="40" data-gs-field="remark" data-gs-idx="'+idx+'" value="'+esc(b.remark||'')+'" '+(canManage?'':'disabled')+'></td></tr>').join('')
  +'</tbody></table>';
}
function resetTimetableEditMode(){
 if($('ttEditId'))$('ttEditId').value='';
 if($('ttSubmitBtn'))$('ttSubmitBtn').textContent='Add period';
 $('ttCancelEditBtn')?.classList.add('hidden');
 $('ttConflictNotice')?.classList.add('hidden');
}
function resetHomeworkEditMode(){
 if($('hwEditId'))$('hwEditId').value='';
 if($('hwSubmitBtn'))$('hwSubmitBtn').textContent='Post homework to class';
 $('hwCancelEditBtn')?.classList.add('hidden');
}
function renderHomeworkSubmissionsPanel(){
 const panel=$('hwSubmissionsPanel');
 if(!panel)return;
 if(!activeSubmissionsHwId){panel.classList.add('hidden');return}
 const hw=acadHomework.find(x=>x.id===activeSubmissionsHwId);
 if(!hw){activeSubmissionsHwId='';panel.classList.add('hidden');return}
 panel.classList.remove('hidden');
 const classStudents=students.filter(s=>s.class_id===hw.class_id&&s.active!==false&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
 const subsForHw=acadHomeworkSubmissions.filter(x=>x.homework_id===hw.id);
 const subMap=new Map(subsForHw.map(x=>[x.student_id,x]));
 const progress=computeHomeworkProgress(classStudents.map(s=>s.id),subsForHw);
 if($('hwSubmissionsTitle'))$('hwSubmissionsTitle').textContent='Submissions · '+hw.subject+' — '+hw.title;
 if($('hwSubmissionsSummary'))$('hwSubmissionsSummary').textContent=progress.submitted+' / '+progress.total+' submitted ('+progress.completionRate+'%) · '+progress.missing+' missing · '+progress.pending+' pending · Due '+hw.due_date;
 const rowsEl=$('hwSubmissionsRows');
 if(!rowsEl)return;
 if(!classStudents.length){
  rowsEl.innerHTML='<p class="muted">No active students in this class yet.</p>';
  return;
 }
 rowsEl.innerHTML='<table class="report-table"><thead><tr><th>Student</th><th>Admission ID</th><th>Status</th><th>Teacher note</th></tr></thead><tbody>'
  +classStudents.map(s=>{
   const cur=subMap.get(s.id);
   const status=normalizeHomeworkStatus(cur?.status||'pending');
   return '<tr><td><strong>'+esc(s.full_name)+'</strong></td><td>'+esc(s.student_code||'—')+'</td><td><select data-hw-sub-student="'+esc(s.id)+'" aria-label="Homework status for '+esc(s.full_name)+'">'
    +['pending','submitted','missing','excused'].map(opt=>'<option value="'+opt+'"'+(status===opt?' selected':'')+'>'+opt[0].toUpperCase()+opt.slice(1)+'</option>').join('')
    +'</select></td><td><small class="muted">'+esc(cur?.submitted_at?('Updated '+new Date(cur.submitted_at).toLocaleDateString('en-GB')):'Not marked')+'</small></td></tr>';
  }).join('')
  +'</tbody></table>';
}
async function loadAcademicsBoard(){
 if(!profile)return;
 populateAcadClassOptions();
 const classId=$('acadClassSelect')?.value||'';
 const cached=loadCachedSchoolWeightings(profile.school_id);
 const cachedScale=loadCachedGradingScale(profile.school_id);
 if(cachedScale&&!acadWeightingsLoaded){
  activeGradingScale=normalizeGradingScale(cachedScale);
  gradingScaleDraft=normalizeGradingScale(cachedScale);
 }
 if(!classId){
  acadTimetables=[];acadAllTimetables=[];acadHomework=[];acadHomeworkSubmissions=[];acadStorageMode='supabase';
  acadWeightingsMap=mergeWeightingRecords([],cached);
  renderAcademicsBoard();
  return;
 }
 const json=await academicsApiFetch('/api/academics/board?classId='+encodeURIComponent(classId));
 acadTimetables=Array.isArray(json.timetables)?json.timetables:[];
 acadAllTimetables=Array.isArray(json.allTimetables)?json.allTimetables:acadTimetables;
 acadHomework=Array.isArray(json.homework)?json.homework:[];
 acadHomeworkSubmissions=Array.isArray(json.homeworkSubmissions)?json.homeworkSubmissions:[];
 acadSubjects=Array.isArray(json.subjects)?json.subjects:[];
 acadSubjectAssignments=Array.isArray(json.subjectAssignments)?json.subjectAssignments:[];
 acadStorageMode=json.storage||'supabase';
 acadWeightingsMap=mergeWeightingRecords(json.weightings||[],cached);
 acadWeightingsStorage=json.weightingsStorage||'supabase';
 if(json.gradingScale){
  activeGradingScale=normalizeGradingScale(json.gradingScale);
  gradingScaleDraft=normalizeGradingScale(json.gradingScale);
  saveCachedGradingScale(profile.school_id,activeGradingScale);
 }
 acadWeightingsLoaded=true;
 renderAcademicsBoard();
 renderClasses();
 const resClassId=$('resultClass')?.value||'';
 if(resClassId&&resClassId===classId){
  applyClassWeightingToResultsForm(resClassId,{overwriteMax:!activeResultId});
 }
}
function renderAcademicsBoard(){
 const ttBoard=$('acadTimetableBoard'),hwList=$('acadHomeworkList');
 const classId=$('acadClassSelect')?.value||'';
 setGradeWeightingInputs(getActiveClassWeighting(classId));
 renderGradeWeightingsClassOverview();
 renderSubjectsPanel();
 renderGradingScaleEditor();
 const myName=String(profile?.full_name||'').trim().toLowerCase();
 const visibleTimetables=acadTimetableView==='my'
  ?acadAllTimetables.filter(x=>(x.teacher_id&&x.teacher_id===user?.id)||(myName&&String(x.teacher_name||'').trim().toLowerCase()===myName))
  :acadTimetables;
 if($('acadTimetableCount'))$('acadTimetableCount').textContent=visibleTimetables.length+' period'+(visibleTimetables.length===1?'':'s');
 if($('acadHomeworkCount'))$('acadHomeworkCount').textContent=acadHomework.length+' assignment'+(acadHomework.length===1?'':'s');
 const fallbackNotice=acadStorageMode==='preview_fallback'
  ?'<div class="message warning" style="grid-column:1/-1;margin-bottom:8px">Timetable &amp; Homework database tables are not installed yet in this Supabase environment. Entries shown here are stored in temporary server memory and may reset on restart.</div>'
  :'';
 if(ttBoard){
  if(!classId&&acadTimetableView==='class'){
   ttBoard.innerHTML='<p class="muted">Choose a class to manage its weekly timetable.</p>';
  }else{
   const classNameById=new Map(classes.map(c=>[c.id,c.name]));
   ttBoard.innerHTML=fallbackNotice+WEEK_DAYS.map(day=>{
    const items=visibleTimetables.filter(x=>x.day_of_week===day).sort((a,b)=>String(a.start_time||'').localeCompare(String(b.start_time||'')));
    return '<div class="sf-tt-day-col"><h4>'+esc(day)+'</h4>'
     +(items.length
      ?items.map(it=>{
       const clsTag=acadTimetableView==='my'?'<small class="muted">'+esc(classNameById.get(it.class_id)||'Class')+'</small>':'';
       const meta=[it.teacher_name,it.room?('Room: '+it.room):''].filter(Boolean).join(' · ');
       return '<div class="sf-tt-slot"><div class="sf-tt-time sf-num">'+esc(it.start_time)+' – '+esc(it.end_time)+'</div><strong>'+esc(it.subject)+'</strong>'+clsTag+(meta?'<small class="muted">'+esc(meta)+'</small>':'')+'<div class="row-tight" style="gap:6px;margin-top:4px"><button type="button" class="secondary btn-sm" data-edit-tt="'+esc(it.id)+'">Edit</button><button type="button" class="sf-tt-del" data-del-tt="'+esc(it.id)+'" aria-label="Remove period">Remove</button></div></div>';
      }).join('')
      :'<p class="muted" style="font-size:12px;margin:4px 0 0">No periods set</p>')
     +'</div>';
   }).join('');
  }
 }
 if(hwList){
  const classStudents=students.filter(s=>s.class_id===classId&&s.active!==false&&(s.admission_status||'admitted')==='admitted');
  const studentIds=classStudents.map(s=>s.id);
  hwList.innerHTML=acadHomework.length
   ?acadHomework.map(hw=>{
    const subs=acadHomeworkSubmissions.filter(x=>x.homework_id===hw.id);
    const prog=computeHomeworkProgress(studentIds,subs);
    const overdue=isHomeworkOverdue(hw.due_date);
    return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(hw.subject)+' · '+esc(hw.title)+'</strong>'+(overdue?' <span class="status" style="border-color:#fca5a5;color:#b91c1c">Past due</span>':'')+'<br><small>Due: <strong class="sf-num">'+esc(hw.due_date)+'</strong>'+(hw.posted_by_name?' · Posted by '+esc(hw.posted_by_name):'')+(studentIds.length?' · <span class="sf-num">'+prog.submitted+'/'+prog.total+' submitted</span>':'')+'</small>'+(hw.instructions?'<br><small>'+esc(hw.instructions)+'</small>':'')+'</div><div class="row-tight" style="flex-wrap:wrap;gap:6px"><button type="button" class="secondary btn-sm" data-subs-hw="'+esc(hw.id)+'">Submissions</button><button type="button" class="secondary btn-sm" data-edit-hw="'+esc(hw.id)+'">Edit</button><button type="button" class="secondary btn-sm" data-del-hw="'+esc(hw.id)+'">Delete</button></div></div>';
   }).join('')
   :'<p class="muted">No homework assignments posted for this class yet.</p>';
 }
 renderHomeworkSubmissionsPanel();
}
// Subject Catalogue & Assignments Events
$('subjectAddForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.currentTarget;busy(form,true);
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{
    action:'add_subject',
    name:($('subjectNameInput')?.value||'').trim(),
    code:($('subjectCodeInput')?.value||'').trim(),
    category:$('subjectCategorySelect')?.value||'core'
   }
  });
  form.reset();
  await loadAcademicsBoard();
  msg('Subject added to school catalogue.','success');
 }catch(err){msg(err.message||'Could not add subject.','error')}
 finally{busy(form,false)}
});
['seedPrimarySubjectsBtn','seedSecondarySubjectsBtn'].forEach(btnId=>{
 $(btnId)?.addEventListener('click',async()=>{
  const preset=btnId==='seedPrimarySubjectsBtn'?'primary':'secondary';
  const btn=$(btnId);btn.disabled=true;
  try{
   const json=await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'seed_subjects',preset}});
   await loadAcademicsBoard();
   msg('Added '+(json.addedCount||0)+' starter '+(preset==='primary'?'Primary':'Secondary')+' subjects.','success');
  }catch(err){msg(err.message||'Could not seed subjects.','error')}
  finally{btn.disabled=false}
 });
});
$('schoolSubjectsList')?.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-del-subject]');
 if(!btn)return;
 btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'delete_subject',id:btn.dataset.delSubject}});
  await loadAcademicsBoard();
  msg('Subject removed from catalogue.','');
 }catch(err){msg(err.message||'Could not delete subject.','error');btn.disabled=false}
});
$('subjectAssignForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('acadClassSelect')?.value||'';
 const subjectId=$('assignSubjectSelect')?.value||'';
 const teacherId=$('assignTeacherSelect')?.value||null;
 if(!classId||!subjectId){msg('Choose both a class and a subject.','error');return}
 const form=e.currentTarget;busy(form,true);
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{action:'assign_subject_teacher',classId,subjectId,teacherId}
  });
  await loadAcademicsBoard();
  msg('Subject teacher assignment saved.','success');
 }catch(err){msg(err.message||'Could not assign subject teacher.','error')}
 finally{busy(form,false)}
});
$('classSubjectAssignmentsList')?.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-del-subject-assign]');
 if(!btn)return;
 btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'remove_subject_assignment',id:btn.dataset.delSubjectAssign}});
  await loadAcademicsBoard();
  msg('Subject assignment removed.','');
 }catch(err){msg(err.message||'Could not remove assignment.','error');btn.disabled=false}
});
// School Grading Scale Events
$('gradingScalePanel')?.addEventListener('click',e=>{
 const pBtn=e.target.closest('button[data-gs-preset]');
 if(!pBtn)return;
 const preset=GRADING_SCALE_PRESETS[pBtn.dataset.gsPreset];
 if(!preset)return;
 gradingScaleDraft=normalizeGradingScale({name:preset.name,bands:preset.bands});
 renderGradingScaleEditor();
 if($('gradingScaleStatus'))$('gradingScaleStatus').textContent='Preset loaded ('+preset.name+'). Click Save grading scale to apply.';
});
$('gradingScaleEditorWrap')?.addEventListener('input',e=>{
 const idx=Number(e.target?.dataset?.gsIdx);
 const field=e.target?.dataset?.gsField;
 if(!Number.isInteger(idx)||!field||!gradingScaleDraft.bands[idx])return;
 gradingScaleDraft.bands[idx][field]=field==='minScore'?Number(e.target.value||0):String(e.target.value||'');
});
$('saveGradingScaleBtn')?.addEventListener('click',async()=>{
 const check=validateGradingScale(gradingScaleDraft);
 if(!check.ok){msg(check.error,'error');return}
 const btn=$('saveGradingScaleBtn');btn.disabled=true;
 try{
  const json=await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{action:'save_grading_scale',name:check.name,bands:check.bands}
  });
  activeGradingScale=normalizeGradingScale(json.gradingScale||{name:check.name,bands:check.bands});
  gradingScaleDraft=normalizeGradingScale(activeGradingScale);
  saveCachedGradingScale(profile.school_id,activeGradingScale);
  renderGradingScaleEditor();
  renderGradeWeightingsLiveState();
  if($('gradingScaleStatus'))$('gradingScaleStatus').textContent='Saved! Applied across Results, Broadsheet, and Report Cards.';
  msg('School grading scale saved ('+activeGradingScale.name+').','success');
 }catch(err){msg(err.message||'Could not save grading scale.','error')}
 finally{btn.disabled=false}
});
$('resetGradingScaleBtn')?.addEventListener('click',async()=>{
 const btn=$('resetGradingScaleBtn');btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'reset_grading_scale'}});
  activeGradingScale=normalizeGradingScale(DEFAULT_GRADING_SCALE);
  gradingScaleDraft=normalizeGradingScale(DEFAULT_GRADING_SCALE);
  saveCachedGradingScale(profile.school_id,null);
  renderGradingScaleEditor();
  renderGradeWeightingsLiveState();
  if($('gradingScaleStatus'))$('gradingScaleStatus').textContent='Reset to Nigerian Standard (A–F).';
  msg('Grading scale reset to Nigerian Standard (A–F).','success');
 }catch(err){msg(err.message||'Could not reset grading scale.','error')}
 finally{btn.disabled=false}
});
// Timetable View Toggle, Staff Sync, Edit, Print & Conflict Check
document.querySelectorAll('button[data-tt-view]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  acadTimetableView=btn.dataset.ttView==='my'?'my':'class';
  document.querySelectorAll('button[data-tt-view]').forEach(b=>b.classList.toggle('active',b.dataset.ttView===acadTimetableView));
  renderAcademicsBoard();
 });
});
$('ttTeacherSelect')?.addEventListener('change',e=>{
 const opt=e.target.selectedOptions?.[0];
 if(opt?.dataset?.name&&$('ttTeacher'))$('ttTeacher').value=opt.dataset.name;
});
$('ttCancelEditBtn')?.addEventListener('click',()=>{
 resetTimetableEditMode();
 $('timetableForm')?.reset();
 if($('ttStart'))$('ttStart').value='08:00';
 if($('ttEnd'))$('ttEnd').value='08:45';
});
$('printTimetableBtn')?.addEventListener('click',async()=>{
 const classId=$('acadClassSelect')?.value||'';
 const cls=classes.find(c=>c.id===classId);
 const myName=String(profile?.full_name||'').trim().toLowerCase();
 const entries=acadTimetableView==='my'
  ?acadAllTimetables.filter(x=>(x.teacher_id&&x.teacher_id===user?.id)||(myName&&String(x.teacher_name||'').trim().toLowerCase()===myName))
  :acadTimetables;
 const title=acadTimetableView==='my'?((profile?.full_name||'My')+' Weekly Schedule'):((cls?.name||'Class')+' Weekly Timetable');
 const html=buildPrintableTimetableHtml({
  schoolName:(schoolDisplayName||profile?.schools?.name||'SchoolFlow').trim(),
  title,
  entries
 });
 try{
  await printHtmlDocument({title,bodyHtml:html});
 }catch(err){msg(err.message||'Could not open timetable print preview.','error')}
});
[
 ['gwTestsInput','gwTestsRange','testsPct'],
 ['gwHomeworkInput','gwHomeworkRange','homeworkPct'],
 ['gwExamsInput','gwExamsRange','examsPct'],
].forEach(([numId,rangeId,key])=>{
 $(numId)?.addEventListener('input',e=>{
  const val=Math.max(0,Math.min(100,Math.round(Number(e.target.value||0))));
  gwDraft[key]=Number.isFinite(val)?val:0;
  if($(rangeId))$(rangeId).value=String(gwDraft[key]);
  renderGradeWeightingsLiveState();
 });
 $(rangeId)?.addEventListener('input',e=>{
  const val=Math.max(0,Math.min(100,Math.round(Number(e.target.value||0))));
  gwDraft[key]=Number.isFinite(val)?val:0;
  if($(numId))$(numId).value=String(gwDraft[key]);
  renderGradeWeightingsLiveState();
 });
});
$('gradeWeightingsPanel')?.addEventListener('click',e=>{
 const presetBtn=e.target.closest('button[data-gw-preset]');
 if(presetBtn){
  const parts=String(presetBtn.dataset.gwPreset||'').split(',').map(Number);
  if(parts.length===3&&parts.every(Number.isFinite)){
   setGradeWeightingInputs({testsPct:parts[0],homeworkPct:parts[1],examsPct:parts[2]});
  }
  return;
 }
 const selBtn=e.target.closest('button[data-gw-select-class]');
 if(selBtn&&$('acadClassSelect')){
  $('acadClassSelect').value=selBtn.dataset.gwSelectClass;
  loadAcademicsBoard().catch(err=>msg(err.message||'Could not load class academics.','error'));
  $('gradeWeightingsPanel')?.scrollIntoView({behavior:'smooth',block:'start'});
 }
});
$('gradeWeightingsForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('acadClassSelect')?.value||'';
 if(!classId){msg('Choose a class first.','error');return}
 const check=validateGradeWeighting(gwDraft);
 if(!check.ok){msg(check.error,'error');return}
 const form=e.currentTarget;busy(form,true);
 try{
  const json=await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{
    action:'save_grade_weighting',
    classId,
    testsPct:check.testsPct,
    homeworkPct:check.homeworkPct,
    examsPct:check.examsPct,
   }
  });
  const saved=json.weighting||{
   class_id:classId,
   tests_pct:check.testsPct,
   homework_pct:check.homeworkPct,
   exams_pct:check.examsPct,
   updated_at:new Date().toISOString(),
  };
  acadWeightingsMap.set(classId,saved);
  saveCachedClassWeighting(profile.school_id,classId,saved);
  renderGradeWeightingsLiveState();
  renderGradeWeightingsClassOverview();
  if($('resultClass')?.value===classId){
   applyClassWeightingToResultsForm(classId,{overwriteMax:!activeResultId});
  }
  const clsName=classes.find(c=>c.id===classId)?.name||'class';
  msg('Saved grade weightings for '+clsName+' ('+formatWeightingSummary(saved)+').','success');
 }catch(err){msg(err.message||'Could not save grade weightings.','error')}
 finally{busy(form,false)}
});
$('gwResetBtn')?.addEventListener('click',async()=>{
 const classId=$('acadClassSelect')?.value||'';
 if(!classId){msg('Choose a class first.','error');return}
 const btn=$('gwResetBtn');
 btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{action:'reset_grade_weighting',classId}
  });
  acadWeightingsMap.delete(classId);
  saveCachedClassWeighting(profile.school_id,classId,null);
  setGradeWeightingInputs(DEFAULT_GRADE_WEIGHTING);
  renderGradeWeightingsClassOverview();
  if($('resultClass')?.value===classId){
   applyClassWeightingToResultsForm(classId,{overwriteMax:!activeResultId});
  }
  msg('Reset class weightings to 20% Tests · 20% Homework · 60% Exams.','success');
 }catch(err){msg(err.message||'Could not reset grade weightings.','error')}
 finally{btn.disabled=false}
});
$('acadClassSelect')?.addEventListener('change',()=>{
 activeSubmissionsHwId='';
 resetTimetableEditMode();
 resetHomeworkEditMode();
 loadAcademicsBoard().catch(e=>msg(e.message||'Could not load class timetable.','error'));
});
$('timetableForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('acadClassSelect')?.value||'';
 if(!classId){msg('Choose a class first.','error');return}
 const editId=($('ttEditId')?.value||'').trim();
 const payload={
  class_id:classId,
  day_of_week:$('ttDay')?.value||'Monday',
  start_time:$('ttStart')?.value||'08:00',
  end_time:$('ttEnd')?.value||'08:45',
  subject:($('ttSubject')?.value||'').trim(),
  teacher_id:$('ttTeacherSelect')?.value||null,
  teacher_name:($('ttTeacher')?.value||'').trim(),
  room:($('ttRoom')?.value||'').trim()
 };
 const conflicts=detectTimetableConflicts(acadAllTimetables,payload,{excludeId:editId||null});
 const conflictEl=$('ttConflictNotice');
 if(conflicts.length){
  if(conflictEl){conflictEl.textContent=conflicts[0].message;conflictEl.classList.remove('hidden');}
  msg(conflicts[0].message,'error');
  return;
 }
 conflictEl?.classList.add('hidden');
 const form=e.currentTarget;busy(form,true);
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{
    action:editId?'update_timetable':'add_timetable',
    ...(editId?{id:editId}:{}),
    classId,
    dayOfWeek:payload.day_of_week,
    startTime:payload.start_time,
    endTime:payload.end_time,
    subject:payload.subject,
    teacherId:payload.teacher_id,
    teacherName:payload.teacher_name,
    room:payload.room
   }
  });
  resetTimetableEditMode();
  if($('ttSubject'))$('ttSubject').value='';
  if($('ttRoom'))$('ttRoom').value='';
  await loadAcademicsBoard();
  msg(editId?'Timetable period updated.':'Timetable period added.','success');
 }catch(err){
  if(conflictEl){conflictEl.textContent=err.message||'Could not save period.';conflictEl.classList.remove('hidden');}
  msg(err.message||'Could not save period.','error');
 }
 finally{busy(form,false)}
});
$('acadTimetableBoard')?.addEventListener('click',async e=>{
 const editBtn=e.target.closest('button[data-edit-tt]');
 if(editBtn){
  const item=acadAllTimetables.find(x=>x.id===editBtn.dataset.editTt)||acadTimetables.find(x=>x.id===editBtn.dataset.editTt);
  if(!item)return;
  if($('acadClassSelect')&&item.class_id&&$('acadClassSelect').value!==item.class_id){
   $('acadClassSelect').value=item.class_id;
  }
  if($('ttEditId'))$('ttEditId').value=item.id;
  if($('ttDay'))$('ttDay').value=item.day_of_week||'Monday';
  if($('ttStart'))$('ttStart').value=item.start_time||'08:00';
  if($('ttEnd'))$('ttEnd').value=item.end_time||'08:45';
  if($('ttSubject'))$('ttSubject').value=item.subject||'';
  if($('ttTeacherSelect'))$('ttTeacherSelect').value=item.teacher_id||'';
  if($('ttTeacher'))$('ttTeacher').value=item.teacher_name||'';
  if($('ttRoom'))$('ttRoom').value=item.room||'';
  if($('ttSubmitBtn'))$('ttSubmitBtn').textContent='Update period';
  $('ttCancelEditBtn')?.classList.remove('hidden');
  $('timetableForm')?.scrollIntoView({behavior:'smooth',block:'center'});
  return;
 }
 const btn=e.target.closest('button[data-del-tt]');
 if(!btn)return;
 btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'delete_timetable',id:btn.dataset.delTt}});
  await loadAcademicsBoard();
  msg('Period removed from timetable.','');
 }catch(err){msg(err.message||'Could not remove period.','error');btn.disabled=false}
});
$('hwCancelEditBtn')?.addEventListener('click',()=>{
 resetHomeworkEditMode();
 if($('hwTitle'))$('hwTitle').value='';
 if($('hwInstructions'))$('hwInstructions').value='';
});
$('homeworkForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const classId=$('acadClassSelect')?.value||'';
 if(!classId){msg('Choose a class first.','error');return}
 const editId=($('hwEditId')?.value||'').trim();
 const form=e.currentTarget;busy(form,true);
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{
    action:editId?'update_homework':'add_homework',
    ...(editId?{id:editId}:{}),
    classId,
    subject:($('hwSubject')?.value||'').trim(),
    title:($('hwTitle')?.value||'').trim(),
    dueDate:$('hwDueDate')?.value||'',
    instructions:($('hwInstructions')?.value||'').trim()
   }
  });
  resetHomeworkEditMode();
  if($('hwTitle'))$('hwTitle').value='';
  if($('hwInstructions'))$('hwInstructions').value='';
  await loadAcademicsBoard();
  msg(editId?'Homework updated.':'Homework posted to class and visible to parents.','success');
 }catch(err){msg(err.message||'Could not save homework.','error')}
 finally{busy(form,false)}
});
$('acadHomeworkList')?.addEventListener('click',async e=>{
 const subsBtn=e.target.closest('button[data-subs-hw]');
 if(subsBtn){
  activeSubmissionsHwId=subsBtn.dataset.subsHw;
  renderHomeworkSubmissionsPanel();
  $('hwSubmissionsPanel')?.scrollIntoView({behavior:'smooth',block:'nearest'});
  return;
 }
 const editBtn=e.target.closest('button[data-edit-hw]');
 if(editBtn){
  const hw=acadHomework.find(x=>x.id===editBtn.dataset.editHw);
  if(!hw)return;
  if($('hwEditId'))$('hwEditId').value=hw.id;
  if($('hwSubject'))$('hwSubject').value=hw.subject||'';
  if($('hwTitle'))$('hwTitle').value=hw.title||'';
  if($('hwDueDate'))$('hwDueDate').value=hw.due_date||'';
  if($('hwInstructions'))$('hwInstructions').value=hw.instructions||'';
  if($('hwSubmitBtn'))$('hwSubmitBtn').textContent='Update homework';
  $('hwCancelEditBtn')?.classList.remove('hidden');
  $('homeworkForm')?.scrollIntoView({behavior:'smooth',block:'center'});
  return;
 }
 const btn=e.target.closest('button[data-del-hw]');
 if(!btn)return;
 btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{method:'POST',body:{action:'delete_homework',id:btn.dataset.delHw}});
  if(activeSubmissionsHwId===btn.dataset.delHw)activeSubmissionsHwId='';
  await loadAcademicsBoard();
  msg('Homework assignment deleted.','');
 }catch(err){msg(err.message||'Could not delete homework.','error');btn.disabled=false}
});
$('hwCloseSubmissionsBtn')?.addEventListener('click',()=>{activeSubmissionsHwId='';renderHomeworkSubmissionsPanel();});
$('hwSubmissionsRows')?.addEventListener('change',async e=>{
 const sel=e.target.closest('select[data-hw-sub-student]');
 if(!sel||!activeSubmissionsHwId)return;
 const studentId=sel.dataset.hwSubStudent;
 const status=sel.value;
 sel.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{action:'save_homework_submission',homeworkId:activeSubmissionsHwId,studentId,status}
  });
  const idx=acadHomeworkSubmissions.findIndex(x=>x.homework_id===activeSubmissionsHwId&&x.student_id===studentId);
  const updated={homework_id:activeSubmissionsHwId,student_id:studentId,status,submitted_at:status==='submitted'?new Date().toISOString():null};
  if(idx>=0)acadHomeworkSubmissions[idx]={...acadHomeworkSubmissions[idx],...updated};
  else acadHomeworkSubmissions.push(updated);
  renderAcademicsBoard();
 }catch(err){msg(err.message||'Could not update submission status.','error')}
 finally{sel.disabled=false}
});
$('hwBulkSubmitBtn')?.addEventListener('click',async()=>{
 if(!activeSubmissionsHwId)return;
 const hw=acadHomework.find(x=>x.id===activeSubmissionsHwId);
 if(!hw)return;
 const classStudents=students.filter(s=>s.class_id===hw.class_id&&s.active!==false&&(s.admission_status||'admitted')==='admitted');
 if(!classStudents.length)return;
 const btn=$('hwBulkSubmitBtn');btn.disabled=true;
 try{
  await academicsApiFetch('/api/academics/board',{
   method:'POST',
   body:{action:'bulk_homework_submissions',homeworkId:hw.id,studentIds:classStudents.map(s=>s.id),status:'submitted'}
  });
  await loadAcademicsBoard();
  msg('Marked all '+classStudents.length+' students as submitted.','success');
 }catch(err){msg(err.message||'Could not bulk update submissions.','error')}
 finally{btn.disabled=false}
});
// Optional AI Teaching Studio (Lesson Plan & Quiz Generator)
$('aiAcademicTask')?.addEventListener('change',()=>{
 const isQuiz=$('aiAcademicTask')?.value==='quiz';
 $('aiDurationField')?.classList.toggle('hidden',isQuiz);
 $('aiCountField')?.classList.toggle('hidden',!isQuiz);
});
$('aiAcademicForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const task=$('aiAcademicTask')?.value||'lesson_plan';
 const subject=($('aiAcademicSubject')?.value||'').trim();
 const topic=($('aiAcademicTopic')?.value||'').trim();
 const classId=$('acadClassSelect')?.value||'';
 const cls=classes.find(c=>c.id===classId);
 const outEl=$('aiAcademicOutput');
 const form=e.currentTarget;busy(form,true);
 try{
  const json=await academicsApiFetch('/api/ai/academic',{
   method:'POST',
   body:{
    task,
    subject,
    topic,
    className:cls?.name||'',
    durationMinutes:Number($('aiAcademicDuration')?.value||40),
    questionCount:Number($('aiAcademicCount')?.value||5)
   }
  });
  const d=json.data||{};
  latestAiAcademicDraft={task,subject,topic,classId,data:d};
  if(outEl){
   if(task==='lesson_plan'){
    outEl.innerHTML='<div class="sf-ai-box-head"><strong>'+esc(d.title||topic)+' ('+esc(String(d.durationMinutes||40))+' mins)</strong><button type="button" class="secondary btn-sm" id="aiPostHomeworkBtn">Post homework idea to class</button></div>'
     +'<div><strong>Learning objectives</strong><ul>'+(d.objectives||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>'
     +'<p><strong>Starter:</strong> '+esc(d.starterActivity||'')+'</p>'
     +'<div><strong>Teaching steps</strong><ol>'+(d.teachingSteps||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol></div>'
     +'<p><strong>Class activity:</strong> '+esc(d.classActivity||'')+'</p>'
     +'<p><strong>Homework idea:</strong> '+esc(d.homeworkIdea||'')+'</p>';
   }else{
    outEl.innerHTML='<div class="sf-ai-box-head"><strong>'+esc(d.title||topic)+'</strong><button type="button" class="secondary btn-sm" id="aiPostHomeworkBtn">Post quiz as homework</button></div>'
     +'<p class="muted">'+esc(d.instructions||'')+'</p>'
     +'<ol>'+(d.questions||[]).map(q=>'<li><strong>'+esc(q.question||'')+'</strong>'+(Array.isArray(q.options)&&q.options.length?'<br><small>'+q.options.map(o=>esc(o)).join(' · ')+'</small>':'')+'<br><small class="muted">Answer: <strong>'+esc(q.answer||'')+'</strong>'+(q.explanation?' — '+esc(q.explanation):'')+'</small></li>').join('')+'</ol>';
   }
   outEl.classList.remove('hidden');
   outEl.querySelector('#aiPostHomeworkBtn')?.addEventListener('click',()=>{
    if($('hwSubject'))$('hwSubject').value=subject;
    if($('hwTitle'))$('hwTitle').value=(d.title||topic).slice(0,150);
    if($('hwInstructions')){
     $('hwInstructions').value=task==='lesson_plan'
      ?String(d.homeworkIdea||'').slice(0,780)
      :(d.questions||[]).map((q,i)=>`${i+1}. ${q.question}${Array.isArray(q.options)&&q.options.length?' ('+q.options.join(' / ')+')':''}`).join('\n').slice(0,780);
    }
    $('homeworkForm')?.scrollIntoView({behavior:'smooth',block:'center'});
    msg('Copied AI draft into Homework form. Review the due date and click Post homework to class.','success');
   });
  }
 }catch(err){msg(err.message||'Could not generate AI teaching draft.','error')}
 finally{busy(form,false)}
});

// --- Instant Gate Check-In & QR Code Attendance Scanner ---
let qrScannerController=null;
let qrScannerOpen=false;
let qrScanScope='gate'; // 'gate' (all classes) | 'class' (current register class)
let qrScanStatus='auto'; // 'auto' (cutoff-based) | 'present' | 'late'
let qrGateCutoffTime=DEFAULT_GATE_LATE_CUTOFF;
let qrSoundEnabled=true;
let qrSessionScans=[];
let qrScanSeq=0;
const qrGateCheckedIn=new Map(); // studentId -> { status, classId, date, sessionId, recordId }
const qrScanCooldowns=new Map();
const QR_SCAN_COOLDOWN_MS=2500;
let qrViewportFlashTimer=null;

function loadSavedGateCutoff(){
 try{
  const key='sf_gate_cutoff_v1_'+(profile?.school_id||'default');
  const raw=window.localStorage?.getItem(key)||'';
  return normalizeGateCutoffTime(raw,DEFAULT_GATE_LATE_CUTOFF);
 }catch{
  return DEFAULT_GATE_LATE_CUTOFF;
 }
}

function saveGateCutoff(val){
 const normalized=normalizeGateCutoffTime(val,DEFAULT_GATE_LATE_CUTOFF);
 qrGateCutoffTime=normalized;
 try{
  const key='sf_gate_cutoff_v1_'+(profile?.school_id||'default');
  window.localStorage?.setItem(key,normalized);
 }catch{
  // ignore storage quota errors
 }
 return normalized;
}

function getQrAccessibleSchoolStudents(){
 const allActive=students.filter(s=>s.active&&(s.admission_status||'admitted')==='admitted');
 if(profile?.role==='teacher'){
  const assignedIds=new Set(classes.filter(c=>c.teacher_id===user?.id).map(c=>c.id));
  if(assignedIds.size)return allActive.filter(s=>assignedIds.has(s.class_id));
 }
 return allActive;
}

function getQrSelectedClassInfo(){
 const classId=$('registerClass')?.value||'';
 const date=(qrScanScope==='gate'?today():($('registerDate')?.value||today()));
 const cls=classes.find(c=>c.id===classId)||null;
 const classStudents=classId?getRegisterStudents(classId):[];
 const gateStudents=getQrAccessibleSchoolStudents();
 const schoolName=(schoolDisplayName||profile?.schools?.name||'SchoolFlow').trim();
 return {classId,date,cls,className:cls?.name||'Selected class',classStudents,gateStudents,schoolName};
}

function syncQrCutoffHud(){
 const wrap=$('qrGateCutoffWrap');
 const input=$('qrGateCutoffInput');
 const hint=$('qrGateCutoffHint');
 if(wrap)wrap.classList.toggle('hidden',qrScanStatus!=='auto');
 if(input&&input.value!==qrGateCutoffTime)input.value=qrGateCutoffTime;
 if(hint){
  if(qrScanStatus==='auto'){
   const resolved=resolveGateCheckinStatus({mode:'auto',lateCutoffTime:qrGateCutoffTime});
   hint.textContent=resolved.status==='late'
    ?`Auto · Past ${resolved.cutoff} → Late`
    :`Auto · Before ${resolved.cutoff} → Present`;
  }else if(qrScanStatus==='late'){
   hint.textContent='Manual · Marking Late';
  }else{
   hint.textContent='Manual · Marking Present';
  }
 }
}

function syncQrScopeAndStatusButtons(){
 const hasClass=Boolean($('registerClass')?.value);
 document.querySelectorAll('[data-qr-scope]').forEach(btn=>{
  const isScope=btn.dataset.qrScope===qrScanScope;
  btn.classList.toggle('is-active',isScope);
  btn.setAttribute('aria-pressed',isScope?'true':'false');
  if(btn.dataset.qrScope==='class')btn.disabled=!hasClass;
 });
 document.querySelectorAll('[data-qr-status]').forEach(btn=>{
  const active=btn.dataset.qrStatus===qrScanStatus;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });
 const titleEl=$('qrScannerTitle');
 const subEl=$('qrScannerSub');
 if(titleEl)titleEl.textContent=qrScanScope==='gate'?'Instant gate check-in scanner':'Class QR attendance scanner';
 if(subEl){
  subEl.textContent=qrScanScope==='gate'
   ?'Scan any student\'s SchoolFlow QR badge at the gate to check them in across all classes.'
   :'Point your camera at a student\'s QR badge to mark attendance for the selected class.';
 }
 syncQrCutoffHud();
}

function updateQrProgressUi(){
 const {classId,date,className,classStudents,gateStudents}=getQrSelectedClassInfo();
 const ctxEl=$('qrScannerContext');
 if(ctxEl){
  ctxEl.textContent=qrScanScope==='gate'
   ?`School Gate (${gateStudents.length} active students) · ${date}`
   :`${className} · ${date}`;
 }
 const stats=computeGateSessionStats(qrSessionScans);
 const totalEl=$('qrGateTotalCount');
 const presEl=$('qrGatePresentCount');
 const lateEl=$('qrGateLateCount');
 if(totalEl)totalEl.textContent=String(stats.total);
 if(presEl)presEl.textContent=String(stats.presentCount);
 if(lateEl)lateEl.textContent=String(stats.lateCount);

 const progEl=$('qrMarkedProgress');
 if(progEl){
  if(qrScanScope==='gate'){
   const clsTxt=stats.uniqueClassesCount?` across ${stats.uniqueClassesCount} ${stats.uniqueClassesCount===1?'class':'classes'}`:'';
   progEl.textContent=`${stats.total} checked in${clsTxt}`;
  }else{
   const total=classStudents.length;
   const markedCount=classStudents.reduce((acc,s)=>acc+(marks[s.id]?1:0),0);
   progEl.textContent=`${markedCount} / ${total} marked`;
  }
 }
 const countEl=$('qrSessionCount');
 if(countEl)countEl.textContent=`${stats.total} checked in`;
 const exportBtn=$('qrExportGateCsvBtn');
 if(exportBtn)exportBtn.classList.toggle('hidden',stats.total===0);

 const logEl=$('qrScanLog');
 if(logEl){
  if(!qrSessionScans.length){
   logEl.innerHTML='<p class="muted" style="margin:0;font-size:13px">Ready at the gate. Hold any student\'s SchoolFlow QR badge in front of the camera or enter their admission ID.</p>';
  }else{
   logEl.innerHTML=qrSessionScans.map(item=>`<div class="sf-qr-log-item is-${esc(item.tone)}${item.undone?' is-undone':''}"><div><div class="sf-qr-log-name">${esc(item.name)}</div><div class="sf-qr-log-meta">${esc(item.meta)}</div></div><span class="sf-qr-log-badge">${esc(item.undone?'Undone':item.badge)}</span></div>`).join('');
  }
 }
 syncQrCutoffHud();
 return {classId,total:stats.total};
}

function flashQrViewport(kind){
 const vp=$('qrViewport');
 if(!vp)return;
 vp.classList.remove('is-flash-success','is-flash-error');
 void vp.offsetWidth;
 vp.classList.add(kind==='error'?'is-flash-error':'is-flash-success');
 if(qrViewportFlashTimer)clearTimeout(qrViewportFlashTimer);
 qrViewportFlashTimer=setTimeout(()=>{
  vp.classList.remove('is-flash-success','is-flash-error');
 },520);
}

function getSafeStudentAvatarHtml(student){
 const name=String(student?.full_name||'ST').trim();
 const initials=name.split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join('')||'ST';
 const rawUrl=String(student?.photo_url||'').trim();
 if(/^https?:\/\/|^data:image\/(png|jpeg|jpg|webp);base64,/i.test(rawUrl)){
  return `<img class="sf-qr-last-avatar" src="${esc(rawUrl)}" alt="" referrerpolicy="no-referrer">`;
 }
 return `<span class="sf-qr-last-avatar" aria-hidden="true">${esc(initials)}</span>`;
}

function setQrLastScanBanner(tone,title,detail='',{student=null,undoScanId=null}={}){
 const banner=$('qrLastScanBanner');
 if(!banner)return;
 banner.className='sf-qr-last-scan is-'+tone;
 const avatarHtml=student?getSafeStudentAvatarHtml(student):'';
 const undoBtnHtml=undoScanId?`<button type="button" class="sf-qr-undo-btn" data-qr-undo-id="${esc(String(undoScanId))}">Undo</button>`:'';
 banner.innerHTML=`<div class="sf-qr-last-card"><div class="sf-qr-last-main">${avatarHtml}<div class="sf-qr-last-text"><strong>${esc(title)}</strong>${detail?`<span>${esc(detail)}</span>`:''}</div></div>${undoBtnHtml}</div>`;
 banner.classList.remove('hidden');
}

function updateQrCameraOverlay(state,message,facingMode='environment',{torchSupported=false,torchEnabled=false}={}){
 const overlay=$('qrCameraOverlay');
 const textEl=$('qrCameraStateText');
 const toggleBtn=$('qrToggleCamBtn');
 const switchBtn=$('qrSwitchCamBtn');
 const flipBtn=$('qrFlipCamBtn');
 const flipLabel=$('qrFlipCamLabel');
 const torchBtn=$('qrTorchBtn');
 const videoEl=$('qrVideo');
 const vp=$('qrViewport');
 const isFront=facingMode==='user';
 const isBusy=state==='starting';
 const isUnavailable=state==='unavailable';

 if(textEl&&message)textEl.textContent=message;
 if(overlay)overlay.classList.toggle('is-hidden',state==='scanning');
 if(vp)vp.classList.toggle('is-scanning',state==='scanning');
 if(videoEl)videoEl.classList.toggle('is-front-camera',isFront);
 if(toggleBtn){
  toggleBtn.textContent=state==='scanning'?'Pause camera':isBusy?'Starting…':'Resume camera';
  toggleBtn.disabled=isBusy;
 }
 if(switchBtn){
  switchBtn.textContent=isBusy?'Switching…':isFront?'Camera: Front':'Camera: Rear';
  switchBtn.setAttribute('aria-pressed',isFront?'true':'false');
  switchBtn.disabled=isBusy||isUnavailable;
 }
 if(flipBtn){
  flipBtn.setAttribute('aria-pressed',isFront?'true':'false');
  flipBtn.setAttribute('aria-label',isFront?'Front camera active. Switch to rear camera':'Rear camera active. Switch to front camera');
  flipBtn.disabled=isBusy||isUnavailable;
  flipBtn.classList.toggle('hidden',isUnavailable);
 }
 if(flipLabel){
  flipLabel.textContent=isBusy?'Switching…':isFront?'Front · Flip to Rear':'Rear · Flip to Front';
 }
 if(torchBtn){
  const showTorch=Boolean(torchSupported)&&state==='scanning';
  torchBtn.classList.toggle('hidden',!showTorch);
  torchBtn.textContent=torchEnabled?'Flash: On':'Flash: Off';
  torchBtn.setAttribute('aria-pressed',torchEnabled?'true':'false');
 }
}

function formatScanTime(){
 try{
  return new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 }catch(_e){
  return '';
 }
}

async function saveGateAttendanceMark(student,status,date){
 const targetClassId=student?.class_id||'';
 if(!targetClassId||!date)throw new Error('Student is not assigned to a class yet.');
 const currentRegClass=$('registerClass')?.value||'';
 const currentRegDate=$('registerDate')?.value||today();
 const isCurrentRegister=(targetClassId===currentRegClass&&date===currentRegDate);

 if(isCurrentRegister){
  await saveSingleAttendanceMark(student.id,status);
  qrGateCheckedIn.set(student.id,{status,classId:targetClassId,date,sessionId:currentRegisterSession?.id||null,recordId:null});
  return {offline:typeof navigator!=='undefined'&&navigator.onLine===false};
 }

 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  enqueueOfflineAttMarks(targetClassId,date,[[student.id,status]],false);
  qrGateCheckedIn.set(student.id,{status,classId:targetClassId,date,sessionId:null,recordId:null});
  return {offline:true};
 }

 // Save directly to the student's class session without disturbing the open register's currentRegisterSession
 const prevRegSession=currentRegisterSession;
 try{
  const session=await ensureAttendanceSession(targetClassId,date);
  const {data,error}=await db.from('attendance_records').upsert(
   {session_id:session.id,student_id:student.id,status,marked_by:user.id,marked_at:new Date().toISOString()},
   {onConflict:'session_id,student_id'}
  ).select('id,student_id,status').single();
  if(error)throw error;
  qrGateCheckedIn.set(student.id,{status,classId:targetClassId,date,sessionId:session.id,recordId:data?.id||null});
  analyticsCentre.invalidate(['attendance']);
  loadAttendanceHistory().catch(()=>{});
  if(activeTab==='overview')renderWorkspaceOverview();
  return {offline:false,sessionId:session.id,recordId:data?.id||null};
 }catch(err){
  if(isLikelyNetworkError(err)){
   enqueueOfflineAttMarks(targetClassId,date,[[student.id,status]],false);
   qrGateCheckedIn.set(student.id,{status,classId:targetClassId,date,sessionId:null,recordId:null});
   return {offline:true};
  }
  throw err;
 }finally{
  if(prevRegSession&&prevRegSession.class_id===currentRegClass){
   currentRegisterSession=prevRegSession;
  }
 }
}

async function undoGateScan(scanId){
 const item=qrSessionScans.find(s=>String(s.scanId)===String(scanId)&&!s.undone);
 if(!item)return;
 item.undone=true;
 const saved=qrGateCheckedIn.get(item.studentId);
 qrGateCheckedIn.delete(item.studentId);
 const currentRegClass=$('registerClass')?.value||'';
 const currentRegDate=$('registerDate')?.value||today();
 try{
  if(item.classId===currentRegClass&&item.date===currentRegDate){
   await clearSingleAttendanceMark(item.studentId);
  }else if(saved?.sessionId&&typeof navigator!=='undefined'&&navigator.onLine!==false){
   await db.from('attendance_records').delete().eq('session_id',saved.sessionId).eq('student_id',item.studentId);
   analyticsCentre.invalidate(['attendance']);
   loadAttendanceHistory().catch(()=>{});
   if(activeTab==='overview')renderWorkspaceOverview();
  }
  setQrLastScanBanner('info',`Undid check-in for ${item.name}`,`${item.className} · ${item.date}`);
  showToast(`Undid gate check-in for ${item.name}.`,{type:'info',title:'Check-in undone',key:'qr-scan'});
 }catch(err){
  showToast(err?.message||'Could not undo check-in.',{type:'error',title:'Undo failed',key:'qr-scan'});
 }
 updateQrProgressUi();
}

async function handleDecodedQrValue(rawValue,{source='camera',bypassCooldown=false}={}){
 const cleaned=String(rawValue||'').trim();
 if(!cleaned)return;
 const now=Date.now();
 const dedupeKey=cleaned.toLowerCase();
 if(!bypassCooldown){
  const lastAt=qrScanCooldowns.get(dedupeKey)||0;
  if(now-lastAt<QR_SCAN_COOLDOWN_MS)return;
 }
 qrScanCooldowns.set(dedupeKey,now);
 if(qrScanCooldowns.size>160){
  for(const [k,ts] of qrScanCooldowns.entries()){
   if(now-ts>QR_SCAN_COOLDOWN_MS*4)qrScanCooldowns.delete(k);
  }
 }

 const {className,classStudents,gateStudents,date}=getQrSelectedClassInfo();
 const match=matchStudentFromQr(cleaned,classStudents,gateStudents,{scope:qrScanScope});
 const timeStr=formatScanTime();

 if(match.status==='matched'&&match.student){
  const stu=match.student;
  const stuClassName=classes.find(c=>c.id===stu.class_id)?.name||'Unassigned class';
  const resolved=resolveGateCheckinStatus({mode:qrScanStatus,lateCutoffTime:qrGateCutoffTime});
  const targetStatus=resolved.status;
  const targetLabel=formatAttStatusLabel(targetStatus);
  const currentRegClass=$('registerClass')?.value||'';
  const existingStatus=(stu.class_id===currentRegClass&&date===($('registerDate')?.value||today()))
   ?marks[stu.id]
   :qrGateCheckedIn.get(stu.id)?.status;
  const codeTag=stu.student_code?' · '+stu.student_code:'';

  if(existingStatus===targetStatus){
   flashQrViewport('success');
   if(qrSoundEnabled)playScanTone('info');
   setQrLastScanBanner('info',`${stu.full_name} already checked in (${targetLabel})`,`${stuClassName}${codeTag} · ${timeStr}`,{student:stu});
   showToast(`${stu.full_name} (${stuClassName}) is already marked ${targetLabel}.`,{type:'info',title:'Already checked in',key:'qr-scan'});
   return;
  }

  const scanId=++qrScanSeq;
  flashQrViewport('success');
  if(qrSoundEnabled)playScanTone('success');
  const reasonNote=qrScanStatus==='auto'?(targetStatus==='late'?`Past ${resolved.cutoff}`:`On time`):'Manual';
  setQrLastScanBanner(
   'success',
   `${stu.full_name} — ${targetLabel}`,
   `${stuClassName}${codeTag} · ${timeStr} · ${reasonNote}${navigator.onLine===false?' · Queued offline':''}`,
   {student:stu,undoScanId:scanId}
  );
  qrSessionScans.unshift({
   scanId,
   studentId:stu.id,
   classId:stu.class_id,
   className:stuClassName,
   studentCode:stu.student_code||'',
   date,
   time:timeStr,
   source,
   status:targetStatus,
   name:stu.full_name,
   meta:`${stuClassName}${stu.student_code?' · '+stu.student_code:''} · ${timeStr}${source==='photo'?' · Photo':source==='manual'?' · Manual':''}`,
   badge:targetLabel,
   tone:targetStatus==='late'?'late':'present',
   undone:false,
  });
  if(qrSessionScans.length>150)qrSessionScans.length=150;
  updateQrProgressUi();
  try{
   await saveGateAttendanceMark(stu,targetStatus,date);
  }catch(err){
   flashQrViewport('error');
   if(qrSoundEnabled)playScanTone('error');
   setQrLastScanBanner('error',`Could not save ${stu.full_name}`,err?.message||'Attendance save failed.',{student:stu});
   showToast(err?.message||'Could not save gate check-in.',{type:'error',title:'Check-in save failed',key:'qr-scan'});
  }
  updateQrProgressUi();
  return;
 }

 if(match.status==='wrong_class'&&match.student){
  const stu=match.student;
  const otherCls=classes.find(c=>c.id===stu.class_id)?.name||'another class';
  flashQrViewport('error');
  if(qrSoundEnabled)playScanTone('error');
  setQrLastScanBanner('error',`${stu.full_name} belongs to ${otherCls}`,`Switch to "School Gate (All classes)" above to check in students from any class.`,{student:stu});
  showToast(`${stu.full_name} is in ${otherCls}, not ${className}. Switch to School Gate mode to scan all classes.`,{type:'warning',title:'Wrong class badge',key:'qr-scan'});
  return;
 }

 flashQrViewport('error');
 if(qrSoundEnabled)playScanTone('error');
 setQrLastScanBanner('error','Unrecognized student badge',`No active student matched "${cleaned.slice(0,36)}".`);
 showToast('No active student matched that badge code.',{type:'error',title:'Badge not found',key:'qr-scan'});
}

function ensureQrScannerController(){
 if(qrScannerController)return qrScannerController;
 qrScannerController=createCameraQrScanner({
  videoEl:$('qrVideo'),
  overlayCanvasEl:$('qrOverlayCanvas'),
  onDecode:(value)=>{
   if(!qrScannerOpen)return;
   handleDecodedQrValue(value,{source:'camera'}).catch(err=>{
    showToast(err?.message||'Could not process scanned QR code.',{type:'error',title:'Scan error',key:'qr-scan'});
   });
  },
  onStateChange:({state,message,facingMode,torchSupported,torchEnabled})=>{
   updateQrCameraOverlay(state,message,facingMode,{torchSupported,torchEnabled});
  },
 });
 return qrScannerController;
}

function closeQrScannerModal(){
 qrScannerOpen=false;
 if(qrScannerController)qrScannerController.stop();
 const bd=$('qrScannerBackdrop');
 if(bd){
  bd.classList.add('hidden');
  bd.setAttribute('aria-hidden','true');
 }
}

async function openQrScannerModal({scope=null}={}){
 const hasClass=Boolean($('registerClass')?.value);
 const requestedScope=scope==='class'&&hasClass?'class':scope==='gate'?'gate':(hasClass&&activeTab==='attendance'?'class':'gate');
 qrScanScope=requestedScope;
 qrGateCutoffTime=loadSavedGateCutoff();

 const {classStudents,gateStudents}=getQrSelectedClassInfo();
 if(qrScanScope==='class'&&!classStudents.length){
  if(gateStudents.length){
   qrScanScope='gate';
  }else{
   showToast('No active admitted students found yet. Add students first to use the QR gate check-in scanner.',{type:'warning',title:'No students yet',key:'qr-open'});
   return;
  }
 }
 if(qrScanScope==='gate'&&!gateStudents.length){
  showToast('No active admitted students found yet. Add students first to use the QR gate check-in scanner.',{type:'warning',title:'No students yet',key:'qr-open'});
  return;
 }

 closeQrBadgesModal();
 if(typeof stopRosterInlineScanner==='function')stopRosterInlineScanner();
 qrScannerOpen=true;
 qrSessionScans=[];
 qrGateCheckedIn.clear();
 qrScanCooldowns.clear();
 const banner=$('qrLastScanBanner');
 if(banner)banner.classList.add('hidden');
 const manualInput=$('qrManualCodeInput');
 if(manualInput)manualInput.value='';

 syncQrScopeAndStatusButtons();
 updateQrProgressUi();

 const bd=$('qrScannerBackdrop');
 if(bd){
  bd.classList.remove('hidden');
  bd.setAttribute('aria-hidden','false');
 }
 updateQrCameraOverlay('starting','Requesting camera access…');
 const scanner=ensureQrScannerController();
 await scanner.start('environment');
}

function openAttendanceIdCardsModal(){
 const selected=getQrSelectedClassInfo();
 let targetStudents=[];
 if(selected.classId&&selected.classStudents.length){
  targetStudents=selected.classStudents;
 }else{
  targetStudents=getQrAccessibleStudents();
 }
 if(!targetStudents.length){
  showToast('Add or select a class with active admitted students to print Student ID Cards.',{type:'warning',title:'No students available',key:'id-cards'});
  return;
 }
 closeQrScannerModal();
 openStudentIdCardModal(targetStudents);
}

$('openQrScannerBtn')?.addEventListener('click',()=>{openQrScannerModal().catch(e=>showToast(e?.message||'Could not open QR scanner.',{type:'error',title:'QR scanner'}))});
$('openQrBadgesBtn')?.addEventListener('click',()=>{openAttendanceIdCardsModal()});
$('qrOpenBadgesFromScannerBtn')?.addEventListener('click',()=>{openAttendanceIdCardsModal()});
$('closeQrScannerBtn')?.addEventListener('click',closeQrScannerModal);
$('qrDoneBtn')?.addEventListener('click',closeQrScannerModal);
$('qrScannerBackdrop')?.addEventListener('click',e=>{if(e.target===$('qrScannerBackdrop'))closeQrScannerModal()});

document.querySelectorAll('[data-qr-scope]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const nextScope=btn.dataset.qrScope==='class'?'class':'gate';
  if(nextScope==='class'&&!$('registerClass')?.value){
   showToast('Select a class in the Attendance tab to use single-class mode.',{type:'info',title:'No class selected',key:'qr-mode'});
   return;
  }
  qrScanScope=nextScope;
  syncQrScopeAndStatusButtons();
  updateQrProgressUi();
  showToast(
   nextScope==='gate'
    ?'School Gate mode active — scan students from any class.'
    :'Single-class mode active — scanning only the selected class.',
   {type:'info',title:'Scanner scope updated',key:'qr-mode'}
  );
 });
});

document.querySelectorAll('[data-qr-status]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const raw=btn.dataset.qrStatus;
  const nextStatus=raw==='late'?'late':raw==='present'?'present':'auto';
  qrScanStatus=nextStatus;
  syncQrScopeAndStatusButtons();
  const label=nextStatus==='auto'?`Auto (Late after ${qrGateCutoffTime})`:formatAttStatusLabel(nextStatus);
  showToast('Scanned badges will now mark students as '+label+'.',{type:'info',title:'Check-in rule updated',key:'qr-mode'});
 });
});

$('qrGateCutoffInput')?.addEventListener('change',e=>{
 const next=saveGateCutoff(e.currentTarget.value);
 syncQrCutoffHud();
 showToast(`Gate late cutoff updated to ${next}.`,{type:'info',title:'Cutoff saved',key:'qr-mode'});
});

$('qrLastScanBanner')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-qr-undo-id]');
 if(!btn)return;
 undoGateScan(btn.dataset.qrUndoId);
});

$('qrExportGateCsvBtn')?.addEventListener('click',()=>{
 const {schoolName,date}=getQrSelectedClassInfo();
 const csv=buildGateCheckinCsv(qrSessionScans,{schoolName,date});
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download=`schoolflow-gate-checkins-${date||today()}.csv`;
 document.body.appendChild(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
 showToast('Downloaded gate check-in CSV log.',{type:'success',title:'CSV exported',key:'qr-export'});
});

$('qrToggleCamBtn')?.addEventListener('click',async()=>{
 const scanner=ensureQrScannerController();
 if(scanner.isRunning()){
  scanner.stop();
 }else{
  await scanner.start(scanner.getFacingMode());
 }
});

$('qrSwitchCamBtn')?.addEventListener('click',async()=>{
 const scanner=ensureQrScannerController();
 await scanner.toggleCamera();
});

$('qrFlipCamBtn')?.addEventListener('click',async()=>{
 const scanner=ensureQrScannerController();
 await scanner.toggleCamera();
});

$('qrTorchBtn')?.addEventListener('click',async()=>{
 const scanner=ensureQrScannerController();
 await scanner.toggleTorch();
});

$('qrSoundToggleBtn')?.addEventListener('click',()=>{
 qrSoundEnabled=!qrSoundEnabled;
 const btn=$('qrSoundToggleBtn');
 if(btn){
  btn.textContent=qrSoundEnabled?'Sound: On':'Sound: Off';
  btn.setAttribute('aria-pressed',qrSoundEnabled?'true':'false');
 }
});

$('qrPhotoFileInput')?.addEventListener('change',async e=>{
 const input=e.currentTarget;
 const file=input.files?.[0];
 input.value='';
 if(!file)return;
 try{
  const decoded=await decodeQrFromImageFile(file);
  await handleDecodedQrValue(decoded,{source:'photo',bypassCooldown:true});
 }catch(err){
  flashQrViewport('error');
  if(qrSoundEnabled)playScanTone('error');
  setQrLastScanBanner('error','Photo scan failed',err?.message||'No readable QR code found in the selected photo.');
  showToast(err?.message||'No readable QR code found in that photo.',{type:'error',title:'Photo scan failed',key:'qr-scan'});
 }
});

$('qrManualCodeForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const input=$('qrManualCodeInput');
 const raw=String(input?.value||'').trim();
 if(!raw)return;
 if(input)input.value='';
 try{
  await handleDecodedQrValue(raw,{source:'manual',bypassCooldown:true});
 }finally{
  input?.focus();
 }
});

document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(qrScannerOpen)closeQrScannerModal();
 }
});

document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&qrScannerOpen&&qrScannerController?.isRunning()){
  qrScannerController.stop();
 }
 if(!document.hidden&&activeTab==='fees'&&profile?.role==='admin'){
  loadFeeRecords().catch(()=>{});
  if(typeof loadParentFeeProofs==='function')loadParentFeeProofs().catch(()=>{});
 }
});

// ============================================================================
// ZERO-COST SCHOOLFLOW MEETING SCHEDULER & CALLS HUB
// ============================================================================
let staffMeetings=[];
let staffMeetingsStorage='supabase';
let staffMeetingsFilter='active';
let staffSchedCalYear=new Date().getFullYear();
let staffSchedCalMonth=new Date().getMonth();
let staffSchedSelectedDate='';
let staffSchedSelectedTime='10:00';
let staffReschedulingMeetingId='';

async function meetingsApiFetch(url,{method='GET',body}={}){
 const {data:{session}}=await db.auth.getSession();
 const token=session?.access_token||'';
 if(!token)throw new Error('Sign in is required to access SchoolFlow Meetings.');
 const res=await fetch(url,{
  method,
  headers:{'Authorization':'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 const json=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(json.error||'Meetings request failed.');
 return json;
}

let staffVerifiedInvitedStudents=[];
let staffInvitedColleagues=[];

function renderStaffInvitedChips(){
 const stWrap=$('meetingVerifiedStudentsList');
 if(stWrap){
  stWrap.innerHTML=staffVerifiedInvitedStudents.map(s=>{
   const sub=[s.studentCode,s.className,s.hasPortalAccount?'Portal Active':'No Student Login Yet'].filter(Boolean).join(' · ');
   return '<span class="sf-invite-chip'+(s.hasPortalAccount?' is-verified':' is-warn')+'">'
    +'<span><strong>'+esc(s.fullName)+'</strong> <small>'+esc(sub)+'</small></span>'
    +'<button type="button" class="sf-invite-chip-rm" data-rm-invited-student="'+esc(s.id)+'" aria-label="Remove '+esc(s.fullName)+'">&times;</button>'
    +'</span>';
  }).join('');
 }
 const colWrap=$('meetingInvitedStaffList');
 if(colWrap){
  colWrap.innerHTML=staffInvitedColleagues.map(c=>{
   return '<span class="sf-invite-chip is-verified">'
    +'<span><strong>'+esc(c.fullName)+'</strong> <small>'+esc(c.roleLabel)+'</small></span>'
    +'<button type="button" class="sf-invite-chip-rm" data-rm-invited-staff="'+esc(c.id)+'" aria-label="Remove '+esc(c.fullName)+'">&times;</button>'
    +'</span>';
  }).join('');
 }
}

function syncMeetingAudienceFields(){
 const audience=$('meetingAudience')?.value||'staff_only';
 $('meetingClassWrap')?.classList.toggle('hidden',audience!=='class_parents');
 $('meetingDirectParentWrap')?.classList.toggle('hidden',audience!=='direct_parent'&&audience!=='custom_invitees');
 $('meetingColleagueWrap')?.classList.toggle('hidden',audience!=='staff_only'&&audience!=='custom_invitees');
 $('meetingStudentInviteWrap')?.classList.toggle('hidden',audience!=='direct_student'&&audience!=='custom_invitees');
}

function renderStaffTimeSlots(){
 const grid=$('meetingTimeSlots');
 const dateKey=$('meetingDate')?.value||toLocalDateKey(new Date());
 const duration=Number($('meetingDuration')?.value||30);
 if(grid){
  grid.innerHTML=renderTimeSlotGridHtml({
   meetings:staffMeetings,
   dateKey,
   selectedTime:staffSchedSelectedTime,
   durationMinutes:duration,
   ignoreMeetingId:staffReschedulingMeetingId
  });
 }
 const warnEl=$('meetingConflictWarn');
 if(warnEl){
  const conflicts=findConflictingMeetings(staffMeetings,dateKey,staffSchedSelectedTime,duration,staffReschedulingMeetingId);
  if(conflicts.length){
   warnEl.textContent='Schedule overlap: "'+conflicts[0].title+'" is already booked at this time. Pick another open slot or adjust duration.';
   warnEl.classList.remove('hidden');
  }else{
   warnEl.classList.add('hidden');
   warnEl.textContent='';
  }
 }
}

function renderStaffMeetingTemplates(){
 const wrap=$('staffMeetingTemplatesWrap');
 if(!wrap)return;
 const isAdmin=['admin','head_teacher'].includes(profile?.role);
 const visible=MEETING_TEMPLATES.filter(t=>!t.adminOnly||isAdmin);
 wrap.innerHTML='<span class="sf-sched-tpl-label">Quick presets:</span>'
  +visible.map(t=>'<button type="button" class="sf-sched-tpl-chip" data-meeting-tpl="'+esc(t.id)+'">'+esc(t.label)+'</button>').join('');
}

function exitStaffRescheduleMode(){
 staffReschedulingMeetingId='';
 $('staffRescheduleBanner')?.classList.add('hidden');
 if($('staffSchedulerFormTitle'))$('staffSchedulerFormTitle').textContent='Schedule a meeting';
 if($('staffScheduleMeetingBtn'))$('staffScheduleMeetingBtn').textContent='Schedule Meeting';
 $('staffStartMeetingNowBtn')?.classList.remove('hidden');
 $('meetingAudience')&&($('meetingAudience').disabled=false);
 $('meetingExternalUrl')&&($('meetingExternalUrl').disabled=false);
 renderStaffTimeSlots();
}

function enterStaffRescheduleMode(meeting){
 if(!meeting)return;
 staffReschedulingMeetingId=meeting.id;
 const dt=getMeetingDateObj(meeting)||new Date();
 const dateKey=toLocalDateKey(dt);
 const hhmm=String(dt.getHours()).padStart(2,'0')+':'+String(dt.getMinutes()).padStart(2,'0');
 const {durationMinutes,cleanDescription}=parseMeetingDurationAndDesc(meeting.description);
 staffSchedSelectedTime=hhmm;
 if($('meetingTitle'))$('meetingTitle').value=meeting.title||'';
 if($('meetingCallMode'))$('meetingCallMode').value=meeting.call_mode||'video';
 if($('meetingAudience')){$('meetingAudience').value=meeting.audience_type||'staff_only';$('meetingAudience').disabled=true;}
 if($('meetingDate'))$('meetingDate').value=dateKey;
 if($('meetingCustomTime'))$('meetingCustomTime').value=hhmm;
 if($('meetingDuration'))$('meetingDuration').value=String(durationMinutes);
 if($('meetingDescription'))$('meetingDescription').value=cleanDescription;
 if($('meetingExternalUrl')){$('meetingExternalUrl').value=meeting.external_url||'';$('meetingExternalUrl').disabled=true;}
 syncMeetingAudienceFields();
 if($('staffRescheduleLabel'))$('staffRescheduleLabel').textContent='Rescheduling: '+meeting.title;
 $('staffRescheduleBanner')?.classList.remove('hidden');
 if($('staffSchedulerFormTitle'))$('staffSchedulerFormTitle').textContent='Reschedule meeting';
 if($('staffScheduleMeetingBtn'))$('staffScheduleMeetingBtn').textContent='Save New Time';
 $('staffStartMeetingNowBtn')?.classList.add('hidden');
 renderStaffTimeSlots();
 $('staffMeetingForm')?.scrollIntoView({behavior:'smooth',block:'nearest'});
}

function prepareStaffMeetingForm(){
 const isAdmin=['admin','head_teacher'].includes(profile?.role);
 const audSel=$('meetingAudience');
 if(audSel){
  const ptaOpt=audSel.querySelector('option[value="school_community"]');
  if(ptaOpt){
   ptaOpt.disabled=!isAdmin;
   ptaOpt.textContent=isAdmin?'Whole School / PTA':'Whole School / PTA (Admins only)';
  }
  if(!isAdmin&&audSel.value==='school_community')audSel.value='staff_only';
 }
 const scopedClasses=profile?.role==='teacher'?classes.filter(c=>c.teacher_id===user?.id):classes;
 if($('meetingClassId')){
  $('meetingClassId').innerHTML='<option value="">Choose a class</option>'+scopedClasses.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 }
 const scopedStudents=getStaffScopedStudents();
 if($('meetingStudentId')){
  $('meetingStudentId').innerHTML='<option value="">Choose a student</option>'+scopedStudents.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+'</option>').join('');
 }
 if($('meetingParentUserId')){
  $('meetingParentUserId').innerHTML='<option value="">All linked guardians of this student</option>';
 }
 if($('meetingColleagueSelect')){
  const colSel=$('meetingColleagueSelect');
  const populateCols=(list)=>{
   const rl=r=>formatRadioRoleLabel(r);
   const filtered=(Array.isArray(list)?list:[]).filter(c=>c&&c.id&&c.id!==user?.id&&isRadioStaffRole(c.role));
   colSel.innerHTML='<option value="">All school staff &amp; teachers</option>'+filtered.map(c=>'<option value="'+esc(c.id)+'" data-role-label="'+esc(rl(c.role))+'" data-full-name="'+esc(c.full_name||'School Staff')+'">'+esc(c.full_name||'School Staff')+' · '+esc(rl(c.role))+'</option>').join('');
  };
  if(Array.isArray(staff)&&staff.length)populateCols(staff);
  db.rpc('schoolflow_staff_message_recipients').then(({data,error})=>{
   if(!error&&Array.isArray(data)&&data.length)populateCols(data);
  }).catch(()=>{});
 }
 if($('meetingDate')&&!$('meetingDate').value){
  $('meetingDate').value=toLocalDateKey(new Date());
 }
 if($('meetingCustomTime')&&!$('meetingCustomTime').value){
  $('meetingCustomTime').value=staffSchedSelectedTime;
 }
 renderStaffInvitedChips();
 renderStaffMeetingTemplates();
 syncMeetingAudienceFields();
 renderStaffTimeSlots();
}

$('staffCancelRescheduleBtn')?.addEventListener('click',()=>{
 $('staffMeetingForm')?.reset();
 if($('meetingDate'))$('meetingDate').value=toLocalDateKey(new Date());
 staffSchedSelectedTime='10:00';
 if($('meetingCustomTime'))$('meetingCustomTime').value='10:00';
 exitStaffRescheduleMode();
});

$('staffMeetingTemplatesWrap')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-meeting-tpl]');
 if(!btn)return;
 const tpl=MEETING_TEMPLATES.find(t=>t.id===btn.dataset.meetingTpl);
 if(!tpl)return;
 exitStaffRescheduleMode();
 if($('meetingTitle'))$('meetingTitle').value=tpl.title;
 if($('meetingAudience'))$('meetingAudience').value=tpl.audience;
 if($('meetingCallMode'))$('meetingCallMode').value=tpl.callMode;
 if($('meetingDuration'))$('meetingDuration').value=String(tpl.duration);
 if($('meetingDescription'))$('meetingDescription').value=tpl.description;
 syncMeetingAudienceFields();
 renderStaffTimeSlots();
});

document.querySelectorAll('[data-quick-day]').forEach(btn=>btn.addEventListener('click',()=>{
 const key=getQuickDateKey(btn.dataset.quickDay);
 if($('meetingDate'))$('meetingDate').value=key;
 const dt=new Date(key+'T12:00:00');
 if(!Number.isNaN(dt.getTime())){
  staffSchedCalYear=dt.getFullYear();
  staffSchedCalMonth=dt.getMonth();
 }
 renderStaffTimeSlots();
 renderStaffMeetings();
}));

$('meetingDate')?.addEventListener('change',()=>{
 renderStaffTimeSlots();
});
$('meetingDuration')?.addEventListener('change',()=>{
 renderStaffTimeSlots();
});
$('meetingCustomTime')?.addEventListener('change',()=>{
 const val=$('meetingCustomTime')?.value;
 if(val){
  staffSchedSelectedTime=val;
  renderStaffTimeSlots();
 }
});
$('meetingTimeSlots')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-sched-slot]');
 if(!btn)return;
 staffSchedSelectedTime=btn.dataset.schedSlot||'10:00';
 if($('meetingCustomTime'))$('meetingCustomTime').value=staffSchedSelectedTime;
 renderStaffTimeSlots();
});

$('meetingAudience')?.addEventListener('change',syncMeetingAudienceFields);
$('meetingStudentId')?.addEventListener('change',async()=>{
 const stId=$('meetingStudentId').value;
 const sel=$('meetingParentUserId');
 if(!sel)return;
 if(!stId){sel.innerHTML='<option value="">All linked guardians of this student</option>';return;}
 sel.innerHTML='<option value="">Loading guardians…</option>';
 try{
  const {data,error}=await db.from('student_guardians').select('guardian_user_id,guardian_name,guardian_email').eq('school_id',profile.school_id).eq('student_id',stId).not('guardian_user_id','is',null);
  if(error)throw error;
  sel.innerHTML='<option value="">All linked guardians of this student</option>'+(data||[]).map(g=>'<option value="'+esc(g.guardian_user_id)+'">'+esc(g.guardian_name)+(g.guardian_email?' · '+esc(g.guardian_email):'')+'</option>').join('');
 }catch{
  sel.innerHTML='<option value="">All linked guardians of this student</option>';
 }
});

async function verifyAndAddStudentInvite(){
 const input=$('meetingStudentCodeInput');
 const statusEl=$('meetingStudentVerifyStatus');
 const btn=$('meetingVerifyStudentBtn');
 const rawCode=(input?.value||'').trim();
 if(!rawCode){
  if(statusEl)statusEl.textContent='Enter a student ID or admission number first.';
  input?.focus();
  return;
 }
 if(btn)btn.disabled=true;
 if(statusEl)statusEl.textContent='Verifying student in your school…';
 try{
  const json=await meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'verify_student',studentCode:rawCode}});
  const st=json?.student;
  if(!st?.id)throw new Error('Student could not be verified.');
  if(!staffVerifiedInvitedStudents.some(x=>x.id===st.id)){
   staffVerifiedInvitedStudents.push(st);
  }
  renderStaffInvitedChips();
  if(input)input.value='';
  if(statusEl){
   statusEl.textContent=st.hasPortalAccount
    ?('Verified: '+st.fullName+' ('+(st.studentCode||rawCode)+') — invitation will be sent to their student account.')
    :('Verified: '+st.fullName+' ('+(st.studentCode||rawCode)+') is active in your school, but has no linked Student Portal login yet.');
  }
 }catch(err){
  const m=err?.message||'Student ID could not be verified in your school.';
  if(statusEl)statusEl.textContent=m;
  showToast(m,{type:'error',title:'Student Verification Failed'});
 }finally{
  if(btn)btn.disabled=false;
 }
}

$('meetingVerifyStudentBtn')?.addEventListener('click',()=>{verifyAndAddStudentInvite();});
$('meetingStudentCodeInput')?.addEventListener('keydown',e=>{
 if(e.key==='Enter'){
  e.preventDefault();
  verifyAndAddStudentInvite();
 }
});
$('meetingVerifiedStudentsList')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-rm-invited-student]');
 if(!btn)return;
 const id=btn.dataset.rmInvitedStudent;
 staffVerifiedInvitedStudents=staffVerifiedInvitedStudents.filter(s=>s.id!==id);
 renderStaffInvitedChips();
});
$('meetingAddColleagueBtn')?.addEventListener('click',()=>{
 const sel=$('meetingColleagueSelect');
 const id=sel?.value||'';
 if(!id)return;
 const opt=sel.selectedOptions?.[0];
 const fullName=opt?.dataset?.fullName||opt?.textContent||'School Staff';
 const roleLabel=opt?.dataset?.roleLabel||'Staff';
 if(!staffInvitedColleagues.some(c=>c.id===id)){
  staffInvitedColleagues.push({id,fullName,roleLabel});
  renderStaffInvitedChips();
 }
 sel.value='';
});
$('meetingInvitedStaffList')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-rm-invited-staff]');
 if(!btn)return;
 const id=btn.dataset.rmInvitedStaff;
 staffInvitedColleagues=staffInvitedColleagues.filter(c=>c.id!==id);
 renderStaffInvitedChips();
});

let staffLastBookedMeeting=null;
const staffReminderEngine=createMeetingReminderEngine({
 portalKey:'staff',
 getMeetings:()=>staffMeetings,
 onNotify:({title,body,bucket})=>{
  showToast(body,{type:bucket==='live'?'success':'info',title});
 }
});

function syncStaffAlertsBtn(){
 const btn=$('staffToggleAlertsBtn');
 if(!btn)return;
 const on=isCalendarAlertsEnabled('staff');
 btn.textContent=on?'Calendar Alerts: On':'Enable Calendar Alerts';
 btn.classList.toggle('is-on',on);
 btn.setAttribute('aria-pressed',String(on));
}

$('staffToggleAlertsBtn')?.addEventListener('click',async()=>{
 if(isCalendarAlertsEnabled('staff')){
  setCalendarAlertsEnabled('staff',false);
  syncStaffAlertsBtn();
  showToast('Calendar alert popups paused. In-app reminders remain visible on the Meetings tab.',{type:'info',title:'Calendar Alerts'});
  return;
 }
 const res=await requestCalendarAlertPermission('staff');
 syncStaffAlertsBtn();
 if(res.browserPermission==='granted'){
  showToast('Automatic calendar notifications enabled! You will be alerted 15 min and 5 min before meetings.',{type:'success',title:'Calendar Alerts On'});
 }else if(res.browserPermission==='denied'){
  showToast('In-app reminders enabled. Allow browser notifications in your browser settings to also receive desktop alerts.',{type:'info',title:'In-App Alerts On'});
 }else{
  showToast('Automatic in-app meeting reminders enabled for this session.',{type:'success',title:'Calendar Alerts On'});
 }
 staffReminderEngine.checkNow();
});

function showStaffBookedBanner(meeting){
 const banner=$('staffBookedNotifyBanner');
 if(!banner||!meeting)return;
 staffLastBookedMeeting=meeting;
 const portalUrl=window.location.origin+'/portal.html';
 const gcalUrl=buildGoogleCalendarUrl(meeting,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl});
 banner.innerHTML='<div class="sf-booked-banner-copy"><strong>Calendar notification ready</strong>'
  +'<span>'+esc(meeting.title)+' · '+esc(formatMeetingTime(meeting.scheduled_for||meeting.created_at))+' (15m &amp; 5m reminders included)</span></div>'
  +'<div class="sf-booked-banner-actions">'
  +'<button type="button" class="secondary btn-sm" data-staff-booked-ics="1">Download .ics Alert</button>'
  +'<a class="btn secondary btn-sm" href="'+esc(gcalUrl)+'" target="_blank" rel="noopener noreferrer">Add to Google Cal</a>'
  +'</div>';
 banner.classList.remove('hidden');
}

$('staffBookedNotifyBanner')?.addEventListener('click',e=>{
 if(!e.target.closest('[data-staff-booked-ics]'))return;
 if(!staffLastBookedMeeting)return;
 downloadMeetingIcs(staffLastBookedMeeting,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl:window.location.origin+'/portal.html'});
 showToast('Calendar notification (.ics) downloaded with 15m & 5m alerts.',{type:'success',title:'Calendar Invite'});
});

async function loadStaffMeetings(){
 if(!profile)return;
 const json=await meetingsApiFetch('/api/meetings');
 staffMeetings=Array.isArray(json.meetings)?json.meetings:[];
 staffMeetingsStorage=json.storage||'supabase';
 if(typeof staffNotificationCenter!=='undefined'){
  staffNotificationCenter.setLiveMeetings(staffMeetings);
 }
 syncStaffAlertsBtn();
 renderStaffMeetings();
 renderStaffTimeSlots();
 staffReminderEngine.start();
}

function renderStaffMeetings(){
 const listEl=$('staffMeetingsList');
 const noticeEl=$('staffMeetingsNotice');
 const calEl=$('staffSchedulerCalendar');
 const stripEl=$('staffUpcomingAlertStrip');
 const liveCount=staffMeetings.filter(m=>m.status==='live').length;
 $('staffMeetingsLiveDot')?.classList.toggle('hidden',liveCount===0);
 if($('staffMeetingsCount'))$('staffMeetingsCount').textContent=staffMeetings.length+' meeting'+(staffMeetings.length===1?'':'s');
 if(stripEl){
  stripEl.innerHTML=renderUpcomingNotificationStripHtml(staffMeetings,{scope:'staff'});
 }
 if(noticeEl){
  if(staffMeetingsStorage==='preview_fallback'){
   noticeEl.textContent='The school_meetings table is not installed yet in this Supabase database. Meetings shown here are stored in temporary server memory until the migration is applied.';
   noticeEl.classList.remove('hidden');
  }else{
   noticeEl.classList.add('hidden');
  }
 }
 if(calEl){
  calEl.innerHTML=renderSchedulerCalendarHtml({
   meetings:staffMeetings,
   year:staffSchedCalYear,
   month:staffSchedCalMonth,
   selectedDateKey:staffSchedSelectedDate,
   scopeAttr:'staff'
  });
 }
 if($('staffAgendaHeading')){
  if(staffSchedSelectedDate){
   const d=new Date(staffSchedSelectedDate+'T12:00:00');
   $('staffAgendaHeading').textContent='Schedule for '+d.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});
  }else{
   $('staffAgendaHeading').textContent=staffMeetingsFilter==='ended'?'Past meetings':'Upcoming schedule';
  }
 }
 if(!listEl)return;
 let filtered=staffMeetings.filter(m=>{
  if(staffSchedSelectedDate){
   const dt=getMeetingDateObj(m);
   if(!dt||toLocalDateKey(dt)!==staffSchedSelectedDate)return false;
   return m.status!=='cancelled';
  }
  return staffMeetingsFilter==='ended'?(m.status==='ended'||m.status==='cancelled'):(m.status==='live'||m.status==='scheduled');
 });
 if(!filtered.length){
  listEl.innerHTML='<p class="muted">'+(staffSchedSelectedDate?'No meetings scheduled for this date. Use the time slots on the left to schedule one for this day.':(staffMeetingsFilter==='ended'?'No past meetings yet.':'No live or upcoming meetings right now. Pick a date and time slot on the left to schedule one.'))+'</p>';
  return;
 }
 const portalUrl=window.location.origin+'/portal.html';
 listEl.innerHTML=filtered.map(m=>{
  const canManage=['admin','head_teacher'].includes(profile?.role)||m.host_user_id===user?.id;
  const clsName=m.class_id?(classes.find(c=>c.id===m.class_id)?.name||''):'';
  const stName=m.student_id?(students.find(s=>s.id===m.student_id)?.full_name||''):'';
  const statusLabel=m.status==='live'?'Live Now':m.status==='scheduled'?'Scheduled':m.status==='ended'?'Ended':'Cancelled';
  const modeLabel=m.external_url?'External Link':(m.call_mode==='audio'?'Audio-Only':'Video & Audio');
  const {durationMinutes,cleanDescription}=parseMeetingDurationAndDesc(m.description);
  const countdown=formatRelativeCountdown(m);
  const gcalUrl=buildGoogleCalendarUrl(m,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl});
  const actions=[];
  if(m.status==='live'){
   if(m.external_url){
    actions.push('<a class="btn btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">Open External Room</a>');
   }else{
    actions.push('<button type="button" class="btn-sm" data-meeting-action="join" data-meeting-id="'+esc(m.id)+'">'+(m.can_rejoin?'Rejoin Meeting':'Join Meeting')+'</button>');
   }
   if(canManage)actions.push('<button type="button" class="secondary btn-sm" data-meeting-action="end" data-meeting-id="'+esc(m.id)+'">End Meeting</button>');
  }else if(m.status==='scheduled'){
   if(canManage)actions.push('<button type="button" class="btn-sm" data-meeting-action="start" data-meeting-id="'+esc(m.id)+'">Start &amp; Join</button>');
   if(m.external_url)actions.push('<a class="btn secondary btn-sm" href="'+esc(m.external_url)+'" target="_blank" rel="noopener noreferrer">Open Link</a>');
   if(canManage)actions.push('<button type="button" class="secondary btn-sm" data-meeting-action="reschedule" data-meeting-id="'+esc(m.id)+'">Reschedule</button>');
   actions.push('<button type="button" class="secondary btn-sm" data-meeting-action="ics" data-meeting-id="'+esc(m.id)+'">Add to Calendar (.ics)</button>');
   actions.push('<a class="btn secondary btn-sm" href="'+esc(gcalUrl)+'" target="_blank" rel="noopener noreferrer">Google Cal</a>');
   if(canManage)actions.push('<button type="button" class="secondary btn-sm" data-meeting-action="cancel" data-meeting-id="'+esc(m.id)+'">Cancel</button>');
  }
  const inviteeBadge=Array.isArray(m.invitees)&&m.invitees.length
   ?('<span>· '+esc(m.invitees.length)+' invited</span>')
   :'';
  return '<article class="sf-meeting-card is-'+esc(m.status)+'">'
   +'<div class="sf-meeting-card-top">'
   +'<div><h4>'+esc(m.title)+'</h4>'
   +'<div class="sf-meeting-meta"><span>'+esc(formatMeetingAudience(m.audience_type))+'</span>'
   +(clsName?'<span>· '+esc(clsName)+'</span>':'')
   +(stName?'<span>· '+esc(stName)+'</span>':'')
   +inviteeBadge
   +'<span>· '+esc(modeLabel)+'</span>'
   +'<span>· '+esc(durationMinutes)+' min</span></div></div>'
   +'<div class="sf-meeting-badges"><span class="sf-meeting-status is-'+esc(m.status)+'">'+esc(statusLabel)+'</span>'
   +(m.status==='scheduled'&&countdown?'<span class="sf-meeting-countdown">'+esc(countdown)+'</span>':'')
   +'</div>'
   +'</div>'
   +(cleanDescription?'<p class="sf-meeting-desc">'+esc(cleanDescription)+'</p>':'')
   +'<div class="sf-meeting-foot">'
   +'<small class="muted">Host: '+esc(m.host_name||'School Staff')+' · '+esc(formatMeetingTime(m.started_at||m.scheduled_for||m.created_at))+'</small>'
   +(actions.length?'<div class="sf-meeting-actions">'+actions.join('')+'</div>':'')
   +'</div>'
   +'</article>';
 }).join('');
}

$('staffSchedulerCalendar')?.addEventListener('click',e=>{
 const navBtn=e.target.closest('button[data-sched-nav]');
 if(navBtn){
  const dir=navBtn.dataset.schedNav;
  if(dir==='prev'){
   staffSchedCalMonth-=1;
   if(staffSchedCalMonth<0){staffSchedCalMonth=11;staffSchedCalYear-=1;}
  }else if(dir==='next'){
   staffSchedCalMonth+=1;
   if(staffSchedCalMonth>11){staffSchedCalMonth=0;staffSchedCalYear+=1;}
  }else if(dir==='today'){
   const now=new Date();
   staffSchedCalYear=now.getFullYear();
   staffSchedCalMonth=now.getMonth();
   staffSchedSelectedDate=toLocalDateKey(now);
   if($('meetingDate'))$('meetingDate').value=staffSchedSelectedDate;
   renderStaffTimeSlots();
  }
  renderStaffMeetings();
  return;
 }
 const clearBtn=e.target.closest('button[data-sched-clear]');
 if(clearBtn){
  staffSchedSelectedDate='';
  renderStaffMeetings();
  return;
 }
 const dayBtn=e.target.closest('button[data-sched-date]');
 if(dayBtn){
  const key=dayBtn.dataset.schedDate||'';
  staffSchedSelectedDate=staffSchedSelectedDate===key?'':key;
  if(key&&$('meetingDate')){
   $('meetingDate').value=key;
   renderStaffTimeSlots();
  }
  renderStaffMeetings();
 }
});

function upsertStaffMeetingLocal(meeting){
 if(!meeting?.id)return;
 staffMeetings=[meeting,...staffMeetings.filter(m=>m.id!==meeting.id)];
 if(typeof staffNotificationCenter!=='undefined'){
  staffNotificationCenter.setLiveMeetings(staffMeetings);
 }
 renderStaffMeetings();
 renderStaffTimeSlots();
}

async function joinStaffMeetingRoom(meeting){
 if(!meeting)return;
 const isHost=['admin','head_teacher'].includes(profile?.role)||meeting.host_user_id===user?.id;
 await openMeetingRoom({
  db,
  meeting,
  participant:{userId:user?.id||'',name:profile?.full_name||user?.email||'Staff',role:profile?.role||'teacher'},
  isHost,
  isRejoin:Boolean(meeting.can_rejoin),
  schoolName:schoolDisplayName||'SchoolFlow',
  onJoinedRoom:()=>{
   if(typeof staffNotificationCenter!=='undefined')staffNotificationCenter.setActiveRoomMeetingId(meeting.id);
   meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'join',id:meeting.id}}).catch(()=>{});
  },
  onEndForAll:async(id)=>{
   await meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'end',id}});
   if(typeof staffNotificationCenter!=='undefined')staffNotificationCenter.setActiveRoomMeetingId('');
   await loadStaffMeetings().catch(()=>{});
   showToast('Virtual classroom ended for all participants.',{type:'info',title:'Classroom ended'});
  },
  onLeave:({endedByHost,joinedRoom}={})=>{
   if(typeof staffNotificationCenter!=='undefined'){
    staffNotificationCenter.setActiveRoomMeetingId('');
    if(!endedByHost&&joinedRoom)staffNotificationCenter.markLeftLiveMeeting(meeting.id);
   }
   if(!endedByHost&&joinedRoom){
    meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'leave',id:meeting.id}})
     .catch(()=>{})
     .finally(()=>loadStaffMeetings().catch(()=>{}));
   }else{
    loadStaffMeetings().catch(()=>{});
   }
  }
 });
}

async function submitStaffMeeting({startNow}){
 const statusEl=$('staffMeetingFormStatus');
 const setFormStatus=t=>{if(statusEl)statusEl.textContent=t||'';};
 let title=($('meetingTitle')?.value||'').trim();
 const callMode=$('meetingCallMode')?.value||'video';
 const audienceType=$('meetingAudience')?.value||'staff_only';
 const classId=$('meetingClassId')?.value||'';
 const studentId=$('meetingStudentId')?.value||'';
 const targetUserId=$('meetingParentUserId')?.value||'';
 const invitedStudents=staffVerifiedInvitedStudents.map(s=>s.studentCode||s.id);
 const invitedStaffUserIds=staffInvitedColleagues.map(c=>c.id);
 const invitedParentUserIds=audienceType==='custom_invitees'&&targetUserId?[targetUserId]:[];
 const dateKey=$('meetingDate')?.value||toLocalDateKey(new Date());
 const timeVal=$('meetingCustomTime')?.value||staffSchedSelectedTime||'10:00';
 const durationMinutes=Number($('meetingDuration')?.value||30);
 const scheduledFor=startNow?new Date().toISOString():combineDateAndTimeToIso(dateKey,timeVal);
 const externalUrl=($('meetingExternalUrl')?.value||'').trim();
 const rawDesc=($('meetingDescription')?.value||'').trim();
 const description=encodeMeetingDescription(rawDesc,durationMinutes);

 if(audienceType==='class_parents'&&!classId){
  const m='Select a class first to call class parents.';
  setFormStatus(m);
  showToast(m,{type:'error',title:'Choose a Class'});
  $('meetingClassId')?.focus();
  return;
 }
 if(audienceType==='direct_parent'&&!studentId&&!targetUserId){
  const m='Select a student first to start a direct parent call.';
  setFormStatus(m);
  showToast(m,{type:'error',title:'Choose a Student'});
  $('meetingStudentId')?.focus();
  return;
 }
 if(audienceType==='direct_student'&&!invitedStudents.length){
  const m='Enter a student ID / admission number and click "Verify & Add" first.';
  setFormStatus(m);
  showToast(m,{type:'error',title:'Verify Student ID First'});
  $('meetingStudentCodeInput')?.focus();
  return;
 }
 if(audienceType==='custom_invitees'&&!invitedStudents.length&&!invitedStaffUserIds.length&&!invitedParentUserIds.length){
  const m='Add at least one teacher, parent, or verified student to invite.';
  setFormStatus(m);
  showToast(m,{type:'error',title:'Add Invitees'});
  return;
 }
 if(title.length<2){
  if(startNow){
   const clsName=classId?(classes.find(c=>c.id===classId)?.name||''):'';
   const stName=studentId?(students.find(s=>s.id===studentId)?.full_name||''):(staffVerifiedInvitedStudents[0]?.fullName||'');
   title=audienceType==='class_parents'
    ? ('Live Class Call'+(clsName?' · '+clsName:''))
    : audienceType==='direct_parent'
     ? ('Live Parent Conference'+(stName?' · '+stName:''))
     : audienceType==='direct_student'
      ? ('Live Student Session'+(stName?' · '+stName:''))
      : audienceType==='school_community'
       ? 'Live School / PTA Call'
       : 'Live Staff Call';
  }else{
   const m='Enter a meeting title first.';
   setFormStatus(m);
   showToast(m,{type:'error',title:'Meeting Title Required'});
   $('meetingTitle')?.focus();
   return;
  }
 }
 if(!startNow&&!scheduledFor){
  const m='Choose a valid date and time slot.';
  setFormStatus(m);
  showToast(m,{type:'error',title:'Date & Time Required'});
  return;
 }
 const btnStart=$('staffStartMeetingNowBtn'),btnSched=$('staffScheduleMeetingBtn');
 if(btnStart)btnStart.disabled=true;
 if(btnSched)btnSched.disabled=true;
 const isReschedule=Boolean(staffReschedulingMeetingId&&!startNow);
 setFormStatus(isReschedule?'Saving new meeting time…':(startNow?'Starting live call…':'Scheduling meeting…'));
 try{
  const autoIcs=Boolean($('meetingAutoIcs')?.checked);
  const payload=isReschedule
   ?{action:'reschedule',id:staffReschedulingMeetingId,title,callMode,scheduledFor,description}
   :{action:'create',title,callMode,audienceType,classId,studentId,targetUserId:audienceType==='staff_only'&&invitedStaffUserIds.length===1?invitedStaffUserIds[0]:targetUserId,invitedStudents,invitedStaffUserIds,invitedParentUserIds,scheduledFor,externalUrl,description,startNow};
  const json=await meetingsApiFetch('/api/meetings',{method:'POST',body:payload});
  $('staffMeetingForm')?.reset();
  staffVerifiedInvitedStudents=[];
  staffInvitedColleagues=[];
  renderStaffInvitedChips();
  if($('meetingStudentVerifyStatus'))$('meetingStudentVerifyStatus').textContent='Student IDs are verified against active students in your school before sending invitations.';
  if($('meetingDate'))$('meetingDate').value=dateKey;
  if($('meetingCustomTime'))$('meetingCustomTime').value=timeVal;
  if($('meetingDuration'))$('meetingDuration').value='30';
  if($('meetingAutoIcs'))$('meetingAutoIcs').checked=autoIcs;
  exitStaffRescheduleMode();
  syncMeetingAudienceFields();
  setFormStatus(isReschedule?'Meeting rescheduled & calendar alert updated.':(startNow?'Call is live — opening virtual classroom…':'Meeting scheduled & invitations saved.'));
  if(json?.meeting)upsertStaffMeetingLocal(json.meeting);
  loadStaffMeetings().catch(()=>{});
  if(!startNow&&json?.meeting){
   showStaffBookedBanner(json.meeting);
   if(autoIcs){
    downloadMeetingIcs(json.meeting,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl:window.location.origin+'/portal.html'});
   }
  }
  showToast(isReschedule?'Meeting rescheduled with updated calendar alert.':(startNow?'Live call started — invited participants have been notified.':'Meeting scheduled & invitations saved to recipients.'),{type:'success',title:'Meeting Scheduler'});
  if(startNow&&json?.meeting&&!json.meeting.external_url){
   await joinStaffMeetingRoom(json.meeting);
  }
 }catch(e){
  const errMsg=e?.message||'Could not save meeting.';
  setFormStatus(errMsg);
  showToast(errMsg,{type:'error',title:startNow?'Could Not Start Live Call':'Could Not Schedule Meeting'});
 }finally{
  if(btnStart)btnStart.disabled=false;
  if(btnSched)btnSched.disabled=false;
 }
}

$('staffStartMeetingNowBtn')?.addEventListener('click',()=>submitStaffMeeting({startNow:true}));
$('staffMeetingForm')?.addEventListener('submit',e=>{e.preventDefault();submitStaffMeeting({startNow:false});});
$('staffRefreshMeetingsBtn')?.addEventListener('click',()=>loadStaffMeetings().catch(e=>msg(e.message||'Could not refresh meetings.','error')));
$('staffInstantClassroomBtn')?.addEventListener('click',async()=>{
 const btn=$('staffInstantClassroomBtn');
 if(btn)btn.disabled=true;
 try{
  const isAdmin=['admin','head_teacher'].includes(profile?.role);
  const myClass=profile?.role==='teacher'?classes.find(c=>c.teacher_id===user?.id):null;
  const audienceType=myClass?'class_parents':(isAdmin?'school_community':'staff_only');
  const title=myClass
   ? ('Live Virtual Classroom · '+myClass.name)
   : (isAdmin?'Live School Virtual Classroom':'Live Staff Virtual Classroom');
  const json=await meetingsApiFetch('/api/meetings',{
   method:'POST',
   body:{
    action:'create',
    title,
    callMode:'video',
    audienceType,
    classId:myClass?.id||'',
    scheduledFor:new Date().toISOString(),
    description:encodeMeetingDescription('Instant real-time WebRTC virtual classroom session.',45),
    startNow:true
   }
  });
  if(json?.meeting){
   upsertStaffMeetingLocal(json.meeting);
   loadStaffMeetings().catch(()=>{});
   await joinStaffMeetingRoom(json.meeting);
  }
 }catch(err){
  msg(err?.message||'Could not launch virtual classroom.','error');
 }finally{
  if(btn)btn.disabled=false;
 }
});
document.querySelectorAll('[data-meeting-filter]').forEach(btn=>btn.addEventListener('click',()=>{
 staffMeetingsFilter=btn.dataset.meetingFilter||'active';
 staffSchedSelectedDate='';
 document.querySelectorAll('[data-meeting-filter]').forEach(b=>b.classList.toggle('active',b===btn));
 renderStaffMeetings();
}));
$('staffUpcomingAlertStrip')?.addEventListener('click',async e=>{
 const icsBtn=e.target.closest('button[data-alert-ics]');
 if(icsBtn){
  const m=staffMeetings.find(x=>x.id===icsBtn.dataset.alertIcs);
  if(m){
   downloadMeetingIcs(m,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl:window.location.origin+'/portal.html'});
   showToast('Calendar alert (.ics) downloaded with 15m & 5m reminders.',{type:'success',title:'Calendar Invite'});
  }
  return;
 }
 const joinBtn=e.target.closest('button[data-alert-join]');
 if(joinBtn){
  const m=staffMeetings.find(x=>x.id===joinBtn.dataset.alertJoin);
  if(m)await joinStaffMeetingRoom(m).catch(err=>msg(err.message||'Could not join meeting.','error'));
 }
});
$('staffMeetingsList')?.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-meeting-action]');
 if(!btn)return;
 const id=btn.dataset.meetingId;
 const action=btn.dataset.meetingAction;
 const meeting=staffMeetings.find(m=>m.id===id);
 if(!meeting)return;
 if(action==='ics'){
  downloadMeetingIcs(meeting,{schoolName:schoolDisplayName||'SchoolFlow',portalUrl:window.location.origin+'/portal.html'});
  showToast('Calendar invite (.ics) downloaded.',{type:'success',title:'Added to calendar'});
  return;
 }
 if(action==='reschedule'){
  enterStaffRescheduleMode(meeting);
  return;
 }
 btn.disabled=true;
 try{
  if(action==='join'){
   await joinStaffMeetingRoom(meeting);
   return;
  }
  if(action==='start'){
   const json=await meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'start',id}});
   const liveMeeting=json?.meeting||{...meeting,status:'live',started_at:new Date().toISOString()};
   upsertStaffMeetingLocal(liveMeeting);
   loadStaffMeetings().catch(()=>{});
   if(!liveMeeting.external_url)await joinStaffMeetingRoom(liveMeeting);
   return;
  }
  if(action==='end'){
   const ok=await openConfirmModal({title:'End meeting for everyone?',message:'Participants will no longer be able to join "'+meeting.title+'".',confirmLabel:'End meeting',danger:true});
   if(!ok)return;
   await meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'end',id}});
   await loadStaffMeetings().catch(()=>{});
   showToast('Meeting ended.',{type:'info',title:'SchoolFlow Meetings'});
   return;
  }
  if(action==='cancel'){
   const ok=await openConfirmModal({title:'Cancel scheduled meeting?',message:'Cancel "'+meeting.title+'"?',confirmLabel:'Cancel meeting',danger:true});
   if(!ok)return;
   await meetingsApiFetch('/api/meetings',{method:'POST',body:{action:'cancel',id}});
   await loadStaffMeetings().catch(()=>{});
   showToast('Meeting cancelled.',{type:'info',title:'SchoolFlow Meetings'});
  }
 }catch(err){
  msg(err?.message||'Meeting action failed.','error');
 }finally{
  btn.disabled=false;
 }
});

const staffAnnouncementTicker=mountAnnouncementTicker({
 containerEl:$('staffAnnouncementTicker'),
 db,
 getSchoolId:()=>profile?.school_id||'',
 portal:'staff',
 getCanManage:()=>['admin','head_teacher'].includes(profile?.role),
 getAccessToken:async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||'';},
 onToast:(text,opts)=>showToast(text,opts)
});

const staffNotificationCenter=mountNotificationCenter({
 db,
 portal:'staff',
 bellBtnEl:$('topNotificationsBtn'),
 badgeEl:$('topNotificationCount'),
 dropdownEl:$('staffNotificationPanel'),
 bannerHostEl:$('staffLiveMeetingBannerHost'),
 getSchoolId:()=>profile?.school_id||'',
 getUserId:()=>user?.id||'',
 getAccessToken:async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||'';},
 getExtraBadgeCount:()=>['admin','head_teacher'].includes(profile?.role)?students.filter(s=>(s.admission_status||'admitted')==='pending').length:0,
 renderExtraItemsHtml:()=>{
  if(!['admin','head_teacher'].includes(profile?.role))return '';
  const pending=students.filter(s=>(s.admission_status||'admitted')==='pending').length;
  if(!pending)return '';
  return `<button type="button" class="sf-notif-extra-btn" data-notif-extra-action="admissions"><span><strong>${pending} pending admission${pending===1?'':'s'}</strong><small>Review in Admissions queue</small></span><span aria-hidden="true">→</span></button>`;
 },
 onExtraItemAction:(action)=>{
  if(action==='admissions')setTab('admissions');
 },
 onNavigateToMeetings:()=>setTab('meetings'),
 onNavigateTab:(tabKey)=>{
  const map={
   overview:'overview',
   planner:'planner',
   calendar:'calendar',
   attendance:'attendance',
   admissions:'admissions',
   results:'results',
   academics:'academics',
   fees:'fees',
   messages:'messages',
   meetings:'meetings',
   radio:'radio',
   announcements:'overview',
  };
  setTab(map[tabKey]||'overview');
 },
 onMeetingsChanged:()=>{
  loadStaffMeetings().catch(()=>{});
 },
 onJoinMeeting:async(meetingPayload)=>{
  try{
   let target=staffMeetings.find(m=>m.id===meetingPayload.id);
   if(!target){
    await loadStaffMeetings().catch(()=>{});
    target=staffMeetings.find(m=>m.id===meetingPayload.id)||meetingPayload;
   }
   const safeUrl=sanitizeMeetingExternalUrl(target.external_url);
   if(safeUrl){
    window.open(safeUrl,'_blank','noopener,noreferrer');
    return;
   }
   await joinStaffMeetingRoom(target);
  }catch(err){
   msg(err?.message||'Could not join live meeting.','error');
  }
 }
});

const staffRadioController=mountSchoolFlowRadio({
 containerEl:$('schoolflowRadioMount'),
 topNavBtnEl:$('topRadioBtn'),
 emergencyHostEl:$('staffRadioEmergencyHost'),
 db,
 getSchoolId:()=>profile?.school_id||'',
 getUserId:()=>user?.id||'',
 getAccessToken:async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||'';},
 onNavigateToRadio:()=>setTab('radio'),
 onToast:(text,opts)=>showToast(text,opts)
});

const staffDailyPlannerController=mountDailyPlanner({
 containerEl:$('staffDailyPlannerMount'),
 portal:'staff',
 getRole:()=>profile?.role||'staff',
 getSchoolId:()=>profile?.school_id||'',
 getUserId:()=>user?.id||'',
 getAccessToken:async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||'';},
 onOpenCalendar:()=>setTab('calendar'),
 onToast:(text,opts)=>showToast(text,opts)
});

const staffCalendarController=mountSchoolCalendar({
 containerEl:$('staffCalendarMount'),
 portal:'staff',
 getSchoolId:()=>profile?.school_id||'',
 getSchoolName:()=>school?.name||'SchoolFlow',
 getUserId:()=>user?.id||'',
 getRole:()=>profile?.role||'staff',
 getAccessToken:async()=>{const {data:{session}}=await db.auth.getSession();return session?.access_token||'';},
 onOpenDateInPlanner:(dateKey)=>{
  setTab('planner');
  if(typeof staffDailyPlannerController!=='undefined'&&typeof staffDailyPlannerController.setDate==='function'){
   staffDailyPlannerController.setDate(dateKey);
  }
 },
 onToast:(text,opts)=>showToast(text,opts)
});

/* =========================================================================
 * Custom Admission Number Configuration & Unified Registration Controller
 * ========================================================================= */
let admissionNumberConfigState=null;

function createRegistrationIdempotencyKey(prefix='reg'){
 if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'){
  return prefix+'-'+crypto.randomUUID();
 }
 return prefix+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
}

async function registerStudentWithAutoAdmissionNumber(payload){
 return academicsApiFetch('/api/admissions/register-student',{
  method:'POST',
  body:payload
 });
}

function admCfgStatusMsg(text='',type=''){
 const el=$('admCfgStatus');
 if(!el)return;
 if(!text){
  el.textContent='';
  el.className='message hidden';
  return;
 }
 el.textContent=text;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
 if(type==='success'||type==='error'||type==='warning'){
  showToast(text,{type,title:type==='error'?'Configuration error':'Admission numbering',key:'adm-cfg'});
 }
}

function syncAutoAdmissionPreviews(){
 const fallbackPreview=formatAdmissionNumber(DEFAULT_ADMISSION_NUMBER_CONFIG,1,{
  academicYear:getDefaultAcademicYearLabel()
 });
 const preview=admissionNumberConfigState?.status?.nextPreview||fallbackPreview;
 if($('admissionAutoCodePreview'))$('admissionAutoCodePreview').textContent=preview;
 if($('studentAutoCodePreview'))$('studentAutoCodePreview').textContent=preview;
 if($('qaStudentAutoCodePreview'))$('qaStudentAutoCodePreview').textContent=preview;
}

function readAdmissionNumberFormValues(){
 return {
  prefix:($('admCfgPrefix')?.value||'').trim().toUpperCase(),
  includeYear:($('admCfgIncludeYear')?.value||'true')==='true',
  yearFormat:$('admCfgYearFormat')?.value||'YYYY',
  startingNumber:Number($('admCfgStartNumber')?.value),
  numberLength:Number($('admCfgNumberLength')?.value),
  separator:$('admCfgSeparator')?.value??'/',
  resetPolicy:$('admCfgResetPolicy')?.value||'academic_year',
  academicYear:($('admCfgAcademicYear')?.value||'').trim()
 };
}

function updateAdmissionNumberLivePreview(){
 const formValues=readAdmissionNumberFormValues();
 const includeYearField=$('admCfgYearFormatField');
 if(includeYearField){
  includeYearField.classList.toggle('hidden',!formValues.includeYear);
 }
 if($('admCfgResetExplanation')){
  $('admCfgResetExplanation').textContent=getResetPolicyDescription(formValues.resetPolicy);
 }

 const savedStatus=admissionNumberConfigState?.status||null;
 const savedConfig=admissionNumberConfigState?.config||null;
 const effectiveAy=normalizeAcademicYearLabel(formValues.academicYear||savedConfig?.academicYear);
 const candidateSeqKey=computeSequenceKey(formValues,effectiveAy);
 const lastNum=savedStatus&&savedStatus.sequenceKey===candidateSeqKey?Number(savedStatus.lastNumber||0):0;

 const validation=validateAdmissionNumberConfig(formValues,{
  existingCodes:students.map(s=>s.student_code).filter(Boolean),
  lastNumberForSequence:lastNum,
  activeAcademicYear:effectiveAy,
  previousResetPolicy:savedConfig?.resetPolicy||null
 });

 const previewEl=$('admCfgLivePreview');
 const examplesEl=$('admCfgPreviewExamples');
 const errEl=$('admCfgValidationError');
 const saveBtn=$('saveAdmCfgBtn');

 if(previewEl){
  previewEl.textContent=validation.preview||'Invalid configuration';
  previewEl.classList.toggle('is-invalid',!validation.ok);
 }
 if(examplesEl){
  examplesEl.textContent=validation.examples?.length?validation.examples.join(' · '):'Fix validation errors to preview sequence';
 }
 if(errEl){
  if(!validation.ok){
   errEl.textContent=validation.error;
   errEl.classList.remove('hidden');
  }else{
   errEl.textContent='';
   errEl.classList.add('hidden');
  }
 }
 if(saveBtn&&admissionNumberConfigState){
  saveBtn.disabled=!admissionNumberConfigState.canEdit||!validation.ok;
 }
 return validation;
}

function populateAdmissionNumberSettingsUi(data){
 const cfg=normalizeAdmissionNumberConfig(data?.config||DEFAULT_ADMISSION_NUMBER_CONFIG);
 const activeAy=normalizeAcademicYearLabel(data?.status?.activeAcademicYear||cfg.academicYear);
 const canEdit=Boolean(data?.canEdit&&profile?.role==='admin');

 if($('admCfgPrefix'))$('admCfgPrefix').value=cfg.prefix;
 if($('admCfgSeparator'))$('admCfgSeparator').value=cfg.separator;
 if($('admCfgIncludeYear'))$('admCfgIncludeYear').value=cfg.includeYear?'true':'false';
 if($('admCfgYearFormat'))$('admCfgYearFormat').value=cfg.yearFormat||'YYYY';
 if($('admCfgAcademicYear'))$('admCfgAcademicYear').value=activeAy;
 if($('admCfgStartNumber'))$('admCfgStartNumber').value=String(cfg.startingNumber);
 if($('admCfgNumberLength'))$('admCfgNumberLength').value=String(cfg.numberLength);
 if($('admCfgResetPolicy'))$('admCfgResetPolicy').value=cfg.resetPolicy;

 const st=data?.status||{};
 if($('admCfgStatusYear'))$('admCfgStatusYear').textContent=activeAy;
 if($('admCfgStatusBucket'))$('admCfgStatusBucket').textContent=st.sequenceKey||computeSequenceKey(cfg,activeAy);
 if($('admCfgStatusLast'))$('admCfgStatusLast').textContent=Number(st.lastNumber||0)>0?String(st.lastNumber).padStart(cfg.numberLength,'0'):'None yet';
 if($('admCfgStatusNext'))$('admCfgStatusNext').textContent=String(st.nextNumber||cfg.startingNumber||1).padStart(cfg.numberLength,'0');
 if($('admCfgStatusTotal'))$('admCfgStatusTotal').textContent=String(st.totalAllocated??0);

 $('admCfgAccessNotice')?.classList.toggle('hidden',canEdit);
 const form=$('admissionNumberConfigForm');
 if(form){
  form.querySelectorAll('input, select, button[type="submit"], #resetAdmCfgBtn').forEach(el=>{
   el.disabled=!canEdit;
  });
 }

 syncAutoAdmissionPreviews();
 updateAdmissionNumberLivePreview();
}

async function loadAdmissionNumberConfig({silent=false}={}){
 if(!profile||!['admin','head_teacher'].includes(profile.role)){
  syncAutoAdmissionPreviews();
  return null;
 }
 if(!silent)admCfgStatusMsg('');
 const data=await academicsApiFetch('/api/settings/admission-numbers');
 admissionNumberConfigState=data;
 populateAdmissionNumberSettingsUi(data);
 return data;
}

$('admissionNumberConfigForm')?.addEventListener('input',e=>{
 if(e.target?.id==='admCfgPrefix'){
  const cleaned=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);
  if(e.target.value!==cleaned)e.target.value=cleaned;
 }
 updateAdmissionNumberLivePreview();
});
$('admissionNumberConfigForm')?.addEventListener('change',()=>updateAdmissionNumberLivePreview());

$('admissionNumberConfigForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 if(profile?.role!=='admin'){
  admCfgStatusMsg('Only school administrators or owners can modify admission number settings.','error');
  return;
 }
 const form=e.currentTarget;
 const validation=updateAdmissionNumberLivePreview();
 if(!validation.ok){
  admCfgStatusMsg(validation.error,'error');
  return;
 }

 const prevPolicy=admissionNumberConfigState?.config?.resetPolicy||null;
 if(prevPolicy&&prevPolicy!==validation.config.resetPolicy){
  const policyLabel=validation.config.resetPolicy==='continuous'
   ?'Continue numbering permanently'
   :'Reset numbering every academic year';
  const confirmed=await openConfirmModal({
   title:'Change numbering reset policy?',
   message:'You are changing the numbering reset policy to "'+policyLabel+'". Existing students will keep their current admission numbers unchanged, and future admissions will follow the new sequence counter. Continue?',
   confirmLabel:'Yes, update policy',
   danger:false
  });
  if(!confirmed)return;
 }

 busy(form,true);
 admCfgStatusMsg('');
 try{
  const saved=await academicsApiFetch('/api/settings/admission-numbers',{
   method:'PUT',
   body:validation.config
  });
  admissionNumberConfigState=saved;
  populateAdmissionNumberSettingsUi(saved);
  admCfgStatusMsg('Admission number configuration saved. Next admission number: '+(saved?.status?.nextPreview||validation.preview)+'.','success');
 }catch(err){
  admCfgStatusMsg(err.message||'Could not save admission number configuration.','error');
 }finally{
  busy(form,false);
  updateAdmissionNumberLivePreview();
 }
});

$('resetAdmCfgBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin')return;
 if($('admCfgPrefix'))$('admCfgPrefix').value=DEFAULT_ADMISSION_NUMBER_CONFIG.prefix;
 if($('admCfgSeparator'))$('admCfgSeparator').value=DEFAULT_ADMISSION_NUMBER_CONFIG.separator;
 if($('admCfgIncludeYear'))$('admCfgIncludeYear').value='true';
 if($('admCfgYearFormat'))$('admCfgYearFormat').value='YYYY';
 if($('admCfgAcademicYear'))$('admCfgAcademicYear').value=getDefaultAcademicYearLabel();
 if($('admCfgStartNumber'))$('admCfgStartNumber').value=String(DEFAULT_ADMISSION_NUMBER_CONFIG.startingNumber);
 if($('admCfgNumberLength'))$('admCfgNumberLength').value=String(DEFAULT_ADMISSION_NUMBER_CONFIG.numberLength);
 if($('admCfgResetPolicy'))$('admCfgResetPolicy').value=DEFAULT_ADMISSION_NUMBER_CONFIG.resetPolicy;
 updateAdmissionNumberLivePreview();
 admCfgStatusMsg('Defaults loaded into the form. Click Save configuration to apply.','');
});

$('refreshAdmCfgBtn')?.addEventListener('click',()=>{
 loadAdmissionNumberConfig().then(()=>admCfgStatusMsg('Admission numbering status refreshed.','success')).catch(e=>admCfgStatusMsg(e.message||'Unable to refresh configuration.','error'));
});

['openAdmissionNumberSettingsBtn','admissionAutoCodeConfigureBtn','studentAutoCodeConfigureBtn'].forEach(id=>{
 $(id)?.addEventListener('click',()=>{
  if(profile?.role==='admin')setTab('settings');
 });
});

/* =========================================================================
 * Printable Student ID Card Generator (CR80 + Photo + Code 128 Barcode)
 * ========================================================================= */
let idCardActiveStudentIds=[];
let idCardQuickAdminResignOpen=false;
const idCardSigPads={
 'quick-admin':null,
 student:null,
 'customize-admin':null,
};

function ensureIdCardSigPad(key){
 if(idCardSigPads[key])return idCardSigPads[key];
 const canvasId=key==='quick-admin'
  ?'idCardQuickAdminSigCanvas'
  :key==='student'
   ?'idCardStudentSigCanvas'
   :'idCardAdminSigCanvas';
 const canvas=$(canvasId);
 if(!canvas)return null;
 const pad=createSignaturePad(canvas,{
  inkColor:'#0f172a',
  lineWidth:2.4,
  onChange:({isEmpty})=>{
   canvas.closest('[data-sigpad-wrap]')?.classList.toggle('has-ink',!isEmpty);
  },
 });
 idCardSigPads[key]=pad;
 return pad;
}

function resetIdCardSigPad(key){
 const pad=idCardSigPads[key];
 if(pad)pad.clear();
 const wrap=document.querySelector('[data-sigpad-wrap="'+key+'"]');
 if(wrap)wrap.classList.remove('has-ink');
}

function scheduleIdCardSigPadResize(...keys){
 requestAnimationFrame(()=>{
  keys.forEach(k=>{
   const pad=ensureIdCardSigPad(k);
   if(pad)pad.resize();
  });
 });
}

function idCardSetStatus(text,type=''){
 const el=$('idCardStatusMsg');
 if(!el)return;
 if(!text){el.textContent='';el.className='message hidden';return}
 el.textContent=text;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}

function enrichStudentForIdCard(student){
 const cl=classes.find(c=>c.id===student.class_id);
 const studentGuardians=guardians.filter(g=>g.student_id===student.id);
 const primaryGuardian=studentGuardians.find(g=>g.guardian_phone)||studentGuardians[0]||null;
 const safePhoto=sanitizeStudentPhotoSource(student.photo_url||'',240000)||getCachedStudentPhoto(profile?.school_id,student.id);
 const safeSig=sanitizeStudentPhotoSource(student.signature_url||'',160000)||getCachedStudentSignature(profile?.school_id,student.id);
 return {
  ...student,
  class_name:cl?.name||'Unassigned',
  photo_url:safePhoto,
  signature_url:safeSig,
  guardian_name:primaryGuardian?.guardian_name||'',
  guardian_phone:primaryGuardian?.guardian_phone||'',
  guardian_email:primaryGuardian?.guardian_email||'',
 };
}

function getIdCardCurrentOptions(){
 const campus=loadCampusLocation(profile?.school_id);
 const savedCfg=loadSchoolIdCardSettings(profile?.school_id);
 const selectedTheme=$('idCardTheme')?.value||savedCfg.theme||'navy';
 const issueDateOverride=($('idCardIssueDateInput')?.value||'').trim();
 return {
  schoolName:(profile?.schools?.name||schoolDisplayName||'SchoolFlow Academy').trim(),
  schoolAddress:String(campus?.formattedAddress||'').trim(),
  schoolLogoUrl:getCachedSchoolLogo(profile?.school_id),
  orientation:$('idCardOrientation')?.value==='portrait'?'portrait':'landscape',
  theme:selectedTheme,
  customColors:savedCfg.customColors,
  watermarkUrl:savedCfg.watermarkUrl,
  watermarkOpacity:savedCfg.watermarkOpacity,
  watermarkPlacement:savedCfg.watermarkPlacement,
  emergencyFields:savedCfg.emergencyFields,
  issueDateConfig:savedCfg.issueDateConfig,
  signatureConfig:savedCfg.signatureConfig,
  academicSession:($('idCardSessionInput')?.value||'').trim(),
  validThru:($('idCardValidThruInput')?.value||'').trim(),
  includeBack:Boolean($('idCardIncludeBack')?.checked),
  issueDate:issueDateOverride,
 };
}

function getActiveIdCardStudents(){
 return idCardActiveStudentIds
  .map(id=>students.find(s=>s.id===id))
  .filter(Boolean)
  .map(enrichStudentForIdCard);
}

function syncIdCardAdminSigGateUi(opts){
 const readiness=checkIdCardPrintReadiness(opts);
 const isAdmin=profile?.role==='admin';
 const gateBlock=$('idCardAdminSigGateBlock');
 const badge=$('idCardAdminSigBadge');
 const savedView=$('idCardAdminSigSavedView');
 const previewImg=$('idCardAdminSigPreviewImg');
 const toggleBtn=$('idCardToggleQuickAdminPadBtn');
 const padWrap=$('idCardQuickAdminPadWrap');
 const padInner=$('idCardQuickAdminPadInner');
 const teacherNotice=$('idCardAdminSigTeacherNotice');
 const printBtn=$('printStudentIdCardsBtn');
 const pdfBtn=$('downloadStudentIdCardsPdfBtn');

 if(gateBlock){
  gateBlock.classList.toggle('is-ready',readiness.ready);
  gateBlock.classList.toggle('is-missing',!readiness.ready);
 }
 if(badge){
  badge.textContent=readiness.ready?'Signed':'Required';
  badge.className='sf-sig-badge '+(readiness.ready?'is-ready':'is-missing');
 }
 if(savedView){
  savedView.classList.toggle('hidden',!readiness.ready);
 }
 if(previewImg){
  const sigUrl=opts?.signatureConfig?.authoritySignatureUrl||'';
  if(readiness.ready&&sigUrl){
   previewImg.src=sigUrl;
  }else{
   previewImg.removeAttribute('src');
  }
 }
 if(toggleBtn){
  toggleBtn.classList.toggle('hidden',!(readiness.ready&&isAdmin));
  toggleBtn.textContent=idCardQuickAdminResignOpen?'Cancel':'Re-sign';
 }

 const showPadSection=!readiness.ready||(isAdmin&&idCardQuickAdminResignOpen);
 if(padWrap){
  padWrap.classList.toggle('hidden',!showPadSection);
 }
 if(padInner){
  padInner.classList.toggle('hidden',!(showPadSection&&isAdmin));
 }
 if(teacherNotice){
  teacherNotice.classList.toggle('hidden',!(showPadSection&&!isAdmin));
 }
 if(showPadSection&&isAdmin){
  scheduleIdCardSigPadResize('quick-admin');
 }

 if(printBtn){
  printBtn.disabled=!readiness.ready;
  printBtn.title=readiness.ready?'':readiness.reason;
 }
 if(pdfBtn){
  pdfBtn.disabled=!readiness.ready;
  pdfBtn.title=readiness.ready?'':readiness.reason;
 }
 return readiness;
}

function renderStudentIdCardModal(){
 const list=getActiveIdCardStudents();
 const stage=$('idCardPreviewStage');
 const photoSection=$('idCardPhotoSection');
 const photoThumb=$('idCardPhotoThumb');
 const removeBtn=$('idCardRemovePhotoBtn');
 const studentSigSection=$('idCardStudentSigSection');
 const studentSigBadge=$('idCardStudentSigBadge');
 const removeStudentSigBtn=$('idCardRemoveStudentSigBtn');
 const barcodePreview=$('idCardBarcodeValuePreview');
 const printBtn=$('printStudentIdCardsBtn');
 const pdfBtn=$('downloadStudentIdCardsPdfBtn');
 const opts=getIdCardCurrentOptions();
 const isSingle=list.length===1;

 syncIdCardAdminSigGateUi(opts);

 if(photoSection){
  photoSection.classList.toggle('hidden',!isSingle);
 }
 if(studentSigSection){
  studentSigSection.classList.toggle('hidden',!isSingle);
 }
 if($('idCardOpenCustomizeFromModalBtn')){
  $('idCardOpenCustomizeFromModalBtn').classList.toggle('hidden',profile?.role!=='admin');
 }
 if($('idCardIssueDateOverrideWrap')){
  $('idCardIssueDateOverrideWrap').classList.toggle('hidden',!opts.issueDateConfig?.showIssueDate);
 }
 if(isSingle){
  const stu=list[0];
  if($('studentIdCardTitle'))$('studentIdCardTitle').textContent=stu.full_name+' — Student ID Card';
  if($('studentIdCardSub'))$('studentIdCardSub').textContent=(stu.student_code||'Auto barcode ID')+' · '+stu.class_name+' · Includes Gate QR code & Code 128 barcode';
  if(photoThumb){
   photoThumb.innerHTML=stu.photo_url
    ?'<img src="'+esc(stu.photo_url)+'" alt="'+esc(stu.full_name)+'">'
    :'<span>'+esc(getStudentInitials(stu.full_name))+'</span>';
  }
  if(removeBtn){
   removeBtn.classList.toggle('hidden',!stu.photo_url);
  }
  const hasStudentSig=Boolean(stu.signature_url);
  if(studentSigBadge){
   studentSigBadge.textContent=hasStudentSig?'Signed':'Blank line';
   studentSigBadge.className='sf-sig-badge '+(hasStudentSig?'is-ready':'is-optional');
  }
  if(removeStudentSigBtn){
   removeStudentSigBtn.classList.toggle('hidden',!hasStudentSig);
  }
  if(barcodePreview){
   barcodePreview.textContent='QR: '+resolveStudentQrPayload(stu)+' · Barcode: '+resolveStudentBarcodeValue(stu);
  }
  if(printBtn)printBtn.textContent='Print ID card';
  if(pdfBtn)pdfBtn.textContent='Download PDF';
 }else{
  if($('studentIdCardTitle'))$('studentIdCardTitle').textContent='Batch Student ID Cards ('+list.length+')';
  if($('studentIdCardSub'))$('studentIdCardSub').textContent=list.length+' CR80 student ID cards (each with scannable Gate QR code) ready to download or print on A4.';
  if(barcodePreview){
   const sampleCodes=list.slice(0,3).map(resolveStudentBarcodeValue).join(', ');
   barcodePreview.textContent='Gate QR (SF1) + Barcodes: '+sampleCodes+(list.length>3?' … (+'+(list.length-3)+' more)':'');
  }
  if(printBtn)printBtn.textContent='Print '+list.length+' ID cards';
  if(pdfBtn)pdfBtn.textContent='Download PDF ('+list.length+')';
 }

 if(stage){
  if(!list.length){
   stage.innerHTML='<p class="muted">Select at least one student to preview ID cards.</p>';
  }else if(isSingle){
   stage.className='sf-idcard-preview-stage sf-idcard-preview-stage--single';
   stage.innerHTML=buildStudentIdCardHtml(list[0],opts);
  }else{
   stage.className='sf-idcard-preview-stage sf-idcard-preview-stage--batch';
   const maxPreview=24;
   const shown=list.slice(0,maxPreview);
   stage.innerHTML=shown.map(stu=>buildStudentIdCardHtml(stu,{...opts,includeBack:false})).join('')
    +(list.length>maxPreview?'<p class="sf-idcard-batch-more muted">Showing first '+maxPreview+' of '+list.length+' cards in live preview. All '+list.length+' cards will be included when you print or download PDF.</p>':'');
  }
 }
}

function openStudentIdCardModal(studentList){
 const valid=(Array.isArray(studentList)?studentList:[]).filter(s=>s&&s.id);
 if(!valid.length){
  showToast('No students match the current directory filter.',{type:'warning',title:'No students selected'});
  return;
 }
 idCardActiveStudentIds=valid.map(s=>s.id);
 idCardQuickAdminResignOpen=false;
 resetIdCardSigPad('quick-admin');
 resetIdCardSigPad('student');
 idCardSetStatus('');

 const savedCfg=loadSchoolIdCardSettings(profile?.school_id);
 if($('idCardTheme')){
  $('idCardTheme').value=savedCfg.theme||'navy';
 }
 const sessionInput=$('idCardSessionInput');
 if(sessionInput&&!sessionInput.value.trim()){
  sessionInput.value=admissionNumberConfigState?.config?.academicYear||getDefaultAcademicYearLabel();
 }
 const validThruInput=$('idCardValidThruInput');
 if(validThruInput&&!validThruInput.value.trim()){
  validThruInput.value=getDefaultValidThruLabel();
 }
 const issueDateInput=$('idCardIssueDateInput');
 if(issueDateInput){
  const defaultIso=savedCfg.issueDateConfig?.mode==='custom'&&savedCfg.issueDateConfig?.customDate
   ?savedCfg.issueDateConfig.customDate
   :new Date().toISOString().slice(0,10);
  issueDateInput.value=defaultIso;
 }
 const includeBackEl=$('idCardIncludeBack');
 if(includeBackEl){
  includeBackEl.checked=Boolean(savedCfg.defaultIncludeBack);
 }
 const canEditPhoto=['admin','head_teacher'].includes(profile?.role);
 if($('idCardUploadPhotoBtn'))$('idCardUploadPhotoBtn').disabled=!canEditPhoto;
 if($('idCardRemovePhotoBtn'))$('idCardRemovePhotoBtn').disabled=!canEditPhoto;
 if($('idCardPhotoStatus')){
  $('idCardPhotoStatus').textContent=canEditPhoto
   ?'Portrait 3:4 · PNG, JPG, or WebP (auto-cropped & saved to student profile).'
   :'Only school admins or head teachers can update student photos.';
 }

 renderStudentIdCardModal();

 const bd=$('studentIdCardBackdrop');
 if(bd){
  bd.classList.remove('hidden');
  bd.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
 }
 scheduleIdCardSigPadResize('quick-admin','student');
}

function closeStudentIdCardModal(){
 const bd=$('studentIdCardBackdrop');
 if(!bd)return;
 bd.classList.add('hidden');
 bd.setAttribute('aria-hidden','true');
 if(!$('idCardCustomizeBackdrop')||$('idCardCustomizeBackdrop').classList.contains('hidden')){
  document.body.classList.remove('modal-open');
 }
 idCardActiveStudentIds=[];
 idCardQuickAdminResignOpen=false;
 resetIdCardSigPad('quick-admin');
 resetIdCardSigPad('student');
 idCardSetStatus('');
 if($('idCardPhotoInput'))$('idCardPhotoInput').value='';
}

async function saveStudentProfilePhoto(studentId,dataUrl,{source='profile'}={}){
 if(!studentId)return;
 const stu=students.find(s=>s.id===studentId);
 if(!stu)return;
 if(!canManageStudentProfilePhoto(profile?.role)){
  const errMsg='Only school administrators or head teachers can update student photos.';
  if(source==='idcard')idCardSetStatus(errMsg,'error');
  else if($('studentProfilePhotoStatus')){$('studentProfilePhotoStatus').className='sf-inline-error-text';$('studentProfilePhotoStatus').textContent=errMsg;}
  return;
 }

 const cleanPhoto=dataUrl?sanitizeStudentPhotoSource(dataUrl,220000):'';
 if(dataUrl&&!cleanPhoto){
  const errMsg='The selected photo could not be validated. Please choose a PNG, JPG, or WebP image and try again.';
  if(source==='idcard')idCardSetStatus(errMsg,'error');
  if(activeProfileStudentId===studentId&&$('studentProfilePhotoStatus')){
   $('studentProfilePhotoStatus').className='sf-inline-error-text';
   $('studentProfilePhotoStatus').textContent=errMsg;
  }
  showToast(errMsg,{type:'error',title:'Invalid student photo',key:'student-photo'});
  return;
 }
 const idUploadBtn=$('idCardUploadPhotoBtn');
 const idRemoveBtn=$('idCardRemovePhotoBtn');
 const profUploadBtn=$('studentProfileUploadPhotoBtn');
 const profRemoveBtn=$('studentProfileRemovePhotoBtn');
 [idUploadBtn,idRemoveBtn,profUploadBtn,profRemoveBtn].forEach(b=>{if(b)b.disabled=true;});

 const workingMsg=cleanPhoto?'Saving student photo…':'Removing student photo…';
 if(source==='idcard')idCardSetStatus(workingMsg,'');
 if(activeProfileStudentId===studentId&&$('studentProfilePhotoStatus')){
  $('studentProfilePhotoStatus').className='muted';
  $('studentProfilePhotoStatus').textContent=workingMsg;
 }

 try{
  const {data,error}=await db.rpc('schoolflow_update_student_photo',{
   p_student_id:studentId,
   p_photo_url:cleanPhoto||null,
  });
  if(error)throw error;
  const savedRow=Array.isArray(data)?data[0]:data;
  if(!savedRow||savedRow.id!==studentId){
   throw new Error('Supabase did not confirm that this student photo was saved. Please try again.');
  }

  // Update local UI only after the database confirms persistence.
  setCachedStudentPhoto(profile?.school_id,studentId,cleanPhoto);
  stu.photo_url=cleanPhoto||null;
  if(activeProfileStudentId===studentId)renderStudentProfilePhoto(stu);
  if(idCardActiveStudentIds.includes(studentId))renderStudentIdCardModal();
  renderStudentDirectory();
  renderRegister();
  renderIntake();
  if(['admin','head_teacher'].includes(profile?.role)){
   renderAdmissions();
   renderParentLinks();
  }

  const okMsg=cleanPhoto
   ?('Student photo saved ('+estimateDataUrlKb(cleanPhoto)+' KB) and synced across staff & parent portals.')
   :'Student photo removed.';
  if(source==='idcard')idCardSetStatus(okMsg,'success');
  if(activeProfileStudentId===studentId&&$('studentProfilePhotoStatus')){
   $('studentProfilePhotoStatus').className='sf-inline-success-text';
   $('studentProfilePhotoStatus').textContent=okMsg;
  }
  showToast(okMsg,{type:'success',title:cleanPhoto?'Student Photo Updated':'Student Photo Removed',key:'student-photo'});
 }catch(dbErr){
  console.error('[SchoolFlow Student Photo] Database sync failed:',{studentId,schoolId:profile?.school_id||null,error:dbErr});
  const detailMsg=formatProfilePhotoError('student-save',dbErr);
  if(source==='idcard')idCardSetStatus(detailMsg,'error');
  if(activeProfileStudentId===studentId&&$('studentProfilePhotoStatus')){
   $('studentProfilePhotoStatus').className='sf-inline-error-text';
   $('studentProfilePhotoStatus').textContent=detailMsg;
  }
  showToast(detailMsg,{type:'error',title:'Student Photo Sync Error',key:'student-photo'});
 }finally{
  const canEdit=canManageStudentProfilePhoto(profile?.role);
  [idUploadBtn,idRemoveBtn,profUploadBtn,profRemoveBtn].forEach(b=>{if(b)b.disabled=!canEdit;});
 }
}
async function saveActiveStudentPhoto(dataUrl){
 if(idCardActiveStudentIds.length!==1)return;
 await saveStudentProfilePhoto(idCardActiveStudentIds[0],dataUrl,{source:'idcard'});
}

function downloadRosterIdCardsPdfDirect(targetStudents,{filenameSlug='student-id-cards',buttonEl=null}={}){
 const list=(Array.isArray(targetStudents)?targetStudents:[]).filter(s=>s&&s.id).map(enrichStudentForIdCard);
 if(!list.length){
  showToast('Filter or add at least one student before downloading ID cards.',{type:'warning',title:'No students selected'});
  return;
 }
 const savedCfg=loadSchoolIdCardSettings(profile?.school_id);
 const readiness=checkIdCardPrintReadiness({
  signatureConfig:savedCfg.signatureConfig,
  emergencyFields:savedCfg.emergencyFields,
 });
 if(!readiness.ready){
  showToast(readiness.reason,{type:'warning',title:'Admin signature required'});
  openStudentIdCardModal(targetStudents);
  return;
 }
 const origText=buttonEl?.textContent||'';
 if(buttonEl){
  buttonEl.disabled=true;
  buttonEl.textContent='Building PDF…';
 }
 try{
  const campus=loadCampusLocation(profile?.school_id);
  const slug=String(filenameSlug||(list.length===1?list[0].full_name:'batch-'+list.length+'-students'))
   .toLowerCase()
   .replace(/[^a-z0-9]+/g,'-')
   .replace(/^-|-$/g,'')
   .slice(0,48)||'student-id-cards';
  const res=downloadStudentIdCardsPdf({
   students:list,
   schoolName:(profile?.schools?.name||schoolDisplayName||'SchoolFlow Academy').trim(),
   schoolAddress:String(campus?.formattedAddress||'').trim(),
   schoolLogoUrl:getCachedSchoolLogo(profile?.school_id),
   orientation:'landscape',
   theme:savedCfg.theme||'navy',
   customColors:savedCfg.customColors,
   watermarkUrl:savedCfg.watermarkUrl,
   watermarkOpacity:savedCfg.watermarkOpacity,
   watermarkPlacement:savedCfg.watermarkPlacement,
   emergencyFields:savedCfg.emergencyFields,
   issueDateConfig:savedCfg.issueDateConfig,
   signatureConfig:savedCfg.signatureConfig,
   academicSession:admissionNumberConfigState?.config?.academicYear||getDefaultAcademicYearLabel(),
   validThru:getDefaultValidThruLabel(),
   includeBack:Boolean(savedCfg.defaultIncludeBack),
   requireAdminSignature:true,
   filename:'schoolflow-id-card-'+slug+'.pdf',
  });
  showToast('Downloaded '+res.count+' Student ID Card'+(res.count===1?'':'s')+' with Gate QR codes ('+res.pages+' page'+(res.pages===1?'':'s')+').',{type:'success',title:'ID cards PDF downloaded',key:'idcard-pdf'});
 }catch(err){
  showToast(err?.message||'Could not generate Student ID Cards PDF.',{type:'error',title:'PDF export failed'});
 }finally{
  if(buttonEl){
   buttonEl.disabled=false;
   if(origText)buttonEl.textContent=origText;
  }
 }
}

$('openBatchIdCardsBtn')?.addEventListener('click',()=>{
 const {rows}=getFilteredDirectoryStudents();
 if(!rows.length){
  showToast('Filter or add at least one student before printing batch ID cards.',{type:'warning',title:'No students to print'});
  return;
 }
 openStudentIdCardModal(rows);
});

$('downloadBatchIdCardsPdfBtn')?.addEventListener('click',()=>{
 const {rows}=getFilteredDirectoryStudents();
 const selectedClassId=$('directoryClass')?.value||'';
 const selectedClassName=selectedClassId?(classes.find(c=>c.id===selectedClassId)?.name||''):'';
 const slug=selectedClassName?(selectedClassName+'-id-cards'):('roster-id-cards-'+rows.length);
 downloadRosterIdCardsPdfDirect(rows,{filenameSlug:slug,buttonEl:$('downloadBatchIdCardsPdfBtn')});
});

$('openProfileIdCardBtn')?.addEventListener('click',()=>{
 if(!activeProfileStudentId)return;
 const stu=students.find(s=>s.id===activeProfileStudentId);
 if(stu)openStudentIdCardModal([stu]);
});

$('closeStudentIdCardBtn')?.addEventListener('click',closeStudentIdCardModal);
$('cancelStudentIdCardBtn')?.addEventListener('click',closeStudentIdCardModal);
$('studentIdCardBackdrop')?.addEventListener('click',e=>{
 if(e.target===$('studentIdCardBackdrop'))closeStudentIdCardModal();
});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 if($('idCardCustomizeBackdrop')&&!$('idCardCustomizeBackdrop').classList.contains('hidden')){
  closeIdCardCustomizeModal();
  return;
 }
 if($('studentIdCardBackdrop')&&!$('studentIdCardBackdrop').classList.contains('hidden')){
  closeStudentIdCardModal();
 }
});

['idCardOrientation','idCardTheme','idCardIncludeBack','idCardIssueDateInput'].forEach(id=>{
 $(id)?.addEventListener('change',()=>renderStudentIdCardModal());
});
['idCardSessionInput','idCardValidThruInput'].forEach(id=>{
 $(id)?.addEventListener('input',()=>renderStudentIdCardModal());
});

$('idCardUploadPhotoBtn')?.addEventListener('click',()=>{
 $('idCardPhotoInput')?.click();
});
$('idCardPhotoInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 const check=validateProfilePhotoFile(file,{maxBytes:MAX_PROFILE_PHOTO_BYTES});
 if(!check.ok){
  idCardSetStatus(check.error||'Please choose a PNG, JPG, or WebP photo up to 6 MB.','error');
  return;
 }
 try{
  idCardSetStatus('Cropping and optimizing student portrait…','');
  const compressed=await compressStudentPhotoToDataUrl(file);
  await saveActiveStudentPhoto(compressed);
 }catch(err){
  idCardSetStatus(err?.message||'Could not process the selected photo.','error');
 }
});
$('idCardRemovePhotoBtn')?.addEventListener('click',async()=>{
 await saveActiveStudentPhoto('');
});

$('idCardToggleQuickAdminPadBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin')return;
 idCardQuickAdminResignOpen=!idCardQuickAdminResignOpen;
 resetIdCardSigPad('quick-admin');
 renderStudentIdCardModal();
 if(idCardQuickAdminResignOpen){
  scheduleIdCardSigPadResize('quick-admin');
 }
});

$('idCardClearQuickAdminSigBtn')?.addEventListener('click',()=>{
 resetIdCardSigPad('quick-admin');
});

$('idCardSaveQuickAdminSigBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin'){
  idCardSetStatus('Only school administrators can save the official school admin signature.','error');
  return;
 }
 const pad=ensureIdCardSigPad('quick-admin');
 if(!pad||pad.isEmpty()){
  idCardSetStatus('Please sign inside the School Admin Signature box before saving.','error');
  return;
 }
 const png=pad.toTrimmedPngDataUrl({maxWidth:420,maxHeight:140});
 if(!png){
  idCardSetStatus('Could not capture signature. Please draw your signature clearly and try again.','error');
  return;
 }
 const current=loadSchoolIdCardSettings(profile?.school_id);
 saveSchoolIdCardSettings(profile?.school_id,{
  ...current,
  signatureConfig:{
   ...current.signatureConfig,
   enabled:true,
   showAuthoritySignature:true,
   authoritySignatureUrl:png,
  },
 });
 idCardQuickAdminResignOpen=false;
 resetIdCardSigPad('quick-admin');
 renderStudentIdCardModal();
 idCardSetStatus('School admin signature saved. It now appears automatically on every student ID card.','success');
 showToast('School admin signature saved and applied to all student ID cards.',{type:'success',title:'Admin signature saved'});
});

$('idCardClearStudentSigBtn')?.addEventListener('click',()=>{
 resetIdCardSigPad('student');
});

$('idCardSaveStudentSigBtn')?.addEventListener('click',()=>{
 if(idCardActiveStudentIds.length!==1)return;
 const studentId=idCardActiveStudentIds[0];
 const stu=students.find(s=>s.id===studentId);
 if(!stu)return;
 const pad=ensureIdCardSigPad('student');
 if(!pad||pad.isEmpty()){
  idCardSetStatus('Have the student draw their signature first, or leave blank so they can sign with a pen after printing.','error');
  return;
 }
 const png=pad.toTrimmedPngDataUrl({maxWidth:420,maxHeight:140});
 if(!png){
  idCardSetStatus('Could not capture student signature. Please try drawing again.','error');
  return;
 }
 setCachedStudentSignature(profile?.school_id,studentId,png);
 stu.signature_url=png;
 resetIdCardSigPad('student');
 renderStudentIdCardModal();
 idCardSetStatus('Student signature saved and added to this ID card.','success');
});

$('idCardRemoveStudentSigBtn')?.addEventListener('click',()=>{
 if(idCardActiveStudentIds.length!==1)return;
 const studentId=idCardActiveStudentIds[0];
 const stu=students.find(s=>s.id===studentId);
 if(!stu)return;
 setCachedStudentSignature(profile?.school_id,studentId,'');
 stu.signature_url='';
 resetIdCardSigPad('student');
 renderStudentIdCardModal();
 idCardSetStatus('Saved student signature removed. A blank signing line will appear on the ID card.','');
});

$('printStudentIdCardsBtn')?.addEventListener('click',()=>{
 const list=getActiveIdCardStudents();
 if(!list.length)return;
 const opts=getIdCardCurrentOptions();
 const readiness=checkIdCardPrintReadiness(opts);
 if(!readiness.ready){
  idCardSetStatus(readiness.reason,'error');
  return;
 }
 const title=list.length===1
  ?(opts.schoolName+' — ID Card — '+list[0].full_name)
  :(opts.schoolName+' — Student ID Cards ('+list.length+')');
 const bodyHtml=buildPrintableIdCardsSheetHtml(list,opts);
 const styles=getStudentIdCardPrintCss({orientation:opts.orientation,showCropMarks:true});
 const ok=printHtmlDocument({title,styles,bodyHtml});
 if(!ok){
  idCardSetStatus('Your browser blocked the print dialog. Try Download PDF instead.','error');
 }
});

$('downloadStudentIdCardsPdfBtn')?.addEventListener('click',()=>{
 const list=getActiveIdCardStudents();
 if(!list.length)return;
 const opts=getIdCardCurrentOptions();
 const readiness=checkIdCardPrintReadiness(opts);
 if(!readiness.ready){
  idCardSetStatus(readiness.reason,'error');
  return;
 }
 const slug=(list.length===1?list[0].full_name:'batch-'+list.length+'-students')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g,'-')
  .replace(/^-|-$/g,'')
  .slice(0,48)||'student';
 try{
  downloadStudentIdCardsPdf({
   students:list,
   ...opts,
   requireAdminSignature:true,
   filename:'schoolflow-id-card-'+slug+'.pdf',
  });
  idCardSetStatus('PDF downloaded ('+list.length+' student ID card'+(list.length===1?'':'s')+'). Print at 100% scale on A4.','success');
 }catch(err){
  idCardSetStatus(err?.message||'Could not generate student ID card PDF.','error');
 }
});

/* =========================================================================
 * Administrator Student ID Card Customization Modal
 * ========================================================================= */
let idCardCustomDraft=normalizeIdCardCustomization(DEFAULT_ID_CARD_CUSTOMIZATION);

function idCardCustomizeSetStatus(text,type=''){
 const el=$('idCardCustomizeStatusMsg');
 if(!el)return;
 if(!text){el.textContent='';el.className='message hidden';return}
 el.textContent=text;
 el.className='message'+(type?' '+type:'');
 el.classList.remove('hidden');
}

function getCustomizeSampleStudent(){
 const active=getActiveIdCardStudents();
 if(active.length)return active[0];
 if(students.length)return enrichStudentForIdCard(students[0]);
 return {
  id:'sample-student-001',
  full_name:'Adaeze Okafor',
  student_code:'SF/2026/001',
  class_name:'JSS 2A',
  photo_url:'',
  guardian_name:'Mrs. Ngozi Okafor',
  guardian_phone:'+234 803 555 0148',
  guardian_email:'ngozi.okafor@example.com',
 };
}

function syncIdCardCustomizeFormFromDraft(){
 const d=normalizeIdCardCustomization(idCardCustomDraft);
 idCardCustomDraft=d;

 document.querySelectorAll('#idCardPresetSwatches [data-idcard-preset]').forEach(btn=>{
  const active=btn.dataset.idcardPreset===d.theme;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });

 const activeColors=d.theme==='custom'
  ?d.customColors
  :{
   primary:(ID_CARD_THEMES[d.theme]||ID_CARD_THEMES.navy).primary,
   accent:(ID_CARD_THEMES[d.theme]||ID_CARD_THEMES.navy).accent,
   surface:d.customColors.surface||'#ffffff',
  };

 if($('idCardCustomPrimaryColor'))$('idCardCustomPrimaryColor').value=activeColors.primary;
 if($('idCardCustomPrimaryHex'))$('idCardCustomPrimaryHex').value=activeColors.primary;
 if($('idCardCustomAccentColor'))$('idCardCustomAccentColor').value=activeColors.accent;
 if($('idCardCustomAccentHex'))$('idCardCustomAccentHex').value=activeColors.accent;
 if($('idCardCustomSurfaceColor'))$('idCardCustomSurfaceColor').value=activeColors.surface;
 if($('idCardCustomSurfaceHex'))$('idCardCustomSurfaceHex').value=activeColors.surface;

 const wmThumb=$('idCardWatermarkThumb');
 if(wmThumb){
  wmThumb.innerHTML=d.watermarkUrl
   ?'<img src="'+esc(d.watermarkUrl)+'" alt="School watermark preview">'
   :'<span>None</span>';
 }
 if($('idCardRemoveWatermarkBtn'))$('idCardRemoveWatermarkBtn').classList.toggle('hidden',!d.watermarkUrl);
 const crestAvailable=Boolean(getCachedSchoolLogo(profile?.school_id));
 if($('idCardUseCrestWatermarkBtn'))$('idCardUseCrestWatermarkBtn').classList.toggle('hidden',!crestAvailable);

 const opacityPct=Math.round(d.watermarkOpacity*100);
 if($('idCardWatermarkOpacity'))$('idCardWatermarkOpacity').value=String(opacityPct);
 if($('idCardWatermarkOpacityVal'))$('idCardWatermarkOpacityVal').textContent=opacityPct+'%';
 if($('idCardWatermarkPlacement'))$('idCardWatermarkPlacement').value=d.watermarkPlacement;

 const ef=d.emergencyFields;
 if($('idCardToggleDefaultBack'))$('idCardToggleDefaultBack').checked=Boolean(d.defaultIncludeBack);
 if($('idCardToggleGuardianName'))$('idCardToggleGuardianName').checked=Boolean(ef.showGuardianName);
 if($('idCardToggleGuardianPhone'))$('idCardToggleGuardianPhone').checked=Boolean(ef.showGuardianPhone);
 if($('idCardToggleGuardianEmail'))$('idCardToggleGuardianEmail').checked=Boolean(ef.showGuardianEmail);
 if($('idCardToggleSchoolAddress'))$('idCardToggleSchoolAddress').checked=Boolean(ef.showSchoolAddress);
 if($('idCardToggleHotline'))$('idCardToggleHotline').checked=Boolean(ef.showEmergencyHotline);
 if($('idCardEmergencyHotlineWrap'))$('idCardEmergencyHotlineWrap').classList.toggle('hidden',!ef.showEmergencyHotline);
 if($('idCardEmergencyHotlineInput'))$('idCardEmergencyHotlineInput').value=ef.emergencyHotline||'';
 if($('idCardToggleReturnNotice'))$('idCardToggleReturnNotice').checked=Boolean(ef.showReturnNotice);

 // Issue date config
 const idc=d.issueDateConfig;
 if($('idCardToggleIssueDate'))$('idCardToggleIssueDate').checked=Boolean(idc.showIssueDate);
 if($('idCardIssueDateFieldsWrap'))$('idCardIssueDateFieldsWrap').classList.toggle('hidden',!idc.showIssueDate);
 if($('idCardIssueDatePlacement'))$('idCardIssueDatePlacement').value=idc.placement||'back';
 if($('idCardIssueDateFormat'))$('idCardIssueDateFormat').value=idc.format||'iso';
 if($('idCardIssueDateMode'))$('idCardIssueDateMode').value=idc.mode||'today';
 if($('idCardIssueDateLabel'))$('idCardIssueDateLabel').value=idc.label||'Issued';
 if($('idCardCustomIssueDateWrap'))$('idCardCustomIssueDateWrap').classList.toggle('hidden',idc.mode!=='custom');
 if($('idCardCustomIssueDate'))$('idCardCustomIssueDate').value=idc.customDate||new Date().toISOString().slice(0,10);

 // Signature config
 const sc=d.signatureConfig;
 if($('idCardToggleSignatures'))$('idCardToggleSignatures').checked=Boolean(sc.enabled);
 if($('idCardSignatureFieldsWrap'))$('idCardSignatureFieldsWrap').classList.toggle('hidden',!sc.enabled);
 if($('idCardToggleAuthoritySig'))$('idCardToggleAuthoritySig').checked=Boolean(sc.showAuthoritySignature);
 if($('idCardAuthoritySigDetails'))$('idCardAuthoritySigDetails').classList.toggle('hidden',!sc.showAuthoritySignature);
 if($('idCardAuthoritySigLabel'))$('idCardAuthoritySigLabel').value=sc.authorityLabel||'Authorised Signatory';
 const sigThumb=$('idCardAuthoritySigThumb');
 if(sigThumb){
  sigThumb.innerHTML=sc.authoritySignatureUrl
   ?'<img src="'+esc(sc.authoritySignatureUrl)+'" alt="Authorised signature preview">'
   :'<span>Not signed</span>';
 }
 if($('idCardRemoveAuthoritySigBtn'))$('idCardRemoveAuthoritySigBtn').classList.toggle('hidden',!sc.authoritySignatureUrl);
 if($('idCardToggleStudentSig'))$('idCardToggleStudentSig').checked=Boolean(sc.showStudentSignature);
 if($('idCardStudentSigDetails'))$('idCardStudentSigDetails').classList.toggle('hidden',!sc.showStudentSignature);
 if($('idCardStudentSigLabel'))$('idCardStudentSigLabel').value=sc.studentLabel||'Student Signature';
}

function renderIdCardCustomizeLivePreview(){
 const stage=$('idCardCustomizePreviewStage');
 if(!stage)return;
 const campus=loadCampusLocation(profile?.school_id);
 const sampleStu=getCustomizeSampleStudent();
 const orientation=$('idCardCustomPreviewOrientation')?.value==='portrait'?'portrait':'landscape';
 const opts={
  schoolName:(profile?.schools?.name||schoolDisplayName||'SchoolFlow Academy').trim(),
  schoolAddress:String(campus?.formattedAddress||'14 Admiralty Way, Lekki Phase 1').trim(),
  schoolLogoUrl:getCachedSchoolLogo(profile?.school_id),
  orientation,
  theme:idCardCustomDraft.theme,
  customColors:idCardCustomDraft.customColors,
  watermarkUrl:idCardCustomDraft.watermarkUrl,
  watermarkOpacity:idCardCustomDraft.watermarkOpacity,
  watermarkPlacement:idCardCustomDraft.watermarkPlacement,
  emergencyFields:idCardCustomDraft.emergencyFields,
  issueDateConfig:idCardCustomDraft.issueDateConfig,
  signatureConfig:idCardCustomDraft.signatureConfig,
  academicSession:($('idCardSessionInput')?.value||'').trim()||admissionNumberConfigState?.config?.academicYear||getDefaultAcademicYearLabel(),
  validThru:($('idCardValidThruInput')?.value||'').trim()||getDefaultValidThruLabel(),
  includeBack:true,
 };
 stage.innerHTML=buildStudentIdCardHtml(sampleStu,opts);
}

function openIdCardCustomizeModal(){
 if(profile?.role!=='admin'){
  showToast('Only school administrators can customize student ID card templates.',{type:'warning',title:'Administrator access required'});
  return;
 }
 idCardCustomDraft=loadSchoolIdCardSettings(profile?.school_id);
 idCardCustomizeSetStatus('');
 resetIdCardSigPad('customize-admin');
 if($('idCardCustomPreviewOrientation')){
  $('idCardCustomPreviewOrientation').value=$('idCardOrientation')?.value==='portrait'?'portrait':'landscape';
 }
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();

 const bd=$('idCardCustomizeBackdrop');
 if(bd){
  bd.classList.remove('hidden');
  bd.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
 }
 scheduleIdCardSigPadResize('customize-admin');
}

function closeIdCardCustomizeModal(){
 const bd=$('idCardCustomizeBackdrop');
 if(!bd)return;
 bd.classList.add('hidden');
 bd.setAttribute('aria-hidden','true');
 if(!$('studentIdCardBackdrop')||$('studentIdCardBackdrop').classList.contains('hidden')){
  document.body.classList.remove('modal-open');
 }
 resetIdCardSigPad('customize-admin');
 idCardCustomizeSetStatus('');
 if($('idCardWatermarkInput'))$('idCardWatermarkInput').value='';
 if($('idCardAuthoritySigInput'))$('idCardAuthoritySigInput').value='';
}

$('openIdCardCustomizeBtn')?.addEventListener('click',openIdCardCustomizeModal);
$('idCardOpenCustomizeFromModalBtn')?.addEventListener('click',openIdCardCustomizeModal);
$('closeIdCardCustomizeBtn')?.addEventListener('click',closeIdCardCustomizeModal);
$('cancelIdCardCustomizeBtn')?.addEventListener('click',closeIdCardCustomizeModal);
$('idCardCustomizeBackdrop')?.addEventListener('click',e=>{
 if(e.target===$('idCardCustomizeBackdrop'))closeIdCardCustomizeModal();
});

$('idCardCustomPreviewOrientation')?.addEventListener('change',renderIdCardCustomizeLivePreview);

document.querySelectorAll('#idCardPresetSwatches [data-idcard-preset]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const preset=btn.dataset.idcardPreset||'navy';
  idCardCustomDraft.theme=preset;
  if(preset!=='custom'&&ID_CARD_THEMES[preset]){
   idCardCustomDraft.customColors={
    primary:ID_CARD_THEMES[preset].primary,
    accent:ID_CARD_THEMES[preset].accent,
    surface:idCardCustomDraft.customColors.surface||'#ffffff',
   };
  }
  syncIdCardCustomizeFormFromDraft();
  renderIdCardCustomizeLivePreview();
 });
});

function bindCustomColorPair(colorInputId,hexInputId,fieldKey){
 $(colorInputId)?.addEventListener('input',e=>{
  const hex=normalizeHexColor(e.target.value,idCardCustomDraft.customColors[fieldKey]);
  idCardCustomDraft.theme='custom';
  idCardCustomDraft.customColors={...idCardCustomDraft.customColors,[fieldKey]:hex};
  if($(hexInputId))$(hexInputId).value=hex;
  document.querySelectorAll('#idCardPresetSwatches [data-idcard-preset]').forEach(b=>{
   const active=b.dataset.idcardPreset==='custom';
   b.classList.toggle('is-active',active);
   b.setAttribute('aria-pressed',active?'true':'false');
  });
  renderIdCardCustomizeLivePreview();
 });
 $(hexInputId)?.addEventListener('input',e=>{
  const raw=String(e.target.value||'').trim();
  const normalized=normalizeHexColor(raw,'');
  if(!normalized)return;
  idCardCustomDraft.theme='custom';
  idCardCustomDraft.customColors={...idCardCustomDraft.customColors,[fieldKey]:normalized};
  if($(colorInputId))$(colorInputId).value=normalized;
  document.querySelectorAll('#idCardPresetSwatches [data-idcard-preset]').forEach(b=>{
   const active=b.dataset.idcardPreset==='custom';
   b.classList.toggle('is-active',active);
   b.setAttribute('aria-pressed',active?'true':'false');
  });
  renderIdCardCustomizeLivePreview();
 });
 $(hexInputId)?.addEventListener('blur',e=>{
  e.target.value=idCardCustomDraft.customColors[fieldKey];
 });
}

bindCustomColorPair('idCardCustomPrimaryColor','idCardCustomPrimaryHex','primary');
bindCustomColorPair('idCardCustomAccentColor','idCardCustomAccentHex','accent');
bindCustomColorPair('idCardCustomSurfaceColor','idCardCustomSurfaceHex','surface');

$('idCardUploadWatermarkBtn')?.addEventListener('click',()=>$('idCardWatermarkInput')?.click());
$('idCardWatermarkInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 try{
  idCardCustomizeSetStatus('Optimizing watermark image…','');
  const compressed=await compressIdCardWatermarkToDataUrl(file);
  idCardCustomDraft.watermarkUrl=compressed;
  syncIdCardCustomizeFormFromDraft();
  renderIdCardCustomizeLivePreview();
  idCardCustomizeSetStatus('Watermark loaded ('+estimateDataUrlKb(compressed)+' KB). Click Save customization to apply.','success');
 }catch(err){
  idCardCustomizeSetStatus(err?.message||'Could not process the selected watermark image.','error');
 }
});

$('idCardUseCrestWatermarkBtn')?.addEventListener('click',()=>{
 const crest=getCachedSchoolLogo(profile?.school_id);
 if(!crest){
  idCardCustomizeSetStatus('Upload a school crest first in School Branding to reuse it here.','error');
  return;
 }
 idCardCustomDraft.watermarkUrl=crest;
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();
 idCardCustomizeSetStatus('School crest applied as watermark preview. Click Save customization to apply.','success');
});

$('idCardRemoveWatermarkBtn')?.addEventListener('click',()=>{
 idCardCustomDraft.watermarkUrl='';
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();
 idCardCustomizeSetStatus('Watermark removed from preview.','');
});

$('idCardWatermarkOpacity')?.addEventListener('input',e=>{
 const pct=Math.max(4,Math.min(30,Number(e.target.value)||10));
 idCardCustomDraft.watermarkOpacity=pct/100;
 if($('idCardWatermarkOpacityVal'))$('idCardWatermarkOpacityVal').textContent=pct+'%';
 renderIdCardCustomizeLivePreview();
});

$('idCardWatermarkPlacement')?.addEventListener('change',e=>{
 idCardCustomDraft.watermarkPlacement=e.target.value||'center';
 renderIdCardCustomizeLivePreview();
});

$('idCardClearAdminSigPadBtn')?.addEventListener('click',()=>{
 resetIdCardSigPad('customize-admin');
});

$('idCardApplyAdminSigPadBtn')?.addEventListener('click',()=>{
 const pad=ensureIdCardSigPad('customize-admin');
 if(!pad||pad.isEmpty()){
  idCardCustomizeSetStatus('Draw your signature in the pad first before applying.','error');
  return;
 }
 const png=pad.toTrimmedPngDataUrl({maxWidth:420,maxHeight:140});
 if(!png){
  idCardCustomizeSetStatus('Could not capture signature. Please draw clearly and try again.','error');
  return;
 }
 idCardCustomDraft.signatureConfig={
  ...idCardCustomDraft.signatureConfig,
  enabled:true,
  showAuthoritySignature:true,
  authoritySignatureUrl:png,
 };
 resetIdCardSigPad('customize-admin');
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();
 idCardCustomizeSetStatus('Drawn admin signature applied ('+estimateDataUrlKb(png)+' KB). Click Save customization to apply to all ID cards.','success');
});

$('idCardUploadAuthoritySigBtn')?.addEventListener('click',()=>$('idCardAuthoritySigInput')?.click());
$('idCardAuthoritySigInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 try{
  idCardCustomizeSetStatus('Optimizing signature image…','');
  const compressed=await compressSignatureImageToDataUrl(file);
  idCardCustomDraft.signatureConfig={
   ...idCardCustomDraft.signatureConfig,
   enabled:true,
   showAuthoritySignature:true,
   authoritySignatureUrl:compressed,
  };
  syncIdCardCustomizeFormFromDraft();
  renderIdCardCustomizeLivePreview();
  idCardCustomizeSetStatus('Digital signature loaded ('+estimateDataUrlKb(compressed)+' KB). Click Save customization to apply.','success');
 }catch(err){
  idCardCustomizeSetStatus(err?.message||'Could not process the selected signature image.','error');
 }
});

$('idCardRemoveAuthoritySigBtn')?.addEventListener('click',()=>{
 idCardCustomDraft.signatureConfig={
  ...idCardCustomDraft.signatureConfig,
  authoritySignatureUrl:'',
 };
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();
 idCardCustomizeSetStatus('Admin signature removed. Note: an admin signature is required before printing or downloading student ID cards.','');
});

function readCustomizeFieldsFromForm(){
 const sigEnabled=Boolean($('idCardToggleSignatures')?.checked);
 const showAuthSig=Boolean($('idCardToggleAuthoritySig')?.checked);
 const showStuSig=Boolean($('idCardToggleStudentSig')?.checked);
 const showIssueDate=Boolean($('idCardToggleIssueDate')?.checked);
 const issueMode=$('idCardIssueDateMode')?.value==='custom'?'custom':'today';

 idCardCustomDraft.defaultIncludeBack=Boolean($('idCardToggleDefaultBack')?.checked);
 idCardCustomDraft.emergencyFields={
  showGuardianName:Boolean($('idCardToggleGuardianName')?.checked),
  showGuardianPhone:Boolean($('idCardToggleGuardianPhone')?.checked),
  showGuardianEmail:Boolean($('idCardToggleGuardianEmail')?.checked),
  showSchoolAddress:Boolean($('idCardToggleSchoolAddress')?.checked),
  showEmergencyHotline:Boolean($('idCardToggleHotline')?.checked),
  emergencyHotline:String($('idCardEmergencyHotlineInput')?.value||'').trim().slice(0,60),
  showReturnNotice:Boolean($('idCardToggleReturnNotice')?.checked),
  showSignatures:sigEnabled,
 };
 idCardCustomDraft.issueDateConfig={
  showIssueDate,
  mode:issueMode,
  customDate:String($('idCardCustomIssueDate')?.value||'').trim(),
  format:$('idCardIssueDateFormat')?.value||'iso',
  placement:$('idCardIssueDatePlacement')?.value||'back',
  label:String($('idCardIssueDateLabel')?.value||'').trim().slice(0,24)||'Issued',
 };
 idCardCustomDraft.signatureConfig={
  ...idCardCustomDraft.signatureConfig,
  enabled:sigEnabled,
  showAuthoritySignature:showAuthSig,
  authorityLabel:String($('idCardAuthoritySigLabel')?.value||'').trim().slice(0,32)||'Authorised Signatory',
  showStudentSignature:showStuSig,
  studentLabel:String($('idCardStudentSigLabel')?.value||'').trim().slice(0,32)||'Student Signature',
 };

 if($('idCardEmergencyHotlineWrap')){
  $('idCardEmergencyHotlineWrap').classList.toggle('hidden',!idCardCustomDraft.emergencyFields.showEmergencyHotline);
 }
 if($('idCardIssueDateFieldsWrap')){
  $('idCardIssueDateFieldsWrap').classList.toggle('hidden',!showIssueDate);
 }
 if($('idCardCustomIssueDateWrap')){
  $('idCardCustomIssueDateWrap').classList.toggle('hidden',issueMode!=='custom');
 }
 if($('idCardSignatureFieldsWrap')){
  $('idCardSignatureFieldsWrap').classList.toggle('hidden',!sigEnabled);
 }
 if($('idCardAuthoritySigDetails')){
  $('idCardAuthoritySigDetails').classList.toggle('hidden',!showAuthSig);
 }
 if($('idCardStudentSigDetails')){
  $('idCardStudentSigDetails').classList.toggle('hidden',!showStuSig);
 }
 if(sigEnabled&&showAuthSig){
  scheduleIdCardSigPadResize('customize-admin');
 }
 renderIdCardCustomizeLivePreview();
}

[
 'idCardToggleDefaultBack',
 'idCardToggleGuardianName',
 'idCardToggleGuardianPhone',
 'idCardToggleGuardianEmail',
 'idCardToggleSchoolAddress',
 'idCardToggleHotline',
 'idCardToggleReturnNotice',
 'idCardToggleIssueDate',
 'idCardIssueDatePlacement',
 'idCardIssueDateFormat',
 'idCardIssueDateMode',
 'idCardCustomIssueDate',
 'idCardToggleSignatures',
 'idCardToggleAuthoritySig',
 'idCardToggleStudentSig',
].forEach(id=>{
 $(id)?.addEventListener('change',readCustomizeFieldsFromForm);
});
[
 'idCardEmergencyHotlineInput',
 'idCardIssueDateLabel',
 'idCardAuthoritySigLabel',
 'idCardStudentSigLabel',
].forEach(id=>{
 $(id)?.addEventListener('input',readCustomizeFieldsFromForm);
});

$('resetIdCardCustomizeBtn')?.addEventListener('click',()=>{
 idCardCustomDraft=normalizeIdCardCustomization(DEFAULT_ID_CARD_CUSTOMIZATION);
 resetIdCardSigPad('customize-admin');
 syncIdCardCustomizeFormFromDraft();
 renderIdCardCustomizeLivePreview();
 idCardCustomizeSetStatus('Default ID card theme, issue-date, signature, and emergency fields restored. Click Save customization to apply.','');
});

$('saveIdCardCustomizeBtn')?.addEventListener('click',()=>{
 if(profile?.role!=='admin'){
  idCardCustomizeSetStatus('Only school administrators can save ID card customizations.','error');
  return;
 }
 readCustomizeFieldsFromForm();
 const pad=idCardSigPads['customize-admin'];
 if(pad&&!pad.isEmpty()){
  const drawnPng=pad.toTrimmedPngDataUrl({maxWidth:420,maxHeight:140});
  if(drawnPng){
   idCardCustomDraft.signatureConfig={
    ...idCardCustomDraft.signatureConfig,
    enabled:true,
    showAuthoritySignature:true,
    authoritySignatureUrl:drawnPng,
   };
   resetIdCardSigPad('customize-admin');
  }
 }
 const saved=saveSchoolIdCardSettings(profile?.school_id,idCardCustomDraft);
 idCardCustomDraft=saved;

 // Sync immediately with open Student ID Card modal if active
 if($('idCardTheme'))$('idCardTheme').value=saved.theme;
 if($('idCardIncludeBack')){
  $('idCardIncludeBack').checked=Boolean(saved.defaultIncludeBack);
 }
 if($('idCardIssueDateInput')){
  $('idCardIssueDateInput').value=saved.issueDateConfig?.mode==='custom'&&saved.issueDateConfig?.customDate
   ?saved.issueDateConfig.customDate
   :new Date().toISOString().slice(0,10);
 }
 if($('studentIdCardBackdrop')&&!$('studentIdCardBackdrop').classList.contains('hidden')){
  renderStudentIdCardModal();
 }
 closeIdCardCustomizeModal();
 showToast('Student ID card theme, watermark, signature, issue date, and emergency fields saved for your school.',{type:'success',title:'ID card design saved'});
});

// ============================================================================
// Student ID Card Camera Barcode Verification Controller
// ============================================================================
let idCardVerifyOpen=false;
let idCardVerifyScanner=null;
let idCardVerifySoundOn=true;
let idCardVerifyHistory=[];
let idCardVerifyActiveReport=null;
const idCardVerifyCooldowns=new Map();
const idCardVerifyTodayCheckedIn=new Map();

function getIdCardVerifyTodayAttendanceMap(){
 const todayIso=new Date().toISOString().slice(0,10);
 const map=new Map(idCardVerifyTodayCheckedIn);
 // Include current register marks if viewing today
 if($('registerDate')?.value===todayIso&&marks&&typeof marks==='object'){
  Object.entries(marks).forEach(([sid,st])=>{
   if(st)map.set(sid,st);
  });
 }
 // Include loaded attendance history sessions for today
 if(Array.isArray(attendanceHistorySessions)){
  attendanceHistorySessions.forEach(sess=>{
   if(sess?.session_date!==todayIso)return;
   const recs=attendanceHistoryRecordsBySession.get(sess.id)||[];
   recs.forEach(r=>{
    if(r?.student_id&&r?.status&&!map.has(r.student_id)){
     map.set(r.student_id,r.status);
    }
   });
  });
 }
 return map;
}

function getIdCardVerifyScopedStudents(){
 const isTeacher=profile?.role==='teacher';
 if(!isTeacher)return students;
 const assignedClassIds=new Set(classes.map(c=>c.id));
 if(!assignedClassIds.size)return students;
 return students.filter(s=>!s.class_id||assignedClassIds.has(s.class_id));
}

function formatVerifyClockTime(isoStr){
 try{
  const d=new Date(isoStr);
  return d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 }catch(_e){
  return '';
 }
}

function flashIdCardVerifyViewport(kind){
 const vp=$('idCardVerifyViewport');
 if(!vp)return;
 vp.classList.remove('is-flash-verified','is-flash-warning','is-flash-error');
 const cls=kind==='verified'?'is-flash-verified':kind==='pending'?'is-flash-warning':'is-flash-error';
 vp.classList.add(cls);
 window.setTimeout(()=>vp.classList.remove(cls),580);
}

function updateIdCardVerifyCameraUi(state,message,facingMode='environment'){
 const overlay=$('idCardVerifyOverlay');
 const overlayText=$('idCardVerifyOverlayText');
 const retryBtn=$('idCardVerifyRetryCamBtn');
 const toggleBtn=$('idCardVerifyToggleCamBtn');
 const switchBtn=$('idCardVerifySwitchCamBtn');
 const flipBtn=$('idCardVerifyFlipCamBtn');
 const flipLabel=$('idCardVerifyFlipCamLabel');
 const videoEl=$('idCardVerifyVideo');
 const isFront=facingMode==='user';
 const isBusy=state==='starting';
 const isUnavailable=state==='unavailable';

 if(overlayText&&message)overlayText.textContent=message;
 if(overlay){
  overlay.classList.toggle('hidden',state==='scanning');
 }
 if(videoEl){
  videoEl.classList.toggle('is-front-camera',isFront);
 }
 if(retryBtn){
  retryBtn.classList.toggle('hidden',state!=='error'&&state!=='unavailable');
 }
 if(toggleBtn){
  toggleBtn.textContent=state==='scanning'?'Pause camera':isBusy?'Starting…':'Resume camera';
  toggleBtn.disabled=isBusy;
 }
 if(switchBtn){
  switchBtn.textContent=isBusy?'Switching…':isFront?'Camera: Front':'Camera: Rear';
  switchBtn.setAttribute('aria-pressed',isFront?'true':'false');
  switchBtn.disabled=isBusy||isUnavailable;
 }
 if(flipBtn){
  flipBtn.setAttribute('aria-pressed',isFront?'true':'false');
  flipBtn.setAttribute('aria-label',isFront?'Front camera active. Switch to rear camera':'Rear camera active. Switch to front camera');
  flipBtn.disabled=isBusy||isUnavailable;
  flipBtn.classList.toggle('hidden',isUnavailable);
 }
 if(flipLabel){
  flipLabel.textContent=isBusy?'Switching…':isFront?'Front · Flip to Rear':'Rear · Flip to Front';
 }
}

function buildVerifyVerdictIconSvg(status){
 if(status==='verified'){
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
 }
 if(status==='pending'){
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
 }
 return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
}

function renderIdCardVerifyResultPanel(report){
 const panel=$('idCardVerifyResultPanel');
 if(!panel)return;
 idCardVerifyActiveReport=report||null;

 if(!report){
  panel.innerHTML=
   '<div class="sf-idverify-empty">'+
    '<div class="sf-idverify-empty-icon" aria-hidden="true">'+
     '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="8" x2="7" y2="16"/><line x1="10" y1="8" x2="10" y2="16"/><line x1="14" y1="8" x2="14" y2="16"/><line x1="17" y1="8" x2="17" y2="16"/></svg>'+
    '</div>'+
    '<strong>Ready to verify student ID cards</strong>'+
    '<p class="muted">Point your camera at the Code 128 barcode on any SchoolFlow ID card, upload a photo, or enter an admission number to verify identity and enrollment status instantly.</p>'+
   '</div>';
  return;
 }

 const verdictClass='sf-idverify-verdict--'+(report.status==='verified'?'verified':report.status==='pending'?'pending':report.status==='inactive'?'inactive':'not_found');
 const sourceLabel=report.source==='camera'?'Camera scan':report.source==='photo'?'Photo scan':'Manual lookup';
 const timeLabel=formatVerifyClockTime(report.verifiedAt);

 if(!report.student){
  panel.innerHTML=
   '<div class="sf-idverify-verdict '+verdictClass+'">'+
    '<span class="sf-idverify-verdict-icon">'+buildVerifyVerdictIconSvg(report.status)+'</span>'+
    '<div>'+
     '<span class="sf-idverify-verdict-title">'+esc(report.statusLabel)+'</span>'+
     '<span class="sf-idverify-verdict-detail">'+esc(report.statusDetail)+'</span>'+
    '</div>'+
   '</div>'+
   '<div class="sf-idverify-card-body">'+
    '<div class="sf-idverify-facts">'+
     '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Scanned value</span><span class="sf-idverify-fact-value sf-idverify-code">'+esc(report.scannedValue||'—')+'</span></div>'+
     '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Scan source</span><span class="sf-idverify-fact-value">'+esc(sourceLabel)+(timeLabel?' · '+esc(timeLabel):'')+'</span></div>'+
    '</div>'+
    '<small class="muted">Confirm that this card belongs to your active school workspace, or verify the admission number in the Student Directory.</small>'+
   '</div>';
  return;
 }

 const stu=report.student;
 const primaryGuardian=report.guardians.find(g=>g.guardian_phone)||report.guardians[0]||null;
 const guardianName=primaryGuardian?.guardian_name||'No guardian linked';
 const guardianContact=[primaryGuardian?.guardian_phone,primaryGuardian?.guardian_email].filter(Boolean).join(' · ')||'—';
 const attRaw=report.todayAttendance||'';
 const attLabel=attRaw?formatAttStatusLabel(attRaw)+' today':'Not marked today';
 const photoHtml=report.photoUrl
  ?'<img class="sf-idverify-photo" src="'+esc(report.photoUrl)+'" alt="'+esc(stu.full_name)+'" referrerpolicy="no-referrer">'
  :'<div class="sf-idverify-photo sf-idverify-photo--initials" aria-hidden="true">'+esc(report.initials||'ST')+'</div>';

 const canCheckIn=report.status==='verified'&&Boolean(stu.class_id);
 const alreadyPresent=attRaw==='present';

 panel.innerHTML=
  '<div class="sf-idverify-verdict '+verdictClass+'">'+
   '<span class="sf-idverify-verdict-icon">'+buildVerifyVerdictIconSvg(report.status)+'</span>'+
   '<div>'+
    '<span class="sf-idverify-verdict-title">'+esc(report.statusLabel)+'</span>'+
    '<span class="sf-idverify-verdict-detail">'+esc(report.statusDetail)+'</span>'+
   '</div>'+
  '</div>'+
  '<div class="sf-idverify-card-body">'+
   '<div class="sf-idverify-student-head">'+
    photoHtml+
    '<div class="sf-idverify-student-meta">'+
     '<h3 class="sf-idverify-student-name">'+esc(stu.full_name)+'</h3>'+
     '<div class="sf-idverify-meta-line">'+
      '<span class="sf-idverify-code">'+esc(stu.student_code||report.barcodeValue)+'</span>'+
      '<span aria-hidden="true">·</span>'+
      '<span>'+esc(report.className)+'</span>'+
     '</div>'+
     '<div class="sf-idverify-meta-line" style="margin-top:4px">'+
      '<span>'+esc(sourceLabel)+'</span>'+
      (timeLabel?'<span aria-hidden="true">·</span><span>'+esc(timeLabel)+'</span>':'')+
     '</div>'+
    '</div>'+
   '</div>'+
   '<div class="sf-idverify-facts">'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Primary guardian</span><span class="sf-idverify-fact-value">'+esc(guardianName)+'</span></div>'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Emergency contact</span><span class="sf-idverify-fact-value">'+esc(guardianContact)+'</span></div>'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Attendance status</span><span class="sf-idverify-fact-value">'+esc(attLabel)+'</span></div>'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Barcode payload</span><span class="sf-idverify-fact-value sf-idverify-code">'+esc(report.barcodeValue)+'</span></div>'+
   '</div>'+
   '<div class="sf-idverify-actions">'+
    (canCheckIn
     ?'<button type="button" class="btn-sm" data-verify-action="checkin" data-student-id="'+esc(stu.id)+'"'+(alreadyPresent?' disabled':'')+'>'+(alreadyPresent?'Marked present today':'Mark present today')+'</button>'
     :'')+
    '<button type="button" class="secondary btn-sm" data-verify-action="profile" data-student-id="'+esc(stu.id)+'">Open full profile</button>'+
    '<button type="button" class="secondary btn-sm" data-verify-action="id_card" data-student-id="'+esc(stu.id)+'">View ID card</button>'+
   '</div>'+
  '</div>';
}

function renderIdCardVerifyHistory(){
 const listEl=$('idCardVerifyHistoryList');
 const countEl=$('idCardVerifyHistoryCount');
 const clearBtn=$('idCardVerifyClearHistoryBtn');
 if(countEl){
  countEl.textContent=idCardVerifyHistory.length+' '+(idCardVerifyHistory.length===1?'scan':'scans');
 }
 if(clearBtn){
  clearBtn.classList.toggle('hidden',idCardVerifyHistory.length===0);
 }
 if(!listEl)return;
 if(!idCardVerifyHistory.length){
  listEl.innerHTML='<p class="muted sf-idverify-history-empty">Verified and flagged scans from this session will appear here.</p>';
  return;
 }
 listEl.innerHTML=idCardVerifyHistory.map((item,idx)=>{
  const title=item.student?item.student.full_name:'Unrecognized card';
  const code=item.student?(item.student.student_code||item.barcodeValue):item.scannedValue;
  const stText=item.status==='verified'?'Verified':item.status==='pending'?'Pending':item.status==='inactive'?'Inactive':'Not found';
  const stClass='sf-idverify-history-status--'+item.status;
  return '<button type="button" class="sf-idverify-history-row" data-verify-history-idx="'+idx+'">'+
   '<span class="sf-idverify-history-main">'+
    '<span class="sf-idverify-history-name">'+esc(title)+'</span>'+
    '<span class="sf-idverify-history-sub">'+esc(code)+(item.className?' · '+esc(item.className):'')+'</span>'+
   '</span>'+
   '<span class="sf-idverify-history-right">'+
    '<span class="sf-idverify-history-status '+stClass+'">'+esc(stText)+'</span>'+
    '<span class="sf-idverify-history-time">'+esc(formatVerifyClockTime(item.verifiedAt))+'</span>'+
   '</span>'+
  '</button>';
 }).join('');
}

function processIdCardBarcodeScan(rawValue,{source='camera',format='code_128'}={}){
 const cleaned=String(rawValue||'').trim();
 if(!cleaned)return null;

 if(source==='camera'){
  const key=cleaned.toLowerCase();
  const nowMs=Date.now();
  const prevMs=idCardVerifyCooldowns.get(key)||0;
  if(nowMs-prevMs<2800)return null;
  idCardVerifyCooldowns.set(key,nowMs);
 }

 const report=lookupStudentByBarcode(cleaned,{
  students:getIdCardVerifyScopedStudents(),
  classes,
  guardians,
  todayAttendanceByStudent:getIdCardVerifyTodayAttendanceMap(),
  source,
  format,
 });

 // Enrich photo from cached student photos if DB column is empty
 if(report.student&&!report.photoUrl){
  const cached=getCachedStudentPhoto(profile?.school_id,report.student.id);
  if(cached)report.photoUrl=sanitizeStudentPhotoSource(cached,240000);
 }

 idCardVerifyHistory.unshift(report);
 if(idCardVerifyHistory.length>30)idCardVerifyHistory.length=30;

 renderIdCardVerifyResultPanel(report);
 renderIdCardVerifyHistory();
 flashIdCardVerifyViewport(report.status);
 if(typeof renderRosterInlineVerifyResult==='function')renderRosterInlineVerifyResult(report);
 if(typeof renderRosterInlineVerifyHistory==='function')renderRosterInlineVerifyHistory();
 if(typeof flashRosterInlineViewport==='function')flashRosterInlineViewport(report.status);

 if(idCardVerifySoundOn){
  playScanTone(report.status==='verified'?'success':report.status==='pending'?'info':'error');
 }

 if(report.status==='verified'&&report.student){
  showToast(report.student.full_name+' ('+(report.student.student_code||report.barcodeValue)+') verified.',{type:'success',title:'ID card verified',key:'id-verify'});
  if($('rosterAutoCheckInToggle')?.checked&&report.student.class_id&&report.todayAttendance!=='present'){
   markVerifiedStudentPresentToday(report.student.id,null).catch(()=>{});
  }
 }else if(report.status==='pending'&&report.student){
  showToast(report.student.full_name+' is pending admission approval.',{type:'warning',title:'Pending admission',key:'id-verify'});
 }else if(report.status==='inactive'&&report.student){
  showToast(report.student.full_name+' is archived/inactive.',{type:'warning',title:'Inactive student card',key:'id-verify'});
 }else{
  showToast('No student in your school matched "'+cleaned.slice(0,32)+'".',{type:'error',title:'Unrecognized ID card',key:'id-verify'});
 }

 return report;
}

async function markVerifiedStudentPresentToday(studentId,btnEl){
 const stu=students.find(s=>s.id===studentId);
 if(!stu||!stu.class_id){
  showToast('Assign this student to a class before marking attendance.',{type:'warning',title:'Class required'});
  return;
 }
 const todayIso=new Date().toISOString().slice(0,10);
 if(btnEl){
  btnEl.disabled=true;
  btnEl.textContent='Saving…';
 }
 try{
  if(typeof navigator!=='undefined'&&navigator.onLine===false){
   enqueueOfflineAttMarks(stu.class_id,todayIso,[[stu.id,'present']],false);
   idCardVerifyTodayCheckedIn.set(stu.id,'present');
   showToast(stu.full_name+' queued as Present today (offline).',{type:'warning',title:'Saved offline',key:'id-verify-att'});
  }else{
   const session=await ensureAttendanceSession(stu.class_id,todayIso);
   const {data,error}=await db
    .from('attendance_records')
    .upsert(
     {session_id:session.id,student_id:stu.id,status:'present',marked_by:user.id,marked_at:new Date().toISOString()},
     {onConflict:'session_id,student_id'}
    )
    .select('id,student_id,status')
    .single();
   if(error)throw error;
   idCardVerifyTodayCheckedIn.set(stu.id,'present');
   if($('registerClass')?.value===stu.class_id&&$('registerDate')?.value===todayIso){
    marks[stu.id]='present';
    if(data?.id)markRecordIds.set(data.id,data.student_id);
    renderRegister();
   }
   analyticsCentre.invalidate(['attendance']);
   loadAttendanceHistory().catch(()=>{});
   showToast(stu.full_name+' marked Present for '+todayIso+'.',{type:'success',title:'Attendance recorded',key:'id-verify-att'});
  }
  if(idCardVerifyActiveReport&&idCardVerifyActiveReport.student?.id===stu.id){
   idCardVerifyActiveReport.todayAttendance='present';
   renderIdCardVerifyResultPanel(idCardVerifyActiveReport);
   if(typeof renderRosterInlineVerifyResult==='function')renderRosterInlineVerifyResult(idCardVerifyActiveReport);
  }
 }catch(err){
  if(isLikelyNetworkError(err)){
   enqueueOfflineAttMarks(stu.class_id,todayIso,[[stu.id,'present']],false);
   idCardVerifyTodayCheckedIn.set(stu.id,'present');
   if(idCardVerifyActiveReport&&idCardVerifyActiveReport.student?.id===stu.id){
    idCardVerifyActiveReport.todayAttendance='present';
    renderIdCardVerifyResultPanel(idCardVerifyActiveReport);
    if(typeof renderRosterInlineVerifyResult==='function')renderRosterInlineVerifyResult(idCardVerifyActiveReport);
   }
   showToast(stu.full_name+' queued offline as Present today.',{type:'warning',title:'Saved offline',key:'id-verify-att'});
  }else{
   if(btnEl){
    btnEl.disabled=false;
    btnEl.textContent='Mark present today';
   }
   showToast(err?.message||'Could not mark attendance right now.',{type:'error',title:'Attendance error'});
  }
 }
}

function ensureIdCardVerifyScanner(){
 if(idCardVerifyScanner)return idCardVerifyScanner;
 idCardVerifyScanner=createCameraBarcodeScanner({
  videoEl:$('idCardVerifyVideo'),
  onDecode:({text,format})=>{
   if(!idCardVerifyOpen)return;
   processIdCardBarcodeScan(text,{source:'camera',format});
  },
  onStateChange:({state,message,facingMode})=>{
   updateIdCardVerifyCameraUi(state,message,facingMode);
  },
  onTorchChange:({supported,enabled})=>{
   const torchBtn=$('idCardVerifyTorchBtn');
   if(!torchBtn)return;
   torchBtn.classList.toggle('hidden',!supported);
   torchBtn.setAttribute('aria-pressed',enabled?'true':'false');
   torchBtn.textContent=enabled?'Flashlight: On':'Flashlight';
  },
 });
 return idCardVerifyScanner;
}

function closeIdCardVerifyModal(){
 idCardVerifyOpen=false;
 if(idCardVerifyScanner)idCardVerifyScanner.stop();
 const bd=$('idCardVerifyBackdrop');
 if(bd){
  bd.classList.add('hidden');
  bd.setAttribute('aria-hidden','true');
 }
 const anyOtherOpen=
  ($('studentIdCardBackdrop')&&!$('studentIdCardBackdrop').classList.contains('hidden'))||
  ($('idCardCustomizeBackdrop')&&!$('idCardCustomizeBackdrop').classList.contains('hidden'));
 if(!anyOtherOpen){
  document.body.classList.remove('modal-open');
 }
 if($('idCardVerifyPhotoInput'))$('idCardVerifyPhotoInput').value='';
}

async function openIdCardVerifyModal(){
 if(!user||!profile){
  showToast('Sign in to verify student ID cards.',{type:'warning',title:'Sign in required'});
  return;
 }
 // Stop QR attendance camera & inline roster scanner if running so devices don't conflict
 if(typeof closeQrScannerModal==='function')closeQrScannerModal();
 if(typeof stopRosterInlineScanner==='function')stopRosterInlineScanner();

 idCardVerifyOpen=true;
 idCardVerifyCooldowns.clear();
 if($('idCardVerifyManualInput'))$('idCardVerifyManualInput').value='';
 renderIdCardVerifyResultPanel(idCardVerifyActiveReport);
 renderIdCardVerifyHistory();

 const bd=$('idCardVerifyBackdrop');
 if(bd){
  bd.classList.remove('hidden');
  bd.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
 }
 updateIdCardVerifyCameraUi('starting','Requesting camera access…');
 const scanner=ensureIdCardVerifyScanner();
 await scanner.start('environment');
}

$('openIdCardVerifyBtn')?.addEventListener('click',()=>{openIdCardVerifyModal().catch(()=>{});});
$('fqVerifyIdBtn')?.addEventListener('click',()=>{openIdCardVerifyModal().catch(()=>{});});
$('closeIdCardVerifyBtn')?.addEventListener('click',closeIdCardVerifyModal);
$('doneIdCardVerifyBtn')?.addEventListener('click',closeIdCardVerifyModal);
$('idCardVerifyBackdrop')?.addEventListener('click',e=>{
 if(e.target===$('idCardVerifyBackdrop'))closeIdCardVerifyModal();
});

$('idCardVerifyRetryCamBtn')?.addEventListener('click',()=>{
 ensureIdCardVerifyScanner().start('environment').catch(()=>{});
});

$('idCardVerifyToggleCamBtn')?.addEventListener('click',()=>{
 const scanner=ensureIdCardVerifyScanner();
 if(scanner.isRunning()){
  scanner.stop();
 }else{
  scanner.start(scanner.getFacingMode()).catch(()=>{});
 }
});

$('idCardVerifySwitchCamBtn')?.addEventListener('click',()=>{
 ensureIdCardVerifyScanner().toggleCamera().catch(()=>{});
});

$('idCardVerifyFlipCamBtn')?.addEventListener('click',()=>{
 ensureIdCardVerifyScanner().toggleCamera().catch(()=>{});
});

$('idCardVerifyTorchBtn')?.addEventListener('click',()=>{
 ensureIdCardVerifyScanner().toggleTorch().catch(()=>{});
});

$('idCardVerifySoundBtn')?.addEventListener('click',()=>{
 idCardVerifySoundOn=!idCardVerifySoundOn;
 const btn=$('idCardVerifySoundBtn');
 if(btn){
  btn.textContent=idCardVerifySoundOn?'Sound: On':'Sound: Off';
  btn.setAttribute('aria-pressed',idCardVerifySoundOn?'true':'false');
 }
});

$('idCardVerifyUploadPhotoBtn')?.addEventListener('click',()=>{
 $('idCardVerifyPhotoInput')?.click();
});

$('idCardVerifyPhotoInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 try{
  showToast('Scanning ID card photo for barcode…',{type:'info',title:'Scanning photo',key:'id-verify-photo'});
  const decoded=await decodeBarcodeFromImageFile(file);
  processIdCardBarcodeScan(decoded.text,{source:'photo',format:decoded.format});
 }catch(err){
  if(idCardVerifySoundOn)playScanTone('error');
  showToast(err?.message||'Could not read a barcode from that image.',{type:'error',title:'Photo scan failed',key:'id-verify-photo'});
 }
});

$('idCardVerifyManualForm')?.addEventListener('submit',e=>{
 e.preventDefault();
 const input=$('idCardVerifyManualInput');
 const val=String(input?.value||'').trim();
 if(!val){
  showToast('Enter or scan a student admission number to verify.',{type:'warning',title:'Enter admission number',key:'id-verify'});
  input?.focus();
  return;
 }
 processIdCardBarcodeScan(val,{source:'manual',format:'code_128'});
 if(input){
  input.value='';
  input.focus();
 }
});

$('idCardVerifyResultPanel')?.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-verify-action]');
 if(!btn)return;
 const action=btn.dataset.verifyAction;
 const sid=btn.dataset.studentId;
 const stu=students.find(s=>s.id===sid);
 if(!stu)return;

 if(action==='checkin'){
  await markVerifiedStudentPresentToday(stu.id,btn);
  return;
 }
 if(action==='profile'){
  closeIdCardVerifyModal();
  setTab('classes');
  await openStudentProfile(stu.id);
  return;
 }
 if(action==='id_card'){
  closeIdCardVerifyModal();
  openStudentIdCardModal([stu]);
 }
});

$('idCardVerifyHistoryList')?.addEventListener('click',e=>{
 const row=e.target.closest('button[data-verify-history-idx]');
 if(!row)return;
 const idx=Number(row.dataset.verifyHistoryIdx);
 const entry=idCardVerifyHistory[idx];
 if(entry)renderIdCardVerifyResultPanel(entry);
});

$('idCardVerifyClearHistoryBtn')?.addEventListener('click',()=>{
 idCardVerifyHistory=[];
 idCardVerifyActiveReport=null;
 renderIdCardVerifyResultPanel(null);
 renderIdCardVerifyHistory();
 renderRosterInlineVerifyResult(null);
 renderRosterInlineVerifyHistory();
});

// ---------------------------------------------------------------------------
// Inline Rapid Barcode & QR Scanner Utility directly inside Student Management
// ---------------------------------------------------------------------------
let rosterInlineScanner=null;
let rosterInlineScanMode='both';
let rosterInlineCamActive=false;
let rosterInlineHighlightTimer=null;

function syncRosterInlineDeckLayout(){
 const deck=$('rosterInlineScannerDeck');
 const camCol=$('rosterInlineCamCol');
 if(!deck||!camCol)return;
 const camVisible=!camCol.classList.contains('hidden');
 deck.classList.toggle('is-result-only',!camVisible);
}

function showRosterInlineDeck({withCamera=false}={}){
 const deck=$('rosterInlineScannerDeck');
 const camCol=$('rosterInlineCamCol');
 if(deck)deck.classList.remove('hidden');
 if(camCol&&withCamera)camCol.classList.remove('hidden');
 syncRosterInlineDeckLayout();
}

function updateRosterInlineScanModeUi(mode){
 rosterInlineScanMode=normalizeScanMode(mode);
 if(rosterInlineScanner)rosterInlineScanner.setScanMode(rosterInlineScanMode);
 document.querySelectorAll('[data-roster-scan-mode]').forEach(btn=>{
  const active=btn.dataset.rosterScanMode===rosterInlineScanMode;
  btn.classList.toggle('is-active',active);
  btn.setAttribute('aria-pressed',active?'true':'false');
 });
 const hint=$('rosterInlineFrameHint');
 if(hint){
  hint.textContent=
   rosterInlineScanMode==='barcode'?'Align a Code 128 student ID barcode horizontally inside the frame':
   rosterInlineScanMode==='qr'?'Center a SchoolFlow student QR badge inside the frame':
   'Center barcode or QR badge inside the frame';
 }
}

function flashRosterInlineViewport(status){
 const vp=$('rosterInlineViewport');
 if(!vp)return;
 vp.classList.remove('is-flash-verified','is-flash-warning','is-flash-error');
 void vp.offsetWidth;
 const cls=status==='verified'?'is-flash-verified':(status==='pending'||status==='inactive')?'is-flash-warning':'is-flash-error';
 vp.classList.add(cls);
 setTimeout(()=>vp.classList.remove(cls),650);
}

 let rosterInlineOverlayClearTimer=null;
function clearRosterInlineDetectionBox(){
 const c=$('rosterInlineLiveCanvas');
 if(!c)return;
 const ctx=c.getContext('2d');
 if(ctx)ctx.clearRect(0,0,c.width,c.height);
}
function drawRosterInlineDetectionBox(bounds,status){
 const c=$('rosterInlineLiveCanvas');
 const vp=$('rosterInlineViewport');
 if(!c||!vp||!bounds||!Array.isArray(bounds.points)||bounds.points.length<4||!bounds.width||!bounds.height)return;
 const rect=vp.getBoundingClientRect();
 const cw=Math.max(1,Math.round(rect.width));
 const ch=Math.max(1,Math.round(rect.height));
 if(c.width!==cw||c.height!==ch){c.width=cw;c.height=ch;}
 const ctx=c.getContext('2d');
 if(!ctx)return;
 ctx.clearRect(0,0,cw,ch);
 const isFront=rosterInlineScanner?.getFacingMode()==='user';
 const sx=cw/bounds.width;
 const sy=ch/bounds.height;
 const stroke=status==='verified'?'#22c55e':(status==='pending'||status==='inactive')?'#f59e0b':'#ef4444';
 ctx.save();
 ctx.strokeStyle=stroke;
 ctx.fillStyle=status==='verified'?'rgba(34,197,94,0.16)':(status==='pending'||status==='inactive')?'rgba(245,158,11,0.16)':'rgba(239,68,68,0.16)';
 ctx.lineWidth=3;
 ctx.lineJoin='round';
 ctx.beginPath();
 bounds.points.forEach((pt,i)=>{
  const px=isFront?(cw-pt.x*sx):(pt.x*sx);
  const py=pt.y*sy;
  if(i===0)ctx.moveTo(px,py);
  else ctx.lineTo(px,py);
 });
 ctx.closePath();
 ctx.fill();
 ctx.stroke();
 ctx.restore();
 if(rosterInlineOverlayClearTimer)clearTimeout(rosterInlineOverlayClearTimer);
 rosterInlineOverlayClearTimer=setTimeout(clearRosterInlineDetectionBox,650);
}

function updateRosterInlineCameraUi(state,message='',facingMode){
 const overlay=$('rosterInlineOverlay');
 const text=$('rosterInlineOverlayText');
 const retryBtn=$('rosterInlineRetryCamBtn');
 const toggleBtn=$('rosterInlineCamToggleBtn');
 const flipBtn=$('rosterInlineFlipCamBtn');
 const flipLabel=$('rosterInlineFlipCamLabel');
 const liveInd=$('rosterInlineLiveIndicator');
 const video=$('rosterInlineVideo');

 const mode=facingMode||rosterInlineScanner?.getFacingMode()||'environment';
 const isFront=mode==='user';
 const isBusy=state==='starting';
 const isScanning=state==='scanning';
 const isUnavailable=state==='unavailable';

 rosterInlineCamActive=isScanning||isBusy;

 if(video)video.classList.toggle('is-front-camera',isFront);
 if(liveInd)liveInd.classList.toggle('hidden',!isScanning);
 if(!isScanning)clearRosterInlineDetectionBox();
 if(text&&message)text.textContent=message;
 if(overlay)overlay.classList.toggle('hidden',isScanning);
 if(retryBtn)retryBtn.classList.toggle('hidden',!(state==='error'||state==='stopped'));
 if(toggleBtn){
  toggleBtn.textContent=isScanning?'Stop camera':isBusy?'Starting…':'Start camera';
  toggleBtn.setAttribute('aria-expanded',String(isScanning||isBusy));
 }
 if(flipBtn){
  flipBtn.setAttribute('aria-pressed',isFront?'true':'false');
  flipBtn.setAttribute('aria-label',isFront?'Front camera active. Switch to rear camera':'Rear camera active. Switch to front camera');
  flipBtn.disabled=isBusy||isUnavailable;
  flipBtn.classList.toggle('hidden',isUnavailable);
 }
 if(flipLabel){
  flipLabel.textContent=isBusy?'Switching…':isFront?'Front · Flip to Rear':'Rear · Flip to Front';
 }
}

function renderRosterInlineVerifyResult(report){
 const panel=$('rosterInlineResultPanel');
 if(!panel)return;
 if(!report){
  panel.innerHTML='<p class="muted" style="margin:0;font-size:13px">Ready to verify. Point your camera at a student ID card barcode or QR badge, upload a photo, or scan with a USB reader above.</p>';
  return;
 }

 showRosterInlineDeck({withCamera:false});
 const verdictClass='sf-idverify-verdict--'+(report.status==='verified'?'verified':report.status==='pending'?'pending':report.status==='inactive'?'inactive':'not_found');
 const formatLabel=formatScanFormatLabel(report.format,report.source);
 const timeLabel=formatVerifyClockTime(report.verifiedAt);

 if(!report.student){
  panel.innerHTML=
   '<div class="sf-idverify-verdict '+verdictClass+'">'+
    '<span class="sf-idverify-verdict-icon">'+buildVerifyVerdictIconSvg(report.status)+'</span>'+
    '<div>'+
     '<span class="sf-idverify-verdict-title">'+esc(report.statusLabel)+'</span>'+
     '<span class="sf-idverify-verdict-detail">'+esc(report.statusDetail)+'</span>'+
    '</div>'+
   '</div>'+
   '<div class="sf-idverify-card-body">'+
    '<div class="sf-idverify-facts">'+
     '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Scanned value</span><span class="sf-idverify-fact-value sf-idverify-code">'+esc(report.scannedValue||'—')+'</span></div>'+
     '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Detected code</span><span class="sf-idverify-fact-value">'+esc(formatLabel)+(timeLabel?' · '+esc(timeLabel):'')+'</span></div>'+
    '</div>'+
   '</div>';
  return;
 }

 const stu=report.student;
 const primaryGuardian=report.guardians.find(g=>g.guardian_phone)||report.guardians[0]||null;
 const guardianSummary=primaryGuardian
  ?[primaryGuardian.guardian_name,primaryGuardian.guardian_phone].filter(Boolean).join(' · ')
  :'No guardian linked';
 const attRaw=report.todayAttendance||'';
 const attLabel=attRaw?formatAttStatusLabel(attRaw)+' today':'Not marked today';
 const photoHtml=report.photoUrl
  ?'<img class="sf-idverify-photo" src="'+esc(report.photoUrl)+'" alt="'+esc(stu.full_name)+'" referrerpolicy="no-referrer">'
  :'<div class="sf-idverify-photo sf-idverify-photo--initials" aria-hidden="true">'+esc(report.initials||'ST')+'</div>';
 const canCheckIn=report.status==='verified'&&Boolean(stu.class_id);
 const alreadyPresent=attRaw==='present';

 panel.innerHTML=
  '<div class="sf-idverify-verdict '+verdictClass+'">'+
   '<span class="sf-idverify-verdict-icon">'+buildVerifyVerdictIconSvg(report.status)+'</span>'+
   '<div>'+
    '<span class="sf-idverify-verdict-title">'+esc(report.statusLabel)+'</span>'+
    '<span class="sf-idverify-verdict-detail">'+esc(report.statusDetail)+'</span>'+
   '</div>'+
  '</div>'+
  '<div class="sf-idverify-card-body">'+
   '<div class="sf-idverify-student-head">'+
    photoHtml+
    '<div class="sf-idverify-student-meta">'+
     '<h3 class="sf-idverify-student-name">'+esc(stu.full_name)+'</h3>'+
     '<div class="sf-idverify-meta-line">'+
      '<span class="sf-idverify-code">'+esc(stu.student_code||report.barcodeValue)+'</span>'+
      '<span aria-hidden="true">·</span>'+
      '<span>'+esc(report.className)+'</span>'+
      '<span aria-hidden="true">·</span>'+
      '<span>'+esc(formatLabel)+'</span>'+
     '</div>'+
    '</div>'+
   '</div>'+
   '<div class="sf-idverify-facts">'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Guardian</span><span class="sf-idverify-fact-value">'+esc(guardianSummary)+'</span></div>'+
    '<div class="sf-idverify-fact"><span class="sf-idverify-fact-label">Attendance today</span><span class="sf-idverify-fact-value">'+esc(attLabel)+(timeLabel?' · '+esc(timeLabel):'')+'</span></div>'+
   '</div>'+
   '<div class="sf-idverify-actions">'+
    (canCheckIn
     ?'<button type="button" class="btn-sm" data-inline-verify-action="checkin" data-student-id="'+esc(stu.id)+'"'+(alreadyPresent?' disabled':'')+'>'+(alreadyPresent?'Marked present':'Mark present today')+'</button>'
     :'')+
    '<button type="button" class="secondary btn-sm" data-inline-verify-action="roster" data-student-id="'+esc(stu.id)+'">Find in roster</button>'+
    '<button type="button" class="secondary btn-sm" data-inline-verify-action="download_id_pdf" data-student-id="'+esc(stu.id)+'">Download ID PDF</button>'+
    '<button type="button" class="secondary btn-sm" data-inline-verify-action="profile" data-student-id="'+esc(stu.id)+'">Profile</button>'+
    '<button type="button" class="secondary btn-sm" data-inline-verify-action="id_card" data-student-id="'+esc(stu.id)+'">ID card</button>'+
   '</div>'+
  '</div>';
}

function renderRosterInlineVerifyHistory(){
 const countEl=$('rosterVerifySessionCount');
 const statsEl=$('rosterVerifyStatsLine');
 const wrap=$('rosterInlineHistoryWrap');
 const listEl=$('rosterInlineHistoryList');
 const stats=computeVerificationSessionStats(idCardVerifyHistory);
 if(countEl){
  countEl.textContent=stats.total+' '+(stats.total===1?'scan':'scans')+' this session';
 }
 if(statsEl){
  statsEl.textContent=stats.verified+' verified · '+stats.flagged+' flagged';
 }
 if(!wrap||!listEl)return;
 wrap.classList.toggle('hidden',idCardVerifyHistory.length===0);
 if(!idCardVerifyHistory.length){
  listEl.innerHTML='';
  return;
 }
 listEl.innerHTML=idCardVerifyHistory.slice(0,8).map((item,idx)=>{
  const title=item.student?item.student.full_name:'Unrecognized ID';
  const code=item.student?(item.student.student_code||item.barcodeValue):item.scannedValue;
  const stText=item.status==='verified'?'Verified':item.status==='pending'?'Pending':item.status==='inactive'?'Inactive':'Not found';
  const stClass='sf-idverify-history-status--'+item.status;
  return '<button type="button" class="sf-idverify-history-row" data-inline-history-idx="'+idx+'">'+
   '<span class="sf-idverify-history-main">'+
    '<span class="sf-idverify-history-name">'+esc(title)+'</span>'+
    '<span class="sf-idverify-history-sub">'+esc(code)+(item.className?' · '+esc(item.className):'')+'</span>'+
   '</span>'+
   '<span class="sf-idverify-history-right">'+
    '<span class="sf-idverify-history-status '+stClass+'">'+esc(stText)+'</span>'+
    '<span class="sf-idverify-history-time">'+esc(formatVerifyClockTime(item.verifiedAt))+'</span>'+
   '</span>'+
  '</button>';
 }).join('');
}

function focusStudentInRoster(stu){
 if(!stu||!stu.id)return;
 const searchEl=$('studentSearch');
 const classEl=$('directoryClass');
 const statusEl=$('directoryStatus');
 if(searchEl)searchEl.value=stu.student_code||stu.full_name||'';
 if(classEl&&classEl.value&&classEl.value!==stu.class_id)classEl.value='';
 if(statusEl){
  const adm=stu.admission_status||'admitted';
  if(adm==='pending')statusEl.value='pending';
  else if(stu.active===false||adm==='rejected')statusEl.value='inactive';
  else statusEl.value='active';
 }
 renderStudentDirectory();
 const rowEl=document.querySelector('#studentDirectory [data-student-row="'+CSS.escape(stu.id)+'"]');
 if(rowEl){
  document.querySelectorAll('#studentDirectory .sf-roster-row--verified-hit').forEach(el=>el.classList.remove('sf-roster-row--verified-hit'));
  rowEl.classList.add('sf-roster-row--verified-hit');
  rowEl.scrollIntoView({behavior:'smooth',block:'center'});
  if(rosterInlineHighlightTimer)clearTimeout(rosterInlineHighlightTimer);
  rosterInlineHighlightTimer=setTimeout(()=>rowEl.classList.remove('sf-roster-row--verified-hit'),4500);
 }
}

function ensureRosterInlineScanner(){
 if(rosterInlineScanner)return rosterInlineScanner;
 rosterInlineScanner=createCameraBarcodeScanner({
  videoEl:$('rosterInlineVideo'),
  scanMode:rosterInlineScanMode,
  onDecode:({text,format,bounds})=>{
   if(!rosterInlineCamActive)return;
   const rep=processIdCardBarcodeScan(text,{source:'camera',format});
   if(rep&&bounds)drawRosterInlineDetectionBox(bounds,rep.status);
  },
  onStateChange:({state,message,facingMode})=>{
   updateRosterInlineCameraUi(state,message,facingMode);
  },
  onTorchChange:({supported,enabled})=>{
   const torchBtn=$('rosterInlineTorchBtn');
   if(!torchBtn)return;
   torchBtn.classList.toggle('hidden',!supported);
   torchBtn.setAttribute('aria-pressed',enabled?'true':'false');
   torchBtn.textContent=enabled?'Flashlight: On':'Flashlight';
  },
 });
 return rosterInlineScanner;
}

function stopRosterInlineScanner({hideDeck=false}={}){
 rosterInlineCamActive=false;
 if(rosterInlineScanner)rosterInlineScanner.stop();
 const camCol=$('rosterInlineCamCol');
 if(camCol)camCol.classList.add('hidden');
 const deck=$('rosterInlineScannerDeck');
 if(deck&&hideDeck)deck.classList.add('hidden');
 syncRosterInlineDeckLayout();
 updateRosterInlineCameraUi('stopped','Camera stopped.');
}

async function startRosterInlineScanner(preferredFacing='environment'){
 if(!user||!profile){
  showToast('Sign in to scan student ID barcodes and QR badges.',{type:'warning',title:'Sign in required'});
  return;
 }
 if(typeof closeQrScannerModal==='function')closeQrScannerModal();
 if(idCardVerifyOpen)closeIdCardVerifyModal();
 idCardVerifyCooldowns.clear();
 showRosterInlineDeck({withCamera:true});
 updateRosterInlineCameraUi('starting','Requesting camera access…');
 const scanner=ensureRosterInlineScanner();
 scanner.setScanMode(rosterInlineScanMode);
 await scanner.start(preferredFacing);
}

document.querySelectorAll('[data-roster-scan-mode]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  updateRosterInlineScanModeUi(btn.dataset.rosterScanMode);
 });
});

$('rosterInlineCamToggleBtn')?.addEventListener('click',()=>{
 if(rosterInlineScanner&&rosterInlineScanner.isRunning()){
  stopRosterInlineScanner({hideDeck:!idCardVerifyActiveReport&&idCardVerifyHistory.length===0});
 }else{
  startRosterInlineScanner('environment').catch(()=>{});
 }
});

$('rosterInlineFlipCamBtn')?.addEventListener('click',()=>{
 ensureRosterInlineScanner().toggleCamera().catch(()=>{});
});

$('rosterInlineRetryCamBtn')?.addEventListener('click',()=>{
 ensureRosterInlineScanner().start(ensureRosterInlineScanner().getFacingMode()).catch(()=>{});
});

$('rosterInlineTorchBtn')?.addEventListener('click',()=>{
 ensureRosterInlineScanner().toggleTorch().catch(()=>{});
});

$('rosterInlineSoundBtn')?.addEventListener('click',()=>{
 idCardVerifySoundOn=!idCardVerifySoundOn;
 const label=idCardVerifySoundOn?'Sound: On':'Sound: Off';
 const pressed=idCardVerifySoundOn?'true':'false';
 ['rosterInlineSoundBtn','idCardVerifySoundBtn'].forEach(id=>{
  const el=$(id);
  if(el){
   el.textContent=label;
   el.setAttribute('aria-pressed',pressed);
  }
 });
});

$('rosterInlineCloseDeckBtn')?.addEventListener('click',()=>{
 stopRosterInlineScanner({hideDeck:true});
});

$('rosterInlinePhotoBtn')?.addEventListener('click',()=>{
 $('rosterInlinePhotoInput')?.click();
});

$('rosterInlinePhotoInput')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];
 e.target.value='';
 if(!file)return;
 try{
  showToast('Scanning photo for barcode or QR badge…',{type:'info',title:'Scanning photo',key:'id-verify-photo'});
  const decoded=await decodeBarcodeFromImageFile(file);
  processIdCardBarcodeScan(decoded.text,{source:'photo',format:decoded.format});
 }catch(err){
  if(idCardVerifySoundOn)playScanTone('error');
  showToast(err?.message||'Could not read a barcode or QR badge from that image.',{type:'error',title:'Photo scan failed',key:'id-verify-photo'});
 }
});

$('rosterOpenFullVerifyBtn')?.addEventListener('click',()=>{
 openIdCardVerifyModal().catch(()=>{});
});

$('rosterRapidVerifyForm')?.addEventListener('submit',e=>{
 e.preventDefault();
 const input=$('rosterRapidVerifyInput');
 const val=String(input?.value||'').trim();
 if(!val){
  showToast('Scan a barcode/QR badge or enter an admission number to verify.',{type:'warning',title:'Enter ID code',key:'id-verify'});
  input?.focus();
  return;
 }
 const fmt=val.toUpperCase().startsWith('SF1:')?'qr_code':'code_128';
 processIdCardBarcodeScan(val,{source:'manual',format:fmt});
 if(input){
  input.value='';
  input.focus();
 }
});

$('rosterInlineResultPanel')?.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-inline-verify-action]');
 if(!btn)return;
 const action=btn.dataset.inlineVerifyAction;
 const sid=btn.dataset.studentId;
 const stu=students.find(s=>s.id===sid);
 if(!stu)return;

 if(action==='checkin'){
  await markVerifiedStudentPresentToday(stu.id,btn);
  return;
 }
 if(action==='roster'){
  focusStudentInRoster(stu);
  return;
 }
 if(action==='download_id_pdf'){
  downloadRosterIdCardsPdfDirect([stu],{filenameSlug:(stu.full_name||'student')+'-id-card',buttonEl:btn});
  return;
 }
 if(action==='profile'){
  await openStudentProfile(stu.id);
  return;
 }
 if(action==='id_card'){
  openStudentIdCardModal([stu]);
 }
});

$('rosterInlineHistoryList')?.addEventListener('click',e=>{
 const row=e.target.closest('button[data-inline-history-idx]');
 if(!row)return;
 const idx=Number(row.dataset.inlineHistoryIdx);
 const entry=idCardVerifyHistory[idx];
 if(entry)renderRosterInlineVerifyResult(entry);
});

$('classesHeaderRapidScanBtn')?.addEventListener('click',()=>{
 const sec=$('studentRapidVerifySection');
 sec?.scrollIntoView({behavior:'smooth',block:'start'});
 $('rosterRapidVerifyInput')?.focus();
 if(!rosterInlineScanner||!rosterInlineScanner.isRunning()){
  startRosterInlineScanner('environment').catch(()=>{});
 }
});

$('rosterInlineExportLogBtn')?.addEventListener('click',()=>{
 if(!idCardVerifyHistory.length){
  showToast('Scan at least one student ID before exporting the verification log.',{type:'warning',title:'No verifications yet'});
  return;
 }
 const {headers,rows}=buildVerificationLogCsv(idCardVerifyHistory);
 const stamp=new Date().toISOString().slice(0,10);
 downloadCsv('student-id-verifications-'+stamp+'.csv',headers,rows);
 showToast('Exported '+rows.length+' ID verification record'+(rows.length===1?'':'s')+' to CSV.',{type:'success',title:'Verification log exported',key:'id-verify-csv'});
});

$('rosterInlineClearHistoryBtn')?.addEventListener('click',()=>{
 idCardVerifyHistory=[];
 idCardVerifyActiveReport=null;
 renderIdCardVerifyResultPanel(null);
 renderIdCardVerifyHistory();
 renderRosterInlineVerifyResult(null);
 renderRosterInlineVerifyHistory();
 if(!rosterInlineCamActive){
  $('rosterInlineScannerDeck')?.classList.add('hidden');
 }
});

const rosterHardwareWedge=createHardwareScannerBuffer({
 maxInterKeyMs:65,
 minLength:4,
 onScan:(scanned)=>{
  if(activeTab!=='classes'||!user||!profile)return;
  const fmt=scanned.toUpperCase().startsWith('SF1:')?'qr_code':'code_128';
  processIdCardBarcodeScan(scanned,{source:'manual',format:fmt});
 },
});

async function executeDashboardShortcut(shortcutId,btnEl=null){
 if(!user||!profile)return;
 if(billingState?.subscription?.isLocked){
  renderSubscriptionEnforcement();
  return;
 }
 switch(shortcutId){
  case 'record_attendance':
   setTab('attendance');
   if($('attModeRegisterBtn')&&!$('attModeRegisterBtn').classList.contains('is-active')){
    $('attModeRegisterBtn').click();
   }
   setTimeout(()=>{
    const sel=$('registerClass');
    if(sel&&!sel.value&&!sel.disabled)sel.focus();
    else $('registerList')?.scrollIntoView({behavior:'smooth',block:'nearest'});
   },80);
   return;
  case 'monthly_att_pdf':
   await triggerMonthlyAttendancePdfDownload(btnEl);
   return;
  case 'generate_reports':
   setTab('reports');
   return;
  case 'record_results':
   setTab('results');
   return;
  case 'collect_fees':
   if(canManageStaffFees())setTab('fees');
   else setTab('results');
   return;
  case 'scan_student_id':
   setTab('classes');
   setTimeout(()=>{
    $('studentRapidVerifySection')?.scrollIntoView({behavior:'smooth',block:'start'});
    $('rosterRapidVerifyInput')?.focus();
   },60);
   return;
  case 'qr_badges':
   rosterViewMode='qr_cards';
   setTab('classes');
   setTimeout(()=>{
    $('studentDirectory')?.scrollIntoView({behavior:'smooth',block:'start'});
   },80);
   return;
  default:
   return;
 }
}

$('dashboardShortcutActions')?.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-dashboard-shortcut]');
 if(!btn)return;
 executeDashboardShortcut(btn.dataset.dashboardShortcut,btn);
});

document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&idCardVerifyOpen){
  e.preventDefault();
  closeIdCardVerifyModal();
  return;
 }
 if(e.altKey&&e.shiftKey&&(e.key==='V'||e.key==='v')&&user&&profile){
  e.preventDefault();
  if(activeTab!=='classes')setTab('classes');
  $('studentRapidVerifySection')?.scrollIntoView({behavior:'smooth',block:'start'});
  setTimeout(()=>$('rosterRapidVerifyInput')?.focus(),60);
  return;
 }
 if(user&&profile&&!document.body.classList.contains('modal-open')){
  const tag=String(document.activeElement?.tagName||'').toUpperCase();
  const editable=tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||Boolean(document.activeElement?.isContentEditable);
  if(!editable){
   const matchedShortcut=matchDashboardShortcutHotkey(e,profile?.role);
   if(matchedShortcut){
    e.preventDefault();
    const btn=$('dashboardShortcutActions')?.querySelector(`[data-dashboard-shortcut="${matchedShortcut.id}"]`)||null;
    executeDashboardShortcut(matchedShortcut.id,btn);
    return;
   }
  }
 }
 // Real-time USB/Bluetooth hardware scanner wedge auto-capture while on Student Management tab
 if(activeTab==='classes'&&user&&profile&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!document.body.classList.contains('modal-open')){
  const tag=String(document.activeElement?.tagName||'').toUpperCase();
  const editable=tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||Boolean(document.activeElement?.isContentEditable);
  if(!editable){
   const matched=rosterHardwareWedge.feedKey(e.key);
   if(matched)e.preventDefault();
  }
 }
});

window.addEventListener('pagehide',()=>{
 if(idCardVerifyScanner)idCardVerifyScanner.stop();
 if(rosterInlineScanner)rosterInlineScanner.stop();
});

window.__schoolflowModuleReady = true;
start();
