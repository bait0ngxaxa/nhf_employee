import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    fetchOverview: vi.fn(),
    fetchTeam: vi.fn(),
    fetchUser: vi.fn(),
    searchUsers: vi.fn(),
}));
vi.mock("../api", () => api);

import { overviewFixture, teamFixture } from "../test-fixtures";
import { useAuthorizationAdministrationData } from "./useAuthorizationAdministration";

function FreshCache({ children }: { readonly children: ReactNode }): ReactElement {
    return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>;
}

describe("useAuthorizationAdministrationData", () => {
    beforeEach(() => {
        api.fetchOverview.mockResolvedValue(overviewFixture());
        api.fetchTeam.mockResolvedValue(teamFixture);
    });

    it("reports a failed reload and keeps the data on screen", async () => {
        const { result } = renderHook(() => useAuthorizationAdministrationData({
            selectedTeamId: 11,
            selectedUserId: null,
            userSearchQuery: "",
        }), { wrapper: FreshCache });
        await waitFor(() => expect(result.current.team).toEqual(teamFixture));

        await act(async () => { await expect(result.current.refreshTeam()).resolves.toBeUndefined(); });
        api.fetchTeam.mockRejectedValue(new Error("offline"));
        await act(async () => { await expect(result.current.refreshTeam()).rejects.toThrow("offline"); });

        expect(result.current.team).toEqual(teamFixture);
        await act(async () => { await expect(result.current.refreshUser()).resolves.toBeUndefined(); });
        expect(api.fetchUser).not.toHaveBeenCalled();
    });
});
