import { handlePublicSchoolInfoRequest } from "../_lib/public-admissions.js";

export default async function handler(req, res) {
  return handlePublicSchoolInfoRequest(req, res);
}
