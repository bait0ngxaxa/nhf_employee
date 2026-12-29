import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { VACATION_APPROVAL_NOTICE, needsVacationApprovalNotice } from "../../../domain/vacation-approval-notice";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";

interface ApprovalConfirmDialogProps {
    leave: PendingLeave | null;
    isProcessing: boolean;
    onOpenChange: (open: boolean) => void;
    onConfirm: () => Promise<void>;
}

export function ApprovalConfirmDialog({
    leave,
    isProcessing,
    onOpenChange,
    onConfirm,
}: ApprovalConfirmDialogProps) {
    return (
        <Dialog open={Boolean(leave)} onOpenChange={onOpenChange}>
            <DialogContent scrollMode="content">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-status-warning-foreground">
                        <AlertTriangle className="h-5 w-5" />
                        ยืนยันการอนุมัติคำขอพิเศษ
                    </DialogTitle>
                    <DialogDescription>
                        ตรวจสอบลาย้อนหลังหรือการลาเกินสิทธิ์ก่อนอนุมัติ รายการนี้มีผลต่อบันทึกการใช้งานหรือโควต้า
                    </DialogDescription>
                </DialogHeader>
                {leave ? (
                    <div className="space-y-2 rounded-lg border border-status-warning-border bg-status-warning-surface p-3 text-sm leading-6 text-status-warning-heading">
                        {needsVacationApprovalNotice(leave.leaveType) ? (
                            <p className="flex items-start gap-2 font-medium">
                                <AlertTriangle className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
                                <span className="min-w-0 break-words">{VACATION_APPROVAL_NOTICE}</span>
                            </p>
                        ) : null}
                        {leave.emergencyReason ? (
                            <p className="break-words">
                                <span className="font-semibold">เหตุผลในการลาย้อนหลัง:</span>{" "}
                                {leave.emergencyReason}
                            </p>
                        ) : null}
                        {leave.specialReason ? (
                            <p className="break-words">
                                <span className="font-semibold">เหตุผลพิเศษ:</span>{" "}
                                {leave.specialReason}
                            </p>
                        ) : null}
                        {leave.overQuotaDays > 0 ? (
                            <p>
                                <span className="font-semibold">เกินสิทธิ์:</span>{" "}
                                {leave.overQuotaDays} วัน
                            </p>
                        ) : null}
                    </div>
                ) : null}
                <DialogFooter>
                    <Button
                        variant="outline"
                        disabled={isProcessing}
                        onClick={() => onOpenChange(false)}
                    >
                        กลับไปตรวจสอบ
                    </Button>
                    <Button
                        disabled={isProcessing}
                        className={LEAVE_THEME_BUTTON_CLASS}
                        onClick={onConfirm}
                    >
                        {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                        ยืนยันอนุมัติ
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
