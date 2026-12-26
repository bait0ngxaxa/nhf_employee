"use client";

import type { ReactElement } from "react";

import {
    addMember,
    createTeamRole,
    removeMember,
    updateTeam,
    updateTeamRole,
} from "../api";
import type { RefreshingMutation } from "../hooks/useRefreshingMutation";
import { createAuthorizationTechnicalKey } from "../technical-key";
import type {
    AuthorizationAdministrationTeamDetailData,
    AuthorizationAdministrationUserSummaryData,
} from "../types";
import {
    AddMemberDialog,
    ConfirmAuthorizationAction,
    TeamFormDialog,
    TeamRoleFormDialog,
} from "./AuthorizationDialogs";

type TeamRole = AuthorizationAdministrationTeamDetailData["roles"][number];

export type TeamDialog =
    | { readonly kind: "EDIT_TEAM" }
    | { readonly kind: "ADD_MEMBER" }
    | { readonly kind: "CREATE_ROLE" }
    | { readonly kind: "RENAME_ROLE"; readonly role: TeamRole }
    | {
        readonly kind: "SET_ACTIVE";
        /** Null means the Team itself. */
        readonly role: TeamRole | null;
        readonly nextActive: boolean;
    }
    | { readonly kind: "REMOVE_MEMBER"; readonly userId: number; readonly name: string };

export interface Directory {
    readonly query: string;
    readonly users: readonly AuthorizationAdministrationUserSummaryData[];
    readonly loading: boolean;
    readonly error: Error | undefined;
    readonly onQueryChange: (query: string) => void;
}

/** Every dialog of a Team. A new session starts each one from a clean state. */
export function TeamDialogs({
    team,
    dialog,
    sessionId,
    directory,
    mutation,
    onClose,
}: {
    readonly team: AuthorizationAdministrationTeamDetailData;
    readonly dialog: TeamDialog | null;
    readonly sessionId: number;
    readonly directory: Directory;
    readonly mutation: RefreshingMutation;
    readonly onClose: () => void;
}): ReactElement {
    const { pendingKey, run } = mutation;
    const busy = pendingKey !== null;
    const renamedRole = dialog?.kind === "RENAME_ROLE" ? dialog.role : undefined;
    const closeAddMember = (): void => {
        directory.onQueryChange("");
        onClose();
    };

    return (
        <>
            <TeamFormDialog
                key={`team-editor:${sessionId}`}
                open={dialog?.kind === "EDIT_TEAM"}
                mode="edit"
                team={team}
                busy={busy}
                onClose={onClose}
                onSubmit={async ({ name, description }) => {
                    await run("team-update", () => updateTeam(team.id, { name, description }), "บันทึกข้อมูลทีมแล้ว");
                    onClose();
                }}
            />
            <TeamRoleFormDialog
                key={`role-editor:${sessionId}`}
                open={dialog?.kind === "CREATE_ROLE" || dialog?.kind === "RENAME_ROLE"}
                mode={renamedRole ? "edit" : "create"}
                role={renamedRole}
                busy={busy}
                onClose={onClose}
                onSubmit={async ({ key, name }) => {
                    if (renamedRole) {
                        await run("role-save", () => updateTeamRole(team.id, renamedRole.id, { name }), "บันทึกหน้าที่ในทีมแล้ว");
                    } else {
                        await run(
                            "role-save",
                            () => createTeamRole(team.id, { key: key ?? createAuthorizationTechnicalKey("role"), name }),
                            "สร้างหน้าที่ในทีมแล้ว",
                        );
                    }
                    onClose();
                }}
            />
            <AddMemberDialog
                key={`add-member:${sessionId}`}
                open={dialog?.kind === "ADD_MEMBER"}
                team={team}
                users={directory.users}
                roles={team.roles}
                query={directory.query}
                usersLoading={directory.loading}
                usersError={directory.error}
                busy={busy}
                onQueryChange={directory.onQueryChange}
                onClose={closeAddMember}
                onSubmit={async (input) => {
                    await run("member-add", () => addMember(team.id, input), "เพิ่มสมาชิกในทีมแล้ว");
                    closeAddMember();
                }}
            />
            <ConfirmSetActive team={team} dialog={dialog} sessionId={sessionId} mutation={mutation} onClose={onClose} />
            <ConfirmRemoveMember team={team} dialog={dialog} sessionId={sessionId} mutation={mutation} onClose={onClose} />
        </>
    );
}

interface ConfirmationProps {
    readonly team: AuthorizationAdministrationTeamDetailData;
    readonly dialog: TeamDialog | null;
    readonly sessionId: number;
    readonly mutation: RefreshingMutation;
    readonly onClose: () => void;
}

function ConfirmSetActive({ team, dialog, sessionId, mutation, onClose }: ConfirmationProps): ReactElement {
    const target = dialog?.kind === "SET_ACTIVE" ? dialog : null;
    const name = target?.role?.name ?? team.name;
    const nextActive = target?.nextActive ?? false;
    return (
        <ConfirmAuthorizationAction
            open={target !== null}
            sessionId={`set-active:${sessionId}`}
            title={nextActive ? `เปิดใช้งาน ${name}` : `ปิดใช้งาน ${name}`}
            description={getSetActiveDescription(target?.role !== null, nextActive)}
            confirmLabel={nextActive ? "เปิดใช้งาน" : "ปิดใช้งาน"}
            destructive={!nextActive}
            busy={mutation.pendingKey !== null}
            onClose={onClose}
            onConfirm={async () => {
                if (!target) return;
                const { role } = target;
                const input = { isActive: nextActive };
                await mutation.run(
                    "lifecycle",
                    () => role ? updateTeamRole(team.id, role.id, input) : updateTeam(team.id, input),
                    `${nextActive ? "เปิด" : "ปิด"}ใช้งาน${role ? "หน้าที่ในทีม" : "ทีม"}แล้ว`,
                );
                onClose();
            }}
        />
    );
}

function getSetActiveDescription(isRole: boolean, nextActive: boolean): string {
    if (nextActive) return "การเปลี่ยนสถานะจะถูกตรวจสอบโดยระบบ และข้อมูลเดิมจะยังคงตรวจสอบได้";
    return isRole
        ? "การปิดใช้งานจะไม่ลบสมาชิกหรือสิทธิ์ของหน้าที่นี้ แต่สมาชิกจะไม่ได้รับสิทธิ์จากหน้าที่นี้จนกว่าจะเปิดใช้งาน"
        : "สมาชิกและสิทธิ์ที่ตั้งค่าไว้จะไม่ถูกลบ แต่การเข้าถึงจากทีมจะหยุดใช้งานจนกว่าจะเปิดทีมอีกครั้ง";
}

function ConfirmRemoveMember({ team, dialog, sessionId, mutation, onClose }: ConfirmationProps): ReactElement {
    const target = dialog?.kind === "REMOVE_MEMBER" ? dialog : null;
    return (
        <ConfirmAuthorizationAction
            open={target !== null}
            sessionId={`member-remove:${sessionId}`}
            title="นำสมาชิกออกจากทีม?"
            description={target ? `นำ ${target.name} ออกจาก ${team.name} หรือไม่ สิทธิ์ที่มาจากทีมอาจหายไป แต่บัญชีผู้ใช้จะไม่ถูกลบ` : ""}
            confirmLabel="นำออกจากทีม"
            destructive
            busy={mutation.pendingKey !== null}
            onClose={onClose}
            onConfirm={async () => {
                if (!target) return;
                await mutation.run("member-remove", () => removeMember(team.id, target.userId), "นำสมาชิกออกจากทีมแล้ว");
                onClose();
            }}
        />
    );
}
