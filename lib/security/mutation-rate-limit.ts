import { type NextRequest, NextResponse } from "next/server";

import { getTrustedClientIp } from "@/lib/network/trusted-client-ip";

interface RateLimitEntry {
    count: number;
    expiresAt: number;
}

interface MutationRateLimitPolicy {
    windowMs: number;
    maxRequests: number;
}

export type PreAuthRateLimitScope =
    | "announcement-update"
    | "auth-login"
    | "auth-refresh"
    | "leave-request-create"
    | "leave-cancel"
    | "leave-decision"
    | "leave-not-taken"
    | "leave-special-reason"
    | "leave-carry-credit"
    | "stock-adjust"
    | "stock-request-cancel"
    | "stock-request-create"
    | "stock-request-issue"
    | "routine-task-create"
    | "routine-task-update"
    | "routine-task-delete"
    | "routine-occurrence-admin"
    | "it-ticket-create"
    | "email-request-create"
    | "email-request-access-update"
    | "it-ticket-comment-attachment"
    | "stock-image-upload"
    | "line-liff-session";

export type AuthenticatedMutationRateLimitScope = Exclude<
    PreAuthRateLimitScope,
    "auth-login" | "auth-refresh" | "line-liff-session"
>;

export const PRE_AUTH_IP_RATE_LIMIT_POLICIES = {
    "announcement-update": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "auth-login": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "auth-refresh": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "leave-request-create": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "leave-cancel": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "leave-decision": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "leave-not-taken": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "leave-special-reason": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "leave-carry-credit": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "stock-adjust": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "stock-request-cancel": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "stock-request-create": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "stock-request-issue": { windowMs: 15 * 60 * 1000, maxRequests: 300 },
    "routine-task-create": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "routine-task-update": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "routine-task-delete": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "routine-occurrence-admin": { windowMs: 15 * 60 * 1000, maxRequests: 180 },
    "it-ticket-create": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "email-request-create": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "email-request-access-update": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    "it-ticket-comment-attachment": { windowMs: 15 * 60 * 1000, maxRequests: 60 },
    "stock-image-upload": { windowMs: 15 * 60 * 1000, maxRequests: 120 },
    // Higher than auth-refresh on purpose: every opening of a LIFF page calls
    // this once, and everyone on the office network shares one IP.
    "line-liff-session": { windowMs: 15 * 60 * 1000, maxRequests: 600 },
} as const satisfies Record<PreAuthRateLimitScope, MutationRateLimitPolicy>;

export const AUTHENTICATED_MUTATION_RATE_LIMIT_POLICIES = {
    "announcement-update": { windowMs: 60 * 1000, maxRequests: 20 },
    "leave-request-create": { windowMs: 60 * 1000, maxRequests: 10 },
    "leave-cancel": { windowMs: 60 * 1000, maxRequests: 20 },
    "leave-decision": { windowMs: 60 * 1000, maxRequests: 20 },
    "leave-not-taken": { windowMs: 60 * 1000, maxRequests: 20 },
    "leave-special-reason": { windowMs: 60 * 1000, maxRequests: 20 },
    "leave-carry-credit": { windowMs: 60 * 1000, maxRequests: 20 },
    "stock-adjust": { windowMs: 60 * 1000, maxRequests: 30 },
    "stock-request-cancel": { windowMs: 60 * 1000, maxRequests: 20 },
    "stock-request-create": { windowMs: 60 * 1000, maxRequests: 10 },
    "stock-request-issue": { windowMs: 60 * 1000, maxRequests: 30 },
    "routine-task-create": { windowMs: 60 * 1000, maxRequests: 20 },
    "routine-task-update": { windowMs: 60 * 1000, maxRequests: 40 },
    "routine-task-delete": { windowMs: 60 * 1000, maxRequests: 20 },
    "routine-occurrence-admin": { windowMs: 60 * 1000, maxRequests: 60 },
    "it-ticket-create": { windowMs: 60 * 1000, maxRequests: 10 },
    "email-request-create": { windowMs: 60 * 1000, maxRequests: 10 },
    "email-request-access-update": { windowMs: 60 * 1000, maxRequests: 40 },
    "it-ticket-comment-attachment": { windowMs: 60 * 1000, maxRequests: 10 },
    "stock-image-upload": { windowMs: 60 * 1000, maxRequests: 20 },
} as const satisfies Record<
    AuthenticatedMutationRateLimitScope,
    MutationRateLimitPolicy
