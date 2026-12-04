import { handleBillingVerifyRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  return handleBillingVerifyRequest(req, res);
}
