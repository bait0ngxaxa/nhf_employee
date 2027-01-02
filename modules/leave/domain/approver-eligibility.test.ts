import { describe, expect, it } from "vitest";

import {
    isActiveLeaveApprover,
    isUsableLeaveApprover,
    isUsableLeaveEmail,
    resolveLeaveSubmissionState,
} from "./approver-eligibility";

const ACTIVE_APPROVER = {
    id: 20,
    status: "ACTIVE",
    deletedAt: null,
    user: {
        id: 200,
        email: "manager@thainhf.org",
        isActive: true,
        deletedAt: null,
    },
};

describe("leave approver eligibility", () => {
    it("requires an active employee, active user, and usable email", () => {
        expect(isActiveLeaveApprover(ACTIVE_APPROVER)).toBe(true);
        expect(isActiveLeaveApprover({
            ...ACTIVE_APPROVER,
            user: { ...ACTIVE_APPROVER.user, email: "manager@temp.local" },
        })).toBe(false);
        expect(isActiveLeaveApprover({
            ...ACTIVE_APPROVER,
            user: { ...ACTIVE_APPROVER.user, isActive: false },
        })).toBe(false);
        expect(isActiveLeaveApprover({ ...ACTIVE_APPROVER, deletedAt: new Date() })).toBe(false);
        expect(isActiveLeaveApprover({ ...ACTIVE_APPROVER, user: null })).toBe(false);
    });

    it.each([
        "",
        "invalid-email",
        "manager@temp.local",
        " manager@temp.local ",
    ])("rejects unusable email %s", (email) => {
        expect(isUsableLeaveEmail(email)).toBe(false);
    });

    it.each([
        ["a valid approver", ACTIVE_APPROVER, true],
        ["no approver", null, false],
        ["an inactive employee", { ...ACTIVE_APPROVER, status: "INACTIVE" }, false],
        ["a deleted employee", { ...ACTIVE_APPROVER, deletedAt: new Date() }, false],
        ["no account", { ...ACTIVE_APPROVER, user: null }, false],
        ["an inactive account", { ...ACTIVE_APPROVER, user: { ...ACTIVE_APPROVER.user, isActive: false } }, false],
        ["a deleted account", { ...ACTIVE_APPROVER, user: { ...ACTIVE_APPROVER.user, deletedAt: new Date() } }, false],
        ["an unusable email", { ...ACTIVE_APPROVER, user: { ...ACTIVE_APPROVER.user, email: "manager@temp.local" } }, false],
        ["the employee as their own approver", { ...ACTIVE_APPROVER, id: 10 }, false],
    ])("decides whether an employee can submit with %s", (_case, approver, usable) => {
        expect(isUsableLeaveApprover(10, approver)).toBe(usable);
    });

    it.each([
        [true, false, "READY"],
        [true, true, "READY"],
        [false, true, "APPROVER_ONLY"],
        [false, false, "NO_APPROVER"],
    ] as const)("usable approver %s and is an approver %s gives %s", (hasUsableApprover, isApprover, state) => {
        expect(resolveLeaveSubmissionState({ hasUsableApprover, isApprover })).toBe(state);
    });
});
