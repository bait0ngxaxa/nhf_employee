import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { lockUserRows } from "@/lib/db/row-locks";
import { runSerializableTransaction } from "@/lib/db/transaction";

const EMAIL_PREFIX = "transaction-retry-integration-";

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) {
        throw new Error("ไม่พบ DATABASE_URL สำหรับ integration test");
    }

    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (
        url.protocol !== "mysql:"
        || !/(?:_integration|_test)$/.test(databaseName)
    ) {
        throw new Error(
            "ปฏิเสธการรัน: DATABASE_URL ไม่ใช่ฐาน integration test",
        );
    }
}

async function cleanFixtures(): Promise<void> {
    await prisma.user.deleteMany({
        where: { email: { startsWith: EMAIL_PREFIX } },
    });
}

function createUser(suffix: string): Promise<{ id: number }> {
    return prisma.user.create({
        data: {
            email: `${EMAIL_PREFIX}${suffix}@thainhf.org`,
            name: `Transaction Retry ${suffix}`,
            password: "integration-test-password",
        },
        select: { id: true },
    });
}

describe.sequential("runSerializableTransaction with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(cleanFixtures);

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("retries the transaction that loses a deadlock on a raw row lock", async () => {
        const first = await createUser("first");
        const second = await createUser("second");
        const errors: unknown[] = [];
        let attempts = 0;
        let arrivals = 0;
        let openBarrier: (() => void) | undefined;
        // Once open it stays open, so the retry does not wait for a partner.
        const barrier = new Promise<void>((resolve) => { openBarrier = resolve; });

        const lockInOrder = async (
            tx: Prisma.TransactionClient,
            heldId: number,
            wantedId: number,
        ): Promise<void> => {
            attempts += 1;
            try {
                await lockUserRows(tx, [heldId]);
                arrivals += 1;
                if (arrivals === 2) openBarrier?.();
                await barrier;
                await lockUserRows(tx, [wantedId]);
            } catch (error) {
                errors.push(error);
                throw error;
            }
        };

        const results = await Promise.allSettled([
            runSerializableTransaction((tx) => lockInOrder(tx, first.id, second.id)),
            runSerializableTransaction((tx) => lockInOrder(tx, second.id, first.id)),
        ]);

        // Pins how the Prisma engine reports a deadlock in a raw query.
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatchObject({ code: "P2010", meta: { code: "1213" } });
        expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
        expect(attempts).toBe(3);
    });
});
