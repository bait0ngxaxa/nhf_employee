import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { holidayContent } from "@/modules/leave";

export function testSnapshot(year: number) {
    const content = holidayContent(year, ["01", "04", "07", "10"].map(month => ({
        date: year + "-" + month + "-25", classification: "public-holiday", name: "วันหยุดทดสอบ",
    })));
    return {
        year, version: 1, source: "GOOGLE_TH" as const, contentHash: content.contentHash,
        events: content.events.map(event => ({
            ...event, date: new Date(event.date), classification: "PUBLIC_HOLIDAY" as const,
        })),
    };
}

// Called after each attachment suite verifies the disposable database identity.
export async function seedAttachmentCalendar(db: PrismaClient, year: number): Promise<string> {
    const { events, ...snapshot } = testSnapshot(year);
    const state = await db.leaveHolidayState.findUnique({ where: { year }, include: { active: true } });
    if (state?.active?.contentHash === snapshot.contentHash) return state.active.id;
    return db.$transaction(async tx => {
        const created = await tx.leaveHolidaySnapshot.create({ data: { ...snapshot, events: { create: events } } });
        await tx.leaveHolidayState.create({ data: {
            year, activeVersion: created.version, verifiedAt: new Date(), verifiedBy: created.source,
            attempt: randomUUID(), attemptedAt: new Date(), outcome: "UPDATED",
        } });
        return created.id;
    });
}
