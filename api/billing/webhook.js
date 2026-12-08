import { blockReadOnlyPreviewMutation } from "../_lib/preview-guard.js";
import { handlePaystackWebhookRequest } from "../_lib/billing.js";
export const config = { api: { bodyParser: false } };
export default async function handler(req,res){if(blockReadOnlyPreviewMutation(req,res))return;return handlePaystackWebhookRequest(req,res);}
