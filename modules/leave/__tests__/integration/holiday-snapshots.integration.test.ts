import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { runHolidayCommand } from "../../application/holiday-operations";
import { holidayContent } from "../../domain/holiday-snapshot";
import { parseGoogleHolidayReference } from "../../infrastructure/holidays/google-holiday-reference";
import {
    activeHolidaySnapshot, failYear, historicalHolidaySnapshot, holidayStatus, publishYear, reserveYear,
} from "../../infrastructure/holidays/snapshots";

const db = new PrismaClient();
const other = new PrismaClient();
const fixture = readFileSync(new URL("../../infrastructure/holidays/fixtures/thai-reference.ics", import.meta.url), "utf8");
const events = parseGoogleHolidayReference(fixture, 2026).events;
const a = { source: "GOOGLE_TH", content: holidayContent(2026, events) } as const;
const b = { source: "GOOGLE_EN", content: holidayContent(2026, events.map(e => ({ ...e, name: "English" }))) } as const;
const state = (year: number) => db.leaveHolidayState.findUniqueOrThrow({ where: { year } });

afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => { await Promise.all([db.$disconnect(), other.$disconnect()]); });

it("publishes A/B/A, refreshes unchanged data and rolls back duplicate event insertion", async () => {
    await reserveYear(db, 2026, "first");
    expect(await publishYear(db, a, "first")).toMatchObject({ result: "CREATED", version: 1 });
    const first = await activeHolidaySnapshot(db, 2026);
    if (!first) throw new Error("Expected snapshot");
    expect(first.content.publicDates).toEqual(a.content.publicDates);
    await db.leaveHolidayState.update({ where: { year: 2026 }, data: { verifiedAt: new Date(0) } });
    await reserveYear(db, 2026, "again");
    expect(await publishYear(db, a, "again")).toMatchObject({ result: "UNCHANGED", version: 1 });
    const verified = (await state(2026)).verifiedAt;
    expect(verified?.getTime()).toBeGreaterThan(0);
    await reserveYear(db, 2026, "broken");
    const duplicate = { ...b.content, events: [...b.content.events, b.content.events[0]] };
    await expect(publishYear(db, { ...b, content: duplicate }, "broken")).rejects.toMatchObject({ code: "P2002" });
    await failYear(db, 2026, "broken", "publication");
    expect(await state(2026)).toMatchObject({ activeVersion: 1, verifiedAt: verified, outcome: "FAILED" });
    expect(await db.leaveHolidaySnapshot.count({ where: { year: 2026 } })).toBe(1);
    await reserveYear(db, 2026, "second");
    expect(await publishYear(db, b, "second")).toMatchObject({ result: "UPDATED", version: 2, added: [], removed: [] });
    await reserveYear(db, 2026, "third");
    expect(await publishYear(db, a, "third")).toMatchObject({ version: 3 });
    expect(await historicalHolidaySnapshot(db, first.id)).toEqual(first);
    expect(await historicalHolidaySnapshot(db, "missing")).toBeNull();
    expect((await activeHolidaySnapshot(db, 2026))?.version).toBe(3);
    expect(await db.leaveHolidayEvent.count({ where: { snapshot: { year: 2026 } } })).toBe(12);
    await expect(db.leaveHolidaySnapshot.delete({ where: { id: first.id } })).rejects.toMatchObject({ code: "P2003" });
    await reserveYear(db, 2091, "another");
    await expect(db.leaveHolidayState.update({ where: { year: 2091 }, data: { activeVersion: 1 } }))
        .rejects.toMatchObject({ code: "P2003" });
});

it("fences concurrent initial and subsequent writers on separate clients and recovers abandoned attempts", async () => {
    const year = 2030;
    const candidate = { ...a, content: holidayContent(year, events.map(e => ({ ...e, date: e.date.replace("2026", "2030") }))) };
    for (const round of ["initial", "existing"]) {
        const left = round + "-left";
        const right = round + "-right";
        await Promise.all([reserveYear(db, year, left), reserveYear(other, year, right)]);
        const results = await Promise.allSettled([publishYear(db, candidate, left), publishYear(other, candidate, right)]);
        expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
        expect(await state(year)).toMatchObject({ activeVersion: 1, outcome: round === "initial" ? "CREATED" : "UNCHANGED" });
    }
    await reserveYear(db, year, "abandoned");
    await reserveYear(other, year, "recovery");
    await publishYear(other, candidate, "recovery");
    const changed = holidayContent(year, candidate.content.events.map(e => ({ ...e, name: "Stale" })));
    await expect(publishYear(db, { ...candidate, content: changed }, "abandoned")).rejects.toThrow("superseded");
    expect(await failYear(db, year, "abandoned", "late")).toBe(false);
    expect(await db.leaveHolidaySnapshot.count({ where: { year } })).toBe(1);
});

