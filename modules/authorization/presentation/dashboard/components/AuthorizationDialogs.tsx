"use client";

import { useId, useMemo, useState } from "react";
import { Loader2, Search, X } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    AsyncFormDialog,
    AsyncFormDialogClose,
    AsyncFormDialogContent,
} from "@/components/ui/async-form-dialog";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatTeamSummary } from "@/shared/identity/team-presentation";

import { LifecycleStatus } from "./AuthorizationStatus";
import { getMutationErrorCopy, getRequestId } from "../display";
import { createAuthorizationTechnicalKey } from "../technical-key";
import type {
    AuthorizationAdministrationTeamDetailData,
    AuthorizationAdministrationUserSummaryData,
} from "../types";

export function FormError({ error }: { readonly error: unknown }): React.ReactElement {
    const copy = getMutationErrorCopy(error);
    const requestId = getRequestId(error);
    return (
        <Alert variant="destructive" className="mt-4">
            <AlertTitle>{copy.title}</AlertTitle>
            <AlertDescription>
                <p>{copy.description}</p>
                {requestId ? (
                    <p className="mt-1 text-xs">Request ID: {requestId}</p>
                ) : null}
            </AlertDescription>
        </Alert>
    );
}

function SubmitButton({
    busy,
    label,
    form,
}: {
    readonly busy: boolean;
    readonly label: string;
    readonly form?: string;
}): React.ReactElement {
    return (
        <Button type="submit" form={form} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {busy ? "กำลังบันทึก" : label}
        </Button>
    );
}

function normalizeDescription(value: string): string | null {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function TeamFormDialog({
    open,
    mode,
    team,
    busy,
    onClose,
    onSubmit,
}: {
    readonly open: boolean;
    readonly mode: "create" | "edit";
    readonly team?: AuthorizationAdministrationTeamDetailData;
    readonly busy: boolean;
    readonly onClose: () => void;
    readonly onSubmit: (input: {
        readonly key?: string;
        readonly name: string;
        readonly description: string | null;
    }) => Promise<void>;
}): React.ReactElement {
    const [key] = useState(() => team?.key ?? createAuthorizationTechnicalKey("team"));
    const [name, setName] = useState(() => team?.name ?? "");
    const [description, setDescription] = useState(() => team?.description ?? "");
    const [initialName] = useState(() => team?.name ?? "");
    const [initialDescription] = useState(() => team?.description ?? "");
    const [error, setError] = useState<unknown>(null);
    const nameId = useId();
    const descriptionId = useId();

    const dirty = name !== initialName || description !== initialDescription;

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        setError(null);
        try {
            await onSubmit({
                ...(mode === "create" ? { key: key.trim() } : {}),
                name: name.trim(),
                description: normalizeDescription(description),
            });
        } catch (submitError) {
            setError(submitError);
        }
    };

    return (
        <AsyncFormDialog
            open={open}
            busy={busy}
            dirty={dirty}
            onClose={onClose}
            onDiscard={() => {
                setName(initialName);
                setDescription(initialDescription);
                setError(null);
            }}
        >
            <AsyncFormDialogContent className="rounded-2xl p-0 sm:max-w-lg">
                <AsyncFormDialogClose
                    variant="ghost"
                    size="icon-sm"
                    className="absolute right-3 top-3 z-10"
                    aria-label="ปิดแบบฟอร์มทีม"
                >
                    <X aria-hidden="true" />
                </AsyncFormDialogClose>
                <DialogHeader className="border-b border-border-subtle bg-surface-subtle px-5 py-4 pr-14 text-left">
                    <DialogTitle className="text-content-heading">
                        {mode === "create" ? "สร้างทีม" : "แก้ไขข้อมูลทีม"}
                    </DialogTitle>
                    <DialogDescription className="leading-6 text-content-secondary">
                        {mode === "create"
                            ? "สร้างทีมสำหรับสมาชิกที่ทำงานร่วมกัน แล้วกำหนดหน้าที่ในทีมตามต้องการ"
                            : "แก้ไขชื่อและคำอธิบายของทีม"}
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 px-5 py-5">
                    <div className="space-y-2">
                        <Label htmlFor={nameId}>ชื่อทีม</Label>
                        <Input
                            id={nameId}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            maxLength={191}
                            required
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor={descriptionId}>คำอธิบายทีม (ไม่บังคับ)</Label>
                        <Textarea
                            id={descriptionId}
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            maxLength={191}
                            rows={3}
                        />
                    </div>
                    {error ? <FormError error={error} /> : null}
                    <DialogFooter className="pt-2">
                        <AsyncFormDialogClose variant="outline" disabled={busy}>ยกเลิก</AsyncFormDialogClose>
                        <SubmitButton busy={busy} label={mode === "create" ? "สร้างทีม" : "บันทึกข้อมูล"} />
                    </DialogFooter>
                </form>
            </AsyncFormDialogContent>
        </AsyncFormDialog>
    );
}

