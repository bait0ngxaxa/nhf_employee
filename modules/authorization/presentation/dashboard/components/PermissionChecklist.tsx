"use client";

import { useId, useState, type ReactElement, type RefObject } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { isIncompleteITOperator, type PermissionRow } from "../permission-model";
import {
    getAuthorizationDomainPresentation,
    getCapabilityDisplayOrder,
    getCapabilitySearchText,
} from "../permission-presentation";
import type { AuthorizationAdministrationEffectiveAccessRowData } from "../types";
import { PermissionRowItem } from "./PermissionRowItem";

const LEFT_DOMAINS = ["stock", "it", "employee", "audit"];
const RIGHT_DOMAINS = ["leave", "routine", "email"];

interface DomainGroup {
    readonly domain: string;
    readonly rows: readonly PermissionRow[];
}

export interface PermissionChecklistProps {
    readonly title: string;
    readonly headingRef: RefObject<HTMLHeadingElement | null>;
    readonly rows: readonly PermissionRow[];
    readonly personal: boolean;
    readonly disabled: boolean;
    readonly details?: ReadonlyMap<string, readonly AuthorizationAdministrationEffectiveAccessRowData[]>;
    readonly onToggle: (row: PermissionRow) => void;
    readonly onScopeChange: (row: PermissionRow, scope: string) => void;
}

function isHeld(row: PermissionRow): boolean {
    return row.locked || row.scope !== null;
}

/** A domain this file does not know goes last on the right; it must never disappear. */
function groupIntoColumns(
    rows: readonly PermissionRow[],
): readonly [readonly DomainGroup[], readonly DomainGroup[]] {
    const known = new Set([...LEFT_DOMAINS, ...RIGHT_DOMAINS]);
    const others = [...new Set(rows.map((row) => row.domain))].filter((domain) => !known.has(domain));
    const toGroups = (domains: readonly string[]): readonly DomainGroup[] => domains
        .map((domain) => ({
            domain,
            rows: rows
                .filter((row) => row.domain === domain)
                .sort((left, right) =>
                    getCapabilityDisplayOrder(left.capabilityKey) - getCapabilityDisplayOrder(right.capabilityKey)),
        }))
        .filter((group) => group.rows.length > 0);
    return [toGroups(LEFT_DOMAINS), toGroups([...RIGHT_DOMAINS, ...others])];
}

export function PermissionChecklist({
    title,
    headingRef,
    rows,
    ...rowProps
}: PermissionChecklistProps): ReactElement {
    const searchId = useId();
    const [query, setQuery] = useState("");
    const [onlyHeld, setOnlyHeld] = useState(false);
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const isVisible = (row: PermissionRow): boolean =>
        (!onlyHeld || isHeld(row) || row.change !== null)
        && (normalizedQuery === ""
            || getCapabilitySearchText(row.capabilityKey, row.domain).includes(normalizedQuery));
    const columns = groupIntoColumns(rows);
    const incompleteITOperator = isIncompleteITOperator(rows);

    return (
        <section className="@container space-y-3.5" aria-label={title}>
            <h3
                ref={headingRef}
                tabIndex={-1}
                className="break-words rounded-sm text-base font-semibold text-content-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-dashboard-workspace"
            >
                {title}
            </h3>
            <div className="flex flex-wrap items-end gap-2.5">
                <div className="min-w-0 flex-[1_1_14rem] space-y-1.5">
                    <Label htmlFor={searchId}>ค้นหาสิทธิ์</Label>
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-content-muted" aria-hidden="true" />
                        <Input
                            id={searchId}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="เช่น เบิก, Ticket, ลา"
                            autoComplete="off"
                            className="bg-surface-raised pl-9"
                        />
                    </div>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border border-input bg-surface-raised px-3.5 text-sm font-semibold text-content-body">
                    <input
                        type="checkbox"
                        checked={onlyHeld}
                        onChange={(event) => setOnlyHeld(event.target.checked)}
                        className="size-[1.125rem] accent-action-primary-solid dark:scheme-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
                    />
                    เฉพาะที่มีอยู่ ({rows.filter(isHeld).length})
                </label>
            </div>
            {rows.some(isVisible) ? (
                <div className="grid items-start gap-3.5 @min-[40rem]:grid-cols-2">
                    {columns.map((groups, index) => (
                        <div key={index} className="min-w-0 space-y-3.5 empty:hidden">
                            {groups.map((group) => (
                                <DomainCard
                                    key={group.domain}
                                    group={group}
                                    visibleRows={group.rows.filter(isVisible)}
                                    warning={group.domain === "it" && incompleteITOperator
                                        ? "จะรับงานและได้รับแจ้งเตือน ต้องมีครบทั้งดู ตอบ และจัดการ Ticket"
                                        : null}
                                    {...rowProps}
                                />
                            ))}
                        </div>
                    ))}
                </div>
            ) : (
                <p role="status" className="rounded-xl border border-dashed border-border-strong px-4 py-7 text-center text-[15px] text-content-secondary">
                    {normalizedQuery ? "ไม่พบสิทธิ์ที่ตรงกับคำค้น" : "ยังไม่มีสิทธิ์เพิ่มเติม"}
                </p>
            )}
        </section>
    );
}

function DomainCard({
    group,
    visibleRows,
    warning,
    personal,
    disabled,
    details,
    onToggle,
    onScopeChange,
}: Pick<PermissionChecklistProps, "personal" | "disabled" | "details" | "onToggle" | "onScopeChange"> & {
    readonly group: DomainGroup;
    readonly visibleRows: readonly PermissionRow[];
    readonly warning: string | null;
}): ReactElement | null {
    const headingId = useId();
    if (visibleRows.length === 0) return null;
    return (
        <section
            aria-labelledby={headingId}
            className="overflow-hidden rounded-xl border border-border-subtle bg-surface-raised"
        >
            <header className="flex items-baseline justify-between gap-3 border-b border-border-subtle bg-surface-subtle px-4 pb-2.5 pt-3">
                <h4 id={headingId} className="text-[15px] font-bold text-content-heading">
                    {getAuthorizationDomainPresentation(group.domain).label}
                </h4>
                <span className="shrink-0 text-[13px] tabular-nums text-content-secondary">
                    {group.rows.filter(isHeld).length} จาก {group.rows.length}
                </span>
            </header>
            <ul className="divide-y divide-border-subtle">
                {visibleRows.map((row) => (
                    <PermissionRowItem
                        key={row.capabilityKey}
                        row={row}
                        personal={personal}
                        disabled={disabled}
                        details={details && (details.get(row.capabilityKey) ?? [])}
                        onToggle={() => onToggle(row)}
                        onScopeChange={(scope) => onScopeChange(row, scope)}
                    />
                ))}
            </ul>
            {warning ? (
                <p role="status" className="border-t border-status-warning-border bg-status-warning-surface px-4 py-2.5 text-[13px] font-medium leading-5 text-status-warning-strong">
                    {warning}
                </p>
            ) : null}
        </section>
    );
}
