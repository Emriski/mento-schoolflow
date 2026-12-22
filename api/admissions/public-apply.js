import { handlePublicApplyRequest } from "../_lib/public-admissions.js";

export default async function handler(req, res) {
  return handlePublicApplyRequest(req, res);
}
