import type { ReactElement } from "react";
import { Plus, UserMinus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state";

import { getEmployeeStatusLabel } from "../display";
import type { AuthorizationAdministrationTeamDetailData } from "../types";
import { AuthorizationStatus, LifecycleStatus } from "./AuthorizationStatus";

type Team = AuthorizationAdministrationTeamDetailData;
type Membership = Team["memberships"][number];

export function TeamMembers({
    team,
    disabled,
    onAdd,
    onSelectUser,
    onChangeRole,
    onRemove,
}: {
    readonly team: Team;
    readonly disabled: boolean;
    readonly onAdd: () => void;
    readonly onSelectUser: (userId: number, name: string) => void;
    readonly onChangeRole: (userId: number, teamRoleId: number | null) => void;
    readonly onRemove: (userId: number, name: string) => void;
}): ReactElement {
    return (
        <section
            aria-labelledby="authorization-team-members-heading"
            className="overflow-hidden rounded-xl border border-border-subtle bg-surface-raised"
        >
            <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
                <h3 id="authorization-team-members-heading" className="text-[15px] font-bold text-content-heading">
                    สมาชิก {team.memberships.length} คน
                </h3>
                <Button type="button" onClick={onAdd} disabled={disabled}>
                    <Plus aria-hidden="true" />เพิ่มสมาชิก
                </Button>
            </header>
            {team.memberships.length === 0 ? (
                <EmptyState
                    compact
                    className="border-0"
                    title="ยังไม่มีสมาชิก"
                    description="กดเพิ่มสมาชิกเพื่อค้นหาและเพิ่มคนในทีมนี้"
                />
            ) : (
                <ul className="divide-y divide-border-subtle">
                    {team.memberships.map((membership) => (
                        <MemberRow
                            key={membership.userId}
                            membership={membership}
                            roles={team.roles}
                            disabled={disabled}
                            onSelect={() => onSelectUser(membership.userId, membership.user.name)}
                            onChangeRole={(roleId) => onChangeRole(membership.userId, roleId)}
                            onRemove={() => onRemove(membership.userId, membership.user.name)}
                        />
                    ))}
                </ul>
            )}
        </section>
    );
}

function MemberRow({
    membership,
    roles,
    disabled,
    onSelect,
    onChangeRole,
    onRemove,
}: {
    readonly membership: Membership;
    readonly roles: Team["roles"];
    readonly disabled: boolean;
    readonly onSelect: () => void;
    readonly onChangeRole: (teamRoleId: number | null) => void;
    readonly onRemove: () => void;
}): ReactElement {
    const { user } = membership;
    return (
        <li className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-2.5">
            <div className="min-w-0 flex-[1_1_13rem]">
                <button
                    type="button"
                    onClick={onSelect}
                    className="min-h-11 max-w-full rounded-sm text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <span className="block break-words text-[15px] font-semibold text-action-primary-foreground">{user.name}</span>
                    <span className="block text-[13px] text-content-secondary [overflow-wrap:anywhere]">{user.email}</span>
                </button>
                <AccountWarnings user={user} className="mt-1" />
            </div>
            <select
                aria-label={`หน้าที่ในทีมของ ${user.name}`}
                value={membership.teamRoleId ?? ""}
                onChange={(event) => onChangeRole(event.target.value ? Number(event.target.value) : null)}
                disabled={disabled}
                className="h-11 min-w-0 flex-[1_1_10rem] rounded-md border border-input bg-surface-raised px-3 text-sm text-content-body focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 @min-[40rem]:max-w-56"
            >
                <option value="">ไม่มีหน้าที่เฉพาะ</option>
                {roles.map((role) => (
                    <option key={role.id} value={role.id} disabled={!role.isActive}>
                        {role.name}{role.isActive ? "" : " — ปิดใช้งาน"}
                    </option>
                ))}
            </select>
            <Button
                type="button"
                variant="ghost"
                onClick={onRemove}
                disabled={disabled}
                aria-label={`นำ ${user.name} ออกจากทีม`}
                className="text-status-danger-strong hover:text-status-danger-strong"
            >
                <UserMinus aria-hidden="true" />นำออก
            </Button>
        </li>
    );
}

/** Account and employee state, only when it is not the normal one. */
export function AccountWarnings({
    user,
    className = "",
}: {
    readonly user: Membership["user"];
    readonly className?: string;
}): ReactElement | null {
    const accountIsNormal = user.isActive && user.deletedAt === null;
    const employeeProblem = user.employee === null
        ? "ไม่เชื่อมกับข้อมูลพนักงาน"
        : user.employee.status !== "ACTIVE" || user.employee.deletedAt !== null
            ? getEmployeeStatusLabel(user.employee.status, user.employee.deletedAt)
            : null;
    if (accountIsNormal && employeeProblem === null) return null;
    return (
        <div className={`flex flex-wrap gap-1.5 ${className}`}>
            {accountIsNormal ? null : <LifecycleStatus isActive={user.isActive} deletedAt={user.deletedAt} />}
            {employeeProblem ? <AuthorizationStatus tone="warning">{employeeProblem}</AuthorizationStatus> : null}
        </div>
    );
}
