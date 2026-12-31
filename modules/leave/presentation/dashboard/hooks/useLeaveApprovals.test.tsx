import { renderHook, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { useLeaveApprovals, type UseLeaveApprovalsOptions } from "./useLeaveApprovals";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn() }));

const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
);

const FIRST_PAGES: UseLeaveApprovalsOptions = { pendingPage: 1, notTakenPage: 1, historyPage: 1, cancellationPage: 1 };
const EMPTY = { pending: [], notTakenPending: [], history: [], cancellationPending: [], metadata: undefined };

function approvalsOf(id: string) {
    const items = [{ id }];
    return {
        success: true as const,
        data: { pending: items, notTakenPending: items, history: items, cancellationPending: items, metadata: undefined },
    };
}

describe("useLeaveApprovals between two requests", () => {
    let answerNext: (value: unknown) => void;

    beforeEach(() => {
        vi.mocked(apiGet).mockReset()
            .mockResolvedValueOnce(approvalsOf("first") as never)
            .mockReturnValueOnce(new Promise((resolve) => { answerNext = resolve; }) as never);
    });

    async function change(next: Partial<UseLeaveApprovalsOptions>) {
        const view = renderHook((props: UseLeaveApprovalsOptions) => useLeaveApprovals(props), {
            wrapper, initialProps: FIRST_PAGES,
        });
        expect(view.result.current).toMatchObject({ isLoading: true, isRefreshing: false });
        await waitFor(() => expect(view.result.current.history).toEqual([{ id: "first" }]));
        view.rerender({ ...FIRST_PAGES, ...next });
        expect(view.result.current).toMatchObject({
            ...approvalsOf("first").data, isLoading: false, isRefreshing: true,
        });
        return view;
    }

    it.each<[string, Partial<UseLeaveApprovalsOptions>]>([
        ["a history filter", { historyFilters: { leaveType: "SICK" } }],
        ["a page of a waiting group", { pendingPage: 2 }],
    ])("keeps the previous answer until the next one arrives after %s", async (_case, next) => {
        const { result } = await change(next);

        answerNext(approvalsOf("second"));

        await waitFor(() => expect(result.current).toMatchObject(approvalsOf("second").data));
        expect(result.current.isRefreshing).toBe(false);
    });

    it("does not pass the previous rows off as the result of a request that failed", async () => {
        const { result } = await change({ historyFilters: { leaveType: "SICK" } });

        answerNext({ success: false, error: "failed" });

        await waitFor(() => expect(result.current.isError).toBeInstanceOf(Error));
        expect(result.current).toMatchObject({ history: [], isLoading: false, isRefreshing: false, isFailed: false });
        expect(result.current.failedGroups).toEqual({
            pending: false, notTakenPending: false, cancellationPending: false, history: true,
        });
        // The filter does not touch the waiting groups.
        expect(result.current.pending).toEqual([{ id: "first" }]);
    });

    it("fails only the waiting group whose page was asked for", async () => {
        const { result } = await change({ cancellationPage: 2 });

        answerNext({ success: false, error: "failed" });

        await waitFor(() => expect(result.current.failedGroups.cancellationPending).toBe(true));
        expect(result.current).toMatchObject({
            cancellationPending: [], pending: [{ id: "first" }], notTakenPending: [{ id: "first" }], history: [{ id: "first" }],
        });
    });

    it("shows nothing once reading is no longer allowed", async () => {
        const { result, rerender } = await change({ historyFilters: { leaveType: "SICK" } });

        rerender({ ...FIRST_PAGES, enabled: false });

        expect(result.current).toMatchObject({ ...EMPTY, isLoading: false, isRefreshing: false });
    });
});
