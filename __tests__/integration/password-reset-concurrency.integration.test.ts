import bcrypt from "bcryptjs";
import crypto from "crypto";
import { type NextRequest } from "next/server";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { POST as resetPasswordRoute } from "@/app/api/auth/reset-password/route";
import { prisma } from "@/lib/db/prisma";
import { requestPasswordReset, resetPassword } from "@/modules/auth";

const TEST_EMAIL = "password-reset-concurrency@thainhf.org";
const UNKNOWN_EMAIL = "password-reset-unknown@thainhf.org";
const TEST_EMAILS = [TEST_EMAIL, UNKNOWN_EMAIL];
const INITIAL_PASSWORD = "InitialPass1";
const CONCURRENT_ROUNDS = 10;
const CONCURRENT_REQUESTS = 5;
const HOUR_MS = 60 * 60 * 1000;

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) throw new Error("ไม่พบ DATABASE_URL สำหรับ integration test");
    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(databaseName)) {
        throw new Error("ปฏิเสธการรัน: DATABASE_URL ไม่ใช่ฐาน integration test");
    }
}

function hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function buildRequest(token: string, password: string): NextRequest {
    return trustedNextRequest("http://localhost/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            token,
            password,
            confirmPassword: password,
        }),
    });
}

async function cleanFixtures(): Promise<void> {
    await prisma.auditLog.deleteMany({ where: { userEmail: { in: TEST_EMAILS } } });
    await prisma.passwordResetToken.deleteMany({ where: { email: { in: TEST_EMAILS } } });
    await prisma.user.deleteMany({ where: { email: { in: TEST_EMAILS } } });
}

async function createAccount(isActive = true): Promise<{ id: number }> {
    return prisma.user.create({
        data: {
            email: TEST_EMAIL,
            name: "Password Reset Request",
            password: await bcrypt.hash(INITIAL_PASSWORD, 4),
            isActive,
        },
        select: { id: true },
    });
}

async function requestLink(): Promise<string> {
    const result = await requestPasswordReset(TEST_EMAIL);
    if (!result.rawToken) throw new Error("Expected a password reset link");
    return result.rawToken;
}

async function findValidTokenHashes(): Promise<string[]> {
    const tokens = await prisma.passwordResetToken.findMany({
        where: { email: TEST_EMAIL, used: false, expiresAt: { gt: new Date() } },
        select: { token: true },
    });
    return tokens.map(({ token }) => token);
}

