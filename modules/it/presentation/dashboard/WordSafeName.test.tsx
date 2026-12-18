import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WordSafeName } from "../WordSafeName";

function renderName(value: string): HTMLElement {
    const { container } = render(<p><WordSafeName value={value} /></p>);
    const paragraph = container.querySelector("p");
    if (paragraph === null) throw new Error("missing container");
    return paragraph;
}

function nowrapParts(element: HTMLElement): string[] {
    return Array.from(element.querySelectorAll("span.whitespace-nowrap"), (span) => span.textContent ?? "");
}

describe("WordSafeName", () => {
    afterEach(cleanup);

    it("keeps each space-separated part of a Thai name whole", () => {
        const element = renderName("ชณิชา พลายเถื่อน (แป้ง)");

        expect(nowrapParts(element)).toEqual(["ชณิชา", "พลายเถื่อน", "(แป้ง)"]);
        expect(element.textContent).toBe("ชณิชา พลายเถื่อน (แป้ง)");
    });

    it("collapses extra, leading and trailing whitespace to single spaces", () => {
        const element = renderName("  ยิ่งยศ \t  จิตรภักดี  ");

        expect(nowrapParts(element)).toEqual(["ยิ่งยศ", "จิตรภักดี"]);
        expect(element.textContent).toBe("ยิ่งยศ จิตรภักดี");
    });

    it("renders a single-part value as one part", () => {
        const element = renderName("operator@example.com");

        expect(nowrapParts(element)).toEqual(["operator@example.com"]);
        expect(element.textContent).toBe("operator@example.com");
    });
});
