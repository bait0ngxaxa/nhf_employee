import { useCallback, useState } from "react";
import { toast } from "sonner";

import { REFRESH_FAILED_AFTER_SAVE, getMutationErrorCopy } from "../display";

export interface RefreshingMutation {
    readonly pendingKey: string | null;
    /** Rejects with the mutation error, so an open dialog can show it. */
    readonly run: (key: string, operation: () => Promise<unknown>, successMessage: string) => Promise<void>;
    /** For controls without a dialog: the error is shown as a toast. */
    readonly runInline: (key: string, operation: () => Promise<unknown>, successMessage: string) => Promise<void>;
}

/** Runs one administration command and reloads the data whether it worked or not. */
export function useRefreshingMutation(refresh: () => Promise<void>): RefreshingMutation {
    const [pendingKey, setPendingKey] = useState<string | null>(null);

    const run = useCallback(async (
        key: string,
        operation: () => Promise<unknown>,
        successMessage: string,
    ): Promise<void> => {
        const refreshed = (): Promise<boolean> => refresh().then(() => true, () => false);
        setPendingKey(key);
        try {
            try {
                await operation();
            } catch (operationError) {
                await refreshed();
                throw operationError;
            }
            const upToDate = await refreshed();
            toast.success(successMessage, upToDate ? undefined : { description: REFRESH_FAILED_AFTER_SAVE });
        } finally {
            setPendingKey(null);
        }
    }, [refresh]);

    const runInline = useCallback(async (
        key: string,
        operation: () => Promise<unknown>,
        successMessage: string,
    ): Promise<void> => {
        try {
            await run(key, operation, successMessage);
        } catch (error) {
            const copy = getMutationErrorCopy(error);
            toast.error(copy.title, { description: copy.description });
        }
    }, [run]);

    return { pendingKey, run, runInline };
}
