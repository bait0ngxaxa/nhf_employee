import type { ReactElement, RefObject } from "react";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const IT_TICKET_CREATION_RETRY_LABEL = "ส่งคำขอเดิมอีกครั้ง";

/** Shown while a new Ticket may have been created and its form is locked. */
export function ITUnconfirmedTicketNotice({ error }: { readonly error: string | null }): ReactElement {
    return (
        <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            {error ? <p role="alert" className="font-medium">{error}</p> : null}
            <p role="status">
                ยังไม่รู้ว่าคำขอนี้ส่งสำเร็จหรือไม่ กรุณากด &quot;{IT_TICKET_CREATION_RETRY_LABEL}&quot; เพื่อยืนยันผล ระบบจะไม่สร้างคำขอซ้ำ
            </p>
        </div>
    );
}

/** Asks before a form is left whose Ticket may already exist. */
export function ITUnconfirmedTicketExitDialog({ open, canReadOwnTickets = true, fallbackFocusRef, onOpenChange, onLeave }: {
    readonly open: boolean;
    readonly canReadOwnTickets?: boolean;
    readonly fallbackFocusRef?: RefObject<HTMLElement | null>;
    readonly onOpenChange: (open: boolean) => void;
    readonly onLeave: () => void;
}): ReactElement {
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent fallbackFocusRef={fallbackFocusRef}>
                <AlertDialogHeader>
                    <AlertDialogTitle>ยังไม่รู้ผลการส่งคำขอ</AlertDialogTitle>
                    <AlertDialogDescription>
                        {canReadOwnTickets
                            ? "คำขออาจถูกส่งแล้ว กรุณาดูในรายการคำขอก่อนแจ้งเรื่องเดิมอีกครั้ง"
                            : "คำขออาจถูกส่งแล้ว กรุณาสอบถามทีม IT ก่อนแจ้งเรื่องเดิมอีกครั้ง"}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>กลับไปยืนยันผล</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={onLeave}>ออกจากแบบฟอร์ม</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
