import { useEffect, useRef, type ReactElement, type RefObject } from "react";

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
import { isFocusLost } from "@/components/ui/dialog-return-focus";

export const STOCK_REQUEST_RETRY_LABEL = "ส่งคำขอเดิมอีกครั้ง";
/** Stands in place of the number of pieces on the button that opens the cart. */
export const STOCK_REQUEST_WAITING_LABEL = "รอยืนยันผลการส่ง";

/** Shown above the retry button while the cart may already be a saved request. */
export function StockUnconfirmedRequestNotice(): ReactElement {
    return (
        <p
            role="status"
            className="rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-2.5 text-sm leading-6 text-status-warning-strong"
        >
            ยังไม่รู้ว่าคำขอเบิกนี้ส่งสำเร็จหรือไม่ กรุณากด &quot;{STOCK_REQUEST_RETRY_LABEL}&quot; เพื่อยืนยันผล ระบบจะไม่สร้างคำขอซ้ำ
        </p>
    );
}

/**
 * The button is disabled while it sends, which takes the focus from it. Gives the
 * focus back when the answer got lost, unless the user moved on.
 */
export function useRetryButtonFocus(
    submitting: boolean,
    unconfirmed: boolean,
): RefObject<HTMLButtonElement | null> {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const wasSubmittingRef = useRef(submitting);

    useEffect(() => {
        const answerLost = wasSubmittingRef.current && unconfirmed;
        wasSubmittingRef.current = submitting;
        if (answerLost && isFocusLost()) {
            buttonRef.current?.focus();
        }
    }, [submitting, unconfirmed]);

    return buttonRef;
}

/** Asks before a cart is cleared that may already be a saved request. */
export function StockUnconfirmedClearDialog({
    open,
    ownRequestsTab,
    fallbackFocusRef,
    onOpenChange,
    onClear,
}: {
    readonly open: boolean;
    /** The tab that lists the user's own requests, or `null` when they cannot read them. */
    readonly ownRequestsTab: string | null;
    readonly fallbackFocusRef?: RefObject<HTMLElement | null>;
    readonly onOpenChange: (open: boolean) => void;
    readonly onClear: () => void;
}): ReactElement {
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent fallbackFocusRef={fallbackFocusRef}>
                <AlertDialogHeader>
                    <AlertDialogTitle>ยังไม่รู้ผลการส่งคำขอเบิก</AlertDialogTitle>
                    <AlertDialogDescription>
                        คำขออาจถูกส่งแล้ว หากล้างตะกร้าจะยืนยันผลไม่ได้อีก{" "}
                        {ownRequestsTab === null
                            ? "กรุณาสอบถามเจ้าหน้าที่พัสดุก่อนเบิกรายการเดิมอีกครั้ง"
                            : `กรุณาดูใน "${ownRequestsTab}" ก่อนเบิกรายการเดิมอีกครั้ง`}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="min-h-11">กลับไปยืนยันผล</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        onClick={onClear}
                        className="min-h-11"
                    >
                        ล้างตะกร้า
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
