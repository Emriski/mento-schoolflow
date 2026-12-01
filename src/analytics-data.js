/* SchoolFlow Analytics Centre — Data Engine, Role/Permission Gate & Calculations
 * Strictly queries real authorized Supabase records with pagination-safe .range()
 * fetching, zero fabricated numbers, and defense-in-depth permission checks.
 */

export const ANALYTICS_SECTIONS = [
  { id: "overview", label: "Overview", shortLabel: "Overview" },
  { id: "attendance", label: "Attendance", shortLabel: "Attendance" },
  { id: "academics", label: "Academics", shortLabel: "Academics" },
  { id: "financial", label: "Financial", shortLabel: "Financial" },
  { id: "enrolment", label: "Enrolment", shortLabel: "Enrolment" },
  { id: "staff", label: "Staff", shortLabel: "Staff" },
  { id: "communication", label: "Communication", shortLabel: "Communication" },
  { id: "operations", label: "Operations", shortLabel: "Operations" },
];

export const PAGE_SIZE = 1000;
export const MAX_FETCH_ROWS = 25000;

export function isoDateLocal(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function addDaysIso(iso, deltaDays) {
  const [y, m, d] = String(iso || isoDateLocal()).slice(0, 10).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return isoDateLocal(dt);
}

export function parseLocalCalendarDate(iso) {
  if (!iso) return null;
  const parts = String(iso).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function formatShortDate(iso) {
  const dt = parseLocalCalendarDate(iso);
  if (!dt) return String(iso || "—");
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function formatMonthLabel(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return String(ym || "—");
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

export function formatCurrency(amount, symbol = "₦", decimals = 0) {
  const n = Number(amount) || 0;
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return (
    sign +
    symbol +
    abs.toLocaleString("en-NG", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  );
}

export function schoolFlowGrade(avg) {
  if (avg >= 70) return "A";
  if (avg >= 60) return "B";
  if (avg >= 50) return "C";
  if (avg >= 45) return "D";
  if (avg >= 40) return "E";
  return "F";
}

export function parseAcademicYearStart(yearStr) {
  const match = /\b(19|20)\d{2}\b/.exec(String(yearStr || ""));
  return match ? Number(match[0]) : 0;
}

export function parseTermOrder(termStr) {
  const s = String(termStr || "").trim().toLowerCase();
  if (s.includes("first") || /\b1(st)?\b/.test(s)) return 1;
  if (s.includes("second") || /\b2(nd)?\b/.test(s)) return 2;
  if (s.includes("third") || /\b3(rd)?\b/.test(s)) return 3;
  return 4;
}

export function extractValidPercentage(row) {
  if (!row || typeof row !== "object") return null;
  const hasVal = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  if (hasVal(row.percentage)) {
    const pct = Number(row.percentage);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) return pct;
  }
  if (hasVal(row.total_score) && hasVal(row.total_max)) {
    const total = Number(row.total_score);
    const max = Number(row.total_max);
    if (Number.isFinite(total) && Number.isFinite(max) && max > 0 && total >= 0 && total <= max) {
      return (total / max) * 100;
    }
  }
  return null;
}

export function median(values) {
  const nums = (values || []).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/**
 * Evaluates exact role & dual-tier finance visibility matching Supabase RLS policies.
 * Never weakens RLS — strictly mirrors private.schoolflow_has_finance_permission & role checks.
 */
export function getAnalyticsPermissions({ profile, user, financeOwner = false, financeGrants = [] }) {
  const role = profile?.role || "";
  const isAdmin = role === "admin";
  const isHead = role === "head_teacher";
  const isTeacher = role === "teacher";
  const isLeadership = isAdmin || isHead;

  const activeKeys = new Set(
    (Array.isArray(financeGrants) ? financeGrants : [])
      .filter((g) => !g.revoked_at && (!user?.id || g.user_id === user.id))
      .map((g) => g.permission_key)
  );

  const finCan = (key) => Boolean(isAdmin && (financeOwner || activeKeys.has(key)));

  const canFeeRecords = isAdmin; // Tier A: school_fee_records
  const canFeePayments = finCan("finance.fees.view");
  const canIncome = finCan("finance.income.view");
  const canExpenses = finCan("finance.expenses.view");
  const canPayroll = finCan("finance.payroll.view");
  const canAudit = finCan("finance.audit.view");
  const canAnyLedger = canFeePayments || canIncome || canExpenses || canPayroll || canAudit;

  const allowedSections = ANALYTICS_SECTIONS.filter((sec) => {
    if (sec.id === "financial") return canFeeRecords;
    if (sec.id === "staff") return isLeadership;
    return isAdmin || isHead || isTeacher;
  }).map((s) => s.id);

  let tierLabel = "Staff";
  if (isAdmin && financeOwner) tierLabel = "Admin · School Owner (Full Analytics)";
  else if (isAdmin && canAnyLedger) tierLabel = "Admin · Delegated Finance Analytics";
  else if (isAdmin) tierLabel = "Admin · School Analytics (Fee Billing Tier)";
  else if (isHead) tierLabel = "Head Teacher · Academic & Operational Scope";
  else if (isTeacher) tierLabel = "Teacher · Assigned Class Scope";

  return {
    role,
    isAdmin,
    isHead,
    isTeacher,
    isLeadership,
    financeOwner: Boolean(isAdmin && financeOwner),
    canFeeRecords,
    canFeePayments,
    canIncome,
    canExpenses,
    canPayroll,
    canAudit,
    canAnyLedger,
    canGuardians: isLeadership,
    canAdmissions: isLeadership,
    allowedSections,
    tierLabel,
  };
}

/**
 * Pagination-safe PostgREST fetcher that iterates 1,000-row .range() windows
 * up to MAX_FETCH_ROWS so large schools never suffer silent truncation.
 */
export async function fetchAllRows(buildQuery, { pageSize = PAGE_SIZE, maxRows = MAX_FETCH_ROWS } = {}) {
  const all = [];
  let offset = 0;
  let truncated = false;

  while (offset < maxRows) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1);
    const { data, error } = await buildQuery().range(offset, end);
    if (error) throw error;
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < end - offset + 1) break;
    offset += batch.length;
    if (offset >= maxRows) {
      truncated = true;
      break;
    }
  }

  return { rows: all, truncated };
}

/**
 * Batched .in() pagination helper for fetching attendance_records for many sessions
 * without exceeding URL query-string limits or the 1,000-row cap.
 */
export async function fetchByChunkedIn(db, table, columns, filterCol, ids, extraFilter = null) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  if (!uniqueIds.length) return { rows: [], truncated: false };
  const chunkSize = 80;
  const rows = [];
  let truncated = false;

  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const res = await fetchAllRows(() => {
      let q = db.from(table).select(columns).in(filterCol, chunk);
      if (typeof extraFilter === "function") q = extraFilter(q);
      return q;
    });
    rows.push(...res.rows);
    if (res.truncated) truncated = true;
    if (rows.length >= MAX_FETCH_ROWS) {
      truncated = true;
      break;
    }
  }

  return { rows: rows.slice(0, MAX_FETCH_ROWS), truncated };
}

