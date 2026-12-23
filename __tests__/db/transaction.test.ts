import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
    isRetryableTransactionError,
    runReadCommittedTransaction,
    runSerializableTransaction,
} from "@/lib/db/transaction";

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        $transaction: vi.fn(),
    },
}));

describe("shared transaction helpers", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(Math, "random").mockReturnValue(0.5);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("retries a P2034 conflict and resolves on the next attempt", async () => {
        vi.useFakeTimers();
        const conflict = { code: "P2034" };
        vi.mocked(prisma.$transaction)
            .mockRejectedValueOnce(conflict)
            .mockResolvedValueOnce("done" as never);

        const resultPromise = runSerializableTransaction(async () => "done");
        await vi.advanceTimersByTimeAsync(25);

        await expect(resultPromise).resolves.toBe("done");
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    });

    it("retries a raw query deadlock and resolves on the next attempt", async () => {
        vi.useFakeTimers();
        vi.mocked(prisma.$transaction)
            .mockRejectedValueOnce({ code: "P2010", meta: { code: "1213" } })
            .mockResolvedValueOnce("done" as never);

        const resultPromise = runSerializableTransaction(async () => "done");
        await vi.advanceTimersByTimeAsync(25);

        await expect(resultPromise).resolves.toBe("done");
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    });

    async function collectRetryDelays(): Promise<number[]> {
        vi.useFakeTimers();
        const delays: number[] = [];
        const originalSetTimeout = globalThis.setTimeout;
        vi.spyOn(globalThis, "setTimeout").mockImplementation((handler, timeout) => {
            delays.push(Number(timeout));
            return originalSetTimeout(handler, timeout);
        });
        vi.mocked(prisma.$transaction).mockRejectedValue({ code: "P2034" });

        const resultPromise = runSerializableTransaction(async () => "done");
        const resultExpectation = expect(resultPromise).rejects.toMatchObject({
            code: "P2034",
        });
        await vi.advanceTimersByTimeAsync(2_000);

        await resultExpectation;
        expect(prisma.$transaction).toHaveBeenCalledTimes(8);
        return delays;
    }

    it("uses bounded exponential retry delays with full jitter", async () => {
        expect(await collectRetryDelays()).toEqual([25, 50, 100, 200, 200, 200, 200]);
    });

    it.each([
        ["no delay at the lowest random value", 0, [0, 0, 0, 0, 0, 0, 0]],
        ["at most 400 ms at the highest", 1 - Number.EPSILON, [50, 100, 200, 400, 400, 400, 400]],
    ])("keeps the retry delay within its bounds: %s", async (_label, random, expected) => {
        vi.mocked(Math.random).mockReturnValue(random);

        expect(await collectRetryDelays()).toEqual(expected);
    });

    it.each([
        ["P2034 object", { code: "P2034" }, true],
        ["different Prisma code", { code: "P2002" }, false],
        ["business conflict", { statusCode: 409 }, false],
        ["ordinary error", new Error("database unavailable"), false],
        ["raw deadlock", { code: "P2010", meta: { code: "1213" } }, true],
        ["raw lock wait timeout", { code: "P2010", meta: { code: "1205" } }, false],
        ["raw syntax error", { code: "P2010", meta: { code: "1064" } }, false],
        ["raw error without meta", { code: "P2010" }, false],
        ["raw error with null meta", { code: "P2010", meta: null }, false],
        ["1213 under another Prisma code", { code: "P2002", meta: { code: "1213" } }, false],
    ])(
        "classifies retryable transaction errors: %s",
        (_label, error, expected) => {
            expect(isRetryableTransactionError(error)).toBe(expected);
        },
    );

    it.each([
        ["400", { statusCode: 400 }],
        ["403", { statusCode: 403 }],
        ["404", { statusCode: 404 }],
        ["409", { statusCode: 409 }],
        ["non-P2034", new Error("database unavailable")],
    ])("does not retry a business or unrelated %s error", async (_label, error) => {
        vi.mocked(prisma.$transaction).mockRejectedValue(error);

        await expect(runSerializableTransaction(async () => "done")).rejects.toBe(error);
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it("throws the final P2034 error after the retry limit", async () => {
        vi.useFakeTimers();
        const conflicts = Array.from({ length: 8 }, (_, index) => ({
            code: "P2034",
            attempt: index + 1,
        }));
        for (const conflict of conflicts) {
            vi.mocked(prisma.$transaction).mockRejectedValueOnce(conflict);
        }

        const resultPromise = runSerializableTransaction(async () => "done");
        const resultExpectation = expect(resultPromise).rejects.toBe(conflicts[7]);
        await vi.advanceTimersByTimeAsync(1_000);

        await resultExpectation;
        expect(prisma.$transaction).toHaveBeenCalledTimes(8);
    });

    it("throws the final raw deadlock unchanged after the retry limit", async () => {
        vi.useFakeTimers();
        const deadlocks = Array.from({ length: 8 }, (_, index) => ({
            code: "P2010",
            meta: { code: "1213" },
            attempt: index + 1,
        }));
        for (const deadlock of deadlocks) {
            vi.mocked(prisma.$transaction).mockRejectedValueOnce(deadlock);
        }

        const resultPromise = runSerializableTransaction(async () => "done");
        const resultExpectation = expect(resultPromise).rejects.toBe(deadlocks[7]);
        await vi.advanceTimersByTimeAsync(1_000);

        await resultExpectation;
        expect(prisma.$transaction).toHaveBeenCalledTimes(8);
    });

    it("runs each helper at its own isolation level", async () => {
        vi.mocked(prisma.$transaction).mockResolvedValue("done" as never);

        await runSerializableTransaction(async () => "done");
        await runReadCommittedTransaction(async () => "done");

        expect(vi.mocked(prisma.$transaction).mock.calls.map(([, options]) => options)).toEqual([
            { isolationLevel: "Serializable" },
            { isolationLevel: "ReadCommitted" },
        ]);
    });

    it.each([
        ["P2034", { code: "P2034" }],
        ["raw query deadlock", { code: "P2010", meta: { code: "1213" } }],
    ])("retries a %s at READ COMMITTED and stops after eight attempts", async (_label, deadlock) => {
        vi.useFakeTimers();
        vi.mocked(prisma.$transaction)
            .mockRejectedValueOnce(deadlock)
            .mockResolvedValueOnce("done" as never);

        const recovered = runReadCommittedTransaction(async () => "done");
        await vi.advanceTimersByTimeAsync(1_000);
        await expect(recovered).resolves.toBe("done");
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);

        vi.mocked(prisma.$transaction).mockReset().mockRejectedValue(deadlock);
        const exhausted = expect(runReadCommittedTransaction(async () => "done"))
            .rejects.toBe(deadlock);
        await vi.advanceTimersByTimeAsync(1_000);
        await exhausted;
        expect(prisma.$transaction).toHaveBeenCalledTimes(8);
    });
});