it("keeps dry run and status read-only and isolates partial and full source failures", async () => {
    const fetch = vi.fn(async () => new Response(fixture.replaceAll("2026", "2029"), { headers: { "Content-Type": "text/calendar" } }));
    vi.stubGlobal("fetch", fetch);
    const log = vi.fn();
    const options = { command: "sync", years: [2029], current: 2029, dryRun: false } as const;
    const run = (years: number[], dryRun = false) => runHolidayCommand(db, { ...options, years, dryRun }, log);
    expect(await run([2029], true)).toBe(0);
    expect(await activeHolidaySnapshot(db, 2029)).toBeNull();
    expect(await db.leaveHolidayState.count({ where: { year: 2029 } })).toBe(0);
    expect(await run([2029, 2028])).toBe(1);
    const before = await state(2029);
    expect(await holidayStatus(db, [2029, 2028], new Date())).toMatchObject([{ health: "READY" }, { health: "UNAVAILABLE" }]);
    fetch.mockClear();
    expect(await runHolidayCommand(db, { ...options, years: [2029], command: "status" }, log)).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    const output = execFileSync(process.execPath, ["--import", "tsx", "modules/leave/cli/holidays.ts", "status", "--year", "2029"],
        { encoding: "utf8", timeout: 10000 });
    expect(JSON.parse(output)).toMatchObject({ year: 2029, health: "READY", version: 1, isStale: false, ageHours: expect.any(Number) });
    expect(await state(2029)).toEqual(before);
    await db.leaveHolidayState.update({ where: { year: 2029 }, data: { verifiedAt: new Date(0) } });
    expect(await runHolidayCommand(db, { ...options, years: [2029], command: "status" }, log)).toBe(1);
    expect(await run([2029])).toBe(0);
    const good = await state(2029);
    expect(good).toMatchObject({ outcome: "UNCHANGED", activeVersion: 1 });
    expect(await holidayStatus(db, [2029], new Date())).toMatchObject([{ health: "READY", isStale: false }]);
    fetch.mockRejectedValue(new Error("offline"));
    expect(await run([2029])).toBe(1);
    expect(await state(2029)).toMatchObject({ verifiedAt: good.verifiedAt, activeVersion: 1 });
    expect(await holidayStatus(db, [2029], new Date())).toMatchObject([{ health: "DEGRADED", isStale: false }]);
    expect(await runHolidayCommand(db, { ...options, years: [2029], command: "status" }, log)).toBe(1);
});

function candidateFor(year: number, name?: string): typeof a {
    return { ...a, content: holidayContent(year, events.map(event => ({
        ...event, date: event.date.replace("2026", String(year)), name: name ?? event.name,
    }))) };
}

async function seedHistory(year: number): Promise<void> {
    for (const attempt of ["one", "two", "three"]) {
        await reserveYear(db, year, attempt);
        await publishYear(db, candidateFor(year, attempt === "three" ? undefined : attempt), attempt);
    }
}

const history = (year: number) => db.leaveHolidaySnapshot.findMany({
    where: { year }, orderBy: { version: "asc" }, include: { events: { orderBy: { id: "asc" } } },
});

