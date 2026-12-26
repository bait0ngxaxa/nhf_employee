"use client";

import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { AlertCircle, ChevronRight, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { cn } from "@/lib/ui/utils";

import { changeUserGrants } from "../api";
import { describeAffectedPeople } from "../display";
import { getUserInheritedGrants } from "../permission-model";
import type {
    AuthorizationAdministrationOverviewData,
    AuthorizationAdministrationUserDetailData,
} from "../types";
import { ConfigurationIssues } from "./ConfigurationIssues";
import { PermissionEditor } from "./PermissionEditor";
import { SystemRoleSection } from "./SystemRoleSection";
import type { Directory } from "./TeamDialogs";
import { AccountWarnings } from "./TeamMembers";
import { UserDirectory } from "./UserDirectory";

type UserDetail = AuthorizationAdministrationUserDetailData;
type Membership = UserDetail["teamMemberships"][number];

export function UserAccessPanel({
    user,
    selectedUserId,
    loading,
    error,
    capabilities,
    directory,
    onSelectUser,
    onSelectTeam,
    onRefresh,
}: {
    readonly user: UserDetail | undefined;
    readonly selectedUserId: number | null;
    readonly loading: boolean;
    readonly error: Error | undefined;
    readonly capabilities: AuthorizationAdministrationOverviewData["capabilities"];
    readonly directory: Directory;
    readonly onSelectUser: (userId: number) => void;
    readonly onSelectTeam: (teamId: number, roleId: number | null) => void;
    readonly onRefresh: () => Promise<void>;
}): ReactElement {
    const directoryRef = useRef<HTMLDivElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    // On a narrow workspace the results give way to the person who was chosen.
    const [collapsedFor, setCollapsedFor] = useState(selectedUserId);
    const collapsed = selectedUserId !== null && collapsedFor === selectedUserId;
    const loadedUserId = user?.user.id ?? null;
    const [previousUserId, setPreviousUserId] = useState(selectedUserId);
    if (previousUserId !== selectedUserId) {
        setPreviousUserId(selectedUserId);
        setCollapsedFor(selectedUserId);
    }

    useEffect(() => {
        if (loadedUserId === null || !collapsed) return;
        const directoryIsHidden = directoryRef.current?.getClientRects().length === 0;
        if (directoryIsHidden) headingRef.current?.focus();
    }, [collapsed, loadedUserId]);

    return (
        <div className="grid items-start gap-5 @min-[48rem]:grid-cols-[14rem_minmax(0,1fr)]">
            <div ref={directoryRef} className={cn(collapsed && "hidden @min-[48rem]:block")}>
                <UserDirectory
                    directory={directory}
                    selectedUserId={selectedUserId}
                    onSelectUser={(userId) => {
                        if (userId === selectedUserId) setCollapsedFor(userId);
                        else onSelectUser(userId);
                    }}
                />
            </div>
            <div className="min-w-0 space-y-5">
                {collapsed ? (
                    <Button
                        type="button"
                        variant="outline"
                        className="@min-[48rem]:hidden"
                        onClick={() => setCollapsedFor(null)}
                    >
                        เปลี่ยนคน
                    </Button>
                ) : null}
                {loading && !user ? <LoadingState label="กำลังโหลดสิทธิ์ของผู้ใช้" /> : null}
                {error && !user ? (
                    <ErrorState
                        title="โหลดข้อมูลผู้ใช้ไม่สำเร็จ"
                        description="ตรวจสอบผู้ใช้และโหลดข้อมูลล่าสุดอีกครั้ง"
                        action={{ label: "ลองใหม่", onClick: () => void onRefresh().catch(() => undefined) }}
                    />
                ) : null}
                {selectedUserId === null ? (
                    <EmptyState
                        title="เลือกคนเพื่อดูสิทธิ์"
                        description="ค้นหาจากชื่อหรืออีเมล แล้วเลือกจากผลลัพธ์"
                        icon={<UserRound className="h-6 w-6" aria-hidden="true" />}
                    />
                ) : null}
                {user ? (
                    <UserDetails
                        key={user.user.id}
                        user={user}
                        outdated={error !== undefined}
                        headingRef={headingRef}
                        capabilities={capabilities}
                        onSelectTeam={onSelectTeam}
                        onRefresh={onRefresh}
                    />
                ) : null}
            </div>
        </div>
    );
}

function UserDetails({
    user,
    outdated,
    headingRef,
    capabilities,
    onSelectTeam,
    onRefresh,
}: {
    readonly user: UserDetail;
    readonly outdated: boolean;
    readonly headingRef: RefObject<HTMLHeadingElement | null>;
    readonly capabilities: AuthorizationAdministrationOverviewData["capabilities"];
    readonly onSelectTeam: (teamId: number, roleId: number | null) => void;
    readonly onRefresh: () => Promise<void>;
}): ReactElement {
    const { name } = user.user;
    const invalid = user.resolverEffectivePermissionStatus.status === "INVALID_CONFIGURATION"
        || user.effectiveAccessStatus.status === "INVALID_CONFIGURATION";
    const systemRole = <SystemRoleSection user={user} onRefresh={onRefresh} />;
    return (
        <>
            {outdated ? (
                <p role="alert" className="text-sm text-status-warning-strong">
                    ข้อมูลผู้ใช้อาจไม่ใช่ข้อมูลล่าสุด กรุณากดโหลดข้อมูลล่าสุด
                </p>
            ) : null}
            <UserHeader user={user} headingRef={headingRef} onSelectTeam={onSelectTeam} />
            <ConfigurationIssues issues={user.configurationIssues} />
            {invalid ? (
                <>
                    <InvalidConfiguration />
                    {systemRole}
                </>
            ) : (
                <PermissionEditor
                    audience="USER"
                    targetName={name}
                    affected={describeAffectedPeople([name], "")}
                    capabilities={capabilities}
                    grants={user.directGrants}
                    inheritedGrants={getUserInheritedGrants(user)}
                    effectiveAccess={user.effectiveAccess}
                    onSave={(changes) => changeUserGrants(user.user.id, changes)}
                    onRefresh={onRefresh}
                >
                    {systemRole}
                </PermissionEditor>
            )}
        </>
    );
}

function UserHeader({
    user,
    headingRef,
    onSelectTeam,
}: {
    readonly user: UserDetail;
    readonly headingRef: RefObject<HTMLHeadingElement | null>;
    readonly onSelectTeam: (teamId: number, roleId: number | null) => void;
}): ReactElement {
    const { user: identity, teamMemberships } = user;
    const accountIsUnavailable = !identity.isActive || identity.deletedAt !== null;
    return (
        <header className="space-y-3 rounded-xl border border-border-subtle bg-surface-raised p-4">
            <div>
                <h2
                    ref={headingRef}
                    tabIndex={-1}
                    className="break-words rounded-sm text-xl font-semibold tracking-tight text-content-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {identity.name}
                </h2>
                <p className="text-sm leading-6 text-content-secondary [overflow-wrap:anywhere]">{identity.email}</p>
                <AccountWarnings user={identity} className="mt-1.5" />
            </div>
            {accountIsUnavailable ? (
                <p className="rounded-lg border border-status-warning-border bg-status-warning-surface px-4 py-2.5 text-sm leading-6 text-status-warning-strong">
                    บัญชีนี้ไม่พร้อมใช้งาน การมีสิทธิ์ในระบบไม่ได้ทำให้ผ่านการตรวจสอบสถานะบัญชีหรือพนักงาน
                </p>
            ) : null}
            <div className="space-y-2 border-t border-border-subtle pt-3">
                <h3 className="text-[13px] font-semibold text-content-body">อยู่ในทีม</h3>
                {teamMemberships.length === 0 ? (
                    <p className="text-sm text-content-secondary">ยังไม่กำหนดทีม</p>
                ) : (
                    <ul className="flex flex-wrap gap-2">
                        {teamMemberships.map((membership) => (
                            <li key={membership.teamId} className="max-w-full">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-auto min-h-11 max-w-full shrink whitespace-normal rounded-full py-1.5 text-left font-semibold text-action-primary-foreground"
                                    onClick={() => onSelectTeam(membership.teamId, membership.teamRoleId)}
                                >
                                    <span className="min-w-0 break-words">{getMembershipLabel(membership)}</span>
                                    <ChevronRight aria-hidden="true" />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-sm leading-6 text-content-secondary">
                    ติ๊กที่นี่เฉพาะเมื่อคนนี้ต้องทำได้มากกว่าเพื่อนร่วมทีม ถ้าหลายคนต้องใช้ ให้ที่ทีมหรือหน้าที่แทน
                </p>
            </div>
        </header>
    );
}

function getMembershipLabel({ team, teamRole }: Membership): string {
    const label = teamRole ? `${team.name} · ${teamRole.name}` : team.name;
    if (!team.isActive) return `${label} (ทีมปิดใช้งาน)`;
    return teamRole?.isActive === false ? `${label} (หน้าที่ปิดใช้งาน)` : label;
}

function InvalidConfiguration(): ReactElement {
    return (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-status-danger-border bg-status-danger-surface px-4 py-4 text-status-danger-strong">
            <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div>
                <h3 className="font-semibold">พบการตั้งค่าสิทธิ์ที่ต้องตรวจสอบ</h3>
                <p className="mt-1 text-sm leading-6">
                    บางสิทธิ์ของผู้ใช้นี้ไม่สามารถนำมาใช้งานได้อย่างปลอดภัย ระบบจึงไม่แสดงผลแบบอนุญาตโดยอัตโนมัติ
                </p>
            </div>
        </div>
    );
}
