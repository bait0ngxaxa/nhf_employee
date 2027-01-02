import { Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/ui/utils";
import type { LeaveSubmissionState } from "../domain/approver-eligibility";

interface NoticeContent {
    title: string;
    text: string;
    icon: LucideIcon;
    surfaceClass: string;
    iconClass: string;
    textClass: string;
}

const NOTICES: Record<Exclude<LeaveSubmissionState, "READY">, NoticeContent> = {
    NO_APPROVER: {
        title: "ยังยื่นคำขอลาไม่ได้",
        text: "คุณยังไม่มีผู้อนุมัติที่ใช้งานได้ในระบบ กรุณาติดต่อผู้ดูแลระบบให้กำหนดผู้อนุมัติก่อน",
        icon: TriangleAlert,
        surfaceClass: "border-status-warning-border bg-status-warning-surface",
        iconClass: "text-status-warning-foreground",
        textClass: "text-status-warning-strong",
    },
    // True for an executive and for a team leader whose approver was forgotten: the data cannot tell them apart.
    APPROVER_ONLY: {
        title: "บัญชีนี้ไม่ได้ตั้งค่าให้ยื่นลา",
        text: "คุณอนุมัติการลาของพนักงานได้ตามปกติ หากต้องการยื่นลาของตัวเองในระบบ กรุณาติดต่อผู้ดูแลระบบ",
        icon: Info,
        surfaceClass: "border-status-info-border bg-status-info-surface",
        iconClass: "text-status-info-foreground",
        textClass: "text-status-info-strong",
    },
};

interface LeaveSubmissionNoticeProps {
    /** For `aria-describedby` of the button that cannot be used. */
    id: string;
    /** Missing before the first answer, after a failed load and from an older server: nothing is said then. */
    state: LeaveSubmissionState | undefined;
    onOpenApprovals?: () => void;
}

/** Says before the form is opened that a request cannot be submitted. The server still decides. */
export function LeaveSubmissionNotice({
    id,
    state,
    onOpenApprovals,
}: LeaveSubmissionNoticeProps): ReactElement | null {
    if (state !== "NO_APPROVER" && state !== "APPROVER_ONLY") return null;
    const { title, text, icon: Icon, surfaceClass, iconClass, textClass } = NOTICES[state];

    return (
        <div className={cn("flex flex-wrap items-center gap-3 rounded-xl border p-4", surfaceClass)}>
            <div id={id} role="status" className={cn("flex min-w-0 flex-[1_1_16rem] gap-3", textClass)}>
                <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", iconClass)} />
                <div className="min-w-0">
                    <p className="text-base/6 font-semibold">{title}</p>
                    <p className="max-w-[80ch] text-sm/6">{text}</p>
                </div>
            </div>
            {state === "APPROVER_ONLY" && onOpenApprovals ? (
                <Button type="button" variant="outline" onClick={onOpenApprovals}>
                    ไปหน้าอนุมัติการลา
                </Button>
            ) : null}
        </div>
    );
}
