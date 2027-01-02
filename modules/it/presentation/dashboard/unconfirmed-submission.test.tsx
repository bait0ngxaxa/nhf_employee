import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiPost: vi.fn() }));
vi.mock("@/lib/client/api-client", () => ({ apiPost: mocks.apiPost, apiGet: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";
import { EmailRequestForm } from "./email-request/EmailRequestForm";
import { EmailRequestProvider } from "./email-request/EmailRequestProvider";
import { ITTicketConversation } from "./ITTicketConversation";

/** An HTTP status, or `"lost"` when the answer never arrives. */
type Answer = number | "lost";
interface Sent {
    readonly key: string | null;
    readonly content: unknown;
}

const EXIT = "รับทราบความเสี่ยงและอนุญาตให้ออกจากหน้านี้";
let answers: Answer[] = [];
let sent: Sent[] = [];

const exitButton = (): HTMLElement | null => screen.queryByRole("button", { name: EXIT });
const click = async (name: RegExp | string): Promise<void> => {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
};
/** The retries must all repeat the first submission. */
const expectOneSubmission = (count: number): void => {
    expect(sent).toHaveLength(count);
    expect(sent[0]?.key).toBeTruthy();
    for (const attempt of sent) expect(attempt).toEqual(sent[0]);
};

beforeEach(() => {
    answers = [];
    sent = [];
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("Ticket conversation", () => {
    const field = (): HTMLElement => screen.getByRole("textbox", { name: "ตอบกลับ" });
    const RETRY = "ส่งข้อความเดิมอีกครั้ง";

    beforeEach(async () => {
        vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_input, init) => {
            if (init?.method !== "POST") {
                return Response.json({ success: true, items: [], olderCursor: null, hasMore: false });
            }
            sent.push({ key: new Headers(init.headers).get("Idempotency-Key"), content: init.body });
            const answer = answers.shift() ?? 200;
            if (answer === "lost") throw new TypeError("connection lost");
            if (answer !== 200) {
                return Response.json({ error: "ปฏิเสธ", ...(answer === 409 ? { code: "TICKET_NOT_COMMENTABLE" } : {}) }, { status: answer });
            }
            return Response.json({
                success: true, replayed: sent.length > 1,
                comment: {
                    id: "comment-19", createdAt: "2026-10-01T03:30:00.000Z", authorDisplayName: "เจ้าหน้าที่ IT",
                    authorSide: "OPERATOR", body: "ข้อความเดิม", attachments: [],
                },
            });
        }));
        render(<ITTicketConversation ticketId={19} status="OPEN" canComment operator />);
        await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
        fireEvent.change(field(), { target: { value: "ข้อความเดิม" } });
    });

    it.each([429, 401, 403])("keeps an unknown message with its key when the retry gets %s, until it succeeds", async (status) => {
        answers = ["lost", status, status, 200];
        await click("ส่งข้อความ");
        await click(RETRY);

        expect(screen.getByRole("alert")).toBeInTheDocument();
        expect(screen.getByText(/ยังยืนยัน.*ไม่ได้/)).toBeInTheDocument();
        expect(screen.queryByText(/ข้อความที่ยังไม่ได้ส่ง/)).not.toBeInTheDocument();
        expect(allowDashboardNavigation()).toBe(false);
        if (status === 429) {
            expect(field()).toBeDisabled();
            expect(exitButton()).not.toBeInTheDocument();
        } else {
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
            expect(exitButton()).toBeInTheDocument();
        }

        await click(RETRY);
        await click(RETRY);
        expectOneSubmission(4);
        expect(screen.getByRole("status")).toHaveTextContent("ข้อความนี้ถูกส่งเรียบร้อยแล้ว");
        expect(field()).toBeEnabled();
        expect(field()).toHaveValue("");
        expect(allowDashboardNavigation()).toBe(true);
    });

    it.each([401, 403])("lets the person leave after %s on a retry, and a later retry still confirms", async (status) => {
        answers = ["lost", status, 200];
        await click("ส่งข้อความ");
        await click(RETRY);
        vi.mocked(window.confirm).mockReturnValueOnce(false);
        await click(EXIT);
        expect(allowDashboardNavigation()).toBe(false);
        await click(EXIT);
        expect(allowDashboardNavigation()).toBe(true);
        await click(RETRY);
        expectOneSubmission(3);
        expect(field()).toBeEnabled();
    });

    it("unlocks the text when the retry is refused, because nothing was saved", async () => {
        answers = ["lost", 403, 409];
        await click("ส่งข้อความ");
        await click(RETRY);
        await click(RETRY);
        expectOneSubmission(3);
        expect(field()).toBeEnabled();
        expect(field()).toHaveValue("ข้อความเดิม");
    });

    it("treats 429 on a first attempt as not saved", async () => {
        answers = [429, 200];
        await click("ส่งข้อความ");
        expect(field()).toBeEnabled();
        fireEvent.change(field(), { target: { value: "ข้อความที่แก้แล้ว" } });
        await click("ส่งข้อความ");
        expect(sent).toHaveLength(2);
        expect(sent[1]?.key).not.toBe(sent[0]?.key);
        expect(JSON.parse(String(sent[1]?.content))).toEqual({ body: "ข้อความที่แก้แล้ว" });
    });

    it.each([401, 403])("treats %s on a first attempt as not saved and offers no retry", async (status) => {
        answers = [status];
        await click("ส่งข้อความ");
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: RETRY })).not.toBeInTheDocument();
        expect(exitButton()).not.toBeInTheDocument();
        expect(screen.queryByText(/ยังยืนยัน.*ไม่ได้/)).not.toBeInTheDocument();
        expect(document.querySelector('[data-navigation-unresolved="true"]')).not.toBeInTheDocument();
    });
});

