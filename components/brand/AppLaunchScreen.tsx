import type { ReactElement, ReactNode } from "react";
import { AppLogo } from "@/components/brand/AppLogo";
import { cn } from "@/lib/ui/utils";

type AppLaunchScreenProps = {
    /** Visible status text; omitted → no visible text. May hold a Suspense boundary so the screen stays mounted while only the text changes. */
    status?: ReactNode;
    /** Screen-reader-only status, used when `status` is omitted. */
    srStatus?: string;
    /** Fade the progress bar and status in 300ms after mount, so a fast load shows only the logo. */
    revealDelay?: boolean;
};

function renderStatus(status: ReactNode, srStatus: string | undefined): ReactNode {
    if (status !== undefined && status !== null) {
        return status;
    }
    if (srStatus) {
        return <span className="sr-only">{srStatus}</span>;
    }
    return null;
}

export function AppLaunchScreen({
    status,
    srStatus,
    revealDelay = true,
}: AppLaunchScreenProps): ReactElement {
    return (
        <main
            id="main"
            className="app-shell-background flex min-h-svh items-center justify-center p-6"
        >
            <div className="flex flex-col items-center gap-5">
                <AppLogo variant="launch" priority />
                <p className="text-xl/7 font-bold tracking-tight text-content-heading sm:text-[22px]/7">
                    NHFapp
                </p>
                <div className="h-[52px]">
                    <div
                        className={cn(
                            "flex flex-col items-center gap-3.5",
                            revealDelay && "launch-reveal",
                        )}
                    >
                        <div
                            aria-hidden="true"
                            data-launch-progress-track=""
                            className="h-[3px] w-42 overflow-hidden rounded-full bg-border-subtle"
                        >
                            <div className="launch-progress-bar h-full w-2/5 rounded-full bg-linear-to-r from-brand-start to-brand-end" />
                        </div>
                        <div
                            role="status"
                            aria-live="polite"
                            className="text-sm/5 font-medium text-content-secondary"
                        >
                            {renderStatus(status, srStatus)}
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}
