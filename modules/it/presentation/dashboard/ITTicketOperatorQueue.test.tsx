import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ITOperatorTicket, ITOperatorTicketList } from "../../contracts";
import { ITTicketOperatorQueue } from "./ITTicketOperatorQueue";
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
        category: null,
        version: 1,
        createdAt: "2026-12-20T05:00:00.000Z",
        updatedAt: "2026-12-21T05:00:00.000Z",
        resolvedAt: null,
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
