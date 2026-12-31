import { describe, expect, it } from "vitest";
import { describeCountedEvent, formatCalendarDate, formatCompactThaiRange, formatCompactThaiRangeWithYear, formatShortThaiDate, formatShortThaiRange, holidayDisplayName, listWeekdayHolidays } from "./holiday-display";

describe("reference display localization", () => {
    it("uses verified mappings and preserves unknown English and original Thai titles", () => {
        expect(holidayDisplayName("Chakri Day")).toBe("วันจักรี");
        expect(holidayDisplayName("Songkran Holiday")).toBe("วันสงกรานต์");
        expect(holidayDisplayName("Unknown source title")).toBe("Unknown source title");
        expect(holidayDisplayName("วันปิยมหาราช")).toBe("วันปิยมหาราช");
    });
    it("formats a date-only Bangkok day in Buddhist Era without UTC shifts", () => {
        expect(formatCalendarDate("2026-01-01")).toBe("1 มกราคม 2569");
    });
    it("formats short dates with the weekday abbreviation used across the picker", () => {
        expect(formatShortThaiDate("2026-12-10")).toBe("พฤ. 10 ธ.ค.");
        expect(formatShortThaiDate("2026-12-06", true)).toBe("อา. 6 ธ.ค. 2569");
        expect(formatShortThaiRange("2026-12-08", "2026-12-11")).toBe("อ. 8 ธ.ค. – ศ. 11 ธ.ค. 2569");
        expect(formatShortThaiRange("2026-12-08", "2026-12-08")).toBe("อ. 8 ธ.ค. 2569");
        expect(formatCompactThaiRange("2026-12-30", "2026-12-30")).toBe("พ. 30 ธ.ค.");
        expect(formatCompactThaiRange("2027-01-13", "2027-01-15")).toBe("13–15 ม.ค.");
        expect(formatCompactThaiRange("2027-01-05", "2027-02-03")).toBe("5 ม.ค. – 3 ก.พ.");
    });
    it("formats a list row's dates with one Buddhist-era year and no weekday", () => {
        expect(formatCompactThaiRangeWithYear("2027-04-09", "2027-04-09")).toBe("9 เม.ย. 2570");
        expect(formatCompactThaiRangeWithYear("2027-03-22", "2027-03-24")).toBe("22–24 มี.ค. 2570");
        expect(formatCompactThaiRangeWithYear("2027-03-30", "2027-04-02")).toBe("30 มี.ค. – 2 เม.ย. 2570");
    });
    it("names each weekday public holiday once, in date order, inside the range", () => {
        const event = (date: string, name: string, classification: "public-holiday" | "observance" | "unverified" = "public-holiday") => ({ date, name, classification });
        const events = [event("2026-12-10", "Constitution Day"), event("2026-12-10", "ชื่อซ้ำ"), event("2026-12-07", "วันหยุดชดเชย"),
            event("2026-12-05", "วันเสาร์"), event("2026-12-24", "วันสำคัญ", "observance"), event("2026-12-25", "ไม่ทราบ", "unverified"), event("2026-12-31", "New Year's Eve")];
        expect(listWeekdayHolidays(events, "2026-12-04", "2026-12-30")).toEqual(["จ. 7 ธ.ค. วันหยุดชดเชย", "พฤ. 10 ธ.ค. วันรัฐธรรมนูญ"]);
        expect(describeCountedEvent(events, "2026-12-24")).toBe("พฤ. 24 ธ.ค. วันสำคัญ เป็นวันสำคัญ ไม่ใช่วันหยุด จึงนับเป็นวันลา");
        expect(describeCountedEvent(events, "2026-12-25")).toBe("ศ. 25 ธ.ค. ไม่ทราบ ยังไม่ยืนยันประเภท ระบบนับเป็นวันทำงาน");
        expect(describeCountedEvent(events, "2026-12-10")).toBeNull();
        expect(describeCountedEvent(events, "2026-12-11")).toBeNull();
    });
});
