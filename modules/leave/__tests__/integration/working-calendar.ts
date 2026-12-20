import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { holidayContent } from "../../domain/holiday-snapshot";
import { activeHolidaySnapshot, publishYear, reserveYear } from "../../infrastructure/holidays/snapshots";

export async function publishTestCalendar(year: number, additional: string[] = []): Promise<string> {
    const attempt = randomUUID();
    const dates = ["01", "04", "07", "10"].map(month => year + "-" + month + "-25");
    const content = holidayContent(year, [...dates, ...additional].map(date => ({
        date, classification: "public-holiday", name: "วันหยุดทดสอบ",
    })));
    await reserveYear(prisma, year, attempt);
    await publishYear(prisma, { source: "GOOGLE_TH", content }, attempt);
    const snapshot = await activeHolidaySnapshot(prisma, year);
    if (!snapshot || snapshot.contentHash !== content.contentHash) throw new Error("Invalid test calendar");
    return snapshot.id;
}
