import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ITOperatorTicket, ITOperatorTicketList } from "../../contracts";
import { ITTicketOperatorQueue } from "./ITTicketOperatorQueue";
import { formatITTicketDate } from "./ticket-presentation";
import type { ITOperatorQueueFilters } from "./operator-queue-url";

const NOW = Date.parse("2026-12-22T05:00:00.000Z");
const COUNTS = { unclaimed: 3, mine: 2, waitingRequester: 1, awaitingClosure: 4, active: 6 };
const REFERENCE = {
    categories: [{ id: 4, key: "PRINTER", name: "เครื่องพิมพ์" }],
    assignableOperators: [{ userId: 51, employeeId: 91, displayName: "สมชาย ใจดี" }],
};

function buildTicket(overrides: Partial<ITOperatorTicket> = {}): ITOperatorTicket {
    const id = overrides.id ?? 19;
    return {
        id,
        type: "INCIDENT",
        title: `งานหมายเลข ${id}`,
        description: "",
        status: "OPEN",
        priority: "P2",
        triagedAt: "2026-12-20T05:00:00.000Z",
        isTriaged: true,
        triagedBy: { userId: 51, displayName: "สมชาย ใจดี" },
        requester: { userId: 41, displayName: "อารี ใจเย็น", departmentId: 9, departmentNameSnapshot: "การเงิน" },
        assignee: null,
        needsAssignee: !overrides.assignee && overrides.status !== "RESOLVED",
        category: null,
        version: 1,
        createdAt: "2026-12-20T05:00:00.000Z",
        updatedAt: "2026-12-21T05:00:00.000Z",
        resolvedAt: null,
        latestRequesterMessage: null,
        ...overrides,
    };
}

function json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), { status });
}

function page(
    tickets: readonly ITOperatorTicket[],
    overrides: Partial<ITOperatorTicketList> = {},
): Response {
    return json({ success: true, tickets, nextCursor: null, limit: 25, viewCounts: COUNTS, ...overrides });
}

interface QueueRequest {
    readonly params: Readonly<Record<string, string>>;
    readonly respond: (response: Response) => Promise<void>;
}

const fetchMock = vi.fn<typeof fetch>();
const onChange = vi.fn<(next: ITOperatorQueueFilters, history: "push" | "replace") => void>();
let requests: QueueRequest[] = [];
let setExternalFilters: (filters: ITOperatorQueueFilters) => void = () => undefined;

/** Answers list requests from `answer`; `null` leaves the request pending in `requests`. */
function answerQueue(answer: (params: Readonly<Record<string, string>>) => Response | null): void {
    fetchMock.mockImplementation((input) => {
        const url = new URL(String(input), "http://localhost");
        if (url.pathname.endsWith("/reference")) return Promise.resolve(json({ success: true, ...REFERENCE }));
        const params = Object.fromEntries(url.searchParams);
        return new Promise<Response>((resolve) => {
            requests.push({
                params,
                respond: async (response) => {
                    await act(async () => resolve(response));
                },
            });
            const response = answer(params);
            if (response) resolve(response);
        });
    });
}

function Harness({ initial }: { readonly initial: ITOperatorQueueFilters }): ReactElement {
    const [filters, setFilters] = useState(initial);
    useEffect(() => {
        setExternalFilters = setFilters;
    }, []);
    return (
        <ITTicketOperatorQueue
            embedded
            filters={filters}
            onFiltersChange={(next, history) => {
                onChange(next, history);
                setFilters(next);
            }}
        />
    );
}

async function flush(): Promise<void> {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
    });
}

async function advance(ms: number): Promise<void> {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

async function renderQueue(initial: ITOperatorQueueFilters = { status: "ACTIVE" }): Promise<void> {
    render(<Harness initial={initial} />);
    await flush();
}

function hasTicket(id: number): boolean {
    return screen.queryAllByRole("link", { name: new RegExp(`งานหมายเลข ${id}(?!\\d)`) }).length > 0;
}

function resultRegion(id: number): HTMLElement | null {
    return screen.getAllByRole("link", { name: new RegExp(`งานหมายเลข ${id}(?!\\d)`) })[0].closest("[aria-busy]");
}

function setVisibility(state: DocumentVisibilityState): void {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
    act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
    });
}

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    requests = [];
    onChange.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "visibilityState");
});

