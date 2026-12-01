import { handleChatRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  return handleChatRequest(req, res);
}
