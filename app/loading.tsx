import type { ReactElement } from "react";

import { AppLaunchScreen } from "@/components/brand/AppLaunchScreen";

/**
 * Serves every route without its own loading.tsx, so it cannot say what is
 * loading: no visible text. No reveal delay, because it often follows the
 * session refresh screen and the progress bar must not vanish at that hand-off.
 */
export default function Loading(): ReactElement {
    return <AppLaunchScreen srStatus="กำลังโหลด" revealDelay={false} />;
}
