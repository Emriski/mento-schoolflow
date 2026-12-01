import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets", { recursive: true });
const buildEnvironment = JSON.stringify(process.env.VERCEL_ENV || "development");
const commonBuildOptions = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  define: { __SCHOOLFLOW_ENV__: buildEnvironment }
};
await Promise.all([
  build({ ...commonBuildOptions, entryPoints: ["src/portal.js"], outfile: "dist/assets/portal.js" }),
  build({ ...commonBuildOptions, entryPoints: ["src/parent.js"], outfile: "dist/assets/parent.js" })
]);
for (const file of ["index.html", "portal.html", "parent.html"]) await cp(file, "dist/" + file);
await cp("src/schoolflow.css", "dist/assets/schoolflow.css");
