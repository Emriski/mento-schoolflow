const READ_ONLY_MESSAGE =
  "This SchoolFlow Preview is connected to live school data in read-only mode. Use the Production website to make changes.";

export function blockReadOnlyPreviewMutation(req, res, { allowReadMethods = false } = {}) {
  if (String(process.env.SCHOOLFLOW_READ_ONLY_PREVIEW || "").toLowerCase() !== "true") {
    return false;
  }

  const method = String(req?.method || "GET").toUpperCase();
  const readMethod = method === "GET" || method === "HEAD" || method === "OPTIONS";
  if (allowReadMethods && readMethod) return false;

  res.setHeader?.("Cache-Control", "no-store");
  res.status(403).json({
    code: "SCHOOLFLOW_PREVIEW_READ_ONLY",
    error: READ_ONLY_MESSAGE,
  });
  return true;
}
