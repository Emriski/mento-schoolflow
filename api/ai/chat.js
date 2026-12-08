import { blockReadOnlyPreviewMutation } from "../_lib/preview-guard.js";
import { handleChatRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  if (blockReadOnlyPreviewMutation(req, res)) return;
  return handleChatRequest(req, res);
}
