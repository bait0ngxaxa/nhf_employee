"use client";

import { useId, useState, type ReactElement } from "react";

import type { PermissionCapability } from "../permission-model";
import {
    getAuthorizationDomainPresentation,
    getAuthorizationScopePresentation,
    getCapabilityPresentation,
} from "../permission-presentation";
import type { AuthorizationAdministrationEffectiveAccessRowData } from "../types";
import { CapabilityDetailsButton, CapabilityDetailsPanel } from "./CapabilityDetails";

type DetailsByCapability = ReadonlyMap<string, readonly AuthorizationAdministrationEffectiveAccessRowData[]>;

/** What every employee can do with no grant. Shown so nobody looks for it above. */
export function BaseCapabilities({
    capabilities,
    details,
}: {
    readonly capabilities: readonly PermissionCapability[];
    readonly details?: DetailsByCapability;
}): ReactElement | null {
    const listId = useId();
    const [expanded, setExpanded] = useState(false);
    if (capabilities.length === 0) return null;

    const domains = [...new Set(capabilities.map((capability) => capability.domain))];
    return (
        <section className="overflow-hidden rounded-xl border border-border-subtle bg-surface-raised">
            <h4>
                <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={expanded ? listId : undefined}
                    onClick={() => setExpanded((current) => !current)}
                    className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-semibold text-content-body hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <span>อีก {capabilities.length} อย่างที่พนักงานทุกคนทำได้อยู่แล้ว</span>
                    <span className="shrink-0 text-action-primary-foreground">
                        {expanded ? "ซ่อน" : "ดูรายการ"}
                    </span>
                </button>
            </h4>
            {expanded ? (
                <div id={listId} className="border-t border-border-subtle">
                    {domains.map((domain) => (
                        <div key={domain} className="pt-3 last:pb-2">
                            <h5 className="px-4 text-[13px] font-semibold text-content-secondary">
                                {getAuthorizationDomainPresentation(domain).label}
                            </h5>
                            <ul>
                                {capabilities.filter((capability) => capability.domain === domain).map((capability) => (
                                    <BaseCapabilityItem
                                        key={capability.key}
                                        capability={capability}
                                        details={details && (details.get(capability.key) ?? [])}
                                    />
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            ) : null}
        </section>
    );
}

function BaseCapabilityItem({
    capability,
    details,
}: {
    readonly capability: PermissionCapability;
    readonly details?: readonly AuthorizationAdministrationEffectiveAccessRowData[];
}): ReactElement {
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const label = getCapabilityPresentation(capability.key)?.actionLabel ?? "สิทธิ์ที่ต้องตรวจสอบ";
    const scopes = capability.defaultScopes
        .map((scope) => getAuthorizationScopePresentation(scope).label)
        .join(", ");
    return (
        <li>
            <div className="flex min-h-11 items-center gap-3 pl-4">
                <p className="min-w-0 flex-1 py-1.5 text-sm leading-6 text-content-body">
                    <span className="font-semibold text-content-heading">{label}</span>
                    {" · "}
                    {scopes}
                </p>
                {details ? (
                    <CapabilityDetailsButton
                        label={label}
                        panelId={id}
                        expanded={expanded}
                        onToggle={() => setExpanded((current) => !current)}
                    />
                ) : null}
            </div>
            {details && expanded ? <CapabilityDetailsPanel id={id} label={label} rows={details} /> : null}
        </li>
    );
}
