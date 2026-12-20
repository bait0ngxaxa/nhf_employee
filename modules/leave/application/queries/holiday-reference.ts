import { prisma } from "@/lib/db/prisma";
import { activeHolidaySnapshot } from "../../infrastructure/holidays/snapshots";
import { holidayReferenceSchema, type HolidayReference } from "../../schemas/holiday-reference";

export async function getHolidayReference(year: number): Promise<HolidayReference> {
    const snapshot = await activeHolidaySnapshot(prisma, year);
    if (!snapshot) throw new Error("Calendar unavailable");
    return holidayReferenceSchema.parse({ year, revision: snapshot.id, events: snapshot.content.events });
}
