"use client";

import { useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { REFRESH_FAILED_AFTER_SAVE } from "../display";
import {
    EMPTY_PERMISSION_DRAFT,
    buildPermissionRows,
    getGrantableScopes,
    getNextScopeOnToggle,
    getOwnGrants,
    isBaseCapability,
    planGrantChanges,
    setDraftScope,
    summarizeChanges,
    toggleGrantWithoutEffect,
    type InheritedGrant,
    type PermissionAudience,
    type PermissionChange,
    type PermissionRow,
} from "../permission-model";
import type {
    AuthorizationAdministrationEffectiveAccessRowData,
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationOverviewData,
    AuthorizationCapabilityGrantChangesInput,
} from "../types";
import { BaseCapabilities } from "./BaseCapabilities";
import { PermissionChecklist } from "./PermissionChecklist";
import { ReviewChangesDialog } from "./ReviewChangesDialog";
import { GrantsWithoutEffect, InvalidGrants } from "./StoredGrantSections";
import { useReportUnsavedChanges, useUnsavedChanges } from "./UnsavedChanges";

/**
 * Checklist, draft and save of one target. The draft lives here, so render it
 * with a key per target: leaving the target discards the draft.
 */
export function PermissionEditor({
    audience,
    targetName,
    affected,
    capabilities,
    grants,
    inheritedGrants,
    effectiveAccess,
    onSave,
    onRefresh,
    children,
}: {
    readonly audience: PermissionAudience;
    readonly targetName: string;
    readonly affected: string;
    readonly capabilities: AuthorizationAdministrationOverviewData["capabilities"];
    readonly grants: readonly AuthorizationAdministrationGrantProjectionData[];
    readonly inheritedGrants: readonly InheritedGrant[];
    readonly effectiveAccess?: readonly AuthorizationAdministrationEffectiveAccessRowData[];
    readonly onSave: (changes: AuthorizationCapabilityGrantChangesInput) => Promise<unknown>;
    readonly onRefresh: () => Promise<void>;
    /** Sections that follow the checklist but do not belong to the draft. */
    readonly children?: ReactNode;
}): ReactElement {
    const headingRef = useRef<HTMLHeadingElement>(null);
    const reviewButtonRef = useRef<HTMLButtonElement>(null);
    const [draft, setDraft] = useState(EMPTY_PERMISSION_DRAFT);
    const [reviewing, setReviewing] = useState(false);
    /** What is being saved. The live plan empties as soon as the refresh arrives. */
    const [savingChanges, setSavingChanges] = useState<readonly PermissionChange[] | null>(null);
    const [error, setError] = useState<unknown>(null);

    const ownGrants = useMemo(
        () => getOwnGrants(grants, capabilities, audience),
        [audience, capabilities, grants],
    );
    const plan = useMemo(() => planGrantChanges(ownGrants, draft), [draft, ownGrants]);
    const rows = useMemo(
        () => buildPermissionRows({ capabilities, audience, ownGrants, inheritedGrants, draft, plan }),
        [audience, capabilities, draft, inheritedGrants, ownGrants, plan],
    );
    const details = useMemo(() => groupByCapability(effectiveAccess), [effectiveAccess]);
    const saving = savingChanges !== null;
    const dirty = plan.changes.length > 0;
    useReportUnsavedChanges(dirty);

    const changeScope = (row: PermissionRow, scope: string | null): void =>
        setDraft((current) => setDraftScope(current, ownGrants, row.capabilityKey, scope));

    const refreshed = async (): Promise<boolean> => {
        try {
            await onRefresh();
            return true;
        } catch {
            return false;
        }
    };

    const save = async (): Promise<void> => {
        const { add, remove, changes } = plan;
        setSavingChanges(changes);
        setError(null);
        try {
            await onSave({ add: [...add], remove: [...remove] });
        } catch (saveError) {
            await refreshed();
            setError(saveError);
            setSavingChanges(null);
            return;
        }
        const upToDate = await refreshed();
        setDraft(EMPTY_PERMISSION_DRAFT);
        setReviewing(false);
        setSavingChanges(null);
        toast.success(
            `บันทึกแล้ว ${changes.length} รายการ`,
            upToDate ? undefined : { description: REFRESH_FAILED_AFTER_SAVE },
        );
    };

    return (
        <div data-navigation-dirty={dirty} data-navigation-submitting={saving} className="space-y-3.5">
            <PermissionChecklist
                title={`สิทธิ์ของ${targetName}`}
                headingRef={headingRef}
                rows={rows}
                personal={audience === "USER"}
                disabled={saving}
                details={details}
                onToggle={(row) => changeScope(row, getNextScopeOnToggle(row, ownGrants))}
                onScopeChange={changeScope}
            />
            <GrantsWithoutEffect
                grants={ownGrants.filter((grant) => !grant.hasEffect)}
                removed={draft.removedWithoutEffect}
                disabled={saving}
                onToggle={(grant) => setDraft((current) => toggleGrantWithoutEffect(current, grant))}
            />
            <InvalidGrants grants={grants.filter((grant) => grant.validation.status === "INVALID")} />
            <BaseCapabilities
                capabilities={capabilities.filter((capability) => isBaseCapability(capability, audience))}
                details={details}
            />
            {children}
            {dirty ? (
                <UnsavedChangesBar
                    summary={summarizeChanges(plan.changes)}
                    disabled={saving}
                    reviewButtonRef={reviewButtonRef}
                    onClear={() => {
                        setDraft(EMPTY_PERMISSION_DRAFT);
                        headingRef.current?.focus({ preventScroll: true });
                    }}
                    onReview={() => {
                        setError(null);
                        setReviewing(true);
                    }}
                />
            ) : null}
            <ReviewChangesDialog
                open={reviewing}
                targetName={targetName}
                affected={affected}
                changes={savingChanges ?? plan.changes}
                inheritedGrants={inheritedGrants}
                multiScopeCapabilities={new Set(capabilities
                    .filter((capability) => getGrantableScopes(capability, audience).length > 1)
                    .map((capability) => capability.key))}
                saving={saving}
                error={error}
                onClose={() => setReviewing(false)}
                onSave={() => void save()}
                onCloseAutoFocus={() => (reviewButtonRef.current ?? headingRef.current)?.focus()}
            />
        </div>
    );
}

function UnsavedChangesBar({
    summary,
    disabled,
    reviewButtonRef,
    onClear,
    onReview,
}: {
    readonly summary: string;
    readonly disabled: boolean;
    readonly reviewButtonRef: React.RefObject<HTMLButtonElement | null>;
    readonly onClear: () => void;
    readonly onReview: () => void;
}): ReactElement | null {
    const { barSlot } = useUnsavedChanges();
    if (!barSlot) return null;
    return createPortal(
        <div
            role="region"
            aria-label="การเปลี่ยนแปลงที่ยังไม่บันทึก"
            className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 rounded-b-xl border-t border-border-strong bg-surface-raised px-4 py-3 shadow-[0_-6px_20px_color-mix(in_oklch,var(--overlay)_10%,transparent)] sm:rounded-b-2xl sm:px-6 xl:px-8"
        >
            <p role="status" className="text-[15px] font-semibold text-content-heading">
                ยังไม่บันทึก: {summary}
            </p>
            <div className="flex gap-2.5">
                <Button type="button" variant="outline" onClick={onClear} disabled={disabled}>ล้าง</Button>
                <Button ref={reviewButtonRef} type="button" onClick={onReview} disabled={disabled}>
                    ตรวจและบันทึก
                </Button>
            </div>
        </div>,
        barSlot,
    );
}

function groupByCapability(
    rows: readonly AuthorizationAdministrationEffectiveAccessRowData[] | undefined,
): ReadonlyMap<string, readonly AuthorizationAdministrationEffectiveAccessRowData[]> | undefined {
    if (rows === undefined) return undefined;
    const groups = new Map<string, AuthorizationAdministrationEffectiveAccessRowData[]>();
    for (const row of rows) {
        const group = groups.get(row.capability.key);
        if (group) group.push(row);
        else groups.set(row.capability.key, [row]);
    }
    return groups;
}
