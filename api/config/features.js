import { handleFeaturesConfigRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  return handleFeaturesConfigRequest(req, res);
}
