/** The sign-in or the permission refused the request before the server looked at its idempotency key. */
export function isSubmissionAccessDenied(status: number | undefined): boolean {
    return status === 401 || status === 403;
}

/**
 * The server gives these answers before it looks at the idempotency key. On a first
 * attempt nothing was saved. On a retry they say nothing about the first attempt,
 * which then stays unconfirmed with the same key and the same content.
 */
export function isAnsweredBeforeIdempotencyKey(status: number | undefined): boolean {
    return status === 429 || isSubmissionAccessDenied(status);
}
