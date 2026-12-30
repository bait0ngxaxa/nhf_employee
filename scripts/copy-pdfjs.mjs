import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const source = "node_modules/pdfjs-dist";
const target = join("public/pdfjs", require("pdfjs-dist/package.json").version);
mkdirSync(target, { recursive: true });
for (const directory of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
    cpSync(join(source, directory), join(target, directory), { recursive: true });
}
cpSync(join(source, "legacy/build/pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"));
