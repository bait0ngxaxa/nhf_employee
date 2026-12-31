import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { countUnassignedEmployees, createBalancePopulationWhere, type LeaveReportScope } from "./report-scope";

const scope = (view: LeaveReportScope["view"], departmentId?: number): LeaveReportScope => ({
    view,
    actorEmployeeId: 9,
    filters: { view, year: 2031, fromMonth: 1, toMonth: 12, ...(departmentId === undefined ? {} : { departmentId }) },
});
const active = { status: "ACTIVE", deletedAt: null };

describe("leave report employee population", () => {
    it.each([
        ["organization", undefined, { ...active, managerId: { not: null } }],
        ["organization", 3, { ...active, departmentId: 3, managerId: { not: null } }],
        ["assigned", undefined, { ...active, managerId: 9 }],
        // The query schema refuses a department for this view; the scope ignores it as well.
        ["assigned", 3, { ...active, managerId: 9 }],
    ] as const)("filters %s with department %s", (view, departmentId, where) => {
        expect(createBalancePopulationWhere(scope(view, departmentId))).toEqual(where);
    });

    it.each([
        ["organization", undefined, { ...active, managerId: null }],
        ["organization", 3, { ...active, departmentId: 3, managerId: null }],
    ] as const)("counts who is left out of %s with department %s", async (view, departmentId, where) => {
        const count = vi.fn().mockResolvedValue(2);
        const tx = { employee: { count } } as unknown as Prisma.TransactionClient;
        await expect(countUnassignedEmployees(tx, scope(view, departmentId))).resolves.toBe(2);
        expect(count).toHaveBeenCalledExactlyOnceWith({ where });
    });

    it("counts nobody for the assigned view", async () => {
        const count = vi.fn();
        const tx = { employee: { count } } as unknown as Prisma.TransactionClient;
        await expect(countUnassignedEmployees(tx, scope("assigned"))).resolves.toBeNull();
        expect(count).not.toHaveBeenCalled();
    });
});
