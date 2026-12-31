const { calendar } = vi.hoisted(() => ({ calendar: {
    data: { revision: "fixture", events: [
        { date: "2026-11-12", name: "วันหยุดทดสอบ", classification: "public-holiday" },
        { date: "2026-11-11", name: "วันสำคัญทดสอบ", classification: "observance" },
    ] },
    publicDates: new Set(["2026-11-12"]),
} }));
vi.mock("../../useHolidayReference", () => ({
    useHolidaySession: () => 1,
    useHolidayReference: () => calendar,
}));
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLeaveRequestFormModel } from "./useLeaveRequestFormModel";

vi.mock("../api", () => ({ submitLeaveRequest: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-02T12:00:00+07:00")); });
afterEach(() => vi.useRealTimers());

function setup(submitRequest = vi.fn()) {
    return renderHook(() => useLeaveRequestFormModel({ onSuccess: vi.fn(), submitRequest, quotas: [{ year: 2026, leaveType: "SICK", effectiveTotalDays: 30, usedDays: 0, remainingDays: 30 }] }));
}

describe("date drafts in the authoritative form model", () => {
    it("tracks actual pending changes rather than the existence of a date draft", () => {
        const { result } = setup();
        act(() => result.current.selectDraftDate("2026-11-02"));
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.isDirty).toBe(false);
        act(() => result.current.selectDraftDate("2026-11-03"));
        expect(result.current.isDirty).toBe(true);
        act(() => result.current.selectDraftDate("2026-11-02"));
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.isDirty).toBe(false);
        act(() => result.current.restoreCommittedDates());
        expect(result.current.isDirty).toBe(false);
    });

    it("preserves form and attachment dirtiness when the date draft matches committed dates", () => {
        const { result } = setup();
        act(() => result.current.form.setValue("reason", "พักรักษาตัว", { shouldDirty: true }));
        act(() => result.current.selectDraftDate("2026-11-02"));
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.isDirty).toBe(true);
        act(() => result.current.resetForm());
        act(() => result.current.addAttachments([new File(["proof"], "proof.jpg", { type: "image/jpeg" })]));
        act(() => result.current.selectDraftDate("2026-11-02"));
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.isDirty).toBe(true);
    });
    it.each(["FULL_DAY", "MORNING", "AFTERNOON"] as const)("commits a single-day %s pick at once with dirty/touched state and quota recalculation", async (period) => {
        const { result } = setup();
        act(() => result.current.form.setValue("period", period));
        act(() => result.current.selectDraftDate("2026-11-03"));
        await waitFor(() => expect(result.current.hasPendingDates).toBe(false));
        expect(result.current.form.getValues()).toMatchObject({ startDate: "2026-11-03", endDate: "2026-11-03", period });
        const duration = period === "FULL_DAY" ? 1 : 0.5;
        expect(result.current.requestedDays).toBe(duration);
        expect(result.current.projectedRemainingQuota).toBe(30 - duration);
        expect(result.current.form.formState.touchedFields).toMatchObject({ startDate: true, endDate: true });
        expect(result.current.isDirty).toBe(true);
        expect(result.current.activeSlot).toBe("start");
    });

    it("keeps an incomplete range out of the request, blocks review and submission, and commits when the end is picked", async () => {
        const submitRequest = vi.fn();
        const { result } = setup(submitRequest);
        act(() => result.current.switchToMultiDay());
        expect(result.current.activeSlot).toBe("start");
        act(() => result.current.selectDraftDate("2026-11-06"));
        expect(result.current.activeSlot).toBe("end");
        expect(result.current.form.getValues("startDate")).toBe("2026-11-02");
        act(() => result.current.goToReview(result.current.form.getValues()));
        expect(result.current.errorMsg).toBe("เลือกวันที่ลาให้ครบ หรือกด “คืนค่าวันที่เดิม” ก่อนตรวจสอบคำขอ");
        expect(result.current.datesAttention).toBe(1);
        await act(async () => result.current.submit(result.current.form.getValues()));
        expect(result.current.datesAttention).toBe(2);
        expect(result.current.step).toBe("edit"); expect(submitRequest).not.toHaveBeenCalled();
        act(() => result.current.selectDraftDate("2026-11-09"));
        expect(result.current.errorMsg).toBeNull();
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.form.getValues()).toMatchObject({ startDate: "2026-11-06", endDate: "2026-11-09" });
        expect(result.current.requestedDays).toBe(2);
        expect(result.current.breakdown).toMatchObject({ calendarDays: 4, weekendDays: 2, workingDays: 2 });
        act(() => result.current.goToReview(result.current.form.getValues()));
        expect(result.current.step).toBe("review");
        expect(result.current.datesAttention).toBe(2);
    });

    it.each([
        ["2026-11-07", "weekend", "2026-11-09", "2026-11-06"],
        ["2026-11-12", "public-holiday", "2026-11-13", "2026-11-11"],
    ] as const)("rejects %s (%s) as any boundary, keeping the request but leaving the dates pending", (date, kind, next, previous) => {
        const { result } = setup();
        const committed = result.current.form.getValues();
        act(() => result.current.selectDraftDate(date));
        expect(result.current.dateRejection).toEqual({ date, slot: "single", kind, suggestions: [next] });
        expect(result.current.draftDates).toEqual({ start: "", end: "" });
        expect(result.current.hasPendingDates).toBe(true);
        expect(result.current.isDirty).toBe(true);
        expect(result.current.form.getValues()).toMatchObject({ startDate: committed.startDate, endDate: committed.endDate });
        act(() => result.current.goToReview(result.current.form.getValues()));
        expect(result.current.step).toBe("edit");
        // The message goes with navigation; the pending dates do not.
        act(() => result.current.setCalendarYear(2026));
        expect(result.current.dateRejection).toBeNull();
        expect(result.current.hasPendingDates).toBe(true);
        act(() => result.current.switchToMultiDay());
        expect(result.current.dateRejection).toBeNull();
        act(() => result.current.selectDraftDate(date));
        expect(result.current.dateRejection).toMatchObject({ slot: "start", suggestions: [next] });
        expect(result.current.draftDates).toEqual({ start: "", end: "" });
        act(() => result.current.selectDraftDate("2026-11-05"));
        expect(result.current.dateRejection).toBeNull();
        act(() => result.current.selectDraftDate(date));
        expect(result.current.dateRejection).toEqual({ date, slot: "end", kind, suggestions: [previous, next] });
        expect(result.current.draftDates).toEqual({ start: "2026-11-05", end: "" });
        expect(result.current.form.getValues()).toMatchObject({ startDate: committed.startDate, endDate: committed.endDate });
        act(() => result.current.setActiveSlot("start"));
        expect(result.current.dateRejection).toBeNull();
        expect(result.current.hasPendingDates).toBe(true);
    });

    it("keeps the other boundary of a range and restores the request", () => {
        const { result } = setup();
        const pick = (date: string) => act(() => result.current.selectDraftDate(date));
        act(() => result.current.switchToMultiDay());
        pick("2026-11-10");
        pick("2026-11-13");
        const committed = { start: "2026-11-10", end: "2026-11-13" };
        const state = () => [result.current.draftDates.start, result.current.draftDates.end, result.current.activeSlot];
        pick("2026-11-14");
        expect(state()).toEqual(["2026-11-10", "", "end"]);
        act(() => result.current.restoreCommittedDates());
        expect(result.current.draftDates).toEqual(committed);
        act(() => result.current.setActiveSlot("start"));
        pick("2026-11-12");
        expect(state()).toEqual(["", "2026-11-13", "start"]);
        act(() => result.current.restoreCommittedDates());
        act(() => result.current.setActiveSlot("end"));
        pick("2026-11-07");
        expect(state()).toEqual(["", "", "start"]);
        expect(result.current.form.getValues()).toMatchObject({ startDate: committed.start, endDate: committed.end });
        act(() => result.current.restoreCommittedDates());
        expect(result.current.hasPendingDates).toBe(false);
        expect(result.current.draftDates).toEqual(committed);
    });

    it("edits one boundary at a time", () => {
        const { result } = setup();
        const dates = () => { const { startDate, endDate } = result.current.form.getValues(); return [startDate, endDate]; };
        act(() => result.current.switchToMultiDay());
        act(() => result.current.selectDraftDate("2026-11-04"));
        act(() => result.current.selectDraftDate("2026-11-06"));
        act(() => result.current.selectDraftDate("2026-11-10"));
        expect(dates()).toEqual(["2026-11-04", "2026-11-10"]);
        act(() => result.current.setActiveSlot("start"));
        act(() => result.current.selectDraftDate("2026-11-05"));
        expect(dates()).toEqual(["2026-11-05", "2026-11-10"]);
        expect(result.current.activeSlot).toBe("end");
        act(() => result.current.setActiveSlot("start"));
        act(() => result.current.selectDraftDate("2026-11-16"));
        expect(result.current.draftDates).toEqual({ start: "2026-11-16", end: "" });
        expect(dates()).toEqual(["2026-11-05", "2026-11-10"]);
        act(() => result.current.selectDraftDate("2026-11-03"));
        expect(result.current.draftDates).toEqual({ start: "2026-11-03", end: "" });
        act(() => result.current.restoreCommittedDates());
        expect(result.current.draftDates).toEqual({ start: "2026-11-05", end: "2026-11-10" });
        expect(result.current.hasPendingDates).toBe(false);
    });

    it("spans a public holiday without counting it, counts an observance and names only events inside the range", () => {
        const { result } = setup();
        act(() => result.current.switchToMultiDay());
        act(() => result.current.selectDraftDate("2026-11-11"));
        expect(result.current.dateRejection).toBeNull();
        act(() => result.current.selectDraftDate("2026-11-13"));
        expect(result.current.breakdown).toMatchObject({ calendarDays: 3, publicHolidayDays: 1, workingDates: ["2026-11-11", "2026-11-13"] });
        expect(result.current.rangeHolidayEvents.map((event) => event.date).sort()).toEqual(["2026-11-11", "2026-11-12"]);
        act(() => result.current.setActiveSlot("start"));
        act(() => result.current.selectDraftDate("2026-11-13"));
        expect(result.current.rangeHolidayEvents).toEqual([]);
    });

    it("previews only a later working day while a range waits for its end", () => {
        const { result } = setup();
        const hover = (date: string | null) => act(() => result.current.setHoverDate(date));
        hover("2026-11-05");
        expect(result.current.previewBreakdown).toBeNull();
        act(() => result.current.switchToMultiDay());
        hover("2026-11-05");
        expect(result.current.hoverDate).toBeNull();
        act(() => result.current.selectDraftDate("2026-11-10"));
        for (const ignored of ["2026-11-09", "2026-11-10", "2026-11-12", "2026-11-14"]) {
            hover(ignored);
            expect(result.current.previewBreakdown).toBeNull();
        }
        hover("2026-11-13");
        expect(result.current.hoverDate).toBe("2026-11-13");
        expect(result.current.previewBreakdown).toMatchObject({ workingDays: 3, publicHolidayDays: 1 });
        expect(result.current.form.getValues("endDate")).toBe("2026-11-02");
        hover(null);
        expect(result.current.previewBreakdown).toBeNull();
        hover("2026-11-13");
        act(() => result.current.selectDraftDate("2026-11-13"));
        expect(result.current.hoverDate).toBeNull();
    });

    it("preserves unrelated fields, reasons, attachments and period through draft changes/discard/mode switches", async () => {
        const { result } = setup();
        const file = new File(["proof"], "proof.jpg", { type: "image/jpeg" });
        act(() => {
            result.current.form.setValue("reason", "พักรักษาตัว");
            result.current.form.setValue("emergencyReason", "มีเหตุฉุกเฉิน");
            result.current.form.setValue("specialReason", "เหตุผลพิเศษ");
            result.current.form.setValue("period", "AFTERNOON");
            result.current.addAttachments([file]);
            result.current.selectDraftDate("2026-10-30");
        });
        expect(result.current.needsEmergencyReason).toBe(true);
        act(() => result.current.switchToMultiDay());
        expect(result.current.form.getValues("period")).toBe("FULL_DAY");
        act(() => result.current.selectDraftDate("2026-11-06"));
        act(() => result.current.restoreCommittedDates());
        act(() => result.current.switchToSingleDay());
        expect(result.current.form.getValues()).toMatchObject({ startDate: "2026-10-30", endDate: "2026-10-30", reason: "พักรักษาตัว", emergencyReason: "มีเหตุฉุกเฉิน", specialReason: "เหตุผลพิเศษ" });
        expect(result.current.attachments).toEqual([file]);
        act(() => result.current.selectDraftDate("2026-11-03"));
        await waitFor(() => expect(result.current.needsEmergencyReason).toBe(false));
        act(() => result.current.resetForm());
        expect(result.current.hasPendingDates).toBe(false); expect(result.current.attachments).toEqual([]);
    });

    it("keeps a cross-year range as a draft with the domain message", () => {
        const { result } = setup();
        act(() => result.current.switchToMultiDay());
        act(() => result.current.selectDraftDate("2026-12-31"));
        act(() => result.current.selectDraftDate("2027-01-04"));
        expect(result.current.draftDateWarning).toContain("ไม่สามารถลาข้ามปี");
        expect(result.current.hasPendingDates).toBe(true);
        expect(result.current.form.getValues("startDate")).toBe("2026-11-02");
        act(() => result.current.goToReview(result.current.form.getValues()));
        expect(result.current.step).toBe("edit");
        act(() => result.current.setActiveSlot("start"));
        act(() => result.current.selectDraftDate("2027-01-04"));
        expect(result.current.form.getValues()).toMatchObject({ startDate: "2027-01-04", endDate: "2027-01-04" });
    });
});