it.each([
    [2092, "hash"], [2033, "missing event"], [2034, "changed event"],
] as const)("recovers %i after %s without comparing or rewriting damaged history", async (year, damage) => {
    await seedHistory(year);
    const third = (await history(year))[2];
    const where = { id: third.events[0].id };
    if (damage === "hash") {
        await db.leaveHolidaySnapshot.update({ where: { id: third.id }, data: { contentHash: "0".repeat(64) } });
    } else if (damage === "missing event") {
        await db.leaveHolidayEvent.delete({ where });
    } else {
        await db.leaveHolidayEvent.update({ where, data: { name: "mutated" } });
    }
    const before = await history(year);
    const original = await state(year);
    expect(await activeHolidaySnapshot(db, year)).toBeNull();
    expect(await historicalHolidaySnapshot(db, third.id)).toBeNull();
    const log = vi.fn();
    const run = (dryRun = false) => runHolidayCommand(db, { command: "sync", years: [year], current: year, dryRun }, log);
    const fetch = vi.fn(async () => new Response(fixture.replaceAll("2026", String(year)),
        { headers: { "Content-Type": "text/calendar" } }));
    vi.stubGlobal("fetch", fetch);
    const recovery = {
        result: "UPDATED", recovered: true, previousVersion: 3, version: 4, recoveryReason: "invalid-active-snapshot",
        added: null, removed: null, classificationChanges: null, previousPublicCount: null,
    };
    expect(await run(true)).toBe(0);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ ...recovery, dryRun: true });
    expect(await history(year)).toEqual(before);
    expect(await state(year)).toEqual(original);

    fetch.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    expect(await run()).toBe(1);
    expect(await state(year)).toMatchObject({ activeVersion: 3, verifiedAt: original.verifiedAt, outcome: "FAILED" });
    expect(await holidayStatus(db, [year], new Date())).toMatchObject([{ health: "UNAVAILABLE", isStale: null, ageHours: null }]);
    log.mockClear();
    expect(await run()).toBe(0);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ ...recovery, dryRun: false });
    expect(await activeHolidaySnapshot(db, year)).toMatchObject({ version: 4, content: candidateFor(year).content });
    expect(await holidayStatus(db, [year], new Date())).toMatchObject([{ health: "READY" }]);
    expect(await run()).toBe(0);
    expect(await state(year)).toMatchObject({ activeVersion: 4, outcome: "UNCHANGED" });
    const after = await history(year);
    expect(after).toHaveLength(4);
    expect(after.slice(0, 3)).toEqual(before);
    expect(await historicalHolidaySnapshot(db, third.id)).toBeNull();
});

it("rolls back partial recovery and fences competing recovery clients", async () => {
    const year = 2035;
    await seedHistory(year);
    const candidate = candidateFor(year);
    const { content } = candidate;
    await db.leaveHolidayEvent.delete({ where: { id: (await history(year))[2].events[0].id } });
    const before = await history(year);
    await reserveYear(db, year, "broken");
    const pending = await state(year);
    const duplicate = { ...content, events: [...content.events, content.events[0]] };
    await expect(publishYear(db, { ...candidate, content: duplicate }, "broken")).rejects.toMatchObject({ code: "P2002" });
    expect(await state(year)).toEqual(pending);
    expect(await history(year)).toEqual(before);
    await reserveYear(db, year, "old");
    await reserveYear(other, year, "new");
    const [old, winner] = await Promise.allSettled([
        publishYear(db, candidateFor(year, "late"), "old"), publishYear(other, candidate, "new"),
    ]);
    expect(old.status).toBe("rejected");
    expect(winner).toMatchObject({ status: "fulfilled", value: { recovered: true, version: 4 } });
    await expect(publishYear(db, candidateFor(year, "late"), "old")).rejects.toThrow("superseded");
    expect(await failYear(db, year, "old", "late")).toBe(false);
    expect(await state(year)).toMatchObject({ activeVersion: 4, outcome: "UPDATED", failure: null });
    expect(await history(year)).toHaveLength(4);
});

it.each([[2036, null], [2037, 1]] as const)("allocates after all history for %i with pointer %s", async (year, activeVersion) => {
    await seedHistory(year);
    const before = await history(year);
    await db.leaveHolidayState.update({ where: { year }, data: { activeVersion } });
    await reserveYear(db, year, "recover");
    expect(await publishYear(db, candidateFor(year, "one"), "recover")).toMatchObject({
        recovered: true, recoveryReason: "inconsistent-active-pointer", previousVersion: activeVersion, version: 4,
    });
    expect((await history(year)).slice(0, 3)).toEqual(before);
    expect((await state(year)).activeVersion).toBe(4);
});
