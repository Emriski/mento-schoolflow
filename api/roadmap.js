import { blockReadOnlyPreviewMutation } from "./_lib/preview-guard.js";
import { handleAcademicsBoardRequest } from "./_lib/academics-board.js";
import { handleFeeTransferProofRequest } from "./_lib/fees-proof.js";
import {
  handlePublicApplyRequest,
  handlePublicSchoolInfoRequest,
} from "./_lib/public-admissions.js";
import { sendJson } from "./_lib/gemini.js";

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
  return sendJson(res, 404, { error: "Roadmap API route not found." });
}
