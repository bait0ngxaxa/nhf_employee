import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useCallback, useId, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/state";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { LIFF_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import {
    APPROVER_ACTION_COPY,
    describeApprovalLeave,
    describeApprovalOutcome,
    getApprovalReason,
    listApprovalWarnings,
    type ApprovalRequestKind,
} from "../approval-request";
import { ApprovalWarnings } from "../ApprovalWarnings";
import type { ApproverLeaveAction, LiffLeaveApprovalItem, LiffLeaveApprovalsResponse, LeavePaginationMetadata } from "../types";

type ApprovalCategory = "pending" | "notTakenPending" | "cancellationPending";

const GROUPS: readonly { category: ApprovalCategory; kind: ApprovalRequestKind; title: string }[] = [
    { category: "pending", kind: "LEAVE", title: "คำขอลา" },
    { category: "cancellationPending", kind: "CANCELLATION", title: "ขอยกเลิกวันลาที่อนุมัติแล้ว" },
    { category: "notTakenPending", kind: "NOT_TAKEN", title: "แจ้งว่าไม่ได้ใช้วันลา" },
];

/** Over every page of the three groups. */
export function countWaitingApprovals({ metadata }: Pick<LiffLeaveApprovalsResponse, "metadata">): number {
    return GROUPS.reduce((total, { category }) => total + metadata[category].totalItems, 0);
}

interface LiffLeaveApprovalsProps {
    approvals: LiffLeaveApprovalsResponse;
    isLoading: boolean;
    /** The card that was tapped, until its detail opens or fails to load. */
    openingRequestId?: string | null;
    onOpenDetail: (requestId: string) => void;
    onAction: (action: ApproverLeaveAction, request: LiffLeaveApprovalItem) => void;
    canUseAction?: (action: ApproverLeaveAction) => boolean;
    onPageChange: (
        category: ApprovalCategory,
        page: number,
    ) => void;
}

export function LiffLeaveApprovals({
    approvals,
    isLoading,
    openingRequestId = null,
    onOpenDetail,
    onAction,
    onPageChange,
    canUseAction = () => true,
}: LiffLeaveApprovalsProps): ReactElement {
    if (countWaitingApprovals(approvals) === 0) {
        // Before the first answer nothing is known, so it must not say that all is done.
        if (isLoading) return <LoadingState compact label="กำลังโหลดรายการรอพิจารณา…" />;
        return (
            <div className="border-y border-status-success-border bg-status-success-surface px-1 py-8 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-status-success-surface-strong text-status-success-strong">
                    <Check className="size-6" aria-hidden="true" />
                </div>
                <h2 className="mt-3 font-bold text-status-success-strong">พิจารณาครบแล้ว</h2>
            </div>
        );
    }

    return (
        <div className={`space-y-6 ${isLoading ? "opacity-60" : ""}`} aria-busy={isLoading}>
            <p role="status" className="sr-only">
                {openingRequestId ? "กำลังเปิดรายละเอียดคำขอลา" : ""}
            </p>
            {GROUPS.map(({ category, kind, title }) => (
                <ApprovalSection
                    key={category}
                    title={title}
                    kind={kind}
                    items={approvals[category]}
                    metadata={approvals.metadata[category]}
                    disabled={isLoading}
                    category={category}
                    openingRequestId={openingRequestId}
                    onOpenDetail={onOpenDetail}
                    onAction={onAction}
                    onPageChange={onPageChange}
                    canUseAction={canUseAction}
                />
            ))}
        </div>
    );
}

