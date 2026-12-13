import type { Metadata } from "next";
import { Suspense } from "react";

import { AppLaunchScreen } from "@/components/brand/AppLaunchScreen";
import { RefreshSessionBridge } from "@/modules/auth/client";

// The auth gate must never be served from a browser or CDN cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "ตรวจสอบการเข้าสู่ระบบ | NHFapp",
};

/**
 * The launch screen sits outside the Suspense boundary so the
 * fallback text and the hydrated bridge share one mounted screen; only the
 * status text node is swapped (no remount, no restarted reveal animation).
 */
export default function RefreshAuthPage(): React.ReactElement {
    return (
        <AppLaunchScreen
            status={
                <Suspense fallback="กำลังตรวจสอบการเข้าสู่ระบบ">
                    <RefreshSessionBridge />
                </Suspense>
            }
        />
    );
}
