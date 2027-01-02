import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ITPresentationCapabilities } from "../../contracts";
import { ITTicketSelfService } from "./ITTicketSelfService";

const CAPABILITIES: ITPresentationCapabilities = {
    canReadOwnTickets: true,
    canReadAllTickets: false,
    canCreateOwnTickets: true,
    canCommentOwnTickets: true,
    canCommentAllTickets: false,
    canManageTickets: false,
    canReadAnalytics: false,
};
const RETRY = "ส่งคำขอเดิมอีกครั้ง";
const NOTICE = 'ยังไม่รู้ว่าคำขอนี้ส่งสำเร็จหรือไม่ กรุณากด "ส่งคำขอเดิมอีกครั้ง" เพื่อยืนยันผล ระบบจะไม่สร้างคำขอซ้ำ';
const OFFLINE = "ไม่สามารถเชื่อมต่อได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";
const OPEN = "แจ้งปัญหา / ขอความช่วยเหลือ";
const FILE = new File(["image"], "หน้าจอ.png", { type: "image/png" });
const TICKET = {
    id: 19, type: "INCIDENT", title: "เข้าระบบไม่ได้", description: "รายละเอียด", status: "OPEN",
    createdAt: "2026-09-25T02:00:00.000Z", updatedAt: "2026-09-25T02:00:00.000Z", resolvedAt: null,
};

/** An HTTP status, no answer, an unreadable success, or an answer that the test gives later. */
type Answer = number | "lost" | "unreadable" | Promise<Response>;
interface Sent {
    readonly key: string | null;
    readonly content: unknown;
}
let answers: Answer[] = [];
let sent: Sent[] = [];
let pages: number[] = [];

const readContent = (body: unknown): unknown => body instanceof FormData ? [...body.entries()] : body;
const success = (replayed: boolean): Response => Response.json({ success: true, ticket: TICKET, replayed });
const press = async (name: string): Promise<void> => {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
};
const form = (): HTMLElement => screen.getByRole("dialog", { name: OPEN });
const question = (): HTMLElement | null => screen.queryByRole("alertdialog", { name: "ยังไม่รู้ผลการส่งคำขอ" });
const fields = (): HTMLElement[] => [
    screen.getByLabelText("ประเภทคำขอ"),
    screen.getByLabelText("หัวข้อ"),
    screen.getByLabelText("รายละเอียด"),
    screen.getByLabelText(/รูปภาพประกอบ/),
];

async function openAndFill(capabilities = CAPABILITIES, withFile = false): Promise<void> {
    render(<ITTicketSelfService capabilities={capabilities} />);
    await act(async () => undefined);
    // A real press focuses the button; fireEvent does not.
    screen.getByRole("button", { name: OPEN }).focus();
    await press(OPEN);
    fireEvent.change(screen.getByLabelText("หัวข้อ"), { target: { value: " เข้าระบบไม่ได้ " } });
    fireEvent.change(screen.getByLabelText("รายละเอียด"), { target: { value: "รายละเอียด" } });
    if (withFile) fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), { target: { files: [FILE] } });
}
async function send(answer: Answer, capabilities = CAPABILITIES, withFile = false): Promise<void> {
    answers = [answer];
    await openAndFill(capabilities, withFile);
    await press("ส่งคำขอ");
    await screen.findByRole("alert");
}

