import { handleMapsConfigRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  return handleMapsConfigRequest(req, res);
}
