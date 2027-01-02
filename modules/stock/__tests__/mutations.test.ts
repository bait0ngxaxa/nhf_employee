import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import { mockDeep, mockReset } from "vitest-mock-extended";
import { prisma } from "@/lib/db/prisma";
import { authorization } from "@/modules/authorization";
import {
    buildStockAuthorizationContext,
    stockService,
    type StockAuthorizedCommandActor,
} from "@/modules/stock";
import { formatAuditLogDisplay } from "@/modules/audit/client";

vi.mock("@/lib/db/prisma", () => ({
    prisma: mockDeep<PrismaClient>(),
}));

const notificationMocks = vi.hoisted(() => ({
    createForUser: vi.fn(),
    createForUserOnce: vi.fn(),
    createForUsers: vi.fn(),
}));

vi.mock("@/modules/notification", () => notificationMocks);

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const testActorRoles = new Map<number, "ADMIN" | "USER">();

function asNever<T>(value: T): never {
    return value as unknown as never;
}

function commandActor(
    id: number,
    role: "ADMIN" | "USER" = "ADMIN",
): StockAuthorizedCommandActor {
    testActorRoles.set(id, role);
    return {
        id,
        email: "user-" + id + "@example.com",
        name: "ผู้ใช้ " + id,
        ipAddress: "192.0.2." + id,
        userAgent: "stock-service-test",
        requestId: `req-${id}`,
        correlationId: `corr-${id}`,
        authorization: buildStockAuthorizationContext(
            { id, role },
            100,
            "DASHBOARD",
        ),
    };
}

function requestOptions(): { idempotencyKey: string } {
    return { idempotencyKey: "stock-request-test-key" };
}

function requestResultSnapshotFields(
    projectCode = "PRJ-TEST",
    id = 99,
): {
    id: number;
    projectCode: string;
    requestedBy: number;
    requester: { id: number; name: string; email: string };
} {
    return {
        id,
        requestedBy: 3,
        projectCode,
        requester: {
            id: 3,
            name: "ผู้ใช้ 3",
            email: "user-3@example.com",
        },
    };
}

function requestItemSnapshot(
    name: string,
    unit: string,
    attributes: Array<{ name: string; value: string }> = [],
): {
    item: { name: string; unit: string };
    variant: {
        unit: string;
        attributeValues: Array<{
            attributeValue: {
                value: string;
                attribute: { name: string };
            };
        }>;
    };
} {
    return {
        item: { name, unit },
        variant: {
            unit,
            attributeValues: attributes.map((attribute) => ({
                attributeValue: {
                    value: attribute.value,
                    attribute: { name: attribute.name },
                },
            })),
        },
    };
}

function expectNoParentInventoryUpdate(): void {
    for (const [args] of prismaMock.stockItem.update.mock.calls) {
        expect(args.data).not.toHaveProperty("quantity");
        expect(args.data).not.toHaveProperty("minStock");
    }
}

