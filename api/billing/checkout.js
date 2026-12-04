import { handleBillingCheckoutRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  return handleBillingCheckoutRequest(req, res);
}