describe("IT operator queue search", () => {
    const searchInput = (): HTMLElement => screen.getByRole("searchbox", { name: "ค้นหา Ticket" });
    const type = (value: string): void => {
        fireEvent.change(searchInput(), { target: { value } });
    };

    beforeEach(() => answerQueue(() => page([buildTicket()])));

    it("applies one trimmed search after the debounce, replaces history, and keeps focus", async () => {
        await renderQueue({ status: "RESOLVED", priority: "P1" });
        const input = searchInput();
        input.focus();
        type("จ");
        await advance(200);
        type("จอ ");
        await advance(299);
        expect(onChange).not.toHaveBeenCalled();
        await advance(1);

        expect(onChange).toHaveBeenCalledExactlyOnceWith(
            { status: "RESOLVED", priority: "P1", search: "จอ" },
            "replace",
        );
        expect(requests.at(-1)?.params).toEqual({ status: "RESOLVED", priority: "P1", search: "จอ" });
        expect(searchInput()).toBe(input);
        expect(input).toHaveFocus();
        expect(input).toHaveValue("จอ ");
    });

    it("omits an emptied search from the filters and the request", async () => {
        await renderQueue({ status: "ACTIVE", search: "จอ" });
        type("  ");
        await advance(300);
        expect(onChange).toHaveBeenCalledExactlyOnceWith({ status: "ACTIVE" }, "replace");
        expect(requests.at(-1)?.params).toEqual({ status: "ACTIVE" });
    });

    it("follows an external URL change and never writes the stale draft back", async () => {
        await renderQueue({ status: "ACTIVE", search: "เดิม" });
        type("กำลังพิมพ์");
        await advance(200);
        act(() => setExternalFilters({ status: "ACTIVE", search: "จากลิงก์" }));
        expect(searchInput()).toHaveValue("จากลิงก์");
        await advance(1_000);
        expect(onChange).not.toHaveBeenCalled();
        expect(searchInput()).toHaveValue("จากลิงก์");

        act(() => setExternalFilters({ status: "ACTIVE" }));
        await advance(1_000);
        expect(searchInput()).toHaveValue("");
        expect(onChange).not.toHaveBeenCalled();
    });

    it("keeps newer typing when the URL catches up with an older or skipped search", async () => {
        const applied: ITOperatorQueueFilters[] = [];
        const { rerender } = render(
            <ITTicketOperatorQueue filters={{ status: "ACTIVE" }} onFiltersChange={(next) => applied.push(next)} />,
        );
        await flush();
        const showUrl = async (search: string): Promise<void> => {
            rerender(
                <ITTicketOperatorQueue
                    filters={{ status: "ACTIVE", search }}
                    onFiltersChange={(next) => applied.push(next)}
                />,
            );
            await advance(300);
        };
        type("a");
        await advance(300);
        type("ab");
        await advance(300);
        type("abc");
        await advance(300);
        expect(applied.map(({ search }) => search)).toEqual(["a", "ab", "abc"]);

        await showUrl("a");
        expect(searchInput()).toHaveValue("abc");
        await showUrl("abc");
        expect(searchInput()).toHaveValue("abc");
        expect(applied).toHaveLength(3);
        // The URL now shows a search nobody is waiting for: the user went back.
        await showUrl("ab");
        expect(searchInput()).toHaveValue("ab");
        expect(applied).toHaveLength(3);
    });

    it("waits for the end of an IME composition", async () => {
        await renderQueue();
        const input = searchInput();
        fireEvent.compositionStart(input);
        type("จอภ");
        await advance(1_000);
        expect(onChange).not.toHaveBeenCalled();
        type("จอภาพ");
        fireEvent.compositionEnd(input);
        await advance(300);
        expect(onChange).toHaveBeenCalledExactlyOnceWith({ status: "ACTIVE", search: "จอภาพ" }, "replace");
    });

    it("explains the term limit instead of sending a request the API rejects", async () => {
        await renderQueue();
        type("a b c d e f");
        await advance(300);
        expect(onChange).not.toHaveBeenCalled();
        expect(searchInput()).toBeInvalid();
        expect(screen.getByText("ค้นหาได้ครั้งละไม่เกิน 5 คำ")).toBeInTheDocument();
        type("a b c d e");
        await advance(300);
        expect(searchInput()).toBeValid();
        expect(onChange).toHaveBeenCalledOnce();
    });
});