describe("Stock Service Mutations", () => {
    beforeEach(() => {
        mockReset(prismaMock);
        prismaMock.$queryRaw.mockResolvedValue([]);
        prismaMock.$transaction.mockImplementation(async (arg) => {
            const callback = arg as (client: PrismaClient) => unknown;
            return callback(prismaMock as unknown as PrismaClient);
        });
        prismaMock.stockItemVariant.findFirst.mockResolvedValue(null as never);
        prismaMock.stockRequest.updateMany.mockResolvedValue(
            asNever({ count: 1 }),
        );
        prismaMock.stockItemVariant.aggregate.mockResolvedValue(
            asNever({ _sum: { quantity: 10, minStock: 5 } }),
        );
        prismaMock.stockItemVariant.updateMany.mockResolvedValue(
            asNever({ count: 1 }),
        );
        prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 1 }));
        prismaMock.stockTransaction.upsert.mockResolvedValue(asNever({ id: 1 }));
        prismaMock.stockRequestItem.findMany.mockResolvedValue(asNever([]));
        prismaMock.user.findMany.mockResolvedValue(asNever([]));
        testActorRoles.clear();
        prismaMock.userCapabilityGrant.findMany.mockImplementation(
            (args?: Prisma.UserCapabilityGrantFindManyArgs) => {
                const where = args?.where;
                const userIds = typeof where?.userId === "number"
                    ? [where.userId]
                    : typeof where?.userId === "object"
                        && where.userId !== null
                        && "in" in where.userId
                        && Array.isArray(where.userId.in)
                        ? where.userId.in
                        : [];
                const capabilityKey = typeof where?.capabilityKey === "string"
                    ? where.capabilityKey
                    : null;
                if (capabilityKey === null) {
                    return asNever([]);
                }
                if (typeof where?.userId === "object" && where.userId !== null) {
                    return asNever(userIds.map((userId) => ({
                        userId,
                        capabilityKey,
                        scope: "ALL",
                    })));
                }
                const userId = userIds[0] ?? -1;
                if (
                    userIds.length === 1
                    && (capabilityKey === "stock.request.process"
                        || capabilityKey === "stock.inventory.manage")
                    && userId === 1
                ) {
                    return asNever([{
                        userId,
                        capabilityKey,
                        scope: "ALL",
                    }]);
                }
                if (testActorRoles.get(userId) !== "ADMIN") return asNever([]);
                const scope = capabilityKey === "stock.request.read"
                    || capabilityKey === "stock.request.create"
                    || capabilityKey === "stock.request.cancel"
                    ? "OWN"
                    : "ALL";
                return asNever([{
                    userId: userId ?? -1,
                    capabilityKey,
                    scope,
                }]);
            },
        );
        prismaMock.teamMembership.findMany.mockResolvedValue(asNever([]));
        prismaMock.user.findUnique.mockImplementation((args) =>
            asNever({
                id: args.where.id,
                employeeId: 100,
                role: "ADMIN",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }),
        );
        prismaMock.user.findFirst.mockResolvedValue(asNever({ id: 7 }));
        prismaMock.stockRequest.findUniqueOrThrow.mockResolvedValue(
            asNever({ id: 55, requestedBy: 3 }),
        );
        vi.clearAllMocks();
        notificationMocks.createForUser.mockResolvedValue(undefined);
        notificationMocks.createForUserOnce.mockResolvedValue(undefined);
        notificationMocks.createForUsers.mockResolvedValue(0);
    });

    describe("audit entity routing", () => {
        it("should audit category commands as StockCategory", async () => {
            prismaMock.stockCategory.create.mockResolvedValue(
                asNever({ id: 41, name: "อุปกรณ์สำนักงาน" }),
            );

            await stockService.createCategory(
                { name: "อุปกรณ์สำนักงาน" },
                commandActor(2),
            );

            expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    action: "STOCK_CATEGORY_CREATE",
                    entityType: "StockCategory",
                    entityId: 41,
                    details: expect.stringContaining('"requestId":"req-2"'),
                }),
            });
        });

        it("should retry category commands after a deadlock", async () => {
            const category = { id: 41, name: "อุปกรณ์สำนักงาน" };
            prismaMock.stockCategory.create.mockResolvedValue(asNever(category));
            prismaMock.stockCategory.delete.mockResolvedValue(asNever(category));

            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });
            await stockService.createCategory({ name: category.name }, commandActor(2));
            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });
            await stockService.deleteCategory(category.id, commandActor(2));

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(4);
            expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(2);
        });

        it.each(["typed", "generated", "default"])("pre-checks %s variant SKU before creating", async (mode) => {
            prismaMock.$queryRaw.mockResolvedValue([{ ordinal: 0 }]);
            prismaMock.stockItem.create.mockResolvedValue(asNever({ id: 51, sku: "ITEM", unit: "ชิ้น", imageUrl: null, isActive: true }));
            await expect(stockService.createItem({
                name: "วัสดุ", sku: "ITEM", categoryId: 4,
                ...(mode === "default" ? { variants: [] } : { variants: [{
                    ...(mode === "typed" ? { sku: "TAKEN" } : {}),
                    unit: "ชิ้น", quantity: 1, minStock: 1, attributes: [],
                }] }),
            }, commandActor(2))).rejects.toThrow("รหัสวัสดุ (SKU) นี้มีอยู่แล้ว");
            expect(prismaMock.stockItemVariant.create).not.toHaveBeenCalled();
            expect(prismaMock.$queryRaw.mock.calls.filter(([query]) => typeof query === "object" && query !== null && "sql" in query && String(query.sql).includes("WITH requested"))).toHaveLength(1);
        });

        it("rejects a duplicate at the second create, after the first variant was written", async () => {
            prismaMock.$queryRaw.mockResolvedValue([{ ordinal: 1 }]);
            prismaMock.stockItem.create.mockResolvedValue(asNever({ id: 51, sku: "ITEM", unit: "ชิ้น", imageUrl: null, isActive: true }));
            prismaMock.stockItemVariant.create.mockResolvedValue(asNever({ id: 511 }));
            await expect(stockService.createItem({
                name: "วัสดุ", sku: "ITEM", categoryId: 4,
                variants: [1, 2].map(() => ({ sku: "SAME", unit: "ชิ้น", quantity: 1, minStock: 1, attributes: [] })),
            }, commandActor(2))).rejects.toThrow("รหัสวัสดุ (SKU) นี้มีอยู่แล้ว");
            expect(prismaMock.stockItemVariant.create).toHaveBeenCalledTimes(1);
        });

        it("should create separate StockItem and StockVariant audit records", async () => {
            prismaMock.stockItem.create.mockResolvedValue(asNever({
                id: 51,
                sku: "PEN-51",
                unit: "ด้าม",
                quantity: 4,
                minStock: 1,
                imageUrl: null,
                isActive: true,
            }));
            prismaMock.stockItemVariant.create.mockResolvedValue(
                asNever({ id: 511 }),
            );
            prismaMock.stockItem.updateMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(asNever({
                id: 51,
                name: "ปากกา",
                sku: "PEN-51",
                unit: "ด้าม",
                quantity: 4,
                minStock: 1,
                imageUrl: null,
                isActive: true,
                variants: [{
                    id: 511,
                    sku: "PEN-51-BLUE",
                    unit: "ด้าม",
                    quantity: 4,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    attributeValues: [],
                }],
            }));

            await stockService.createItem({
                name: "ปากกา",
                sku: "PEN-51",
                categoryId: 4,
                variants: [{
                    sku: "PEN-51-BLUE",
                    unit: "ด้าม",
                    quantity: 4,
                    minStock: 1,
                    attributes: [],
                }],
            }, commandActor(2));

            expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(2);
            expect(prismaMock.auditLog.create).toHaveBeenNthCalledWith(1, {
                data: expect.objectContaining({
                    action: "STOCK_ITEM_CREATE",
                    entityType: "StockItem",
                    entityId: 51,
                }),
            });
            expect(prismaMock.auditLog.create).toHaveBeenNthCalledWith(2, {
                data: expect.objectContaining({
                    action: "STOCK_ITEM_CREATE",
                    entityType: "StockVariant",
                    entityId: 511,
                    details: expect.stringContaining('"itemId":51'),
                }),
            });
            expect(prismaMock.stockTransaction.upsert).toHaveBeenCalledWith({
                where: { openingBalanceKey: "stock-variant:511" },
                update: {},
                create: {
                    itemId: 51,
                    variantId: 511,
                    type: "OPENING_BALANCE",
                    quantity: 4,
                    note: "ยอดตั้งต้นสต็อก",
                    performedBy: 2,
                    openingBalanceKey: "stock-variant:511",
                },
                select: { id: true },
            });
        });
    });

    describe("issueRequest", () => {
        it("denies processing when a route-time process grant is revoked", async () => {
            const actor = commandActor(9, "USER");
            prismaMock.userCapabilityGrant.findMany
                .mockResolvedValueOnce(asNever([{
                    userId: 9,
                    capabilityKey: "stock.request.process",
                    scope: "ALL",
                }]))
                .mockResolvedValueOnce(asNever([]));
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 9,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));

            const routeTimeAuthorization = await authorization.resolve(
                actor.authorization.authorizationActor,
                "stock.request.process",
            );
            expect(routeTimeAuthorization.scopes).toEqual(["ALL"]);

            await expect(stockService.issueRequest(55, actor)).rejects.toMatchObject({
                authorizationReason: "NO_APPLICABLE_GRANT",
                statusCode: 403,
            });
            expect(prismaMock.stockRequest.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
        });

        it("should reject issuing a pending request without a variant snapshot", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    requestedBy: 3,
                    projectCode: "PRJ-MISSING-VARIANT",
                    items: [{ itemId: 10, variantId: null, quantity: 1 }],
                }),
            );

            await expect(
                stockService.issueRequest(99, commandActor(9)),
            ).rejects.toThrow("ยังไม่ได้ระบุ");

            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
            expect(prismaMock.notificationOutbox.createMany).not.toHaveBeenCalled();
        });

        it("should not issue stock when another transaction has already claimed the request", async () => {
            prismaMock.stockRequest.updateMany.mockResolvedValue(
                asNever({ count: 0 }),
            );
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({ status: "ISSUED" }),
            );

            await expect(stockService.issueRequest(99, commandActor(9))).rejects.toThrow(
                "คำขอนี้ถูกดำเนินการแล้ว",
            );

            expect(prismaMock.stockRequest.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 99, status: "PENDING_ISSUE" },
                    data: expect.objectContaining({
                        status: "ISSUED",
                        issuedById: 9,
                        issuedAt: expect.any(Date),
                    }),
                }),
            );
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
            expect(prismaMock.notificationOutbox.createMany).not.toHaveBeenCalled();
        });

        it("should reject issuing a request when its variant is inactive", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    requestedBy: 3,
                    projectCode: "PRJ-INACTIVE-VARIANT",
                    items: [{ itemId: 10, variantId: 101, quantity: 1 }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([{
                    id: 10,
                    name: "ปากกา",
                    sku: "PEN-10",
                    unit: "ด้าม",
                    quantity: 10,
                    minStock: 0,
                    isActive: true,
                }]),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 999 }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{
                    id: 101,
                    stockItemId: 10,
                    sku: "PEN-10-BLUE",
                    unit: "ด้าม",
                    quantity: 10,
                    minStock: 0,
                    isActive: false,
                    stockItem: { name: "ปากกา", isActive: true },
                    attributeValues: [],
                }]),
            );

            await expect(
                stockService.issueRequest(99, commandActor(9)),
            ).rejects.toThrow("ปิดใช้งานแล้ว");
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
        });

        it("should reject issuing a request when its parent item is inactive", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    requestedBy: 3,
                    projectCode: "PRJ-INACTIVE-ITEM",
                    items: [{ itemId: 10, variantId: 101, quantity: 1 }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([{
                    id: 10,
                    name: "ปากกา",
                    sku: "PEN-10",
                    unit: "ด้าม",
                    quantity: 10,
                    minStock: 0,
                    isActive: false,
                }]),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 999 }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{
                    id: 101,
                    stockItemId: 10,
                    sku: "PEN-10-BLUE",
                    unit: "ด้าม",
                    quantity: 10,
                    minStock: 0,
                    isActive: true,
                    stockItem: { name: "ปากกา", isActive: false },
                    attributeValues: [],
                }]),
            );

            await expect(
                stockService.issueRequest(99, commandActor(9)),
            ).rejects.toThrow("ปิดใช้งานแล้ว");
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
        });

        it("should reject a request item that references a variant from another item", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    requestedBy: 3,
                    projectCode: "PRJ-CROSS-ITEM",
                    items: [{ id: 1001, itemId: 10, variantId: 201, quantity: 1 }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([{
                    id: 10,
                    name: "ปากกา",
                    sku: "PEN-10",
                    unit: "ด้าม",
                    quantity: 10,
                    minStock: 1,
                    isActive: true,
                }]),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{
                    id: 201,
                    stockItemId: 20,
                    sku: "PAPER-20-A4",
                    unit: "รีม",
                    quantity: 10,
                    minStock: 1,
                    isActive: true,
                    stockItem: { name: "กระดาษ", isActive: true },
                    attributeValues: [],
                }]),
            );

            await expect(
                stockService.issueRequest(99, commandActor(9)),
            ).rejects.toThrow("ปิดใช้งานแล้ว");
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
        });

        it("should reject when aggregated duplicate items exceed stock", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    status: "PENDING_ISSUE",
                    requestedBy: 3,
                    items: [
                        { itemId: 10, variantId: 101, quantity: 3 },
                        { itemId: 10, variantId: 101, quantity: 3 },
                    ],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 10,
                        sku: "SKU-10",
                        unit: "ด้าม",
                        quantity: 5,
                        minStock: 1,
                        imageUrl: null,
                        isActive: true,
                    },
                ]),
            );
            prismaMock.stockItemVariant.create.mockResolvedValue(
                asNever({ id: 101 }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 101,
                        stockItemId: 10,
                        sku: "SKU-101",
                        unit: "ด้าม",
                        quantity: 5,
                        minStock: 0,
                        stockItem: { name: "ปากกา" },
                        attributeValues: [],
                    },
                ]),
            );

            await expect(stockService.issueRequest(77, commandActor(5))).rejects.toThrow(
                "มีไม่เพียงพอ",
            );
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
        });

        it("should guard race condition when conditional update cannot decrement", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    status: "PENDING_ISSUE",
                    items: [{ itemId: 11, variantId: 111, quantity: 2 }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 11,
                        sku: "SKU-11",
                        unit: "รีม",
                        quantity: 10,
                        minStock: 1,
                        imageUrl: null,
                        isActive: true,
                    },
                ]),
            );
            prismaMock.stockItemVariant.create.mockResolvedValue(
                asNever({ id: 111 }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 111,
                        stockItemId: 11,
                        sku: "SKU-111",
                        unit: "รีม",
                        quantity: 10,
                        minStock: 0,
                        stockItem: { name: "กระดาษ" },
                        attributeValues: [],
                    },
                ]),
            );
            prismaMock.stockItemVariant.updateMany.mockResolvedValue(
                asNever({ count: 0 }),
            );
            prismaMock.stockItemVariant.findUnique.mockResolvedValue(
                asNever({
                    unit: "รีม",
                    quantity: 1,
                    stockItem: { name: "กระดาษ" },
                }),
            );

            await expect(stockService.issueRequest(88, commandActor(9))).rejects.toThrow(
                "มีไม่เพียงพอ",
            );
            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        id: 111,
                        quantity: { gte: 2 },
                    }),
                }),
            );
        });

        it("should decrement by aggregated quantity once per variant", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    status: "PENDING_ISSUE",
                    ...requestResultSnapshotFields("PRJ-ISSUE"),
                    items: [
                        {
                            id: 1001,
                            itemId: 10,
                            variantId: 101,
                            quantity: 2,
                            ...requestItemSnapshot("ปากกา", "ด้าม"),
                        },
                        {
                            id: 1002,
                            itemId: 10,
                            variantId: 101,
                            quantity: 3,
                            ...requestItemSnapshot("ปากกา", "ด้าม"),
                        },
                        {
                            id: 1003,
                            itemId: 12,
                            variantId: 121,
                            quantity: 1,
                            ...requestItemSnapshot("สมุด", "เล่ม"),
                        },
                    ],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 10,
                        name: "ปากกา",
                        sku: "SKU-10",
                        unit: "ด้าม",
                        quantity: 6,
                        minStock: 5,
                        imageUrl: null,
                        isActive: true,
                    },
                    {
                        id: 12,
                        sku: "SKU-12",
                        unit: "เล่ม",
                        quantity: 7,
                        minStock: 1,
                        imageUrl: null,
                        isActive: true,
                    },
                ]),
            );
            prismaMock.stockItemVariant.create
                .mockResolvedValueOnce(asNever({ id: 101 }))
                .mockResolvedValueOnce(asNever({ id: 121 }));
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 101,
                        stockItemId: 10,
                        sku: "SKU-101",
                        unit: "ด้าม",
                        quantity: 6,
                        minStock: 5,
                        stockItem: { name: "ปากกา" },
                        attributeValues: [],
                    },
                    {
                        id: 121,
                        stockItemId: 12,
                        sku: "SKU-121",
                        unit: "เล่ม",
                        quantity: 7,
                        minStock: 0,
                        stockItem: { name: "สมุด" },
                        attributeValues: [],
                    },
                ]),
            );
            prismaMock.stockItemVariant.updateMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockItem.update.mockResolvedValue(asNever({ id: 10 }));
            prismaMock.stockTransaction.create
                .mockResolvedValueOnce(asNever({ id: 801 }))
                .mockResolvedValueOnce(asNever({ id: 802 }))
                .mockResolvedValueOnce(asNever({ id: 803 }));
            await stockService.issueRequest(99, commandActor(9));

            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    where: { id: 101, quantity: { gte: 5 } },
                    data: { quantity: { decrement: 5 } },
                }),
            );
            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    where: { id: 121, quantity: { gte: 1 } },
                    data: { quantity: { decrement: 1 } },
                }),
            );
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.stockRequest.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 99, status: "PENDING_ISSUE" },
                    data: expect.objectContaining({
                        status: "ISSUED",
                        issuedById: 9,
                    }),
                }),
            );
            expect(prismaMock.stockTransaction.create).toHaveBeenNthCalledWith(1, {
                data: {
                    itemId: 10,
                    variantId: 101,
                    type: "OUT",
                    quantity: -2,
                    note: "จ่ายตามคำขอ #99",
                    performedBy: 9,
                    stockRequestId: 99,
                    stockRequestItemId: 1001,
                    referenceType: "STOCK_REQUEST",
                    referenceId: "99",
                },
                select: { id: true },
            });
            expect(prismaMock.stockTransaction.create).toHaveBeenNthCalledWith(2, {
                data: {
                    itemId: 10,
                    variantId: 101,
                    type: "OUT",
                    quantity: -3,
                    note: "จ่ายตามคำขอ #99",
                    performedBy: 9,
                    stockRequestId: 99,
                    stockRequestItemId: 1002,
                    referenceType: "STOCK_REQUEST",
                    referenceId: "99",
                },
                select: { id: true },
            });
            expect(prismaMock.stockTransaction.create).toHaveBeenNthCalledWith(3, {
                data: {
                    itemId: 12,
                    variantId: 121,
                    type: "OUT",
                    quantity: -1,
                    note: "จ่ายตามคำขอ #99",
                    performedBy: 9,
                    stockRequestId: 99,
                    stockRequestItemId: 1003,
                    referenceType: "STOCK_REQUEST",
                    referenceId: "99",
                },
                select: { id: true },
            });
            expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        action: "STOCK_REQUEST_ISSUE",
                        entityType: "StockRequest",
                        entityId: 99,
                        ipAddress: "192.0.2.9",
                        userAgent: "stock-service-test",
                        details: expect.any(String),
                    }),
                }),
            );
            const auditDetails = JSON.parse(
                prismaMock.auditLog.create.mock.calls[0][0].data.details as string,
            ) as {
                before: Record<string, unknown>;
                after: Record<string, unknown>;
                metadata: Record<string, unknown>;
            };
            expect(auditDetails).toEqual({
                before: { status: "PENDING_ISSUE" },
                after: { status: "ISSUED" },
                metadata: expect.objectContaining({
                    stockRequestId: 99,
                    projectCode: "PRJ-ISSUE",
                    variantIds: [101, 121],
                    transactionIds: [801, 802, 803],
                    lines: [
                        {
                            itemId: 10,
                            itemName: "ปากกา",
                            sku: "SKU-101",
                            variantId: 101,
                            variantLabel: "SKU-101",
                            quantity: 5,
                            unit: "ด้าม",
                            variantQuantityBefore: 6,
                            variantQuantityAfter: 1,
                        },
                        {
                            itemId: 12,
                            itemName: "สมุด",
                            sku: "SKU-121",
                            variantId: 121,
                            variantLabel: "SKU-121",
                            quantity: 1,
                            unit: "เล่ม",
                            variantQuantityBefore: 7,
                            variantQuantityAfter: 6,
                        },
                    ],
                    requestId: "req-9",
                    correlationId: "corr-9",
                }),
            });
            expect(formatAuditLogDisplay({
                action: "STOCK_REQUEST_ISSUE",
                entityType: "StockRequest",
                entityId: 99,
                details: auditDetails,
            }).summary).toBe("จ่ายคำขอเบิก #99 โครงการ PRJ-ISSUE จำนวน 2 รายการ");
            expect(notificationMocks.createForUser).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 3,
                    type: "STOCK_ISSUED",
                }),
                prismaMock,
            );
            expect(prismaMock.notificationOutbox.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        type: "STOCK_LOW_LINE",
                    }),
                }),
            );
            expect(prismaMock.notificationOutbox.createMany).toHaveBeenCalledWith({
                data: [{
                    type: "STOCK_REQUEST_RESULT_EMAIL",
                    eventKey: "stock-request:99:ISSUED:email",
                    payload: expect.stringContaining('"status":"ISSUED"'),
                }],
                skipDuplicates: true,
            });

            const emailOutboxCall = prismaMock.notificationOutbox.createMany.mock
                .calls[0]?.[0] as unknown as {
                data: Array<{ payload: string }>;
            };
            const issuedPayload = JSON.parse(emailOutboxCall.data[0].payload) as {
                schemaVersion: number;
                requestId: number;
                status: string;
                projectCode: string;
                recipient: { userId: number; name: string; email: string };
                items: Array<{
                    name: string;
                    quantity: number;
                    unit: string;
                    variantLabel?: string;
                }>;
                cancelReason: string | null;
                actedAt: string;
            };
            expect(issuedPayload).toEqual({
                schemaVersion: 1,
                requestId: 99,
                status: "ISSUED",
                projectCode: "PRJ-ISSUE",
                recipient: {
                    userId: 3,
                    name: "ผู้ใช้ 3",
                    email: "user-3@example.com",
                },
                items: [
                    { name: "ปากกา", quantity: 2, unit: "ด้าม" },
                    { name: "ปากกา", quantity: 3, unit: "ด้าม" },
                    { name: "สมุด", quantity: 1, unit: "เล่ม" },
                ],
                cancelReason: null,
                actedAt: (prismaMock.stockRequest.updateMany.mock.calls[0]?.[0]
                    .data as { issuedAt: Date }).issuedAt.toISOString(),
            });
        });

        it("should alert for a variant crossing its threshold while aggregate stock stays high", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-LOW-VARIANT"),
                    items: [{
                        itemId: 10,
                        variantId: 101,
                        quantity: 5,
                        ...requestItemSnapshot("หมึกพิมพ์", "ตลับ", [
                            { name: "สี", value: "ดำ" },
                        ]),
                    }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([{
                    id: 10,
                    name: "หมึกพิมพ์",
                    sku: "INK",
                    unit: "ตลับ",
                    quantity: 106,
                    minStock: 10,
                }]),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{
                    id: 101,
                    stockItemId: 10,
                    sku: "INK-BLACK",
                    unit: "ตลับ",
                    quantity: 6,
                    minStock: 5,
                    stockItem: { name: "หมึกพิมพ์" },
                    attributeValues: [{
                        attributeValue: {
                            value: "ดำ",
                            attribute: { name: "สี" },
                        },
                    }],
                }]),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 101 }),
            );
            prismaMock.stockItem.update.mockResolvedValue(asNever({ id: 10 }));
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 1 }));

            const result = await stockService.issueRequest(99, commandActor(9));

            expect(result.lowStockAlerts).toEqual([{
                itemId: 10,
                variantId: 101,
                itemName: "หมึกพิมพ์",
                variantSku: "INK-BLACK",
                variantLabel: "สี: ดำ",
                quantity: 1,
                minStock: 5,
                unit: "ตลับ",
            }]);
            expect(prismaMock.notificationOutbox.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        type: "STOCK_LOW_LINE",
                        payload: expect.stringContaining('"variantId":101'),
                    }),
                }),
            );
        });

        it("should not duplicate a low-stock alert for a single-variant item", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-SINGLE-VARIANT"),
                    items: [{
                        itemId: 10,
                        variantId: 101,
                        quantity: 1,
                        ...requestItemSnapshot("ปากกา", "ด้าม"),
                    }],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([{
                    id: 10,
                    name: "ปากกา",
                    sku: "PEN-001",
                    unit: "ด้าม",
                    quantity: 6,
                    minStock: 5,
                }]),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{
                    id: 101,
                    stockItemId: 10,
                    sku: "PEN-001",
                    unit: "ด้าม",
                    quantity: 6,
                    minStock: 5,
                    stockItem: { name: "ปากกา" },
                    attributeValues: [],
                }]),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 101 }),
            );
            prismaMock.stockItem.update.mockResolvedValue(asNever({ id: 10 }));
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 1 }));

            const result = await stockService.issueRequest(99, commandActor(9));

            expect(result.lowStockAlerts).toEqual([{
                itemId: 10,
                variantId: 101,
                itemName: "ปากกา",
                variantSku: "PEN-001",
                variantLabel: "PEN-001",
                quantity: 5,
                minStock: 5,
                unit: "ด้าม",
            }]);
            expect(prismaMock.notificationOutbox.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        type: "STOCK_LOW_LINE",
                        payload: expect.stringContaining('"itemCount":1'),
                    }),
                }),
            );
        });

        it("should retry P2034 and lock parent items before variants", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-RETRY"),
                    items: [
                        {
                            id: 1001,
                            itemId: 10,
                            variantId: 200,
                            quantity: 2,
                            ...requestItemSnapshot("ปากกา", "ด้าม"),
                        },
                        {
                            id: 1002,
                            itemId: 20,
                            variantId: 100,
                            quantity: 3,
                            ...requestItemSnapshot("กระดาษ", "รีม"),
                        },
                    ],
                }),
            );
            prismaMock.stockItem.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 20,
                        name: "กระดาษ",
                        sku: "PAPER-20",
                        unit: "รีม",
                        quantity: 10,
                        minStock: 1,
                    },
                    {
                        id: 10,
                        name: "ปากกา",
                        sku: "PEN-10",
                        unit: "ด้าม",
                        quantity: 10,
                        minStock: 1,
                    },
                ]),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    {
                        id: 200,
                        stockItemId: 10,
                        sku: "SKU-200",
                        unit: "ด้าม",
                        quantity: 10,
                        minStock: 0,
                        stockItem: { name: "ปากกา" },
                        attributeValues: [],
                    },
                    {
                        id: 100,
                        stockItemId: 20,
                        sku: "SKU-100",
                        unit: "รีม",
                        quantity: 10,
                        minStock: 0,
                        stockItem: { name: "กระดาษ" },
                        attributeValues: [],
                    },
                ]),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 200 }),
            );
            prismaMock.stockItem.update.mockResolvedValue(asNever({ id: 10 }));
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 1 }));
            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });

            await stockService.issueRequest(99, commandActor(9));

            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({ where: { id: 100, quantity: { gte: 3 } } }),
            );
            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({ where: { id: 200, quantity: { gte: 2 } } }),
            );
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(prismaMock.$transaction).toHaveBeenCalledWith(
                expect.any(Function),
                {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);

            const itemLockOrder = prismaMock.$queryRaw.mock.invocationCallOrder[0];
            const variantLockOrder = prismaMock.$queryRaw.mock.invocationCallOrder[1];
            const firstVariantWriteOrder =
                prismaMock.stockItemVariant.updateMany.mock.invocationCallOrder[0];

            expect(itemLockOrder).toBeLessThan(variantLockOrder);
            expect(variantLockOrder).toBeLessThan(firstVariantWriteOrder);
        });
    });

    describe("adjustStock", () => {
        it("should alert when the adjusted variant crosses its threshold while parent stock stays high", async () => {
            prismaMock.stockItem.findUnique.mockResolvedValue(asNever({
                id: 10,
                name: "หมึกพิมพ์",
                sku: "INK-10",
                unit: "ตลับ",
                quantity: 100,
                minStock: 20,
                imageUrl: null,
                isActive: true,
            }));
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(asNever({
                id: 102,
                sku: "INK-BLACK",
                unit: "ตลับ",
                quantity: 6,
                minStock: 2,
                attributeValues: [{
                    attributeValue: {
                        value: "ดำ",
                        attribute: { name: "สี" },
                    },
                }],
            }));
            prismaMock.stockItemVariant.updateMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockItemVariant.aggregate.mockResolvedValue(
                asNever({ _sum: { quantity: 100, minStock: 20 } }),
            );
            prismaMock.stockItem.update.mockResolvedValue(
                asNever({ quantity: 101, minStock: 28 }),
            );
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 702 }));

            const result = await stockService.adjustStock(
                10,
                { type: "IN", quantity: 1, minStock: 10, variantId: 102 },
                commandActor(9),
            );

            expect(result.lowStockAlerts).toEqual([{
                itemId: 10,
                name: "หมึกพิมพ์",
                sku: "INK-10",
                quantity: 7,
                minStock: 10,
                unit: "ตลับ",
            }]);
            expect(prismaMock.notificationOutbox.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        type: "STOCK_LOW_LINE",
                        payload: expect.stringContaining('"variantId":102'),
                    }),
                }),
            );
        });

        it("should atomically adjust only the selected variant inventory", async () => {
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({
                    id: 10,
                    name: "หมึกพิมพ์",
                    sku: "INK-10",
                    unit: "ตลับ",
                    quantity: 12,
                    minStock: 4,
                    imageUrl: null,
                    isActive: true,
                }),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({
                    id: 102,
                    sku: "INK-10-BLACK",
                    unit: "ตลับ",
                    quantity: 4,
                    minStock: 2,
                    attributeValues: [],
                }),
            );
            prismaMock.stockItemVariant.updateMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockItemVariant.aggregate.mockResolvedValue(
                asNever({ _sum: { quantity: 12, minStock: 4 } }),
            );
            prismaMock.stockItem.update.mockResolvedValue(
                asNever({ quantity: 15, minStock: 7 }),
            );
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 701 }));

            const result = await stockService.adjustStock(
                10,
                { type: "IN", quantity: 3, minStock: 5, variantId: 102 },
                commandActor(9),
            );

            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenCalledWith({
                where: {
                    id: 102,
                    stockItemId: 10,
                    isActive: true,
                    minStock: 2,
                },
                data: {
                    quantity: { increment: 3 },
                    minStock: 5,
                },
            });
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
            expect(result).toMatchObject({
                variantId: 102,
                previousQty: 12,
                newQty: 15,
                previousMinStock: 4,
                newMinStock: 7,
            });
            expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    action: "STOCK_ADJUST",
                    entityType: "StockAdjustment",
                    entityId: 701,
                    details: expect.any(String),
                }),
            });
            const auditDetails = JSON.parse(
                prismaMock.auditLog.create.mock.calls[0][0].data.details as string,
            ) as {
                before: Record<string, unknown>;
                after: Record<string, unknown>;
                metadata: Record<string, unknown>;
            };
            expect(auditDetails).toEqual({
                before: expect.objectContaining({
                    quantity: 12,
                    minStock: 4,
                    variantQuantity: 4,
                    variantMinStock: 2,
                }),
                after: expect.objectContaining({
                    quantity: 15,
                    minStock: 7,
                    variantQuantity: 7,
                    variantMinStock: 5,
                }),
                metadata: expect.objectContaining({
                    itemId: 10,
                    variantId: 102,
                    transactionIds: [701],
                    requestId: "req-9",
                    correlationId: "corr-9",
                }),
            });
            const adjustmentDisplay = formatAuditLogDisplay({
                action: "STOCK_ADJUST",
                entityType: "StockAdjustment",
                entityId: 701,
                details: auditDetails,
            });
            expect(adjustmentDisplay.summary).toContain("ปรับยอดวัสดุ");
            expect(adjustmentDisplay.summary).toContain("เพิ่ม 3 ตลับ จาก 4 เป็น 7");
        });

        it("should require a selected variant when multiple active variants exist", async () => {
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({
                    id: 10,
                    name: "หมึกพิมพ์",
                    sku: "INK-10",
                    unit: "ตลับ",
                    quantity: 12,
                    minStock: 4,
                    imageUrl: null,
                    isActive: true,
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{ id: 101 }, { id: 102 }]),
            );

            await expect(
                stockService.adjustStock(
                    10,
                    { type: "IN", quantity: 3, minStock: 5 },
                    commandActor(9),
                ),
            ).rejects.toThrow("กรุณาเลือกรายการย่อยของวัสดุ");
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalled();
        });

        it("should retry P2034 and preserve the parent-before-variant lock hierarchy", async () => {
            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({
                    id: 10,
                    name: "หมึกพิมพ์",
                    sku: "INK-10",
                    unit: "ตลับ",
                    quantity: 12,
                    minStock: 4,
                    imageUrl: null,
                    isActive: true,
                }),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 102, quantity: 4, minStock: 2 }),
            );
            prismaMock.stockItemVariant.aggregate.mockResolvedValue(
                asNever({ _sum: { quantity: 12, minStock: 4 } }),
            );
            prismaMock.stockItem.update.mockResolvedValue(
                asNever({ quantity: 15, minStock: 7 }),
            );

            await stockService.adjustStock(
                10,
                { type: "IN", quantity: 3, minStock: 5, variantId: 102 },
                commandActor(9),
            );

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
            expect(prismaMock.$transaction).toHaveBeenLastCalledWith(
                expect.any(Function),
                {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            expect(prismaMock.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
                prismaMock.$queryRaw.mock.invocationCallOrder[1],
            );
            expect(prismaMock.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
                prismaMock.stockItemVariant.updateMany.mock.invocationCallOrder[0],
            );
        });
    });

    describe("createRequest", () => {
        const replayPayload = {
            projectCode: "PRJ-REPLAY",
            items: [{ itemId: 50, variantId: 501, quantity: 1 }],
        };
        const replayRequestHash =
            "754a463c6c01837c67a1b6ee5d3d9b9e36d2f6ff0f8adc3ef38fe76e265e6e57";

        it("should reject when workforce becomes inactive before the transaction", async () => {
            prismaMock.user.findUnique.mockResolvedValueOnce(null);

            await expect(
                stockService.createRequest(
                    replayPayload,
                    commandActor(7),
                    requestOptions(),
                ),
            ).rejects.toThrow("ไม่มีสิทธิ์ดำเนินการสำหรับสถานะพนักงานปัจจุบัน");

            expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
            expect(prismaMock.stockRequest.findUnique).not.toHaveBeenCalled();
            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should return the original request for the same key and payload", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(asNever({
                id: 91,
                requestHash: replayRequestHash,
                projectCode: "PRJ-REPLAY",
                items: [],
            }));

            const result = await stockService.createRequest(
                replayPayload,
                commandActor(7),
                requestOptions(),
            );

            expect(result).toEqual({
                request: expect.objectContaining({ id: 91 }),
                replayed: true,
            });
            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
            expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
            expect(notificationMocks.createForUser).not.toHaveBeenCalled();
            expect(notificationMocks.createForUserOnce).not.toHaveBeenCalled();
            expect(notificationMocks.createForUsers).not.toHaveBeenCalled();
            expect(prismaMock.notificationOutbox.create).not.toHaveBeenCalled();
        });

        it("should return the original request when its item became unavailable", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(asNever({
                id: 91,
                requestHash: replayRequestHash,
                projectCode: "PRJ-REPLAY",
                items: [],
            }));
            prismaMock.stockItemVariant.findMany.mockResolvedValue(asNever([{
                id: 501,
                stockItemId: 50,
                isActive: false,
                stockItem: { isActive: false },
            }]));

            await expect(
                stockService.createRequest(replayPayload, commandActor(7), requestOptions()),
            ).resolves.toEqual({
                request: expect.objectContaining({ id: 91 }),
                replayed: true,
            });
            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should reject a reused key when its payload hash differs", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(asNever({
                id: 91,
                requestHash: "different-request-hash",
                projectCode: "PRJ-OLD",
                items: [],
            }));

            await expect(
                stockService.createRequest(
                    replayPayload,
                    commandActor(7),
                    requestOptions(),
                ),
            ).rejects.toThrow("Idempotency-Key นี้ถูกใช้กับข้อมูลคำขออื่นแล้ว");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should recover the winning request after a concurrent unique conflict", async () => {
            const existingRequest = {
                id: 91,
                requestHash: replayRequestHash,
                projectCode: "PRJ-REPLAY",
                items: [],
            };
            prismaMock.stockRequest.findUnique
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(asNever(existingRequest));
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([{ stockItemId: 50 }]))
                .mockResolvedValueOnce(asNever([{
                    id: 501,
                    stockItemId: 50,
                    isActive: true,
                    stockItem: { isActive: true },
                }]))
                .mockResolvedValueOnce(asNever([{
                    id: 501,
                    quantity: 10,
                    unit: "ชิ้น",
                    stockItem: { name: "จอภาพ" },
                }]));
            prismaMock.stockRequest.create.mockRejectedValue({ code: "P2002" });

            const result = await stockService.createRequest(
                replayPayload,
                commandActor(7),
                requestOptions(),
            );

            expect(result).toEqual({
                request: existingRequest,
                replayed: true,
            });
            expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
        });

        it("should retry a serialization conflict and then replay the winner", async () => {
            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });
            prismaMock.stockRequest.findUnique.mockResolvedValue(asNever({
                id: 92,
                requestHash: replayRequestHash,
                projectCode: "PRJ-REPLAY",
                items: [],
            }));

            const result = await stockService.createRequest(
                replayPayload,
                commandActor(7),
                requestOptions(),
            );

            expect(result.replayed).toBe(true);
            expect(result.request.id).toBe(92);
            expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should persist request, audit, in-app notification, and outbox atomically", async () => {
            prismaMock.user.findMany.mockResolvedValue(asNever([{ id: 1 }]));
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([{ stockItemId: 50 }]))
                .mockResolvedValueOnce(asNever([{ id: 501, stockItemId: 50, isActive: true, stockItem: { isActive: true } }]))
                .mockResolvedValueOnce(asNever([{ id: 501, quantity: 10, unit: "ชิ้น", stockItem: { name: "จอภาพ" } }]));
            prismaMock.stockRequest.create.mockResolvedValue(asNever({
                id: 1,
                projectCode: "PRJ-MATCH",
                note: null,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                requester: {
                    name: "ผู้ใช้ 7",
                    email: "user-7@example.com",
                    employee: {
                        firstName: "สมชาย",
                        lastName: "ใจดี",
                        nickname: "ชาย",
                    },
                },
                items: [{
                    id: 101,
                    itemId: 50,
                    variantId: 501,
                    quantity: 1,
                    item: {
                        id: 50,
                        name: "จอภาพ",
                        sku: "MONITOR-50",
                        unit: "เครื่อง",
                    },
                    variant: {
                        id: 501,
                        sku: "MONITOR-50-24",
                        unit: "เครื่อง",
                        imageUrl: null,
                        attributeValues: [{
                            attributeValue: {
                                value: "24 นิ้ว",
                                attribute: { id: 1, name: "ขนาด" },
                            },
                        }],
                    },
                }],
            }));

            await stockService.createRequest({
                projectCode: "PRJ-MATCH",
                items: [{ itemId: 50, variantId: 501, quantity: 1 }],
            }, commandActor(7), requestOptions());

            expect(prismaMock.stockRequest.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        items: { create: [{ itemId: 50, variantId: 501, quantity: 1 }] },
                    }),
                }),
            );
            expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        action: "STOCK_REQUEST_CREATE",
                        entityType: "StockRequest",
                        entityId: 1,
                        details: expect.any(String),
                    }),
                }),
            );
            const auditDetails = JSON.parse(
                prismaMock.auditLog.create.mock.calls[0][0].data.details as string,
            ) as { metadata: Record<string, unknown> };
            expect(auditDetails.metadata).toEqual(expect.objectContaining({
                stockRequestId: 1,
                projectCode: "PRJ-MATCH",
                variantIds: [501],
                lines: [{
                    itemId: 50,
                    itemName: "จอภาพ",
                    sku: "MONITOR-50",
                    variantId: 501,
                    variantLabel: "ขนาด: 24 นิ้ว",
                    quantity: 1,
                    unit: "เครื่อง",
                }],
                requestId: "req-7",
                correlationId: "corr-7",
                idempotencyKeyHash: expect.stringMatching(/^[a-f0-9]{12}$/),
            }));
            expect(auditDetails.metadata.idempotencyKeyHash).not.toBe(
                requestOptions().idempotencyKey,
            );
            expect(formatAuditLogDisplay({
                action: "STOCK_REQUEST_CREATE",
                entityType: "StockRequest",
                entityId: 1,
                details: auditDetails,
            }).summary).toBe("สร้างคำขอเบิก #1 โครงการ PRJ-MATCH จำนวน 1 รายการ");
            expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 1,
                    type: "STOCK_REQUEST_NEW",
                    message: "สมชาย ใจดี (ชาย) · คำขอ #1 (PRJ-MATCH)",
                    dedupeKey: "stock:1:STOCK_REQUEST_NEW:1",
                }),
                prismaMock,
            );
            expect(prismaMock.notificationOutbox.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        type: "STOCK_REQUEST_LINE",
                    }),
                }),
            );
        });

        it("should lock the requested items before it reads their availability", async () => {
            prismaMock.stockItem.findMany.mockResolvedValue(asNever([{
                id: 40,
                defaultVariantId: 401,
                defaultVariant: { id: 401, stockItemId: 40, isActive: true },
            }]));
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([{ stockItemId: 30 }]))
                .mockResolvedValueOnce(asNever([{
                    id: 301,
                    stockItemId: 30,
                    isActive: true,
                    stockItem: { isActive: true },
                }]))
                .mockResolvedValueOnce(asNever([{ id: 401, stockItemId: 40 }]))
                .mockResolvedValueOnce(asNever([
                    { id: 301, quantity: 5, unit: "ชิ้น", stockItem: { name: "เมาส์" } },
                    { id: 401, quantity: 5, unit: "ชิ้น", stockItem: { name: "คีย์บอร์ด" } },
                ]));
            prismaMock.stockRequest.create.mockResolvedValue(asNever({
                id: 1,
                projectCode: "PRJ-LOCK",
                note: null,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                requester: { name: "ผู้ใช้ 7", email: "user-7@example.com" },
                items: [],
            }));

            await stockService.createRequest({
                projectCode: "PRJ-LOCK",
                items: [{ itemId: 40, quantity: 1 }, { variantId: 301, quantity: 1 }],
            }, commandActor(7), requestOptions());

            expect(prismaMock.$transaction).toHaveBeenCalledExactlyOnceWith(
                expect.any(Function),
                { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
            );
            const inventoryLocks = prismaMock.$queryRaw.mock.calls.flatMap(
                ([query, ids], index) => String(query).includes("FROM stock_item")
                    ? [{
                          table: /FROM (\w+)/.exec(String(query))?.[1],
                          itemIds: (ids as Prisma.Sql).values,
                          order: prismaMock.$queryRaw.mock.invocationCallOrder[index],
                      }]
                    : [],
            );
            expect(inventoryLocks).toMatchObject([
                { table: "stock_items", itemIds: [30, 40] },
                { table: "stock_item_variants", itemIds: [30, 40] },
            ]);

            const [replayRead] = prismaMock.stockRequest.findUnique.mock.invocationCallOrder;
            // The first variant read only finds the parent items to lock.
            const [, ...variantReads] =
                prismaMock.stockItemVariant.findMany.mock.invocationCallOrder;
            const readsAfterLock = [
                ...variantReads,
                ...prismaMock.stockItem.findMany.mock.invocationCallOrder,
                ...prismaMock.stockRequestItem.findMany.mock.invocationCallOrder,
            ];
            expect(replayRead).toBeLessThan(inventoryLocks[0].order);
            expect(readsAfterLock).toHaveLength(5);
            expect(Math.min(...readsAfterLock)).toBeGreaterThan(inventoryLocks[1].order);
        });

        it("should reject a variant that belongs to another item", async () => {
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(asNever([{ stockItemId: 51 }]));
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(
                asNever([{ id: 501, stockItemId: 51, isActive: true, stockItem: { isActive: true } }]),
            );

            await expect(stockService.createRequest({
                projectCode: "PRJ-MISMATCH",
                items: [{ itemId: 50, variantId: 501, quantity: 1 }],
            }, commandActor(7), requestOptions())).rejects.toThrow("รายการย่อยไม่ตรงกับวัสดุที่เลือก");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should reject a missing variant", async () => {
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(asNever([]));
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(asNever([]));

            await expect(stockService.createRequest({
                projectCode: "PRJ-MISSING",
                items: [{ itemId: 50, variantId: 999, quantity: 1 }],
            }, commandActor(7), requestOptions())).rejects.toThrow("ไม่พบรายการย่อยที่พร้อมใช้งาน");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should reject an inactive variant", async () => {
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(asNever([{ stockItemId: 50 }]));
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(
                asNever([{ id: 501, stockItemId: 50, isActive: false, stockItem: { isActive: true } }]),
            );

            await expect(stockService.createRequest({
                projectCode: "PRJ-INACTIVE-VARIANT",
                items: [{ itemId: 50, variantId: 501, quantity: 1 }],
            }, commandActor(7), requestOptions())).rejects.toThrow("ไม่พบรายการย่อยที่พร้อมใช้งาน");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should reject a variant whose item is inactive", async () => {
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(asNever([{ stockItemId: 50 }]));
            prismaMock.stockItemVariant.findMany.mockResolvedValueOnce(
                asNever([{ id: 501, stockItemId: 50, isActive: true, stockItem: { isActive: false } }]),
            );

            await expect(stockService.createRequest({
                projectCode: "PRJ-INACTIVE-ITEM",
                items: [{ itemId: 50, variantId: 501, quantity: 1 }],
            }, commandActor(7), requestOptions())).rejects.toThrow("ไม่พบรายการย่อยที่พร้อมใช้งาน");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should use the canonical default when only itemId is provided", async () => {
            prismaMock.stockItem.findMany.mockResolvedValue(asNever([{
                id: 50,
                defaultVariantId: 502,
                defaultVariant: {
                    id: 502,
                    stockItemId: 50,
                    isActive: true,
                },
            }]));
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([
                    { id: 501, stockItemId: 50 },
                    { id: 502, stockItemId: 50 },
                ]))
                .mockResolvedValueOnce(
                    asNever([{ id: 502, quantity: 10, unit: "ชิ้น", stockItem: { name: "จอภาพ" } }]),
                );
            prismaMock.stockRequest.create.mockResolvedValue(asNever({
                id: 1,
                projectCode: "PRJ-DEFAULT",
                note: null,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                requester: { name: "ผู้ใช้ 7", email: "user-7@example.com" },
                items: [],
            }));

            await stockService.createRequest({
                projectCode: "PRJ-DEFAULT",
                items: [{ itemId: 50, quantity: 1 }],
            }, commandActor(7), requestOptions());

            expect(prismaMock.stockRequest.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        items: { create: [{ itemId: 50, variantId: 502, quantity: 1 }] },
                    }),
                }),
            );
        });

        it("should reject when available quantity is lower than requested after pending reserve", async () => {
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([{ stockItemId: 30 }]))
                .mockResolvedValueOnce(
                    asNever([{
                        id: 301,
                        stockItemId: 30,
                        isActive: true,
                        stockItem: { isActive: true },
                    }]),
                )
                .mockResolvedValueOnce(
                    asNever([
                        {
                            id: 301,
                            quantity: 5,
                            unit: "ชิ้น",
                            stockItem: { name: "เมาส์" },
                        },
                    ]),
                );
            prismaMock.stockRequestItem.findMany.mockResolvedValue(
                asNever([
                    { itemId: 30, variantId: 301, quantity: 3 },
                ]),
            );

            await expect(
                stockService.createRequest(
                    {
                        projectCode: "PRJ-2569/01",
                        items: [{ variantId: 301, quantity: 3 }],
                    },
                    commandActor(7),
                    requestOptions(),
                ),
            ).rejects.toThrow("มีไม่เพียงพอสำหรับเบิก");

            expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
        });

        it("should create request with normalized item and variant ids when stock is available", async () => {
            prismaMock.stockItemVariant.findMany
                .mockResolvedValueOnce(asNever([{ stockItemId: 40 }]))
                .mockResolvedValueOnce(
                    asNever([{
                        id: 401,
                        stockItemId: 40,
                        isActive: true,
                        stockItem: { isActive: true },
                    }]),
                )
                .mockResolvedValueOnce(
                    asNever([
                        {
                            id: 401,
                            quantity: 10,
                            unit: "ชิ้น",
                            stockItem: { name: "คีย์บอร์ด" },
                        },
                    ]),
                );
            prismaMock.stockRequestItem.findMany.mockResolvedValue(
                asNever([
                    { itemId: 40, variantId: 401, quantity: 2 },
                ]),
            );
            const createdRequest = {
                id: 123,
                status: "PENDING_ISSUE",
                projectCode: "PRJ-2569/02",
                note: "ทดสอบเบิก",
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                requester: { name: "ผู้ใช้ 9", email: "user-9@example.com" },
                items: [],
            };
            prismaMock.stockRequest.create.mockResolvedValue(
                asNever(createdRequest),
            );

            const result = await stockService.createRequest(
                {
                    projectCode: "PRJ-2569/02",
                    items: [{ variantId: 401, quantity: 3 }],
                    note: "ทดสอบเบิก",
                },
                commandActor(9),
                requestOptions(),
            );

            expect(result).toEqual({
                request: createdRequest,
                replayed: false,
            });
            expect(prismaMock.stockRequest.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        requestedBy: 9,
                        projectCode: "PRJ-2569/02",
                        note: "ทดสอบเบิก",
                        items: {
                            create: [{ itemId: 40, variantId: 401, quantity: 3 }],
                        },
                    }),
                }),
            );
        });
    });

    describe("cancelRequest", () => {
        it("restores the OWN baseline after a route-time cancel-all grant is revoked", async () => {
            const actor = commandActor(9, "USER");
            prismaMock.userCapabilityGrant.findMany
                .mockResolvedValueOnce(asNever([{
                    userId: 9,
                    capabilityKey: "stock.request.cancel",
                    scope: "ALL",
                }]))
                .mockResolvedValueOnce(asNever([]));
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 9,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));

            const routeTimeAuthorization = await authorization.resolve(
                actor.authorization.authorizationActor,
                "stock.request.cancel",
            );
            expect(routeTimeAuthorization.scopes).toEqual(["ALL"]);

            prismaMock.stockRequest.findUnique.mockResolvedValue(asNever({
                id: 55,
                status: "PENDING_ISSUE",
                requestedBy: 3,
            }));

            await expect(
                stockService.cancelRequest(55, actor, "ถูกยกเลิกสิทธิ์ระหว่างรายการ"),
            ).rejects.toThrow("ไม่มีสิทธิ์ยกเลิกคำขอนี้");
            expect(prismaMock.stockRequest.updateMany).not.toHaveBeenCalled();
        });

        it("denies an inventory write when a route-time inventory grant is revoked", async () => {
            const actor = commandActor(9, "USER");
            prismaMock.userCapabilityGrant.findMany
                .mockResolvedValueOnce(asNever([{
                    userId: 9,
                    capabilityKey: "stock.inventory.manage",
                    scope: "ALL",
                }]))
                .mockResolvedValueOnce(asNever([]));
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 9,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));

            const routeTimeAuthorization = await authorization.resolve(
                actor.authorization.authorizationActor,
                "stock.inventory.manage",
            );
            expect(routeTimeAuthorization.scopes).toEqual(["ALL"]);

            await expect(stockService.createCategory(
                { name: "สิทธิ์ถูกถอน" },
                actor,
            )).rejects.toMatchObject({
                authorizationReason: "NO_APPLICABLE_GRANT",
                statusCode: 403,
            });
            expect(prismaMock.stockCategory.create).not.toHaveBeenCalled();
        });

        it("should reject user cancellation when workforce becomes inactive", async () => {
            prismaMock.user.findUnique.mockResolvedValueOnce(null);

            await expect(
                stockService.cancelRequest(
                    55,
                    commandActor(3),
                    "ผู้เบิกไม่มารับ",
                ),
            ).rejects.toThrow("ไม่มีสิทธิ์ดำเนินการสำหรับสถานะพนักงานปัจจุบัน");

            expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
            expect(prismaMock.stockRequest.findUnique).not.toHaveBeenCalled();
            expect(prismaMock.stockRequest.updateMany).not.toHaveBeenCalled();
        });

        it("should not cancel a request that an issue transaction has already claimed", async () => {
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({ status: "PENDING_ISSUE", requestedBy: 3 }),
            );
            prismaMock.stockRequest.updateMany.mockResolvedValue(
                asNever({ count: 0 }),
            );

            await expect(
                stockService.cancelRequest(55, commandActor(3), "ผู้เบิกไม่มารับ"),
            ).rejects.toThrow("คำขอนี้ถูกดำเนินการแล้ว");

            expect(prismaMock.stockRequest.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 55, status: "PENDING_ISSUE" },
                    data: expect.objectContaining({
                        status: "CANCELLED",
                        cancelReason: "ผู้เบิกไม่มารับ",
                        cancelledById: 3,
                        cancelledAt: expect.any(Date),
                    }),
                }),
            );
            expect(prismaMock.stockRequest.update).not.toHaveBeenCalled();
        });

        it("should cancel only pending issue requests", async () => {
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 3,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    id: 55,
                    status: "PENDING_ISSUE",
                    requestedBy: 3,
                    projectCode: "PRJ-CANCEL",
                    requester: {
                        name: "ผู้ใช้ 3",
                        email: "user-3@example.com",
                        employee: {
                            firstName: "สมชาย",
                            lastName: "ใจดี",
                            nickname: "ชาย",
                        },
                    },
                    items: [{
                        id: 1001,
                        itemId: 10,
                        variantId: 101,
                        quantity: 2,
                        ...requestItemSnapshot("ปากกา", "ด้าม", [
                            { name: "สี", value: "น้ำเงิน" },
                        ]),
                    }],
                }),
            );
            prismaMock.stockRequest.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 55,
                    requestedBy: 3,
                    status: "CANCELLED",
                    projectCode: "PRJ-CANCEL",
                }),
            );

            await stockService.cancelRequest(
                55,
                commandActor(3, "USER"),
                "ผู้เบิกไม่มารับ",
            );

            expect(prismaMock.stockRequest.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 55, status: "PENDING_ISSUE" },
                    data: expect.objectContaining({
                        status: "CANCELLED",
                        cancelReason: "ผู้เบิกไม่มารับ",
                        cancelledById: 3,
                    }),
                }),
            );
            expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        action: "STOCK_REQUEST_CANCEL",
                        entityType: "StockRequest",
                        entityId: 55,
                        details: expect.any(String),
                    }),
                }),
            );
            const auditDetails = JSON.parse(
                prismaMock.auditLog.create.mock.calls[0][0].data.details as string,
            ) as {
                before: Record<string, unknown>;
                after: Record<string, unknown>;
                metadata: Record<string, unknown>;
            };
            expect(auditDetails).toEqual({
                before: { status: "PENDING_ISSUE" },
                after: { status: "CANCELLED" },
                metadata: expect.objectContaining({
                    stockRequestId: 55,
                    projectCode: "PRJ-CANCEL",
                    reason: "ผู้เบิกไม่มารับ",
                    requestId: "req-3",
                    correlationId: "corr-3",
                }),
            });
            expect(formatAuditLogDisplay({
                action: "STOCK_REQUEST_CANCEL",
                entityType: "StockRequest",
                entityId: 55,
                details: auditDetails,
            }).summary).toBe("ยกเลิกคำขอเบิก #55: ผู้เบิกไม่มารับ");
            expect(notificationMocks.createForUser).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 3,
                    type: "STOCK_CANCELLED",
                }),
                prismaMock,
            );
            expect(prismaMock.notificationOutbox.createMany).toHaveBeenCalledWith({
                data: [{
                    type: "STOCK_REQUEST_RESULT_LINE",
                    eventKey: "stock-request:55:CANCELLED:line",
                    payload: expect.stringContaining('"status":"CANCELLED"'),
                }],
                skipDuplicates: true,
            });
            expect(prismaMock.notificationOutbox.createMany).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({ type: "STOCK_REQUEST_RESULT_EMAIL" }),
                    ]),
                }),
            );
        });

        it("should enqueue a result email when an admin cancels a request", async () => {
            prismaMock.userCapabilityGrant.findMany.mockResolvedValueOnce(asNever([{
                userId: 9,
                capabilityKey: "stock.request.cancel",
                scope: "ALL",
            }]));
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-ADMIN-CANCEL", 55),
                    status: "PENDING_ISSUE",
                    items: [{
                        id: 1001,
                        itemId: 10,
                        variantId: 101,
                        quantity: 2,
                        ...requestItemSnapshot("ปากกา", "ด้าม", [
                            { name: "สี", value: "น้ำเงิน" },
                        ]),
                    }],
                }),
            );
            prismaMock.stockRequest.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 55,
                    requestedBy: 3,
                    status: "CANCELLED",
                    projectCode: "PRJ-ADMIN-CANCEL",
                }),
            );

            await stockService.cancelRequest(
                55,
                commandActor(9),
                "มีวัสดุทดแทนแล้ว",
            );

            expect(prismaMock.notificationOutbox.createMany).toHaveBeenCalledWith({
                data: [{
                    type: "STOCK_REQUEST_RESULT_EMAIL",
                    eventKey: "stock-request:55:CANCELLED:email",
                    payload: expect.stringContaining('"status":"CANCELLED"'),
                }],
                skipDuplicates: true,
            });
            const emailOutboxCall = prismaMock.notificationOutbox.createMany.mock
                .calls[0]?.[0] as unknown as {
                data: Array<{ payload: string }>;
            };
            const cancelledPayload = JSON.parse(emailOutboxCall.data[0].payload) as {
                schemaVersion: number;
                requestId: number;
                status: string;
                projectCode: string;
                recipient: { userId: number; name: string; email: string };
                items: Array<{
                    name: string;
                    quantity: number;
                    unit: string;
                    variantLabel?: string;
                }>;
                cancelReason: string | null;
                actedAt: string;
            };
            expect(cancelledPayload).toEqual({
                schemaVersion: 1,
                requestId: 55,
                status: "CANCELLED",
                projectCode: "PRJ-ADMIN-CANCEL",
                recipient: {
                    userId: 3,
                    name: "ผู้ใช้ 3",
                    email: "user-3@example.com",
                },
                items: [{
                    name: "ปากกา",
                    quantity: 2,
                    unit: "ด้าม",
                    variantLabel: "สี: น้ำเงิน",
                }],
                cancelReason: "มีวัสดุทดแทนแล้ว",
                actedAt: (prismaMock.stockRequest.updateMany.mock.calls[0]?.[0]
                    .data as { cancelledAt: Date }).cancelledAt.toISOString(),
            });
        });

        it("should use processor notifications for an explicit USER ALL cancellation of another user's request", async () => {
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 9,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));
            prismaMock.userCapabilityGrant.findMany.mockResolvedValueOnce(
                asNever([{
                    userId: 9,
                    capabilityKey: "stock.request.cancel",
                    scope: "ALL",
                }]),
            );
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-USER-ALL-CANCEL", 55),
                    status: "PENDING_ISSUE",
                    items: [{
                        id: 1001,
                        itemId: 10,
                        variantId: 101,
                        quantity: 2,
                        ...requestItemSnapshot("ปากกา", "ด้าม"),
                    }],
                }),
            );
            prismaMock.stockRequest.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 55,
                    requestedBy: 3,
                    status: "CANCELLED",
                    projectCode: "PRJ-USER-ALL-CANCEL",
                }),
            );

            await stockService.cancelRequest(
                55,
                commandActor(9, "USER"),
                "ยกเลิกแทนผู้เบิก",
            );

            expect(prismaMock.notificationOutbox.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            type: "STOCK_REQUEST_RESULT_EMAIL",
                        }),
                    ]),
                }),
            );
            expect(notificationMocks.createForUsers).not.toHaveBeenCalled();
        });

        it("should enqueue a cancelled result email with a null reason", async () => {
            prismaMock.userCapabilityGrant.findMany.mockResolvedValueOnce(asNever([{
                userId: 9,
                capabilityKey: "stock.request.cancel",
                scope: "ALL",
            }]));
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({
                    ...requestResultSnapshotFields("PRJ-ADMIN-CANCEL-NO-REASON", 55),
                    status: "PENDING_ISSUE",
                    items: [{
                        id: 1001,
                        itemId: 10,
                        variantId: 101,
                        quantity: 1,
                        ...requestItemSnapshot("ปากกา", "ด้าม"),
                    }],
                }),
            );
            prismaMock.stockRequest.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 55,
                    requestedBy: 3,
                    status: "CANCELLED",
                    projectCode: "PRJ-ADMIN-CANCEL-NO-REASON",
                }),
            );

            await stockService.cancelRequest(
                55,
                commandActor(9),
                undefined,
            );

            const emailOutboxCall = prismaMock.notificationOutbox.createMany.mock
                .calls[0]?.[0] as unknown as {
                data: Array<{ payload: string }>;
            };
            const cancelledPayload = JSON.parse(emailOutboxCall.data[0].payload) as {
                cancelReason: string | null;
            };
            expect(cancelledPayload.cancelReason).toBeNull();
        });

        it("should reject when non-admin tries to cancel another user's request", async () => {
            prismaMock.user.findUnique.mockResolvedValueOnce(asNever({
                id: 3,
                employeeId: 100,
                role: "USER",
                isActive: true,
                deletedAt: null,
                employee: {
                    id: 100,
                    status: "ACTIVE",
                    deletedAt: null,
                },
            }));
            prismaMock.stockRequest.findUnique.mockResolvedValue(
                asNever({ status: "PENDING_ISSUE", requestedBy: 8 }),
            );

            await expect(
                stockService.cancelRequest(
                    55,
                    commandActor(3, "USER"),
                    null,
                ),
            ).rejects.toThrow("ไม่มีสิทธิ์ยกเลิกคำขอนี้");
            expect(prismaMock.stockRequest.update).not.toHaveBeenCalled();
        });
    });

    describe("updateItem", () => {
        it("should reject deactivating an item with a pending stock request", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 30,
                    sku: "SKU-30",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [],
                }),
            );
            prismaMock.stockItemVariant.findFirst.mockResolvedValue(
                asNever({ id: 301 }),
            );
            prismaMock.stockItem.update.mockResolvedValue(
                asNever({
                    id: 30,
                    sku: "SKU-30",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: false,
                }),
            );
            prismaMock.stockRequestItem.findFirst.mockResolvedValue(
                asNever({ id: 900, itemId: 30 }),
            );

            await expect(
                stockService.updateItem(
                    30,
                    { isActive: false },
                    commandActor(7),
                    "STOCK_ITEM_DELETE",
                ),
            ).rejects.toThrow("คำขอรอจ่าย");
            expect(prismaMock.stockItem.update).not.toHaveBeenCalled();
        });

        it("should reject removing a variant with a pending stock request", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 31,
                    sku: "SKU-31",
                    unit: "ชิ้น",
                    quantity: 8,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    { id: 311, sku: "SKU-31-A", imageUrl: null, isActive: true },
                    { id: 312, sku: "SKU-31-B", imageUrl: null, isActive: true },
                ]),
            );
            prismaMock.stockItem.update.mockResolvedValue(
                asNever({ id: 31, sku: "SKU-31", imageUrl: null }),
            );
            prismaMock.stockItemVariant.updateMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockRequestItem.findFirst.mockResolvedValue(
                asNever({ id: 901, variantId: 312 }),
            );

            await expect(
                stockService.updateItem(31, {
                    variants: [{
                        id: 311,
                        expectedQuantity: 8,
                        unit: "ชิ้น",
                        quantity: 8,
                        minStock: 1,
                        attributes: [],
                    }],
                }, commandActor(7)),
            ).rejects.toThrow("คำขอรอจ่าย");
            expect(prismaMock.stockItemVariant.update).not.toHaveBeenCalled();
        });

        it("should retry P2034 and lock the parent before its variants", async () => {
            prismaMock.$transaction.mockRejectedValueOnce({ code: "P2034" });
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 24,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [{ id: 241, quantity: 5, minStock: 1 }],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{ id: 241, sku: "SKU-24-A", imageUrl: null, isActive: true }]),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(
                    asNever({ id: 24, sku: "SKU-24", imageUrl: null }),
                )
                .mockResolvedValueOnce(asNever({ id: 24 }));
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({ id: 24, variants: [] }),
            );

            await stockService.updateItem(24, {
                variants: [{
                    id: 241,
                    expectedQuantity: 5,
                    sku: "SKU-24-A",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    attributes: [],
                }],
            }, commandActor(7));

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
            expect(prismaMock.$transaction).toHaveBeenLastCalledWith(
                expect.any(Function),
                {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            expect(prismaMock.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
                prismaMock.$queryRaw.mock.invocationCallOrder[1],
            );
            expect(prismaMock.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
                prismaMock.stockItem.update.mock.invocationCallOrder[0],
            );
            expect(prismaMock.stockItem.update.mock.invocationCallOrder[0]).toBeLessThan(
                prismaMock.stockItemVariant.updateMany.mock.invocationCallOrder[0],
            );
        });

        it("should reduce an existing variant from 5 to 0 without writing parent inventory", async () => {
            prismaMock.stockItem.findUniqueOrThrow
                .mockResolvedValueOnce(asNever({
                    id: 24,
                    name: "ปากกา",
                    description: null,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    categoryId: 4,
                    isActive: true,
                    variants: [{
                        id: 241,
                        sku: "SKU-24-A",
                        unit: "ชิ้น",
                        quantity: 5,
                        minStock: 1,
                        imageUrl: null,
                        isActive: true,
                    }],
                }))
                .mockResolvedValueOnce(asNever({
                    id: 24,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                }))
                .mockResolvedValueOnce(asNever({
                    id: 24,
                    name: "ปากกา",
                    description: null,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 0,
                    minStock: 1,
                    imageUrl: null,
                    categoryId: 4,
                    isActive: true,
                    variants: [{
                        id: 241,
                        sku: "SKU-24-A",
                        unit: "ชิ้น",
                        quantity: 0,
                        minStock: 1,
                        imageUrl: null,
                        isActive: true,
                    }],
                }));
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{ id: 241, sku: "SKU-24-A", imageUrl: null, isActive: true }]),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(asNever({ id: 24, sku: "SKU-24", imageUrl: null }))
                .mockResolvedValueOnce(asNever({ id: 24 }));
            prismaMock.stockItemVariant.aggregate.mockResolvedValue(
                asNever({ _sum: { quantity: 0, minStock: 1 } }),
            );
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({ id: 24, variants: [] }),
            );
            prismaMock.stockTransaction.create.mockResolvedValue(asNever({ id: 901 }));

            await stockService.updateItem(24, {
                variants: [{ id: 241, expectedQuantity: 5, sku: "SKU-24-A", unit: "ชิ้น", quantity: 0, minStock: 1, attributes: [] }],
            }, commandActor(7));

            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ id: 241, quantity: 5 }),
                    data: expect.objectContaining({ quantity: { increment: -5 } }),
                }),
            );
            expect(prismaMock.stockTransaction.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ itemId: 24, variantId: 241, type: "OUT", quantity: -5 }),
                select: { id: true },
            });
            expect(prismaMock.stockItemVariant.aggregate).not.toHaveBeenCalled();
            expectNoParentInventoryUpdate();
            expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(2);
            expect(prismaMock.auditLog.create).toHaveBeenNthCalledWith(2, {
                data: expect.objectContaining({
                    entityType: "StockVariant",
                    entityId: 241,
                    details: expect.stringContaining('"transactionIds":[901]'),
                }),
            });
            const variantAuditDetails = JSON.parse(
                prismaMock.auditLog.create.mock.calls[1][0].data.details as string,
            ) as Record<string, unknown>;
            const variantDisplay = formatAuditLogDisplay({
                action: "STOCK_ITEM_UPDATE",
                entityType: "StockVariant",
                entityId: 241,
                details: variantAuditDetails,
            });
            expect(variantDisplay.summary).toContain("แก้ไขรายการย่อย “ปากกา / SKU-24-A”");
            expect(variantDisplay.summary).toContain("จำนวนคงเหลือ: 5 → 0");
        });

        it("should reject a stale variant update when updateMany changes no rows", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 24,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [{ id: 241, quantity: 5, minStock: 1 }],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{ id: 241, sku: "SKU-24-A", imageUrl: null, isActive: true }]),
            );
            prismaMock.stockItem.update.mockResolvedValueOnce(
                asNever({ id: 24, sku: "SKU-24", imageUrl: null }),
            );
            prismaMock.stockItemVariant.updateMany.mockResolvedValueOnce(asNever({ count: 0 }));

            await expect(stockService.updateItem(24, {
                variants: [{ id: 241, expectedQuantity: 5, unit: "ชิ้น", quantity: 0, minStock: 1, attributes: [] }],
            }, commandActor(7))).rejects.toThrow("ยอดคงเหลือของรายการย่อยเปลี่ยนแปลงแล้ว");

            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
            expect(prismaMock.stockItemVariant.aggregate).not.toHaveBeenCalled();
        });

        it("should not create a stock transaction when the quantity delta is zero", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 24,
                    sku: "SKU-24",
                    unit: "ชิ้น",
                    quantity: 5,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [{ id: 241, quantity: 5, minStock: 1 }],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([{ id: 241, sku: "SKU-24-A", imageUrl: null, isActive: true }]),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(asNever({ id: 24, sku: "SKU-24", imageUrl: null }))
                .mockResolvedValueOnce(asNever({ id: 24 }));
            prismaMock.stockItem.findUnique.mockResolvedValue(asNever({ id: 24, variants: [] }));

            await stockService.updateItem(24, {
                variants: [{ id: 241, expectedQuantity: 5, unit: "ชิ้น", quantity: 5, minStock: 1, attributes: [] }],
            }, commandActor(7));

            expect(prismaMock.stockTransaction.create).not.toHaveBeenCalled();
        });
        it("should adjust existing variants without synchronizing parent inventory", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 25,
                    sku: "SKU-25",
                    unit: "ชิ้น",
                    quantity: 10,
                    minStock: 3,
                    imageUrl: null,
                    isActive: true,
                    variants: [
                        { id: 251, quantity: 8, minStock: 2 },
                        { id: 252, quantity: 15, minStock: 3 },
                    ],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    { id: 251, sku: "SKU-25-A", imageUrl: null },
                    { id: 252, sku: "SKU-25-B", imageUrl: null },
                ]),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(
                    asNever({
                        id: 25,
                        sku: "SKU-25",
                        imageUrl: null,
                    }),
                )
                .mockResolvedValueOnce(asNever({ id: 25 }));
            prismaMock.stockItemVariant.aggregate.mockResolvedValue(
                asNever({ _sum: { quantity: 15, minStock: 5 } }),
            );
            prismaMock.stockItemVariant.update.mockResolvedValue(asNever({ id: 251 }));
            prismaMock.stockVariantAttributeValue.deleteMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockAttribute.upsert.mockResolvedValue(
                asNever({ id: 1 }),
            );
            prismaMock.stockAttributeValue.upsert.mockResolvedValue(
                asNever({ id: 11 }),
            );
            prismaMock.stockVariantAttributeValue.create.mockResolvedValue(
                asNever({ variantId: 251, attributeValueId: 11 }),
            );
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({ id: 25, variants: [] }),
            );

            await stockService.updateItem(25, {
                variants: [
                    {
                        id: 251,
                        expectedQuantity: 10,
                        sku: "SKU-25-A",
                        unit: "ชิ้น",
                        quantity: 8,
                        minStock: 2,
                        attributes: [{ name: "สี", value: "แดง" }],
                    },
                    {
                        id: 252,
                        expectedQuantity: 10,
                        sku: "SKU-25-B",
                        unit: "ชิ้น",
                        quantity: 15,
                        minStock: 3,
                        attributes: [{ name: "สี", value: "น้ำเงิน" }],
                    },
                ],
            }, commandActor(7));

            expect(prismaMock.stockItem.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 25 },
                    data: expect.not.objectContaining({ quantity: expect.any(Number) }),
                }),
            );
            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    where: expect.objectContaining({ id: 251, quantity: 10 }),
                    data: expect.objectContaining({ quantity: { increment: -2 } }),
                }),
            );
            expect(prismaMock.stockItemVariant.updateMany).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    where: expect.objectContaining({ id: 252, quantity: 10 }),
                    data: expect.objectContaining({ quantity: { increment: 5 } }),
                }),
            );
            expect(prismaMock.stockTransaction.create).toHaveBeenCalledTimes(2);
            expect(prismaMock.stockItemVariant.aggregate).not.toHaveBeenCalled();
            expectNoParentInventoryUpdate();
        });

        it("should create new variants and soft-delete removed referenced variants", async () => {
            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 26,
                    sku: "SKU-26",
                    unit: "ชิ้น",
                    quantity: 8,
                    minStock: 2,
                    imageUrl: null,
                    isActive: false,
                    variants: [
                        { id: 261, quantity: 2, minStock: 1 },
                        { id: 263, quantity: 4, minStock: 2 },
                    ],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever([
                    { id: 261, sku: "SKU-26-A", imageUrl: null, quantity: 2, isActive: true },
                    { id: 262, sku: "SKU-26-B", imageUrl: null, quantity: 0, isActive: true },
                ]),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(
                    asNever({
                        id: 26,
                        sku: "SKU-26",
                        imageUrl: null,
                        isActive: false,
                    }),
                )
                .mockResolvedValueOnce(asNever({ id: 26 }));
            prismaMock.stockItemVariant.update.mockResolvedValue(asNever({ id: 261 }));
            prismaMock.stockItemVariant.create.mockResolvedValueOnce(
                asNever({ id: 263 }),
            );
            prismaMock.stockVariantAttributeValue.deleteMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockAttribute.upsert.mockResolvedValue(asNever({ id: 1 }));
            prismaMock.stockAttributeValue.upsert.mockResolvedValue(
                asNever({ id: 11 }),
            );
            prismaMock.stockVariantAttributeValue.create.mockResolvedValue(
                asNever({ variantId: 263, attributeValueId: 11 }),
            );
            prismaMock.stockTransaction.findFirst.mockResolvedValue(
                asNever({ id: 1 }),
            );
            prismaMock.stockRequestItem.findFirst.mockResolvedValue(null as never);
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({ id: 26, variants: [] }),
            );

            await stockService.updateItem(26, {
                isActive: false,
                variants: [
                    {
                        id: 261,
                        expectedQuantity: 2,
                        sku: "SKU-26-A",
                        unit: "ชิ้น",
                        quantity: 2,
                        minStock: 1,
                        attributes: [{ name: "สี", value: "แดง" }],
                    },
                    {
                        unit: "ชิ้น",
                        quantity: 4,
                        minStock: 2,
                        attributes: [{ name: "สี", value: "เขียว" }],
                    },
                ],
            }, commandActor(7));

            expect(prismaMock.stockItemVariant.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        stockItemId: 26,
                        quantity: 4,
                        minStock: 2,
                        isActive: true,
                    }),
                }),
            );
            expect(prismaMock.stockTransaction.upsert).toHaveBeenCalledWith({
                where: { openingBalanceKey: "stock-variant:263" },
                update: {},
                create: {
                    itemId: 26,
                    variantId: 263,
                    type: "OPENING_BALANCE",
                    quantity: 4,
                    note: "ยอดตั้งต้นสต็อก",
                    performedBy: 7,
                    openingBalanceKey: "stock-variant:263",
                },
                select: { id: true },
            });
            expect(prismaMock.stockItemVariant.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 262 },
                    data: { isActive: false },
                }),
            );
            expect(prismaMock.stockItemVariant.updateMany).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { stockItemId: 26 },
                    data: { isActive: false },
                }),
            );
        });

        it("should skip inactive variant sku when auto-creating the eleventh variant", async () => {
            const existingVariants = Array.from({ length: 11 }, (_, index) => ({
                id: 270 + index,
                sku: `SKU-27-V${index + 1}`,
                imageUrl: null,
                quantity: index === 10 ? 0 : 1,
                isActive: index < 10,
            }));
            const submittedVariants = existingVariants
                .slice(0, 10)
                .map((variant) => ({
                    id: variant.id,
                    expectedQuantity: 1,
                    sku: variant.sku,
                    unit: "ชิ้น",
                    quantity: 1,
                    minStock: 1,
                    attributes: [{ name: "ลำดับ", value: String(variant.id) }],
                }));

            prismaMock.stockItem.findUniqueOrThrow.mockResolvedValue(
                asNever({
                    id: 27,
                    sku: "SKU-27",
                    unit: "ชิ้น",
                    quantity: 10,
                    minStock: 1,
                    imageUrl: null,
                    isActive: true,
                    variants: [
                        ...submittedVariants.map((variant) => ({
                            id: variant.id,
                            quantity: variant.quantity,
                            minStock: variant.minStock,
                        })),
                        { id: 281, quantity: 1, minStock: 1 },
                    ],
                }),
            );
            prismaMock.stockItemVariant.findMany.mockResolvedValue(
                asNever(existingVariants),
            );
            prismaMock.stockItem.update
                .mockResolvedValueOnce(
                    asNever({
                        id: 27,
                        sku: "SKU-27",
                        imageUrl: null,
                    }),
                )
                .mockResolvedValueOnce(asNever({ id: 27 }));
            prismaMock.stockItemVariant.update.mockResolvedValue(asNever({ id: 270 }));
            prismaMock.stockItemVariant.create.mockResolvedValueOnce(
                asNever({ id: 281 }),
            );
            prismaMock.stockVariantAttributeValue.deleteMany.mockResolvedValue(
                asNever({ count: 1 }),
            );
            prismaMock.stockAttribute.upsert.mockResolvedValue(asNever({ id: 1 }));
            prismaMock.stockAttributeValue.upsert.mockResolvedValue(
                asNever({ id: 11 }),
            );
            prismaMock.stockVariantAttributeValue.create.mockResolvedValue(
                asNever({ variantId: 281, attributeValueId: 11 }),
            );
            prismaMock.stockTransaction.findFirst.mockResolvedValue(
                asNever({ id: 1 }),
            );
            prismaMock.stockRequestItem.findFirst.mockResolvedValue(null as never);
            prismaMock.stockItem.findUnique.mockResolvedValue(
                asNever({ id: 27, variants: [] }),
            );

            await stockService.updateItem(27, {
                variants: [
                    ...submittedVariants,
                    {
                        unit: "ชิ้น",
                        quantity: 1,
                        minStock: 1,
                        attributes: [{ name: "ลำดับ", value: "ใหม่" }],
                    },
                ],
            }, commandActor(7));

            expect(prismaMock.stockItemVariant.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        stockItemId: 27,
                        sku: "SKU-27-V12",
                    }),
                }),
            );
        });
    });
});
