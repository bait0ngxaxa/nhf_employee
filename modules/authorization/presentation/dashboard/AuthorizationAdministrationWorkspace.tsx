"use client";

import { useCallback, useState, type ReactElement } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";

import { createTeam } from "./api";
import { TeamFormDialog } from "./components/AuthorizationDialogs";
import { TeamAdministration } from "./components/TeamAdministration";
import type { Directory } from "./components/TeamDialogs";
import { TeamList, sortTeamsActiveFirst } from "./components/TeamList";
import { ToggleButton } from "./components/ToggleButton";
import { UnsavedChangesProvider, useUnsavedChanges } from "./components/UnsavedChanges";
import { UserAccessPanel } from "./components/UserAccessPanel";
import { REFRESH_FAILED_AFTER_SAVE } from "./display";
import { useAuthorizationAdministrationData } from "./hooks/useAuthorizationAdministration";
import { useReturnFocus } from "./hooks/useReturnFocus";
import { createAuthorizationTechnicalKey } from "./technical-key";
import type { AuthorizationAdministrationOverviewData } from "./types";

type WorkspaceView = "TEAMS" | "USERS";

interface TeamSelection {
    readonly teamId: number;
    readonly roleId: number | null;
}

interface WorkspaceProps {
    readonly initialOverview?: AuthorizationAdministrationOverviewData;
}

export function AuthorizationAdministrationWorkspace(props: WorkspaceProps): ReactElement {
    // The Dashboard layout already renders <main>. No ancestor up to it may set
    // overflow, or the sticky save bar stops working.
    return (
        <div className="mx-auto w-full max-w-[1440px] rounded-xl border border-border-subtle/70 bg-dashboard-workspace px-4 py-5 sm:rounded-2xl sm:px-6 sm:py-7 xl:px-8 dark:border-0 dark:bg-background">
            <UnsavedChangesProvider>
                <WorkspaceContent {...props} />
            </UnsavedChangesProvider>
        </div>
    );
}

function selectFirstTeam(
    overview: AuthorizationAdministrationOverviewData | undefined,
): TeamSelection | null {
    const [team] = sortTeamsActiveFirst(overview?.teams ?? []);
    return team ? { teamId: team.id, roleId: null } : null;
}

