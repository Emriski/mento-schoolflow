import { handleTranscribeRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  return handleTranscribeRequest(req, res);
}
