import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PRESENTATION_ROOT = fileURLToPath(new URL(".", import.meta.url));
const STYLE_MAPS = ["IT_TICKET_STATUS_STYLES", "IT_TICKET_PRIORITY_STYLES"] as const;
// The maps are defined in ticket-presentation.ts and rendered only through the
// shared chips, so chip markup cannot be duplicated again with drifting classes.
const ALLOWED_OWNERS = new Set([
    "ITTicketBadges.tsx",
    "dashboard/ticket-presentation.ts",
]);

function listSourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return listSourceFiles(path);
        if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
        return [path];
    });
}

describe("IT ticket chip style ownership", () => {
    it("references the status and priority style maps only from the shared chips", () => {
        const offenders = listSourceFiles(PRESENTATION_ROOT)
            .map((path) => relative(PRESENTATION_ROOT, path).split(sep).join("/"))
            .filter((path) => !ALLOWED_OWNERS.has(path))
            .filter((path) => {
                const source = readFileSync(join(PRESENTATION_ROOT, path), "utf8");
                return STYLE_MAPS.some((name) => source.includes(name));
            });

        expect(offenders).toEqual([]);
    });
});
