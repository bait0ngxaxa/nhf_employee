import { fireEvent, screen } from "@testing-library/react";

/** The status line with the dates in the request; its label is only for screen readers. */
export function requestedLeaveDates(): HTMLElement {
    const line = screen.getByText("วันที่ในคำขอ:").parentElement;
    if (!line) throw new Error("Status line missing");
    return line;
}

export function chooseLeaveDate(date: string): void {
    const section = document.querySelector('[aria-label="เลือกวันที่ลา"]');
    if (!section) throw new Error("Leave calendar missing");
    const target = date.slice(0, 7);
    if (section.getAttribute("data-calendar-month") !== target) {
        const yearSelector = section.querySelector('[aria-label="เลือกปี พ.ศ."]');
        const monthSelector = section.querySelector('[aria-label="เลือกเดือน"]');
        if (!yearSelector || !monthSelector) throw new Error("Calendar navigation missing");
        fireEvent.change(yearSelector, { target: { value: date.slice(0, 4) } });
        fireEvent.change(monthSelector, { target: { value: String(Number(date.slice(5, 7)) - 1) } });
    }
    const day = section.querySelector(`[data-day="${date}"] button`);
    if (!day) throw new Error(`Calendar date missing: ${date}`);
    fireEvent.click(day);
}
