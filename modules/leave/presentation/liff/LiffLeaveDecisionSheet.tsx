"use client";

import { Loader2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetScrollArea,
    SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { APPROVER_ACTION_COPY } from "../approval-request";
import { ApprovalWarnings } from "../ApprovalWarnings";
import type { LiffLeaveAvailableAction } from "./LiffLeaveRequestDetail";

export interface LiffLeaveMutationIntent {
    requestId: string;
    action: LiffLeaveAvailableAction;
    title: string;
    summary: string;
    /** Whose request the approver decides on. */
    employeeName?: string;
    /** What the decision does, for an approver. */
    effect?: string | null;
    /** Shown in full before an approval. */
    warnings?: readonly string[];
    specialReason?: string | null;
}

interface LiffLeaveDecisionSheetProps {
    intent: LiffLeaveMutationIntent | null;
    busy: boolean;
    error: string | null;
    onOpenChange: (open: boolean) => void;
    onConfirm: (reason: string | undefined) => void | Promise<void>;
}

type ReasonRule = "NONE" | "OPTIONAL_LONG" | "REQUIRED" | "REQUIRED_LONG";

const MINIMUM_LONG_REASON_LENGTH = 5;

const ACTION_CONTENT: Record<LiffLeaveAvailableAction, {
    heading: string;
    consequence?: string;
    confirmLabel: string;
    reasonLabel?: string;
    reasonPlaceholder?: string;
    reasonRule?: ReasonRule;
    destructive?: boolean;
}> = {
    CANCEL: {
        heading: "ยกเลิกคำขอลา?",
        consequence: "คำขอที่ยังรออนุมัติจะถูกยกเลิกทันที",
        confirmLabel: "ยืนยันยกเลิก",
        destructive: true,
    },
    REQUEST_CANCELLATION: {
        heading: "ขอยกเลิกวันลา?",
        consequence: "ผู้อนุมัติต้องพิจารณาก่อน ระบบจึงจะยกเลิกวันลาและคืนโควต้า",
        confirmLabel: "ส่งคำขอยกเลิก",
        reasonLabel: "เหตุผล (ไม่บังคับ)",
        reasonPlaceholder: "ระบุเหตุผลที่ต้องการยกเลิก",
        reasonRule: "OPTIONAL_LONG",
    },
    REQUEST_NOT_TAKEN: {
        heading: "แจ้งไม่ได้ใช้วันลา?",
        consequence: "ผู้อนุมัติต้องยืนยันก่อน ระบบจึงจะคืนโควต้า",
        confirmLabel: "ส่งคำขอ",
        reasonLabel: "เหตุผลหรือรายละเอียด",
        reasonPlaceholder: "ระบุว่าเหตุใดจึงไม่ได้ใช้วันลา",
        reasonRule: "REQUIRED_LONG",
    },
    APPROVE: {
        heading: APPROVER_ACTION_COPY.APPROVE.question,
        confirmLabel: APPROVER_ACTION_COPY.APPROVE.label,
    },
    REJECT: {
        heading: APPROVER_ACTION_COPY.REJECT.question,
        confirmLabel: APPROVER_ACTION_COPY.REJECT.label,
        reasonLabel: "เหตุผลที่ไม่อนุมัติ",
        reasonPlaceholder: "พนักงานจะเห็นข้อความนี้",
        reasonRule: "REQUIRED",
        destructive: true,
    },
    CONFIRM_NOT_TAKEN: {
        heading: APPROVER_ACTION_COPY.CONFIRM_NOT_TAKEN.question,
        confirmLabel: APPROVER_ACTION_COPY.CONFIRM_NOT_TAKEN.label,
    },
    CONFIRM_CANCELLATION: {
        heading: APPROVER_ACTION_COPY.CONFIRM_CANCELLATION.question,
        confirmLabel: APPROVER_ACTION_COPY.CONFIRM_CANCELLATION.label,
    },
    REJECT_CANCELLATION: {
        heading: APPROVER_ACTION_COPY.REJECT_CANCELLATION.question,
        confirmLabel: APPROVER_ACTION_COPY.REJECT_CANCELLATION.label,
        reasonLabel: "เหตุผล (ไม่บังคับ)",
        reasonPlaceholder: "ระบุเหตุผลให้พนักงานทราบ",
    },
};

function getReasonValidationMessage(
    rule: ReasonRule,
    reason: string,
): string | null {
    const length = reason.trim().length;

    if (rule === "REQUIRED" && length === 0) {
        return "กรุณาระบุเหตุผลในการไม่อนุมัติ";
    }
    if (rule === "REQUIRED_LONG" && length < MINIMUM_LONG_REASON_LENGTH) {
        return "กรุณาระบุอย่างน้อย 5 ตัวอักษร";
    }
    if (
        rule === "OPTIONAL_LONG"
        && length > 0
        && length < MINIMUM_LONG_REASON_LENGTH
    ) {
        return "หากระบุเหตุผล กรุณาระบุอย่างน้อย 5 ตัวอักษร";
    }
    return null;
}

export function LiffLeaveDecisionSheet({ intent, ...props }: LiffLeaveDecisionSheetProps): ReactElement | null {
    if (!intent) return null;

    return (
        <LiffLeaveDecisionSession
            key={`${intent.requestId}:${intent.action}`}
            intent={intent}
            {...props}
        />
    );
}

function LiffLeaveDecisionSession({
    intent,
    busy,
    error,
    onOpenChange,
    onConfirm,
}: LiffLeaveDecisionSheetProps): ReactElement {
    const [reason, setReason] = useState("");
    const content = intent ? ACTION_CONTENT[intent.action] : null;

    const reasonValidationMessage = getReasonValidationMessage(
        content?.reasonRule ?? "NONE",
        reason,
    );
    const reasonInvalid = reasonValidationMessage !== null;

    return (
        <Sheet
            open={intent !== null}
            onOpenChange={(open) => {
                if (!busy) onOpenChange(open);
            }}
        >
            <SheetContent
                side="bottom"
                scrollMode="area"
                closeButtonLabel="ปิดการยืนยันดำเนินการคำขอลา"
                className="gap-0 rounded-t-xl border-0 p-0 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2"
            >
                {intent && content ? (
                    <>
                        <SheetHeader className="shrink-0 border-b border-border-subtle bg-surface px-4 py-4 pr-12 text-left">
                            <SheetTitle className="text-xl">{content.heading}</SheetTitle>
                            <SheetDescription className="leading-6 [overflow-wrap:anywhere]">
                                {intent.employeeName ? (
                                    <span className="block text-content-heading">{intent.employeeName}</span>
                                ) : null}
                                {intent.title} · {intent.summary}
                            </SheetDescription>
                        </SheetHeader>
                        <SheetScrollArea className="space-y-4 px-4 py-4 scroll-pb-4 empty:hidden">
                            {content.consequence ?? intent.effect ? (
                                <div className="border-y border-border-subtle py-3 text-sm leading-6 text-content-body">
                                    {content.consequence ?? intent.effect}
                                </div>
                            ) : null}
                            {intent.action === "APPROVE" ? (
                                <ApprovalWarnings warnings={intent.warnings ?? []} />
                            ) : null}
                            {content.reasonLabel ? (
                                <label className="grid gap-2 text-sm font-medium text-content-heading">
                                    {content.reasonLabel}
                                    <Textarea
                                        value={reason}
                                        rows={4}
                                        maxLength={1000}
                                        className="min-h-24 resize-none"
                                        placeholder={content.reasonPlaceholder}
                                        disabled={busy}
                                        aria-invalid={reasonInvalid}
                                        aria-describedby={reasonInvalid
                                            ? "liff-leave-decision-reason-error"
                                            : undefined}
                                        onChange={(event) => setReason(event.target.value)}
                                    />
                                    {reasonValidationMessage ? (
                                        <span
                                            id="liff-leave-decision-reason-error"
                                            className="text-xs font-normal text-status-danger-strong"
                                        >
                                            {reasonValidationMessage}
                                        </span>
                                    ) : null}
                                </label>
                            ) : null}
                            {error ? (
                                <p role="alert" className="text-sm font-medium leading-6 text-status-danger-strong">
                                    {error}
                                </p>
                            ) : null}
                        </SheetScrollArea>
                        <div className="shrink-0 border-t border-border-subtle bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                            <div className="grid grid-cols-2 gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="min-h-12"
                                    disabled={busy}
                                    onClick={() => onOpenChange(false)}
                                >
                                    กลับ
                                </Button>
                                <Button
                                    type="button"
                                    variant={content.destructive ? "destructive" : "default"}
                                    className={content.destructive
                                        ? "min-h-12"
                                        : "min-h-12 bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover"}
                                    disabled={busy || reasonInvalid}
                                    aria-busy={busy}
                                    onClick={() => void onConfirm(reason.trim() || undefined)}
                                >
                                    {busy ? (
                                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                    ) : null}
                                    {busy ? "กำลังดำเนินการ…" : content.confirmLabel}
                                </Button>
                            </div>
                        </div>
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}
