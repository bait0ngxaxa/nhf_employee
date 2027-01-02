import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    apiGet: vi.fn(),
    fetchLiffITTickets: vi.fn(),
    createLiffITTicket: vi.fn(),
}));

vi.mock("@/lib/client/api-client", () => ({ apiGet: mocks.apiGet }));
vi.mock("../liff/api", () => ({
    fetchLiffITTickets: mocks.fetchLiffITTickets,
    createLiffITTicket: mocks.createLiffITTicket,
}));
vi.mock("@/modules/auth/client", () => ({ useAuth: () => ({ user: { id: "1" } }) }));

import { LiffApiError } from "@/modules/line/client";
import { EmailRequestHistory } from "./email-request/EmailRequestHistory";
import { ITTicketSelfService } from "./ITTicketSelfService";
import { LiffITApp } from "../liff/LiffITApp";

const CAPABILITIES = {
    canReadOwnTickets: true,
    canReadAllTickets: false,
    canCreateOwnTickets: true,
    canCommentOwnTickets: true,
    canCommentAllTickets: false,
    canManageTickets: false,
    canReadAnalytics: false,
};

interface PageRequest {
    readonly page: number;
    /** Answers with one row named `label`. */
    readonly succeed: (label: string) => Promise<void>;
    readonly fail: () => Promise<void>;
}

let requests: PageRequest[] = [];
const ERROR = "ขัดข้องชั่วคราว";

function ticket(id: number, title: string) {
    return {
        id, title, type: "INCIDENT", description: "รายละเอียด", status: "OPEN", resolvedAt: null,
        createdAt: "2026-09-25T02:00:00.000Z", updatedAt: "2026-09-25T02:00:00.000Z",
    };
}

function emailRequest(id: number, thaiName: string) {
    return {
        id, thaiName, englishName: "Test User", phone: "0812345678", nickname: "", position: "เจ้าหน้าที่",
        department: "บัญชี", replyEmail: "test@example.com", documentSystemDecision: "UNDECIDED",
        sharedDriveDecision: "UNDECIDED", sharedDriveAccess: [], createdAt: "2026-09-01T00:00:00.000Z",
    };
}

const pagination = (page: number) => ({ page, limit: 10, total: 25, totalPages: 3 });

/** Leaves the request open until the test answers it. */
function open<T>(page: number, success: (label: string) => T, failure: () => T | Error): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        requests.push({
            page,
            succeed: async (label) => { await act(async () => resolve(success(label))); },
            fail: async () => {
                const answer = failure();
                await act(async () => answer instanceof Error ? reject(answer) : resolve(answer));
            },
        });
    });
}

interface Surface {
    readonly name: string;
    readonly element: ReactElement;
    readonly firstLoad: string;
    readonly total: RegExp;
    readonly retry: string;
}

const SURFACES: readonly Surface[] = [
    {
        name: "Dashboard requests",
        element: <ITTicketSelfService capabilities={CAPABILITIES} embedded />,
        firstLoad: "กำลังโหลดคำขอ",
        total: /ทั้งหมด 25 รายการ/,
        retry: "ลองอีกครั้ง",
    },
    {
        name: "LIFF requests",
        element: <LiffITApp />,
        firstLoad: "กำลังโหลดรายการคำขอ",
        total: /ทั้งหมด 25 รายการ/,
        retry: "โหลดรายการอีกครั้ง",
    },
    {
        name: "new employee requests",
        element: <EmailRequestHistory />,
        firstLoad: "กำลังโหลดประวัติคำร้องพนักงานใหม่",
        total: /25 รายการ/,
        retry: "โหลดใหม่",
    },
];

const latest = (): PageRequest => {
    const request = requests.at(-1);
    if (!request) throw new Error("Expected a list request");
    return request;
};
const next = (): HTMLElement => screen.getByRole("button", { name: "ถัดไป" });
const previous = (): HTMLElement => screen.getByRole("button", { name: "ก่อนหน้า" });
const rows = (label: string): HTMLElement[] => screen.queryAllByText(new RegExp(label));
const busyArea = (label: string): Element | null | undefined => rows(label)[0]?.closest("[aria-busy]");
const expectPage = (page: number): void => {
    expect(screen.getByText((_content, element) =>
        element?.tagName === "SPAN" && new RegExp(`^หน้า ${page} (จาก|/) 3$`).test(element.textContent ?? "")))
        .toBeInTheDocument();
};

