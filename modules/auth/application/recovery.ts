import crypto from "crypto";
import bcrypt from "bcryptjs";

import { runSerializableTransaction } from "@/lib/db/transaction";
import { lockUserRows } from "@/lib/db/row-locks";
import {
    findAccountForRecovery,
    findAccountForRecoveryInTransaction,
    findAccountForReset,
    updatePasswordAndIncrementTokenVersion,
} from "../infrastructure/persistence/account-repository";
import {
    claimPasswordResetToken,
    countRecentPasswordResetRequests,
    createPasswordResetToken,
    deleteUnusedPasswordResetTokensBefore,
    expireUnusedPasswordResetTokens,
    findPasswordResetToken,
} from "../infrastructure/persistence/password-reset-repository";
import { revokeAllRefreshTokensForUserInTransaction } from "../infrastructure/persistence/refresh-token-repository";
import type { PasswordResetRequestResult, ResetPasswordResult } from "./types";

const MAX_REQUESTS_PER_HOUR = 3;
const REQUEST_WINDOW_MS = 60 * 60 * 1000;
const TOKEN_EXPIRY_MS = 60 * 60 * 1000;
const BCRYPT_SALT_ROUNDS = 12;

function hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
}

export async function requestPasswordReset(
    email: string,
): Promise<PasswordResetRequestResult> {
    const account = await findAccountForRecovery(email);
    if (!account || !account.isActive) return { rateLimited: false };

    const rawToken = crypto.randomBytes(32).toString("hex");
    return runSerializableTransaction(async (tx) => {
        await lockUserRows(tx, [account.id]);
        const user = await findAccountForRecoveryInTransaction(tx, account.id);
        if (!user || !user.isActive || user.email !== account.email) {
            return { rateLimited: false };
        }

        const now = new Date();
        const windowStart = new Date(now.getTime() - REQUEST_WINDOW_MS);
        const recentRequests = await countRecentPasswordResetRequests(tx, email, windowStart);
        if (recentRequests >= MAX_REQUESTS_PER_HOUR) return { rateLimited: true };

        // Expire the older links instead of deleting them: the limit counts these rows.
        await expireUnusedPasswordResetTokens(tx, email, now);
        await deleteUnusedPasswordResetTokensBefore(tx, email, windowStart);
        await createPasswordResetToken(tx, {
            token: hashToken(rawToken),
            email,
            createdAt: now,
            expiresAt: new Date(now.getTime() + TOKEN_EXPIRY_MS),
        });

        return {
            rateLimited: false,
            rawToken,
            user: {
                email: user.email,
                name: user.name,
            },
        };
    });
}

export async function resetPassword(
    token: string,
    password: string,
): Promise<ResetPasswordResult> {
    const resetToken = await findPasswordResetToken(hashToken(token));
    if (!resetToken) return { status: "invalid" };
    if (resetToken.used) return { status: "used" };
    if (resetToken.expiresAt <= new Date()) return { status: "expired" };

    const user = await findAccountForReset(resetToken.email);
    if (!user) return { status: "userNotFound" };

    const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const didClaim = await runSerializableTransaction(async (tx) => {
        await lockUserRows(tx, [user.id]);
        const claimedAt = new Date();
        const claimed = await claimPasswordResetToken(tx, resetToken.id, claimedAt);
        if (!claimed) return false;

        await updatePasswordAndIncrementTokenVersion(tx, user.id, hashedPassword);
        await revokeAllRefreshTokensForUserInTransaction(tx, user.id, claimedAt);
        return true;
    });

    return didClaim
        ? { status: "success", userId: user.id, email: user.email }
        : { status: "used" };
}
