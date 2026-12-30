import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fetchLiffLeaveAttachment } from "./api";
import { LiffLeaveAttachments } from "./LiffLeaveAttachments";

vi.mock("./api", () => ({ fetchLiffLeaveAttachment: vi.fn() }));
vi.mock("../LeavePdfViewer", () => ({
    LeavePdfViewer: ({ file }: { file: Blob }) => <div role="document">{file.type}</div>,
}));

afterEach(() => vi.restoreAllMocks());

it("shows only the selected LIFF attachment when switching between PDF and image", async () => {
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:proof");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const pdf = new Blob(["%PDF-"], { type: "application/pdf" });
    const image = new Blob(["image"], { type: "image/webp" });
    vi.mocked(fetchLiffLeaveAttachment)
        .mockResolvedValueOnce(pdf).mockResolvedValueOnce(image).mockResolvedValueOnce(pdf);
    const attachments = [pdf, image].map((file, index) => ({
        id: String(index), contentType: file.type, sizeBytes: file.size,
        width: null, height: null, viewUrl: "/attachments/" + index,
    }));
    render(<LiffLeaveAttachments attachments={attachments} />);
    const first = screen.getByRole("button", { name: "ไฟล์ที่ 1" });
    fireEvent.click(first);
    expect(await screen.findByRole("document")).toHaveTextContent(pdf.type);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ไฟล์ที่ 2" }));
    expect(await screen.findByRole("img")).toHaveAttribute("src", "blob:proof");
    expect(create).toHaveBeenCalledWith(image);
    expect(screen.queryByRole("document")).not.toBeInTheDocument();
    fireEvent.click(first);
    expect(await screen.findByRole("document")).toHaveTextContent(pdf.type);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(revoke).toHaveBeenCalledWith("blob:proof");
});