beforeEach(() => {
    requests = [];
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
        const page = Number(new URL(String(input), "http://localhost").searchParams.get("page"));
        return open(
            page,
            (label) => Response.json({ success: true, tickets: [ticket(page, label)], pagination: pagination(page) }),
            () => Response.json({ error: ERROR }, { status: 503 }),
        );
    }));
    mocks.fetchLiffITTickets.mockImplementation((page: number) => open<unknown>(
        page,
        (label) => ({ tickets: [ticket(page, label)], pagination: pagination(page) }),
        () => new LiffApiError(ERROR, 503),
    ));
    mocks.apiGet.mockImplementation((url: string) => {
        const page = Number(new URL(url, "http://localhost").searchParams.get("page"));
        return open<unknown>(
            page,
            (label) => ({ success: true, data: { emailRequests: [emailRequest(page, label)], pagination: pagination(page) } }),
            () => ({ success: false, error: ERROR }),
        );
    });
});

afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    vi.unstubAllGlobals();
});

describe.each(SURFACES)("$name list", ({ element, firstLoad, total, retry }) => {
    async function renderFirstPage(): Promise<void> {
        render(element);
        await latest().succeed("แถวหน้าหนึ่ง");
    }

    it("shows the skeleton only for the first load", async () => {
        render(element);
        expect(screen.getByRole("status", { name: firstLoad })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ถัดไป" })).not.toBeInTheDocument();

        await latest().succeed("แถวหน้าหนึ่ง");
        expect(screen.queryByRole("status", { name: firstLoad })).not.toBeInTheDocument();
        expect(busyArea("แถวหน้าหนึ่ง")).toHaveAttribute("aria-busy", "false");

        fireEvent.click(next());
        expect(screen.queryByRole("status", { name: firstLoad })).not.toBeInTheDocument();
    });

    it("keeps the rows, the total, the page buttons and the focus while a page loads", async () => {
        await renderFirstPage();
        const pressed = next();
        pressed.focus();
        fireEvent.click(pressed);

        expect(latest().page).toBe(2);
        expect(busyArea("แถวหน้าหนึ่ง")).toHaveAttribute("aria-busy", "true");
        expect(busyArea("แถวหน้าหนึ่ง")).toHaveClass("opacity-60");
        expect(screen.getByText(total)).toBeInTheDocument();
        expectPage(2);
        expect(next()).toBe(pressed);
        expect(pressed).toBeEnabled();
        expect(pressed).toHaveFocus();

        await latest().succeed("แถวหน้าสอง");
        expect(rows("แถวหน้าหนึ่ง")).toHaveLength(0);
        expect(busyArea("แถวหน้าสอง")).toHaveAttribute("aria-busy", "false");
        expect(pressed).toHaveFocus();
    });

    it("keeps the focus on the button that reached the last page, which then does nothing", async () => {
        await renderFirstPage();
        expect(previous()).toHaveAttribute("aria-disabled", "true");
        const pressed = next();
        pressed.focus();
        fireEvent.click(pressed);
        await latest().succeed("แถวหน้าสอง");
        fireEvent.click(pressed);
        await latest().succeed("แถวหน้าสาม");

        expect(next()).toBe(pressed);
        // A `disabled` button loses the focus in browsers; jsdom would not show that.
        expect(pressed).toBeEnabled();
        expect(pressed).toHaveAttribute("aria-disabled", "true");
        expect(pressed).toHaveFocus();
        fireEvent.click(pressed);
        expect(requests).toHaveLength(3);
        expectPage(3);
    });

    it("shows the error without the previous rows, and the page buttons lead back", async () => {
        await renderFirstPage();
        fireEvent.click(next());
        await latest().fail();

        expect(screen.getByRole("alert")).toHaveTextContent(ERROR);
        expect(rows("แถวหน้าหนึ่ง")).toHaveLength(0);
        expect(screen.getByText(total)).toBeInTheDocument();
        expectPage(2);

        fireEvent.click(previous());
        expect(latest().page).toBe(1);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expectPage(1);
        await latest().succeed("แถวหน้าหนึ่งใหม่");
        expect(rows("แถวหน้าหนึ่งใหม่")).not.toHaveLength(0);
    });

    it("retries the failed page and keeps the focus in the list", async () => {
        await renderFirstPage();
        fireEvent.click(next());
        await latest().fail();
        const button = screen.getByRole("button", { name: retry });
        button.focus();
        fireEvent.click(button);

        expect(latest().page).toBe(2);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(document.activeElement).toHaveAttribute("tabindex", "-1");
        await latest().succeed("แถวหน้าสอง");
        expect(busyArea("แถวหน้าสอง")).toHaveAttribute("aria-busy", "false");
    });

    it("recovers from a failed first load", async () => {
        render(element);
        await latest().fail();
        expect(screen.getByRole("alert")).toHaveTextContent(ERROR);
        expect(screen.queryByRole("button", { name: "ถัดไป" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: retry }));
        expect(screen.getByRole("status", { name: firstLoad })).toBeInTheDocument();
        await latest().succeed("แถวหน้าหนึ่ง");
        expect(rows("แถวหน้าหนึ่ง")).not.toHaveLength(0);
    });

    it("follows two fast clicks and ignores the answers of the page between", async () => {
        await renderFirstPage();
        fireEvent.click(next());
        fireEvent.click(next());
        const [, second, third] = requests;
        expect([second?.page, third?.page]).toEqual([2, 3]);
        expectPage(3);

        await third?.succeed("แถวหน้าสาม");
        await second?.succeed("แถวหน้าสองที่มาช้า");
        expect(rows("แถวหน้าสองที่มาช้า")).toHaveLength(0);
        expect(busyArea("แถวหน้าสาม")).toHaveAttribute("aria-busy", "false");
        expectPage(3);
    });

    it("ignores a late failure of a replaced page", async () => {
        await renderFirstPage();
        fireEvent.click(next());
        fireEvent.click(previous());
        const [, second, again] = requests;
        expect(again?.page).toBe(1);
        await second?.fail();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(busyArea("แถวหน้าหนึ่ง")).toHaveAttribute("aria-busy", "true");
        await again?.succeed("แถวหน้าหนึ่งใหม่");
        expectPage(1);
        expect(busyArea("แถวหน้าหนึ่งใหม่")).toHaveAttribute("aria-busy", "false");
    });
});

describe("refresh and new requests", () => {
    it("keeps the new employee requests and the focus while a refresh loads, and sends it once", async () => {
        render(<EmailRequestHistory />);
        await latest().succeed("แถวเดิม");
        const refresh = screen.getByRole("button", { name: "รีเฟรชประวัติคำร้องพนักงานใหม่" });
        refresh.focus();
        fireEvent.click(refresh);
        fireEvent.click(refresh);

        expect(requests).toHaveLength(2);
        expect(latest().page).toBe(1);
        expect(busyArea("แถวเดิม")).toHaveAttribute("aria-busy", "true");
        expect(refresh).toBeEnabled();
        expect(refresh).toHaveAttribute("aria-disabled", "true");
        expect(refresh).toHaveFocus();
        await latest().succeed("แถวใหม่");
        expect(rows("แถวเดิม")).toHaveLength(0);
        expect(refresh).toHaveAttribute("aria-disabled", "false");
    });

    it("returns LIFF to page 1 after a new request and keeps the old rows until it loads", async () => {
        mocks.createLiffITTicket.mockResolvedValue(ticket(90, "คำขอใหม่"));
        render(<LiffITApp />);
        await latest().succeed("แถวหน้าหนึ่ง");
        fireEvent.click(next());
        await latest().succeed("แถวหน้าสอง");

        fireEvent.click(screen.getByRole("button", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" }));
        fireEvent.change(screen.getByRole("textbox", { name: "หัวข้อ" }), { target: { value: "คำขอใหม่" } });
        fireEvent.change(screen.getByRole("textbox", { name: "รายละเอียด" }), { target: { value: "รายละเอียด" } });
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" })); });
        await screen.findByText("ส่งคำขอ #90 เรียบร้อยแล้ว");

        expect(latest().page).toBe(1);
        expectPage(1);
        expect(busyArea("แถวหน้าสอง")).toHaveAttribute("aria-busy", "true");
        await latest().succeed("คำขอใหม่ที่โหลดแล้ว");
        expect(rows("แถวหน้าสอง")).toHaveLength(0);
    });
});
