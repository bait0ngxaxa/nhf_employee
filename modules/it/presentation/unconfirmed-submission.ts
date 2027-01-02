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

/**
 * Tells whether a failed attempt may still have been saved. Every other answer
 * means that nothing was saved, so the form can unlock.
 */
export function isSubmissionUnconfirmed({ status, refused = false, retry }: {
    /** `undefined` when no answer arrived or a success answer could not be read. */
    readonly status: number | undefined;
    /** The server proved that the whole command was rolled back. */
    readonly refused?: boolean;
    /** The attempt was already unconfirmed before this answer. */
    readonly retry: boolean;
}): boolean {
    if (status === undefined || status >= 500) return true;
    if (status === 409) return !refused;
    return retry && isAnsweredBeforeIdempotencyKey(status);
}
