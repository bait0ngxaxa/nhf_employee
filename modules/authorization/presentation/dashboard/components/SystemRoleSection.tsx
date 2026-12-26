"use client";

import { useState, type ReactElement } from "react";

import { Button } from "@/components/ui/button";

import { changeUserSystemRole } from "../api";
import { useRefreshingMutation } from "../hooks/useRefreshingMutation";
import { useReturnFocus } from "../hooks/useReturnFocus";
import type { AuthorizationAdministrationUserDetailData, SystemRole } from "../types";
import { ConfirmAuthorizationAction } from "./AuthorizationDialogs";
import { AuthorizationStatus } from "./AuthorizationStatus";

export function SystemRoleSection({
    user,
    onRefresh,
}: {
    readonly user: AuthorizationAdministrationUserDetailData;
    readonly onRefresh: () => Promise<void>;
}): ReactElement {
    const [nextRole, setNextRole] = useState<SystemRole | null>(null);
    const [sessionId, setSessionId] = useState(0);
    const { pendingKey, run } = useRefreshingMutation(onRefresh);
    const rememberFocus = useReturnFocus(nextRole !== null);
    const busy = pendingKey !== null;
    const isAdmin = user.systemRole === "ADMIN";
    const granting = nextRole === "ADMIN";

    return (
        <section
            aria-labelledby="authorization-administration-access-heading"
            className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl border border-border-subtle bg-surface-raised p-4"
        >
            <div className="min-w-0 flex-[1_1_17rem]">
                <div className="flex flex-wrap items-center gap-2">
                    <h3 id="authorization-administration-access-heading" className="text-[15px] font-bold text-content-heading">
                        ผู้ดูแลหน้าจัดการสิทธิ์
                    </h3>
                    <AuthorizationStatus tone={isAdmin ? "allow" : "neutral"}>
                        {isAdmin ? "เปิดใช้งาน" : "ปิดอยู่"}
                    </AuthorizationStatus>
                </div>
                <p className="mt-1 text-[13px] leading-5 text-content-secondary">
                    อนุญาตให้บัญชีนี้เปิดและจัดการหน้าการจัดการสิทธิ์ การตั้งค่านี้ไม่เพิ่มสิทธิ์ในงาน Stock, Leave, Routine หรือโมดูลอื่น
                </p>
            </div>
            <Button
                type="button"
                variant="outline"
                disabled={busy}
                className={isAdmin ? "text-status-danger-strong hover:text-status-danger-strong" : undefined}
                onClick={() => {
                    rememberFocus();
                    setSessionId((current) => current + 1);
                    setNextRole(isAdmin ? "USER" : "ADMIN");
                }}
            >
                {isAdmin ? "ยกเลิกการเข้าถึง" : "อนุญาตให้จัดการสิทธิ์"}
            </Button>
            <ConfirmAuthorizationAction
                sessionId={`system-role:${sessionId}`}
                open={nextRole !== null}
                title={granting ? "อนุญาตให้จัดการสิทธิ์หรือไม่?" : "ยกเลิกการเข้าถึงการจัดการสิทธิ์หรือไม่?"}
                description={granting
                    ? "การตั้งค่านี้อนุญาตให้บัญชีนี้เปิดและจัดการหน้าการจัดการสิทธิ์ ไม่ได้เพิ่มสิทธิ์ในงาน Stock, Leave, Routine หรือโมดูลอื่น บัญชีเป้าหมายต้องพร้อมใช้งาน"
                    : "การยกเลิกจะไม่ลบสมาชิกทีม หน้าที่ในทีม หรือสิทธิ์เฉพาะบุคคล สิทธิ์งานยังคงคำนวณจากแหล่งเดิม"}
                confirmLabel={granting ? "อนุญาตให้จัดการสิทธิ์" : "ยกเลิกการเข้าถึง"}
                destructive={!granting}
                busy={busy}
                onClose={() => setNextRole(null)}
                onConfirm={async () => {
                    if (nextRole === null) return;
                    await run(
                        "system-role",
                        () => changeUserSystemRole(user.user.id, { systemRole: nextRole }),
                        granting ? "อนุญาตให้จัดการสิทธิ์แล้ว" : "ยกเลิกการเข้าถึงการจัดการสิทธิ์แล้ว",
                    );
                    setNextRole(null);
                }}
            />
        </section>
    );
}
