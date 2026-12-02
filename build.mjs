import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets", { recursive: true });
const buildEnvironment = JSON.stringify(process.env.VERCEL_ENV || "development");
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

const hasValidPair = isValidSupabaseUrl(rawSupabaseUrl) && isValidPublicSupabaseKey(rawSupabaseAnonKey);
const buildSupabaseUrl = JSON.stringify(hasValidPair ? rawSupabaseUrl : "");
const buildSupabaseAnonKey = JSON.stringify(hasValidPair ? rawSupabaseAnonKey : "");
const commonBuildOptions = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  define: {
    __SCHOOLFLOW_ENV__: buildEnvironment,
    __SCHOOLFLOW_SUPABASE_URL__: buildSupabaseUrl,
    __SCHOOLFLOW_SUPABASE_ANON_KEY__: buildSupabaseAnonKey,
  }
};
await Promise.all([
  build({ ...commonBuildOptions, entryPoints: ["src/portal.js"], outfile: "dist/assets/portal.js" }),
  build({ ...commonBuildOptions, entryPoints: ["src/parent.js"], outfile: "dist/assets/parent.js" })
]);
for (const file of ["index.html", "portal.html", "parent.html"]) await cp(file, "dist/" + file);
await cp("src/schoolflow.css", "dist/assets/schoolflow.css");
