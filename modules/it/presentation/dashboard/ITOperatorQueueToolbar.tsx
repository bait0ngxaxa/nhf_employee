import { useId, useRef, useState, type ReactElement } from "react";
import { RefreshCw, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import {
    IT_OPERATOR_QUEUE_ASSIGNEE_ME,
    IT_TICKET_PRIORITY_OPTIONS,
    IT_TICKET_TYPE_LABELS,
    type ITOperatorQueueAssigneeFilter,
    type ITOperatorReferenceData,
} from "../../contracts";
import { ITOperatorQueueSearch } from "./ITOperatorQueueSearch";
import {
    IT_OPERATOR_QUEUE_UNLISTED_CATEGORY_LABEL,
    getITOperatorQueueAssigneeLabel,
    type ITOperatorQueueFilterChip,
} from "./operator-queue-filter-chips";
import type { ITOperatorQueueFilters } from "./operator-queue-url";
import { findITOperatorQueueView, withoutITOperatorQueueAssignment } from "./operator-queue-views";
import { isITTicketPriority, isITTicketType } from "./ticket-presentation";

interface SelectOption {
    readonly value: string;
    readonly label: string;
}

function FilterSelect({ label, value, options, onChange }: {
    readonly label: string;
    readonly value: string;
    readonly options: readonly SelectOption[];
    readonly onChange: (value: string) => void;
}): ReactElement {
    return (
        <label className="min-w-0 flex-[1_1_11rem] text-sm font-medium text-content-secondary">
            {label}
            <select
                className="mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-base text-content-body outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
                value={value}
                onChange={(event) => onChange(event.target.value)}
            >
                {options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        </label>
    );
}

function getCategoryOptions(
    selected: ITOperatorQueueFilters["categoryId"],
    reference: ITOperatorReferenceData | null,
): readonly SelectOption[] {
    const categories = reference?.categories ?? [];
    return [
        { value: "", label: "ทุกหมวดหมู่" },
        { value: "uncategorized", label: "ยังไม่จัดหมวดหมู่" },
        ...categories.map(({ id, name }) => ({ value: String(id), label: name })),
        // A linked filter may name an inactive category that is not a selector choice.
        ...(typeof selected === "number" && !categories.some(({ id }) => id === selected)
            ? [{ value: String(selected), label: IT_OPERATOR_QUEUE_UNLISTED_CATEGORY_LABEL }]
            : []),
    ];
}

function getAssigneeOptions(
    selected: ITOperatorQueueAssigneeFilter | undefined,
    reference: ITOperatorReferenceData | null,
): readonly SelectOption[] {
    const operators = reference?.assignableOperators ?? [];
    return [
        { value: "", label: "ทุกคน" },
        { value: "UNASSIGNED", label: "ยังไม่มีผู้รับผิดชอบ" },
        { value: "ASSIGNED", label: "มอบหมายแล้ว" },
        ...operators.map(({ userId, displayName }) => ({ value: String(userId), label: displayName })),
        ...(selected !== undefined && !operators.some(({ userId }) => userId === selected)
            ? [{ value: String(selected), label: getITOperatorQueueAssigneeLabel(selected, reference) }]
            : []),
    ];
}

function applyAssignee(filters: ITOperatorQueueFilters, value: string): ITOperatorQueueFilters {
    const rest = withoutITOperatorQueueAssignment(filters);
    if (value === "") return rest;
    if (value === "UNASSIGNED" || value === "ASSIGNED") return { ...rest, assignmentState: value };
    return {
        ...rest,
        assignmentState: "ASSIGNED",
        assigneeUserId: value === IT_OPERATOR_QUEUE_ASSIGNEE_ME ? value : Number(value),
    };
}

export function ITOperatorQueueToolbar({
    filters, chips, reference, searchKey, onSearch, onFiltersChange, onClear, onReload,
}: {
    readonly filters: ITOperatorQueueFilters;
    readonly chips: readonly ITOperatorQueueFilterChip[];
    readonly reference: ITOperatorReferenceData | null;
    /** Changes when everything is cleared, which also drops an unapplied search draft. */
    readonly searchKey: number;
    readonly onSearch: (search: string) => void;
    readonly onFiltersChange: (update: (current: ITOperatorQueueFilters) => ITOperatorQueueFilters) => void;
    readonly onClear: () => void;
    readonly onReload: () => void;
}): ReactElement {
    const panelId = useId();
    const [open, setOpen] = useState(false);
    const filterButtonRef = useRef<HTMLButtonElement>(null);
    const chipRefs = useRef(new Map<string, HTMLButtonElement>());

    // Move focus before the chip disappears, so keyboard users keep their place.
    const removeChip = (chip: ITOperatorQueueFilterChip, index: number): void => {
        const nextChip = chips[index + 1];
        (nextChip ? chipRefs.current.get(nextChip.id) : filterButtonRef.current)?.focus();
        onFiltersChange(chip.remove);
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-start gap-2">
                <ITOperatorQueueSearch key={searchKey} value={filters.search ?? ""} onApply={onSearch} />
                <Button
                    ref={filterButtonRef}
                    type="button"
                    variant="outline"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpen((current) => !current)}
                    className="flex-1 sm:flex-none"
                >
                    <SlidersHorizontal aria-hidden="true" />
                    ตัวกรองเพิ่มเติม
                    {chips.length > 0 ? (
                        <span className="min-w-6 rounded-full bg-brand-surface-strong px-1.5 text-center text-xs font-semibold leading-6 tabular-nums text-brand-strong">
                            {chips.length}
                            <span className="sr-only"> ตัวกรองที่ใช้อยู่</span>
                        </span>
                    ) : null}
                </Button>
                <Button type="button" variant="outline" size="icon" aria-label="โหลดข้อมูลใหม่" title="โหลดข้อมูลใหม่" onClick={onReload}>
                    <RefreshCw aria-hidden="true" />
                </Button>
            </div>

            <div
                id={panelId}
                role="group"
                aria-label="ตัวกรองเพิ่มเติม"
                hidden={!open}
                className="flex flex-wrap gap-3 rounded-xl border border-border-neutral-default bg-surface-raised p-4"
            >
                <FilterSelect
                    label="ประเภท"
                    value={filters.type ?? ""}
                    options={[
                        { value: "", label: "ทุกประเภท" },
                        ...Object.entries(IT_TICKET_TYPE_LABELS).map(([value, label]) => ({ value, label })),
                    ]}
                    onChange={(value) => onFiltersChange(({ type: _type, ...rest }) =>
                        isITTicketType(value) ? { ...rest, type: value } : rest)}
                />
                <FilterSelect
                    label="หมวดหมู่"
                    value={filters.categoryId === undefined ? "" : String(filters.categoryId)}
                    options={getCategoryOptions(filters.categoryId, reference)}
                    onChange={(value) => onFiltersChange(({ categoryId: _categoryId, ...rest }) =>
                        value === ""
                            ? rest
                            : { ...rest, categoryId: value === "uncategorized" ? value : Number(value) })}
                />
                <FilterSelect
                    label="Priority"
                    value={filters.priority ?? ""}
                    options={[{ value: "", label: "ทุกระดับ" }, ...IT_TICKET_PRIORITY_OPTIONS]}
                    onChange={(value) => onFiltersChange(({ priority: _priority, ...rest }) =>
                        isITTicketPriority(value) ? { ...rest, priority: value } : rest)}
                />
                <FilterSelect
                    label="การประเมิน"
                    value={filters.triageState ?? ""}
                    options={[
                        { value: "", label: "ทั้งหมด" },
                        { value: "UNTRIAGED", label: "ยังไม่ประเมิน" },
                        { value: "TRIAGED", label: "ประเมินแล้ว" },
                    ]}
                    onChange={(value) => onFiltersChange(({ triageState: _triageState, ...rest }) =>
                        value === "TRIAGED" || value === "UNTRIAGED" ? { ...rest, triageState: value } : rest)}
                />
                {!findITOperatorQueueView(filters)?.fixesAssignment ? (
                    <FilterSelect
                        label="ผู้รับผิดชอบ"
                        value={String(filters.assigneeUserId ?? filters.assignmentState ?? "")}
                        options={getAssigneeOptions(filters.assigneeUserId, reference)}
                        onChange={(value) => onFiltersChange((current) => applyAssignee(current, value))}
                    />
                ) : null}
            </div>

            {chips.length > 0 ? (
                <div role="group" aria-label="ตัวกรองที่ใช้อยู่" className="flex flex-wrap gap-2">
                    {chips.map((chip, index) => (
                        <Button
                            key={chip.id}
                            ref={(node) => {
                                if (node) chipRefs.current.set(chip.id, node);
                                else chipRefs.current.delete(chip.id);
                            }}
                            type="button"
                            variant="outline"
                            aria-label={`ล้างตัวกรอง ${chip.label}`}
                            onClick={() => removeChip(chip, index)}
                            className="h-auto min-h-11 min-w-0 max-w-full shrink whitespace-normal border-brand-border-default bg-brand-surface px-3 text-left text-brand-strong hover:bg-brand-surface-strong hover:text-brand-strong dark:border-brand-border-default dark:bg-brand-surface dark:hover:bg-brand-surface-strong"
                        >
                            <span className="min-w-0 [overflow-wrap:anywhere]">{chip.label}</span>
                            <X aria-hidden="true" />
                        </Button>
                    ))}
                    {chips.length > 1 ? (
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                filterButtonRef.current?.focus();
                                onClear();
                            }}
                        >
                            ล้างทั้งหมด
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
