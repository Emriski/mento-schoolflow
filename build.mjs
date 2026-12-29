import { build } from "esbuild";
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets", { recursive: true });
const buildEnvironment = JSON.stringify(process.env.VERCEL_ENV || "development");
const buildReadOnlyPreview = process.env.SCHOOLFLOW_READ_ONLY_PREVIEW === "true";
const rawSupabaseUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");

const rawSupabaseAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  ""
).trim();

function isValidSupabaseUrl(value) {
  if (!value || /\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function isValidPublicSupabaseKey(value) {
  if (!value || /\s/.test(value) || value.length < 24) return false;
  if (value.startsWith("sb_secret_")) return false;
  return value.startsWith("sb_publishable_") || value.startsWith("eyJ");
}

function doesBuildKeyMatchUrl(url, key) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const urlRef = host.endsWith(".supabase.co") ? host.split(".")[0] : "";
    if (!urlRef) return true;
    if (key.startsWith("eyJ")) {
      const parts = key.split(".");
      if (parts.length >= 2) {
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const decoded = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
        const keyRef = typeof decoded?.ref === "string" ? decoded.ref.trim().toLowerCase() : "";
        if (keyRef && keyRef !== urlRef) return false;
      }
    }
    if (key === "sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC" && urlRef !== "rkwcfkkckfitcgvstekr") {
      return false;
    }
    if (key === "sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o" && urlRef !== "jzrxzbejnudzkhbjyxai") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const hasValidPair =
  isValidSupabaseUrl(rawSupabaseUrl) &&
  isValidPublicSupabaseKey(rawSupabaseAnonKey) &&
  doesBuildKeyMatchUrl(rawSupabaseUrl, rawSupabaseAnonKey);
const buildSupabaseUrl = JSON.stringify(hasValidPair ? rawSupabaseUrl : "");
const buildSupabaseAnonKey = JSON.stringify(hasValidPair ? rawSupabaseAnonKey : "");
const commonBuildOptions = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2020"],
  jsx: "automatic",
  minify: true,
  define: {
    __SCHOOLFLOW_ENV__: buildEnvironment,
    __SCHOOLFLOW_READ_ONLY_PREVIEW__: JSON.stringify(buildReadOnlyPreview),
    __SCHOOLFLOW_SUPABASE_URL__: buildSupabaseUrl,
    __SCHOOLFLOW_SUPABASE_ANON_KEY__: buildSupabaseAnonKey,
  }
};

async function fileExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

const bundles = [
  build({ ...commonBuildOptions, entryPoints: ["src/portal.js"], outfile: "dist/assets/portal.js" }),
  build({ ...commonBuildOptions, entryPoints: ["src/parent.js"], outfile: "dist/assets/parent.js" }),
];
if (await fileExists("src/student.js")) {
  bundles.push(build({ ...commonBuildOptions, entryPoints: ["src/student.js"], outfile: "dist/assets/student.js" }));
}
if (await fileExists("src/learn-student.js")) {
  bundles.push(build({ ...commonBuildOptions, entryPoints: ["src/learn-student.js"], outfile: "dist/assets/learn-student.js" }));
}
if (await fileExists("src/apply.js")) {
  bundles.push(build({ ...commonBuildOptions, entryPoints: ["src/apply.js"], outfile: "dist/assets/apply.js" }));
}
if (await fileExists("src/landing.js")) {
  bundles.push(build({ ...commonBuildOptions, entryPoints: ["src/landing.js"], outfile: "dist/assets/landing.js" }));
}
await Promise.all(bundles);

for (const file of ["index.html", "portal.html", "parent.html", "student.html", "learn.html", "apply.html", "privacy.html", "terms.html"]) {
  if (await fileExists(file)) await cp(file, "dist/" + file);
}
await cp("src/schoolflow.css", "dist/assets/schoolflow.css");
if (await fileExists("src/landing.css")) {
  await cp("src/landing.css", "dist/assets/landing.css");
}
if (await fileExists("node_modules/pdfjs-dist/build/pdf.worker.min.mjs")) {
  await cp("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "dist/assets/pdf.worker.min.mjs");
}

if (await fileExists("public")) {
  const publicEntries = await readdir("public");
  for (const entry of publicEntries) {
    await cp(path.join("public", entry), path.join("dist", entry), { recursive: true });
  }
}