/**
 * Scoped TTL in-memory cache with domain-based invalidation and full reset on sign-out.
 */
export class AnalyticsDataStore {
  constructor() {
    this.cache = new Map();
    this.inflight = new Map();
    this.ttlMs = 120000; // 2 minutes fresh window; also invalidated immediately on mutations/Realtime
  }

  clear() {
    this.cache.clear();
    this.inflight.clear();
  }

  invalidate(domains = []) {
    if (!domains || !domains.length || domains.includes("all")) {
      this.cache.clear();
      return;
    }
    const set = new Set(domains);
    for (const key of [...this.cache.keys()]) {
      const domain = key.split("::")[0];
      if (set.has(domain)) this.cache.delete(key);
    }
  }

  async getOrLoad(domain, subKey, loader) {
    const cacheKey = `${domain}::${subKey}`;
    const hit = this.cache.get(cacheKey);
    if (hit && Date.now() - hit.ts < this.ttlMs) {
      return hit.value;
    }
    if (this.inflight.has(cacheKey)) {
      return this.inflight.get(cacheKey);
    }
    const promise = Promise.resolve()
      .then(loader)
      .then((value) => {
        this.cache.set(cacheKey, { ts: Date.now(), value });
        this.inflight.delete(cacheKey);
        return value;
      })
      .catch((err) => {
        this.inflight.delete(cacheKey);
        throw err;
      });
    this.inflight.set(cacheKey, promise);
    return promise;
  }
}

/* ============================================================================
 * PURE ANALYTICAL COMPUTATIONS (Sections 1–8)
 * ============================================================================ */

export function getAccessibleClasses(classes, profile, user) {
  if (!Array.isArray(classes)) return [];
  if (profile?.role === "teacher" && user?.id) {
    const mine = classes.filter((c) => c.teacher_id === user.id);
    return mine.length ? mine : classes;
  }
  return classes;
}

export function getActiveAdmittedStudents(students, classIdFilter = null) {
  return (Array.isArray(students) ? students : []).filter(
    (s) =>
      s.active !== false &&
      (s.admission_status || "admitted") === "admitted" &&
      (!classIdFilter || s.class_id === classIdFilter)
  );
}

/**
 * Section 2: Attendance Analytics Computation
 */
export function computeAttendanceAnalytics({
  sessions = [],
  records = [],
  classes = [],
  students = [],
  startIso,
  endIso,
  classId = "",
}) {
  const scopedClasses = classId ? classes.filter((c) => c.id === classId) : classes;
  const scopedClassIds = new Set(scopedClasses.map((c) => c.id));
  const classNameById = new Map(classes.map((c) => [c.id, c.name]));
  const studentById = new Map(students.map((s) => [s.id, s]));

  const filteredSessions = (sessions || []).filter((s) => {
    const dt = String(s.attendance_date || "").slice(0, 10);
    if (!dt || (startIso && dt < startIso) || (endIso && dt > endIso)) return false;
    if (classId && s.class_id !== classId) return false;
    return true;
  });

  const sessionMap = new Map(filteredSessions.map((s) => [s.id, s]));
  const scopedRecords = (records || []).filter((r) => sessionMap.has(r.session_id));

  let present = 0;
  let late = 0;
  let absent = 0;
  const byDayOfWeek = new Map([
    [1, { dow: 1, label: "Mon", present: 0, late: 0, absent: 0, total: 0 }],
    [2, { dow: 2, label: "Tue", present: 0, late: 0, absent: 0, total: 0 }],
    [3, { dow: 3, label: "Wed", present: 0, late: 0, absent: 0, total: 0 }],
    [4, { dow: 4, label: "Thu", present: 0, late: 0, absent: 0, total: 0 }],
    [5, { dow: 5, label: "Fri", present: 0, late: 0, absent: 0, total: 0 }],
  ]);

  const byClass = new Map();
  const byStudent = new Map();
  const schoolOpenDates = new Set();

  for (const s of filteredSessions) {
    const dt = String(s.attendance_date).slice(0, 10);
    schoolOpenDates.add(dt);
    if (!byClass.has(s.class_id)) {
      byClass.set(s.class_id, {
        classId: s.class_id,
        className: classNameById.get(s.class_id) || "Class",
        present: 0,
        late: 0,
        absent: 0,
        total: 0,
        sessionsSubmitted: 0,
        sessionsDraft: 0,
      });
    }
    const cEntry = byClass.get(s.class_id);
    if (s.status === "submitted") cEntry.sessionsSubmitted += 1;
    else cEntry.sessionsDraft += 1;
  }

  for (const r of scopedRecords) {
    const sess = sessionMap.get(r.session_id);
    if (!sess) continue;
    const dt = String(sess.attendance_date).slice(0, 10);
    const cal = parseLocalCalendarDate(dt);
    const dow = cal ? cal.getDay() : null;

    if (r.status === "present") present += 1;
    else if (r.status === "late") late += 1;
    else if (r.status === "absent") absent += 1;

    if (dow !== null && byDayOfWeek.has(dow)) {
      const d = byDayOfWeek.get(dow);
      if (r.status === "present") d.present += 1;
      else if (r.status === "late") d.late += 1;
      else if (r.status === "absent") d.absent += 1;
      d.total += 1;
    }

    const cEntry = byClass.get(sess.class_id);
    if (cEntry) {
      if (r.status === "present") cEntry.present += 1;
      else if (r.status === "late") cEntry.late += 1;
      else if (r.status === "absent") cEntry.absent += 1;
      cEntry.total += 1;
    }

    if (r.student_id) {
      if (!byStudent.has(r.student_id)) {
        const st = studentById.get(r.student_id);
        byStudent.set(r.student_id, {
          studentId: r.student_id,
          fullName: st?.full_name || "Student",
          studentCode: st?.student_code || "",
          className: classNameById.get(st?.class_id || sess.class_id) || "Class",
          present: 0,
          late: 0,
          absent: 0,
          total: 0,
        });
      }
      const sEntry = byStudent.get(r.student_id);
      if (r.status === "present") sEntry.present += 1;
      else if (r.status === "late") sEntry.late += 1;
      else if (r.status === "absent") sEntry.absent += 1;
      sEntry.total += 1;
    }
  }

  const totalMarked = present + late + absent;
  const attended = present + late;
  const attendanceRate = totalMarked > 0 ? round1((attended / totalMarked) * 100) : null;
  const punctualityRate = attended > 0 ? round1((present / attended) * 100) : null;

  const activeClassesWithStudents = scopedClasses.filter((c) =>
    students.some((s) => s.class_id === c.id && s.active !== false && (s.admission_status || "admitted") === "admitted")
  );
  const openDaysCount = schoolOpenDates.size;

  const classBreakdown = [...byClass.values()]
    .filter((c) => scopedClassIds.size === 0 || scopedClassIds.has(c.classId))
    .map((c) => {
      const cAtt = c.present + c.late;
      const rate = c.total > 0 ? round1((cAtt / c.total) * 100) : null;
      const punct = cAtt > 0 ? round1((c.present / cAtt) * 100) : null;
      const submissionRate =
        openDaysCount > 0 ? Math.min(100, round1((c.sessionsSubmitted / openDaysCount) * 100)) : null;
      return { ...c, rate, punctualityRate: punct, submissionRate };
    })
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));

  // Enforce minimum 5 marked days (or >=3 if total school open days < 5) to avoid false alarms on tiny samples
  const minDaysThreshold = openDaysCount >= 5 ? 5 : Math.max(2, openDaysCount);
  const chronicWatchlist = [...byStudent.values()]
    .filter((s) => s.total >= minDaysThreshold)
    .map((s) => {
      const rate = round1(((s.present + s.late) / s.total) * 100);
      return { ...s, rate };
    })
    .filter((s) => s.rate < 80 || s.absent >= 3)
    .sort((a, b) => a.rate - b.rate || b.absent - a.absent);

  const dayOfWeekHeatmap = [...byDayOfWeek.values()].map((d) => ({
    ...d,
    rate: d.total > 0 ? round1(((d.present + d.late) / d.total) * 100) : null,
  }));

  const todayIso = isoDateLocal();
  const todaySessions = filteredSessions.filter((s) => String(s.attendance_date).slice(0, 10) === todayIso);
  const todaySubmittedClasses = new Set(
    todaySessions.filter((s) => s.status === "submitted").map((s) => s.class_id)
  );
  const draftSessions = filteredSessions.filter((s) => s.status !== "submitted");
  const expectedSubmissions = activeClassesWithStudents.length * openDaysCount;
  const totalSubmitted = filteredSessions.filter((s) => s.status === "submitted").length;
  const submissionComplianceRate =
    expectedSubmissions > 0 ? Math.min(100, round1((totalSubmitted / expectedSubmissions) * 100)) : null;

  return {
    totals: { present, late, absent, total: totalMarked },
    attendanceRate,
    punctualityRate,
    openDaysCount,
    totalSubmitted,
    draftCount: draftSessions.length,
    todaySubmittedCount: todaySubmittedClasses.size,
    activeClassCount: activeClassesWithStudents.length,
    submissionComplianceRate,
    minDaysThreshold,
    dayOfWeekHeatmap,
    classBreakdown,
    chronicWatchlist,
    filteredSessions,
    scopedRecords,
  };
}