describe.sequential("password reset token concurrency with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(cleanFixtures);

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("allows exactly one concurrent request to consume the same token", async () => {
        const rawToken = "concurrent-reset-token";
        const firstPassword = "FirstWinner1";
        const secondPassword = "SecondWinner1";
        const initialPassword = await bcrypt.hash("InitialPass1", 4);
        const user = await prisma.user.create({
            data: {
                email: TEST_EMAIL,
                name: "Password Reset Concurrency",
                password: initialPassword,
            },
        });
        await prisma.passwordResetToken.create({
            data: {
                token: hashToken(rawToken),
                email: TEST_EMAIL,
                expiresAt: new Date(Date.now() + 60_000),
            },
        });

        const responses = await Promise.all([
            resetPasswordRoute(buildRequest(rawToken, firstPassword)),
            resetPasswordRoute(buildRequest(rawToken, secondPassword)),
        ]);
        const successfulIndexes = responses
            .map((response, index) => response.status === 200 ? index : -1)
            .filter((index) => index >= 0);

        expect(successfulIndexes).toHaveLength(1);
        expect(responses.filter((response) => response.status === 400)).toHaveLength(1);

        const updatedUser = await prisma.user.findUniqueOrThrow({
            where: { id: user.id },
            select: { password: true, tokenVersion: true },
        });
        const winnerPassword = successfulIndexes[0] === 0
            ? firstPassword
            : secondPassword;
        const loserPassword = successfulIndexes[0] === 0
            ? secondPassword
            : firstPassword;

        await expect(bcrypt.compare(winnerPassword, updatedUser.password)).resolves.toBe(true);
        await expect(bcrypt.compare(loserPassword, updatedUser.password)).resolves.toBe(false);
        expect(updatedUser.tokenVersion).toBe(2);
    });

    it("accepts three requests in a row and keeps the third link after refusing the fourth", async () => {
        await createAccount();

        const results = [];
        for (let request = 0; request < 4; request += 1) {
            results.push(await requestPasswordReset(TEST_EMAIL));
        }

        expect(results.map(({ rateLimited }) => rateLimited))
            .toEqual([false, false, false, true]);
        expect(results[3]).toEqual({ rateLimited: true });
        const thirdLink = results[2]?.rawToken;
        if (!thirdLink) throw new Error("Expected the third request to issue a link");
        await expect(findValidTokenHashes()).resolves.toEqual([hashToken(thirdLink)]);
        await expect(resetPassword(thirdLink, "ThirdLink1"))
            .resolves.toMatchObject({ status: "success" });
    });

    it("leaves exactly one valid link when one person sends several requests at once", async () => {
        await createAccount();

        for (let round = 0; round < CONCURRENT_ROUNDS; round += 1) {
            await prisma.passwordResetToken.deleteMany({ where: { email: TEST_EMAIL } });

            const results = await Promise.all(
                Array.from({ length: CONCURRENT_REQUESTS }, () => requestPasswordReset(TEST_EMAIL)),
            );

            const issuedHashes = results.flatMap(({ rawToken }) =>
                rawToken ? [hashToken(rawToken)] : []);
            const validHashes = await findValidTokenHashes();
            expect(validHashes, `round ${round + 1}`).toHaveLength(1);
            expect(issuedHashes).toContain(validHashes[0]);
            expect(issuedHashes).toHaveLength(3);
            expect(results.filter(({ rateLimited }) => rateLimited)).toHaveLength(2);
        }
    });

    it("answers expired for an old link after a newer request and keeps the password", async () => {
        const user = await createAccount();
        const oldLink = await requestLink();
        const newLink = await requestLink();

        await expect(resetPassword(oldLink, "OldLinkPass1")).resolves.toEqual({ status: "expired" });

        const unchanged = await prisma.user.findUniqueOrThrow({
            where: { id: user.id },
            select: { password: true, tokenVersion: true },
        });
        await expect(bcrypt.compare(INITIAL_PASSWORD, unchanged.password)).resolves.toBe(true);
        expect(unchanged.tokenVersion).toBe(1);
        await expect(findValidTokenHashes()).resolves.toEqual([hashToken(newLink)]);
    });

    it("ignores tokens older than an hour and deletes only the unused ones", async () => {
        await createAccount();
        const createdAt = new Date(Date.now() - HOUR_MS - 60_000);
        const expiresAt = new Date(createdAt.getTime() + HOUR_MS);
        await prisma.passwordResetToken.createMany({
            data: [
                { token: hashToken("old-unused-1"), used: false },
                { token: hashToken("old-unused-2"), used: false },
                { token: hashToken("old-used"), used: true },
            ].map((token) => ({ ...token, email: TEST_EMAIL, createdAt, expiresAt })),
        });

        const link = await requestLink();

        const remaining = await prisma.passwordResetToken.findMany({
            where: { email: TEST_EMAIL },
            select: { token: true },
        });
        expect(remaining.map(({ token }) => token).sort())
            .toEqual([hashToken("old-used"), hashToken(link)].sort());
    });

    it("creates no token for an inactive account or an unknown email", async () => {
        await createAccount(false);

        await expect(requestPasswordReset(TEST_EMAIL)).resolves.toEqual({ rateLimited: false });
        await expect(requestPasswordReset(UNKNOWN_EMAIL)).resolves.toEqual({ rateLimited: false });

        await expect(prisma.passwordResetToken.count({
            where: { email: { in: TEST_EMAILS } },
        })).resolves.toBe(0);
    });
});
