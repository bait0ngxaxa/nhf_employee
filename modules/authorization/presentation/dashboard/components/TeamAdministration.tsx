"use client";

import { useState, type ReactElement } from "react";

import { ErrorState, LoadingState } from "@/components/ui/state";

import { changeMemberRole } from "../api";
import { useRefreshingMutation } from "../hooks/useRefreshingMutation";
import { useReturnFocus } from "../hooks/useReturnFocus";
import type {
    AuthorizationAdministrationOverviewData,
    AuthorizationAdministrationTeamDetailData,
} from "../types";
import { ActionMenu } from "./ActionMenu";
import { ActiveStatus } from "./AuthorizationStatus";
import { ConfigurationIssues } from "./ConfigurationIssues";
import { TeamDialogs, type Directory, type TeamDialog } from "./TeamDialogs";
import { TeamMembers } from "./TeamMembers";
import { TeamPermissions } from "./TeamPermissions";
import { ToggleButton } from "./ToggleButton";
import { useUnsavedChanges } from "./UnsavedChanges";

type TeamPane = "PERMISSIONS" | "MEMBERS";

/** Details of one Team. Render it with the Team ID as key. */
export function TeamAdministration({
    team,
    loading,
    error,
    capabilities,
    initialRoleId = null,
    directory,
    onSelectUser,
    onRefresh,
}: {
    readonly team: AuthorizationAdministrationTeamDetailData | undefined;
    readonly loading: boolean;
    readonly error: Error | undefined;
    readonly capabilities: AuthorizationAdministrationOverviewData["capabilities"];
    readonly initialRoleId?: number | null;
    readonly directory: Directory;
    readonly onSelectUser: (userId: number, name: string) => void;
    readonly onRefresh: () => Promise<void>;
}): ReactElement | null {
    const { requestLeave } = useUnsavedChanges();
    const [pane, setPane] = useState<TeamPane>("PERMISSIONS");
    const [roleId, setRoleId] = useState(initialRoleId);
    const [dialog, setDialog] = useState<TeamDialog | null>(null);
    const [dialogSessionId, setDialogSessionId] = useState(0);
    const mutation = useRefreshingMutation(onRefresh);
    const rememberFocus = useReturnFocus(dialog !== null);

    if (loading && !team) return <LoadingState label="กำลังโหลดรายละเอียดทีม" />;
    if (error && !team) {
        return (
            <ErrorState
                title="โหลดรายละเอียดทีมไม่สำเร็จ"
                description="อาจมีการเปลี่ยนแปลงจากผู้มีสิทธิ์จัดการสิทธิ์คนอื่น หรือไม่สามารถเชื่อมต่อได้"
                action={{ label: "ลองใหม่", onClick: () => void onRefresh().catch(() => undefined) }}
            />
        );
    }
    if (!team) return null;

    const role = team.roles.find((item) => item.id === roleId) ?? null;
    const busy = mutation.pendingKey !== null;
    const openDialog = (next: TeamDialog): void => {
        rememberFocus();
        setDialogSessionId((current) => current + 1);
        setDialog(next);
    };
    const selectPane = (next: TeamPane): void => {
        if (next !== pane) requestLeave(() => setPane(next));
    };
    const selectRole = (next: number | null): void => {
        if (next !== (role?.id ?? null)) requestLeave(() => setRoleId(next));
    };

    return (
        <div className="min-w-0 space-y-5">
            <header className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0 flex-[1_1_16rem]">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="min-w-0 break-words text-xl font-semibold tracking-tight text-content-heading">{team.name}</h2>
                            {team.isActive ? null : <ActiveStatus isActive={false} />}
                        </div>
                        <p className="mt-1 max-w-3xl break-words text-sm leading-6 text-content-secondary">
                            {team.description || "ยังไม่มีคำอธิบายทีม"}
                        </p>
                    </div>
                    <div className="flex items-center gap-1">
                        <div role="group" aria-label="ส่วนของทีม" className="flex gap-1">
                            <ToggleButton variant="item" pressed={pane === "PERMISSIONS"} onClick={() => selectPane("PERMISSIONS")}>
                                สิทธิ์
                            </ToggleButton>
                            <ToggleButton variant="item" pressed={pane === "MEMBERS"} onClick={() => selectPane("MEMBERS")}>
                                สมาชิก {team.memberships.length}
                            </ToggleButton>
                        </div>
                        <ActionMenu
                            label={`จัดการทีม ${team.name}`}
                            disabled={busy}
                            items={[
                                { label: "แก้ไขข้อมูลทีม", onSelect: () => openDialog({ kind: "EDIT_TEAM" }) },
                                {
                                    label: team.isActive ? "ปิดใช้งานทีม" : "เปิดใช้งานทีม",
                                    destructive: team.isActive,
                                    onSelect: () => openDialog({ kind: "SET_ACTIVE", role: null, nextActive: !team.isActive }),
                                },
                            ]}
                        />
                    </div>
                </div>
                {team.isActive ? null : (
                    <p role="status" className="rounded-lg border border-status-warning-border bg-status-warning-surface px-4 py-2.5 text-sm leading-6 text-status-warning-strong">
                        ทีมนี้ปิดใช้งานอยู่ สิทธิ์ของทีมและหน้าที่ยังไม่มีผลจนกว่าจะเปิดใช้งานทีมอีกครั้ง
                    </p>
                )}
                {error ? (
                    <p role="alert" className="text-sm text-status-danger-strong">
                        รายละเอียดอาจไม่ใช่ข้อมูลล่าสุด กรุณากดโหลดข้อมูลล่าสุด
                    </p>
                ) : null}
            </header>
            <ConfigurationIssues issues={team.configurationIssues} title="พบการตั้งค่าสิทธิ์ของทีมที่ต้องตรวจสอบ" />
            {pane === "PERMISSIONS" ? (
                <TeamPermissions
                    team={team}
                    role={role}
                    capabilities={capabilities}
                    disabled={busy}
                    onSelectRole={selectRole}
                    onCreateRole={() => openDialog({ kind: "CREATE_ROLE" })}
                    onRenameRole={(target) => openDialog({ kind: "RENAME_ROLE", role: target })}
                    onToggleRoleActive={(target) => openDialog({ kind: "SET_ACTIVE", role: target, nextActive: !target.isActive })}
                    onRefresh={onRefresh}
                />
            ) : (
                <TeamMembers
                    team={team}
                    disabled={busy}
                    onAdd={() => {
                        directory.onQueryChange("");
                        openDialog({ kind: "ADD_MEMBER" });
                    }}
                    onSelectUser={onSelectUser}
                    onChangeRole={(userId, teamRoleId) => void mutation.runInline(
                        "member-role",
                        () => changeMemberRole(team.id, userId, { teamRoleId }),
                        "เปลี่ยนหน้าที่ในทีมแล้ว",
                    )}
                    onRemove={(userId, name) => openDialog({ kind: "REMOVE_MEMBER", userId, name })}
                />
            )}
            <TeamDialogs
                team={team}
                dialog={dialog}
                sessionId={dialogSessionId}
                directory={directory}
                mutation={mutation}
                onClose={() => setDialog(null)}
            />
        </div>
    );
}
