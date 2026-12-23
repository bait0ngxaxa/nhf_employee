import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

const MAX_TRANSACTION_RETRIES = 4;
const RETRY_BASE_DELAY_MS = 25;
const RETRY_MAX_DELAY_MS = 200;
const MYSQL_DEADLOCK_ERROR_CODE = "1213";

export function hasPrismaErrorCode(error: unknown, code: string): boolean {
    return (
        typeof error === "object"
        && error !== null
        && "code" in error
        && error.code === code
    );
}

export function isRetryableTransactionError(error: unknown): boolean {
    if (hasPrismaErrorCode(error, "P2034")) return true;

    // Prisma maps a deadlock to P2034 only in model queries. In a raw query, which every
    // row lock uses, it reports P2010 with the MySQL error code (1213) in meta.
    return (
        hasPrismaErrorCode(error, "P2010")
        && typeof error === "object"
        && error !== null
        && "meta" in error
        && hasPrismaErrorCode(error.meta, MYSQL_DEADLOCK_ERROR_CODE)
    );
}

function getRetryDelayMs(attempt: number): number {
    const exponentialDelayMs = Math.min(
        RETRY_MAX_DELAY_MS,
        RETRY_BASE_DELAY_MS * 2 ** attempt,
    );
    const jitterLimitMs = Math.floor(exponentialDelayMs * 0.2);
    const jitterMs = Math.round(Math.random() * jitterLimitMs);
    return Math.min(RETRY_MAX_DELAY_MS, exponentialDelayMs + jitterMs);
}

function waitForRetry(delayMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export interface SerializableTransactionOptions {
    maxWaitMs?: number;
    timeoutMs?: number;
}

async function runTransactionWithRetry<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    isolationLevel: Prisma.TransactionIsolationLevel,
    options: SerializableTransactionOptions = {},
): Promise<T> {
    for (let attempt = 0; attempt < MAX_TRANSACTION_RETRIES; attempt += 1) {
        try {
            return await prisma.$transaction(callback, {
                isolationLevel,
                ...(options.maxWaitMs === undefined
                    ? {}
                    : { maxWait: options.maxWaitMs }),
                ...(options.timeoutMs === undefined
                    ? {}
                    : { timeout: options.timeoutMs }),
            });
        } catch (error) {
            const isFinalAttempt = attempt === MAX_TRANSACTION_RETRIES - 1;
            if (!isRetryableTransactionError(error) || isFinalAttempt) {
                throw error;
            }

            await waitForRetry(getRetryDelayMs(attempt));
        }
    }

    throw new Error("Transaction retry limit was reached unexpectedly");
}

export async function runSerializableTransaction<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options: SerializableTransactionOptions = {},
): Promise<T> {
    return runTransactionWithRetry(
        callback,
        Prisma.TransactionIsolationLevel.Serializable,
        options,
    );
}

/**
 * Only for a transaction that takes an explicit row lock before the first read that
 * its invariant depends on. Without that lock, concurrent callers act on the same
 * state. Use `runSerializableTransaction` everywhere else.
 */
export async function runReadCommittedTransaction<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
    return runTransactionWithRetry(
        callback,
        Prisma.TransactionIsolationLevel.ReadCommitted,
    );
}
