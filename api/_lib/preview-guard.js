const READ_ONLY_MESSAGE =
  "This SchoolFlow Preview is connected to live school data in read-only mode. Use the Production website to make changes.";

export function blockReadOnlyPreviewMutation(req, res, { allowReadMethods = false } = {}) {
  if (String(process.env.SCHOOLFLOW_READ_ONLY_PREVIEW || "").toLowerCase() !== "true") {
    return false;
  }

  const method = String(req?.method || "GET").toUpperCase();
  const readMethod = method === "GET" || method === "HEAD" || method === "OPTIONS";
  if (allowReadMethods && readMethod) return false;

  const payload = {
    code: "SCHOOLFLOW_PREVIEW_READ_ONLY",
    error: READ_ONLY_MESSAGE,
  };
  if (typeof res?.status === "function") {
    res.setHeader?.("Cache-Control", "no-store");
    res.status(403).json(payload);
  } else {
    const body = JSON.stringify(payload);
    res.writeHead(403, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  }
  return true;
}
