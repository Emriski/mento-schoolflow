import { handleBankTransferApproveRequest } from "../_lib/billing.js";

export default async function handler(req, res) {
  return handleBankTransferApproveRequest(req, res);
}