describe("new employee form", () => {
    const SEND = /^ส่งคำร้อง$/;
    const RETRY = "ส่งคำร้องเดิมอีกครั้ง";
    const CANCEL = "ยกเลิก";
    const onCancel = vi.fn();
    const position = (): HTMLElement => screen.getByDisplayValue("Staff");

    beforeEach(() => {
        onCancel.mockReset();
        mocks.apiPost.mockImplementation(async (_url: string, content: unknown, config: { headers: HeadersInit }) => {
            sent.push({ key: new Headers(config.headers).get("Idempotency-Key"), content });
            const answer = answers.shift() ?? 200;
            if (answer === 200) return { success: true, data: { success: true }, status: 200 };
            return { success: false, error: "ปฏิเสธ", ...(answer === "lost" ? {} : { status: answer }) };
        });
        render(
            <EmailRequestProvider capabilities={{ canReadRequests: false, canCreateRequests: true, canUpdateOwnRequests: false, canUpdateAllRequests: false }}>
                <EmailRequestForm onCancel={onCancel} />
            </EmailRequestProvider>,
        );
        for (const [id, value] of Object.entries({
            thaiName: "สมชาย ใจดี", englishName: "Somchai Jaidee", nickname: "ชาย", phone: "0812345678",
            position: "Staff", department: "IT", replyEmail: "reply@example.test",
        })) {
            const input = document.getElementById(id);
            if (!input) throw new Error(`Missing field ${id}`);
            fireEvent.change(input, { target: { value } });
        }
    });

    it.each([429, 401, 403])("keeps an unknown request with its key when the retry gets %s, until it succeeds", async (status) => {
        answers = ["lost", status, status, 200];
        await click(SEND);
        await click(RETRY);
        expect(position()).toBeDisabled();
        expect(allowDashboardNavigation()).toBe(false);
        expect(exitButton() !== null).toBe(status !== 429);

        await click(RETRY);
        await click(RETRY);
        expectOneSubmission(4);
        expect(document.getElementById("position")).toHaveValue("");
        expect(allowDashboardNavigation()).toBe(true);
        expect(exitButton()).not.toBeInTheDocument();
    });

    it.each([401, 403])("lets the person leave after %s on a retry with one confirmation", async (status) => {
        answers = ["lost", status, 200];
        await click(SEND);
        await click(RETRY);
        expect(screen.getByRole("button", { name: CANCEL })).toBeDisabled();
        vi.mocked(window.confirm).mockReturnValueOnce(false);
        await click(EXIT);
        expect(allowDashboardNavigation()).toBe(false);

        vi.mocked(window.confirm).mockClear();
        await click(EXIT);
        expect(screen.getByText(/คุณสามารถออกจากหน้านี้ได้/)).toBeInTheDocument();
        expect(allowDashboardNavigation()).toBe(true);
        await click(CANCEL);
        expect(onCancel).toHaveBeenCalledOnce();
        expect(window.confirm).toHaveBeenCalledOnce();

        // The attempt is still there for a person who stays.
        expect(position()).toBeDisabled();
        await click(RETRY);
        expectOneSubmission(3);
    });

    it.each(["lost", 429, 500, 503] as const)("withdraws the way out when the next retry gets %s", async (answer) => {
        answers = ["lost", 403, answer];
        await click(SEND);
        expect(exitButton()).not.toBeInTheDocument();
        await click(RETRY);
        await click(EXIT);
        expect(allowDashboardNavigation()).toBe(true);
        await click(RETRY);
        expect(exitButton()).not.toBeInTheDocument();
        expect(screen.queryByText(/คุณสามารถออกจากหน้านี้ได้/)).not.toBeInTheDocument();
        expect(allowDashboardNavigation()).toBe(false);
    });

    it.each([429, 401, 403])("treats %s on a first attempt as not saved", async (status) => {
        answers = [status, 200];
        await click(SEND);
        expect(position()).toBeEnabled();
        expect(exitButton()).not.toBeInTheDocument();
        fireEvent.change(position(), { target: { value: "Manager" } });
        await click(SEND);
        expect(sent).toHaveLength(2);
        expect(sent[1]?.key).not.toBe(sent[0]?.key);
        expect(sent[1]?.content).toMatchObject({ position: "Manager" });
    });
});
