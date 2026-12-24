import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

export type PasswordResetRecord = Prisma.PasswordResetTokenGetPayload<{
    select: {
        id: true;
        email: true;
        expiresAt: true;
        used: true;
    };
}>;

export async function countRecentPasswordResetRequests(
    tx: Prisma.TransactionClient,
    email: string,
    since: Date,
): Promise<number> {
    return tx.passwordResetToken.count({
        where: {
            email,
            createdAt: { gte: since },
        },
    });
}

export async function expireUnusedPasswordResetTokens(
    tx: Prisma.TransactionClient,
    email: string,
    expiredAt: Date,
): Promise<void> {
    await tx.passwordResetToken.updateMany({
        where: { email, used: false, expiresAt: { gt: expiredAt } },
        data: { expiresAt: expiredAt },
    });
}

export async function deleteUnusedPasswordResetTokensBefore(
    tx: Prisma.TransactionClient,
    email: string,
    createdBefore: Date,
): Promise<void> {
    await tx.passwordResetToken.deleteMany({
        where: { email, used: false, createdAt: { lt: createdBefore } },
    });
}

export async function createPasswordResetToken(
    tx: Prisma.TransactionClient,
    input: {
        token: string;
        email: string;
        createdAt: Date;
        expiresAt: Date;
    },
): Promise<void> {
    await tx.passwordResetToken.create({ data: input });
}

export async function findPasswordResetToken(
    token: string,
): Promise<PasswordResetRecord | null> {
    return prisma.passwordResetToken.findUnique({
        where: { token },
        select: {
            id: true,
            email: true,
            expiresAt: true,
            used: true,
        },
    });
}

export async function claimPasswordResetToken(
    tx: Prisma.TransactionClient,
    tokenId: number,
    claimedAt: Date,
): Promise<boolean> {
    const claim = await tx.passwordResetToken.updateMany({
        where: {
            id: tokenId,
            used: false,
            expiresAt: { gt: claimedAt },
        },
        data: { used: true },
    });

    return claim.count === 1;
}
