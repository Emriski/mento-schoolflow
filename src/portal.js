import { createClient } from "@supabase/supabase-js";
import { createAudioRecorder, attachMicDictationButton, mountGeminiAssistant } from "./ai-helpers.js";
import {
 installMapsQuotaDefense,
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

// Use production only on the canonical live domains. Vercel previews and local testing use isolated staging.
const isProductionHost=['mento-schoolflow.vercel.app','mento-schoolflow-mento-solutions.vercel.app','mento-schoolflow-git-main-mento-solutions.vercel.app'].includes(window.location.hostname);
const SUPABASE_URL=isProductionHost?'https://rkwcfkkckfitcgvstekr.supabase.co':'https://jzrxzbejnudzkhbjyxai.supabase.co';
const SUPABASE_PUBLISHABLE_KEY=isProductionHost?'sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC':'sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o';
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
const $=id=>document.getElementById(id);
let user=null,profile=null,classes=[],students=[],staff=[],guardians=[],marks={},reportRows=[],activeTab='overview';
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
$('registerDate').value=today();const monthAgo=new Date();monthAgo.setDate(monthAgo.getDate()-29);$('reportFrom').value=[monthAgo.getFullYear(),String(monthAgo.getMonth()+1).padStart(2,'0'),String(monthAgo.getDate()).padStart(2,'0')].join('-');$('reportTo').value=today();
function msg(text,type=''){const el=$('message');el.textContent=text;el.className='message'+(type?' '+type:'');el.classList.remove('hidden');}
function workspaceLoadFailed(error){show('authView');msg('Your sign-in is still active, but SchoolFlow could not finish loading your workspace. '+(error?.message||String(error))+' You can retry without signing in again.','error');$('retryWorkspaceBtn').classList.remove('hidden')}
$('retryWorkspaceBtn').addEventListener('click',async()=>{const b=$('retryWorkspaceBtn');b.disabled=true;b.textContent='Retrying…';try{if(!user){const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(!session)throw new Error('Your session has expired. Please sign in again.');user=session.user;}await loadProfile();b.classList.add('hidden');b.textContent='Retry loading workspace';}catch(error){workspaceLoadFailed(error)}finally{b.disabled=false}});
function clearMsg(){$('message').classList.add('hidden')}
function busy(form,on){form.querySelectorAll('button').forEach(b=>b.disabled=on)}
function show(view){['authView','setupView','appView'].forEach(id=>$(id).classList.toggle('hidden',id!==view));$('signOutBtn').classList.toggle('hidden',view==='authView')}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setTab(tab){activeTab=tab;document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));['overview','attendance','admissions','intake','fees','results','classes','staff','parents','reports','messages','finance'].forEach(t=>$('tab-'+t).classList.toggle('hidden',t!==tab));if(tab==='overview')renderWorkspaceOverview();if(tab==='messages'){prepareStaffNewChat();loadStaffConversations().catch(e=>staffChatStatus(e.message));}if(tab==='parents'&&['admin','head_teacher'].includes(profile?.role))loadParentLinks().catch(e=>parentLinkMessage(e.message,'error'));if(tab==='reports')loadReports().catch(e=>msg(e.message||'Unable to load reports.','error'));if(tab==='admissions'){loadAdmissions().catch(e=>msg(e.message||'Unable to load admissions.','error'));initAdmissionsAutocomplete();}if(tab==='classes'){initCatchmentMapPanel();}if(tab==='intake')renderIntake();if(tab==='fees'&&profile?.role==='admin')loadFeeRecords().catch(e=>msg(e.message||'Unable to load school fees.','error'));if(tab==='results')loadResults().catch(e=>msg(e.message||'Unable to load results.','error'));if(tab==='finance')loadFinanceSection(activeFinanceTab).catch(e=>financeMsg(e.message||'Unable to load finance data.','error'))}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));document.querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));

let staffActiveConversation=null,staffChatChannel=null,staffPendingMessageId=null;
function staffChatStatus(t){$('staffChatStatus').textContent=t||''}
function staffNewStatus(t){$('staffNewChatStatus').textContent=t||''}
async function loadStaffConversations(){
 const {data,error}=await db.from('school_conversations').select('id,subject,conversation_type,updated_at').order('updated_at',{ascending:false});
 if(error)throw error;
 $('staffConversationList').innerHTML=(data||[]).map(x=>'<button type="button" class="secondary" style="display:block;width:100%;margin:6px 0;text-align:left" data-staff-conversation="'+esc(x.id)+'"><strong>'+esc(x.subject)+'</strong><br><small>'+esc(x.conversation_type.replaceAll('_',' '))+'</small></button>').join('')||'<p class="notice">No conversations yet.</p>';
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
 try{const {data,error}=await db.from('student_guardians').select('guardian_user_id,guardian_name,guardian_email').eq('student_id',id).not('guardian_user_id','is',null);if(error)throw error;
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
 staffChatChannel=db.channel('staff-chat-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'school_messages',filter:'conversation_id=eq.'+id},()=>renderStaffMessages().catch(e=>staffChatStatus(e.message))).subscribe();
}
async function renderStaffMessages(){
 if(!staffActiveConversation)return;
 const {data,error}=await db.from('school_messages').select('id,sender_id,body,created_at').eq('conversation_id',staffActiveConversation).order('created_at',{ascending:true}).limit(300);if(error)throw error;
 $('staffChatMessages').innerHTML=(data||[]).map(x=>'<div style="padding:10px;margin:7px 0;border-radius:10px;background:'+(x.sender_id===user.id?'#efedff':'#f7f7fb')+'"><div>'+esc(x.body).replace(/\n/g,'<br>')+'</div><small>'+esc(new Date(x.created_at).toLocaleString())+'</small></div>').join('')||'<p class="muted">No messages yet.</p>';
 $('staffChatMessages').scrollTop=$('staffChatMessages').scrollHeight;
}
async function sendStaffMessage(){
 const body=$('staffChatBody').value.trim();if(!body||!staffActiveConversation)return;
 $('staffSendMessage').disabled=true;staffChatStatus('Sending…');
 if(!staffPendingMessageId)staffPendingMessageId=crypto.randomUUID();
 try{const {error}=await db.from('school_messages').insert({conversation_id:staffActiveConversation,sender_id:user.id,client_message_id:staffPendingMessageId,body});if(error)throw error;$('staffChatBody').value='';staffPendingMessageId=null;staffChatStatus('Sent');await renderStaffMessages()}
 catch(e){staffChatStatus('Message not sent: '+e.message+'. Your text is still here—retry when ready.')}
 finally{$('staffSendMessage').disabled=false}
}
$('staffConversationList').addEventListener('click',e=>{const b=e.target.closest('[data-staff-conversation]');if(b)openStaffConversation(b.dataset.staffConversation).catch(x=>staffChatStatus(x.message))});
$('staffSendMessage').addEventListener('click',sendStaffMessage);
$('staffChatBody').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendStaffMessage()}});