describe("IT operator queue loading and refresh", () => {
    it("keeps the previous rows busy during a search, a filter change and a manual refresh", async () => {
        answerQueue(() => null);
        await renderQueue();
        expect(screen.getByRole("status", { name: "กำลังโหลดคิว IT Ticket" })).toBeInTheDocument();
        await requests[0].respond(page([buildTicket({ id: 1 })], { nextCursor: "next" }));
        expect(resultRegion(1)).toHaveAttribute("aria-busy", "false");

        const startReload = [
            () => act(() => setExternalFilters({ status: "ACTIVE", search: "จอ" })),
            () => act(() => setExternalFilters({ status: "ACTIVE", search: "จอ", priority: "P1" })),
            () => fireEvent.click(screen.getByRole("button", { name: "โหลดข้อมูลใหม่" })),
        ];
        for (const [index, start] of startReload.entries()) {
            const previousId = index + 1;
            start();
            expect(resultRegion(previousId)).toHaveAttribute("aria-busy", "true");
            expect(screen.getByRole("button", { name: "โหลดรายการถัดไป" })).toBeDisabled();
            expect(screen.queryByRole("status", { name: "กำลังโหลดคิว IT Ticket" })).not.toBeInTheDocument();
            await requests[index + 1].respond(page([buildTicket({ id: previousId + 1 })], { nextCursor: "next" }));
            expect(hasTicket(previousId)).toBe(false);
            expect(resultRegion(previousId + 1)).toHaveAttribute("aria-busy", "false");
            expect(screen.getByRole("button", { name: "โหลดรายการถัดไป" })).toBeEnabled();
        }
    });

    it("shows the skeleton instead of another view's rows", async () => {
        answerQueue(() => null);
        await renderQueue();
        await requests[0].respond(page([buildTicket({ id: 1 })]));
        act(() => setExternalFilters({ status: "RESOLVED" }));
        expect(hasTicket(1)).toBe(false);
        expect(screen.getByRole("status", { name: "กำลังโหลดคิว IT Ticket" })).toBeInTheDocument();
    });

    it("discards a list response that arrives after its filters were replaced", async () => {
        answerQueue(() => null);
        await renderQueue();
        act(() => setExternalFilters({ status: "ACTIVE", search: "ใหม่" }));
        await requests[1].respond(page([buildTicket({ id: 2 })]));
        await requests[0].respond(page([buildTicket({ id: 1 })]));
        expect(hasTicket(2)).toBe(true);
        expect(hasTicket(1)).toBe(false);
    });

    it("recovers when a failed filter set is opened again", async () => {
        let failing = true;
        answerQueue(({ search }) => search && failing ? json({}, 500) : page([buildTicket({ id: 1 })]));
        await renderQueue({ status: "ACTIVE", search: "จอ" });
        expect(screen.getByRole("alert")).toBeInTheDocument();
        act(() => setExternalFilters({ status: "ACTIVE" }));
        await flush();
        failing = false;
        act(() => setExternalFilters({ status: "ACTIVE", search: "จอ" }));
        await flush();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(hasTicket(1)).toBe(true);
    });

    it("refreshes in the background when the tab becomes visible after 60 seconds", async () => {
        answerQueue(() => null);
        await renderQueue();
        await requests[0].respond(page([buildTicket({ id: 1 })]));

        await advance(60_000);
        setVisibility("visible");
        expect(requests).toHaveLength(1);

        await advance(1);
        setVisibility("hidden");
        expect(requests).toHaveLength(1);
        setVisibility("visible");
        setVisibility("visible");
        expect(requests).toHaveLength(2);
        expect(resultRegion(1)).toHaveAttribute("aria-busy", "false");
        await requests[1].respond(page([buildTicket({ id: 2 })]));
        expect(hasTicket(2)).toBe(true);

        // The background load restarts the 60 seconds.
        setVisibility("visible");
        expect(requests).toHaveLength(2);
    });

    it("keeps the rows and stays silent when the background refresh fails", async () => {
        let calls = 0;
        answerQueue(() => {
            calls += 1;
            return calls === 1 ? page([buildTicket({ id: 1 })]) : json({}, 500);
        });
        await renderQueue();
        await advance(61_000);
        setVisibility("visible");
        await flush();
        expect(calls).toBe(2);
        expect(hasTicket(1)).toBe(true);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("does not refresh in the background after another page was loaded", async () => {
        answerQueue(({ cursor }) => cursor
            ? page([buildTicket({ id: 2 })])
            : page([buildTicket({ id: 1 })], { nextCursor: "next" }));
        await renderQueue();
        fireEvent.click(screen.getByRole("button", { name: "โหลดรายการถัดไป" }));
        await flush();
        expect(hasTicket(2)).toBe(true);
        await advance(120_000);
        setVisibility("visible");
        expect(requests).toHaveLength(2);
    });

    it("lets a load-more win over a background refresh that is still running", async () => {
        answerQueue(() => null);
        await renderQueue();
        await requests[0].respond(page([buildTicket({ id: 1 })], { nextCursor: "next" }));
        await advance(61_000);
        setVisibility("visible");
        fireEvent.click(screen.getByRole("button", { name: "โหลดรายการถัดไป" }));
        await requests[1].respond(page([buildTicket({ id: 9 })]));
        expect(hasTicket(9)).toBe(false);
        await requests[2].respond(page([buildTicket({ id: 2 })]));
        expect(hasTicket(2)).toBe(true);
        expect(hasTicket(1)).toBe(true);
    });
});

describe("IT operator queue Ticket links", () => {
    it("carries the filters, and stays plain for the default queue", async () => {
        answerQueue(() => page([buildTicket({ id: 7 })]));
        await renderQueue();
        for (const link of screen.getAllByRole("link", { name: /งานหมายเลข 7/ })) {
            expect(link).toHaveAttribute("href", "/dashboard/it/queue/7");
        }
        act(() => setExternalFilters({ status: "RESOLVED", search: "vpn" }));
        await flush();
        for (const link of screen.getAllByRole("link", { name: /งานหมายเลข 7/ })) {
            expect(link).toHaveAttribute("href", "/dashboard/it/queue/7?queueStatus=RESOLVED&queueSearch=vpn");
        }
    });
});

describe("IT operator queue views and filters", () => {
    const view = (name: string): HTMLElement =>
        within(screen.getByRole("group", { name: "มุมมองคิว Ticket" })).getByRole("button", { name });
    const filterButton = (): HTMLElement => screen.getByRole("button", { name: /^ตัวกรองเพิ่มเติม/ });
    const chip = (label: string): HTMLElement => screen.getByRole("button", { name: `ล้างตัวกรอง ${label}` });
    const chipLabels = (): string[] => screen.queryAllByRole("button", { name: /^ล้างตัวกรอง / })
        .map((button) => button.textContent ?? "");
    const select = async (label: string, value: string): Promise<void> => {
        fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
        await flush();
    };

    beforeEach(() => answerQueue(() => page([buildTicket()], { nextCursor: "next" })));

    it("shows every view with its count and keeps the counts while another view loads", async () => {
        await renderQueue();
        const names = ["รอรับงาน 3 รายการ", "งานของฉัน 2 รายการ", "รอผู้แจ้ง 1 รายการ", "รอปิดงาน 4 รายการ",
            "งานที่เปิดอยู่ทั้งหมด 6 รายการ", "ประวัติ"];
        const buttons = (): HTMLElement[] =>
            within(screen.getByRole("group", { name: "มุมมองคิว Ticket" })).getAllByRole("button");
        expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual(names);
        expect(buttons().filter((button) => button.getAttribute("aria-pressed") === "true"))
            .toEqual([view("งานที่เปิดอยู่ทั้งหมด 6 รายการ")]);

        answerQueue(() => null);
        fireEvent.click(view("รอปิดงาน 4 รายการ"));
        expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual(names);
        expect(view("รอปิดงาน 4 รายการ")).toHaveAttribute("aria-pressed", "true");
    });

    it("selects a view by pushing its status and assignment, keeping the other filters and restarting paging", async () => {
        await renderQueue({
            status: "ACTIVE", type: "INCIDENT", priority: "P1", triageState: "TRIAGED", categoryId: 4,
            search: "จอ", assignmentState: "ASSIGNED", assigneeUserId: 51,
        });
        fireEvent.click(screen.getByRole("button", { name: "โหลดรายการถัดไป" }));
        await flush();
        const kept = { type: "INCIDENT", priority: "P1", triageState: "TRIAGED", categoryId: 4, search: "จอ" };

        fireEvent.click(view("งานของฉัน 2 รายการ"));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith(
            { ...kept, status: "ACTIONABLE", assignmentState: "ASSIGNED", assigneeUserId: "me" }, "push");
        expect(requests.at(-1)?.params).toMatchObject({ status: "ACTIONABLE", assigneeUserId: "me", search: "จอ" });
        expect(requests.at(-1)?.params).not.toHaveProperty("cursor");

        fireEvent.click(view("รอรับงาน 3 รายการ"));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith(
            { ...kept, status: "ACTIONABLE", assignmentState: "UNASSIGNED" }, "push");
        fireEvent.click(view("ประวัติ"));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith({ ...kept, status: "HISTORY" }, "push");

        const calls = onChange.mock.calls.length;
        fireEvent.click(view("ประวัติ"));
        expect(onChange).toHaveBeenCalledTimes(calls);
    });

    it("starts with a closed panel, even with active filters, and shows them as chips", async () => {
        await renderQueue({ status: "ALL", type: "INCIDENT", priority: "P1", categoryId: 4, triageState: "UNTRIAGED",
            assignmentState: "ASSIGNED", assigneeUserId: 51 });
        const panel = document.getElementById(filterButton().getAttribute("aria-controls") ?? "");
        expect(filterButton()).toHaveAttribute("aria-expanded", "false");
        expect(panel).not.toBeVisible();
        expect(filterButton()).toHaveTextContent("6");
        expect(chipLabels()).toEqual([
            "สถานะ: ทุกสถานะ",
            "ประเภท: ปัญหาที่พบ",
            "หมวดหมู่: เครื่องพิมพ์",
            "Priority: P1 — สูง",
            "การประเมิน: ยังไม่ประเมิน",
            "ผู้รับผิดชอบ: สมชาย ใจดี",
        ]);
        fireEvent.click(filterButton());
        expect(filterButton()).toHaveAttribute("aria-expanded", "true");
        expect(panel).toBeVisible();
    });

    it("applies every select at once without an apply button", async () => {
        await renderQueue();
        fireEvent.click(filterButton());
        const expected: Record<string, unknown> = { status: "ACTIVE" };
        for (const [label, value, change] of [
            ["ประเภท", "SUGGESTION", { type: "SUGGESTION" }],
            ["หมวดหมู่", "4", { categoryId: 4 }],
            ["Priority", "P3", { priority: "P3" }],
            ["การประเมิน", "UNTRIAGED", { triageState: "UNTRIAGED" }],
            ["ผู้รับผิดชอบ", "UNASSIGNED", { assignmentState: "UNASSIGNED" }],
        ] as const) {
            await select(label, value);
            Object.assign(expected, change);
            expect(onChange).toHaveBeenLastCalledWith(expected, "push");
        }
        await select("ผู้รับผิดชอบ", "51");
        expect(onChange).toHaveBeenLastCalledWith(
            { ...expected, assignmentState: "ASSIGNED", assigneeUserId: 51 }, "push");
        await select("หมวดหมู่", "");
        expect(onChange.mock.lastCall?.[0]).not.toHaveProperty("categoryId");
    });

    it("hides the assignee select where the view fixes it and keeps an unlisted operator selectable", async () => {
        await renderQueue({ status: "ACTIVE", assignmentState: "ASSIGNED", assigneeUserId: 999 });
        fireEvent.click(filterButton());
        const assignee = screen.getByRole("combobox", { name: "ผู้รับผิดชอบ" });
        expect(assignee).toHaveValue("999");
        expect(assignee).toHaveDisplayValue("ผู้รับผิดชอบที่ไม่อยู่ในรายการ");
        for (const name of ["รอรับงาน 3 รายการ", "งานของฉัน 2 รายการ"]) {
            fireEvent.click(view(name));
            await flush();
            expect(screen.queryByRole("combobox", { name: "ผู้รับผิดชอบ" })).not.toBeInTheDocument();
            expect(chipLabels()).toEqual([]);
        }
    });

    it("removes one chip at a time and moves focus to the next chip, then to the filter button", async () => {
        await renderQueue({ status: "ALL", type: "INCIDENT", priority: "P1", search: "จอ" });
        chip("สถานะ: ทุกสถานะ").focus();
        fireEvent.click(chip("สถานะ: ทุกสถานะ"));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith(
            { status: "ACTIVE", type: "INCIDENT", priority: "P1", search: "จอ" }, "push");
        expect(chip("ประเภท: ปัญหาที่พบ")).toHaveFocus();

        fireEvent.click(chip("ประเภท: ปัญหาที่พบ"));
        await flush();
        expect(chip("Priority: P1 — สูง")).toHaveFocus();
        expect(screen.queryByRole("button", { name: "ล้างทั้งหมด" })).not.toBeInTheDocument();
        fireEvent.click(chip("Priority: P1 — สูง"));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith({ status: "ACTIVE", search: "จอ" }, "push");
        expect(chipLabels()).toEqual([]);
        expect(filterButton()).toHaveFocus();
    });

    it("clears every filter and the search, including text that was not applied yet, and keeps the view", async () => {
        await renderQueue({ status: "RESOLVED", type: "INCIDENT", priority: "P1" });
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ยังไม่ได้ค้น" } });
        fireEvent.click(screen.getByRole("button", { name: "ล้างทั้งหมด" }));
        await advance(1_000);
        expect(onChange).toHaveBeenCalledExactlyOnceWith({ status: "RESOLVED" }, "push");
        expect(screen.getByRole("searchbox")).toHaveValue("");
        expect(filterButton()).toHaveFocus();
    });
});

describe("IT operator queue heading", () => {
    const heading = (): HTMLElement => screen.getByRole("heading", { level: 2 });

    it("uses the view total only without a search or an extra filter", async () => {
        answerQueue(({ cursor }) => cursor
            ? page([buildTicket({ id: 2 })])
            : page([buildTicket({ id: 1 })], { nextCursor: "next" }));
        await renderQueue();
        expect(heading()).toHaveTextContent(/^งานที่เปิดอยู่ทั้งหมด · 6 รายการ$/);

        act(() => setExternalFilters({ status: "ACTIVE", priority: "P2" }));
        await flush();
        expect(heading()).toHaveTextContent(/^งานที่เปิดอยู่ทั้งหมด · แสดง 1 รายการยังมีรายการถัดไป$/);
        fireEvent.click(screen.getByRole("button", { name: "โหลดรายการถัดไป" }));
        await flush();
        expect(heading()).toHaveTextContent(/^งานที่เปิดอยู่ทั้งหมด · แสดง 2 รายการ$/);

        act(() => setExternalFilters({ status: "HISTORY" }));
        await flush();
        expect(heading()).toHaveTextContent(/^ประวัติ · แสดง 1 รายการยังมีรายการถัดไป$/);
        act(() => setExternalFilters({ status: "ALL", search: "จอ" }));
        await flush();
        expect(heading()).toHaveTextContent(/^ผลการค้นหา · แสดง 1 รายการยังมีรายการถัดไป$/);
        expect(screen.getByText("เรียงตาม Priority แล้วงานเก่าก่อน")).toBeInTheDocument();
    });

    it("announces each completed load once, even when the result is the same", async () => {
        answerQueue(() => page([buildTicket()]));
        await renderQueue();
        const announcement = (): HTMLElement =>
            screen.getByText("งานที่เปิดอยู่ทั้งหมด · 6 รายการ", { selector: "[role=status] > span" });
        const first = announcement();
        fireEvent.click(screen.getByRole("button", { name: "โหลดข้อมูลใหม่" }));
        expect(announcement()).toBe(first);
        await flush();
        expect(announcement()).not.toBe(first);
    });
});

describe("IT operator queue history", () => {
    const finished = [
        buildTicket({ id: 1, priority: "P3", status: "CLOSED", updatedAt: "2026-12-22T03:00:00.000Z" }),
        buildTicket({ id: 2, priority: "P0", status: "CANCELLED", updatedAt: "2026-12-22T02:00:00.000Z" }),
        buildTicket({ id: 3, priority: "P3", status: "CLOSED", updatedAt: "2026-12-22T01:00:00.000Z" }),
    ];
    const titles = (container: HTMLElement): (string | null)[] =>
        within(container).getAllByRole("link").map((link) => link.textContent);

    it.each(["HISTORY", "CLOSED", "CANCELLED"] as const)("shows %s as one list in server order with the priority on each row", async (status) => {
        answerQueue(() => page(finished));
        await renderQueue({ status });

        expect(screen.getByText("เรียงตามอัปเดตล่าสุด")).toBeInTheDocument();
        expect(screen.queryByText("เรียงตาม Priority แล้วงานเก่าก่อน")).not.toBeInTheDocument();
        const table = screen.getByRole("table");
        const cards = screen.getByRole("list");
        const expected = ["งานหมายเลข 1", "งานหมายเลข 2", "งานหมายเลข 3"];
        expect(titles(table)).toEqual(expected);
        expect(titles(cards)).toEqual(expected);
        expect(table.querySelectorAll("tbody")).toHaveLength(1);
        expect(within(table).queryByRole("rowheader")).not.toBeInTheDocument();
        expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
        for (const rows of [within(table).getAllByRole("row").slice(1), within(cards).getAllByRole("listitem")]) {
            expect(rows.map((row) => /P\d/.exec(row.textContent ?? "")?.[0])).toEqual(["P3", "P0", "P3"]);
        }
    });

    it.each(["ACTIVE", "RESOLVED", "ALL"] as const)("keeps the priority groups of %s", async (status) => {
        answerQueue(() => page([buildTicket({ id: 1, priority: "P0" }), buildTicket({ id: 2, priority: "P2" })]));
        await renderQueue({ status });
        expect(screen.getByText("เรียงตาม Priority แล้วงานเก่าก่อน")).toBeInTheDocument();
        expect(screen.getByRole("table").querySelectorAll("tbody")).toHaveLength(2);
        expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    });
});

describe("IT operator queue rows", () => {
    const untriaged = { isTriaged: false, triagedAt: null, triagedBy: null } as const;
    const tickets = [
        buildTicket({
            id: 1, priority: "P0", ...untriaged,
            requester: { userId: 41, displayName: "ชณิชา พลายเถื่อน (แป้ง)", departmentId: null, departmentNameSnapshot: null },
            category: { id: 9, key: "OLD", name: "ระบบเดิม", isActive: false },
        }),
        buildTicket({ id: 2, priority: "P2", assignee: { userId: 51, displayName: "ยิ่งยศ จิตรภักดี" } }),
        buildTicket({
            id: 3, priority: "P2", status: "RESOLVED", ...untriaged, resolvedAt: "2026-12-22T02:00:00.000Z",
        }),
    ];
    const row = (id: number): HTMLElement => {
        const found = within(screen.getByRole("table")).getByRole("link", { name: `งานหมายเลข ${id}` }).closest("tr");
        if (found === null) throw new Error(`missing row ${id}`);
        return found;
    };
    const card = (id: number): HTMLElement => {
        const found = screen.getAllByRole("link", { name: `งานหมายเลข ${id}` })
            .map((link) => link.closest("li")).find((item) => item !== null);
        if (!found) throw new Error(`missing card ${id}`);
        return found;
    };
    const timeCell = (id: number): HTMLElement => within(row(id)).getAllByRole("cell")[3];

    beforeEach(() => answerQueue(() => page(tickets)));

    it("groups one table body per priority under four column headers", async () => {
        await renderQueue({ status: "ALL" });
        const table = screen.getByRole("table");
        expect(within(table).getAllByRole("columnheader").map(({ textContent }) => textContent))
            .toEqual(["Ticket", "สถานะ", "ผู้รับผิดชอบ", "เวลา"]);
        const headers = within(table).getAllByRole("rowheader");
        expect(headers.map(({ textContent }) => textContent)).toEqual(["P0 — วิกฤต", "P2 — ปกติ"]);
        for (const header of headers) {
            expect(header).toHaveAttribute("scope", "rowgroup");
            expect(header).toHaveAttribute("colspan", "4");
        }
        expect(headers.map((header) => within(header.closest("tbody") ?? table).getAllByRole("link").length))
            .toEqual([1, 2]);
        expect(screen.getAllByRole("heading", { level: 3 }).map(({ textContent }) => textContent))
            .toEqual(["P0 — วิกฤต", "P2 — ปกติ"]);
    });

    it("says in the table and the cards that the requester wrote last", async () => {
        const createdAt = "2026-12-21T03:00:00.000Z";
        answerQueue(() => page([
            buildTicket({ id: 1, ...untriaged, latestRequesterMessage: { createdAt, isReply: true } }),
            buildTicket({ id: 2, latestRequesterMessage: { createdAt, isReply: false } }),
            buildTicket({ id: 3 }),
        ]));
        await renderQueue({ status: "ALL" });
        for (const [id, label] of [[1, "ผู้แจ้งตอบแล้ว"], [2, "ผู้แจ้งส่งข้อความเพิ่ม"]] as const) {
            for (const container of [row(id), card(id)]) {
                const notice = within(container).getByText(label);
                expect(notice).toHaveAttribute("title", formatITTicketDate(createdAt));
                expect(notice).toHaveClass("whitespace-nowrap", "text-xs", "font-semibold", "text-status-info-strong");
            }
        }
        for (const container of [row(1), card(1)]) {
            const order = within(container).getByText("ผู้แจ้งตอบแล้ว")
                .compareDocumentPosition(within(container).getByText("ยังไม่ประเมิน Priority"));
            expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
        for (const container of [row(3), card(3)]) expect(container).not.toHaveTextContent(/ผู้แจ้งตอบแล้ว|ผู้แจ้งส่ง/);
        expect(within(screen.getByRole("table")).getAllByRole("columnheader")).toHaveLength(4);
    });

    it("warns under the name of an assignee who can no longer work, never in the history", async () => {
        const assignee = { userId: 77, displayName: "วิชัย ย้ายแล้ว" };
        answerQueue(() => page([
            buildTicket({ id: 1, status: "IN_PROGRESS", assignee, needsAssignee: true }),
            buildTicket({ id: 2, status: "IN_PROGRESS", assignee }),
            buildTicket({ id: 3, status: "CLOSED", assignee }),
        ]));
        await renderQueue({ status: "ALL" });
        for (const container of [row(1), card(1)]) {
            const warning = within(container).getByText("ดูแลงานต่อไม่ได้แล้ว");
            expect(warning).toHaveClass("whitespace-nowrap", "text-xs", "font-semibold", "text-status-warning-strong");
            expect(warning.parentElement?.textContent?.replace(/\u200b/g, "")).toBe("วิชัย ย้ายแล้วดูแลงานต่อไม่ได้แล้ว");
        }
        for (const id of [2, 3]) {
            for (const container of [row(id), card(id)]) {
                expect(container.textContent?.replace(/\u200b/g, "")).toContain("วิชัย ย้ายแล้ว");
                expect(container).not.toHaveTextContent("ดูแลงานต่อไม่ได้แล้ว");
            }
        }
    });

    it("shows the same facts in the table and the cards", async () => {
        await renderQueue({ status: "ALL" });
        for (const container of [row(1), card(1)]) {
            expect(container).toHaveTextContent("#1 · ชณิชา พลายเถื่อน (แป้ง) · ไม่ระบุแผนก");
            expect(container).toHaveTextContent("ปัญหาที่พบ");
            expect(container).toHaveTextContent("ระบบเดิม (ปิดใช้งาน)");
            expect(container).toHaveTextContent("รอรับเรื่อง");
            expect(container).toHaveTextContent("ยังไม่มีผู้รับผิดชอบ");
            expect(container).toHaveTextContent("ยังไม่ประเมิน Priority");
            expect(container).toHaveTextContent("2 วัน");
        }
        for (const container of [row(2), card(2)]) {
            expect(container).toHaveTextContent("ยิ่งยศ จิตรภักดี");
            expect(container).not.toHaveTextContent("ประเมิน");
        }
        // Untriaged, but no longer active work.
        expect(row(3)).not.toHaveTextContent("ประเมิน");
    });

    it("breaks names only between their parts and long titles anywhere above a minimum width", async () => {
        await renderQueue({ status: "ALL" });
        const nowrap = (element: HTMLElement): string[] =>
            Array.from(element.querySelectorAll("span.whitespace-nowrap"), ({ textContent }) => textContent ?? "");
        expect(nowrap(row(1))).toEqual(expect.arrayContaining(["ชณิชา", "พลายเถื่อน", "(แป้ง)", "ยังไม่มีผู้รับผิดชอบ"]));
        expect(nowrap(row(2))).toEqual(expect.arrayContaining(["ยิ่งยศ", "จิตรภักดี"]));
        const title = within(row(1)).getByRole("link");
        expect(title).toHaveClass("[overflow-wrap:anywhere]");
        expect(title.className).toMatch(/(^|\s)min-w-\d+(\s|$)/);
    });

    it("shows the time that matters in each view", async () => {
        await renderQueue({ status: "ALL" });
        const header = (): string | null => screen.getAllByRole("columnheader")[3].textContent;
        expect(header()).toBe("เวลา");
        expect(timeCell(1)).toHaveTextContent(/^ค้างมา 2 วัน$/);
        expect(timeCell(1).querySelector("time")).toHaveTextContent(/^2 วัน$/);
        expect(timeCell(1).querySelector("time")).toHaveAttribute("datetime", tickets[0].createdAt);
        expect(timeCell(1).querySelector("time")).toHaveAttribute("title", expect.stringContaining("2569"));
        expect(timeCell(3)).toHaveTextContent(/^อัปเดต 21 ธ\.ค\. 2569$/);
        expect(timeCell(3).querySelector("time")).toHaveTextContent(/^21 ธ\.ค\. 2569$/);
        expect(timeCell(3).querySelector("time")).toHaveAttribute("datetime", tickets[2].updatedAt);
        expect(card(1)).toHaveTextContent("เวลาค้างมา 2 วัน");
        expect(card(3)).toHaveTextContent("เวลาอัปเดต 21 ธ.ค. 2569");

        act(() => setExternalFilters({ status: "RESOLVED" }));
        await flush();
        expect(header()).toBe("แก้ไขมาแล้ว");
        expect(timeCell(3)).toHaveTextContent(/^3 ชม\.$/);

        act(() => setExternalFilters({ status: "HISTORY" }));
        await flush();
        expect(header()).toBe("อัปเดตล่าสุด");
        expect(timeCell(3)).toHaveTextContent(/^21 ธ\.ค\. 2569$/);
        expect(timeCell(3).querySelector("time")).toHaveAttribute("datetime", tickets[2].updatedAt);
    });
});

describe("IT operator queue empty states", () => {
    beforeEach(() => answerQueue(() => page([])));

    it.each<[ITOperatorQueueFilters, string]>([
        [{ status: "ACTIONABLE", assignmentState: "UNASSIGNED" }, "ไม่มีงานรอรับ"],
        [{ status: "ACTIONABLE", assignmentState: "ASSIGNED", assigneeUserId: "me" }, "คุณไม่มีงานที่ต้องทำต่อ"],
        [{ status: "WAITING_REQUESTER" }, "ไม่มี Ticket ที่รอข้อมูลจากผู้แจ้ง"],
        [{ status: "RESOLVED" }, "ไม่มี Ticket ที่รอปิดงาน"],
        [{ status: "ACTIVE" }, "ไม่มี Ticket ที่เปิดอยู่"],
        [{ status: "HISTORY" }, "ยังไม่มี Ticket ในประวัติ"],
    ])("explains an empty view: %o", async (filters, message) => {
        await renderQueue(filters);
        expect(screen.getByText(message)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ล้างคำค้นและตัวกรอง" })).not.toBeInTheDocument();
    });

    it("offers to clear the filters without offering a search in every status", async () => {
        await renderQueue({ status: "RESOLVED", priority: "P0" });
        expect(screen.getByText("ไม่พบ Ticket ที่ตรงกับเงื่อนไข")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ค้นหาในทุกสถานะ" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ล้างคำค้นและตัวกรอง" }));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith({ status: "RESOLVED" }, "push");
        expect(screen.getByText("ไม่มี Ticket ที่รอปิดงาน")).toBeInTheDocument();
    });

    it("widens a search to every status, clearing the assignment", async () => {
        await renderQueue({ status: "ACTIONABLE", assignmentState: "UNASSIGNED", search: "จอ" });
        fireEvent.click(screen.getByRole("button", { name: "ค้นหาในทุกสถานะ" }));
        await flush();
        expect(onChange).toHaveBeenLastCalledWith({ status: "ALL", search: "จอ" }, "push");
        expect(screen.queryByRole("button", { name: "ค้นหาในทุกสถานะ" })).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    });
});
