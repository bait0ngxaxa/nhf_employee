import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ITTicketStatus } from "@prisma/client";

const mocks = vi.hoisted(() => ({
    fetchConversation: vi.fn(),
    postComment: vi.fn(),
    fetchAttachment: vi.fn(),
}));

vi.mock("./api", () => ({
    fetchLiffITTicketConversation: mocks.fetchConversation,
    postLiffITTicketComment: mocks.postComment,
    fetchLiffITAttachment: mocks.fetchAttachment,
}));

import { LiffApiError } from "@/modules/line/client";
import { LiffITConversation } from "./LiffITConversation";

const COMMENT = {
    type: "COMMENT" as const,
    id: "comment-latest",
    createdAt: "2026-09-26T04:00:00.000Z",
    authorDisplayName: "เจ้าหน้าที่ทดสอบ",
    authorSide: "OPERATOR" as const,
    body: "ข้อความล่าสุดจากเจ้าหน้าที่",
    attachments: [],
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function renderConversation(
    status: ITTicketStatus = "OPEN",
    refreshVersion = 0,
    onTicketRefresh = vi.fn(),
) {
    return render(
        <LiffITConversation
            ticketId={42}
            status={status}
            refreshVersion={refreshVersion}
            ticketRefreshing={false}
            onTicketRefresh={onTicketRefresh}
        />,
    );
}

describe("LiffITConversation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        let key = 0;
        vi.stubGlobal("crypto", {
            randomUUID: () => `comment-attempt-${++key}`,
            subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array([1]).buffer) },
        } as unknown as Crypto);
        Object.defineProperty(URL, "createObjectURL", {
            configurable: true,
            value: vi.fn().mockImplementation(() => "blob:preview"),
        });
        Object.defineProperty(URL, "revokeObjectURL", {
            configurable: true,
            value: vi.fn(),
        });
        mocks.fetchConversation.mockResolvedValue({ items: [], olderCursor: null, hasMore: false });
        mocks.postComment.mockResolvedValue({ comment: COMMENT, replayed: false });
        mocks.fetchAttachment.mockResolvedValue(new Blob(["private image"], { type: "image/webp" }));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        Reflect.deleteProperty(URL, "createObjectURL");
        Reflect.deleteProperty(URL, "revokeObjectURL");
    });

    it("renders human comments only", async () => {
        mocks.fetchConversation.mockResolvedValueOnce({
            items: [
                {
                    id: "requester-comment",
                    createdAt: "2026-09-25T02:00:00.000Z",
                    authorDisplayName: "ผู้แจ้งทดสอบ",
                    authorSide: "REQUESTER",
                    body: "ข้อความจากผู้แจ้ง",
                    attachments: [],
                },
                {
                    ...COMMENT,
                    id: "it-comment",
                    createdAt: "2026-09-25T03:00:00.000Z",
                },
            ],
            olderCursor: null,
            hasMore: false,
        });
        renderConversation();

        const conversation = await screen.findByRole("list", { name: "ข้อความในการสนทนา" });
        expect(within(conversation).getByText("ข้อความจากผู้แจ้ง")).toBeInTheDocument();
        expect(within(conversation).getByText("ข้อความล่าสุดจากเจ้าหน้าที่")).toBeInTheDocument();
        expect(within(conversation).queryByText(/สถานะ|ผู้รับผิดชอบ|หมวดหมู่|สร้าง Ticket/)).not.toBeInTheDocument();
    });

    it("loads older history with the server cursor and keeps chronological ordering", async () => {
        mocks.fetchConversation
            .mockResolvedValueOnce({ items: [COMMENT], olderCursor: "opaque-cursor", hasMore: true })
            .mockResolvedValueOnce({
                items: [{
                    id: "comment-older",
                    createdAt: "2026-09-25T01:00:00.000Z",
                    authorDisplayName: "ผู้แจ้ง",
                    authorSide: "REQUESTER",
                    body: "ข้อความเก่ากว่า",
                    attachments: [{
                        id: "older-private-attachment",
                        originalName: "หลักฐานเก่า.webp",
                        contentType: "image/webp",
                        sizeBytes: 128,
                        width: 120,
                        height: 90,
                        position: 0,
                    }],
                }],
                olderCursor: null,
                hasMore: false,
            });
        renderConversation();
        await screen.findByText("ข้อความล่าสุดจากเจ้าหน้าที่");
        fireEvent.click(screen.getByRole("button", { name: "ดูข้อความก่อนหน้า" }));

        const older = await screen.findByText("ข้อความเก่ากว่า");
        const latest = screen.getByText("ข้อความล่าสุดจากเจ้าหน้าที่");
        expect(older.compareDocumentPosition(latest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getByRole("button", { name: "ดูรูปภาพ" })).toBeInTheDocument();
        expect(mocks.fetchAttachment).not.toHaveBeenCalled();
        expect(mocks.fetchConversation).toHaveBeenNthCalledWith(2, 42, {
            cursor: "opaque-cursor",
            signal: expect.any(AbortSignal),
        });
    });

    it("retries conversation failures and shows a useful empty state", async () => {
        mocks.fetchConversation
            .mockRejectedValueOnce(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว กรุณาลองอีกครั้ง", 503))
            .mockResolvedValueOnce({ items: [], olderCursor: null, hasMore: false });
        renderConversation();

        expect(await screen.findByRole("alert")).toHaveTextContent("ระบบ Ticket ขัดข้องชั่วคราว");
        fireEvent.click(screen.getByRole("button", { name: "โหลดบทสนทนาอีกครั้ง" }));
        expect(await screen.findByText("ยังไม่มีข้อความในบทสนทนา")).toBeInTheDocument();
    });

    it("keeps readable history during refresh and after a transient refresh failure", async () => {
        const refresh = deferred<{ items: Array<typeof COMMENT>; olderCursor: null; hasMore: false }>();
        mocks.fetchConversation
            .mockResolvedValueOnce({ items: [COMMENT], olderCursor: null, hasMore: false })
            .mockReturnValueOnce(refresh.promise)
            .mockResolvedValueOnce({
                items: [{ ...COMMENT, id: "new-comment", body: "บทสนทนาที่โหลดใหม่" }],
                olderCursor: null,
                hasMore: false,
            });
        const view = renderConversation();
        await screen.findByText(COMMENT.body);

        view.rerender(
            <LiffITConversation ticketId={42} status="OPEN" refreshVersion={1} ticketRefreshing={false} onTicketRefresh={vi.fn()} />,
        );

        expect(screen.getByText(COMMENT.body)).toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("กำลังอัปเดตบทสนทนา");
        await act(async () => refresh.reject(new LiffApiError("เชื่อมต่อระบบ Ticket ไม่สำเร็จ", 503)));

        expect(await screen.findByRole("alert")).toHaveTextContent("เชื่อมต่อระบบ Ticket ไม่สำเร็จ");
        expect(screen.getByText(COMMENT.body)).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "ตอบกลับ" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "โหลดบทสนทนาอีกครั้ง" }));

        expect(await screen.findByText("บทสนทนาที่โหลดใหม่")).toBeInTheDocument();
        expect(screen.queryByText(COMMENT.body)).not.toBeInTheDocument();
    });

    it.each([401, 403, 404, 409] as const)(
        "requires a Ticket status refresh after a conversation read returns %s",
        async (status) => {
            const onTicketRefresh = vi.fn();
            mocks.fetchConversation.mockRejectedValueOnce(new LiffApiError(`อ่านบทสนทนาไม่ได้ (${status})`, status));
            renderConversation("OPEN", 0, onTicketRefresh);

            expect(await screen.findByRole("alert")).toHaveTextContent(`อ่านบทสนทนาไม่ได้ (${status})`);
            expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "โหลดสถานะคำขอล่าสุด" }));

            expect(onTicketRefresh).toHaveBeenCalledTimes(1);
        },
    );

    it.each(["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] as const)(
        "allows a requester reply while the Ticket is %s",
        async (status) => {
            renderConversation(status);
            expect(await screen.findByRole("textbox", { name: "ตอบกลับ" })).toBeInTheDocument();
        },
    );

    it.each(["RESOLVED", "CLOSED", "CANCELLED"] as const)(
        "keeps %s history readable without showing a reply form",
        async (status) => {
            mocks.fetchConversation.mockResolvedValueOnce({ items: [COMMENT], olderCursor: null, hasMore: false });
            renderConversation(status);
            expect(await screen.findByText("ข้อความล่าสุดจากเจ้าหน้าที่")).toBeInTheDocument();
            expect(screen.getByText(`คำขอนี้อยู่ในสถานะ ${status === "RESOLVED" ? "แก้ไขแล้ว" : status === "CLOSED" ? "ปิดงานแล้ว" : "ยกเลิกแล้ว"} จึงอ่านบทสนทนาได้ แต่ไม่สามารถส่งข้อความตอบกลับได้${status === "CLOSED" ? " ถ้ายังพบปัญหา กรุณาสร้างคำขอใหม่" : ""}`)).toBeInTheDocument();
            expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
        },
    );

    it("reuses a refused comment key for the same body and creates a new one when the body changes", async () => {
        mocks.postComment
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลข้อความหรือรูปภาพไม่ถูกต้อง", 400))
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลข้อความหรือรูปภาพไม่ถูกต้อง", 400))
            .mockResolvedValueOnce({ comment: COMMENT, replayed: false });
        renderConversation();
        await screen.findByRole("textbox", { name: "ตอบกลับ" });
        const composer = screen.getByRole("textbox", { name: "ตอบกลับ" });
        fireEvent.change(composer, { target: { value: "ข้อความเดิม" } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ข้อมูลข้อความหรือรูปภาพไม่ถูกต้อง");
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(2));
        expect(mocks.postComment.mock.calls[0]?.[3]).toBe("comment-attempt-1");
        expect(mocks.postComment.mock.calls[1]?.[3]).toBe("comment-attempt-1");

        fireEvent.change(composer, { target: { value: "ข้อความใหม่" } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(3));
        expect(mocks.postComment.mock.calls[2]?.[3]).toBe("comment-attempt-2");
    });

    it("submits and retries a comment when crypto.randomUUID is unavailable", async () => {
        vi.stubGlobal("crypto", {
            randomUUID: undefined,
            subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array([1]).buffer) },
        } as unknown as Crypto);
        mocks.postComment
            .mockRejectedValueOnce(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว กรุณาลองอีกครั้ง", 503))
            .mockResolvedValueOnce({ comment: COMMENT, replayed: false });
        renderConversation();
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ข้อความเดิม" },
        });

        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ระบบ Ticket ขัดข้องชั่วคราว");
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" }));

        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(2));
        const firstKey = mocks.postComment.mock.calls[0]?.[3];
        expect(firstKey).toMatch(/^idem_\d+_[a-z0-9]+$/);
        expect(mocks.postComment.mock.calls[1]?.[3]).toBe(firstKey);
    });

    it("keeps selected evidence in the signature after a refusal and changes the attempt after selection changes", async () => {
        mocks.postComment
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลข้อความหรือรูปภาพไม่ถูกต้อง", 400))
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลข้อความหรือรูปภาพไม่ถูกต้อง", 400))
            .mockResolvedValueOnce({ comment: COMMENT, replayed: false });
        renderConversation();
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ข้อความพร้อมหลักฐาน" },
        });
        fireEvent.change(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)"), {
            target: { files: [new File(["evidence"], "หลักฐาน.png", { type: "image/png" })] },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await screen.findByRole("alert");
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(2));

        expect(mocks.postComment.mock.calls[0]?.[2]).toHaveLength(1);
        expect(mocks.postComment.mock.calls[1]?.[2]).toHaveLength(1);
        expect(mocks.postComment.mock.calls[0]?.[3]).toBe("comment-attempt-1");
        expect(mocks.postComment.mock.calls[1]?.[3]).toBe("comment-attempt-1");
        fireEvent.click(screen.getByRole("button", { name: "นำรูปภาพ หลักฐาน.png ออก" }));
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(3));
        expect(mocks.postComment.mock.calls[2]?.[2]).toEqual([]);
        expect(mocks.postComment.mock.calls[2]?.[3]).toBe("comment-attempt-2");
    });

    it("validates evidence and cleans up preview URLs on removal and unmount", async () => {
        let urlIndex = 0;
        const createObjectURL = vi.fn(() => `blob:preview-${++urlIndex}`);
        const revokeObjectURL = vi.fn();
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
        const view = renderConversation();
        const picker = await screen.findByLabelText("รูปภาพประกอบ (ไม่บังคับ)");

        fireEvent.change(picker, {
            target: { files: [new File(["wrong"], "evidence.pdf", { type: "application/pdf" })] },
        });
        expect(await screen.findByRole("alert")).toHaveTextContent("รองรับเฉพาะรูปภาพ JPG, PNG และ WEBP");
        expect(createObjectURL).not.toHaveBeenCalled();

        fireEvent.change(picker, {
            target: { files: [
                new File(["first"], "หลักฐาน.png", { type: "image/png" }),
                new File(["second"], "อีกภาพ.webp", { type: "image/webp" }),
            ] },
        });
        expect(await screen.findByAltText("ตัวอย่างรูปภาพ หลักฐาน.png")).toHaveAttribute("src", "blob:preview-1");
        expect(screen.getByAltText("ตัวอย่างรูปภาพ อีกภาพ.webp")).toHaveAttribute("src", "blob:preview-2");
        fireEvent.click(screen.getByRole("button", { name: "นำรูปภาพ หลักฐาน.png ออก" }));
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
        view.unmount();
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview-2");
    });

    it("loads private evidence only after the requester asks to view it and revokes the Blob URL on unmount", async () => {
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:private-image") });
        const revokeObjectURL = vi.fn();
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
        mocks.fetchConversation.mockResolvedValueOnce({
            items: [{
                id: "comment-image",
                createdAt: "2026-09-25T03:00:00.000Z",
                authorDisplayName: "เจ้าหน้าที่ IT",
                authorSide: "OPERATOR",
                body: "ดูภาพประกอบ",
                attachments: [{
                    id: "private-attachment-id",
                    originalName: "หลักฐาน.webp",
                    contentType: "image/webp",
                    sizeBytes: 128,
                    width: 120,
                    height: 90,
                    position: 0,
                }],
            }],
            olderCursor: null,
            hasMore: false,
        });
        const view = renderConversation();

        expect(await screen.findByText("ดูภาพประกอบ")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ดูรูปภาพ" })).toBeInTheDocument();
        expect(mocks.fetchAttachment).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ดูรูปภาพ" }));
        const image = await screen.findByAltText("รูปภาพประกอบ: หลักฐาน.webp");
        expect(image).toHaveAttribute("src", "blob:private-image");
        expect(mocks.fetchAttachment).toHaveBeenCalledWith(
            "private-attachment-id",
            expect.any(AbortSignal),
        );
        view.unmount();
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:private-image");
    });

    it("retries an explicitly requested private image and revokes its Blob URL when hidden", async () => {
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:retry-image") });
        const revokeObjectURL = vi.fn();
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
        mocks.fetchAttachment
            .mockRejectedValueOnce(new LiffApiError("ไม่สามารถเปิดรูปภาพได้ในขณะนี้ กรุณาลองใหม่", 503))
            .mockResolvedValueOnce(new Blob(["private image"], { type: "image/webp" }));
        mocks.fetchConversation.mockResolvedValueOnce({
            items: [{
                type: "COMMENT",
                id: "comment-image-retry",
                createdAt: "2026-09-25T03:00:00.000Z",
                authorDisplayName: "เจ้าหน้าที่ IT",
                authorSide: "OPERATOR",
                body: "รูปที่ต้องเปิด",
                attachments: [{
                    id: "private-attachment-retry",
                    originalName: "หลักฐาน.webp",
                    contentType: "image/webp",
                    sizeBytes: 128,
                    width: 120,
                    height: 90,
                    position: 0,
                }],
            }],
            olderCursor: null,
            hasMore: false,
        });
        renderConversation();
        await screen.findByText("รูปที่ต้องเปิด");
        expect(mocks.fetchAttachment).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "ดูรูปภาพ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ไม่สามารถเปิดรูปภาพได้");
        fireEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
        expect(await screen.findByAltText("รูปภาพประกอบ: หลักฐาน.webp")).toHaveAttribute("src", "blob:retry-image");
        expect(mocks.fetchAttachment).toHaveBeenCalledTimes(2);

        fireEvent.click(screen.getByRole("button", { name: "ซ่อนรูปภาพ" }));
        expect(screen.queryByAltText("รูปภาพประกอบ: หลักฐาน.webp")).not.toBeInTheDocument();
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:retry-image");
    });

    it("does not let an older Conversation response replace a newer Ticket Conversation", async () => {
        const older = deferred<{ items: Array<typeof COMMENT>; olderCursor: null; hasMore: false }>();
        const latest = deferred<{ items: Array<typeof COMMENT>; olderCursor: null; hasMore: false }>();
        mocks.fetchConversation.mockImplementation((id: number) => id === 1 ? older.promise : latest.promise);
        const view = render(
            <LiffITConversation ticketId={1} status="OPEN" refreshVersion={0} ticketRefreshing={false} onTicketRefresh={vi.fn()} />,
        );
        view.rerender(
            <LiffITConversation ticketId={2} status="OPEN" refreshVersion={0} ticketRefreshing={false} onTicketRefresh={vi.fn()} />,
        );

        await act(async () => latest.resolve({ items: [{ ...COMMENT, body: "ประวัติ Ticket ล่าสุด" }], olderCursor: null, hasMore: false }));
        expect(await screen.findByText("ประวัติ Ticket ล่าสุด")).toBeInTheDocument();
        await act(async () => older.resolve({ items: [{ ...COMMENT, body: "ประวัติ Ticket เก่า" }], olderCursor: null, hasMore: false }));
        expect(screen.getByText("ประวัติ Ticket ล่าสุด")).toBeInTheDocument();
        expect(screen.queryByText("ประวัติ Ticket เก่า")).not.toBeInTheDocument();
    });

    it.each([
        ["WAITING_REQUESTER", false, "ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”", 1],
        ["WAITING_REQUESTER", true, "ข้อความนี้ส่งเรียบร้อยแล้ว", 1],
        ["IN_PROGRESS", false, "ส่งข้อความเรียบร้อยแล้ว", 0],
        ["OPEN", true, "ข้อความนี้ส่งเรียบร้อยแล้ว", 0],
    ] as const)("refreshes the Ticket only after a reply that ended a wait (%s, replayed %s)", async (
        status, replayed, message, refreshes,
    ) => {
        const onTicketRefresh = vi.fn();
        mocks.postComment.mockResolvedValueOnce({ comment: COMMENT, replayed });
        renderConversation(status, 0, onTicketRefresh);
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "คำตอบ" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(onTicketRefresh).toHaveBeenCalledTimes(refreshes);
    });

    it("blocks a conflicting reply until the user reloads the Ticket state", async () => {
        const onTicketRefresh = vi.fn();
        mocks.postComment.mockRejectedValueOnce(new LiffApiError(
            "Ticket มีการเปลี่ยนแปลง กรุณาตรวจสอบสถานะล่าสุดก่อนลองอีกครั้ง",
            409,
        ));
        const view = renderConversation("IN_PROGRESS", 0, onTicketRefresh);
        await screen.findByRole("textbox", { name: "ตอบกลับ" });
        fireEvent.change(screen.getByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ขออัปเดต" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Ticket มีการเปลี่ยนแปลง");
        const reloadButton = await screen.findByRole("button", { name: "โหลดสถานะคำขอล่าสุด" });
        fireEvent.click(reloadButton);
        expect(onTicketRefresh).toHaveBeenCalledTimes(1);

        view.rerender(
            <LiffITConversation ticketId={42} status="OPEN" refreshVersion={1} ticketRefreshing={false} onTicketRefresh={onTicketRefresh} />,
        );
        expect(await screen.findByRole("textbox", { name: "ตอบกลับ" })).toBeInTheDocument();
    });

    it.each(["TICKET_NOT_COMMENTABLE", "INVALID_TRANSITION"])("refreshes after %s and keeps the unsent text readable", async (code) => {
        const onTicketRefresh = vi.fn();
        mocks.postComment.mockRejectedValueOnce(new LiffApiError("คำขอมีการเปลี่ยนแปลง", 409, { success: false, code }));
        const view = renderConversation("IN_PROGRESS", 0, onTicketRefresh);
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), { target: { value: "ขออัปเดต" } });
        const submit = screen.getByRole("button", { name: "ส่งข้อความ" });
        submit.focus();
        fireEvent.click(submit);
        await waitFor(() => expect(onTicketRefresh).toHaveBeenCalledOnce());

        const refreshed = (status: ITTicketStatus, ticketRefreshing: boolean) => view.rerender(
            <LiffITConversation ticketId={42} status={status} refreshVersion={1} ticketRefreshing={ticketRefreshing} onTicketRefresh={onTicketRefresh} />,
        );
        refreshed("IN_PROGRESS", true);
        expect(screen.getByRole("alert").parentElement).toHaveFocus();
        refreshed("CANCELLED", false);
        expect(screen.getByRole("alert")).toHaveTextContent("สถานะคำขอเปลี่ยนไปแล้ว ข้อความนี้ยังไม่ได้ส่ง");
        const unsent = screen.getByRole("textbox", { name: "ข้อความนี้ยังไม่ได้ส่ง" });
        expect(unsent).toHaveValue("ขออัปเดต");
        expect(unsent).toHaveAttribute("readonly");
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    describe("while resolved", () => {
        const RESOLUTION = {
            resolvedAt: "2026-09-26T04:00:00.000Z",
            loadedAtMs: Date.parse("2026-09-27T04:00:00.000Z"),
        };
        const onTicketRefresh = vi.fn();
        const conversation = (status: ITTicketStatus, refreshVersion = 0, ticketRefreshing = false, loadedAtMs = RESOLUTION.loadedAtMs) => (
            <LiffITConversation
                ticketId={42}
                status={status}
                refreshVersion={refreshVersion}
                ticketRefreshing={ticketRefreshing}
                resolution={{ ...RESOLUTION, loadedAtMs }}
                onTicketRefresh={onTicketRefresh}
            />
        );
        const button = (name: string): HTMLElement => screen.getByRole("button", { name });
        async function openAndType() {
            const view = render(conversation("RESOLVED"));
            await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
            fireEvent.click(button("ยังไม่หาย"));
            fireEvent.change(screen.getByRole("textbox", { name: "อาการที่ยังพบ" }), { target: { value: "ยังเปิดไม่ติด" } });
            return view;
        }

        it("explains the closing time and keeps focus and text while the form opens and closes", async () => {
            const view = await openAndType();
            expect(screen.getByText(/แจ้งกลับได้ภายใน .+ หลังจากนั้นระบบจะปิดคำขอให้/)).toBeInTheDocument();
            expect(screen.getByRole("textbox", { name: "อาการที่ยังพบ" })).toHaveFocus();
            button("ไม่ส่งแล้ว").focus();
            fireEvent.click(button("ไม่ส่งแล้ว"));
            expect(button("ยังไม่หาย")).toHaveFocus();
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
            fireEvent.click(button("ยังไม่หาย"));
            expect(screen.getByRole("textbox", { name: "อาการที่ยังพบ" })).toHaveValue("ยังเปิดไม่ติด");
            view.rerender(conversation("RESOLVED", 0, false, Date.parse("2026-10-03T04:00:00.000Z")));
            expect(screen.getByText(/แจ้งกลับได้ก่อนที่ระบบจะปิดคำขอ/)).toBeInTheDocument();
        });

        it("retries with the same flag and key, then confirms and refreshes once", async () => {
            mocks.postComment.mockRejectedValueOnce(new LiffApiError("เชื่อมต่อไม่ได้", undefined));
            const view = await openAndType();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            expect(await screen.findByRole("alert")).toHaveTextContent("เชื่อมต่อไม่ได้");
            await waitFor(() => expect(button("ส่งข้อความเดิมอีกครั้ง")).toBeEnabled());
            fireEvent.click(button("ส่งข้อความเดิมอีกครั้ง"));
            const confirmation = await screen.findByText("ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”");
            expect(mocks.postComment.mock.calls).toEqual([
                [42, "ยังเปิดไม่ติด", [], "comment-attempt-1", true],
                [42, "ยังเปิดไม่ติด", [], "comment-attempt-1", true],
            ]);
            expect(onTicketRefresh).toHaveBeenCalledOnce();
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
            view.rerender(conversation("IN_PROGRESS", 1));
            expect(screen.getByRole("textbox", { name: "ตอบกลับ" })).toHaveValue("");
            expect(confirmation).toBeInTheDocument();
        });

        it("keeps a refused reopen readable after the Ticket closed", async () => {
            mocks.postComment.mockRejectedValueOnce(new LiffApiError("เปลี่ยนแปลง", 409, { code: "INVALID_TRANSITION" }));
            const view = await openAndType();
            button("ส่งและเปิดงานอีกครั้ง").focus();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            await waitFor(() => expect(onTicketRefresh).toHaveBeenCalledOnce());
            view.rerender(conversation("RESOLVED", 1, true));
            view.rerender(conversation("CLOSED", 1));
            expect(screen.getByRole("alert")).toHaveTextContent("สถานะคำขอเปลี่ยนไปแล้ว ข้อความนี้ยังไม่ได้ส่ง");
            expect(screen.getByRole("alert").parentElement).toHaveFocus();
            expect(screen.getByRole("textbox", { name: "ข้อความนี้ยังไม่ได้ส่ง" })).toHaveValue("ยังเปิดไม่ติด");
            expect(screen.getByText(/ถ้ายังพบปัญหา กรุณาสร้างคำขอใหม่/)).toBeInTheDocument();
        });

        it("withdraws the offer when the account may not comment", async () => {
            mocks.postComment.mockRejectedValueOnce(new LiffApiError("บัญชีนี้ส่งข้อความไม่ได้", 403));
            await openAndType();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            expect(await screen.findByText("บัญชีนี้ส่งข้อความไม่ได้")).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: /ยังไม่หาย|ส่งและเปิด/ })).not.toBeInTheDocument();
        });
    });

    describe("while the result of a message is unknown", () => {
        const RETRY = "ส่งข้อความเดิมอีกครั้ง";
        const NOTICE = 'ยังไม่รู้ว่าข้อความนี้ส่งสำเร็จหรือไม่ กรุณากด "ส่งข้อความเดิมอีกครั้ง" เพื่อยืนยันผล ระบบจะไม่สร้างข้อความซ้ำ';
        const RESOLUTION = { resolvedAt: "2026-09-26T04:00:00.000Z", loadedAtMs: Date.parse("2026-09-27T04:00:00.000Z") };
        const FILE = new File(["evidence"], "หลักฐาน.png", { type: "image/png" });
        const onTicketRefresh = vi.fn();
        const failure = (status: number | undefined, details?: unknown, recovered = false): LiffApiError =>
            new LiffApiError(`ล้มเหลว ${status}`, status, details, recovered ? { recovered: true, replayed: false } : undefined);
        const conversation = (status: ITTicketStatus, refreshVersion = 0, ticketRefreshing = false) => (
            <LiffITConversation
                ticketId={42}
                status={status}
                refreshVersion={refreshVersion}
                ticketRefreshing={ticketRefreshing}
                resolution={status === "RESOLVED" ? RESOLUTION : { ...RESOLUTION, resolvedAt: null }}
                onTicketRefresh={onTicketRefresh}
            />
        );
        const press = async (name: string): Promise<void> => {
            await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
        };
        const field = (): HTMLElement => screen.getByRole("textbox", { name: "ตอบกลับ" });
        const expectUnconfirmed = (): void => {
            expect(screen.getByText(NOTICE)).toBeInTheDocument();
            expect(screen.getByRole("button", { name: RETRY })).toBeEnabled();
            expect(screen.queryByText("ข้อความนี้ยังไม่ได้ส่ง")).not.toBeInTheDocument();
        };
        const expectOneMessage = (count: number, reopen = false, files: readonly File[] = []): void => {
            expect(mocks.postComment.mock.calls).toEqual(
                Array.from({ length: count }, () => [42, "ข้อความเดิม", files, "comment-attempt-1", reopen]),
            );
        };
        async function send(answer: LiffApiError, status: ITTicketStatus = "IN_PROGRESS", withFile = false) {
            mocks.postComment.mockRejectedValueOnce(answer);
            const view = render(conversation(status));
            await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
            const reopens = status === "RESOLVED";
            if (reopens) fireEvent.click(screen.getByRole("button", { name: "ยังไม่หาย" }));
            fireEvent.change(screen.getByRole("textbox"), { target: { value: " ข้อความเดิม " } });
            if (withFile) fireEvent.change(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)"), { target: { files: [FILE] } });
            await press(reopens ? "ส่งและเปิดงานอีกครั้ง" : "ส่งข้อความ");
            // Selected files are read before the request.
            await waitFor(() => expect(mocks.postComment).toHaveBeenCalledOnce());
            await act(async () => undefined);
            return view;
        }

        beforeEach(() => {
            mocks.postComment.mockReset();
            mocks.postComment.mockResolvedValue({ comment: COMMENT, replayed: true });
        });

        it.each([undefined, 500, 503, 409])("locks text and images after %s and sends the same attempt again", async (status) => {
            await send(failure(status), "IN_PROGRESS", true);
            expectUnconfirmed();
            if (status !== 409) {
                expect(field()).toBeDisabled();
                expect(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)")).toBeDisabled();
                expect(screen.getByRole("button", { name: "นำรูปภาพ หลักฐาน.png ออก" })).toBeDisabled();
                fireEvent.change(field(), { target: { value: "ข้อความอื่น" } });
                expect(field()).toHaveValue(" ข้อความเดิม ");
                expect(screen.queryByRole("button", { name: "ส่งข้อความ" })).not.toBeInTheDocument();
            }
            await press(RETRY);

            expectOneMessage(2, false, [FILE]);
            expect(screen.getByText("ข้อความนี้ส่งเรียบร้อยแล้ว")).toBeInTheDocument();
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(field()).toBeEnabled();
            expect(field()).toHaveValue("");
            expect(screen.queryByRole("list", { name: "รูปภาพที่เลือก" })).not.toBeInTheDocument();
        });

        it.each([
            ["401", failure(401)],
            ["401 after LINE connected again", failure(401, undefined, true)],
            ["403", failure(403)],
            ["429", failure(429)],
        ])("keeps the attempt when a retry gets %s", async (_name, answer) => {
            await send(failure(undefined));
            mocks.postComment.mockRejectedValueOnce(answer);
            await press(RETRY);
            expectUnconfirmed();
            await press(RETRY);
            expectOneMessage(3);
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(field()).toBeEnabled();
        });

        it.each([
            ["400", failure(400)],
            ["401", failure(401)],
            ["401 after LINE connected again", failure(401, undefined, true)],
            ["429", failure(429)],
        ])("unlocks after %s on a first attempt", async (_name, answer) => {
            await send(answer);
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(field()).toBeEnabled();
            fireEvent.change(field(), { target: { value: "ข้อความใหม่" } });
            await press("ส่งข้อความ");
            expect(mocks.postComment.mock.calls[1]?.slice(1, 4)).toEqual(["ข้อความใหม่", [], "comment-attempt-2"]);
        });

        it("offers the text as unsent after 403 on a first attempt", async () => {
            await send(failure(403));
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(screen.getByRole("textbox", { name: "ข้อความนี้ยังไม่ได้ส่ง" })).toHaveValue("ข้อความเดิม");
        });

        it("unlocks the text when a retry is refused", async () => {
            await send(failure(undefined));
            mocks.postComment.mockRejectedValueOnce(failure(409, { code: "TICKET_NOT_COMMENTABLE" }));
            await press(RETRY);
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(field()).toBeEnabled();
            expect(field()).toHaveValue(" ข้อความเดิม ");
            expect(onTicketRefresh).toHaveBeenCalledOnce();
        });

        it("keeps the notice and the retry after 403 and 409, during a refresh and on a closed Ticket", async () => {
            const view = await send(failure(409));
            expect(screen.getByRole("button", { name: "โหลดสถานะคำขอล่าสุด" })).toBeEnabled();
            mocks.postComment.mockRejectedValueOnce(failure(403));
            await press(RETRY);
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
            expectUnconfirmed();
            view.rerender(conversation("IN_PROGRESS", 1, true));
            expectUnconfirmed();
            for (const status of ["CANCELLED", "CLOSED"] as const) {
                view.rerender(conversation(status, 2));
                expectUnconfirmed();
            }
            await press(RETRY);
            expectOneMessage(3);
            expect(screen.getByText("ข้อความนี้ส่งเรียบร้อยแล้ว")).toBeInTheDocument();
        });

        it("keeps the notice when the conversation itself can no longer be read", async () => {
            const view = await send(failure(undefined));
            mocks.fetchConversation.mockRejectedValueOnce(failure(404));
            view.rerender(conversation("IN_PROGRESS", 1));
            await screen.findByRole("alert");
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
            expectUnconfirmed();
        });

        it("repeats a lost reopen with its flag after the Ticket shows IN_PROGRESS", async () => {
            const view = await send(failure(undefined), "RESOLVED");
            expect(screen.queryByRole("button", { name: "ไม่ส่งแล้ว" })).not.toBeInTheDocument();
            view.rerender(conversation("IN_PROGRESS", 1, true));
            view.rerender(conversation("IN_PROGRESS", 1));
            expectUnconfirmed();
            expect(field()).toBeDisabled();
            await press(RETRY);
            expectOneMessage(2, true);
            expect(onTicketRefresh).toHaveBeenCalledOnce();
            expect(field()).toHaveValue("");
        });

        it("does not offer another reopen beside an unknown one", async () => {
            const view = await send(failure(undefined), "RESOLVED");
            mocks.postComment.mockRejectedValueOnce(failure(403));
            await press(RETRY);
            expectUnconfirmed();
            view.rerender(conversation("RESOLVED", 1, true));
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
            expectUnconfirmed();
        });

        it("retries without reading the files again, and sends nothing when the first read fails", async () => {
            await send(failure(undefined), "IN_PROGRESS", true);
            vi.mocked(crypto.subtle.digest).mockRejectedValue(new Error("unreadable"));
            await press(RETRY);
            expectOneMessage(2, false, [FILE]);

            fireEvent.change(field(), { target: { value: "ข้อความใหม่" } });
            fireEvent.change(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)"), { target: { files: [FILE] } });
            await press("ส่งข้อความ");
            expect(await screen.findByRole("alert")).toHaveTextContent("อ่านรูปภาพที่เลือกไม่ได้");
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(mocks.postComment).toHaveBeenCalledTimes(2);
        });

        it("moves the focus to the retry, and to the result after it", async () => {
            mocks.postComment.mockRejectedValueOnce(failure(undefined));
            render(conversation("IN_PROGRESS"));
            fireEvent.change(await screen.findByRole("textbox"), { target: { value: "ข้อความเดิม" } });
            screen.getByRole("button", { name: "ส่งข้อความ" }).focus();
            await press("ส่งข้อความ");
            await waitFor(() => expect(screen.getByRole("button", { name: RETRY })).toHaveFocus());
            await press(RETRY);
            await waitFor(() => expect(screen.getByText("ข้อความนี้ส่งเรียบร้อยแล้ว").parentElement).toHaveFocus());
        });
    });

    it("does not claim that an unconfirmed message was not sent", async () => {
        mocks.postComment.mockRejectedValueOnce(new LiffApiError("เชื่อมต่อไม่ได้", undefined));
        const view = renderConversation("IN_PROGRESS");
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), { target: { value: "ขออัปเดต" } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await screen.findByRole("alert");
        view.rerender(
            <LiffITConversation ticketId={42} status="CLOSED" refreshVersion={1} ticketRefreshing={false} onTicketRefresh={vi.fn()} />,
        );
        expect(screen.queryByText("ข้อความนี้ยังไม่ได้ส่ง")).not.toBeInTheDocument();
    });

    it("does not update local state or revoke an attachment twice after a comment finishes post-unmount", async () => {
        const pending = deferred<{ comment: typeof COMMENT; replayed: false }>();
        mocks.postComment.mockReturnValueOnce(pending.promise);
        const view = renderConversation();
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ข้อความพร้อมหลักฐาน" },
        });
        fireEvent.change(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)"), {
            target: { files: [new File(["evidence"], "หลักฐาน.png", { type: "image/png" })] },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await waitFor(() => expect(mocks.postComment).toHaveBeenCalledTimes(1));

        view.unmount();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
        await act(async () => pending.resolve({ comment: COMMENT, replayed: false }));

        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(mocks.postComment).toHaveBeenCalledTimes(1);
    });
});
