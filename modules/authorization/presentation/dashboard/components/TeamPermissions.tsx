import type { ReactElement } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

import { changeTeamGrants, changeTeamRoleGrants } from "../api";
import { describeAffectedPeople } from "../display";
import { getTeamRoleInheritedGrants, type InheritedGrant } from "../permission-model";
import type {
    AuthorizationAdministrationOverviewData,
    AuthorizationAdministrationTeamDetailData,
} from "../types";
import { ActionMenu } from "./ActionMenu";
import { PermissionEditor } from "./PermissionEditor";
import { ToggleButton } from "./ToggleButton";

export type TeamRole = AuthorizationAdministrationTeamDetailData["roles"][number];

const NOTHING_INHERITED: readonly InheritedGrant[] = [];

export function TeamPermissions({
    team,
    role,
    capabilities,
    disabled,
    onSelectRole,
    onCreateRole,
    onRenameRole,
    onToggleRoleActive,
    onRefresh,
}: {
    readonly team: AuthorizationAdministrationTeamDetailData;
    /** Null means everyone in the Team. */
    readonly role: TeamRole | null;
    readonly capabilities: AuthorizationAdministrationOverviewData["capabilities"];
    readonly disabled: boolean;
    readonly onSelectRole: (roleId: number | null) => void;
    readonly onCreateRole: () => void;
    readonly onRenameRole: (role: TeamRole) => void;
    readonly onToggleRoleActive: (role: TeamRole) => void;
    readonly onRefresh: () => Promise<void>;
}): ReactElement {
    const affected = describeAffectedPeople(
        team.memberships
            .filter((membership) => role === null || membership.teamRoleId === role.id)
            .map((membership) => membership.user.name),
        role === null ? "ยังไม่มีใครอยู่ในทีมนี้" : "ยังไม่มีใครมีหน้าที่นี้",
    );

    return (
        <div className="space-y-5">
            <section
                aria-labelledby="authorization-team-target-heading"
                className="space-y-2.5 rounded-xl border border-border-subtle bg-surface-raised p-4"
            >
                <h3 id="authorization-team-target-heading" className="text-[13px] font-semibold text-content-body">
                    ให้สิทธิ์กับใคร
                </h3>
                <div role="group" aria-labelledby="authorization-team-target-heading" className="flex flex-wrap gap-2">
                    <TargetButton
                        name="ทุกคนในทีม"
                        detail={`${team.memberships.length} คน`}
                        pressed={role === null}
                        onClick={() => onSelectRole(null)}
                    />
                    {team.roles.map((item) => (
                        <TargetButton
                            key={item.id}
                            name={item.name}
                            detail={`${item.membershipCount} คน${item.isActive ? "" : " · ปิดใช้งาน"}`}
                            pressed={role?.id === item.id}
                            onClick={() => onSelectRole(item.id)}
                        />
                    ))}
                    <Button
                        type="button"
                        variant="outline"
                        aria-label="เพิ่มหน้าที่"
                        onClick={onCreateRole}
                        disabled={disabled}
                        className="rounded-full border-dashed"
                    >
                        <Plus aria-hidden="true" />หน้าที่
                    </Button>
                </div>
                <div className="flex min-h-11 items-center justify-between gap-2">
                    <p className="min-w-0 break-words text-sm leading-6 text-content-secondary">
                        {affected}
                        {role && !role.isActive
                            ? " · หน้าที่นี้ปิดใช้งานอยู่ สิทธิ์ยังไม่มีผลจนกว่าจะเปิดใช้งาน"
                            : null}
                    </p>
                    {role ? (
                        <ActionMenu
                            label={`จัดการหน้าที่ ${role.name}`}
                            disabled={disabled}
                            items={[
                                { label: "เปลี่ยนชื่อหน้าที่", onSelect: () => onRenameRole(role) },
                                {
                                    label: role.isActive ? "ปิดใช้งานหน้าที่" : "เปิดใช้งานหน้าที่",
                                    destructive: role.isActive,
                                    onSelect: () => onToggleRoleActive(role),
                                },
                            ]}
                        />
                    ) : null}
                </div>
            </section>
            {role === null ? (
                <PermissionEditor
                    key="team"
                    audience="TEAM"
                    targetName={`ทุกคนในทีม${team.name}`}
                    affected={affected}
                    capabilities={capabilities}
                    grants={team.teamGrants}
                    inheritedGrants={NOTHING_INHERITED}
                    onSave={(changes) => changeTeamGrants(team.id, changes)}
                    onRefresh={onRefresh}
                />
            ) : (
                <PermissionEditor
                    key={role.id}
                    audience="TEAM_ROLE"
                    targetName={`หน้าที่ ${role.name}`}
                    affected={affected}
                    capabilities={capabilities}
                    grants={team.teamRoleGrants.filter((grant) => grant.teamRoleId === role.id)}
                    inheritedGrants={getTeamRoleInheritedGrants(team)}
                    onSave={(changes) => changeTeamRoleGrants(team.id, role.id, changes)}
                    onRefresh={onRefresh}
                />
            )}
        </div>
    );
}

function TargetButton({
    name,
    detail,
    pressed,
    onClick,
}: {
    readonly name: string;
    readonly detail: string;
    readonly pressed: boolean;
    readonly onClick: () => void;
}): ReactElement {
    return (
        <ToggleButton variant="pill" pressed={pressed} onClick={onClick} className="max-w-full text-left">
            <span className="break-words">{name}</span>{" "}
            <span className={pressed ? "text-[13px] font-medium" : "text-[13px] font-medium text-content-secondary"}>
                {detail}
            </span>
        </ToggleButton>
    );
}
