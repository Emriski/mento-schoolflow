import { blockReadOnlyPreviewMutation } from "../_lib/preview-guard.js";
import { handlePlatformBillingQueueRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  if (blockReadOnlyPreviewMutation(req, res, { allowReadMethods: true })) return;
  return handlePlatformBillingQueueRequest(req, res);
}
