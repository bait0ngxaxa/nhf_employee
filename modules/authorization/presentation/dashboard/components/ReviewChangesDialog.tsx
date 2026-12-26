"use client";

import type { ReactElement } from "react";
import { ArrowLeftRight, Loader2, Minus, Plus, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogScrollArea,
    DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/ui/utils";

import {
    coversScope,
    describeSources,
    type InheritedGrant,
    type PermissionChange,
} from "../permission-model";
import { getGrantScopeLabel } from "../permission-presentation";
import { FormError } from "./AuthorizationDialogs";
import { getGrantLabel } from "./PermissionRowItem";
import { getStoredGrantLabel } from "./StoredGrantSections";

const sections: readonly {
    readonly kind: PermissionChange["kind"];
    readonly title: string;
    readonly icon: LucideIcon;
    readonly titleClass: string;
    readonly listClass: string;
}[] = [
    { kind: "ADD", title: "เพิ่ม", icon: Plus, titleClass: "text-status-success-strong", listClass: "border-status-success-border bg-status-success-surface" },
    { kind: "CHANGE", title: "เปลี่ยน", icon: ArrowLeftRight, titleClass: "text-action-primary-foreground", listClass: "border-action-primary-border bg-action-primary-surface" },
    { kind: "REMOVE", title: "นำออก", icon: Minus, titleClass: "text-status-danger-strong", listClass: "border-status-danger-border bg-status-danger-surface" },
];

export function ReviewChangesDialog({
    open,
    targetName,
    affected,
    changes,
    inheritedGrants,
    multiScopeCapabilities,
    saving,
    error,
    onClose,
    onSave,
    onCloseAutoFocus,
}: {
    readonly open: boolean;
    readonly targetName: string;
    readonly affected: string;
    readonly changes: readonly PermissionChange[];
    readonly inheritedGrants: readonly InheritedGrant[];
    /** Capabilities where the scope is a choice, so the list must name it. */
    readonly multiScopeCapabilities: ReadonlySet<string>;
    readonly saving: boolean;
    readonly error: unknown;
    readonly onClose: () => void;
    readonly onSave: () => void;
    readonly onCloseAutoFocus: () => void;
}): ReactElement {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
            <DialogContent
                showCloseButton={false}
                className="rounded-2xl"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    onCloseAutoFocus();
                }}
            >
                <DialogHeader className="text-left">
                    <DialogTitle className="break-words leading-7 text-content-heading">
                        เปลี่ยนสิทธิ์ของ{targetName}
                    </DialogTitle>
                    <DialogDescription className="break-words leading-6 text-content-secondary">
                        {affected}
                    </DialogDescription>
                </DialogHeader>
                <DialogScrollArea className="-mx-6 space-y-4 px-6">
                    {sections.map(({ kind, title, icon: Icon, titleClass, listClass }) => {
                        const items = changes.filter((change) => change.kind === kind);
                        if (items.length === 0) return null;
                        return (
                            <section key={kind} aria-label={title}>
                                <h3 className={cn("text-sm font-bold", titleClass)}>{title}</h3>
                                <ul className={cn("mt-1.5 rounded-lg border", listClass)}>
                                    {items.map((change) => (
                                        <li key={`${change.capabilityKey}:${change.from}`} className="flex items-start gap-2.5 px-3.5 py-2">
                                            <Icon className={cn("mt-1 size-4 shrink-0", titleClass)} aria-hidden="true" />
                                            <ChangeText
                                                change={change}
                                                namesScope={multiScopeCapabilities.has(change.capabilityKey)}
                                                inheritedGrants={inheritedGrants}
                                            />
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        );
                    })}
                    {changes.length === 0 ? (
                        <p className="text-sm text-content-secondary">ข้อมูลล่าสุดตรงกับที่ต้องการแล้ว ไม่มีรายการที่ต้องบันทึก</p>
                    ) : null}
                    {error ? <FormError error={error} /> : null}
                </DialogScrollArea>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        กลับไปแก้
                    </Button>
                    <Button type="button" onClick={onSave} disabled={saving || changes.length === 0} aria-busy={saving}>
                        {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                        {saving ? "กำลังบันทึก" : `บันทึก ${changes.length} รายการ`}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ChangeText({
    change,
    namesScope,
    inheritedGrants,
}: {
    readonly change: PermissionChange;
    readonly namesScope: boolean;
    readonly inheritedGrants: readonly InheritedGrant[];
}): ReactElement {
    const remaining = change.kind === "REMOVE" ? describeRemaining(change, inheritedGrants) : null;
    return (
        <span className="min-w-0">
            <span className="block text-[15px] font-semibold leading-6 text-content-heading">
                {describeChange(change, namesScope)}
            </span>
            {remaining ? (
                <span className="block text-[13px] leading-5 text-content-secondary">{remaining}</span>
            ) : null}
        </span>
    );
}

function describeChange(change: PermissionChange, namesScope: boolean): string {
    const { capabilityKey, from, to } = change;
    if (!change.hasEffect && from !== null) return getStoredGrantLabel({ capabilityKey, scope: from });
    const label = getGrantLabel(capabilityKey);
    if (change.kind === "CHANGE" && from !== null && to !== null) {
        return `${label} (จาก${getGrantScopeLabel(from)} เป็น${getGrantScopeLabel(to)})`;
    }
    const scope = to ?? from;
    return namesScope && scope !== null ? `${label} (${getGrantScopeLabel(scope)})` : label;
}

function describeRemaining(
    change: PermissionChange,
    inheritedGrants: readonly InheritedGrant[],
): string | null {
    if (!change.hasEffect) return "ยังใช้ได้อยู่ เพราะพนักงานทุกคนทำได้อยู่แล้ว";
    const inherited = inheritedGrants.filter((grant) => grant.capabilityKey === change.capabilityKey);
    if (inherited.length === 0 || change.from === null) return null;
    const sources = describeSources(inherited);
    if (coversScope(inherited, change.from)) return `ยังใช้ได้อยู่ ${sources}`;
    const scopes = [...new Set(inherited.map((grant) => getGrantScopeLabel(grant.scope)))];
    return `ยังใช้ได้อยู่เฉพาะ${scopes.join(", ")} ${sources}`;
}