function renderWorkspaceOverview(){
 const activeStudents=students.filter(s=>s.active!==false&&(s.admission_status||'admitted')==='admitted');
 const pendingAdmissions=students.filter(s=>(s.admission_status||'admitted')==='pending').length;
 const teacherCount=staff.filter(s=>s.role==='teacher').length;
 const isTeacher=profile?.role==='teacher',isAdmin=profile?.role==='admin';
 const assignedClass=classes.find(c=>c.teacher_id===user?.id);
 const classStudents=assignedClass?activeStudents.filter(s=>s.class_id===assignedClass.id):[];
 const metrics=isTeacher?[
  ['Assigned class',assignedClass?.name||'Not assigned',assignedClass?'Your teaching assignment':'Ask an administrator to assign a class'],
  ['Students in class',classStudents.length,'Active students in your assigned class'],
  ['Attendance marked',Object.keys(marks).filter(id=>marks[id]).length,'Marks in the selected class register'],
  ['School classes',classes.length,'Classes visible to your account']
 ]:[
  ['Active students',activeStudents.length,'Approved and active student records'],
  ['Classes',classes.length,'Class groups in this school'],
  ['Teaching staff',teacherCount,'Teacher profiles in this workspace'],
  ...(isAdmin?[['Fees collected',naira(feeRecords.reduce((sum,r)=>sum+Number(r.amount_paid||0),0)),'Payments recorded for '+currentAcademicYear()]]:[['Admissions to review',pendingAdmissions,'Applications awaiting a decision']])
 ];
 $('overviewMetrics').innerHTML=metrics.map(x=>'<article class="overview-metric"><div class="overview-metric-label">'+esc(x[0])+'</div><div class="overview-metric-value">'+esc(x[1])+'</div><div class="overview-metric-note">'+esc(x[2])+'</div></article>').join('');
 const firstName=(profile?.full_name||'').trim().split(/\s+/)[0]||'there';
 $('overviewGreeting').textContent='Welcome, '+firstName;
 $('overviewDescription').textContent=isTeacher?'Your class workspace is ready. Keep attendance and learning records up to date.':'Here is a practical snapshot of your school operations.';
 const actions=isTeacher?[['Take attendance','attendance'],['Open my class','intake'],['Enter results','results'],['Messages','messages']]:isAdmin?[['Add a student','classes'],['Review admissions','admissions'],['Record school fees','fees'],['Take attendance','attendance'],['Invite staff','staff'],['View reports','reports']]:[['Review admissions','admissions'],['Manage classes & students','classes'],['Take attendance','attendance'],['View reports','reports']];
 $('overviewActions').innerHTML=actions.map(x=>'<button type="button" class="overview-action" data-open-tab="'+x[1]+'"><span>'+esc(x[0])+'</span><span aria-hidden="true">›</span></button>').join('');
 $('overviewActions').querySelectorAll('[data-open-tab]').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.openTab)));
 const snapshot=isTeacher?[['Your assigned class',assignedClass?.name||'No class assigned'],['Active class roster',classStudents.length+' students'],['Attendance status',classStudents.length?(Object.keys(marks).filter(id=>marks[id]).length+' of '+classStudents.length+' marked'):'No roster available'],['Your role','Teacher']]:[['School staff',staff.length+' profiles'],['Active student records',activeStudents.length],['Pending admissions',pendingAdmissions],...(isAdmin?[['Fee records',feeRecords.length+' entries']]:[])];
 $('overviewSnapshot').innerHTML=snapshot.map(x=>'<div class="overview-snapshot-row"><span>'+esc(x[0])+'</span><strong>'+esc(x[1])+'</strong></div>').join('');
 $('workspaceDate').textContent=new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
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
$('financeFeeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const amount=Number($('financeFeeAmount').value);const {error}=await db.rpc('schoolflow_record_fee_payment',{p_fee_record_id:$('financeFeeStudent').value,p_amount:amount,p_payment_method:$('financeFeeMethod').value,p_reference:$('financeFeeReference').value.trim()||null,p_note:$('financeFeeNote').value.trim()||null});if(error)throw error;e.currentTarget.reset();financeMsg('Fee payment saved. A receipt entry has been added to the ledger.','success');await loadFinanceFees()}catch(err){financeMsg(err.message||'Could not record fee payment.','error')}finally{b.disabled=false}});
$('financeRefreshFees').addEventListener('click',()=>loadFinanceFees().catch(e=>financeMsg(e.message,'error')));
async function loadFinanceIncome(){
 const rows=await financeQuery('school_income_records','id,category,description,amount,received_at,source,reference,note,status','finance.income.view','received_at');
 $('financeIncomeRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(new Date(r.received_at).toLocaleDateString('en-GB'))+'</td><td>'+esc(r.description)+'</td><td>'+esc(r.category)+'</td><td>'+esc(money(r.amount))+'</td><td>'+esc(r.status)+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No other income entries recorded yet.</p>';
 $('financeIncomeForm').classList.toggle('hidden',!financeCan('finance.income.record'));
}
$('financeIncomeDate').value=today();
$('financeIncomeForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_income_records').insert({school_id:profile.school_id,category:$('financeIncomeCategory').value,description:$('financeIncomeDescription').value.trim(),amount:Number($('financeIncomeAmount').value),received_at:new Date($('financeIncomeDate').value+'T12:00:00').toISOString(),source:$('financeIncomeSource').value.trim()||null,reference:$('financeIncomeReference').value.trim()||null,note:$('financeIncomeNote').value.trim()||null,recorded_by:user.id});if(error)throw error;e.currentTarget.reset();$('financeIncomeDate').value=today();financeMsg('Income entry saved.','success');await loadFinanceIncome()}catch(err){financeMsg(err.message||'Could not save income.','error')}finally{b.disabled=false}});
async function loadFinanceExpenses(){
 let rows=[];if(financeCan('finance.expenses.view'))rows=await financeQuery('school_expenses','id,category,description,amount,expense_date,supplier,status,requested_by','finance.expenses.view','expense_date');else if(financeCan('finance.expenses.record')){const {data,error}=await db.from('school_expenses').select('id,category,description,amount,expense_date,supplier,status,requested_by').eq('school_id',profile.school_id).eq('requested_by',user.id).order('expense_date',{ascending:false});if(error)throw error;rows=data||[]}
 $('financeExpenseRows').innerHTML=rows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.expense_date)+'</td><td>'+esc(r.description)+'<br><small>'+esc(r.category)+(r.supplier?' · '+esc(r.supplier):'')+'</small></td><td>'+esc(money(r.amount))+'</td><td>'+esc(r.status)+'</td><td>'+(r.requested_by===user.id&&r.status==='draft'?'<button class="secondary" data-expense-action="submit" data-expense-id="'+esc(r.id)+'">Submit</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='submitted'?'<button class="secondary" data-expense-action="approve" data-expense-id="'+esc(r.id)+'">Approve</button> <button class="secondary" data-expense-action="reject" data-expense-id="'+esc(r.id)+'">Reject</button>':'')+(financeCan('finance.expenses.approve')&&r.status==='approved'?'<button data-expense-action="mark_paid" data-expense-id="'+esc(r.id)+'">Mark paid</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No expense records yet.</p>';
 $('financeExpenseForm').classList.toggle('hidden',!financeCan('finance.expenses.record'));
}
$('financeExpenseDate').value=today();
$('financeExpenseForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_expenses').insert({school_id:profile.school_id,category:$('financeExpenseCategory').value,description:$('financeExpenseDescription').value.trim(),amount:Number($('financeExpenseAmount').value),expense_date:$('financeExpenseDate').value,supplier:$('financeExpenseSupplier').value.trim()||null,receipt_path:$('financeExpenseReceipt').value.trim()||null,requested_by:user.id,status:'draft'});if(error)throw error;e.currentTarget.reset();$('financeExpenseDate').value=today();financeMsg('Draft expense saved. Submit it for approval from the expense list.','success');await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not save expense.','error')}finally{b.disabled=false}});
$('financeExpenseRows').addEventListener('click',async e=>{const b=e.target.closest('[data-expense-action]');if(!b)return;b.disabled=true;try{let reason=null;if(b.dataset.expenseAction==='reject')reason=prompt('Reason for rejecting this expense:');const {error}=await db.rpc('schoolflow_transition_expense',{p_expense_id:b.dataset.expenseId,p_action:b.dataset.expenseAction,p_reason:reason,p_payment_reference:null});if(error)throw error;financeMsg('Expense status updated.','success');await loadFinanceExpenses()}catch(err){financeMsg(err.message||'Could not update expense.','error')}finally{b.disabled=false}});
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
$('financeSalaryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;try{const {error}=await db.from('school_salary_records').insert({school_id:profile.school_id,staff_user_id:$('financeSalaryStaff').value,pay_period_start:$('financeSalaryStart').value,pay_period_end:$('financeSalaryEnd').value,gross_amount:Number($('financeSalaryGross').value),deductions:Number($('financeSalaryDeductions').value),currency_code:financeCurrency,note:$('financeSalaryNote').value.trim()||null,created_by:user.id});if(error)throw error;e.currentTarget.reset();financeMsg('Salary record created.','success');await loadFinancePayroll()}catch(err){financeMsg(err.message||'Could not create salary record.','error')}finally{b.disabled=false}});
$('financePayrollRows').addEventListener('click',async e=>{const b=e.target.closest('[data-salary-pay]');if(!b)return;const amount=prompt('Amount paid (outstanding balance '+money(b.dataset.salaryNet)+'):');if(amount===null)return;const value=Number(amount);if(!Number.isFinite(value)||value<=0){financeMsg('Enter a valid positive payment amount.','error');return}b.disabled=true;try{const {error}=await db.rpc('schoolflow_record_salary_payment',{p_salary_record_id:b.dataset.salaryPay,p_amount:value,p_payment_method:'bank_transfer',p_reference:null,p_note:null});if(error)throw error;financeMsg('Salary payment recorded.','success');await loadFinancePayroll()}catch(err){financeMsg(err.message||'Could not record salary payment.','error')}finally{b.disabled=false}});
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
async function loadWorkspace(){if(!user||!profile){show('authView');throw new Error('Your staff profile could not be loaded. Please sign in again.')}show('appView');$('welcomeTitle').textContent=profile.full_name;const {data:school,error:schoolError}=await workspaceStep('Loading school details',()=>db.from('schools').select('name').eq('id',profile.school_id).maybeSingle());if(schoolError)throw new Error('School details failed: '+schoolError.message);schoolDisplayName=school?.name||'SchoolFlow';$('welcomeSub').textContent=(school?.name||'School workspace')+' · '+profile.role.replace('_',' ');$('roleBadge').textContent=profile.role.replace('_',' ');document.querySelector('[data-tab="admissions"]').classList.toggle('hidden',!['admin','head_teacher'].includes(profile.role));document.querySelector('[data-tab="intake"]').classList.toggle('hidden',profile.role!=='teacher');document.querySelector('[data-tab="fees"]').classList.toggle('hidden',profile.role!=='admin');document.querySelector('[data-tab="parents"]').classList.toggle('hidden',!['admin','head_teacher'].includes(profile.role));$('classCreateArea').classList.toggle('hidden',!['admin','head_teacher'].includes(profile.role));$('studentForm').classList.toggle('hidden',profile.role!=='admin');$('inviteForm').classList.toggle('hidden',!['admin','head_teacher'].includes(profile.role)); $('inviteRole').querySelector('option[value="admin"]').disabled=profile.role!=='admin';$('inviteRole').querySelector('option[value="parent"]').disabled=profile.role!=='admin';$('inviteParentStudentWrap').classList.add('hidden');$('admissionForm').classList.toggle('hidden',profile.role!=='admin');$('admissionDate').value=today();await workspaceStep('Loading staff',loadStaff);await workspaceStep('Loading classes',loadClasses);await workspaceStep('Loading students',loadStudents);await workspaceStep('Loading attendance',loadRegister);await workspaceStep('Loading admissions',loadAdmissions);renderRegister();renderClasses();renderStaff();renderIntake();if(profile.role==='admin')await workspaceStep('Loading fee records',loadFeeRecords);if(typeof staffAssistant!=='undefined')staffAssistant.refreshPrompts();setTab('overview');msg('You are signed in. Your school workspace is ready.','success')}
async function loadClasses(){const activeProfile=profile;if(!activeProfile?.role||!activeProfile?.school_id)throw new Error('Your staff session or school is no longer available while classes are loading. Please sign in again.');let {data:existingClasses,error:loadError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');if(loadError)throw loadError;existingClasses=existingClasses||[];if(existingClasses.length===0&&['admin','head_teacher'].includes(activeProfile.role)){const standardClasses=['Pre-Nursery','Nursery 1','Nursery 2','Nursery 3','Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JS 1','JS 2','JS 3','SS 1','SS 2','SS 3'];const existingNames=new Set(existingClasses.map(c=>c.name.trim().toLowerCase()));const missingClasses=standardClasses.filter(name=>!existingNames.has(name.toLowerCase()));if(missingClasses.length){const {error:seedError}=await db.from('classes').upsert(missingClasses.map(name=>({school_id:activeProfile.school_id,name,teacher_id:null})),{onConflict:'school_id,name',ignoreDuplicates:true});if(seedError)throw seedError;const {data:refreshedClasses,error:refreshError}=await db.from('classes').select('id,name,teacher_id').eq('school_id',activeProfile.school_id).order('name');if(refreshError)throw refreshError;existingClasses=refreshedClasses||[];}}const standardOrder=['Pre-Nursery','Nursery 1','Nursery 2','Nursery 3','Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JS 1','JS 2','JS 3','SS 1','SS 2','SS 3'];classes=existingClasses.sort((a,b)=>{const ai=standardOrder.findIndex(n=>n.toLowerCase()===a.name.trim().toLowerCase()),bi=standardOrder.findIndex(n=>n.toLowerCase()===b.name.trim().toLowerCase());return (ai<0?999:ai)-(bi<0?999:bi)||a.name.localeCompare(b.name)});const opts='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');$('registerClass').innerHTML=opts;$('studentClass').innerHTML=opts;$('admissionClass').innerHTML=opts;$('classTeacher').innerHTML='<option value="">Unassigned</option>'+staff.filter(p=>p.role==='teacher').map(p=>'<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');$('reportClass').innerHTML='<option value="">All accessible classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');if($('mapClassFilter'))$('mapClassFilter').innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');if(activeProfile.role==='teacher'){$('registerClass').value=classes.find(c=>c.teacher_id===user.id)?.id||'';$('registerClass').disabled=true}else{$('registerClass').disabled=false}}
async function loadStudents(){const {data,error}=await db.from('students').select('id,full_name,student_code,class_id,active,created_at,admission_date,admission_status').order('full_name');if(error)throw error;students=data||[];$("directoryClass").innerHTML='<option value="">All classes</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');if($('mapPinStudent'))$('mapPinStudent').innerHTML='<option value="">Choose a student to pin</option>'+students.filter(s=>s.active!==false).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+(s.student_code?' · '+esc(s.student_code):'')+'</option>').join('');renderStudentDirectory();if(typeof syncCatchmentMapData==='function')syncCatchmentMapData()}
async function loadStaff(){const {data,error}=await db.from('profiles').select('id,full_name,role').order('full_name');if(error)throw error;staff=data||[]}
function parentLinkMessage(t,type=''){const el=$('parentLinkMessage');el.textContent=t;el.className='message'+(type?' '+type:'');el.classList.remove('hidden')}
async function loadParentLinks(){if(!['admin','head_teacher'].includes(profile?.role))return;$('parentLinkStudent').innerHTML='<option value="">Choose a student</option>'+students.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+' · '+esc(s.student_code||'No ID')+'</option>').join('');const {data,error}=await db.from('student_guardians').select('student_id,guardian_name,guardian_email,guardian_phone,guardian_user_id').order('guardian_name');if(error)throw error;const rows=data||[];$('parentLinksList').innerHTML=rows.map(g=>{const st=students.find(s=>s.id===g.student_id);return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(st?.full_name||'Student record')+'</strong><br><small>'+esc(g.guardian_name)+' · '+esc(g.guardian_email||'No email recorded')+' · '+esc(g.guardian_phone||'No phone')+'</small></div><span class="status">'+(g.guardian_user_id?'Account linked':'Not linked')+'</span></div>'}).join('')||'<p class="muted">No guardian records found.</p>'}
$('refreshParentLinks').addEventListener('click',()=>loadParentLinks().catch(e=>parentLinkMessage(e.message,'error')));
$('linkParentAccount').addEventListener('click',async()=>{const b=$('linkParentAccount');b.disabled=true;try{if(!['admin','head_teacher'].includes(profile?.role))throw new Error('Only school leadership can link parent accounts.');const studentId=$('parentLinkStudent').value,email=$('parentLinkEmail').value.trim().toLowerCase();if(!studentId||!email)throw new Error('Choose a student and enter the guardian email.');const {data,error}=await db.rpc('schoolflow_link_parent_account',{p_student_id:studentId,p_parent_email:email});if(error)throw error;parentLinkMessage('Parent account linked successfully. Guardian records linked: '+data+'.','success');await loadParentLinks()}catch(e){parentLinkMessage(e.message||'Unable to link parent account.','error')}finally{b.disabled=false}});
function renderAdmissions(){const q=$('admissionSearch').value.trim().toLowerCase(),filter=$('admissionStatusFilter').value;const rows=students.filter(s=>{const g=guardians.find(x=>x.student_id===s.id);return (!q||s.full_name.toLowerCase().includes(q)||(s.student_code||'').toLowerCase().includes(q)||(g?.guardian_name||'').toLowerCase().includes(q)||(g?.guardian_phone||'').toLowerCase().includes(q))&&(filter==='all'||(s.admission_status||'admitted')===filter)});const pending=students.filter(s=>(s.admission_status||'admitted')==='pending').length;$('admissionCount').textContent=pending+' pending';const canReview=['admin','head_teacher'].includes(profile.role);$('admissionsList').innerHTML=rows.map(s=>{const cl=classes.find(c=>c.id===s.class_id);const status=s.admission_status||'admitted';const g=guardians.find(x=>x.student_id===s.id);return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Admission number pending')+' · '+esc(cl?.name||'Class unavailable')+'</small><br><small>Admission date: '+esc(s.admission_date||'Not set')+' · Guardian: '+esc(g?.guardian_name||'Not provided')+' · '+esc(g?.guardian_phone||'No phone')+(g?.guardian_email?' · '+esc(g.guardian_email):'')+'</small>'+(g?.date_of_birth?'<br><small>Date of birth: '+esc(g.date_of_birth)+'</small>':'')+'<br><span class="status">'+esc(status)+'</span></div>'+(canReview&&status==='pending'?'<div class="row"><button type="button" data-admission-action="approve" data-student-id="'+esc(s.id)+'">Approve</button><button type="button" class="danger" data-admission-action="reject" data-student-id="'+esc(s.id)+'">Reject</button></div>':'')+'</div>'}).join('')||'<p class="muted">No applications match this filter.</p>'}
async function loadAdmissions(){if(!profile)return;const canReview=['admin','head_teacher'].includes(profile.role);$('admissionForm').classList.toggle('hidden',profile.role!=='admin');$('admissionClass').innerHTML='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');guardians=[];if(canReview){const {data,error}=await db.from('student_guardians').select('student_id,date_of_birth,guardian_name,guardian_phone,guardian_email');if(error)throw error;guardians=data||[]}renderAdmissions()}
function currentAcademicYear(){const d=new Date(),start=d.getMonth()>=8?d.getFullYear():d.getFullYear()-1;return start+'/'+(start+1)}
function naira(value){return new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:2}).format(Number(value)||0)}
let feeRecords=[];
async function loadFeeRecords(){if(profile?.role!=='admin')return;const year=$('feeFilterYear').value.trim()||currentAcademicYear();if(!$('feeAcademicYear').value)$('feeAcademicYear').value=year;if(!$('feeFilterYear').value)$('feeFilterYear').value=year;$('feeStudent').innerHTML='<option value="">Choose a student</option>'+students.filter(s=>s.active&&(s.admission_status||'admitted')==='admitted').map(s=>'<option value="'+esc(s.id)+'">'+esc(s.full_name)+' · '+esc(classes.find(c=>c.id===s.class_id)?.name||'Class unavailable')+'</option>').join('');const {data,error}=await db.from('school_fee_records').select('id,student_id,academic_year,term,amount_due,amount_paid,payment_status,note,updated_at').eq('school_id',profile.school_id).eq('academic_year',year);if(error)throw error;feeRecords=data||[];renderFees()}
function renderFees(){if(profile?.role!=='admin')return;const year=$('feeFilterYear').value.trim()||currentAcademicYear(),term=$('feeFilterTerm').value||'First Term',statusFilter=$('feeFilterStatus').value,query=$('feeSearch').value.trim().toLowerCase();const all=students.filter(s=>s.active&&(s.admission_status||'admitted')==='admitted').map(s=>{const record=feeRecords.find(r=>r.student_id===s.id&&r.academic_year===year&&r.term===term);const status=record?.payment_status||'unpaid';return {student:s,record,status,due:Number(record?.amount_due)||0,paid:Number(record?.amount_paid)||0,balance:Math.max(0,(Number(record?.amount_due)||0)-(Number(record?.amount_paid)||0))}});const filtered=all.filter(x=>(!query||x.student.full_name.toLowerCase().includes(query)||(x.student.student_code||'').toLowerCase().includes(query))&&(statusFilter==='all'||x.status===statusFilter));$('feePaidCount').textContent=all.filter(x=>x.status==='paid').length;$('feePartCount').textContent=all.filter(x=>x.status==='part_payment').length;$('feeUnpaidCount').textContent=all.filter(x=>x.status==='unpaid').length;$('feeCollected').textContent=naira(all.reduce((sum,x)=>sum+x.paid,0));$('feeRecordCount').textContent=all.length+' students · '+year+' · '+term;$('feeList').innerHTML=filtered.map(x=>'<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(x.student.full_name)+'</strong><br><small>'+esc(x.student.student_code||'No student ID')+' · '+esc(classes.find(c=>c.id===x.student.class_id)?.name||'Class unavailable')+'</small><br><small>Due: '+(x.record?naira(x.due):'Not set')+' · Paid: '+naira(x.paid)+' · Balance: '+(x.record?naira(x.balance):'Not set')+'</small><br><span class="status">'+(x.status==='part_payment'?'Part payment':x.status==='paid'?'Paid':'Unpaid')+'</span>'+(x.record?.note?'<br><small>Note: '+esc(x.record.note)+'</small>':'')+'</div><button type="button" class="secondary" data-fee-edit="'+esc(x.student.id)+'" data-fee-due="'+(x.record?esc(String(x.due)):'')+'" data-fee-paid="'+esc(String(x.paid))+'" data-fee-note="'+esc(x.record?.note||'')+'">Record / update</button></div>').join('')||'<p class="muted">No students match this filter.</p>'}
$('feeFilterYear').addEventListener('change',()=>loadFeeRecords().catch(e=>msg(e.message||'Unable to load fees.','error')));
['feeFilterTerm','feeFilterStatus','feeSearch'].forEach(id=>$(id).addEventListener('input',renderFees));
$('feeList').addEventListener('click',e=>{const b=e.target.closest('button[data-fee-edit]');if(!b)return;$('feeStudent').value=b.dataset.feeEdit;$('feeAcademicYear').value=$('feeFilterYear').value.trim()||currentAcademicYear();$('feeTerm').value=$('feeFilterTerm').value;$('feeAmountDue').value=b.dataset.feeDue;$('feeAmountPaid').value=b.dataset.feePaid||'0';$('feeNote').value=b.dataset.feeNote||'';$('feeForm').scrollIntoView({behavior:'smooth',block:'start'})});
$('feeForm').addEventListener('submit',async e=>{e.preventDefault();if(profile?.role!=='admin'){msg('Only the school admin can manage fee records.','error');return}const f=e.currentTarget;busy(f,true);try{const studentId=$('feeStudent').value,year=$('feeAcademicYear').value.trim(),term=$('feeTerm').value,due=Number($('feeAmountDue').value),paid=Number($('feeAmountPaid').value);if(!studentId||!year||!Number.isFinite(due)||due<=0||!Number.isFinite(paid)||paid<0||paid>due)throw new Error('Enter a valid student, academic year, fee due, and amount paid. Amount paid cannot exceed the total fee due.');const {error}=await db.from('school_fee_records').upsert({school_id:profile.school_id,student_id:studentId,academic_year:year,term,amount_due:due,amount_paid:paid,note:$('feeNote').value.trim()||null,recorded_by:user.id,updated_at:new Date().toISOString()},{onConflict:'student_id,academic_year,term'});if(error)throw error;$('feeFilterYear').value=year;$('feeFilterTerm').value=term;await loadFeeRecords();msg('School fee record saved.','success')}catch(err){msg(err.message||'Could not save fee record.','error')}finally{busy(f,false)}});
function renderIntake(){const assignedClass=classes.find(c=>c.teacher_id===user?.id);const rows=students.filter(s=>assignedClass&&s.class_id===assignedClass.id&&s.active&&(s.admission_status||'admitted')==='admitted').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));$('intakeCount').textContent=rows.length+' students';$('intakeList').innerHTML=rows.map(s=>'<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Student ID pending')+' · '+esc(assignedClass.name)+'</small><br><small>Added '+esc(s.created_at?s.created_at.slice(0,10):'date unavailable')+'</small></div><button type="button" class="secondary" data-intake-student="'+esc(s.id)+'">View profile</button></div>').join('')||'<p class="muted">No students are currently assigned to your class.</p>'}
$('intakeList').addEventListener('click',async e=>{const b=e.target.closest('button[data-intake-student]');if(b)await openStudentProfile(b.dataset.intakeStudent)});
function renderClasses(){
 const teachers=staff.filter(p=>p.role==='teacher');
 $('classesList').innerHTML=classes.map(c=>{
  const assigned=staff.find(p=>p.id===c.teacher_id);
  const options='<option value="">Unassigned</option>'+teachers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===c.teacher_id?'selected':'')+'>'+esc(p.full_name)+'</option>').join('');
  return '<div class="item"><div style="flex:1;min-width:220px"><strong>'+esc(c.name)+'</strong><br><small>'+students.filter(s=>s.class_id===c.id&&s.active).length+' active students · '+esc(assigned?.full_name||'Teacher unassigned')+'</small></div><div class="row" style="flex:1;min-width:220px;gap:8px;align-items:end"><div class="field" style="flex:1;margin:0"><label for="teacher-'+esc(c.id)+'">Assigned teacher</label><select id="teacher-'+esc(c.id)+'" data-class-teacher="'+esc(c.id)+'">'+options+'</select></div><button type="button" class="secondary" data-assign-class-teacher="'+esc(c.id)+'">Save assignment</button></div><span class="status">Active</span></div>';
 }).join('')||'<p class="muted">No classes created yet.</p>';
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

