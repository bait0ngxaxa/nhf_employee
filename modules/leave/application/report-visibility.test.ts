import { describe, expect, it } from "vitest";

import { canViewLeaveReports } from "./report-visibility";

const NONE = { assigned: false, organization: false } as const;
const ASSIGNED = { assigned: true, organization: false } as const;
const ORGANIZATION = { assigned: true, organization: true } as const;

describe("Leave report tab visibility", () => {
    it.each([
        // [read, export, relationship, expected]
        [ORGANIZATION, NONE, false, true],
        [NONE, ORGANIZATION, false, true],
        [ORGANIZATION, ORGANIZATION, true, true],
        [ASSIGNED, NONE, true, true],
        [NONE, ASSIGNED, true, true],
        [ASSIGNED, ASSIGNED, false, false],
        [NONE, NONE, true, false],
        [NONE, NONE, false, false],
    ] as const)(
        "read=%o export=%o relationship=%s -> %s",
        (read, exportable, relationship, expected) => {
            expect(canViewLeaveReports(
                { canReadLeaveReports: read, canExportLeaveReports: exportable },
                relationship,
            )).toBe(expected);
        },
    );
});
