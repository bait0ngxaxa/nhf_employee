import type { AuditAction } from "@prisma/client";

/**
 * Action-aware read projections for generic audit details.
 *
 * The generic audit API is authorized by `audit.read`, which is a different
 * boundary from the feature that produced the record. Actions whose stored
 * details may contain personal free text (including legacy rows written before
 * the producer was data-minimized) are rebuilt from an allowlist here so the
 * raw values never leave the server. Unregistered actions pass through as-is.
 */
type AuditDetailsRecord = Record<string, unknown>;
type AuditDetailsProjector = (details: AuditDetailsRecord) => AuditDetailsRecord;

const LEAVE_TYPES = new Set(["SICK", "PERSONAL", "VACATION"]);
const LEAVE_PERIODS = new Set(["FULL_DAY", "MORNING", "AFTERNOON"]);
const STATUS_PATTERN = /^[A-Z_]{1,40}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+Z)?$/;
const MAX_NAME_LENGTH = 200;

function isRecord(value: unknown): value is AuditDetailsRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSection(details: AuditDetailsRecord, key: string): AuditDetailsRecord {
    const section = details[key];
    return isRecord(section) ? section : {};
}

function matchingText(value: unknown, pattern: RegExp): string | undefined {
    return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function memberText(value: unknown, allowed: ReadonlySet<string>): string | undefined {
    return typeof value === "string" && allowed.has(value) ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function boundedText(value: unknown): string | undefined {
    return typeof value === "string" && value.length <= MAX_NAME_LENGTH ? value : undefined;
}

function withoutUndefined(source: Record<string, unknown>): AuditDetailsRecord {
    return Object.fromEntries(
        Object.entries(source).filter(([, value]) => value !== undefined),
    );
}

/** Legacy rows stored the raw reason; reduce it to presence only. */
function hasSpecialReason(section: AuditDetailsRecord): boolean | undefined {
    if (typeof section.hasSpecialReason === "boolean") return section.hasSpecialReason;
    if (!("specialReason" in section)) return undefined;
    return typeof section.specialReason === "string" && section.specialReason.trim().length > 0;
}

function projectSpecialReasonState(section: AuditDetailsRecord): AuditDetailsRecord {
    return withoutUndefined({
        status: matchingText(section.status, STATUS_PATTERN),
        hasSpecialReason: hasSpecialReason(section),
    });
}

function projectLeaveSpecialReasonUpdate(details: AuditDetailsRecord): AuditDetailsRecord {
    const before = projectSpecialReasonState(getSection(details, "before"));
    const after = projectSpecialReasonState(getSection(details, "after"));
    const metadata = getSection(details, "metadata");
    const storedChangeType = memberText(metadata.changeType, new Set(["ADDED", "UPDATED"]));
    const derivedChangeType = typeof before.hasSpecialReason === "boolean"
        ? (before.hasSpecialReason ? "UPDATED" : "ADDED")
        : undefined;

    return {
        before,
        after,
        metadata: withoutUndefined({
            leaveRequestId: matchingText(metadata.leaveRequestId, IDENTIFIER_PATTERN),
            employeeId: finiteNumber(metadata.employeeId),
            employeeName: boundedText(metadata.employeeName),
            leaveType: memberText(metadata.leaveType, LEAVE_TYPES),
            startDate: matchingText(metadata.startDate, ISO_DATE_PATTERN),
            endDate: matchingText(metadata.endDate, ISO_DATE_PATTERN),
            period: memberText(metadata.period, LEAVE_PERIODS),
            durationDays: finiteNumber(metadata.durationDays),
            changedField: "specialReason",
            changeType: storedChangeType ?? derivedChangeType,
        }),
    };
}

const CARRY_CREDIT_LEAVE_TYPES = new Set(["PERSONAL", "VACATION"]);
/**
 * Current changedFields vocabulary. Rows written before the reference number
 * was removed may still list "referenceNo"; it is filtered out here (fail closed).
 */
const CARRY_CREDIT_CHANGED_FIELDS = new Set(["days", "reason"]);

function booleanValue(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
}

function changedFieldList(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const fields = value.filter(
        (field): field is string => typeof field === "string" && CARRY_CREDIT_CHANGED_FIELDS.has(field),
    );
    return Array.from(new Set(fields));
}

/**
 * Carry credit values without free text. `reason` is never projected, even
 * from rows written before the producer was data-minimized (ADR 0004); the
 * durable reason history lives in leave_carry_credit_revisions. A stored
 * `referenceNo` from rows written before the reference number was removed is
 * not projected either (ADR 0004 amendment 2026-12-10).
 */
function projectCarryCreditValues(section: AuditDetailsRecord): AuditDetailsRecord {
    return withoutUndefined({
        effectiveEntitlementDays: finiteNumber(section.effectiveEntitlementDays),
        creditDays: finiteNumber(section.creditDays),
    });
}

function projectCarryCreditContext(metadata: AuditDetailsRecord): AuditDetailsRecord {
    return withoutUndefined({
        carryCreditId: matchingText(metadata.carryCreditId, IDENTIFIER_PATTERN),
        employeeId: finiteNumber(metadata.employeeId),
        employeeName: boundedText(metadata.employeeName),
        leaveType: memberText(metadata.leaveType, CARRY_CREDIT_LEAVE_TYPES),
        year: finiteNumber(metadata.year),
        isSelfGrant: booleanValue(metadata.isSelfGrant),
    });
}

/** Carry credit records are HR administrative data; keep an explicit allowlist. */
function projectLeaveCarryCreditGrant(details: AuditDetailsRecord): AuditDetailsRecord {
    return {
        before: projectCarryCreditValues(getSection(details, "before")),
        after: projectCarryCreditValues(getSection(details, "after")),
        metadata: projectCarryCreditContext(getSection(details, "metadata")),
    };
}

/** Legacy rows stored the correction text; reduce it to presence only. */
function hasCorrectionReason(metadata: AuditDetailsRecord): true | undefined {
    if (metadata.hasCorrectionReason === true) return true;
    return typeof metadata.correctionReason === "string"
        && metadata.correctionReason.trim().length > 0
        ? true
        : undefined;
}

function projectLeaveCarryCreditUpdate(details: AuditDetailsRecord): AuditDetailsRecord {
    const metadata = getSection(details, "metadata");
    return {
        before: projectCarryCreditValues(getSection(details, "before")),
        after: projectCarryCreditValues(getSection(details, "after")),
        metadata: withoutUndefined({
            ...projectCarryCreditContext(metadata),
            changedFields: changedFieldList(metadata.changedFields),
            hasCorrectionReason: hasCorrectionReason(metadata),
            isSelfCorrection: booleanValue(metadata.isSelfCorrection),
        }),
    };
}

const AUDIT_DETAILS_PROJECTORS: Partial<Record<AuditAction, AuditDetailsProjector>> = {
    LEAVE_REQUEST_SPECIAL_REASON_UPDATE: projectLeaveSpecialReasonUpdate,
    LEAVE_CARRY_CREDIT_GRANT: projectLeaveCarryCreditGrant,
    LEAVE_CARRY_CREDIT_UPDATE: projectLeaveCarryCreditUpdate,
};

/** Project parsed details for a generic audit read response. */
export function projectAuditDetails(
    action: AuditAction,
    details: Record<string, unknown> | null,
): Record<string, unknown> | null {
    const projector = AUDIT_DETAILS_PROJECTORS[action];
    if (!projector) return details;
    // Fail closed: an unexpected shape for a protected action exposes nothing.
    return isRecord(details) ? projector(details) : null;
}

/** Project serialized details while keeping the raw-row shape for history readers. */
export function projectSerializedAuditDetails(
    action: AuditAction,
    details: string | null,
): string | null {
    if (!AUDIT_DETAILS_PROJECTORS[action] || details === null) return details;
    try {
        const parsed: unknown = JSON.parse(details);
        const projected = projectAuditDetails(action, isRecord(parsed) ? parsed : null);
        return projected === null ? null : JSON.stringify(projected);
    } catch {
        return null;
    }
}