function renderStudentDirectory(){const q=$("studentSearch").value.trim().toLowerCase(),classId=$("directoryClass").value,status=$("directoryStatus").value;const rows=students.filter(s=>(!q||s.full_name.toLowerCase().includes(q)||(s.student_code||"").toLowerCase().includes(q))&&(!classId||s.class_id===classId)&&(status==="all"||(status==="active"?s.active&&(s.admission_status||'admitted')==='admitted':!s.active&&(s.admission_status||'admitted')!=='pending')));$("studentCount").textContent=rows.length+" students";const canManage=profile.role==="admin";$("studentDirectory").innerHTML=rows.map(s=>{const cl=classes.find(c=>c.id===s.class_id);return '<div class="item" data-student-row="'+esc(s.id)+'"><div style="flex:1;min-width:0"><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||"No admission number")+' · '+esc(cl?.name||"Class unavailable")+'</small><br><small>'+((s.admission_status||'admitted')==='pending'?"Pending admission":(s.admission_status||'admitted')==='rejected'?"Admission rejected":s.active?"Active enrollment":"Archived")+(s.created_at?" · Added "+esc(s.created_at.slice(0,10)):"")+'</small></div><div class="row" style="flex-wrap:wrap;justify-content:flex-end">' + '<button type="button" class="secondary" data-student-action="view" data-student-id="'+esc(s.id)+'">View profile</button>'+(canManage?'<button type="button" class="secondary" data-student-action="edit" data-student-id="'+esc(s.id)+'">Edit</button><button type="button" class="secondary" data-student-action="toggle" data-student-id="'+esc(s.id)+'">'+(s.active?"Archive":"Restore")+'</button>':'')+'</div></div>'}).join('')||'<p class="muted">No students match these filters.</p>'}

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
 $('resultClass').innerHTML='<option value="">Choose a class</option>'+classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
 if(!$('resultClass').value&&classes.length)$('resultClass').value=classes[0].id;
 fillResultStudentOptions();
 const classId=$('resultClass').value,year=$('resultYear').value.trim(),term=$('resultTerm').value;
 if(!classId||!year){resultRecords=[];renderResults();return}
 const {data,error}=await db.from('student_results').select('id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks,updated_at').eq('class_id',classId).eq('academic_year',year).eq('term',term).order('subject');
 if(error)throw error;resultRecords=data||[];renderResults();
}
function renderResults(){
 const q=$('resultSubject').value.trim().toLowerCase();
 $('resultCount').textContent=resultRecords.length+' subject records';
 $('resultList').innerHTML=resultRecords.map(r=>{const s=students.find(x=>x.id===r.student_id);return '<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(s?.full_name||'Student')+' · '+esc(r.subject)+'</strong><br><small>CA '+esc(r.ca_score)+'/'+esc(r.ca_max)+' · Exam '+esc(r.exam_score)+'/'+esc(r.exam_max)+' · Total '+esc(r.total_score)+'/'+esc(r.total_max)+' · '+esc(r.percentage)+'% · Grade '+esc(r.grade)+'</small>'+(r.remarks?'<br><small>Remark: '+esc(r.remarks)+'</small>':'')+'</div><button class="secondary" type="button" data-result-edit="'+esc(r.id)+'">Edit score</button></div>'}).join('')||'<p class="muted">No scores recorded for this class, year and term yet.</p>';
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
  $('cardYear').value=year;await loadResults();clearResultForm();msg('Subject result saved successfully.','success');
 }catch(err){msg(err.message||'Could not save the result.','error')}finally{busy(form,false)}
});
$('generateCard').addEventListener('click',async()=>{
 try{
  const studentId=$('cardStudent').value,year=$('cardYear').value.trim(),term=$('cardTerm').value;
  if(!studentId||!year)throw new Error('Choose a student and academic year first.');
  const s=students.find(x=>x.id===studentId);if(!s)throw new Error('Student not found in the selected class.');
  const {data,error}=await db.from('student_results').select('subject,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remarks').eq('student_id',studentId).eq('academic_year',year).eq('term',term).order('subject');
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
}
function csvCell(v){const s=String(v??'');const safe=/^[=+\-@\t\r]/.test(s)?"'"+s:s;return '"'+safe.replace(/"/g,'""')+'"'}
function downloadCsv(filename,headers,rows){const csv='\uFEFF'+[headers.map(csvCell).join(','),...rows.map(r=>r.map(csvCell).join(','))].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url)}
function slugifyFilename(v){return String(v||'report').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'report'}
function renderRegister(){$('registerList').innerHTML='';const classId=$('registerClass').value;const list=students.filter(s=>s.class_id===classId&&s.active);list.forEach(s=>{const status=marks[s.id]||'unmarked';const row=document.createElement('div');row.className='attendance';row.innerHTML='<div><strong>'+esc(s.full_name)+'</strong><br><small>'+esc(s.student_code||'Student record')+'</small></div><div class="choices">'+['present','late','absent'].map(v=>'<button type="button" data-student="'+esc(s.id)+'" data-status="'+v+'" class="'+(status===v?'selected':'')+'">'+v[0].toUpperCase()+v.slice(1)+'</button>').join('')+'</div>';$('registerList').appendChild(row)});$('registerSummary').textContent=list.length?list.length+' students · '+Object.values(marks).filter(v=>v==='present').length+' present · '+Object.values(marks).filter(v=>v==='late').length+' late · '+Object.values(marks).filter(v=>v==='absent').length+' absent':'No students in this class yet.';$('submitRegister').disabled=!classId||!list.length;$('exportRegisterCsv').disabled=!classId||!list.length}
$('exportRegisterCsv').addEventListener('click',()=>{const classId=$('registerClass').value;const list=students.filter(s=>s.class_id===classId&&s.active);if(!classId||!list.length){msg('Choose a class with students before exporting attendance.','error');return}const cl=classes.find(c=>c.id===classId);const date=$('registerDate').value||today();const className=cl?.name||'Class';const rows=list.map(s=>{const raw=marks[s.id]||'unmarked';const status=raw[0].toUpperCase()+raw.slice(1);return [date,className,s.full_name,s.student_code||'',status]});downloadCsv('attendance-'+slugifyFilename(className)+'-'+date+'.csv',['Date','Class','Student Name','Admission Number','Status'],rows);msg('Attendance CSV exported.','success')});

let voiceDraft=null;
function activeRegisterStudents(){const classId=$('registerClass').value;return students.filter(s=>s.class_id===classId&&s.active&&(s.admission_status||'admitted')==='admitted')}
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
$('applyVoiceAttendance').addEventListener('click',()=>{if(!voiceDraft)return;Object.entries(voiceDraft).forEach(([id,status])=>marks[id]=status);renderRegister();voiceMessage('Voice statuses applied. Review every student, then submit attendance.');$('applyVoiceAttendance').disabled=true});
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
$('registerList').addEventListener('click',e=>{const b=e.target.closest('button[data-student]');if(!b)return;marks[b.dataset.student]=b.dataset.status;renderRegister()});
$('registerClass').addEventListener('change',async()=>{marks={};await loadRegister();renderRegister()});
async function loadRegister(){const classId=$('registerClass').value;if(!classId)return;const date=$('registerDate').value;const {data:session,error}=await db.from('attendance_sessions').select('id').eq('class_id',classId).eq('attendance_date',date).maybeSingle();if(error)throw error;marks={};if(!session)return;const {data,error:e}=await db.from('attendance_records').select('student_id,status').eq('session_id',session.id);if(e)throw e;(data||[]).forEach(r=>marks[r.student_id]=r.status)}
$('registerDate').addEventListener('change',async()=>{try{await loadRegister();renderRegister()}catch(e){msg(e.message,'error')}});
$('allPresent').addEventListener('click',()=>{students.filter(s=>s.class_id===$('registerClass').value&&s.active).forEach(s=>marks[s.id]='present');renderRegister()});
$('allAbsent').addEventListener('click',()=>{students.filter(s=>s.class_id===$('registerClass').value&&s.active).forEach(s=>marks[s.id]='absent');renderRegister()});
$('submitRegister').addEventListener('click',async()=>{const b=$('submitRegister');b.disabled=true;try{const classId=$('registerClass').value,date=$('registerDate').value;const missing=students.filter(s=>s.class_id===classId&&s.active&&!marks[s.id]);if(missing.length)throw new Error('Mark attendance for every student before submitting. Missing: '+missing.map(s=>s.full_name).join(', '));const {data:existing,error:findErr}=await db.from('attendance_sessions').select('id').eq('class_id',classId).eq('attendance_date',date).maybeSingle();if(findErr)throw findErr;let sessionId=existing?.id;if(sessionId){const {error}=await db.from('attendance_sessions').update({marked_by:user.id,status:'submitted',submitted_at:new Date().toISOString()}).eq('id',sessionId);if(error)throw error}else{const {data,error}=await db.from('attendance_sessions').insert({school_id:profile.school_id,class_id:classId,attendance_date:date,marked_by:user.id,status:'submitted',submitted_at:new Date().toISOString()}).select('id').single();if(error)throw error;sessionId=data.id}for(const s of students.filter(s=>s.class_id===classId&&s.active)){const {error}=await db.from('attendance_records').upsert({session_id:sessionId,student_id:s.id,status:marks[s.id],marked_by:user.id},{onConflict:'session_id,student_id'});if(error)throw error}msg('Attendance submitted for '+date+'. School leadership can view the shared register.','success')}catch(e){msg(e.message||'Unable to submit attendance.','error')}finally{b.disabled=false}});
async function loadReports(){
 const from=$('reportFrom').value,to=$('reportTo').value,classId=$('reportClass').value;
 if(!from||!to)throw new Error('Choose both a start and end date.');
 if(from>to)throw new Error('The start date must be on or before the end date.');
 $('reportSummary').textContent='Loading attendance records…';
 let query=db.from('attendance_sessions').select('id,attendance_date,class_id,status,submitted_at,classes(name)').gte('attendance_date',from).lte('attendance_date',to).order('attendance_date',{ascending:false});
 if(classId)query=query.eq('class_id',classId);
 const {data:sessions,error}=await query;if(error)throw error;
 const ids=(sessions||[]).map(s=>s.id);let records=[];
 if(ids.length){const {data,error:recordError}=await db.from('attendance_records').select('session_id,status').in('session_id',ids);if(recordError)throw recordError;records=data||[]}
 const counts={present:0,late:0,absent:0},recordCounts={};
 records.forEach(r=>{counts[r.status]=(counts[r.status]||0)+1;recordCounts[r.session_id]=(recordCounts[r.session_id]||0)+1});
 $('reportKpis').innerHTML='<div class="report-kpi">Registers<strong>'+sessions.length+'</strong></div><div class="report-kpi">Students marked<strong>'+records.length+'</strong></div><div class="report-kpi">Present<strong>'+counts.present+'</strong></div><div class="report-kpi">Absent<strong>'+counts.absent+'</strong></div>';
 $('reportSummary').textContent=records.length?('Showing '+sessions.length+' register(s) from '+from+' to '+to+'. Late: '+counts.late+'.'):'No saved attendance records found for this date range.';
 reportRows=(sessions||[]).map(s=>({date:s.attendance_date,className:s.classes?.name||'Class',status:s.status||'submitted',marked:recordCounts[s.id]||0}));
 $('reportTable').innerHTML=reportRows.length?'<table class="report-table"><thead><tr><th>Date</th><th>Class</th><th>Register status</th><th>Students marked</th></tr></thead><tbody>'+reportRows.map(r=>'<tr><td>'+esc(r.date)+'</td><td>'+esc(r.className)+'</td><td><span class="status">'+esc(r.status)+'</span></td><td>'+r.marked+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">No registers match these filters yet.</p>';
}
$('applyReport').addEventListener('click',()=>loadReports().catch(e=>msg(e.message||'Unable to load reports.','error')));
$('exportReport').addEventListener('click',()=>{if(!reportRows.length){msg('There are no report rows to export. Apply filters first.','error');return}const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csv=['Date,Class,Register status,Students marked',...reportRows.map(r=>[r.date,r.className,r.status,r.marked].map(quote).join(','))].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='schoolflow-attendance-report.csv';a.click();URL.revokeObjectURL(url);msg('CSV report exported.','success')});
$('classForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const name=$('className').value.trim(),teacherId=$('classTeacher').value||null;if(classes.some(c=>c.name.trim().toLowerCase()===name.toLowerCase()))throw new Error('That class already exists. Select it below to assign or change its teacher.');const {error}=await db.from('classes').insert({school_id:profile.school_id,name,teacher_id:teacherId});if(error){if(error.code==='23505')throw new Error('That class already exists. Select it below to assign or change its teacher.');throw error}$('className').value='';$('classTeacher').value='';await loadClasses();renderClasses();msg('Class created.','success')}catch(e){msg(e.message||'Could not create class.','error')}finally{busy(f,false)}});
$('studentForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const {error}=await db.from('students').insert({school_id:profile.school_id,class_id:$('studentClass').value,full_name:$('studentName').value.trim(),student_code:$('studentCode').value.trim()||null,admission_status:'admitted',active:true});if(error)throw error;$('studentName').value='';$('studentCode').value='';await loadStudents();renderClasses();renderRegister();renderAdmissions();msg('Student added.','success')}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('admissionForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const fullName=$('admissionFullName').value.trim(),guardianName=$('guardianName').value.trim(),guardianPhone=$('guardianPhone').value.trim(),guardianEmail=$('guardianEmail').value.trim().toLowerCase()||null,admissionDate=$('admissionDate').value,busZone=$('admissionBusZone')?.value.trim()||'';if(!fullName||!guardianName||!guardianPhone||!admissionDate||!$('admissionClass').value)throw new Error('Complete the student, guardian, class, and admission date fields.');const {data,error}=await db.rpc('schoolflow_submit_admission',{p_class_id:$('admissionClass').value,p_full_name:fullName,p_admission_date:admissionDate,p_date_of_birth:$('admissionDob').value||null,p_guardian_name:guardianName,p_guardian_phone:guardianPhone,p_guardian_email:guardianEmail});if(error)throw error;const createdCode=data?.[0]?.student_code||null;const createdId=data?.[0]?.student_id||data?.[0]?.id||null;f.reset();$('admissionDate').value=today();await loadStudents();await loadAdmissions();if(pendingAdmissionPlace){const matched=students.find(s=>(createdId&&s.id===createdId)||(createdCode&&s.student_code===createdCode)||s.full_name.toLowerCase()===fullName.toLowerCase());const locKey=matched?.id||createdId||('admission:'+fullName.toLowerCase());saveStudentLocation(profile?.school_id,locKey,{...pendingAdmissionPlace,busZone,studentName:fullName,updatedAt:new Date().toISOString()});pendingAdmissionPlace=null;if($('admissionAddressPreview'))$('admissionAddressPreview').textContent='Search and select an address to pin this student on the Catchment & Transport Map.';syncCatchmentMapData();}msg('Admission application saved. Generated admission number: '+(createdCode||'created')+'. It remains pending until approved.','success')}catch(err){msg(err.message||'Could not submit admission.','error')}finally{busy(f,false)}});
$('admissionSearch').addEventListener('input',renderAdmissions);$('admissionStatusFilter').addEventListener('change',renderAdmissions);
$('admissionsList').addEventListener('click',async e=>{const b=e.target.closest('button[data-admission-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;const action=b.dataset.admissionAction;if(!['approve','reject'].includes(action))return;if(!confirm((action==='approve'?'Approve admission for ':'Reject admission for ')+s.full_name+'?'))return;b.disabled=true;try{const {error}=await db.rpc('schoolflow_review_admission',{p_student_id:s.id,p_decision:action});if(error)throw error;await loadStudents();renderAdmissions();renderClasses();renderRegister();msg(action==='approve'?'Admission approved. Student is now active in the class.':'Admission rejected. Student remains inactive.','success')}catch(err){msg(err.message||'Could not update admission status.','error')}finally{b.disabled=false}});
$('studentSearch').addEventListener('input',renderStudentDirectory);
$('directoryClass').addEventListener('change',renderStudentDirectory);
$('directoryStatus').addEventListener('change',renderStudentDirectory);
$('closeStudentProfile').addEventListener('click',()=>{$('studentProfilePanel').classList.add('hidden')});
let studentAttendanceExport=null,activeProfileStudentId=null;
$('exportStudentAttendanceCsv').addEventListener('click',()=>{if(!studentAttendanceExport||!studentAttendanceExport.records.length){msg('There are no attendance records to export for this student.','error');return}const {student,records}=studentAttendanceExport;const rows=records.map(r=>{const session=r.attendance_sessions;const sessionClass=classes.find(x=>x.id===session.class_id);return [student.full_name,student.student_code||'',session.attendance_date||'',sessionClass?.name||'',session.status||'',String(r.status||'unknown').replace(/^./,m=>m.toUpperCase())]});downloadCsv('student-attendance-'+slugifyFilename(student.full_name)+'.csv',['Student Name','Admission Number','Date','Class','Register Status','Attendance Status'],rows);msg('Student attendance CSV exported.','success')});
async function openStudentProfile(studentId){const s=students.find(x=>x.id===studentId);if(!s)return;const cl=classes.find(x=>x.id===s.class_id);activeProfileStudentId=studentId;studentAttendanceExport=null;$('exportStudentAttendanceCsv').disabled=true;$('studentProfilePanel').classList.remove('hidden');$('studentProfileTitle').textContent=s.full_name;$('studentProfileSub').textContent=(s.student_code||'No admission number')+' · '+(cl?.name||'Class unavailable')+' · '+((s.admission_status||'admitted')==='pending'?'Pending admission':(s.admission_status||'admitted')==='rejected'?'Admission rejected':s.active?'Active enrollment':'Archived');$('studentProfileSummary').innerHTML='<div class="report-kpi">Enrollment<strong>'+(s.active?'Active':'Archived')+'</strong></div><div class="report-kpi">Class<strong>'+esc(cl?.name||'Unavailable')+'</strong></div><div class="report-kpi">Admission number<strong>'+esc(s.student_code||'Not set')+'</strong></div><div class="report-kpi">Record created<strong>'+esc(s.created_at?s.created_at.slice(0,10):'Unknown')+'</strong></div>';refreshProfileLocationDisplay(studentId);initProfileAutocomplete();$('studentProfileAttendance').innerHTML='<p class="muted">Loading attendance history…</p>';$('studentProfilePanel').scrollIntoView({behavior:'smooth',block:'start'});try{const {data,error}=await db.from('attendance_records').select('status,marked_at,attendance_sessions(attendance_date,status,class_id)').eq('student_id',studentId).order('marked_at',{ascending:false});if(error)throw error;const records=(data||[]).filter(r=>r.attendance_sessions);studentAttendanceExport={student:s,records};$('exportStudentAttendanceCsv').disabled=!records.length;const counts={present:0,late:0,absent:0};records.forEach(r=>{if(Object.prototype.hasOwnProperty.call(counts,r.status))counts[r.status]++});$('studentProfileSummary').innerHTML+='<div class="report-kpi">Registers<strong>'+records.length+'</strong></div><div class="report-kpi">Present<strong>'+counts.present+'</strong></div><div class="report-kpi">Late<strong>'+counts.late+'</strong></div><div class="report-kpi">Absent<strong>'+counts.absent+'</strong></div>';$('studentProfileAttendance').innerHTML=records.map(r=>{const session=r.attendance_sessions;const sessionClass=classes.find(x=>x.id===session.class_id);return '<div class="item"><div><strong>'+esc(session.attendance_date||'Date unavailable')+'</strong><br><small>'+esc(sessionClass?.name||'Class unavailable')+' · '+esc(session.status||'Register status unknown')+'</small></div><span class="status">'+esc(String(r.status||'unknown').replace(/^./,m=>m.toUpperCase()))+'</span></div>'}).join('')||'<p class="muted">No accessible attendance records were found for this student yet.</p>'}catch(err){$('studentProfileAttendance').innerHTML='<p class="muted">Could not load attendance history: '+esc(err.message||'Please try again.')+'</p>'}}
$('studentDirectory').addEventListener('click',async e=>{const b=e.target.closest('button[data-student-action]');if(!b)return;const s=students.find(x=>x.id===b.dataset.studentId);if(!s)return;try{if(b.dataset.studentAction==='view'){await openStudentProfile(s.id);return}if(b.dataset.studentAction==='toggle'){const next=!s.active;const action=next?'restore':'archive';if(!confirm((next?'Restore':'Archive')+' '+s.full_name+'? '+(next?'The student will appear in active lists again.':'The student will be hidden from active lists, but their attendance history will be preserved.')))return;b.disabled=true;const {error}=await db.from('students').update({active:next}).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderRegister();msg('Student '+(next?'restored':'archived')+'. Attendance history was preserved.','success');return}
if(b.dataset.studentAction==='edit'){const row=b.closest('[data-student-row]');row.innerHTML='<form data-student-edit="'+esc(s.id)+'" class="grid" style="width:100%"><div class="field"><label>Full name</label><input name="full_name" required maxlength="160" value="'+esc(s.full_name)+'"></div><div class="field"><label>Admission number</label><input name="student_code" maxlength="80" value="'+esc(s.student_code||'')+'"></div><div class="field"><label>Class</label><select name="class_id" required>'+classes.map(cl=>'<option value="'+esc(cl.id)+'" '+(cl.id===s.class_id?'selected':'')+'>'+esc(cl.name)+'</option>').join('')+'</select></div><div class="row"><button type="submit">Save changes</button><button type="button" class="secondary" data-student-action="cancel" data-student-id="'+esc(s.id)+'">Cancel</button></div></form>';return}
if(b.dataset.studentAction==='cancel'){renderStudentDirectory()}
}catch(err){msg(err.message||'Student action failed.','error')}});
$('studentDirectory').addEventListener('submit',async e=>{const form=e.target.closest('form[data-student-edit]');if(!form)return;e.preventDefault();const s=students.find(x=>x.id===form.dataset.studentEdit);if(!s)return;const data=new FormData(form),name=String(data.get('full_name')||'').trim(),code=String(data.get('student_code')||'').trim()||null,classId=String(data.get('class_id')||'');if(!name||!classId){msg('Full name and class are required.','error');return}const save=form.querySelector('button[type="submit"]');save.disabled=true;try{const {error}=await db.from('students').update({full_name:name,student_code:code,class_id:classId}).eq('id',s.id);if(error)throw error;await loadStudents();renderClasses();renderRegister();msg('Student details updated.','success')}catch(err){msg(err.message||'Could not update student.','error')}finally{save.disabled=false}});
function refreshParentInviteStudents(){const email=$('inviteEmail').value.trim().toLowerCase();const matches=guardians.filter(g=>g.guardian_email&&g.guardian_email.toLowerCase()===email);const ids=[...new Set(matches.map(g=>g.student_id))];$('inviteParentStudent').innerHTML='<option value="">Choose a student</option>'+ids.map(id=>{const s=students.find(x=>x.id===id);return s?'<option value="'+esc(id)+'">'+esc(s.full_name)+'</option>':''}).join('');}
 $('inviteRole').addEventListener('change',()=>{const parent=$('inviteRole').value==='parent';$('inviteParentStudentWrap').classList.toggle('hidden',!parent);if(parent)refreshParentInviteStudents()});$('inviteEmail').addEventListener('input',()=>{if($('inviteRole').value==='parent')refreshParentInviteStudents()});
 $('inviteForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);const status=$('inviteStatus');status.className='message hidden';try{const email=$('inviteEmail').value.trim().toLowerCase(),role=$('inviteRole').value;let body;if(role==='parent'){if(profile.role!=='admin')throw new Error('Only the school administrator can invite parents.');const student_id=$('inviteParentStudent').value;if(!student_id)throw new Error('Choose a child whose guardian record contains this email.');body={email,role,student_id};}else{const {error:inviteError}=await db.rpc('schoolflow_create_invite',{p_email:email,p_role:role});if(inviteError)throw inviteError;body={email,role};}const {data:emailData,error:emailError}=await db.functions.invoke('schoolflow-send-invite-email',{body});if(emailError)throw new Error(emailError.message||'The invitation could not be sent.');if(emailData?.error)throw new Error(emailData.error);$('inviteEmail').value='';if(role==='parent'){$('inviteParentStudent').value='';status.textContent=emailData.message||'Parent account is ready and linked to matching children.';status.className='message success';await loadParentLinks()}else{await loadStaff();status.textContent='Invitation email sent to '+email+'. Ask the staff member to check their inbox and spam folder.';status.className='message success';}status.classList.remove('hidden')}catch(err){status.textContent=err.message||'Could not send invitation.';status.className='message error';status.classList.remove('hidden')}finally{busy(f,false)}});
document.querySelectorAll('[data-toggle-password]').forEach(b=>b.addEventListener('click',()=>{const input=$(b.dataset.togglePassword);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';b.textContent=reveal?'Hide':'Show';b.setAttribute('aria-pressed',String(reveal))}));
$('forgotPasswordBtn').addEventListener('click',async()=>{const email=$('loginEmail').value.trim();if(!email){msg('Enter your account email address first, then select Forgot password again.','error');$('loginEmail').focus();return}const b=$('forgotPasswordBtn');b.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:'https://mento-schoolflow.vercel.app/portal.html'});if(error)throw error;msg('If an account exists for '+email+', a password-reset email has been requested. Check your inbox and spam folder.','success')}catch(e){msg(e.message||'Could not request a password reset. Please try again.','error')}finally{b.disabled=false}});
$('recoveryForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const password=$('recoveryPassword').value;if(password.length<8)throw new Error('Use at least 8 characters for your new password.');const {error}=await db.auth.updateUser({password});if(error)throw error;$('recoveryView').classList.add('hidden');$('recoveryForm').reset();msg('Your password has been updated. You can now use it to sign in.','success');await loadProfile()}catch(e){msg(e.message||'Could not update your password. Please reopen the reset link and try again.','error')}finally{b.disabled=false}});
$('signInForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);msg('Checking your sign-in details…');try{const {data,error}=await db.auth.signInWithPassword({email:$('loginEmail').value.trim(),password:$('loginPassword').value});if(error)throw error;user=data.user;await loadProfile()}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg(e.message||'Sign-in failed. Please check your details and try again.','error')}}finally{busy(f,false)}});
$('signUpForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);clearMsg();try{const {data,error}=await db.auth.signUp({email:$('newEmail').value.trim().toLowerCase(),password:$('newPassword').value,options:{data:{full_name:$('newName').value.trim()},emailRedirectTo:window.location.origin+window.location.pathname}});if(error)throw error;if(!data.session){msg('Account created. Check your email to confirm it, then sign in. After sign-in, use the first-administrator setup option only if you are creating a new school.','success')}else{user=data.user;if($('firstAdmin').checked){show('setupView');$('setupFullName').value=$('newName').value.trim()}else{const {error:inviteError}=await db.rpc('schoolflow_accept_invite',{p_full_name:$('newName').value.trim()});if(inviteError){show('authView');msg('Account was created, but the invitation could not be accepted: '+inviteError.message+'. Confirm that the invitation exists for this exact email, then sign in again.','error')}else{await loadProfile()}}}}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('setupForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;busy(f,true);try{const {data,error}=await db.rpc('schoolflow_setup_school',{p_school_name:$('schoolName').value.trim(),p_full_name:$('setupFullName').value.trim()});if(error)throw error;await loadProfile();msg('School workspace created.','success')}catch(e){msg(e.message,'error')}finally{busy(f,false)}});
$('acceptInviteBtn').addEventListener('click',async()=>{const b=$('acceptInviteBtn');b.disabled=true;try{const fullName=$('setupFullName').value.trim();if(!fullName)throw new Error('Enter your full name first.');const {error}=await db.rpc('schoolflow_accept_invite',{p_full_name:fullName});if(error)throw error;await loadProfile();msg('Staff invitation accepted.','success')}catch(e){msg(e.message,'error')}finally{b.disabled=false}});
$('signOutBtn').addEventListener('click',async()=>{await db.auth.signOut();user=null;profile=null;show('authView');msg('Signed out.','success')});
async function start(){try{const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(!session){show('authView');return}user=session.user;await loadProfile()}catch(e){if(user){workspaceLoadFailed(e)}else{show('authView');msg('Unable to check your sign-in session: '+(e.message||'Please refresh and try again.'),'error')}}}
db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'){$('authView').classList.add('hidden');$('setupView').classList.add('hidden');$('appView').classList.add('hidden');$('recoveryView').classList.remove('hidden');msg('Choose a new password to finish recovering your account.','');return}if(event==='SIGNED_OUT'){user=null;profile=null;classes=[];students=[];staff=[];guardians=[];show('authView')}});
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

/* Google Maps Platform: Admissions Autocomplete, Student Profile Location, and Catchment & Transport Map */
let pendingAdmissionPlace=null,admissionsAutocompleteReady=false;
let pendingProfilePlace=null,profileAutocompleteReady=false;
let pendingCampusPlace=null,pendingMapStudentPlace=null;
let catchmentMap=null,catchmentInitStarted=false,catchmentMarkers=[],catchmentRoutePolylines=[];

function setMapStatus(text){
 const el=$('mapStatusText');
 if(el)el.textContent=text||'';
}

async function initAdmissionsAutocomplete(){
 if(admissionsAutocompleteReady||!$('admissionAddressAutocomplete'))return;
 admissionsAutocompleteReady=true;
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
  admissionsAutocompleteReady=false;
  if($('admissionAddressPreview'))$('admissionAddressPreview').textContent=err.message||'Address autocomplete is currently unavailable.';
 }
}

function refreshProfileLocationDisplay(studentId){
 const loc=loadStudentLocations(profile?.school_id)[studentId];
 const display=$('profileAddressDisplay');
 const zoneInput=$('profileBusZone');
 if(display){
  display.textContent=loc
   ?(loc.formattedAddress+(loc.busZone?' · Bus zone: '+loc.busZone:''))
   :'No home address pinned yet.';
 }
 if(zoneInput)zoneInput.value=loc?.busZone||'';
 pendingProfilePlace=null;
}

async function initProfileAutocomplete(){
 if(profileAutocompleteReady||!$('profileAddressAutocomplete'))return;
 profileAutocompleteReady=true;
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
  profileAutocompleteReady=false;
  if($('profileAddressDisplay'))$('profileAddressDisplay').textContent=err.message||'Address search unavailable.';
 }
}

$('saveProfileAddressBtn')?.addEventListener('click',()=>{
 if(!activeProfileStudentId)return;
 const existing=loadStudentLocations(profile?.school_id)[activeProfileStudentId];
 const base=pendingProfilePlace||existing;
 if(!base){msg('Search and select an address from Google Maps first.','error');return}
 const st=students.find(x=>x.id===activeProfileStudentId);
 saveStudentLocation(profile?.school_id,activeProfileStudentId,{
  ...base,
  busZone:$('profileBusZone')?.value.trim()||'',
  studentName:st?.full_name||base.studentName||'',
  updatedAt:new Date().toISOString()
 });
 refreshProfileLocationDisplay(activeProfileStudentId);
 syncCatchmentMapData();
 msg('Student home location pin saved.','success');
});

$('clearProfileAddressBtn')?.addEventListener('click',()=>{
 if(!activeProfileStudentId)return;
 removeStudentLocation(profile?.school_id,activeProfileStudentId);
 refreshProfileLocationDisplay(activeProfileStudentId);
 syncCatchmentMapData();
 msg('Student location pin cleared.','success');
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
 if(!campus){
  setMapStatus('Save the school campus location above first to calculate routes.');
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
  if(!loc||typeof loc.lat!=='number'||typeof loc.lng!=='number')continue;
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
 if($('catchmentPinCount'))$('catchmentPinCount').textContent=entries.length+(entries.length===1?' student pinned':' students pinned');
 if($('campusLocationDisplay')){
  $('campusLocationDisplay').textContent=campus
   ?'Campus pinned: '+campus.formattedAddress+(campus.dropoffNote?' · '+campus.dropoffNote:'')
   :'Set your school\'s address so transport distances & parent directions work.';
 }
 if($('campusDropoffNote')&&!$('campusDropoffNote').value&&campus?.dropoffNote){
  $('campusDropoffNote').value=campus.dropoffNote;
 }
 const listEl=$('catchmentPinsList');
 if(!listEl)return;
 listEl.innerHTML=entries.length
  ?entries.map(({key,loc,className,label})=>'<div class="item"><div style="flex:1;min-width:0"><strong>'+esc(label)+'</strong> <small>· '+esc(className)+'</small><br><small>'+esc(loc.formattedAddress)+(loc.busZone?' · Zone: '+esc(loc.busZone):'')+'</small></div><div class="top-actions"><button type="button" class="secondary btn-sm" data-route-student="'+esc(key)+'">Route to school</button><button type="button" class="secondary btn-sm" data-unpin-student="'+esc(key)+'">Remove</button></div></div>').join('')
  :'<p class="muted">No students pinned for this filter yet. Pin a student above, during Admissions, or from a Student Profile.</p>';
}

async function renderCatchmentMarkers(){
 if(!catchmentMap)return;
 catchmentMarkers.forEach(m=>{m.map=null});
 catchmentMarkers=[];
 const campus=loadCampusLocation(profile?.school_id);
 const entries=getFilteredPinnedStudents();
 const boundsPoints=[];

 if(campus&&typeof campus.lat==='number'&&typeof campus.lng==='number'){
  const campusMarker=await createPinMarker({
   map:catchmentMap,
   position:{lat:campus.lat,lng:campus.lng},
   title:(campus.name||schoolDisplayName)+' (School Campus)',
   glyphText:'SCH',
   background:'#167a55',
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
   background:'#292267',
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

async function initCatchmentMapPanel(){
 renderCatchmentPinsList();
 if(catchmentInitStarted||!$('catchmentMap'))return;
 catchmentInitStarted=true;
 setMapStatus('Loading Google Maps…');
 try{
  const campus=loadCampusLocation(profile?.school_id);
  catchmentMap=await createSchoolMap($('catchmentMap'),{
   center:campus?{lat:campus.lat,lng:campus.lng}:DEFAULT_NG_CENTER,
   zoom:campus?14:11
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
  setMapStatus('Click any student pin or "Route to school" to measure driving distance.');
 }catch(err){
  catchmentInitStarted=false;
  setMapStatus(err.message||'Google Maps could not be initialized.');
 }
}

$('saveCampusBtn')?.addEventListener('click',()=>{
 const existing=loadCampusLocation(profile?.school_id);
 const base=pendingCampusPlace||existing;
 if(!base){setMapStatus('Search and select the school campus address first.');return}
 saveCampusLocation(profile?.school_id,{
  ...base,
  name:schoolDisplayName,
  dropoffNote:$('campusDropoffNote')?.value.trim()||'',
  updatedAt:new Date().toISOString()
 });
 pendingCampusPlace=null;
 clearCatchmentRoute();
 syncCatchmentMapData();
 setMapStatus('School campus location saved. Parents can now see directions in the Parent Portal.');
});

$('saveMapStudentPinBtn')?.addEventListener('click',()=>{
 const studentId=$('mapPinStudent')?.value;
 if(!studentId){setMapStatus('Choose a student to pin first.');return}
 if(!pendingMapStudentPlace){setMapStatus('Search and select an address for this student first.');return}
 const st=students.find(s=>s.id===studentId);
 saveStudentLocation(profile?.school_id,studentId,{
  ...pendingMapStudentPlace,
  studentName:st?.full_name||'',
  updatedAt:new Date().toISOString()
 });
 pendingMapStudentPlace=null;
 syncCatchmentMapData();
 setMapStatus('Pinned '+(st?.full_name||'student')+' on the catchment map.');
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

window.__schoolflowModuleReady = true;
start();
