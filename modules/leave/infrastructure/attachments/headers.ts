export function leaveAttachmentHeaders(contentType: string): Record<string, string> | null {
    if (contentType !== "image/webp" && contentType !== "application/pdf") return null;
    return {
        "Content-Type": contentType,
        "Content-Disposition": contentType === "application/pdf"
            ? 'attachment; filename="leave-attachment.pdf"'
            : "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    };
}
