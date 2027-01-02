import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as NextServerModule from "next/server";
import type * as StockModule from "@/modules/stock";
import { GET as getRequestsRoute, POST as postRequestsRoute } from "@/app/api/stock/requests/route";
import { POST as issueRequestRoute } from "@/app/api/stock/requests/[id]/issue/route";
import { POST as cancelRequestRoute } from "@/app/api/stock/requests/[id]/cancel/route";
import { POST as reviewRequestRoute } from "@/app/api/stock/requests/[id]/review/route";
import { GET as getItemsRoute } from "@/app/api/stock/items/route";
import { GET as getCategoriesRoute } from "@/app/api/stock/categories/route";
import { getApiAuthSession } from "@/lib/auth/server";
import { buildUserContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db/prisma";
import { isAdminRole } from "@/lib/ssot/permissions";
import {
    stockService,
    StockCapabilityDeniedError,
    StockRequestIdempotencyConflictError,
    STOCK_JSON_MUTATION_MAX_BYTES,
    type StockAuthorizationContext,
    type StockCapabilityAuthorization,
    type StockCapability,
} from "@/modules/stock";
import { processOutbox } from "@/lib/services/outbox/processor";
import { WorkforceAuthorizationError } from "@/lib/auth/workforce-transaction";
import {
    AUTHENTICATED_MUTATION_RATE_LIMIT_POLICIES,
    enforcePreAuthIpRateLimit,
    PRE_AUTH_IP_RATE_LIMIT_POLICIES,
    resetMutationRateLimit,
} from "@/lib/security/mutation-rate-limit";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";

const stockAuthorizationMock = vi.hoisted(() => ({
    assert: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
    const actual = await importOriginal<typeof NextServerModule>();
    return {
        ...actual,
        after: vi.fn((callback: () => void | Promise<void>) => {
            void callback();
        }),
    };
});

vi.mock("@/lib/auth/server", () => ({
    getApiAuthSession: vi.fn(),
}));

vi.mock("@/lib/auth/context", () => ({
    buildUserContext: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
    },
}));

vi.mock("@/lib/ssot/permissions", () => ({
    isAdminRole: vi.fn(),
}));

vi.mock("@/modules/stock", async () => {
    const actual = await vi.importActual<typeof StockModule>(
        "@/modules/stock",
    );
    const getRequests = vi.fn();
    const createRequest = vi.fn();
    const issueRequest = vi.fn();
    const cancelRequest = vi.fn();
    const getItems = vi.fn();
    const getCategories = vi.fn();
    return {
        ...actual,
        assertStockCapability: stockAuthorizationMock.assert,
        stockService: {
            ...actual.stockService,
            getRequests,
            createRequest,
            issueRequest,
            cancelRequest,
            getItems,
            getCategories,
        },
        executeIssueStockRequest: async (
            command: Parameters<typeof actual.executeIssueStockRequest>[0],
        ) => {
            const result = await issueRequest(
                command.requestId,
                command.actor,
            );
            return result.request;
        },
        executeCancelStockRequest: (command: Parameters<typeof actual.executeCancelStockRequest>[0]) =>
            cancelRequest(
                command.requestId,
                command.actor,
                command.reason,
            ),
    };
});

vi.mock("@/lib/services/outbox/processor", () => ({
    processOutbox: vi.fn(),
}));

describe("Stock Request Routes", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetMutationRateLimit();
        vi.mocked(processOutbox).mockResolvedValue({
            processed: 0,
            failed: 0,
        } as never);
        vi.mocked(prisma.user.findUnique).mockResolvedValue({
            isActive: true,
            deletedAt: null,
            employee: { id: 10, status: "ACTIVE", deletedAt: null },
        } as never);
        stockAuthorizationMock.assert.mockImplementation(
            async (
                context: StockAuthorizationContext,
                capability: string,
            ): Promise<StockCapabilityAuthorization> => {
                const actor = context.authorizationActor;
                const isAdmin = actor.systemRole === "ADMIN";
                const scopes = isAdmin
                    ? (["ALL"] as const)
                    : capability === "stock.catalog.read"
                        ? (["ALL"] as const)
                        : (["OWN"] as const);
                return {
                    actor,
                    capability: capability as StockCapability,
                    decision: {
                        capability,
                        allowed: true,
                        scopes,
                        grants: [],
                    },
                    scopes,
                    defaultScopes: [],
                    isAdministrative: isAdmin,
                };
            },
        );
    });

    it.each([
        ["missing", undefined],
        ["lying", "10"],
    ] as const)(
        "rejects an actually oversized web mutation with a %s Content-Length",
        async (_label, contentLength) => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);

            const createHeaders = (): Headers => {
                const headers = new Headers({ "Content-Type": "application/json" });
                if (contentLength) headers.set("Content-Length", contentLength);
                return headers;
            };
            const createBody = (): ArrayBuffer =>
                new ArrayBuffer(STOCK_JSON_MUTATION_MAX_BYTES + 1);

            const responses = [
                postRequestsRoute(trustedNextRequest(
                    "http://localhost/api/stock/requests",
                    { method: "POST", headers: createHeaders(), body: createBody() },
                )),
                cancelRequestRoute(
                    trustedNextRequest(
                        "http://localhost/api/stock/requests/71/cancel",
                        { method: "POST", headers: createHeaders(), body: createBody() },
                    ),
                    { params: Promise.resolve({ id: "71" }) },
                ),
                issueRequestRoute(
                    trustedNextRequest(
                        "http://localhost/api/stock/requests/71/issue",
                        { method: "POST", headers: createHeaders(), body: createBody() },
                    ),
                    { params: Promise.resolve({ id: "71" }) },
                ),
                reviewRequestRoute(
                    trustedNextRequest(
                        "http://localhost/api/stock/requests/71/review",
                        { method: "POST", headers: createHeaders(), body: createBody() },
                    ),
                    { params: Promise.resolve({ id: "71" }) },
                ),
            ];

            for (const response of await Promise.all(responses)) {
                expect(response.status).toBe(413);
            }
            expect(stockService.createRequest).not.toHaveBeenCalled();
            expect(stockService.cancelRequest).not.toHaveBeenCalled();
            expect(stockService.issueRequest).not.toHaveBeenCalled();
        },
    );

    describe("GET /api/stock/requests", () => {
        it("should return 401 when unauthorized", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue(null);

            const request = trustedNextRequest(
                "http://localhost/api/stock/requests?scope=all",
            );
            const response = await getRequestsRoute(request);

            expect(response.status).toBe(401);
        });

        it.each([
            ["INACTIVE", null],
            ["SUSPENDED", null],
            ["ACTIVE", new Date("2026-01-01")],
        ] as const)(
            "should reject a %s or soft-deleted employee before browsing stock",
            async (status, deletedAt) => {
                vi.mocked(getApiAuthSession).mockResolvedValue({
                    user: { id: "3", email: "user@test.com", role: "USER" },
                } as never);
                vi.mocked(buildUserContext).mockReturnValue({
                    id: 3,
                    email: "user@test.com",
                    role: "USER",
                    name: "User",
                });
                vi.mocked(isAdminRole).mockReturnValue(false);
                vi.mocked(prisma.user.findUnique).mockResolvedValue({
                    isActive: true,
                    deletedAt: null,
                    employee: { id: 10, status, deletedAt },
                } as never);

                const response = await getRequestsRoute(
                    trustedNextRequest("http://localhost/api/stock/requests"),
                );

                expect(response.status).toBe(403);
                expect(stockService.getRequests).not.toHaveBeenCalled();
            },
        );

        it("should pass admin scope all and search to service", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(prisma.user.findUnique).mockResolvedValue({
                isActive: true,
                deletedAt: null,
                employee: { id: 10, status: "ACTIVE", deletedAt: null },
            } as never);
            vi.mocked(stockService.getRequests).mockResolvedValue({
                requests: [],
                total: 0,
                page: 1,
                limit: 10,
            } as never);

            const request = trustedNextRequest(
                "http://localhost/api/stock/requests?scope=all&search=PRJ-2569&page=1&limit=10",
            );
            const response = await getRequestsRoute(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.total).toBe(0);
            expect(stockService.getRequests).toHaveBeenCalledWith(
                expect.objectContaining({
                    search: "PRJ-2569",
                    page: 1,
                    limit: 10,
                }),
                { userId: 1, scopes: ["ALL"] },
                "all",
            );
        });

        it("allows a normal USER with an explicit read-all grant without administrative identity", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "4", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 4,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            stockAuthorizationMock.assert.mockResolvedValueOnce({
                actor: {
                    userId: 4,
                    employeeId: 10,
                    systemRole: "USER",
                    channel: "DASHBOARD",
                },
                capability: "stock.request.read",
                decision: {
                    capability: "stock.request.read",
                    allowed: true,
                    scopes: ["ALL"],
                    grants: [{
                        capability: "stock.request.read",
                        scope: "ALL",
                        source: { type: "USER", userId: 4 },
                    }],
                },
                scopes: ["ALL"],
                defaultScopes: [],
                isAdministrative: false,
            });
            vi.mocked(stockService.getRequests).mockResolvedValue({
                requests: [],
                total: 0,
                page: 1,
                limit: 10,
            } as never);

            const response = await getRequestsRoute(trustedNextRequest(
                "http://localhost/api/stock/requests?scope=all",
            ));

            expect(response.status).toBe(200);
            expect(stockService.getRequests).toHaveBeenCalledWith(
                expect.any(Object),
                { userId: 4, scopes: ["ALL"] },
                "all",
            );
        });

        it("keeps requested scope separate from the trusted actor and effective scopes", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            vi.mocked(stockService.getRequests).mockResolvedValue({
                requests: [],
                total: 0,
                page: 1,
                limit: 20,
            } as never);

            const response = await getRequestsRoute(trustedNextRequest(
                "http://localhost/api/stock/requests?scope=all&userId=999&employeeId=999&role=ADMIN&systemRole=ADMIN&isAdmin=true&capability=stock.inventory.manage&scopes=ALL&channel=LIFF_SELF_SERVICE",
            ));

            expect(response.status).toBe(200);
            expect(stockAuthorizationMock.assert).toHaveBeenCalledWith(
                {
                    authorizationActor: {
                        userId: 3,
                        employeeId: 10,
                        systemRole: "USER",
                        channel: "DASHBOARD",
                    },
                },
                "stock.request.read",
                { requestedScope: "all" },
            );
            expect(stockService.getRequests).toHaveBeenCalledWith(
                expect.any(Object),
                { userId: 3, scopes: ["OWN"] },
                "all",
            );
        });
    });

    describe("Stock employee workforce access", () => {
        const protectedActions: ReadonlyArray<
            readonly [string, () => Promise<Response>]
        > = [
            [
                "request creation",
                () => postRequestsRoute(trustedNextRequest(
                    "http://localhost/api/stock/requests",
                    {
                        method: "POST",
                        headers: { "Idempotency-Key": "inactive-employee" },
                        body: JSON.stringify({
                            projectCode: "PRJ-2569/01",
                            items: [{ itemId: 10, quantity: 1 }],
                        }),
                    },
                )),
            ],
            [
                "request cancellation",
                () => cancelRequestRoute(
                    trustedNextRequest(
                        "http://localhost/api/stock/requests/55/cancel",
                        { method: "POST" },
                    ),
                    { params: Promise.resolve({ id: "55" }) },
                ),
            ],
            [
                "item browsing",
                () => getItemsRoute(trustedNextRequest(
                    "http://localhost/api/stock/items",
                )),
            ],
            ["category browsing", () => getCategoriesRoute()],
        ];

        it.each(protectedActions)(
            "should reject a suspended employee before %s",
            async (_label, invokeRoute) => {
                vi.mocked(getApiAuthSession).mockResolvedValue({
                    user: { id: "3", email: "user@test.com", role: "USER" },
                } as never);
                vi.mocked(buildUserContext).mockReturnValue({
                    id: 3,
                    email: "user@test.com",
                    role: "USER",
                    name: "User",
                });
                vi.mocked(isAdminRole).mockReturnValue(false);
                vi.mocked(prisma.user.findUnique).mockResolvedValue({
                    isActive: true,
                    deletedAt: null,
                    employee: {
                        id: 10,
                        status: "SUSPENDED",
                        deletedAt: null,
                    },
                } as never);

                const response = await invokeRoute();

                expect(response.status).toBe(403);
                expect(stockService.createRequest).not.toHaveBeenCalled();
                expect(stockService.cancelRequest).not.toHaveBeenCalled();
                expect(stockService.getItems).not.toHaveBeenCalled();
                expect(stockService.getCategories).not.toHaveBeenCalled();
            },
        );
    });

    describe("POST /api/stock/requests", () => {
        it("should rate limit before parsing or authentication", async () => {
            const headers = { "cf-connecting-ip": "203.0.113.20" };
            const policy =
                PRE_AUTH_IP_RATE_LIMIT_POLICIES["stock-request-create"];
            const prefillRequest = trustedNextRequest(
                "http://localhost/api/stock/requests",
                { method: "POST", headers },
            );

            for (let index = 0; index < policy.maxRequests; index += 1) {
                enforcePreAuthIpRateLimit(
                    prefillRequest,
                    "stock-request-create",
                );
            }

            const response = await postRequestsRoute(
                trustedNextRequest("http://localhost/api/stock/requests", {
                    method: "POST",
                    headers,
                    body: "{invalid-json",
                }),
            );

            expect(response.status).toBe(429);
            expect(response.headers.get("Retry-After")).toBe("900");
            expect(getApiAuthSession).not.toHaveBeenCalled();
            expect(stockService.createRequest).not.toHaveBeenCalled();
        });

        it("should reject invalid request payload", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });

            const request = trustedNextRequest("http://localhost/api/stock/requests", {
                method: "POST",
                body: JSON.stringify({ items: [] }),
            });
            const response = await postRequestsRoute(request);

            expect(response.status).toBe(400);
            expect(stockService.createRequest).not.toHaveBeenCalled();
        });

        it("should create request and only wake the outbox processor", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", name: "User", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(stockService.createRequest).mockResolvedValue({
                request: {
                    id: 7001,
                    projectCode: "PRJ-2569/01",
                },
                replayed: false,
            } as never);

            const request = trustedNextRequest("http://localhost/api/stock/requests", {
                method: "POST",
                headers: {
                    "Idempotency-Key": "stock-request-7001",
                    "X-Request-Id": "req-stock-7001",
                    "X-Correlation-Id": "corr-stock-7001",
                    "X-User-Id": "999",
                    "X-Employee-Id": "999",
                    "X-System-Role": "ADMIN",
                    "X-Authorization-Channel": "LIFF_SELF_SERVICE",
                    "X-Capability": "stock.request.process",
                },
                body: JSON.stringify({
                    projectCode: "prj-2569/01",
                    items: [{ itemId: 10, quantity: 1 }],
                    requestedBy: 999,
                    userId: 999,
                    employeeId: 999,
                    role: "ADMIN",
                    systemRole: "ADMIN",
                    isAdmin: true,
                    channel: "LIFF_SELF_SERVICE",
                    capability: "stock.request.process",
                    scopes: ["ALL"],
                }),
            });
            const response = await postRequestsRoute(request);

            expect(response.status).toBe(201);
            expect(stockAuthorizationMock.assert).toHaveBeenCalledWith(
                {
                    authorizationActor: {
                        userId: 3,
                        employeeId: 10,
                        systemRole: "USER",
                        channel: "DASHBOARD",
                    },
                },
                "stock.request.create",
                { requestedScope: "mine" },
            );
            expect(stockService.createRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    projectCode: "PRJ-2569/01",
                }),
                expect.objectContaining({
                    id: 3,
                    email: "user@test.com",
                    name: "User",
                    requestId: "req-stock-7001",
                    correlationId: "corr-stock-7001",
                    authorization: {
                        authorizationActor: {
                            userId: 3,
                            employeeId: 10,
                            systemRole: "USER",
                            channel: "DASHBOARD",
                        },
                    },
                }),
                { idempotencyKey: "stock-request-7001" },
            );
            expect(processOutbox).toHaveBeenCalledTimes(1);
        });

        it("should return 403 when workforce becomes inactive inside transaction", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", name: "User", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(stockService.createRequest).mockRejectedValue(
                new WorkforceAuthorizationError(),
            );

            const response = await postRequestsRoute(
                trustedNextRequest("http://localhost/api/stock/requests", {
                    method: "POST",
                    headers: { "Idempotency-Key": "stock-request-7001" },
                    body: JSON.stringify({
                        projectCode: "PRJ-2569/01",
                        items: [{ itemId: 10, quantity: 1 }],
                    }),
                }),
            );

            expect(response.status).toBe(403);
            expect(processOutbox).not.toHaveBeenCalled();
        });

        it("should require an Idempotency-Key for a valid payload", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });

            const request = trustedNextRequest("http://localhost/api/stock/requests", {
                method: "POST",
                body: JSON.stringify({
                    projectCode: "PRJ-2569/01",
                    items: [{ itemId: 10, quantity: 1 }],
                }),
            });
            const response = await postRequestsRoute(request);

            expect(response.status).toBe(400);
            expect(stockService.createRequest).not.toHaveBeenCalled();
        });

        it("should return the original request without waking the outbox on replay", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(stockService.createRequest).mockResolvedValue({
                request: {
                    id: 7001,
                    projectCode: "PRJ-2569/01",
                    idempotencyKey: "stock-request-7001",
                    requestHash: "payload-hash",
                },
                replayed: true,
            } as never);

            const response = await postRequestsRoute(
                trustedNextRequest("http://localhost/api/stock/requests", {
                    method: "POST",
                    headers: { "Idempotency-Key": "stock-request-7001" },
                    body: JSON.stringify({
                        projectCode: "PRJ-2569/01",
                        items: [{ itemId: 10, quantity: 1 }],
                    }),
                }),
            );

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({
                request: { id: 7001, projectCode: "PRJ-2569/01" },
            });
            expect(processOutbox).not.toHaveBeenCalled();
        });

        it.each([
            "ไม่พบรายการย่อยที่พร้อมใช้งาน",
            "รายการย่อยไม่ตรงกับวัสดุที่เลือก",
        ])("should refuse an unavailable item with 400: %s", async (message) => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(stockService.createRequest).mockRejectedValue(new Error(message));

            const response = await postRequestsRoute(
                trustedNextRequest("http://localhost/api/stock/requests", {
                    method: "POST",
                    headers: { "Idempotency-Key": "stock-request-7001" },
                    body: JSON.stringify({
                        projectCode: "PRJ-2569/01",
                        items: [{ itemId: 10, variantId: 101, quantity: 1 }],
                    }),
                }),
            );

            expect(response.status).toBe(400);
            expect(await response.json()).toMatchObject({ error: message });
            expect(processOutbox).not.toHaveBeenCalled();
        });

        it("should return 409 when a key is reused with a different payload", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "3", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 3,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(stockService.createRequest).mockRejectedValue(
                new StockRequestIdempotencyConflictError(),
            );

            const response = await postRequestsRoute(
                trustedNextRequest("http://localhost/api/stock/requests", {
                    method: "POST",
                    headers: { "Idempotency-Key": "stock-request-7001" },
                    body: JSON.stringify({
                        projectCode: "DIFFERENT",
                        items: [{ itemId: 10, quantity: 1 }],
                    }),
                }),
            );

            expect(response.status).toBe(409);
            expect(processOutbox).not.toHaveBeenCalled();
        });
    });

    describe("POST /api/stock/requests/[id]/issue", () => {
        it("should block non-admin user", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "4", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 4,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            stockAuthorizationMock.assert.mockRejectedValueOnce(
                new StockCapabilityDeniedError(
                    "stock.request.process",
                    "NO_APPLICABLE_GRANT",
                ),
            );

            const request = trustedNextRequest(
                "http://localhost/api/stock/requests/77/issue",
                {
                    method: "POST",
                    body: JSON.stringify({}),
                },
            );
            const response = await issueRequestRoute(request, {
                params: Promise.resolve({ id: "77" }),
            });

            expect(response.status).toBe(403);
            expect(stockService.issueRequest).not.toHaveBeenCalled();
        });

        it("should issue request and only wake the outbox processor", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.issueRequest).mockResolvedValue({
                request: { id: 77, requestedBy: 3 },
                lowStockAlerts: [
                    {
                        itemId: 10,
                        name: "ปากกา",
                        sku: "PEN-001",
                        quantity: 3,
                        minStock: 5,
                        unit: "ด้าม",
                    },
                ],
            } as never);

            const request = trustedNextRequest(
                "http://localhost/api/stock/requests/77/issue",
                {
                    method: "POST",
                    body: JSON.stringify({}),
                },
            );
            const response = await issueRequestRoute(request, {
                params: Promise.resolve({ id: "77" }),
            });

            expect(response.status).toBe(200);
            expect(stockService.issueRequest).toHaveBeenCalledWith(77, expect.objectContaining({
                id: 1,
                email: "admin@test.com",
                name: "Admin",
                requestId: expect.any(String),
                correlationId: expect.any(String),
            }));
            expect(processOutbox).toHaveBeenCalledTimes(1);
        });

        it("allows a normal USER with an explicit process grant without ADMIN promotion", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "4", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 4,
                email: "user@test.com",
                role: "USER",
                name: "User",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            stockAuthorizationMock.assert.mockResolvedValueOnce({
                actor: {
                    userId: 4,
                    employeeId: 10,
                    systemRole: "USER",
                    channel: "DASHBOARD",
                },
                capability: "stock.request.process",
                decision: {
                    capability: "stock.request.process",
                    allowed: true,
                    scopes: ["ALL"],
                    grants: [{
                        capability: "stock.request.process",
                        scope: "ALL",
                        source: { type: "USER", userId: 4 },
                    }],
                },
                scopes: ["ALL"],
                defaultScopes: [],
                isAdministrative: false,
            });
            vi.mocked(stockService.issueRequest).mockResolvedValue({
                request: { id: 77, requestedBy: 3 },
                lowStockAlerts: [],
            } as never);

            const response = await issueRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/issue",
                    {
                        method: "POST",
                        headers: {
                            "content-type": "application/json",
                            "x-user-id": "999",
                            "x-employee-id": "999",
                            "x-system-role": "ADMIN",
                            "x-authorization-channel": "LIFF_SELF_SERVICE",
                            "x-capability": "stock.inventory.manage",
                            "x-scope": "ALL",
                        },
                        body: JSON.stringify({
                            userId: 999,
                            employeeId: 999,
                            role: "ADMIN",
                            systemRole: "ADMIN",
                            isAdmin: true,
                            channel: "LIFF_SELF_SERVICE",
                            capability: "stock.inventory.manage",
                            scopes: ["ALL"],
                        }),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(200);
            expect(stockAuthorizationMock.assert).toHaveBeenCalledWith(
                {
                    authorizationActor: {
                        userId: 4,
                        employeeId: 10,
                        systemRole: "USER",
                        channel: "DASHBOARD",
                    },
                },
                "stock.request.process",
                { requestedScope: "all" },
            );
            expect(stockService.issueRequest).toHaveBeenCalledWith(
                77,
                expect.objectContaining({
                    id: 4,
                    authorization: {
                        authorizationActor: expect.objectContaining({
                            userId: 4,
                            employeeId: 10,
                            systemRole: "USER",
                            channel: "DASHBOARD",
                        }),
                    },
                }),
            );
        });

        it("should map transaction workforce revocation to 403", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(prisma.user.findUnique).mockResolvedValue({
                isActive: true,
                deletedAt: null,
                employee: { id: 10, status: "ACTIVE", deletedAt: null },
            } as never);
            vi.mocked(stockService.issueRequest).mockRejectedValue(
                new WorkforceAuthorizationError(),
            );

            const response = await issueRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/issue",
                    {
                        method: "POST",
                        body: JSON.stringify({}),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(403);
        });

        it("should return a conflict when a pending request lacks a variant snapshot", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.issueRequest).mockRejectedValue(
                new Error(
                    "คำขอรอจ่ายมีรายการย่อยที่ยังไม่ได้ระบุ กรุณาสร้างคำขอใหม่",
                ),
            );

            const response = await issueRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/issue",
                    {
                        method: "POST",
                        body: JSON.stringify({}),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(409);
            expect(await response.json()).toEqual({
                error: "คำขอรอจ่ายมีรายการย่อยที่ยังไม่ได้ระบุ กรุณาสร้างคำขอใหม่",
            });
            expect(processOutbox).not.toHaveBeenCalled();
        });
    });

    describe("POST /api/stock/requests/[id]/review", () => {
        it("should delegate issue actions and wake the low-stock outbox processor", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.issueRequest).mockResolvedValue({
                request: { id: 77, requestedBy: 3 },
                lowStockAlerts: [{
                    itemId: 10,
                    name: "ปากกา",
                    sku: "PEN-001",
                    quantity: 3,
                    minStock: 5,
                    unit: "ด้าม",
                }],
            } as never);

            const response = await reviewRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/review",
                    {
                        method: "POST",
                        body: JSON.stringify({ action: "issue" }),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(200);
            expect(stockService.issueRequest).toHaveBeenCalledWith(77, expect.objectContaining({
                id: 1,
                email: "admin@test.com",
                name: "Admin",
                requestId: expect.any(String),
                correlationId: expect.any(String),
            }));
            expect(processOutbox).toHaveBeenCalledTimes(1);
        });

        it("should map transaction workforce revocation to 403 for review actions", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.issueRequest).mockRejectedValue(
                new WorkforceAuthorizationError(),
            );

            const response = await reviewRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/review",
                    {
                        method: "POST",
                        body: JSON.stringify({ action: "issue" }),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(403);
        });

        it("should delegate cancel actions with admin authorization", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.cancelRequest).mockResolvedValue({
                id: 77,
                requestedBy: 3,
            } as never);

            const response = await reviewRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/review",
                    {
                        method: "POST",
                        body: JSON.stringify({
                            action: "reject",
                            rejectReason: "ไม่อนุมัติ",
                        }),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(200);
            expect(stockService.cancelRequest).toHaveBeenCalledWith(
                77,
                expect.objectContaining({
                    id: 1,
                    email: "admin@test.com",
                    name: "Admin",
                    requestId: expect.any(String),
                    correlationId: expect.any(String),
                }),
                "ไม่อนุมัติ",
            );
            expect(processOutbox).not.toHaveBeenCalled();
        });

        it("should apply the cancel quota to reject compatibility actions", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);
            vi.mocked(stockService.cancelRequest).mockResolvedValue({
                id: 77,
                requestedBy: 3,
            } as never);

            const policy =
                AUTHENTICATED_MUTATION_RATE_LIMIT_POLICIES[
                    "stock-request-cancel"
                ];
            const invokeReject = (): Promise<Response> =>
                reviewRequestRoute(
                    trustedNextRequest(
                        "http://localhost/api/stock/requests/77/review",
                        {
                            method: "POST",
                            body: JSON.stringify({
                                action: "reject",
                                rejectReason: "ไม่อนุมัติ",
                            }),
                        },
                    ),
                    { params: Promise.resolve({ id: "77" }) },
                );

            for (let index = 0; index < policy.maxRequests; index += 1) {
                const response = await invokeReject();
                expect(response.status).toBe(200);
            }

            const limitedResponse = await invokeReject();

            expect(limitedResponse.status).toBe(429);
            expect(limitedResponse.headers.get("X-RateLimit-Limit")).toBe(
                String(policy.maxRequests),
            );
            expect(stockService.cancelRequest).toHaveBeenCalledTimes(
                policy.maxRequests,
            );
        });

        it("should apply the cancel IP quota to reject compatibility actions", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "1", email: "admin@test.com", role: "ADMIN" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 1,
                email: "admin@test.com",
                role: "ADMIN",
                name: "Admin",
            });
            vi.mocked(isAdminRole).mockReturnValue(true);

            const headers = { "cf-connecting-ip": "203.0.113.21" };
            const policy =
                PRE_AUTH_IP_RATE_LIMIT_POLICIES["stock-request-cancel"];
            const prefillRequest = trustedNextRequest(
                "http://localhost/api/stock/requests/77/review",
                { method: "POST", headers },
            );
            for (let index = 0; index < policy.maxRequests; index += 1) {
                enforcePreAuthIpRateLimit(
                    prefillRequest,
                    "stock-request-cancel",
                );
            }

            const response = await reviewRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/77/review",
                    {
                        method: "POST",
                        headers,
                        body: JSON.stringify({
                            action: "reject",
                            rejectReason: "ไม่อนุมัติ",
                        }),
                    },
                ),
                { params: Promise.resolve({ id: "77" }) },
            );

            expect(response.status).toBe(429);
            expect(response.headers.get("X-RateLimit-Limit")).toBe(
                String(policy.maxRequests),
            );
            expect(stockService.cancelRequest).not.toHaveBeenCalled();
        });
    });

    describe("POST /api/stock/requests/[id]/cancel", () => {
        it("should cancel request and notify admins when cancelled by non-admin", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "5", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 5,
                email: "user@test.com",
                role: "USER",
                name: "Somchai",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            vi.mocked(stockService.cancelRequest).mockResolvedValue({
                id: 55,
                requestedBy: 3,
            } as never);

            const request = trustedNextRequest(
                "http://localhost/api/stock/requests/55/cancel",
                {
                    method: "POST",
                    body: JSON.stringify({ cancelReason: "ทดสอบยกเลิก" }),
                },
            );
            const response = await cancelRequestRoute(request, {
                params: Promise.resolve({ id: "55" }),
            });

            expect(response.status).toBe(200);
            expect(stockService.cancelRequest).toHaveBeenCalledWith(
                55,
                expect.objectContaining({
                    id: 5,
                    email: "user@test.com",
                    name: "Somchai",
                    requestId: expect.any(String),
                    correlationId: expect.any(String),
                }),
                "ทดสอบยกเลิก",
            );
        });

        it("should return 403 when workforce becomes inactive inside transaction", async () => {
            vi.mocked(getApiAuthSession).mockResolvedValue({
                user: { id: "5", email: "user@test.com", role: "USER" },
            } as never);
            vi.mocked(buildUserContext).mockReturnValue({
                id: 5,
                email: "user@test.com",
                role: "USER",
                name: "Somchai",
            });
            vi.mocked(isAdminRole).mockReturnValue(false);
            vi.mocked(stockService.cancelRequest).mockRejectedValue(
                new WorkforceAuthorizationError(),
            );

            const response = await cancelRequestRoute(
                trustedNextRequest(
                    "http://localhost/api/stock/requests/55/cancel",
                    {
                        method: "POST",
                        body: JSON.stringify({ cancelReason: "ทดสอบยกเลิก" }),
                    },
                ),
                { params: Promise.resolve({ id: "55" }) },
            );

            expect(response.status).toBe(403);
        });
    });
});