beforeEach(() => {
    answers = [];
    sent = [];
    pages = [];
    let key = 0;
    vi.stubGlobal("crypto", {
        randomUUID: () => `key-${++key}`,
        subtle: { digest: vi.fn(async () => new Uint8Array([1]).buffer) },
    } as unknown as Crypto);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:preview" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
        if (init?.method !== "POST") {
            const page = Number(new URL(String(input), "http://localhost").searchParams.get("page"));
            pages.push(page);
            return Response.json({
                success: true, tickets: [], pagination: { page, limit: 10, total: 0, totalPages: 0 },
            });
        }
        sent.push({ key: new Headers(init.headers).get("Idempotency-Key"), content: readContent(init.body) });
        const answer = answers.shift() ?? 200;
        if (answer instanceof Promise) return answer;
        if (answer === "lost") throw new TypeError("Failed to fetch");
        if (answer === "unreadable") return new Response("<html>", { status: 200 });
        return answer === 200 ? success(sent.length > 1) : Response.json({ error: "ปฏิเสธ" }, { status: answer });
    }));
});
afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("new Ticket with an unknown result", () => {
    it.each(["lost", "unreadable", 500, 503, 409] as const)("locks the form after %s and sends the same attempt again", async (answer) => {
        await send(answer, CAPABILITIES, true);
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
        for (const field of fields()) expect(field).toBeDisabled();
        expect(screen.getByRole("button", { name: "นำรูปออก" })).toBeDisabled();
        // The selected file can no longer be read.
        vi.mocked(crypto.subtle.digest).mockRejectedValue(new Error("unreadable"));
        await press(RETRY);

        expect(sent).toHaveLength(2);
        expect(sent[1]).toEqual(sent[0]);
        expect(await screen.findByText("ส่งคำขอ #19 เรียบร้อยแล้ว")).toBeInTheDocument();
        await press(OPEN);
        for (const field of fields()) expect(field).toBeEnabled();
        expect(screen.getByLabelText("หัวข้อ")).toHaveValue("");
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it("replaces the browser's English text without a connection", async () => {
        await send("lost");
        expect(screen.getByRole("alert")).toHaveTextContent(OFFLINE);
        expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
    });

    it.each([401, 403, 429])("stays locked when a retry gets %s", async (status) => {
        await send("lost");
        answers = [status];
        await press(RETRY);
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
        for (const field of fields()) expect(field).toBeDisabled();
        await press(RETRY);
        expect(sent).toHaveLength(3);
        for (const attempt of sent) expect(attempt).toEqual(sent[0]);
    });

    it.each([400, 401, 403, 429])("unlocks after %s on a first attempt", async (status) => {
        await send(status);
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
        for (const field of fields()) expect(field).toBeEnabled();
        fireEvent.change(screen.getByLabelText("หัวข้อ"), { target: { value: "หัวข้อใหม่" } });
        await press("ส่งคำขอ");
        expect(sent.map(({ key }) => key)).toEqual(["key-1", "key-2"]);
    });

    it("unlocks when a retry proves that nothing was saved", async () => {
        await send("lost");
        answers = [400];
        await press(RETRY);
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
        for (const field of fields()) expect(field).toBeEnabled();
    });

    it("locks every field while sending", async () => {
        let answer!: (response: Response) => void;
        answers = [new Promise<Response>((resolve) => { answer = resolve; })];
        await openAndFill();
        await press("ส่งคำขอ");
        for (const field of fields()) expect(field).toBeDisabled();
        fireEvent.keyDown(form(), { key: "Escape" });
        expect(form()).toBeInTheDocument();
        expect(question()).not.toBeInTheDocument();
        await act(async () => answer(success(false)));
        expect(await screen.findByText("ส่งคำขอ #19 เรียบร้อยแล้ว")).toBeInTheDocument();
    });

    it("gives the focus to the retry", async () => {
        answers = ["lost"];
        await openAndFill();
        screen.getByLabelText("หัวข้อ").focus();
        await press("ส่งคำขอ");
        await waitFor(() => expect(screen.getByRole("button", { name: RETRY })).toHaveFocus());
    });

    it.each([
        ["ยกเลิก", () => press("ยกเลิก")],
        ["the X", () => press("Close")],
        ["Escape", async () => { fireEvent.keyDown(form(), { key: "Escape" }); }],
        ["a press outside", async () => {
            const overlay = document.querySelector('[data-slot="dialog-overlay"]');
            if (overlay === null) throw new Error("Expected the overlay");
            await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
            fireEvent.pointerDown(overlay, { button: 0, pointerType: "mouse" });
            await screen.findByRole("alertdialog");
        }],
    ])("asks before leaving with %s", async (_name, exit) => {
        await send("lost");
        await exit();
        const asked = question();
        if (asked === null) throw new Error("Expected the question");
        expect(asked).toHaveTextContent("คำขออาจถูกส่งแล้ว กรุณาดูในรายการคำขอก่อนแจ้งเรื่องเดิมอีกครั้ง");
        await waitFor(() => expect(within(asked).getByRole("button", { name: "กลับไปยืนยันผล" })).toHaveFocus());

        await press("กลับไปยืนยันผล");
        expect(question()).not.toBeInTheDocument();
        expect(form()).toBeInTheDocument();
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
        expect(screen.getByLabelText("หัวข้อ")).toBeDisabled();
        await waitFor(() => expect(form()).toContainElement(document.activeElement as HTMLElement));
        await press(RETRY);
        expect(sent[1]).toEqual(sent[0]);
    });

    it("closes only the question with Escape", async () => {
        await send("lost");
        await press("ยกเลิก");
        fireEvent.keyDown(screen.getByRole("button", { name: "กลับไปยืนยันผล" }), { key: "Escape" });
        expect(question()).not.toBeInTheDocument();
        expect(form()).toBeInTheDocument();
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
    });

    it("forgets the attempt, clears the form and loads page 1 after leaving", async () => {
        await send("lost");
        expect(pages).toEqual([1]);
        await press("ยกเลิก");
        await press("ออกจากแบบฟอร์ม");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(question()).not.toBeInTheDocument();
        expect(pages).toEqual([1, 1]);
        await waitFor(() => expect(screen.getByRole("button", { name: OPEN })).toHaveFocus());

        await press(OPEN);
        expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
        expect(screen.getByLabelText("หัวข้อ")).toHaveValue("");
        fireEvent.change(screen.getByLabelText("หัวข้อ"), { target: { value: "เข้าระบบไม่ได้" } });
        fireEvent.change(screen.getByLabelText("รายละเอียด"), { target: { value: "รายละเอียด" } });
        await press("ส่งคำขอ");
        expect(sent.map(({ key }) => key)).toEqual(["key-1", "key-2"]);
    });

    it("points to the IT team when the account cannot read its own Tickets", async () => {
        await send("lost", { ...CAPABILITIES, canReadOwnTickets: false });
        await press("ยกเลิก");
        expect(question()).toHaveTextContent("คำขออาจถูกส่งแล้ว กรุณาสอบถามทีม IT ก่อนแจ้งเรื่องเดิมอีกครั้ง");
        await press("ออกจากแบบฟอร์ม");
        expect(pages).toEqual([]);
    });

    it("keeps a normal draft behind the closed dialog without a question", async () => {
        await openAndFill();
        await press("ยกเลิก");
        expect(question()).not.toBeInTheDocument();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await press(OPEN);
        expect(screen.getByLabelText("หัวข้อ")).toHaveValue(" เข้าระบบไม่ได้ ");
        expect(pages).toEqual([1]);
    });
});
