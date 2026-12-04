import { handleBankTransferSubmitRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  return handleBankTransferSubmitRequest(req, res);
}
