import {
    getTrustedClientIp,
    type HeaderReader,
} from "@/lib/network/trusted-client-ip";

/** The client of one request, for the two AuditLog columns and nothing else. */
export interface RequestClientMetadata {
    readonly ipAddress: string | null;
    readonly userAgent: string | null;
}

/** Call this in the route, which owns the request headers. */
export function getRequestClientMetadata(
    headers: HeaderReader,
): RequestClientMetadata {
    return {
        ipAddress: getTrustedClientIp(headers),
        userAgent: headers.get("user-agent") || null,
    };
}
