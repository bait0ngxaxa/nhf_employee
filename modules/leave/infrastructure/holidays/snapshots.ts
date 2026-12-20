import type { LeaveHolidayEvent, LeaveHolidaySnapshot, PrismaClient } from "@prisma/client";
import { toUtcDate } from "../../domain/business-date";
import { holidayChanges, holidayContent, holidayHealth, type HolidayContent } from "../../domain/holiday-snapshot";
import type { Candidate } from "./holiday-feed";

const classes = {
    PUBLIC_HOLIDAY: "public-holiday", OBSERVANCE: "observance", UNVERIFIED: "unverified",
} as const;
const stored = {
    "public-holiday": "PUBLIC_HOLIDAY", observance: "OBSERVANCE", unverified: "UNVERIFIED",
} as const;

type Snapshot = LeaveHolidaySnapshot & { events: LeaveHolidayEvent[] };
type Validated = LeaveHolidaySnapshot & { content: HolidayContent };

function validate(snapshot: Snapshot | null): Validated | null {
    if (!snapshot) return null;
    const { events, ...metadata } = snapshot;
    try {
        const content = holidayContent(snapshot.year, events.map(e => ({
            name: e.name, classification: classes[e.classification], date: e.date.toISOString().slice(0, 10),
        })));
        if (content.contentHash !== snapshot.contentHash || content.events.length !== events.length) return null;
        return { ...metadata, content };
    } catch {
        return null;
    }
}

export async function historicalHolidaySnapshot(db: PrismaClient, id: string): Promise<Validated | null> {
    return validate(await db.leaveHolidaySnapshot.findUnique({ where: { id }, include: { events: true } }));
}

const include = { active: { include: { events: true } } } as const;

export async function historicalCalendars(
    db: Pick<PrismaClient, "leaveHolidaySnapshot">,
    rows: readonly { holidaySnapshotId: string }[],
): Promise<Map<string, HolidayContent>> {
    const calendars = new Map<string, HolidayContent>();
    if (!rows.length) return calendars;
    const ids = [...new Set(rows.map(row => row.holidaySnapshotId))];
    const snapshots = await db.leaveHolidaySnapshot.findMany({ where: { id: { in: ids } }, include: { events: true } });
    for (const snapshot of snapshots) {
        const valid = validate(snapshot);
        if (valid) calendars.set(valid.id, valid.content);
    }
    return calendars;
}

export async function activeHolidaySnapshot(db: Pick<PrismaClient, "leaveHolidayState">, year: number): Promise<Validated | null> {
    const state = await db.leaveHolidayState.findUnique({ where: { year }, include });
    if (!state?.verifiedAt || !state.verifiedBy || state.active?.year !== year) return null;
    return validate(state.active);
}

interface HolidayStatus extends ReturnType<typeof holidayHealth> {
    year: number;
    version: number | null;
    source: LeaveHolidaySnapshot["source"] | null;
    createdAt: Date | null;
    verifiedAt: Date | null;
    verifiedBy: LeaveHolidaySnapshot["source"] | null;
    attemptedAt: Date | null;
    outcome: string | null;
    failure: string | null;
    events: number | null;
    publicDates: number | null;
    observances: number | null;
    unverified: number | null;
}

export async function holidayStatus(db: PrismaClient, years: number[], now: Date): Promise<HolidayStatus[]> {
    const states = await db.leaveHolidayState.findMany({ where: { year: { in: years } }, include });
    const byYear = new Map(states.map(s => [s.year, s]));
    return years.map(year => {
        const state = byYear.get(year);
        const snapshot = validate(state?.active ?? null);
        const verifiedAt = state?.verifiedBy ? state.verifiedAt : null;
        return {
            year, ...holidayHealth(!!snapshot, verifiedAt, state?.outcome, now),
            version: snapshot?.version ?? null, source: snapshot?.source ?? null,
            createdAt: snapshot?.createdAt ?? null, verifiedAt, verifiedBy: state?.verifiedBy ?? null,
            attemptedAt: state?.attemptedAt ?? null, outcome: state?.outcome ?? null,
            failure: state?.failure ?? null, events: snapshot?.content.events.length ?? null,
            publicDates: snapshot?.content.publicDates.size ?? null,
            observances: snapshot?.content.observances ?? null, unverified: snapshot?.content.unverified ?? null,
        };
    });
}

