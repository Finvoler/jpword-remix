import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
// The workbench loads the upstream LAME script as a separate, replaceable browser asset.
await copyFile(require.resolve("lamejs/lame.min.js"), path.join(root, "workbench/web/lame.min.js"));
await build({
  absWorkingDir: root,
  entryPoints: ["workbench/notation-entry.ts"],
  bundle: true,
  format: "esm",
  minify: true,
  outfile: "workbench/web/notation.js",
  plugins: [{
    name: "standalone-lame",
    setup(plugin) {
      plugin.onResolve({ filter: /^\.\/lamejs-shim$/ }, () => ({path: "lamejs", namespace: "workbench"}));
      plugin.onLoad({ filter: /.*/, namespace: "workbench" }, () => ({
        contents: "export const Mp3Encoder = globalThis.lamejs.Mp3Encoder;",
      }));
    },
  }],
});
