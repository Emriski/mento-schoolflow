import { blockReadOnlyPreviewMutation } from "../_lib/preview-guard.js";
import { handleBillingVerifyRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  if (blockReadOnlyPreviewMutation(req, res)) return;
  return handleBillingVerifyRequest(req, res);
}
