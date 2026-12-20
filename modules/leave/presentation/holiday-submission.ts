export class HolidaySubmissionError extends Error {}

export function checkHolidaySubmission(response: { success: boolean; details?: unknown }): void {
    if (response.success) return;
    const details = response.details;
    if (!details || typeof details !== "object" || !("code" in details)) return;
    if (details.code === "LEAVE_HOLIDAY_SNAPSHOT_CHANGED") {
        throw new HolidaySubmissionError("ปฏิทินวันหยุดเปลี่ยนแปลง กรุณาตรวจสอบวันลาอีกครั้ง");
    }
    if (details.code === "LEAVE_HOLIDAY_CALENDAR_UNAVAILABLE") {
        throw new HolidaySubmissionError("ยังไม่มีข้อมูลวันหยุดที่ยืนยันแล้ว กรุณาลองใหม่อีกครั้ง");
    }
}
