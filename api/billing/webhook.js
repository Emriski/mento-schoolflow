import { handlePaystackWebhookRequest } from "../_lib/billing.js";

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {
  return handlePaystackWebhookRequest(req, res);
}
