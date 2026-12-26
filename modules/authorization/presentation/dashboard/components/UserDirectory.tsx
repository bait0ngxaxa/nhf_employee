import type { ReactElement } from "react";
import { Loader2, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatTeamSummary } from "@/shared/identity/team-presentation";

import { getRequestId } from "../display";
import type { AuthorizationAdministrationUserSummaryData } from "../types";
import { LifecycleStatus } from "./AuthorizationStatus";
import type { Directory } from "./TeamDialogs";
import { ToggleButton } from "./ToggleButton";

export function UserDirectory({
    directory,
    selectedUserId,
    onSelectUser,
}: {
    readonly directory: Directory;
    readonly selectedUserId: number | null;
    readonly onSelectUser: (userId: number) => void;
}): ReactElement {
    const { error, query } = directory;
    const requestId = getRequestId(error);
    return (
        <div role="search" className="space-y-2.5">
            <div className="space-y-1.5">
                <Label htmlFor="authorization-user-search">ค้นหาพนักงาน</Label>
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-content-muted" aria-hidden="true" />
                    <Input
                        id="authorization-user-search"
                        value={query}
                        onChange={(event) => directory.onQueryChange(event.target.value)}
                        placeholder="ชื่อหรืออีเมล"
                        maxLength={100}
                        autoComplete="off"
                        className="bg-surface-raised pl-9"
                    />
                </div>
            </div>
            {error ? (
                <div role="alert" className="rounded-lg border border-status-danger-border bg-status-danger-surface px-4 py-3 text-sm text-status-danger-strong">
                    <p>ค้นหาผู้ใช้ไม่สำเร็จ กรุณาลองใหม่</p>
                    {requestId ? <p className="mt-1 text-xs">Request ID: {requestId}</p> : null}
                </div>
            ) : null}
            <div aria-live="polite" className="rounded-xl border border-border-subtle bg-surface-raised p-1.5">
                <DirectoryResults directory={directory} selectedUserId={selectedUserId} onSelectUser={onSelectUser} />
            </div>
        </div>
    );
}

function DirectoryResults({
    directory,
    selectedUserId,
    onSelectUser,
}: Parameters<typeof UserDirectory>[0]): ReactElement {
    if (directory.query.trim().length === 0) {
        return <p className="px-3 py-3 text-sm leading-6 text-content-secondary">พิมพ์ชื่อหรืออีเมลเพื่อค้นหา</p>;
    }
    if (directory.loading) {
        return (
            <p role="status" className="flex items-center gap-2 px-3 py-3 text-sm text-content-secondary">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />กำลังค้นหา
            </p>
        );
    }
    if (directory.users.length === 0) {
        return <p className="px-3 py-3 text-sm leading-6 text-content-secondary">ไม่พบพนักงานที่ตรงกับคำค้น</p>;
    }
    return (
        <ul className="space-y-0.5">
            {directory.users.map((user) => (
                <li key={user.id}>
                    <ToggleButton
                        variant="item"
                        pressed={user.id === selectedUserId}
                        onClick={() => onSelectUser(user.id)}
                        className="w-full py-2 text-left"
                    >
                        <DirectoryUser user={user} />
                    </ToggleButton>
                </li>
            ))}
        </ul>
    );
}

function DirectoryUser({
    user,
}: {
    readonly user: AuthorizationAdministrationUserSummaryData;
}): ReactElement {
    const employeeName = user.employee?.displayName;
    return (
        <>
            <span className="block break-words text-content-heading">{user.name}</span>
            <span className="block text-[13px] font-medium text-content-secondary [overflow-wrap:anywhere]">{user.email}</span>
            {employeeName === user.name ? null : (
                <span className="block text-[13px] font-medium text-content-secondary">
                    {employeeName ?? "ยังไม่มีข้อมูลพนักงาน"}
                </span>
            )}
            <span className="block break-words text-[13px] font-medium text-content-secondary">
                {formatTeamSummary(user.teams)}
            </span>
            {user.isActive && user.deletedAt === null ? null : (
                <span className="mt-1 block"><LifecycleStatus isActive={user.isActive} deletedAt={user.deletedAt} /></span>
            )}
        </>
    );
}
