import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { getCurrentLeaveYear } from "../domain/quota-year";
import { HOLIDAY_YEAR_RADIUS } from "../schemas/holiday-reference";
import { holidayFeedForRun } from "../infrastructure/holidays/holiday-feed";
import { failYear, holidayStatus, publishYear, reserveYear } from "../infrastructure/holidays/snapshots";

interface Options {
    command: "sync" | "status";
    years: number[];
    dryRun: boolean;
    current: number;
}

export function holidayOptions(args: string[], now = new Date()): Options | null {
    const [command, ...flags] = args;
    if (command !== "sync" && command !== "status") return null;
    const current = getCurrentLeaveYear(now);
    let year: number | undefined;
    let dryRun = false;
    for (let i = 0; i < flags.length; i++) {
        if (flags[i] === "--year" && year === undefined && /^\d{4}$/.test(flags[i + 1])) {
            year = Number(flags[++i]);
            if (year < 1900) return null;
        } else if (command === "sync" && flags[i] === "--dry-run" && !dryRun) {
            dryRun = true;
        } else return null;
    }
    const years = year ? [year] : Array.from({ length: 2 * HOLIDAY_YEAR_RADIUS + 1 }, (_, i) => current - HOLIDAY_YEAR_RADIUS + i);
    return { command, years, dryRun, current };
}

export async function runHolidayCommand(db: PrismaClient, options: Options, log: (line: string) => void): Promise<number> {
    const { command, years, dryRun, current } = options;
    if (command === "status") {
        const rows = await holidayStatus(db, years, new Date());
        for (const row of rows) {
            const period = row.year === current ? "current" : row.year === current + 1 ? "next" : undefined;
            log(JSON.stringify({ ...row, period }));
        }
        return rows.every(row => row.health === "READY") ? 0 : 1;
    }
    const feed = holidayFeedForRun();
    const attempt = dryRun ? undefined : randomUUID();
    const reserved = new Set<number>();
    const totals = { CREATED: 0, UPDATED: 0, UNCHANGED: 0, FAILED: 0 };
    function report(row: Awaited<ReturnType<typeof publishYear>> | {
        year: number; result: "FAILED"; failure: string; metadata?: string; health?: string; version?: number | null;
    }): void {
        totals[row.result]++;
        log(JSON.stringify({ dryRun, ...row }));
    }
    for (const year of years) {
        try {
            if (attempt) await reserveYear(db, year, attempt);
            reserved.add(year);
        } catch {
            report({ year, result: "FAILED", failure: "reservation" });
        }
    }
    for (const year of reserved) {
        let failure = "database";
        try {
            const candidate = await feed(year);
            if (!("failure" in candidate)) {
                report(await publishYear(db, candidate, attempt));
                continue;
            }
            failure = candidate.failure;
        } catch {
            failure = "publication";
        }
        try {
            if (attempt && !await failYear(db, year, attempt, failure)) failure = "superseded";
            const [status] = await holidayStatus(db, [year], new Date());
            report({ year, result: "FAILED", failure, health: status.health, version: status.version });
        } catch {
            report({ year, result: "FAILED", failure, metadata: "database-error" });
        }
    }
    log(JSON.stringify({ dryRun, totals }));
    return totals.FAILED ? 1 : 0;
}
