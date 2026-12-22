import { handleFeaturesConfigRequest, handleMapsConfigRequest } from "../_lib/gemini.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || new URL(req.url || "/", "http://localhost").pathname.split("/").filter(Boolean).pop() || "");
  if (action === "features") return handleFeaturesConfigRequest(req, res);
  if (action === "maps") return handleMapsConfigRequest(req, res);
  return res.status(404).json({ error: "Unknown configuration endpoint." });
}
