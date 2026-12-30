import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { version } from "pdfjs-dist/package.json";
import { expect, it } from "vitest";

it("copies the worker and decoder assets under the installed PDF.js version", () => {
    const cwd = mkdtempSync(join(tmpdir(), "pdf-assets-"));
    try {
        symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "junction");
        execFileSync(process.execPath, [resolve("scripts/copy-pdfjs.mjs")], { cwd });
        for (const asset of ["pdf.worker.min.mjs", "wasm", "cmaps", "standard_fonts", "iccs"]) {
            expect(existsSync(join(cwd, "public/pdfjs", version, asset))).toBe(true);
        }
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
