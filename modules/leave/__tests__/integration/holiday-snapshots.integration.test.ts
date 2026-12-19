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
    await reserveYear(db, 2031, "another");
    await expect(db.leaveHolidayState.update({ where: { year: 2031 }, data: { activeVersion: 1 } }))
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
    expect(JSON.parse(output)).toMatchObject({ year: 2029, health: "READY", version: 1 });
    expect(await state(2029)).toEqual(before);
    expect(await run([2029])).toBe(0);
    const good = await state(2029);
    fetch.mockRejectedValue(new Error("offline"));
    expect(await run([2029])).toBe(1);
    expect(await state(2029)).toMatchObject({ verifiedAt: good.verifiedAt, activeVersion: 1 });
    expect(await holidayStatus(db, [2029], new Date())).toMatchObject([{ health: "DEGRADED" }]);
});
