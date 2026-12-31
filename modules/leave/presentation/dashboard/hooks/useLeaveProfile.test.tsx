import { renderHook, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiGet } from "@/lib/client/api-client";
import { useLeaveProfile, type UseLeaveProfileOptions } from "./useLeaveProfile";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
);

function profileOf(id: string) {
    return { success: true as const, data: { quotas: [], history: [{ id }], metadata: undefined } };
}

describe("useLeaveProfile between two filters", () => {
    let answerNext: (value: unknown) => void;

    beforeEach(() => {
        vi.mocked(apiGet).mockReset()
            .mockResolvedValueOnce(profileOf("first") as never)
            .mockReturnValueOnce(new Promise((resolve) => { answerNext = resolve; }) as never);
    });

    async function changeFilter() {
        const view = renderHook((props: UseLeaveProfileOptions) => useLeaveProfile(props), {
            wrapper, initialProps: {},
        });
        expect(view.result.current).toMatchObject({ isLoading: true, isRefreshing: false });
        await waitFor(() => expect(view.result.current.history).toEqual([{ id: "first" }]));
        view.rerender({ filters: { status: "PENDING" } });
        expect(view.result.current).toMatchObject({ isLoading: false, isRefreshing: true, history: [{ id: "first" }] });
        return view;
    }

    it("keeps the previous rows until the next ones arrive, so the page is not replaced", async () => {
        const { result } = await changeFilter();

        answerNext(profileOf("second"));

        await waitFor(() => expect(result.current.history).toEqual([{ id: "second" }]));
        expect(result.current.isRefreshing).toBe(false);
    });

    it("does not pass the previous rows off as the result of a filter that failed", async () => {
        const { result } = await changeFilter();

        answerNext({ success: false, error: "failed" });

        await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
        expect(result.current).toMatchObject({ history: [], isLoading: false, isRefreshing: false });
    });

    it("shows nothing once reading is no longer allowed", async () => {
        const { result, rerender } = await changeFilter();

        rerender({ enabled: false });

        expect(result.current).toMatchObject({ history: [], quotas: [], isLoading: false });
    });
});
