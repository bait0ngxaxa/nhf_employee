import { useId, type ReactElement, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { grantIdentity, type OwnGrant } from "../permission-model";
import { getAuthorizationScopePresentation, getCapabilityPresentation } from "../permission-presentation";
import type { AuthorizationAdministrationGrantProjectionData } from "../types";

function StoredGrantSection({
    title,
    children,
}: {
    readonly title: string;
    readonly children: ReactNode;
}): ReactElement {
    const id = useId();
    return (
        <section
            aria-labelledby={id}
            className="overflow-hidden rounded-xl border border-border-subtle bg-surface-raised"
        >
            <h4 id={id} className="border-b border-border-subtle bg-surface-subtle px-4 py-3 text-[15px] font-bold text-content-heading">
                {title}
            </h4>
            <ul className="divide-y divide-border-subtle">{children}</ul>
        </section>
    );
}

export function getStoredGrantLabel(grant: {
    readonly capabilityKey: string;
    readonly scope: string;
}): string {
    const label = getCapabilityPresentation(grant.capabilityKey)?.actionLabel ?? "สิทธิ์ที่ต้องตรวจสอบ";
    return `${label} · ${getAuthorizationScopePresentation(grant.scope).label}`;
}

export function GrantsWithoutEffect({
    grants,
    removed,
    disabled,
    onToggle,
}: {
    readonly grants: readonly OwnGrant[];
    readonly removed: ReadonlySet<string>;
    readonly disabled: boolean;
    readonly onToggle: (grant: OwnGrant) => void;
}): ReactElement | null {
    if (grants.length === 0) return null;
    return (
        <StoredGrantSection title="สิทธิ์ที่ให้ไว้แต่ไม่มีผล">
            {grants.map((grant) => {
                const staged = removed.has(grantIdentity(grant));
                return (
                    <li key={grantIdentity(grant)} className={staged ? "bg-status-danger-surface" : undefined}>
                        <label className="flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5">
                            <input
                                type="checkbox"
                                className="mt-px size-5 shrink-0 accent-action-primary-solid dark:scheme-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
                                checked={!staged}
                                disabled={disabled}
                                onChange={() => onToggle(grant)}
                            />
                            <span className="min-w-0 flex-1">
                                <span className="block text-[15px] font-semibold leading-[1.375rem] text-content-heading">
                                    {getStoredGrantLabel(grant)}
                                </span>
                                <span className="block text-[13px] leading-5 text-content-secondary">
                                    ทุกคนทำได้อยู่แล้ว นำออกได้
                                </span>
                            </span>
                            {staged ? (
                                <span className="shrink-0 whitespace-nowrap text-[13px] font-bold leading-6 text-status-danger-strong">
                                    จะนำออก
                                </span>
                            ) : null}
                        </label>
                    </li>
                );
            })}
        </StoredGrantSection>
    );
}

export function InvalidGrants({
    grants,
}: {
    readonly grants: readonly AuthorizationAdministrationGrantProjectionData[];
}): ReactElement | null {
    if (grants.length === 0) return null;
    return (
        <StoredGrantSection title="สิทธิ์ที่ต้องตรวจสอบ">
            {grants.map((grant) => (
                <li key={grantIdentity(grant)} className="flex min-h-11 items-start gap-3 px-4 py-2.5">
                    <TriangleAlert className="mt-px size-5 shrink-0 text-status-warning-foreground" aria-hidden="true" />
                    <span className="min-w-0">
                        <span className="block text-[15px] font-semibold leading-[1.375rem] text-content-heading">
                            {getStoredGrantLabel(grant)}
                        </span>
                        <span className="block text-[13px] leading-5 text-content-secondary">
                            ข้อมูลสิทธิ์นี้ต้องตรวจสอบก่อนจึงจะนำออกได้
                        </span>
                    </span>
                </li>
            ))}
        </StoredGrantSection>
    );
}