export function TeamRoleFormDialog({
    open,
    mode,
    role,
    busy,
    onClose,
    onSubmit,
}: {
    readonly open: boolean;
    readonly mode: "create" | "edit";
    readonly role?: AuthorizationAdministrationTeamDetailData["roles"][number];
    readonly busy: boolean;
    readonly onClose: () => void;
    readonly onSubmit: (input: { readonly key?: string; readonly name: string }) => Promise<void>;
}): React.ReactElement {
    const [key] = useState(() => role?.key ?? createAuthorizationTechnicalKey("role"));
    const [name, setName] = useState(() => role?.name ?? "");
    const [initialName] = useState(() => role?.name ?? "");
    const [error, setError] = useState<unknown>(null);
    const nameId = useId();

    const dirty = name !== initialName;

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        setError(null);
        try {
            await onSubmit({
                ...(mode === "create" ? { key: key.trim() } : {}),
                name: name.trim(),
            });
        } catch (submitError) {
            setError(submitError);
        }
    };

    return (
        <AsyncFormDialog
            open={open}
            busy={busy}
            dirty={dirty}
            onClose={onClose}
            onDiscard={() => {
                setName(initialName);
                setError(null);
            }}
        >
            <AsyncFormDialogContent className="rounded-2xl p-0 sm:max-w-lg">
                <AsyncFormDialogClose variant="ghost" size="icon-sm" className="absolute right-3 top-3 z-10" aria-label="ปิดแบบฟอร์มหน้าที่ในทีม">
                    <X aria-hidden="true" />
                </AsyncFormDialogClose>
                <DialogHeader className="border-b border-border-subtle bg-surface-subtle px-5 py-4 pr-14 text-left">
                    <DialogTitle className="text-content-heading">
                        {mode === "create" ? "เพิ่มหน้าที่ในทีม" : "แก้ไขหน้าที่ในทีม"}
                    </DialogTitle>
                    <DialogDescription className="leading-6 text-content-secondary">
                        หน้าที่ในทีมช่วยแยกความรับผิดชอบของสมาชิก และกำหนดสิทธิ์ให้แต่ละหน้าที่ได้
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 px-5 py-5">
                    <div className="space-y-2">
                        <Label htmlFor={nameId}>ชื่อหน้าที่</Label>
                        <Input id={nameId} value={name} onChange={(event) => setName(event.target.value)} maxLength={191} required />
                    </div>
                    {error ? <FormError error={error} /> : null}
                    <DialogFooter className="pt-2">
                        <AsyncFormDialogClose variant="outline" disabled={busy}>ยกเลิก</AsyncFormDialogClose>
                        <SubmitButton busy={busy} label={mode === "create" ? "เพิ่มหน้าที่" : "บันทึกข้อมูล"} />
                    </DialogFooter>
                </form>
            </AsyncFormDialogContent>
        </AsyncFormDialog>
    );
}

