import type { ReactElement } from "react";
import { Info } from "lucide-react";

import { Button } from "@/components/ui/button";

import { getAuthorizationChannelLabel, getEffectiveAccessStateLabel } from "../display";
import {
    getAuthorizationContextPresentation,
    getAuthorizationLimitationPresentation,
    getAuthorizationScopePresentation,
    getAuthorizationSourceDescription,
    getAuthorizationSourceLabel,
} from "../permission-presentation";
import type { AuthorizationAdministrationEffectiveAccessRowData } from "../types";
import { AuthorizationStatus, type AuthorizationStatusTone } from "./AuthorizationStatus";

type EffectiveAccessRow = AuthorizationAdministrationEffectiveAccessRowData;
type GrantOrigin = EffectiveAccessRow["additionalAuthority"]["grants"][number]["origin"];

const stateTones: Record<EffectiveAccessRow["effectiveAuthority"]["state"], AuthorizationStatusTone> = {
    AVAILABLE: "allow",
    UNAVAILABLE: "deny",
    UNSUPPORTED: "neutral",
    DEFERRED: "deferred",
};

export function CapabilityDetailsButton({
    label,
    panelId,
    expanded,
    onToggle,
}: {
    readonly label: string;
    readonly panelId: string;
    readonly expanded: boolean;
    readonly onToggle: () => void;
}): ReactElement {
    return (
        <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-content-secondary"
            aria-label={`รายละเอียด ${label}`}
            aria-expanded={expanded}
            aria-controls={expanded ? panelId : undefined}
            onClick={onToggle}
        >
            <Info aria-hidden="true" />
        </Button>
    );
}

export function CapabilityDetailsPanel({
    id,
    label,
    rows,
}: {
    readonly id: string;
    readonly label: string;
    readonly rows: readonly EffectiveAccessRow[];
}): ReactElement {
    return (
        <div
            id={id}
            role="region"
            aria-label={`รายละเอียด ${label}`}
            className="divide-y divide-border-subtle border-t border-border-subtle bg-surface-subtle px-4 text-[13px] leading-5"
        >
            {rows.length === 0 ? (
                <p className="py-3 text-content-secondary">ไม่มีรายละเอียดการใช้งานของสิทธิ์นี้</p>
            ) : rows.map((row) => <ContextDetails key={row.context.key} row={row} />)}
        </div>
    );
}

function ContextDetails({ row }: { readonly row: EffectiveAccessRow }): ReactElement {
    const context = getAuthorizationContextPresentation(row.context.key);
    const { state } = row.effectiveAuthority;
    return (
        <section className="space-y-3 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <h5 className="font-semibold text-content-heading">{context.label}</h5>
                    <p className="text-content-secondary">
                        {context.description} · {getAuthorizationChannelLabel(row.context.channel)}
                    </p>
                </div>
                <AuthorizationStatus tone={stateTones[state]} className="shrink-0 whitespace-nowrap">
                    {getEffectiveAccessStateLabel(state)}
                </AuthorizationStatus>
            </div>
            <dl className="space-y-2">
                <ScopeList label="สิทธิ์ที่ใช้งานได้" row={row} scopes={row.effectiveAuthority.scopes} />
                <ScopeList label="สิทธิ์พื้นฐาน" row={row} scopes={row.defaultAuthority.scopes} />
                <ScopeList label="สิทธิ์ที่เพิ่มให้" row={row} scopes={row.additionalAuthority.scopes} />
            </dl>
            {row.effectiveAuthority.redundant ? (
                <p className="text-status-warning-strong">
                    สิทธิ์นี้ไม่ได้เพิ่มการเข้าถึงในขณะนี้ ผู้ใช้นี้มีขอบเขตเดียวกันจากแหล่งอื่นอยู่แล้ว
                </p>
            ) : null}
            <Sources row={row} />
            <Limitations row={row} />
        </section>
    );
}

function ScopeList({
    label,
    row,
    scopes,
}: {
    readonly label: string;
    readonly row: EffectiveAccessRow;
    readonly scopes: readonly string[];
}): ReactElement {
    return (
        <div>
            <dt className="font-semibold text-content-secondary">{label}</dt>
            {scopes.length === 0 ? (
                <dd className="text-content-secondary">ไม่มีขอบเขตที่ใช้งานได้</dd>
            ) : scopes.map((scope) => {
                const presentation = getAuthorizationScopePresentation(scope, row.capability.key);
                return (
                    <dd key={scope} className="text-content-body">
                        <span className="font-semibold text-content-heading">{presentation.label}</span>
                        {" · "}
                        {presentation.description}
                    </dd>
                );
            })}
        </div>
    );
}

function Sources({ row }: { readonly row: EffectiveAccessRow }): ReactElement | null {
    const { grants } = row.additionalAuthority;
    const hasDefault = row.defaultAuthority.scopes.length > 0;
    if (!hasDefault && grants.length === 0) return null;
    return (
        <div>
            <h6 className="font-semibold text-content-secondary">ที่มาของสิทธิ์</h6>
            <ul className="space-y-1">
                {hasDefault ? (
                    <DetailItem
                        label="สิทธิ์พื้นฐานของระบบ"
                        description="สิทธิ์พื้นฐานที่ระบบกำหนดให้ตามบริบทนี้"
                    />
                ) : null}
                {grants.map((grant, index) => (
                    <DetailItem
                        key={`${grant.origin.type}-${grant.scope}-${index}`}
                        label={getOriginLabel(grant.origin)}
                        description={getAuthorizationSourceDescription(grant.origin.type)}
                    />
                ))}
            </ul>
        </div>
    );
}

function Limitations({ row }: { readonly row: EffectiveAccessRow }): ReactElement | null {
    if (row.limitations.length === 0) return null;
    return (
        <div>
            <h6 className="font-semibold text-content-secondary">เงื่อนไขการใช้งาน</h6>
            <ul className="space-y-1">
                {row.limitations.map(({ code }) => {
                    const { label, description } = getAuthorizationLimitationPresentation(code);
                    return <DetailItem key={code} label={label} description={description} />;
                })}
            </ul>
        </div>
    );
}

function DetailItem({
    label,
    description,
}: {
    readonly label: string;
    readonly description: string;
}): ReactElement {
    return (
        <li>
            <p className="font-semibold text-content-heading">{label}</p>
            <p className="text-content-secondary">{description}</p>
        </li>
    );
}

function getOriginLabel(origin: GrantOrigin): string {
    switch (origin.type) {
        case "TEAM":
            return origin.team?.name ? `จากทีม ${origin.team.name}` : "จากทีมที่ต้องตรวจสอบ";
        case "TEAM_ROLE":
            return origin.teamRole?.name
                ? `จากหน้าที่ "${origin.teamRole.name}"${origin.team?.name ? ` ในทีม ${origin.team.name}` : ""}`
                : "จากหน้าที่ในทีมที่ต้องตรวจสอบ";
        case "USER":
            return getAuthorizationSourceLabel("USER");
    }
}
