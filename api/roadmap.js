import { blockReadOnlyPreviewMutation } from "./_lib/preview-guard.js";
import { handleAcademicsBoardRequest } from "./_lib/academics-board.js";
import { handleFeeTransferProofRequest } from "./_lib/fees-proof.js";
import {
  handlePublicApplyRequest,
  handlePublicSchoolInfoRequest,
} from "./_lib/public-admissions.js";
import { handleMeetingsRequest } from "./_lib/meetings.js";
import { handleAnnouncementsRequest } from "./_lib/announcements.js";
import { handleSchoolBrandingRequest } from "./_lib/school-branding.js";
import { handleClassesManageRequest } from "./_lib/classes-manage.js";
import { handleFinanceReconciliationRequest } from "./_lib/finance-reconciliation.js";
import { handleFinanceDiscountsRequest } from "./_lib/finance-discounts.js";
import {
  handleAdmissionNumberConfigRequest,
  handleRegisterStudentRequest,
} from "./_lib/admission-numbers.js";
import { handleAttendanceAlertsRequest } from "./_lib/attendance-alerts.js";
import { handleLearnRequest } from "./_lib/learn.js";
import { handleStudentDashboardRequest } from "./_lib/student-dashboard.js";
import { handleNotificationsRequest } from "./_lib/notifications.js";
import { handleRadioRequest } from "./_lib/radio.js";
import { handleDailyPlannerRequest } from "./_lib/daily-planner.js";
import { handleCalendarRequest } from "./_lib/calendar.js";
import { handleReportCardsRequest } from "./_lib/report-cards.js";
import { handleFinanceSettingsRequest } from "./_lib/finance-settings.js";
import { handleAcademicAiToolRequest, sendJson } from "./_lib/gemini.js";

export default async function handler(req, res) {
  if (blockReadOnlyPreviewMutation(req, res, { allowReadMethods: true })) return;
  let route = "";
  try {
    route = new URL(req.url || "/", "http://localhost").searchParams.get("route") || "";
  } catch {
    return sendJson(res, 400, { error: "Invalid route." });
  }

  if (route === "academics") return handleAcademicsBoardRequest(req, res);
  if (route === "fee-proof") return handleFeeTransferProofRequest(req, res);
  if (route === "public-school") return handlePublicSchoolInfoRequest(req, res);
  if (route === "public-apply") return handlePublicApplyRequest(req, res);
  if (route === "meetings") return handleMeetingsRequest(req, res);
  if (route === "announcements") return handleAnnouncementsRequest(req, res);
  if (route === "school-branding") return handleSchoolBrandingRequest(req, res);
  if (route === "classes-manage") return handleClassesManageRequest(req, res);
  if (route === "finance-reconcile") return handleFinanceReconciliationRequest(req, res);
  if (route === "finance-discounts") return handleFinanceDiscountsRequest(req, res);
  if (route === "finance-settings") return handleFinanceSettingsRequest(req, res);
  if (route === "admission-numbers-config") return handleAdmissionNumberConfigRequest(req, res);
  if (route === "admissions-register-student") return handleRegisterStudentRequest(req, res);
  if (route === "attendance-absent-alerts") return handleAttendanceAlertsRequest(req, res);
  if (route === "learn") return handleLearnRequest(req, res);
  if (route === "student-dashboard") return handleStudentDashboardRequest(req, res);
  if (route === "notifications") return handleNotificationsRequest(req, res);
  if (route === "radio") return handleRadioRequest(req, res);
  if (route === "daily-planner") return handleDailyPlannerRequest(req, res);
  if (route === "calendar") return handleCalendarRequest(req, res);
  if (route === "report-cards") return handleReportCardsRequest(req, res);
  if (route === "ai-academic") return handleAcademicAiToolRequest(req, res);
  return sendJson(res, 404, { error: "Roadmap API route not found." });
}