/**
 * Section 3: Academic Performance Analytics Computation
 */
export function computeAcademicAnalytics({
  results = [],
  classes = [],
  students = [],
  academicYear = "",
  term = "",
  classId = "",
}) {
  const classNameById = new Map(classes.map((c) => [c.id, c.name]));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const normYear = String(academicYear || "").trim().toLowerCase();
  const normTerm = String(term || "").trim().toLowerCase();

  const validAll = [];
  for (const r of Array.isArray(results) ? results : []) {
    const pct = extractValidPercentage(r);
    if (pct === null) continue;
    const effectiveClassId = r.class_id || studentById.get(r.student_id)?.class_id || null;
    if (classId && effectiveClassId !== classId) continue;
    validAll.push({ ...r, _pct: pct, _classId: effectiveClassId });
  }

  let scoped = validAll;
  let scopeNote = "All recorded results";
  if (normYear && normTerm) {
    const exact = validAll.filter(
      (r) =>
        String(r.academic_year || "").trim().toLowerCase() === normYear &&
        String(r.term || "").trim().toLowerCase() === normTerm
    );
    if (exact.length) {
      scoped = exact;
      scopeNote = `${term} · ${academicYear}`;
    } else {
      const yearOnly = validAll.filter(
        (r) => String(r.academic_year || "").trim().toLowerCase() === normYear
      );
      if (yearOnly.length) {
        scoped = yearOnly;
        scopeNote = `All recorded terms in ${academicYear} (no ${term} scores yet)`;
      } else {
        scoped = [];
        scopeNote = `${term} · ${academicYear}`;
      }
    }
  } else if (normYear) {
    scoped = validAll.filter((r) => String(r.academic_year || "").trim().toLowerCase() === normYear);
    scopeNote = `Academic Year ${academicYear}`;
  }

  const pcts = scoped.map((r) => r._pct);
  const meanScore = pcts.length ? round1(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  const medianScore = pcts.length ? round1(median(pcts)) : null;
  const passCount = scoped.filter((r) => r._pct >= 50).length;
  const distinctionCount = scoped.filter((r) => r._pct >= 70).length;
  const failCount = scoped.filter((r) => r._pct < 40).length;
  const passRate = scoped.length ? round1((passCount / scoped.length) * 100) : null;
  const distinctionRate = scoped.length ? round1((distinctionCount / scoped.length) * 100) : null;

  // Grade Distribution A–F
  const gradeCounts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
  for (const r of scoped) {
    const g = schoolFlowGrade(r._pct);
    gradeCounts[g] += 1;
  }
  const gradeDistribution = ["A", "B", "C", "D", "E", "F"].map((grade) => ({
    grade,
    count: gradeCounts[grade],
    pct: scoped.length ? round1((gradeCounts[grade] / scoped.length) * 100) : 0,
  }));

  // Subject Benchmarks (case/whitespace normalized) + CA vs Exam diagnostics
  const subjectMap = new Map();
  for (const r of scoped) {
    const rawSubj = String(r.subject || "").trim();
    if (!rawSubj) continue;
    const key = rawSubj.toLowerCase();
    if (!subjectMap.has(key)) {
      subjectMap.set(key, {
        key,
        labelCounts: new Map(),
        sum: 0,
        count: 0,
        min: 100,
        max: 0,
        pass: 0,
        fail: 0,
        caSumPct: 0,
        caCount: 0,
        examSumPct: 0,
        examCount: 0,
        students: new Set(),
      });
    }
    const entry = subjectMap.get(key);
    entry.labelCounts.set(rawSubj, (entry.labelCounts.get(rawSubj) || 0) + 1);
    entry.sum += r._pct;
    entry.count += 1;
    entry.min = Math.min(entry.min, r._pct);
    entry.max = Math.max(entry.max, r._pct);
    if (r._pct >= 50) entry.pass += 1;
    if (r._pct < 40) entry.fail += 1;
    if (r.student_id) entry.students.add(r.student_id);

    const ca = Number(r.ca_score);
    const caMax = Number(r.ca_max);
    if (Number.isFinite(ca) && Number.isFinite(caMax) && caMax > 0 && ca >= 0) {
      entry.caSumPct += Math.min(100, (ca / caMax) * 100);
      entry.caCount += 1;
    }
    const ex = Number(r.exam_score);
    const exMax = Number(r.exam_max);
    if (Number.isFinite(ex) && Number.isFinite(exMax) && exMax > 0 && ex >= 0) {
      entry.examSumPct += Math.min(100, (ex / exMax) * 100);
      entry.examCount += 1;
    }
  }

  const subjectBenchmarks = [...subjectMap.values()]
    .map((s) => {
      const canonical = [...s.labelCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || s.key;
      const avg = round1(s.sum / s.count);
      const caAvg = s.caCount > 0 ? round1(s.caSumPct / s.caCount) : null;
      const examAvg = s.examCount > 0 ? round1(s.examSumPct / s.examCount) : null;
      return {
        subject: canonical,
        average: avg,
        grade: schoolFlowGrade(avg),
        passRate: round1((s.pass / s.count) * 100),
        failRate: round1((s.fail / s.count) * 100),
        min: round1(s.min),
        max: round1(s.max),
        caAvg,
        examAvg,
        gap: caAvg !== null && examAvg !== null ? round1(caAvg - examAvg) : null,
        scoreCount: s.count,
        studentCount: s.students.size,
      };
    })
    .sort((a, b) => b.average - a.average);

  // Class Benchmarks & Result Coverage
  const activeByClass = new Map();
  for (const st of getActiveAdmittedStudents(students)) {
    activeByClass.set(st.class_id, (activeByClass.get(st.class_id) || 0) + 1);
  }
  const classMap = new Map();
  for (const r of scoped) {
    const cid = r._classId || r.class_id || "unknown";
    if (!classMap.has(cid)) {
      classMap.set(cid, {
        classId: cid,
        className: classNameById.get(cid) || "Class",
        sum: 0,
        count: 0,
        pass: 0,
        distinction: 0,
        pcts: [],
        students: new Set(),
      });
    }
    const c = classMap.get(cid);
    c.sum += r._pct;
    c.count += 1;
    c.pcts.push(r._pct);
    if (r._pct >= 50) c.pass += 1;
    if (r._pct >= 70) c.distinction += 1;
    if (r.student_id) c.students.add(r.student_id);
  }

  const classBenchmarks = [...classMap.values()]
    .map((c) => {
      const avg = round1(c.sum / c.count);
      const enrolled = activeByClass.get(c.classId) || 0;
      const coveragePct = enrolled > 0 ? Math.min(100, round1((c.students.size / enrolled) * 100)) : null;
      return {
        classId: c.classId,
        className: c.className,
        average: avg,
        median: round1(median(c.pcts)),
        grade: schoolFlowGrade(avg),
        passRate: round1((c.pass / c.count) * 100),
        distinctionRate: round1((c.distinction / c.count) * 100),
        scoreCount: c.count,
        studentsScored: c.students.size,
        enrolledCount: enrolled,
        coveragePct,
      };
    })
    .sort((a, b) => b.average - a.average);

  // Student-level cohort averages & At-Risk Watchlist
  const studentMap = new Map();
  for (const r of scoped) {
    if (!r.student_id) continue;
    if (!studentMap.has(r.student_id)) {
      const st = studentById.get(r.student_id);
      studentMap.set(r.student_id, {
        studentId: r.student_id,
        fullName: st?.full_name || "Student",
        studentCode: st?.student_code || "",
        className: classNameById.get(r.class_id || st?.class_id) || "Class",
        sum: 0,
        count: 0,
        fails: 0,
        weakestSubject: null,
        weakestPct: 101,
      });
    }
    const e = studentMap.get(r.student_id);
    e.sum += r._pct;
    e.count += 1;
    if (r._pct < 40) e.fails += 1;
    if (r._pct < e.weakestPct) {
      e.weakestPct = round1(r._pct);
      e.weakestSubject = String(r.subject || "").trim();
    }
  }

  const atRiskStudents = [...studentMap.values()]
    .map((s) => {
      const avg = round1(s.sum / s.count);
      return { ...s, average: avg, grade: schoolFlowGrade(avg) };
    })
    .filter((s) => s.average < 50 || s.fails >= 2)
    .sort((a, b) => a.average - b.average || b.fails - a.fails);

  // Multi-term longitudinal improvers & decliners (comparing student's latest 2 chronological terms)
  const studentTermMap = new Map();
  for (const r of validAll) {
    if (!r.student_id) continue;
    const yr = String(r.academic_year || "").trim();
    const tm = String(r.term || "").trim();
    if (!yr || !tm) continue;
    const tKey = `${yr.toLowerCase()}||${tm.toLowerCase()}`;
    if (!studentTermMap.has(r.student_id)) studentTermMap.set(r.student_id, new Map());
    const perTerm = studentTermMap.get(r.student_id);
    if (!perTerm.has(tKey)) {
      perTerm.set(tKey, {
        label: `${tm} ${yr}`,
        order: parseAcademicYearStart(yr) * 10 + parseTermOrder(tm),
        sum: 0,
        count: 0,
      });
    }
    const b = perTerm.get(tKey);
    b.sum += r._pct;
    b.count += 1;
  }

  const movers = [];
  for (const [sid, perTerm] of studentTermMap.entries()) {
    const ordered = [...perTerm.values()].sort((a, b) => a.order - b.order);
    if (ordered.length < 2) continue;
    const prev = ordered[ordered.length - 2];
    const curr = ordered[ordered.length - 1];
    const prevAvg = round1(prev.sum / prev.count);
    const currAvg = round1(curr.sum / curr.count);
    const delta = round1(currAvg - prevAvg);
    const st = studentById.get(sid);
    movers.push({
      studentId: sid,
      fullName: st?.full_name || "Student",
      className: classNameById.get(st?.class_id) || "Class",
      prevLabel: prev.label,
      currLabel: curr.label,
      prevAvg,
      currAvg,
      delta,
    });
  }

  const topImprovers = movers.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 6);
  const sharpDecliners = movers.filter((m) => m.delta <= -5).sort((a, b) => a.delta - b.delta).slice(0, 6);

  // Overall CA vs Exam average
  let caSumAll = 0;
  let caCntAll = 0;
  let exSumAll = 0;
  let exCntAll = 0;
  for (const r of scoped) {
    const ca = Number(r.ca_score);
    const caMax = Number(r.ca_max);
    if (Number.isFinite(ca) && Number.isFinite(caMax) && caMax > 0 && ca >= 0) {
      caSumAll += Math.min(100, (ca / caMax) * 100);
      caCntAll += 1;
    }
    const ex = Number(r.exam_score);
    const exMax = Number(r.exam_max);
    if (Number.isFinite(ex) && Number.isFinite(exMax) && exMax > 0 && ex >= 0) {
      exSumAll += Math.min(100, (ex / exMax) * 100);
      exCntAll += 1;
    }
  }

  return {
    scopeNote,
    totalScores: scoped.length,
    totalStudentsScored: studentMap.size,
    meanScore,
    medianScore,
    meanGrade: meanScore !== null ? schoolFlowGrade(meanScore) : null,
    passRate,
    distinctionRate,
    failCount,
    caOverallAvg: caCntAll > 0 ? round1(caSumAll / caCntAll) : null,
    examOverallAvg: exCntAll > 0 ? round1(exSumAll / exCntAll) : null,
    gradeDistribution,
    subjectBenchmarks,
    classBenchmarks,
    atRiskStudents,
    topImprovers,
    sharpDecliners,
    scopedResults: scoped,
  };
}

/**
 * Section 4: Financial Analytics Computation (Dual-Tier: Fee Billing + Ledger)
 */
export function computeFinancialAnalytics({
  feeRecords = [],
  feePayments = [],
  incomeRecords = [],
  expenses = [],
  salaryRecords = [],
  salaryPayments = [],
  students = [],
  classes = [],
  academicYear = "",
  term = "",
  feeScope = "term",
}) {
  const normYear = String(academicYear || "").trim().toLowerCase();
  const normTerm = String(term || "").trim().toLowerCase();
  const studentById = new Map(students.map((s) => [s.id, s]));
  const classNameById = new Map(classes.map((c) => [c.id, c.name]));

  // Tier A: Fee Records
  const scopedFees = (feeRecords || []).filter((r) => {
    const yearOk = !normYear || String(r.academic_year || "").trim().toLowerCase() === normYear;
    const termOk = feeScope === "year" || !normTerm || String(r.term || "").trim().toLowerCase() === normTerm;
    return yearOk && termOk;
  });

  let expected = 0;
  let collected = 0;
  let outstanding = 0;
  let paidCount = 0;
  let partCount = 0;
  let unpaidCount = 0;
  const feeByClass = new Map();
  const debtors = [];

  for (const r of scopedFees) {
    const due = Math.max(0, Number(r.amount_due) || 0);
    const paid = Math.max(0, Number(r.amount_paid) || 0);
    const bal = Math.max(0, due - paid);
    expected += due;
    collected += paid;
    outstanding += bal;

    const status = r.payment_status || (due > 0 && paid >= due ? "paid" : paid > 0 ? "part_payment" : "unpaid");
    if (status === "paid") paidCount += 1;
    else if (status === "part_payment") partCount += 1;
    else unpaidCount += 1;

    const st = studentById.get(r.student_id);
    const cid = st?.class_id || "unassigned";
    const cname = classNameById.get(cid) || "Unassigned";
    if (!feeByClass.has(cid)) {
      feeByClass.set(cid, {
        classId: cid,
        className: cname,
        expected: 0,
        collected: 0,
        outstanding: 0,
        students: 0,
      });
    }
    const c = feeByClass.get(cid);
    c.expected += due;
    c.collected += paid;
    c.outstanding += bal;
    c.students += 1;

    if (bal > 0) {
      debtors.push({
        studentId: r.student_id,
        fullName: st?.full_name || "Student",
        studentCode: st?.student_code || "",
        className: cname,
        term: r.term,
        academicYear: r.academic_year,
        due,
        paid,
        balance: bal,
        status,
      });
    }
  }

  const classFeeCollection = [...feeByClass.values()]
    .map((c) => ({
      ...c,
      collectionPct: c.expected > 0 ? Math.min(100, round1((c.collected / c.expected) * 100)) : 0,
    }))
    .sort((a, b) => a.collectionPct - b.collectionPct);

  const topOutstanding = debtors.sort((a, b) => b.balance - a.balance).slice(0, 15);
  const collectionPct = expected > 0 ? Math.min(100, round1((collected / expected) * 100)) : 0;

  // Tier B: Cashflow, Payment Methods, Expenses & Payroll
  const postedFeePays = (feePayments || []).filter((p) => (p.status || "posted") === "posted");
  const reversedFeePays = (feePayments || []).filter((p) => p.status === "reversed");
  const postedIncome = (incomeRecords || []).filter((i) => (i.status || "posted") === "posted");
  const paidExpenses = (expenses || []).filter((e) => e.status === "paid");
  const activeExpenses = (expenses || []).filter((e) => !["void", "rejected"].includes(e.status));
  const postedSalaries = (salaryPayments || []).filter((s) => (s.status || "posted") === "posted");

  const ledgerFeeInflow = postedFeePays.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const otherIncomeTotal = postedIncome.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const totalCashIn = ledgerFeeInflow + otherIncomeTotal;
  const paidExpenseTotal = paidExpenses.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const payrollPaidTotal = postedSalaries.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const totalCashOut = paidExpenseTotal + payrollPaidTotal;
  const netCashflow = totalCashIn - totalCashOut;

  // Monthly cashflow (last 6–8 months with activity)
  const monthlyMap = new Map();
  const ensureMonth = (isoLike) => {
    const ym = String(isoLike || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return null;
    if (!monthlyMap.has(ym)) {
      monthlyMap.set(ym, { ym, label: formatMonthLabel(ym), inflow: 0, outflow: 0, net: 0 });
    }
    return monthlyMap.get(ym);
  };
  for (const p of postedFeePays) {
    const m = ensureMonth(p.paid_at);
    if (m) m.inflow += Number(p.amount) || 0;
  }
  for (const inc of postedIncome) {
    const m = ensureMonth(inc.received_at);
    if (m) m.inflow += Number(inc.amount) || 0;
  }
  for (const exp of paidExpenses) {
    const m = ensureMonth(exp.paid_at || exp.expense_date);
    if (m) m.outflow += Number(exp.amount) || 0;
  }
  for (const sal of postedSalaries) {
    const m = ensureMonth(sal.paid_at);
    if (m) m.outflow += Number(sal.amount) || 0;
  }
  const monthlyCashflow = [...monthlyMap.values()]
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .slice(-6)
    .map((m) => ({ ...m, net: m.inflow - m.outflow }));

  // Payment method mix
  const methodMap = new Map();
  for (const p of postedFeePays) {
    const key = String(p.payment_method || "other").toLowerCase();
    if (!methodMap.has(key)) methodMap.set(key, { method: key, amount: 0, count: 0 });
    const entry = methodMap.get(key);
    entry.amount += Number(p.amount) || 0;
    entry.count += 1;
  }
  const paymentMethods = [...methodMap.values()].sort((a, b) => b.amount - a.amount);
  const reversalRate =
    feePayments.length > 0 ? round1((reversedFeePays.length / feePayments.length) * 100) : 0;

  // Expense Category Breakdown & Pipeline
  const expCatMap = new Map();
  const expPipeline = { draft: { count: 0, amount: 0 }, submitted: { count: 0, amount: 0 }, approved: { count: 0, amount: 0 }, paid: { count: 0, amount: 0 }, rejected: { count: 0, amount: 0 } };
  for (const e of expenses || []) {
    if (expPipeline[e.status]) {
      expPipeline[e.status].count += 1;
      expPipeline[e.status].amount += Number(e.amount) || 0;
    }
    if (["approved", "paid"].includes(e.status)) {
      const cat = String(e.category || "Other").trim();
      if (!expCatMap.has(cat)) expCatMap.set(cat, { category: cat, amount: 0, count: 0 });
      expCatMap.get(cat).amount += Number(e.amount) || 0;
      expCatMap.get(cat).count += 1;
    }
  }
  const expenseCategories = [...expCatMap.values()].sort((a, b) => b.amount - a.amount);

  // Payroll summary
  const validSalaries = (salaryRecords || []).filter((s) => s.status !== "void");
  const totalNetObligation = validSalaries.reduce((s, x) => s + (Number(x.net_amount) || 0), 0);
  const totalGrossObligation = validSalaries.reduce((s, x) => s + (Number(x.gross_amount) || 0), 0);
  const openSalaryCount = validSalaries.filter((s) => s.status === "open").length;
  const paidSalaryCount = validSalaries.filter((s) => s.status === "paid").length;
  const payrollShareOfInflow = totalCashIn > 0 ? round1((payrollPaidTotal / totalCashIn) * 100) : null;

  return {
    tierA: {
      recordCount: scopedFees.length,
      expected,
      collected,
      outstanding,
      collectionPct,
      paidCount,
      partCount,
      unpaidCount,
      classFeeCollection,
      topOutstanding,
    },
    tierB: {
      ledgerFeeInflow,
      otherIncomeTotal,
      totalCashIn,
      paidExpenseTotal,
      payrollPaidTotal,
      totalCashOut,
      netCashflow,
      monthlyCashflow,
      paymentMethods,
      postedFeePayCount: postedFeePays.length,
      reversedFeePayCount: reversedFeePays.length,
      reversalRate,
      expenseCategories,
      expPipeline,
      activeExpenseCount: activeExpenses.length,
      payroll: {
        recordCount: validSalaries.length,
        openCount: openSalaryCount,
        paidCount: paidSalaryCount,
        totalGross: totalGrossObligation,
        totalNet: totalNetObligation,
        totalPaid: payrollPaidTotal,
        shareOfInflow: payrollShareOfInflow,
      },
    },
  };
}

/**
 * Section 5: Student Enrolment Analytics Computation
 */
export function computeEnrolmentAnalytics({ students = [], classes = [], guardians = [] }) {
  const activeAdmitted = students.filter((s) => s.active !== false && (s.admission_status || "admitted") === "admitted");
  const inactiveAdmitted = students.filter((s) => s.active === false && (s.admission_status || "admitted") === "admitted");
  const pendingAdmissions = students.filter((s) => s.admission_status === "pending");
  const rejectedAdmissions = students.filter((s) => s.admission_status === "rejected");
  const unassignedStudents = activeAdmitted.filter((s) => !s.class_id);

  const decided = activeAdmitted.length + inactiveAdmitted.length + rejectedAdmissions.length;
  const approvalRate = decided > 0 ? round1(((activeAdmitted.length + inactiveAdmitted.length) / decided) * 100) : null;
  const retentionRatio =
    activeAdmitted.length + inactiveAdmitted.length > 0
      ? round1((activeAdmitted.length / (activeAdmitted.length + inactiveAdmitted.length)) * 100)
      : null;

  // Class headcount distribution
  const classCounts = classes.map((c) => {
    const count = activeAdmitted.filter((s) => s.class_id === c.id).length;
    return { classId: c.id, className: c.name, count, hasTeacher: Boolean(c.teacher_id) };
  });

  // School Division Rollup (Nigerian progression)
  const divisions = {
    "Early Years (Pre-Nursery / Nursery)": 0,
    "Primary (Primary 1–6)": 0,
    "Junior Secondary (JS 1–3)": 0,
    "Senior Secondary (SS 1–3)": 0,
    "Other / Unassigned": 0,
  };
  const classNameById = new Map(classes.map((c) => [c.id, c.name]));
  for (const s of activeAdmitted) {
    const n = String(classNameById.get(s.class_id) || "").toLowerCase();
    if (n.includes("nursery") || n.includes("creche") || n.includes("kg")) divisions["Early Years (Pre-Nursery / Nursery)"] += 1;
    else if (n.includes("primary") || n.includes("basic") || n.includes("grade")) divisions["Primary (Primary 1–6)"] += 1;
    else if (n.startsWith("js") || n.includes("jss")) divisions["Junior Secondary (JS 1–3)"] += 1;
    else if (n.startsWith("ss") || n.includes("sss")) divisions["Senior Secondary (SS 1–3)"] += 1;
    else divisions["Other / Unassigned"] += 1;
  }
  const divisionBreakdown = Object.entries(divisions)
    .map(([label, count]) => ({
      label,
      count,
      pct: activeAdmitted.length > 0 ? round1((count / activeAdmitted.length) * 100) : 0,
    }))
    .filter((d) => d.count > 0);

  // Monthly Intake Trend (last 8 months with admissions)
  const intakeByMonth = new Map();
  for (const s of [...activeAdmitted, ...inactiveAdmitted]) {
    const rawDate = s.admission_date || s.created_at;
    const ym = String(rawDate || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    if (!intakeByMonth.has(ym)) intakeByMonth.set(ym, { ym, label: formatMonthLabel(ym), count: 0 });
    intakeByMonth.get(ym).count += 1;
  }
  const monthlyIntake = [...intakeByMonth.values()].sort((a, b) => a.ym.localeCompare(b.ym)).slice(-8);

  // Age distribution from student_guardians.date_of_birth (when available)
  const activeIds = new Set(activeAdmitted.map((s) => s.id));
  const dobByStudent = new Map();
  for (const g of guardians || []) {
    if (g.student_id && activeIds.has(g.student_id) && g.date_of_birth && !dobByStudent.has(g.student_id)) {
      dobByStudent.set(g.student_id, g.date_of_birth);
    }
  }
  const ageBands = [
    { label: "Under 5", min: 0, max: 4, count: 0 },
    { label: "5–8 yrs", min: 5, max: 8, count: 0 },
    { label: "9–11 yrs", min: 9, max: 11, count: 0 },
    { label: "12–14 yrs", min: 12, max: 14, count: 0 },
    { label: "15+ yrs", min: 15, max: 99, count: 0 },
  ];
  const now = new Date();
  let dobValidCount = 0;
  for (const dobIso of dobByStudent.values()) {
    const dt = parseLocalCalendarDate(dobIso);
    if (!dt) continue;
    let age = now.getFullYear() - dt.getFullYear();
    const mDiff = now.getMonth() - dt.getMonth();
    if (mDiff < 0 || (mDiff === 0 && now.getDate() < dt.getDate())) age -= 1;
    if (age < 0 || age > 30) continue;
    dobValidCount += 1;
    const band = ageBands.find((b) => age >= b.min && age <= b.max);
    if (band) band.count += 1;
  }

  return {
    activeCount: activeAdmitted.length,
    inactiveCount: inactiveAdmitted.length,
    pendingCount: pendingAdmissions.length,
    rejectedCount: rejectedAdmissions.length,
    unassignedCount: unassignedStudents.length,
    approvalRate,
    retentionRatio,
    classCounts,
    divisionBreakdown,
    monthlyIntake,
    ageBands,
    dobValidCount,
    dobCoveragePct: activeAdmitted.length > 0 ? round1((dobValidCount / activeAdmitted.length) * 100) : 0,
  };
}

/**
 * Section 6: Staff Analytics Computation
 */
export function computeStaffAnalytics({
  staff = [],
  classes = [],
  students = [],
  sessions = [],
  results = [],
  salaryRecords = [],
  canPayroll = false,
}) {
  const activeStaff = (staff || []).filter((p) => ["admin", "head_teacher", "teacher"].includes(p.role));
  const admins = activeStaff.filter((p) => p.role === "admin");
  const headTeachers = activeStaff.filter((p) => p.role === "head_teacher");
  const teachers = activeStaff.filter((p) => p.role === "teacher");
  const activeStudents = getActiveAdmittedStudents(students);

  const studentTeacherRatio = teachers.length > 0 ? round1(activeStudents.length / teachers.length) : null;
  const unassignedClasses = classes.filter((c) => !c.teacher_id);
  const assignedTeacherIds = new Set(classes.map((c) => c.teacher_id).filter(Boolean));
  const unassignedTeachers = teachers.filter((t) => !assignedTeacherIds.has(t.id));

  // Per-staff operational workload
  const sessionsByUser = new Map();
  for (const s of sessions || []) {
    if (s.marked_by && s.status === "submitted") {
      sessionsByUser.set(s.marked_by, (sessionsByUser.get(s.marked_by) || 0) + 1);
    }
  }
  const resultsByUser = new Map();
  for (const r of results || []) {
    if (r.entered_by) {
      resultsByUser.set(r.entered_by, (resultsByUser.get(r.entered_by) || 0) + 1);
    }
  }

  const workloadRows = activeStaff.map((p) => {
    const myClasses = classes.filter((c) => c.teacher_id === p.id);
    const myClassIds = new Set(myClasses.map((c) => c.id));
    const myStudents = activeStudents.filter((s) => myClassIds.has(s.class_id)).length;
    return {
      id: p.id,
      fullName: p.full_name,
      role: p.role,
      classCount: myClasses.length,
      classNames: myClasses.map((c) => c.name).join(", ") || "—",
      studentLoad: myStudents,
      registersSubmitted: sessionsByUser.get(p.id) || 0,
      resultsEntered: resultsByUser.get(p.id) || 0,
    };
  }).sort((a, b) => b.studentLoad - a.studentLoad || b.registersSubmitted - a.registersSubmitted);

  let payrollCoverage = null;
  if (canPayroll && Array.isArray(salaryRecords) && salaryRecords.length) {
    const nonVoid = salaryRecords.filter((s) => s.status !== "void");
    const latestEnd = nonVoid.map((s) => s.pay_period_end).filter(Boolean).sort().pop() || "";
    const latestRows = latestEnd ? nonVoid.filter((s) => s.pay_period_end === latestEnd) : nonVoid;
    const coveredStaff = new Set(latestRows.map((s) => s.staff_user_id));
    const paidLatest = latestRows.filter((s) => s.status === "paid").length;
    payrollCoverage = {
      latestPeriodEnd: latestEnd,
      coveredCount: coveredStaff.size,
      totalStaff: activeStaff.length,
      coveragePct: activeStaff.length > 0 ? Math.min(100, round1((coveredStaff.size / activeStaff.length) * 100)) : 0,
      paidLatestCount: paidLatest,
      totalLatestCount: latestRows.length,
    };
  }

  return {
    totalStaff: activeStaff.length,
    roleCounts: {
      admin: admins.length,
      head_teacher: headTeachers.length,
      teacher: teachers.length,
    },
    studentTeacherRatio,
    totalClasses: classes.length,
    coveredClassesCount: classes.length - unassignedClasses.length,
    unassignedClasses,
    unassignedTeachers,
    workloadRows,
    payrollCoverage,
  };
}

/**
 * Section 7: Communication & Parent Engagement Analytics Computation
 */
export function computeCommunicationAnalytics({
  students = [],
  classes = [],
  guardians = [],
  conversations = [],
  messages = [],
  staff = [],
  canGuardians = false,
}) {
  const activeStudents = getActiveAdmittedStudents(students);
  const activeIds = new Set(activeStudents.map((s) => s.id));
  const staffIds = new Set((staff || []).map((p) => p.id));

  // Guardian portal linkage & contact completeness
  const studentGuardianState = new Map();
  for (const s of activeStudents) {
    studentGuardianState.set(s.id, { hasRecord: false, hasEmail: false, hasPhone: false, isLinked: false });
  }
  const uniqueLinkedParents = new Set();
  for (const g of guardians || []) {
    if (!g.student_id || !activeIds.has(g.student_id)) continue;
    const st = studentGuardianState.get(g.student_id);
    st.hasRecord = true;
    if (String(g.guardian_email || "").trim()) st.hasEmail = true;
    if (String(g.guardian_phone || "").trim()) st.hasPhone = true;
    if (g.guardian_user_id) {
      st.isLinked = true;
      uniqueLinkedParents.add(g.guardian_user_id);
    }
  }

  let withRecord = 0;
  let withEmail = 0;
  let withPhone = 0;
  let linkedStudents = 0;
  for (const st of studentGuardianState.values()) {
    if (st.hasRecord) withRecord += 1;
    if (st.hasEmail) withEmail += 1;
    if (st.hasPhone) withPhone += 1;
    if (st.isLinked) linkedStudents += 1;
  }

  const linkageRate = activeStudents.length > 0 ? round1((linkedStudents / activeStudents.length) * 100) : null;
  const contactCompletenessRate =
    activeStudents.length > 0 ? round1((withPhone / activeStudents.length) * 100) : null;

  const linkageByClass = classes
    .map((c) => {
      const clsStudents = activeStudents.filter((s) => s.class_id === c.id);
      const linked = clsStudents.filter((s) => studentGuardianState.get(s.id)?.isLinked).length;
      return {
        classId: c.id,
        className: c.name,
        total: clsStudents.length,
        linked,
        unlinked: clsStudents.length - linked,
        rate: clsStudents.length > 0 ? round1((linked / clsStudents.length) * 100) : null,
      };
    })
    .filter((c) => c.total > 0)
    .sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0));

  // Messaging metrics (strictly within RLS-accessible conversations)
  const typeCounts = new Map();
  for (const c of conversations || []) {
    const t = String(c.conversation_type || "other");
    typeCounts.set(t, (typeCounts.get(t) || 0) + 1);
  }
  const conversationTypes = [...typeCounts.entries()]
    .map(([type, count]) => ({ type, label: type.replace(/_/g, " "), count }))
    .sort((a, b) => b.count - a.count);

  let staffMessages = 0;
  let parentMessages = 0;
  const activeParentSenders = new Set();
  const byConv = new Map();

  for (const m of messages || []) {
    const isStaff = staffIds.has(m.sender_id);
    if (isStaff) staffMessages += 1;
    else {
      parentMessages += 1;
      if (m.sender_id) activeParentSenders.add(m.sender_id);
    }
    if (!byConv.has(m.conversation_id)) byConv.set(m.conversation_id, []);
    byConv.get(m.conversation_id).push(m);
  }

  // Median first-response time (hours) from parent message to next staff reply in the same thread
  const responseHours = [];
  for (const thread of byConv.values()) {
    const sorted = [...thread].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    let waitingParentTs = null;
    for (const m of sorted) {
      const ts = Date.parse(m.created_at);
      if (!Number.isFinite(ts)) continue;
      const isStaff = staffIds.has(m.sender_id);
      if (!isStaff && waitingParentTs === null) {
        waitingParentTs = ts;
      } else if (isStaff && waitingParentTs !== null) {
        const diffHrs = (ts - waitingParentTs) / 3600000;
        if (diffHrs >= 0 && diffHrs <= 720) responseHours.push(diffHrs);
        waitingParentTs = null;
      }
    }
  }
  const medianResponseHours = responseHours.length ? round1(median(responseHours)) : null;

  return {
    canGuardians,
    activeStudentCount: activeStudents.length,
    withRecord,
    withEmail,
    withPhone,
    linkedStudents,
    unlinkedStudents: Math.max(0, activeStudents.length - linkedStudents),
    uniqueLinkedParents: uniqueLinkedParents.size,
    linkageRate,
    contactCompletenessRate,
    linkageByClass,
    conversationCount: conversations.length,
    conversationTypes,
    totalMessages: messages.length,
    staffMessages,
    parentMessages,
    activeParentSenders: activeParentSenders.size,
    medianResponseHours,
    responseSampleCount: responseHours.length,
  };
}

/**
 * Section 8: School Operations Analytics Computation
 */
export function computeOperationsAnalytics({
  students = [],
  classes = [],
  guardians = [],
  sessions = [],
  results = [],
  expenses = [],
  auditLogs = [],
  perms,
  academicYear = "",
  term = "",
}) {
  const activeStudents = getActiveAdmittedStudents(students);
  const todayIso = isoDateLocal();
  const activeClassesWithStudents = classes.filter((c) => activeStudents.some((s) => s.class_id === c.id));

  const todaySubmittedClassIds = new Set(
    (sessions || [])
      .filter((s) => String(s.attendance_date).slice(0, 10) === todayIso && s.status === "submitted")
      .map((s) => s.class_id)
  );
  const classesMissingTodayRegister = activeClassesWithStudents.filter((c) => !todaySubmittedClassIds.has(c.id));
  const draftSessionsCount = (sessions || []).filter((s) => s.status !== "submitted").length;
  const pendingAdmissionsCount = students.filter((s) => s.admission_status === "pending").length;

  // Classes missing current-term results
  const normYear = String(academicYear || "").trim().toLowerCase();
  const normTerm = String(term || "").trim().toLowerCase();
  const classesWithTermResults = new Set(
    (results || [])
      .filter(
        (r) =>
          (!normYear || String(r.academic_year || "").trim().toLowerCase() === normYear) &&
          (!normTerm || String(r.term || "").trim().toLowerCase() === normTerm)
      )
      .map((r) => r.class_id)
  );
  const classesMissingTermResults = activeClassesWithStudents.filter((c) => !classesWithTermResults.has(c.id));

  // Data hygiene audit
  const activeIds = new Set(activeStudents.map((s) => s.id));
  const guardianByStudent = new Map();
  for (const g of guardians || []) {
    if (g.student_id && activeIds.has(g.student_id) && !guardianByStudent.has(g.student_id)) {
      guardianByStudent.set(g.student_id, g);
    }
  }
  const missingClass = activeStudents.filter((s) => !s.class_id).length;
  const missingCode = activeStudents.filter((s) => !String(s.student_code || "").trim()).length;
  const missingGuardian = perms?.canGuardians
    ? activeStudents.filter((s) => !guardianByStudent.has(s.id)).length
    : null;
  const missingDob = perms?.canGuardians
    ? activeStudents.filter((s) => !guardianByStudent.get(s.id)?.date_of_birth).length
    : null;
  const unassignedClassesCount = classes.filter((c) => !c.teacher_id).length;

  // Expense approval turnaround SLA (only when finance.expenses.view)
  let expenseOps = null;
  if (perms?.canExpenses) {
    const approvalHrs = [];
    const payoutHrs = [];
    let awaitingApproval = 0;
    let awaitingPayout = 0;
    let awaitingApprovalValue = 0;
    let awaitingPayoutValue = 0;

    for (const e of expenses || []) {
      if (e.status === "submitted") {
        awaitingApproval += 1;
        awaitingApprovalValue += Number(e.amount) || 0;
      } else if (e.status === "approved") {
        awaitingPayout += 1;
        awaitingPayoutValue += Number(e.amount) || 0;
      }
      if (e.created_at && e.approved_at) {
        const hrs = (Date.parse(e.approved_at) - Date.parse(e.created_at)) / 3600000;
        if (Number.isFinite(hrs) && hrs >= 0) approvalHrs.push(hrs);
      }
      if (e.approved_at && e.paid_at) {
        const hrs = (Date.parse(e.paid_at) - Date.parse(e.approved_at)) / 3600000;
        if (Number.isFinite(hrs) && hrs >= 0) payoutHrs.push(hrs);
      }
    }
    expenseOps = {
      awaitingApproval,
      awaitingApprovalValue,
      awaitingPayout,
      awaitingPayoutValue,
      medianApprovalHours: approvalHrs.length ? round1(median(approvalHrs)) : null,
      medianPayoutHours: payoutHrs.length ? round1(median(payoutHrs)) : null,
    };
  }

  // Finance governance / audit summary (only when finance.audit.view)
  let auditSummary = null;
  if (perms?.canAudit) {
    const actionMap = new Map();
    for (const a of auditLogs || []) {
      const key = String(a.action || "event");
      actionMap.set(key, (actionMap.get(key) || 0) + 1);
    }
    auditSummary = {
      totalEvents: (auditLogs || []).length,
      byAction: [...actionMap.entries()]
        .map(([action, count]) => ({ action, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    };
  }

  return {
    activeClassCount: activeClassesWithStudents.length,
    todaySubmittedCount: todaySubmittedClassIds.size,
    classesMissingTodayRegister,
    draftSessionsCount,
    pendingAdmissionsCount,
    classesMissingTermResults,
    hygiene: {
      totalActive: activeStudents.length,
      missingClass,
      missingCode,
      missingGuardian,
      missingDob,
      unassignedClassesCount,
    },
    expenseOps,
    auditSummary,
  };
}

/**
 * CSV safe cell escaping (protects against Excel formula injection).
 */
export function exportAnalyticsCsv(filename, headers, rows) {
  const safeCell = (v) => {
    const s = String(v ?? "");
    const guarded = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return '"' + guarded.replace(/"/g, '""') + '"';
  };
  const csv = "\uFEFF" + [headers.map(safeCell).join(","), ...rows.map((r) => r.map(safeCell).join(","))].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
