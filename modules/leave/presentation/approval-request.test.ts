import { describe, expect, it } from "vitest";

import { getApprovalReason } from "./approval-request";

describe("getApprovalReason", () => {
    const request = { reason: "พักผ่อน", cancellationReason: "เลื่อนการเดินทาง", notTakenReason: "มาทำงานตามปกติ" };

    it.each([
        ["LEAVE", request, "พักผ่อน"],
        ["CANCELLATION", request, "เหตุผลที่ขอยกเลิก: เลื่อนการเดินทาง"],
        ["CANCELLATION", { ...request, cancellationReason: null }, "ไม่ได้ระบุเหตุผลที่ขอยกเลิก"],
        ["NOT_TAKEN", request, "มาทำงานตามปกติ"],
    ] as const)("gives the reason of the %s that waits", (kind, input, expected) => {
        expect(getApprovalReason(kind, input)).toBe(expected);
    });
});
