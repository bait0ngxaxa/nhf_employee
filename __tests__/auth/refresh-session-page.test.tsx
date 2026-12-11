// @vitest-environment jsdom

import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
    replace: vi.fn(),
    refresh: vi.fn(),
    search: "",
}));

const transport = vi.hoisted(() => ({
    refreshHybridSession: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("next/navigation", () => {
    const router = { replace: navigation.replace, refresh: navigation.refresh };
    return {
        useRouter: () => router,
        useSearchParams: () => new URLSearchParams(navigation.search),
    };
});

vi.mock("@/modules/auth/presentation/browser-transport", () => transport);

import RefreshAuthPage from "@/app/auth/refresh/page";

type Deferred = { resolve: (value: boolean) => void };

function deferRefresh(): Deferred {
    let resolve: (value: boolean) => void = () => undefined;
    transport.refreshHybridSession.mockImplementation(
        () => new Promise<boolean>((done) => {
            resolve = done;
        }),
    );
    return { resolve: (value) => resolve(value) };
}

describe("RefreshAuthPage", () => {
    beforeEach(() => {
        navigation.search = "";
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("shows the launch screen with the checking message while the refresh is pending", () => {
        deferRefresh();
        render(<RefreshAuthPage />);

        expect(screen.getByRole("main")).toHaveAttribute("id", "main");
        expect(screen.getByText("NHFapp")).toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบการเข้าสู่ระบบ");
        expect(transport.refreshHybridSession).toHaveBeenCalledTimes(1);
    });

    it("signs in on success: replaces to next, then refreshes, without remounting the screen", async () => {
        navigation.search = "next=%2Fdashboard%2Fleave%3Ftab%3Dhistory";
        const refresh = deferRefresh();
        render(<RefreshAuthPage />);
        const mainBefore = screen.getByRole("main");
        const statusBefore = screen.getByRole("status");

        await act(async () => {
            refresh.resolve(true);
        });

        expect(screen.getByRole("status")).toHaveTextContent("กำลังเข้าสู่ระบบ");
        expect(screen.getByRole("main")).toBe(mainBefore);
        expect(screen.getByRole("status")).toBe(statusBefore);
        expect(navigation.replace).toHaveBeenCalledExactlyOnceWith("/dashboard/leave?tab=history");
        expect(navigation.refresh).toHaveBeenCalledTimes(1);
        expect(navigation.replace.mock.invocationCallOrder[0]).toBeLessThan(
            navigation.refresh.mock.invocationCallOrder[0],
        );
    });

    it("asks the user to sign in again and goes to login on failure", async () => {
        transport.refreshHybridSession.mockResolvedValue(false);
        render(<RefreshAuthPage />);

        await waitFor(() => {
            expect(screen.getByRole("status")).toHaveTextContent("กรุณาเข้าสู่ระบบใหม่");
        });
        expect(navigation.replace).toHaveBeenCalledExactlyOnceWith("/login");
        expect(navigation.refresh).not.toHaveBeenCalled();
    });

    it.each(["//evil.com", "https://evil.com/dashboard", "/redirect?to=https://evil.com"])(
        "falls back to the dashboard for the unsafe next %s",
        async (next) => {
            navigation.search = new URLSearchParams({ next }).toString();
            transport.refreshHybridSession.mockResolvedValue(true);
            render(<RefreshAuthPage />);

            await waitFor(() => {
                expect(navigation.replace).toHaveBeenCalledExactlyOnceWith("/dashboard");
            });
        },
    );

    it("does nothing when unmounted before the refresh resolves", async () => {
        const refresh = deferRefresh();
        const { unmount } = render(<RefreshAuthPage />);
        unmount();

        await act(async () => {
            refresh.resolve(true);
        });

        expect(navigation.replace).not.toHaveBeenCalled();
        expect(navigation.refresh).not.toHaveBeenCalled();
    });
});
