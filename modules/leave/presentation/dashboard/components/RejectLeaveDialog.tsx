import type { RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { getEmployeeDisplayName } from "@/modules/employee/client";

interface RejectLeaveDialogProps {
    open: boolean;
    selectedLeave: PendingLeave | null;
    rejectReason: string;
    isProcessing: boolean;
    /** Takes the focus when the decided request is no longer in the list. */
    fallbackFocusRef: RefObject<HTMLElement | null>;
    onOpenChange: (open: boolean) => void;
    onRejectReasonChange: (value: string) => void;
    onConfirmReject: () => Promise<void>;
}

export function RejectLeaveDialog({
    open,
    selectedLeave,
    rejectReason,
    isProcessing,
    fallbackFocusRef,
    onOpenChange,
    onRejectReasonChange,
    onConfirmReject,
}: RejectLeaveDialogProps) {
    return (
        <Dialog open={open} onOpenChange={(nextOpen) => { if (!isProcessing) onOpenChange(nextOpen); }}>
            <DialogContent scrollMode="content" fallbackFocusRef={fallbackFocusRef}>
                <DialogHeader>
                    <DialogTitle>เหตุผลที่ไม่อนุมัติ</DialogTitle>
                    <DialogDescription>
                        กรุณาระบุเหตุผลที่ไม่อนุมัติการลาของ{" "}
                        {selectedLeave
                            ? getEmployeeDisplayName(selectedLeave.employee)
                            : "พนักงาน"}
                    </DialogDescription>
                </DialogHeader>
                <div className="py-4">
                    <Textarea
                        placeholder="ระบุเหตุผลที่ไม่อนุมัติ"
                        value={rejectReason}
                        onChange={(event) => onRejectReasonChange(event.target.value)}
                        className="resize-none"
                        rows={4}
                        maxLength={1000}
                        disabled={isProcessing}
                    />
                </div>
                <DialogFooter>
                    <Button variant="outline" disabled={isProcessing} onClick={() => onOpenChange(false)}>
                        ยกเลิก
                    </Button>
                    <Button
                        variant="destructive"
                        onClick={onConfirmReject}
                        disabled={!rejectReason.trim() || isProcessing}
                    >
                        {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                        ไม่อนุมัติ
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