function ApprovalSection({
    title,
    kind,
    items,
    metadata,
    disabled,
    category,
    openingRequestId,
    onOpenDetail,
    onAction,
    onPageChange,
    canUseAction,
}: {
    title: string;
    kind: ApprovalRequestKind;
    items: LiffLeaveApprovalItem[];
    metadata: LeavePaginationMetadata;
    disabled: boolean;
    category: ApprovalCategory;
    openingRequestId: string | null;
    onOpenDetail: (requestId: string) => void;
    onAction: (action: ApproverLeaveAction, request: LiffLeaveApprovalItem) => void;
    onPageChange: LiffLeaveApprovalsProps["onPageChange"];
    canUseAction: (action: ApproverLeaveAction) => boolean;
}): ReactElement | null {
    const changeCategoryPage = useCallback(
        (page: number) => onPageChange(category, page),
        [category, onPageChange],
    );
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLElement>({
        currentPage: metadata.currentPage,
        totalPages: metadata.totalPages,
        onPageChange: changeCategoryPage,
    });

    if (metadata.totalItems === 0) return null;

    return (
        <section ref={anchorRef} className={cn(LIFF_SCROLL_ANCHOR_CLASS, "space-y-3")}>
            <h2 className="text-base/7 font-bold text-content-heading">
                {title}{" "}
                <span className="font-normal tabular-nums text-content-secondary">{metadata.totalItems}</span>
            </h2>
            <ul className="space-y-3">
                {items.map((item) => (
                    <ApprovalCard
                        key={item.id}
                        item={item}
                        kind={kind}
                        disabled={disabled}
                        isOpening={item.id === openingRequestId}
                        onOpenDetail={onOpenDetail}
                        onAction={onAction}
                        canUseAction={canUseAction}
                    />
                ))}
            </ul>
            {metadata.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`หน้าก่อนหน้าของ${title}`}
                        disabled={disabled || metadata.currentPage <= 1}
                        onClick={() => goToPage(metadata.currentPage - 1)}
                    >
                        <ChevronLeft aria-hidden="true" />
                    </Button>
                    <span className="text-sm font-semibold tabular-nums text-content-secondary">
                        หน้า {metadata.currentPage} / {metadata.totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`หน้าถัดไปของ${title}`}
                        disabled={disabled || metadata.currentPage >= metadata.totalPages}
                        onClick={() => goToPage(metadata.currentPage + 1)}
                    >
                        <ChevronRight aria-hidden="true" />
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

function ApprovalCard({
    item,
    kind,
    disabled,
    isOpening,
    onOpenDetail,
    onAction,
    canUseAction,
}: {
    item: LiffLeaveApprovalItem;
    kind: ApprovalRequestKind;
    disabled: boolean;
    isOpening: boolean;
    onOpenDetail: (requestId: string) => void;
    onAction: (action: ApproverLeaveAction, request: LiffLeaveApprovalItem) => void;
    canUseAction: (action: ApproverLeaveAction) => boolean;
}): ReactElement {
    const nameId = useId();
    const { title, dates } = describeApprovalLeave(item);
    const reason = getApprovalReason(kind, item);
    const outcome = describeApprovalOutcome(kind, item);
    const availableActions = item.availableActions.filter(canUseAction);

    return (
        <li className="overflow-hidden rounded-xl border border-border-subtle bg-surface-raised">
            {/* The button covers this part, so a tap anywhere above the decisions opens the detail. */}
            <div
                className={cn(
                    "relative flex items-start gap-2 px-3.5 pb-3 pt-3.5 text-sm/6 transition-colors has-[button:active]:bg-surface-subtle",
                    isOpening && "bg-surface-subtle",
                )}
            >
                <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                    <div className="text-content-secondary">
                        <h3 className="inline font-semibold text-content-heading">
                            <button
                                type="button"
                                disabled={disabled}
                                aria-busy={isOpening}
                                onClick={() => {
                                    if (!isOpening) onOpenDetail(item.id);
                                }}
                                className="text-left font-semibold outline-none after:absolute after:inset-0 after:rounded-t-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                            >
                                <span id={nameId}>{getEmployeeDisplayName(item.employee)}</span>{" "}
                                <span className="sr-only">ดูรายละเอียด</span>
                            </button>
                        </h3>
                        {" · "}{item.employee.dept?.name ?? "ไม่ระบุแผนก"}
                    </div>
                    <p className="font-semibold text-content-heading">{title}</p>
                    <p className="tabular-nums text-content-body">{dates}</p>
                    {reason ? <p className="line-clamp-3 text-content-body">{reason}</p> : null}
                    <ApprovalWarnings warnings={listApprovalWarnings(kind, item)} />
                    {outcome ? <p className="text-content-secondary">{outcome}</p> : null}
                    {item.attachments.length > 0 ? (
                        <p className="font-medium text-module-leave-badge-foreground">
                            แนบ {item.attachments.length} ไฟล์ แตะเพื่อเปิดดู
                        </p>
                    ) : null}
                </div>
                {isOpening ? (
                    <Loader2 className="mt-1 size-4 shrink-0 animate-spin text-module-leave-icon" aria-hidden="true" />
                ) : (
                    <ChevronRight className="mt-1 size-4 shrink-0 text-content-muted" aria-hidden="true" />
                )}
            </div>
            {availableActions.length > 0 ? (
                <LiffApproverActions
                    className="px-3.5 pb-3.5"
                    actions={availableActions}
                    disabled={disabled}
                    describedBy={nameId}
                    onAction={(action) => onAction(action, item)}
                />
            ) : null}
        </li>
    );
}

/** From left to right: the refusal first, the confirmation last. */
const ACTION_ORDER: readonly ApproverLeaveAction[] = [
    "REJECT",
    "REJECT_CANCELLATION",
    "APPROVE",
    "CONFIRM_CANCELLATION",
    "CONFIRM_NOT_TAKEN",
];

const ACTION_CLASS: Record<ApproverLeaveAction, string> = {
    APPROVE: "bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover",
    CONFIRM_CANCELLATION: "bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover",
    CONFIRM_NOT_TAKEN: "bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover",
    REJECT: "border border-status-danger-border bg-surface-raised text-status-danger-strong hover:bg-status-danger-surface",
    REJECT_CANCELLATION: "border border-border-strong bg-surface-raised text-content-body hover:bg-surface-subtle",
};

/** The decisions on a request, the same on the card and in its detail. */
export function LiffApproverActions({
    actions,
    disabled = false,
    describedBy,
    className,
    onAction,
}: {
    actions: readonly ApproverLeaveAction[];
    disabled?: boolean;
    describedBy?: string;
    className?: string;
    onAction: (action: ApproverLeaveAction) => void;
}): ReactElement {
    return (
        <div className={cn("flex gap-2", className)}>
            {ACTION_ORDER.filter((action) => actions.includes(action)).map((action) => (
                <Button
                    key={action}
                    type="button"
                    className={cn("min-h-12 min-w-0 flex-1", ACTION_CLASS[action])}
                    aria-describedby={describedBy}
                    disabled={disabled}
                    onClick={() => onAction(action)}
                >
                    {APPROVER_ACTION_COPY[action].label}
                </Button>
            ))}
        </div>
    );
}