// All reservations precede the first download, including when multiple years share one feed.
export async function reserveYear(db: PrismaClient, year: number, attempt: string): Promise<void> {
    const data = { attempt, attemptedAt: new Date(), outcome: "RUNNING", failure: null };
    const created = await db.leaveHolidayState.createMany({ data: [{ year, ...data }], skipDuplicates: true });
    if (!created.count) await db.leaveHolidayState.update({ where: { year }, data });
}

export async function failYear(db: PrismaClient, year: number, attempt: string, failure: string): Promise<boolean> {
    const result = await db.leaveHolidayState.updateMany({
        where: { year, attempt, outcome: "RUNNING" }, data: { outcome: "FAILED", failure },
    });
    return result.count === 1;
}

type Comparison = ReturnType<typeof holidayChanges> | {
    recovered: true;
    previousVersion: number | null;
    recoveryReason: "invalid-active-snapshot" | "inconsistent-active-pointer";
    added: null;
    removed: null;
    classificationChanges: null;
    previousPublicCount: null;
};

type Publication = Comparison & {
    year: number;
    result: "CREATED" | "UPDATED" | "UNCHANGED";
    version: number;
    source: Candidate["source"];
    fallbackReason?: string;
    events: number;
    publicDates: number;
    unverified: number;
    observances: number;
};

export async function publishYear(db: PrismaClient, candidate: Candidate, attempt?: string): Promise<Publication> {
    const { source, content, fallbackReason } = candidate;
    const { year } = content;
    const { result, version, comparison } = await db.$transaction(async tx => {
        const state = await tx.leaveHolidayState.findUnique({ where: { year }, include });
        const activeVersion = state?.activeVersion ?? null;
        const previous = validate(state?.active ?? null);
        const latest = await tx.leaveHolidaySnapshot.findFirst({
            where: { year }, orderBy: { version: "desc" }, select: { version: true },
        });
        // Never promote history implicitly or trust the stored hash of an invalid snapshot.
        const inconsistent = activeVersion !== (latest?.version ?? null);
        const recovering = inconsistent || (activeVersion !== null && !previous);
        const result: Publication["result"] = recovering ? "UPDATED" : !previous ? "CREATED"
            : previous.contentHash === content.contentHash ? "UNCHANGED" : "UPDATED";
        const version = result === "UNCHANGED" && previous ? previous.version
            : Math.max(latest?.version ?? 0, activeVersion ?? 0) + 1;
        const comparison: Comparison = recovering ? {
            recovered: true, previousVersion: activeVersion,
            recoveryReason: inconsistent ? "inconsistent-active-pointer" : "invalid-active-snapshot",
            added: null, removed: null, classificationChanges: null, previousPublicCount: null,
        } : holidayChanges(previous?.content, content);
        const plan = { result, version, comparison } as const;
        if (!attempt) return plan;

        // Conditional write holds the year row until commit. Losing the fence invalidates the comparison.
        const claim = await tx.leaveHolidayState.updateMany({
            where: { year, attempt, outcome: "RUNNING", activeVersion },
            data: { outcome: result, verifiedBy: source, verifiedAt: new Date() },
        });
        if (!claim.count) throw new Error("Holiday attempt superseded or invalid active snapshot");
        if (result === "UNCHANGED") return plan;
        await tx.leaveHolidaySnapshot.create({
            data: {
                year, version, source, contentHash: content.contentHash,
                events: { createMany: { data: content.events.map(e => ({
                    identity: e.identity, date: toUtcDate(e.date), name: e.name, classification: stored[e.classification],
                })) } },
            },
        });
        await tx.leaveHolidayState.update({ where: { year }, data: { activeVersion: version } });
        return plan;
    });
    return {
        year, result, version, source, fallbackReason, events: content.events.length,
        publicDates: content.publicDates.size, unverified: content.unverified, observances: content.observances,
        ...comparison,
    };
}
