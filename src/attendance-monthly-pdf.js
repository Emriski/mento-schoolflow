// SchoolFlow Monthly Attendance Summary PDF Generator
// - Aggregates school-wide or class-scoped daily attendance sessions for any calendar month (YYYY-MM)
// - Computes executive KPIs, class-by-class totals, daily trend rows, chronic-absence watchlist,
//   and individual student monthly attendance breakdowns
// - Exports a clean, multi-page A4 print-ready PDF directly via jsPDF

import { jsPDF } from "jspdf";
import { resolveIdCardTheme } from "./student-id-card.js";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function hexToRgb(hex, fallback = [15, 42, 92]) {
  const clean = String(hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function slugify(value, fallback = "schoolflow") {
  return (
    String(value || fallback)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 44) || fallback
  );
}

function detectImageFormat(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  if (dataUrl.startsWith("data:image/png")) return "PNG";
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "JPEG";
  if (dataUrl.startsWith("data:image/webp")) return "WEBP";
  return null;
}

export function normalizeMonthKey(value, fallbackDate = new Date()) {
  const raw = String(value || "").trim();
  const match = /^(\d{4})-(\d{2})/.exec(raw);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) {
      return `${match[1]}-${match[2]}`;
    }
  }
  const d = fallbackDate instanceof Date && !Number.isNaN(fallbackDate.getTime()) ? fallbackDate : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function formatMonthLabel(monthKey) {
  const normalized = normalizeMonthKey(monthKey);
  const [yStr, mStr] = normalized.split("-");
  const idx = Number(mStr) - 1;
  return `${MONTH_NAMES[idx] || mStr} ${yStr}`;
}

export function classifyStudentAttendanceStanding(ratePct, totalMarked) {
  if (!totalMarked) return "Not marked";
  if (ratePct >= 95) return "Exemplary";
  if (ratePct >= 85) return "On track";
  if (ratePct >= 75) return "Monitor";
  return "At risk";
}

/**
 * Builds a complete, deterministic monthly attendance summary report model.
 */
