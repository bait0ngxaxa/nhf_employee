import { act, renderHook } from "@testing-library/react";
import { SWRConfig, type Cache } from "swr";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { swrConfig } from "@/lib/client/swr";
import type { LeaveHistoryFilters } from "../../../application/queries/history-filters";
import { useLeaveAdminRecovery } from "./useLeaveAdminRecovery";
import { useLeaveApprovals } from "./useLeaveApprovals";
import { useLeaveProfile } from "./useLeaveProfile";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

interface ShownList {
    rows: { id: string }[];
    isLoading: boolean;
}

interface ListProps {
    filters?: LeaveHistoryFilters;
}

const FIRST_PAGES = { pendingPage: 1, notTakenPage: 1, historyPage: 1, cancellationPage: 1 };

function useApprovalRows({ filters }: ListProps): ShownList {
    const { pending, isLoading } = useLeaveApprovals({ ...FIRST_PAGES, historyFilters: filters });
    return { rows: pending, isLoading };
}

function useProfileRows({ filters }: ListProps): ShownList {
    const { history, isLoading } = useLeaveProfile({ filters });
    return { rows: history, isLoading };
}

function useRecoveryRows(): ShownList {
    const { notTakenPending, isLoading } = useLeaveAdminRecovery({ notTakenPage: 1, cancellationPage: 1 });
    return { rows: notTakenPending, isLoading };
}

describe("leave lists that are shown again", () => {
    let serverRow: string;
    let wrapper: (props: { children: ReactNode }) => ReactElement;

    beforeEach(() => {
        vi.useFakeTimers();
        serverRow = "old";
        vi.mocked(apiGet).mockReset().mockImplementation(async () => {
            const rows = [{ id: serverRow }];
            return {
                success: true,
                data: { quotas: [], history: rows, pending: rows, notTakenPending: rows, cancellationPending: rows },
            } as never;
        });
        // One cache for the whole test: it outlives the component, as in the app.
        const cache: Cache = new Map();
        const provider = (): Cache => cache;
        wrapper = ({ children }) => (
            <SWRConfig value={{ ...swrConfig, provider }}>{children}</SWRConfig>
        );
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /** Lets the answer arrive and the deduplication interval of the app pass. */
    async function settle(): Promise<void> {
        await act(async () => vi.advanceTimersByTimeAsync(Number(swrConfig.dedupingInterval) + 100));
    }

    it.each([
        ["approvals", useApprovalRows],
        ["profile", useProfileRows],
        ["admin recovery", useRecoveryRows],
    ])("shows the cached %s at once and then the current rows after mounting again", async (_name, useRows) => {
        const first = renderHook(useRows, { wrapper, initialProps: {} });
        expect(first.result.current).toEqual({ rows: [], isLoading: true });
        await settle();
        expect(first.result.current).toEqual({ rows: [{ id: "old" }], isLoading: false });
        first.unmount();
        serverRow = "new";

        const states: ShownList[] = [];
        const { result } = renderHook((props: ListProps) => {
            const shown = useRows(props);
            states.push(shown);
            return shown;
        }, { wrapper, initialProps: {} });

        expect(result.current).toEqual({ rows: [{ id: "old" }], isLoading: false });
        await settle();
        expect(result.current).toEqual({ rows: [{ id: "new" }], isLoading: false });
        expect(states.some((state) => state.isLoading)).toBe(false);
        expect(apiGet).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["approvals", useApprovalRows],
        ["profile", useProfileRows],
    ])("refreshes the %s of an earlier filter when it is chosen again", async (_name, useRows) => {
        const { result, rerender } = renderHook(useRows, { wrapper, initialProps: {} });
        await settle();
        rerender({ filters: { leaveType: "SICK" } });
        await settle();
        serverRow = "new";

        rerender({});

        expect(result.current).toEqual({ rows: [{ id: "old" }], isLoading: false });
        await settle();
        expect(result.current).toEqual({ rows: [{ id: "new" }], isLoading: false });
        expect(apiGet).toHaveBeenCalledTimes(3);
    });
});
