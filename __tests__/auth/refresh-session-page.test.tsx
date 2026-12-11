// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
    replace: vi.fn(),
    refresh: vi.fn(),
    search: "",
}));

vi.mock("next/navigation", () => {
    const router = { replace: navigation.replace, refresh: navigation.refresh };
    return {
        useRouter: () => router,
        useSearchParams: () => new URLSearchParams(navigation.search),
    };
});

import RefreshAuthPage from "@/app/auth/refresh/page";
import { API_ROUTES } from "@/lib/ssot/routes";

type Deferred = { resolve: (ok: boolean) => void };

/**
 * refreshHybridSession shares one in-flight request at module level, so a
 * request left pending would leak into the next test; afterEach settles it.
 */
let settlePending: (() => void) | null = null;

/** The real refreshHybridSession runs; only the network is stubbed. */
function mockRefreshResponse(ok: boolean): void {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: ok ? 200 : 401 }));
}

function deferRefresh(): Deferred {
    let resolve: (response: Response) => void = () => undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(
        () => new Promise<Response>((done) => {
            resolve = done;
        }),
    );
    const settle = (ok: boolean): void => {
        settlePending = null;
        resolve(new Response(null, { status: ok ? 200 : 401 }));
    };
    settlePending = () => settle(false);
    return { resolve: settle };
}

describe("RefreshAuthPage", () => {
    beforeEach(() => {
        navigation.search = "";
    });

    afterEach(async () => {
        cleanup();
        settlePending?.();
        await new Promise((done) => setTimeout(done, 0));
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it("shows the launch screen with the checking message while the refresh is pending", () => {
        deferRefresh();
        render(<RefreshAuthPage />);

        expect(screen.getByRole("main")).toHaveAttribute("id", "main");
        expect(screen.getByText("NHFapp")).toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบการเข้าสู่ระบบ");
        expect(globalThis.fetch).toHaveBeenCalledExactlyOnceWith(
            API_ROUTES.auth.refresh,
            expect.objectContaining({ method: "POST", credentials: "include" }),
        );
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
        mockRefreshResponse(false);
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
            mockRefreshResponse(true);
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
