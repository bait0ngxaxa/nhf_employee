"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { APP_ROUTES } from "@/lib/ssot/routes";
import { refreshHybridSession } from "./browser-transport";

function isSafeInternalPath(value: string | null): value is string {
    if (!value || !value.startsWith("/") || value.startsWith("//")) {
        return false;
    }
    return !value.includes("://");
}

function resolveNextPath(value: string | null): string {
    return isSafeInternalPath(value) ? value : APP_ROUTES.dashboard;
}

export function RefreshSessionBridge(): React.ReactElement {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [message, setMessage] = useState("กำลังตรวจสอบการเข้าสู่ระบบ");
    const nextPath = useMemo(
        () => resolveNextPath(searchParams.get("next")),
        [searchParams],
    );

    useEffect(() => {
        let isCancelled = false;

        void (async () => {
            const refreshed = await refreshHybridSession();
            if (isCancelled) {
                return;
            }

            if (refreshed) {
                setMessage("กำลังเข้าสู่ระบบ");
                router.replace(nextPath);
                router.refresh();
                return;
            }

            setMessage("กรุณาเข้าสู่ระบบใหม่");
            router.replace(APP_ROUTES.login);
        })();

        return () => {
            isCancelled = true;
        };
    }, [nextPath, router]);

    return <>{message}</>;
}