export function AddMemberDialog({
    open,
    team,
    users,
    roles,
    query,
    usersLoading,
    usersError,
    busy,
    onQueryChange,
    onClose,
    onSubmit,
}: {
    readonly open: boolean;
    readonly team: AuthorizationAdministrationTeamDetailData;
    readonly users: readonly AuthorizationAdministrationUserSummaryData[];
    readonly roles: readonly AuthorizationAdministrationTeamDetailData["roles"][number][];
    readonly query: string;
    readonly usersLoading: boolean;
    readonly usersError: Error | undefined;
    readonly busy: boolean;
    readonly onQueryChange: (query: string) => void;
    readonly onClose: () => void;
    readonly onSubmit: (input: { readonly userId: number; readonly teamRoleId: number | null }) => Promise<void>;
}): React.ReactElement {
    const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
    const [teamRoleId, setTeamRoleId] = useState("");
    const [error, setError] = useState<unknown>(null);
    const queryId = useId();
    const roleId = useId();

    const selectedUser = users.find((user) => user.id === selectedUserId) ?? null;
    const activeRoles = useMemo(() => roles.filter((role) => role.teamId === team.id), [roles, team.id]);
    const dirty = selectedUserId !== null || teamRoleId !== "" || query.trim().length > 0;

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        if (selectedUserId === null) return;
        setError(null);
        try {
            await onSubmit({
                userId: selectedUserId,
                teamRoleId: teamRoleId ? Number(teamRoleId) : null,
            });
        } catch (submitError) {
            setError(submitError);
        }
    };

    return (
        <AsyncFormDialog
            open={open}
            busy={busy}
            dirty={dirty}
            onClose={onClose}
            onDiscard={() => {
                setSelectedUserId(null);
                setTeamRoleId("");
                setError(null);
                onQueryChange("");
            }}
        >
            <AsyncFormDialogContent className="rounded-2xl p-0 sm:max-w-2xl">
                <AsyncFormDialogClose variant="ghost" size="icon-sm" className="absolute right-3 top-3 z-10" aria-label="ปิดแบบฟอร์มเพิ่มสมาชิก">
                    <X aria-hidden="true" />
                </AsyncFormDialogClose>
                <DialogHeader className="border-b border-border-subtle bg-surface-subtle px-5 py-4 pr-14 text-left">
                    <DialogTitle className="text-content-heading">เพิ่มสมาชิกใน {team.name}</DialogTitle>
                    <DialogDescription className="leading-6 text-content-secondary">ค้นหาผู้ใช้ที่จะอยู่ในทีมนี้ แล้วเลือกหน้าที่ในทีมได้ตามต้องการ ระบบจะไม่กำหนดหน้าที่จากแผนกหรือตำแหน่งให้อัตโนมัติ</DialogDescription>
                </DialogHeader>
                <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 px-5 py-5">
                    <div className="space-y-2">
                        <Label htmlFor={queryId}>ค้นหาผู้ใช้</Label>
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden="true" />
                            <Input id={queryId} value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="ชื่อ อีเมล หรือรหัสผู้ใช้" className="pl-9" maxLength={100} autoComplete="off" />
                        </div>
                        {usersError ? <div role="alert" className="text-sm text-status-danger-strong"><p>ค้นหาผู้ใช้ไม่สำเร็จ กรุณาลองใหม่</p>{getRequestId(usersError) ? <p className="mt-1 text-xs">Request ID: {getRequestId(usersError)}</p> : null}</div> : null}
                    </div>
                    <div className="max-h-52 overflow-y-auto rounded-lg border border-border-subtle" aria-live="polite">
                        {query.trim().length === 0 ? (
                            <p className="px-3 py-4 text-sm text-content-secondary">พิมพ์คำค้นเพื่อค้นหาผู้ใช้ที่ต้องการ</p>
                        ) : usersLoading ? (
                            <div className="flex items-center gap-2 px-3 py-4 text-sm text-content-secondary" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />กำลังค้นหาผู้ใช้</div>
                        ) : users.length === 0 ? (
                            <p className="px-3 py-4 text-sm text-content-secondary">ไม่พบผู้ใช้ที่ตรงกับคำค้น</p>
                        ) : (
                            <div className="divide-y divide-border-subtle">
                                {users.map((user) => (
                                    <div key={user.id} className={selectedUserId === user.id ? "bg-action-primary-surface" : undefined}>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedUserId(user.id)}
                                            className="flex min-h-14 w-full items-start justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-surface-subtle"
                                            aria-pressed={selectedUserId === user.id}
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-semibold text-content-heading">{user.name}</span>
                                                <span className="block truncate text-xs text-content-secondary">{user.email}</span>
                                                {user.employee ? <span className="block truncate text-xs text-content-muted">พนักงาน: {user.employee.displayName}</span> : null}
                                                <span className="block truncate text-xs text-content-secondary">{formatTeamSummary(user.teams)}</span>
                                            </span>
                                            <LifecycleStatus isActive={user.isActive} deletedAt={user.deletedAt} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    {selectedUser ? (
                        <div className="rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-3 text-sm text-status-warning-strong">
                            <p className="font-semibold">เลือก {selectedUser.name}</p>
                            {!selectedUser.isActive || selectedUser.deletedAt !== null ? <p className="mt-1">บัญชีนี้ไม่พร้อมใช้งาน การเพิ่มสมาชิกไม่ได้ทำให้บัญชีผ่านการตรวจสอบสถานะของระบบ</p> : null}
                        </div>
                    ) : null}
                    <div className="space-y-2">
                        <Label htmlFor={roleId}>หน้าที่ในทีม (ไม่บังคับ)</Label>
                        <select id={roleId} value={teamRoleId} onChange={(event) => setTeamRoleId(event.target.value)} className="h-11 w-full rounded-md border border-input bg-surface-raised px-3 text-sm text-content-body focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                            <option value="">ไม่มีหน้าที่เฉพาะ</option>
                            {activeRoles.map((role) => (
                                <option key={role.id} value={role.id} disabled={!role.isActive}>
                                    {role.name}{role.isActive ? "" : " — ปิดใช้งาน"}
                                </option>
                            ))}
                        </select>
                        <p className="text-xs leading-5 text-content-secondary">แสดงเฉพาะหน้าที่ของทีมนี้ และไม่อนุมานจากตำแหน่งหรือหน่วยงาน</p>
                    </div>
                    {error ? <FormError error={error} /> : null}
                    <DialogFooter className="pt-2">
                        <AsyncFormDialogClose variant="outline" disabled={busy}>ยกเลิก</AsyncFormDialogClose>
                        <SubmitButton busy={busy} label="เพิ่มสมาชิก" />
                    </DialogFooter>
                </form>
            </AsyncFormDialogContent>
        </AsyncFormDialog>
    );
}

export function ConfirmAuthorizationAction({
    sessionId,
    open,
    title,
    description,
    confirmLabel,
    destructive = false,
    busy,
    onClose,
    onConfirm,
}: {
    readonly sessionId: string;
    readonly open: boolean;
    readonly title: string;
    readonly description: string;
    readonly confirmLabel: string;
    readonly destructive?: boolean;
    readonly busy: boolean;
    readonly onClose: () => void;
    readonly onConfirm: () => Promise<void>;
}): React.ReactElement {
    return (
        <AlertDialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !busy) onClose(); }}>
            <ConfirmAuthorizationActionSession
                key={sessionId}
                busy={busy}
                confirmLabel={confirmLabel}
                destructive={destructive}
                description={description}
                onConfirm={onConfirm}
                title={title}
            />
        </AlertDialog>
    );
}

function ConfirmAuthorizationActionSession({
    title,
    description,
    confirmLabel,
    destructive,
    busy,
    onConfirm,
}: {
    readonly title: string;
    readonly description: string;
    readonly confirmLabel: string;
    readonly destructive: boolean;
    readonly busy: boolean;
    readonly onConfirm: () => Promise<void>;
}): React.ReactElement {
    const [error, setError] = useState<unknown>(null);

    const confirm = async (): Promise<void> => {
        setError(null);
        try {
            await onConfirm();
        } catch (confirmError) {
            setError(confirmError);
        }
    };

    return (
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{title}</AlertDialogTitle>
                <AlertDialogDescription>{description}</AlertDialogDescription>
            </AlertDialogHeader>
            {error ? <FormError error={error} /> : null}
            <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>ยกเลิก</AlertDialogCancel>
                <AlertDialogAction variant={destructive ? "destructive" : "default"} disabled={busy} aria-busy={busy} onClick={(event) => { event.preventDefault(); void confirm(); }}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                    {busy ? "กำลังดำเนินการ" : confirmLabel}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    );
}
