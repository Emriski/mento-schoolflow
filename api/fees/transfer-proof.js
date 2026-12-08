import { handleFeeTransferProofRequest } from "../_lib/fees-proof.js";

export default async function handler(req, res) {
  return handleFeeTransferProofRequest(req, res);
}