>;

// This shared limiter is process-local; scopes use the same in-memory store.
const rateLimitEntries = new Map<string, RateLimitEntry>();
const UNKNOWN_CLIENT = "unknown";
const CLEANUP_INTERVAL_MS = 60 * 1000;
export const MAX_MUTATION_RATE_LIMIT_ENTRIES = 50_000;
let lastCleanupAt = 0;

function buildPreAuthIpKey(
    request: NextRequest,
    scope: PreAuthRateLimitScope,
): string {
    const clientIp = getTrustedClientIp(request.headers) ?? UNKNOWN_CLIENT;
    return `pre-auth:${scope}:ip:${clientIp}`;
}

function buildAuthenticatedPrincipalKey(
    scope: AuthenticatedMutationRateLimitScope,
    userId: string | number,
): string {
    return `${scope}:user:${String(userId)}`;
}

function consume(
    key: string,
    policy: MutationRateLimitPolicy,
    now: number,
): { limited: boolean; retryAfterSeconds: number } {
    if (
        now - lastCleanupAt >= CLEANUP_INTERVAL_MS ||
        rateLimitEntries.size >= MAX_MUTATION_RATE_LIMIT_ENTRIES
    ) {
        for (const [entryKey, entry] of rateLimitEntries.entries()) {
            if (entry.expiresAt <= now) {
                rateLimitEntries.delete(entryKey);
            }
        }
        lastCleanupAt = now;
    }

    const current = rateLimitEntries.get(key);
    if (!current || current.expiresAt <= now) {
        if (rateLimitEntries.size >= MAX_MUTATION_RATE_LIMIT_ENTRIES) {
            return {
                limited: true,
                retryAfterSeconds: Math.ceil(policy.windowMs / 1000),
            };
        }
        rateLimitEntries.set(key, {
            count: 1,
            expiresAt: now + policy.windowMs,
        });
        return { limited: false, retryAfterSeconds: 0 };
    }

    if (current.count >= policy.maxRequests) {
        return {
            limited: true,
            retryAfterSeconds: Math.max(
                1,
                Math.ceil((current.expiresAt - now) / 1000),
            ),
        };
    }

    rateLimitEntries.set(key, {
        count: current.count + 1,
        expiresAt: current.expiresAt,
    });
    return { limited: false, retryAfterSeconds: 0 };
}

function createRateLimitResponse(
    policy: MutationRateLimitPolicy,
    retryAfterSeconds: number,
): NextResponse {
    return NextResponse.json(
        { error: "มีคำขอมากเกินไป กรุณาลองใหม่ภายหลัง" },
        {
            status: 429,
            headers: {
                "Cache-Control": "no-store",
                "Retry-After": String(retryAfterSeconds),
                "X-RateLimit-Limit": String(policy.maxRequests),
                "X-RateLimit-Remaining": "0",
            },
        },
    );
}

export function enforcePreAuthIpRateLimit(
    request: NextRequest,
    scope: PreAuthRateLimitScope,
): NextResponse | null {
    const policy = PRE_AUTH_IP_RATE_LIMIT_POLICIES[scope];
    const result = consume(
        buildPreAuthIpKey(request, scope),
        policy,
        Date.now(),
    );
    if (!result.limited) {
        return null;
    }

    return createRateLimitResponse(policy, result.retryAfterSeconds);
}

export function enforceAuthenticatedMutationRateLimit(
    scope: AuthenticatedMutationRateLimitScope,
    userId: string | number,
): NextResponse | null {
    const policy = AUTHENTICATED_MUTATION_RATE_LIMIT_POLICIES[scope];
    const result = consume(
        buildAuthenticatedPrincipalKey(scope, userId),
        policy,
        Date.now(),
    );
    if (!result.limited) {
        return null;
    }

    return createRateLimitResponse(policy, result.retryAfterSeconds);
}

export function resetMutationRateLimit(): void {
    rateLimitEntries.clear();
    lastCleanupAt = 0;
}