function WorkspaceContent({ initialOverview }: WorkspaceProps): ReactElement {
    const { requestLeave } = useUnsavedChanges();
    const [view, setView] = useState<WorkspaceView>("TEAMS");
    const [pinnedTeam, setPinnedTeam] = useState(() => selectFirstTeam(initialOverview));
    const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
    const [directoryQuery, setDirectoryQuery] = useState("");
    const [refreshing, setRefreshing] = useState(false);
    const [createTeamOpen, setCreateTeamOpen] = useState(false);
    const [createTeamSessionId, setCreateTeamSessionId] = useState(0);
    const [createTeamBusy, setCreateTeamBusy] = useState(false);

    const rememberFocus = useReturnFocus(createTeamOpen);

    const data = useAuthorizationAdministrationData({
        initialOverview,
        selectedTeamId: pinnedTeam?.teamId ?? null,
        selectedUserId,
        userSearchQuery: directoryQuery,
    });
    const { overview, refreshDirectory, refreshOverview, refreshTeam, refreshUser } = data;

    const refreshAll = useCallback(async (): Promise<void> => {
        await Promise.all([refreshOverview(), refreshTeam(), refreshUser(), refreshDirectory()]);
    }, [refreshDirectory, refreshOverview, refreshTeam, refreshUser]);

    const refreshFromHeader = async (): Promise<void> => {
        setRefreshing(true);
        try {
            await refreshAll();
        } catch {
            toast.error("โหลดข้อมูลล่าสุดไม่สำเร็จ", { description: "ตรวจสอบการเชื่อมต่อ แล้วลองใหม่อีกครั้ง" });
        } finally {
            setRefreshing(false);
        }
    };

    const switchView = (next: WorkspaceView): void => {
        if (next !== view) requestLeave(() => setView(next));
    };
    const openTeam = (teamId: number, roleId: number | null = null): void => {
        requestLeave(() => {
            setPinnedTeam({ teamId, roleId });
            setView("TEAMS");
        });
    };
    const openUser = (userId: number, name?: string): void => {
        requestLeave(() => {
            if (name !== undefined) setDirectoryQuery(name);
            setSelectedUserId(userId);
            setView("USERS");
        });
    };
    const openCreateTeam = (): void => {
        rememberFocus();
        setCreateTeamSessionId((current) => current + 1);
        setCreateTeamOpen(true);
    };

    const submitTeam = async (input: Parameters<typeof createTeam>[0]): Promise<void> => {
        setCreateTeamBusy(true);
        try {
            const team = await createTeam(input);
            const upToDate = await refreshOverview().then(() => true, () => false);
            toast.success("สร้างทีมแล้ว", upToDate ? undefined : { description: REFRESH_FAILED_AFTER_SAVE });
            setCreateTeamOpen(false);
            openTeam(team.id);
        } finally {
            setCreateTeamBusy(false);
        }
    };

    const directory: Directory = {
        query: directoryQuery,
        users: data.directoryUsers ?? [],
        loading: data.directoryLoading,
        error: data.directoryError,
        onQueryChange: setDirectoryQuery,
    };

    return (
        <div className="@container space-y-5 [&_:is(button,input,select)]:scroll-mb-32">
            <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b border-border-subtle pb-5">
                <WorkspaceHeading asset="authorization-administration" className="self-center">
                    <h1 data-page-heading tabIndex={-1} className="text-2xl font-semibold tracking-tight text-content-heading sm:text-3xl">
                        การจัดการสิทธิ์
                    </h1>
                </WorkspaceHeading>
                <div className="flex flex-wrap items-center gap-2.5">
                    <div role="group" aria-label="มุมมอง" className="flex gap-1 rounded-xl bg-surface-subtle-strong p-1">
                        <ToggleButton variant="segment" pressed={view === "TEAMS"} onClick={() => switchView("TEAMS")}>ทีม</ToggleButton>
                        <ToggleButton variant="segment" pressed={view === "USERS"} onClick={() => switchView("USERS")}>รายบุคคล</ToggleButton>
                    </div>
                    <Button type="button" variant="outline" onClick={() => void refreshFromHeader()} disabled={refreshing} aria-busy={refreshing}>
                        <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
                        โหลดข้อมูลล่าสุด
                    </Button>
                </div>
            </header>

            {data.overviewError && overview ? (
                <p role="alert" className="rounded-lg border border-status-warning-border bg-status-warning-surface px-4 py-3 text-sm leading-6 text-status-warning-strong">
                    ข้อมูลภาพรวมอาจไม่ใช่ข้อมูลล่าสุด กรุณากดโหลดข้อมูลล่าสุดก่อนตรวจสอบการเปลี่ยนแปลง
                </p>
            ) : null}
            {overview ? null : (
                <OverviewFallback
                    loading={data.overviewLoading}
                    failed={data.overviewError !== undefined}
                    onRetry={() => void refreshFromHeader()}
                />
            )}

            {overview && view === "TEAMS" ? (
                <TeamsView
                    teams={overview.teams}
                    selectedTeamId={pinnedTeam?.teamId ?? null}
                    onSelectTeam={(teamId) => { if (teamId !== pinnedTeam?.teamId) openTeam(teamId); }}
                    onCreateTeam={openCreateTeam}
                >
                    {pinnedTeam ? (
                        <TeamAdministration
                            key={pinnedTeam.teamId}
                            team={data.team}
                            loading={data.teamLoading}
                            error={data.teamError}
                            capabilities={overview.capabilities}
                            initialRoleId={pinnedTeam.roleId}
                            directory={directory}
                            onSelectUser={openUser}
                            onRefresh={refreshAll}
                        />
                    ) : (
                        <EmptyState title="ยังไม่ได้เลือกทีม" description="เลือกทีมจากรายการเพื่อดูและแก้ไขสิทธิ์" />
                    )}
                </TeamsView>
            ) : null}

            {overview && view === "USERS" ? (
                <UserAccessPanel
                    user={data.user}
                    selectedUserId={selectedUserId}
                    loading={data.userLoading}
                    error={data.userError}
                    capabilities={overview.capabilities}
                    directory={directory}
                    onSelectUser={openUser}
                    onSelectTeam={openTeam}
                    onRefresh={refreshAll}
                />
            ) : null}

            <TeamFormDialog
                key={`create:${createTeamSessionId}`}
                open={createTeamOpen}
                mode="create"
                busy={createTeamBusy}
                onClose={() => setCreateTeamOpen(false)}
                onSubmit={({ key, name, description }) => submitTeam({
                    key: key ?? createAuthorizationTechnicalKey("team"),
                    name,
                    description,
                })}
            />
        </div>
    );
}

function TeamsView({
    teams,
    selectedTeamId,
    onSelectTeam,
    onCreateTeam,
    children,
}: {
    readonly teams: AuthorizationAdministrationOverviewData["teams"];
    readonly selectedTeamId: number | null;
    readonly onSelectTeam: (teamId: number) => void;
    readonly onCreateTeam: () => void;
    readonly children: React.ReactNode;
}): ReactElement {
    if (teams.length === 0) {
        return (
            <EmptyState
                title="ยังไม่มีทีม"
                description="สร้างทีม เพิ่มสมาชิก และกำหนดหน้าที่ในทีมตามการทำงาน"
                action={{ label: "สร้างทีม", onClick: onCreateTeam, icon: <Plus aria-hidden="true" /> }}
            />
        );
    }
    return (
        <div className="grid items-start gap-5 @min-[48rem]:grid-cols-[14rem_minmax(0,1fr)]">
            <TeamList
                teams={teams}
                selectedTeamId={selectedTeamId}
                onSelectTeam={onSelectTeam}
                onCreateTeam={onCreateTeam}
            />
            {children}
        </div>
    );
}

function OverviewFallback({
    loading,
    failed,
    onRetry,
}: {
    readonly loading: boolean;
    readonly failed: boolean;
    readonly onRetry: () => void;
}): ReactElement {
    if (loading) return <LoadingState label="กำลังโหลดการจัดการสิทธิ์" />;
    if (failed) {
        return (
            <ErrorState
                title="โหลดภาพรวมสิทธิ์ไม่สำเร็จ"
                description="ไม่สามารถอ่านทีมและรายการสิทธิ์ได้ในขณะนี้"
                action={{ label: "ลองใหม่", onClick: onRetry, icon: <RefreshCw aria-hidden="true" /> }}
            />
        );
    }
    return <EmptyState title="ไม่พบข้อมูลการจัดการสิทธิ์" />;
}
