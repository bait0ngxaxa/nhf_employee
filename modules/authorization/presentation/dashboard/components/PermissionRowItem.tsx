"use client";

import { useId, useState, type ReactElement } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/ui/utils";

import { describeSources, type PermissionRow } from "../permission-model";
import { getCapabilityPresentation, getGrantScopeLabel } from "../permission-presentation";
import type { AuthorizationAdministrationEffectiveAccessRowData } from "../types";
import { CapabilityDetailsButton, CapabilityDetailsPanel } from "./CapabilityDetails";

type RowTag = { readonly text: string; readonly className: string };

const changeStyles = {
    ADD: { text: "จะเพิ่ม", className: "text-status-success-strong", surface: "bg-status-success-surface" },
    CHANGE: { text: "จะเปลี่ยน", className: "text-action-primary-foreground", surface: "bg-action-primary-surface" },
    REMOVE: { text: "จะนำออก", className: "text-status-danger-strong", surface: "bg-status-danger-surface" },
} as const;

const rowText = {
    label: "block text-[15px] font-semibold leading-[1.375rem] text-content-heading",
    hint: "block text-[13px] leading-5 text-content-secondary",
} as const;

export function PermissionRowItem({
    row,
    personal,
    disabled,
    details,
    onToggle,
    onScopeChange,
}: {
    readonly row: PermissionRow;
    /** True on the person view, where an own grant is an exception worth naming. */
    readonly personal: boolean;
    readonly disabled: boolean;
    readonly details?: readonly AuthorizationAdministrationEffectiveAccessRowData[];
    readonly onToggle: () => void;
    readonly onScopeChange: (scope: string) => void;
}): ReactElement {
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const label = getGrantLabel(row.capabilityKey);
    const hint = getRowHint(row);
    const tag = getRowTag(row, personal);
    const describedBy = [hint && `${id}-hint`, tag && `${id}-tag`].filter(Boolean).join(" ");
    const surface = row.locked
        ? "bg-surface-subtle"
        : row.change ? changeStyles[row.change.kind].surface : undefined;
    const text = (
        <span className="min-w-0">
            <span id={`${id}-label`} className={rowText.label}>{label}</span>
            {hint ? <span id={`${id}-hint`} className={rowText.hint}>{hint}</span> : null}
        </span>
    );

    return (
        <li className={surface} data-capability-row>
            <div className="flex items-start">
                {row.locked ? (
                    <div className="flex min-h-11 min-w-0 flex-1 items-start gap-3 py-2.5 pl-4 pr-3">
                        <Check className="mt-px size-5 shrink-0 text-content-secondary" aria-hidden="true" />
                        {text}
                    </div>
                ) : (
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-2.5 pl-4 pr-3">
                        <input
                            type="checkbox"
                            className="mt-px size-5 shrink-0 accent-action-primary-solid dark:scheme-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
                            checked={row.scope !== null}
                            disabled={disabled}
                            aria-labelledby={`${id}-label`}
                            aria-describedby={describedBy || undefined}
                            onChange={onToggle}
                        />
                        {text}
                    </label>
                )}
                {tag ? (
                    <span
                        id={`${id}-tag`}
                        className={cn("shrink-0 whitespace-nowrap py-3 pr-3 text-[13px] font-bold leading-5", tag.className)}
                    >
                        {tag.text}
                    </span>
                ) : null}
                {details ? (
                    <CapabilityDetailsButton
                        label={label}
                        panelId={`${id}-details`}
                        expanded={expanded}
                        onToggle={() => setExpanded((current) => !current)}
                    />
                ) : null}
            </div>
            {row.scope !== null && row.choices.length > 1 ? (
                <div className="pb-3 pl-12 pr-4">
                    <select
                        aria-label={`ขอบเขตของ ${label}`}
                        value={row.scope}
                        disabled={disabled}
                        onChange={(event) => onScopeChange(event.target.value)}
                        className="h-11 rounded-md border border-input bg-surface-raised px-3 text-sm font-semibold text-content-heading focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                    >
                        {row.choices.map((scope) => (
                            <option key={scope} value={scope}>{getGrantScopeLabel(scope)}</option>
                        ))}
                    </select>
                </div>
            ) : null}
            {details && expanded ? (
                <CapabilityDetailsPanel id={`${id}-details`} label={label} rows={details} />
            ) : null}
        </li>
    );
}

export function getGrantLabel(capabilityKey: string): string {
    const presentation = getCapabilityPresentation(capabilityKey);
    return presentation?.grantLabel ?? presentation?.actionLabel ?? "สิทธิ์ที่ต้องตรวจสอบ";
}

function getRowHint(row: PermissionRow): string | undefined {
    if (row.inherited.length === 0) return getCapabilityPresentation(row.capabilityKey)?.grantHint;
    const sources = describeSources(row.inherited);
    if (row.locked) return sources;
    if (row.persisted || row.scope !== null) return `${sources} ด้วย`;
    const scopes = [...new Set(row.inherited.map((grant) => getGrantScopeLabel(grant.scope)))];
    return `${sources} (${scopes.join(", ")})`;
}

function getRowTag(row: PermissionRow, personal: boolean): RowTag | null {
    if (row.change) return changeStyles[row.change.kind];
    return personal && row.persisted
        ? { text: "เฉพาะคนนี้", className: "text-action-primary-foreground" }
        : null;
}
