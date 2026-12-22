import { blockReadOnlyPreviewMutation } from "../_lib/preview-guard.js";
import { handleChatRequest, handleTranscribeRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || new URL(req.url || "/", "http://localhost").pathname.split("/").filter(Boolean).pop() || "");
  if (action === "chat") {
    if (blockReadOnlyPreviewMutation(req, res)) return;
    return handleChatRequest(req, res);
  }
  if (action === "transcribe") {
    if (blockReadOnlyPreviewMutation(req, res)) return;
    return handleTranscribeRequest(req, res);
  }
  return res.status(404).json({ error: "Unknown AI endpoint." });
}