export function buildMonthlyAttendanceReportModel({
  monthKey,
  sessions = [],
  recordsBySession = new Map(),
  classes = [],
  students = [],
  classId = "",
  schoolName = "SchoolFlow",
  preparedBy = "",
  generatedAt = new Date().toISOString(),
} = {}) {
  const month = normalizeMonthKey(monthKey);
  const monthLabel = formatMonthLabel(month);
  const safeSchool = String(schoolName || "SchoolFlow").trim() || "SchoolFlow";
  const safePreparer = String(preparedBy || "").trim();
  const scopeClassId = String(classId || "").trim();
  const classNameById = new Map(
    (Array.isArray(classes) ? classes : []).map((c) => [c.id, String(c.name || "Class").trim()])
  );
  const studentById = new Map(
    (Array.isArray(students) ? students : []).filter((s) => s && s.id).map((s) => [s.id, s])
  );
  const scopeClassName = scopeClassId ? classNameById.get(scopeClassId) || "Selected class" : "All classes";

  const getSessionRecordEntries = (sessionId) => {
    if (recordsBySession instanceof Map) {
      const entry = recordsBySession.get(sessionId);
      if (entry instanceof Map) return Array.from(entry.entries());
      if (Array.isArray(entry)) return entry.map((r) => [r.student_id, r]);
      if (entry && typeof entry === "object") return Object.entries(entry);
      return [];
    }
    if (recordsBySession && typeof recordsBySession === "object") {
      const entry = recordsBySession[sessionId];
      if (entry instanceof Map) return Array.from(entry.entries());
      if (Array.isArray(entry)) return entry.map((r) => [r.student_id, r]);
      if (entry && typeof entry === "object") return Object.entries(entry);
    }
    return [];
  };

  const monthSessions = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => {
      if (!s || !s.id) return false;
      const d = String(s.attendance_date || "").slice(0, 10);
      if (!d.startsWith(month + "-")) return false;
      if (scopeClassId && s.class_id !== scopeClassId) return false;
      return true;
    })
    .sort((a, b) => String(a.attendance_date || "").localeCompare(String(b.attendance_date || "")));

  const classMap = new Map();
  const dailyMap = new Map();
  const studentMap = new Map();

  let present = 0;
  let late = 0;
  let absent = 0;
  let totalMarks = 0;

  const ensureClass = (cid) => {
    let agg = classMap.get(cid);
    if (!agg) {
      agg = {
        classId: cid,
        className: classNameById.get(cid) || "Class unavailable",
        sessions: 0,
        present: 0,
        late: 0,
        absent: 0,
        total: 0,
        ratePct: 0,
      };
      classMap.set(cid, agg);
    }
    return agg;
  };

  const ensureDay = (dateStr) => {
    let agg = dailyMap.get(dateStr);
    if (!agg) {
      agg = {
        date: dateStr,
        classesMarked: 0,
        present: 0,
        late: 0,
        absent: 0,
        total: 0,
        ratePct: 0,
      };
      dailyMap.set(dateStr, agg);
    }
    return agg;
  };

  const ensureStudent = (sid, fallbackClassId = "") => {
    let agg = studentMap.get(sid);
    if (!agg) {
      const stu = studentById.get(sid);
      const cid = stu?.class_id || fallbackClassId || "";
      agg = {
        studentId: sid,
        fullName: String(stu?.full_name || `Student (${String(sid).slice(0, 8)})`).trim(),
        studentCode: String(stu?.student_code || "").trim(),
        classId: cid,
        className: classNameById.get(cid) || "Unassigned",
        present: 0,
        late: 0,
        absent: 0,
        total: 0,
        ratePct: 0,
        standing: "Not marked",
      };
      studentMap.set(sid, agg);
    }
    return agg;
  };

  for (const sess of monthSessions) {
    const dateStr = String(sess.attendance_date || "").slice(0, 10);
    const cAgg = ensureClass(sess.class_id);
    cAgg.sessions += 1;
    const dAgg = ensureDay(dateStr);
    dAgg.classesMarked += 1;

    const entries = getSessionRecordEntries(sess.id);
    for (const [sid, rec] of entries) {
      const st = String(rec?.status || "").toLowerCase();
      if (st !== "present" && st !== "late" && st !== "absent") continue;
      totalMarks += 1;
      cAgg.total += 1;
      dAgg.total += 1;
      const stAgg = ensureStudent(sid, sess.class_id);
      stAgg.total += 1;

      if (st === "present") {
        present += 1;
        cAgg.present += 1;
        dAgg.present += 1;
        stAgg.present += 1;
      } else if (st === "late") {
        late += 1;
        cAgg.late += 1;
        dAgg.late += 1;
        stAgg.late += 1;
      } else {
        absent += 1;
        cAgg.absent += 1;
        dAgg.absent += 1;
        stAgg.absent += 1;
      }
    }
  }

  // Include active roster students in scope who had zero marks so admins spot gaps
  for (const stu of studentById.values()) {
    if (stu.active === false) continue;
    if ((stu.admission_status || "admitted") !== "admitted") continue;
    if (scopeClassId && stu.class_id !== scopeClassId) continue;
    ensureStudent(stu.id, stu.class_id);
  }

  const classRows = Array.from(classMap.values())
    .map((c) => ({
      ...c,
      ratePct: c.total ? Math.round(((c.present + c.late) / c.total) * 100) : 0,
    }))
    .sort((a, b) => a.className.localeCompare(b.className));

  const dailyRows = Array.from(dailyMap.values())
    .map((d) => ({
      ...d,
      ratePct: d.total ? Math.round(((d.present + d.late) / d.total) * 100) : 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const studentRows = Array.from(studentMap.values())
    .map((st) => {
      const ratePct = st.total ? Math.round(((st.present + st.late) / st.total) * 100) : 0;
      return {
        ...st,
        ratePct,
        standing: classifyStudentAttendanceStanding(ratePct, st.total),
      };
    })
    .sort((a, b) => {
      if (a.className !== b.className) return a.className.localeCompare(b.className);
      return a.fullName.localeCompare(b.fullName);
    });

  const atRiskStudents = studentRows
    .filter((st) => st.total >= 2 && st.ratePct < 75)
    .sort((a, b) => a.ratePct - b.ratePct || b.absent - a.absent);

  const overallRatePct = totalMarks ? Math.round(((present + late) / totalMarks) * 100) : 0;
  const punctualityRatePct = totalMarks ? Math.round((present / totalMarks) * 100) : 0;

  return {
    monthKey: month,
    monthLabel,
    schoolName: safeSchool,
    preparedBy: safePreparer,
    generatedAt: String(generatedAt || new Date().toISOString()),
    scopeClassId,
    scopeClassName,
    totals: {
      daysRecorded: dailyRows.length,
      sessionsCount: monthSessions.length,
      totalMarks,
      present,
      late,
      absent,
      overallRatePct,
      punctualityRatePct,
      atRiskCount: atRiskStudents.length,
      studentCount: studentRows.length,
    },
    classRows,
    dailyRows,
    studentRows,
    atRiskStudents,
  };
}

/**
 * Generates and downloads an official A4 Monthly Attendance Summary PDF.
 */
export function downloadMonthlyAttendancePdf(
  model,
  { theme = "navy", customColors = null, schoolLogoUrl = "" } = {}
) {
  if (!model || !model.monthKey) {
    throw new Error("Monthly attendance report data is missing.");
  }

  const resolvedTheme = resolveIdCardTheme(theme, customColors);
  const primaryRgb = hexToRgb(resolvedTheme.primary, [15, 42, 92]);
  const accentRgb = hexToRgb(resolvedTheme.accent, [197, 155, 39]);
  const headerInkRgb = hexToRgb(resolvedTheme.headerInk, [255, 255, 255]);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  let y = 0;

  // --- Header Band ---
  doc.setFillColor(...primaryRgb);
  doc.rect(0, 0, pageW, 29, "F");
  doc.setFillColor(...accentRgb);
  doc.rect(0, 29, pageW, 1.4, "F");

  const logoFmt = detectImageFormat(schoolLogoUrl);
  let titleLeft = marginX;
  if (logoFmt) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, 5.5, 17, 17, 2, 2, "F");
      doc.addImage(schoolLogoUrl, logoFmt, marginX + 1.2, 6.7, 14.6, 14.6, undefined, "FAST");
      titleLeft = marginX + 21;
    } catch {
      titleLeft = marginX;
    }
  }

  doc.setTextColor(...headerInkRgb);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(doc.splitTextToSize(model.schoolName, 125)[0] || model.schoolName, titleLeft, 12.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Monthly Attendance Summary · ${model.monthLabel}`, titleLeft, 19);

  doc.setFontSize(8.2);
  const scopeText = `Scope: ${model.scopeClassName}` + (model.preparedBy ? ` · Prepared by ${model.preparedBy}` : "");
  doc.text(doc.splitTextToSize(scopeText, 128)[0] || scopeText, titleLeft, 24.4);

  const genDate = String(model.generatedAt || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  doc.setFontSize(8);
  doc.text(`Generated ${genDate}`, pageW - marginX, 12.5, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text(model.monthKey, pageW - marginX, 19, { align: "right" });

  y = 37;

  const ensureSpace = (neededMm, repeatHeaderFn = null) => {
    if (y + neededMm <= pageH - 18) return false;
    doc.addPage("a4", "portrait");
    y = 16;
    if (typeof repeatHeaderFn === "function") {
      repeatHeaderFn();
    }
    return true;
  };

  const drawSectionHeading = (title, subtitle = "") => {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX, y);
    if (subtitle) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text(subtitle, pageW - marginX, y, { align: "right" });
    }
    y += 2.2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(marginX, y, pageW - marginX, y);
    y += 4.5;
  };

  // --- Executive KPI Strip ---
  const kpis = [
    { label: "School Days", value: String(model.totals.daysRecorded), accent: primaryRgb },
    { label: "Attendance Rate", value: model.totals.totalMarks ? `${model.totals.overallRatePct}%` : "—", accent: [22, 163, 74] },
    { label: "Present Marks", value: String(model.totals.present), accent: [21, 128, 61] },
    { label: "Late Marks", value: String(model.totals.late), accent: [180, 83, 9] },
    { label: "Absent Marks", value: String(model.totals.absent), accent: [185, 28, 28] },
  ];
  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiH = 17.5;

  kpis.forEach((k, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, kpiW, kpiH, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, y + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(...k.accent);
    doc.text(k.value, x + 3, y + 13.8);
  });
  y += kpiH + 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  const summaryLine =
    `Registers submitted: ${model.totals.sessionsCount}  ·  Total marks: ${model.totals.totalMarks}  ·  ` +
    `Punctuality (on-time): ${model.totals.totalMarks ? model.totals.punctualityRatePct + "%" : "—"}  ·  ` +
    `Students needing follow-up (<75%): ${model.totals.atRiskCount}`;
  doc.text(summaryLine, marginX, y);
  y += 8;

  // --- Section 1: Class Breakdown ---
  drawSectionHeading("Class Attendance Summary", `${model.classRows.length} class${model.classRows.length === 1 ? "" : "es"}`);
  if (!model.classRows.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`No saved attendance registers were recorded for ${model.monthLabel}.`, marginX, y);
    y += 8;
  } else {
    const drawClassTableHead = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(marginX, y, contentW, 6.8, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text("Class", marginX + 2.5, y + 4.6);
      doc.text("Registers", marginX + 68, y + 4.6, { align: "right" });
      doc.text("Present", marginX + 90, y + 4.6, { align: "right" });
      doc.text("Late", marginX + 109, y + 4.6, { align: "right" });
      doc.text("Absent", marginX + 129, y + 4.6, { align: "right" });
      doc.text("Total", marginX + 148, y + 4.6, { align: "right" });
      doc.text("Rate", marginX + contentW - 2.5, y + 4.6, { align: "right" });
      y += 6.8;
    };
    drawClassTableHead();

    model.classRows.forEach((row, idx) => {
      ensureSpace(7, drawClassTableHead);
      if (idx % 2 === 1) {
        doc.setFillColor(250, 252, 255);
        doc.rect(marginX, y, contentW, 6.4, "F");
      }
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + 6.4, marginX + contentW, y + 6.4);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.3);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(row.className, 54)[0] || row.className, marginX + 2.5, y + 4.4);
      doc.setFont("helvetica", "normal");
      doc.text(String(row.sessions), marginX + 68, y + 4.4, { align: "right" });
      doc.setTextColor(21, 128, 61);
      doc.text(String(row.present), marginX + 90, y + 4.4, { align: "right" });
      doc.setTextColor(180, 83, 9);
      doc.text(String(row.late), marginX + 109, y + 4.4, { align: "right" });
      doc.setTextColor(185, 28, 28);
      doc.text(String(row.absent), marginX + 129, y + 4.4, { align: "right" });
      doc.setTextColor(15, 23, 42);
      doc.text(String(row.total), marginX + 148, y + 4.4, { align: "right" });

      // Mini visual rate bar + percentage
      const barX = marginX + 153;
      const barW = 16;
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(barX, y + 2.2, barW, 2.2, 0.8, 0.8, "F");
      const barColor = row.ratePct >= 85 ? [22, 163, 74] : row.ratePct >= 75 ? [217, 119, 6] : [220, 38, 38];
      doc.setFillColor(...barColor);
      doc.roundedRect(barX, y + 2.2, Math.max(0.8, (barW * Math.min(100, row.ratePct)) / 100), 2.2, 0.8, 0.8, "F");
      doc.setFont("helvetica", "bold");
      doc.text(`${row.ratePct}%`, marginX + contentW - 2.5, y + 4.4, { align: "right" });
      y += 6.4;
    });
    y += 6;
  }

  // --- Section 2: Daily Summary Across the Month ---
  if (model.dailyRows.length) {
    drawSectionHeading("Daily Attendance Log", `${model.dailyRows.length} recorded school day${model.dailyRows.length === 1 ? "" : "s"}`);
    const drawDailyHead = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(marginX, y, contentW, 6.4, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text("Date", marginX + 2.5, y + 4.3);
      doc.text("Classes", marginX + 54, y + 4.3, { align: "right" });
      doc.text("Present", marginX + 86, y + 4.3, { align: "right" });
      doc.text("Late", marginX + 114, y + 4.3, { align: "right" });
      doc.text("Absent", marginX + 142, y + 4.3, { align: "right" });
      doc.text("Rate", marginX + contentW - 2.5, y + 4.3, { align: "right" });
      y += 6.4;
    };
    drawDailyHead();

    model.dailyRows.forEach((d, idx) => {
      ensureSpace(6.2, drawDailyHead);
      if (idx % 2 === 1) {
        doc.setFillColor(250, 252, 255);
        doc.rect(marginX, y, contentW, 5.8, "F");
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(d.date, marginX + 2.5, y + 4);
      doc.text(String(d.classesMarked), marginX + 54, y + 4, { align: "right" });
      doc.setTextColor(21, 128, 61);
      doc.text(String(d.present), marginX + 86, y + 4, { align: "right" });
      doc.setTextColor(180, 83, 9);
      doc.text(String(d.late), marginX + 114, y + 4, { align: "right" });
      doc.setTextColor(185, 28, 28);
      doc.text(String(d.absent), marginX + 142, y + 4, { align: "right" });
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(`${d.ratePct}%`, marginX + contentW - 2.5, y + 4, { align: "right" });
      y += 5.8;
    });
    y += 6;
  }

  // --- Section 3: Students Needing Follow-Up (<75%) ---
  if (model.atRiskStudents.length) {
    drawSectionHeading("Attendance Watchlist (< 75%)", `${model.atRiskStudents.length} student${model.atRiskStudents.length === 1 ? "" : "s"}`);
    model.atRiskStudents.slice(0, 12).forEach((st) => {
      ensureSpace(6);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(185, 28, 28);
      const line = `${st.fullName}${st.studentCode ? ` (${st.studentCode})` : ""} · ${st.className}`;
      doc.text(doc.splitTextToSize(line, 118)[0] || line, marginX + 2, y + 3.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(`${st.ratePct}% (${st.absent} absent of ${st.total} days)`, pageW - marginX - 2, y + 3.5, { align: "right" });
      y += 5.4;
    });
    y += 4;
  }

  // --- Section 4: Individual Student Attendance Summary ---
  drawSectionHeading("Student Monthly Breakdown", `${model.studentRows.length} student${model.studentRows.length === 1 ? "" : "s"}`);
  if (!model.studentRows.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text("No students found for this scope.", marginX, y);
  } else {
    const drawStudentHead = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(marginX, y, contentW, 6.4, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.6);
      doc.setTextColor(51, 65, 85);
      doc.text("Student", marginX + 2, y + 4.3);
      doc.text("Adm. No.", marginX + 60, y + 4.3);
      doc.text("Class", marginX + 90, y + 4.3);
      doc.text("P", marginX + 125, y + 4.3, { align: "right" });
      doc.text("L", marginX + 135, y + 4.3, { align: "right" });
      doc.text("A", marginX + 145, y + 4.3, { align: "right" });
      doc.text("Rate", marginX + 160, y + 4.3, { align: "right" });
      doc.text("Standing", marginX + contentW - 2, y + 4.3, { align: "right" });
      y += 6.4;
    };
    drawStudentHead();

    model.studentRows.forEach((st, idx) => {
      ensureSpace(6, drawStudentHead);
      if (idx % 2 === 1) {
        doc.setFillColor(250, 252, 255);
        doc.rect(marginX, y, contentW, 5.8, "F");
      }
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.18);
      doc.line(marginX, y + 5.8, marginX + contentW, y + 5.8);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(st.fullName, 55)[0] || st.fullName, marginX + 2, y + 4);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(doc.splitTextToSize(st.studentCode || "—", 28)[0] || "—", marginX + 60, y + 4);
      doc.text(doc.splitTextToSize(st.className, 26)[0] || st.className, marginX + 90, y + 4);

      doc.setTextColor(21, 128, 61);
      doc.text(String(st.present), marginX + 125, y + 4, { align: "right" });
      doc.setTextColor(180, 83, 9);
      doc.text(String(st.late), marginX + 135, y + 4, { align: "right" });
      doc.setTextColor(185, 28, 28);
      doc.text(String(st.absent), marginX + 145, y + 4, { align: "right" });

      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(st.total ? `${st.ratePct}%` : "—", marginX + 160, y + 4, { align: "right" });

      const standColor =
        st.standing === "At risk"
          ? [185, 28, 28]
          : st.standing === "Monitor"
            ? [180, 83, 9]
            : st.standing === "Not marked"
              ? [100, 116, 139]
              : [21, 128, 61];
      doc.setTextColor(...standColor);
      doc.text(st.standing, marginX + contentW - 2, y + 4, { align: "right" });
      y += 5.8;
    });
  }

  // --- Page Footers ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${model.schoolName} · Monthly Attendance Summary (${model.monthLabel})`, marginX, pageH - 7.5);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 7.5, { align: "right" });
  }

  const classSlug = model.scopeClassId ? `-${slugify(model.scopeClassName, "class")}` : "";
  const fileName = `${slugify(model.schoolName, "schoolflow")}-monthly-attendance-${model.monthKey}${classSlug}.pdf`;
  doc.save(fileName);

  return {
    fileName,
    pages: totalPages,
    sessionsCount: model.totals.sessionsCount,
    studentCount: model.totals.studentCount,
    overallRatePct: model.totals.overallRatePct,
  };
}
