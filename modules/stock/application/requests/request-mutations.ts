import {
    StockReferenceType,
    StockRequestStatus,
    type Prisma,
} from "@prisma/client";
import { defineStockAuditDetails } from "../../domain/audit-details";
import { prisma } from "@/lib/db/prisma";
import {
    hasPrismaErrorCode,
    runReadCommittedTransaction,
    runSerializableTransaction,
} from "@/lib/db/transaction";
import { createStockCommandAudit } from "../../infrastructure/persistence/command-audit";
import {
    createNewStockRequest,
    type StockRequestWithDetails,
} from "./request-creation";
import {
    assertMatchingRequestHash,
    createStockRequestHash,
} from "./request-idempotency";
import {
    buildVariantLabel,
    enqueueStockRequestResultLine,
    enqueueStockRequestResultEmail,
    notifyStockRequestProcessorsRequestCancelledByRequester,
    notifyStockRequestResult,
    persistLowStockNotifications,
} from "../../infrastructure/notifications/notifications";
import {
    buildStockRequestResultEmailPayload,
    stockRequestResultEmailSelect,
} from "../../infrastructure/notifications/notification-payloads";
import type {
    CreateRequestInput,
} from "../../schemas/stock";
import {
    buildRequestInclude,
} from "../../infrastructure/persistence/shared";
import { lockStockInventoryRows } from "../../infrastructure/persistence/locks";
import type {
    IssueRequestResult,
    LowStockAlertCandidate,
    StockCancellationNotificationMode,
} from "../../domain/types";
import type {
    StockAuthorizedCommandActor,
    StockCapabilityAuthorization,
} from "../authorization";
import { resolveStockCapabilityInTransaction } from "../authorization";
import { getUserDisplayName } from "@/shared/identity/display";

export type CreateStockRequestResult = {
    request: StockRequestWithDetails;
    replayed: boolean;
};

type CreateRequestOptions = {
    idempotencyKey: string;
};

function buildVariantLowStockAlerts(
    variants: Array<{
        id: number;
        stockItemId: number;
        sku: string;
        unit: string;
        quantity: number;
        minStock: number;
        stockItem: { name: string };
        attributeValues: Array<{
            attributeValue: {
                value: string;
                attribute: { name: string };
            };
        }>;
    }>,
    decrementedByVariantId: Map<number, { quantity: number }>,
): LowStockAlertCandidate[] {
    return variants.flatMap((variant) => {
        const decrementedQuantity =
            decrementedByVariantId.get(variant.id)?.quantity ?? 0;
        const nextQuantity = variant.quantity - decrementedQuantity;

        if (
            decrementedQuantity <= 0 ||
            variant.quantity <= variant.minStock ||
            nextQuantity > variant.minStock
        ) {
            return [];
        }

        return [{
            itemId: variant.stockItemId,
            variantId: variant.id,
            itemName: variant.stockItem.name,
            variantSku: variant.sku,
            variantLabel: buildVariantLabel(variant.attributeValues) ?? variant.sku,
            quantity: nextQuantity,
            minStock: variant.minStock,
            unit: variant.unit,
        }];
    });
}

/** Locks every requested item. Unknown ids are left to the request validation. */
async function lockRequestedInventory(
    tx: Prisma.TransactionClient,
    items: CreateRequestInput["items"],
): Promise<void> {
    const itemIds = items.flatMap(({ itemId }) => itemId ?? []);
    const variantIds = items.flatMap(({ variantId }) => variantId ?? []);
    // A variant never moves to another item, so its parent can be read before the lock.
    const variants = variantIds.length
        ? await tx.stockItemVariant.findMany({
              where: { id: { in: variantIds } },
              select: { stockItemId: true },
          })
        : [];

    await lockStockInventoryRows(tx, [
        ...itemIds,
        ...variants.map(({ stockItemId }) => stockItemId),
    ]);
}

export async function createRequest(
    data: CreateRequestInput,
    actor: StockAuthorizedCommandActor,
    options: CreateRequestOptions,
): Promise<CreateStockRequestResult> {
    const requestHash = createStockRequestHash(data);
    const idempotencyWhere = {
        requestedBy_idempotencyKey: {
            requestedBy: actor.id,
            idempotencyKey: options.idempotencyKey,
        },
    };

    try {
        // The inventory lock and READ COMMITTED belong together. SERIALIZABLE makes concurrent
        // requests deadlock on the pending reservations, even for different items; without the
        // lock, READ COMMITTED lets them reserve the same stock twice.
        return await runReadCommittedTransaction(async (tx) => {
            await resolveStockCapabilityInTransaction(
                tx,
                actor,
                "stock.request.create",
                { requestedScope: "mine" },
            );

            const existingRequest = await tx.stockRequest.findUnique({
                where: idempotencyWhere,
                include: buildRequestInclude(),
            });
            if (existingRequest) {
                return {
                    request: assertMatchingRequestHash(existingRequest, requestHash),
                    replayed: true,
                };
            }

            await lockRequestedInventory(tx, data.items);
            const request = await createNewStockRequest(tx, data, actor, {
                idempotencyKey: options.idempotencyKey,
                requestHash,
            });
            return { request, replayed: false };
        });
    } catch (error) {
        if (!hasPrismaErrorCode(error, "P2002")) {
            throw error;
        }

        const existingRequest = await prisma.stockRequest.findUnique({
            where: idempotencyWhere,
            include: buildRequestInclude(),
        });
        if (!existingRequest) {
            throw error;
        }

        return {
            request: assertMatchingRequestHash(existingRequest, requestHash),
            replayed: true,
        };
    }
}

export async function issueRequest(
    requestId: number,
    actor: StockAuthorizedCommandActor,
): Promise<IssueRequestResult<{ id: number; requestedBy: number }>> {
    return runSerializableTransaction(async (tx) => {
        await resolveStockCapabilityInTransaction(
            tx,
            actor,
            "stock.request.process",
            { requestedScope: "all" },
        );
        const issuedAt = new Date();
        const claimedRequest = await tx.stockRequest.updateMany({
            where: {
                id: requestId,
                status: StockRequestStatus.PENDING_ISSUE,
            },
            data: {
                status: StockRequestStatus.ISSUED,
                issuedById: actor.id,
                issuedAt,
                cancelReason: null,
                cancelledById: null,
                cancelledAt: null,
            },
        });

        if (claimedRequest.count === 0) {
            const existingRequest = await tx.stockRequest.findUnique({
                where: { id: requestId },
                select: { status: true },
            });
            if (!existingRequest) {
                throw new Error("ไม่พบคำขอเบิก");
            }
            throw new Error("คำขอนี้ถูกดำเนินการแล้ว");
        }

        const request = await tx.stockRequest.findUnique({
            where: { id: requestId },
            select: stockRequestResultEmailSelect,
        });

        if (!request) {
            throw new Error("ไม่พบคำขอเบิก");
        }

        const validatedRequestItems = request.items.map((requestItem) => {
            const { variantId } = requestItem;
            if (variantId === null) {
                throw new Error(
                    "คำขอรอจ่ายมีรายการย่อยที่ยังไม่ได้ระบุ กรุณาสร้างคำขอใหม่",
                );
            }

            return { ...requestItem, variantId };
        });
        await lockStockInventoryRows(
            tx,
            validatedRequestItems.map((item) => item.itemId),
        );
        const requestedQtyByVariantId = new Map<
            number,
            { itemId: number; quantity: number }
        >();
        const requestedQtyByItemId = new Map<number, number>();

        for (const requestItem of validatedRequestItems) {
            const existing = requestedQtyByVariantId.get(requestItem.variantId);
            requestedQtyByVariantId.set(requestItem.variantId, {
                itemId: requestItem.itemId,
                quantity: (existing?.quantity ?? 0) + requestItem.quantity,
            });
            requestedQtyByItemId.set(
                requestItem.itemId,
                (requestedQtyByItemId.get(requestItem.itemId) ?? 0) + requestItem.quantity,
            );
        }

        const items = await tx.stockItem.findMany({
            where: { id: { in: Array.from(requestedQtyByItemId.keys()) } },
            select: {
                id: true,
                isActive: true,
            },
        });
        const variants = await tx.stockItemVariant.findMany({
            where: { id: { in: Array.from(requestedQtyByVariantId.keys()) } },
            select: {
                id: true,
                stockItemId: true,
                sku: true,
                unit: true,
                quantity: true,
                minStock: true,
                isActive: true,
                stockItem: { select: { name: true, sku: true, isActive: true } },
                attributeValues: {
                    select: {
                        attributeValue: {
                            select: {
                                value: true,
                                attribute: { select: { name: true } },
                            },
                        },
                    },
                },
            },
        });
        const lowStockAlerts =
            buildVariantLowStockAlerts(variants, requestedQtyByVariantId);
        const itemById = new Map(items.map((item) => [item.id, item]));
        const variantById = new Map(variants.map((variant) => [variant.id, variant]));
        const requestedVariantEntries = Array.from(
            requestedQtyByVariantId.entries(),
        ).sort(([leftVariantId], [rightVariantId]) => leftVariantId - rightVariantId);

        for (const [variantId, requestItem] of requestedVariantEntries) {
            const variant = variantById.get(variantId);
            const item = itemById.get(requestItem.itemId);
            if (
                !variant ||
                !item ||
                variant.stockItemId !== requestItem.itemId ||
                item.isActive === false ||
                variant.isActive === false ||
                variant.stockItem.isActive === false
            ) {
                throw new Error(
                    "ไม่สามารถจ่ายคำขอที่อ้างถึงวัสดุหรือรายการย่อยที่ปิดใช้งานแล้ว",
                );
            }
        }

        for (const [variantId, requestItem] of requestedVariantEntries) {
            const variant = variantById.get(variantId);
            if (!variant) {
                throw new Error("ไม่พบรายการย่อยของวัสดุ");
            }
            if (variant.quantity < requestItem.quantity) {
                throw new Error(
                    `${variant.stockItem.name} มีไม่เพียงพอ (คงเหลือ: ${variant.quantity} ${variant.unit})`,
                );
            }
        }

        for (const [variantId, requestItem] of requestedVariantEntries) {
            const updatedVariant = await tx.stockItemVariant.updateMany({
                where: {
                    id: variantId,
                    quantity: { gte: requestItem.quantity },
                },
                data: { quantity: { decrement: requestItem.quantity } },
            });

            if (updatedVariant.count === 0) {
                const variant = await tx.stockItemVariant.findUnique({
                    where: { id: variantId },
                    select: {
                        unit: true,
                        quantity: true,
                        stockItem: { select: { name: true } },
                    },
                });
                if (!variant) {
                    throw new Error("ไม่พบรายการย่อยของวัสดุ");
                }
                throw new Error(
                    `${variant.stockItem.name} มีไม่เพียงพอ (คงเหลือ: ${variant.quantity} ${variant.unit})`,
                );
            }
        }

        const transactionIds: number[] = [];
        for (const requestItem of validatedRequestItems) {
            const transaction = await tx.stockTransaction.create({
                data: {
                    itemId: requestItem.itemId,
                    variantId: requestItem.variantId,
                    type: "OUT",
                    quantity: -requestItem.quantity,
                    note: `จ่ายตามคำขอ #${requestId}`,
                    performedBy: actor.id,
                    stockRequestId: requestId,
                    stockRequestItemId: requestItem.id,
                    referenceType: StockReferenceType.STOCK_REQUEST,
                    referenceId: String(requestId),
                },
                select: { id: true },
            });
            transactionIds.push(transaction.id);
        }

        await createStockCommandAudit(
            tx,
            "STOCK_REQUEST_ISSUE",
            requestId,
            actor,
            defineStockAuditDetails("STOCK_REQUEST_ISSUE", {
                before: { status: StockRequestStatus.PENDING_ISSUE },
                after: { status: StockRequestStatus.ISSUED },
                metadata: {
                    stockRequestId: requestId,
                    projectCode: request.projectCode,
                    variantIds: requestedVariantEntries.map(([variantId]) => variantId),
                    transactionIds,
                    lines: requestedVariantEntries.map(
                        ([variantId, requestItem]) => {
                            const variant = variantById.get(variantId);

                            return {
                                itemId: requestItem.itemId,
                                itemName: variant?.stockItem.name
                                    ?? "ไม่ทราบชื่อวัสดุ",
                                sku: variant?.stockItem.sku ?? variant?.sku
                                    ?? "ไม่ทราบรหัส",
                                variantId,
                                ...(variant
                                    ? {
                                          variantLabel:
                                              buildVariantLabel(variant.attributeValues)
                                              ?? variant.sku,
                                          unit: variant.unit,
                                      }
                                    : { unit: "" }),
                                quantity: requestItem.quantity,
                                variantQuantityBefore: variant?.quantity,
                                variantQuantityAfter:
                                    variant === undefined
                                        ? undefined
                                        : variant.quantity - requestItem.quantity,
                            };
                        },
                    ),
                },
            }),
        );
        await notifyStockRequestResult(
            requestId,
            request.requestedBy,
            true,
            null,
            tx,
        );
        await persistLowStockNotifications(lowStockAlerts, tx);
        const resultPayload = buildStockRequestResultEmailPayload(
            request,
            "ISSUED",
            null,
            issuedAt,
        );
        await enqueueStockRequestResultEmail(
            resultPayload,
            tx,
        );
        await enqueueStockRequestResultLine(
            resultPayload,
            tx,
        );

        return {
            request: {
                id: requestId,
                requestedBy: request.requestedBy,
            },
            lowStockAlerts,
        };
    });
}

export async function cancelRequest(
    requestId: number,
    actor: StockAuthorizedCommandActor,
    reason?: string | null,
): Promise<Prisma.StockRequestGetPayload<Record<string, never>>> {
    return runSerializableTransaction(async (tx) => {
        const authorization = await resolveStockCapabilityInTransaction(
            tx,
            actor,
            "stock.request.cancel",
            { requestedScope: "all" },
        );
        const canCancelAnyRequest = authorization.scopes.includes("ALL");

        const request = await tx.stockRequest.findUnique({
            where: { id: requestId },
            select: stockRequestResultEmailSelect,
        });

        if (!request) {
            throw new Error("ไม่พบคำขอเบิก");
        }
        if (request.status !== "PENDING_ISSUE") {
            throw new Error("คำขอนี้ถูกดำเนินการแล้ว");
        }
        if (!canCancelAnyRequest && request.requestedBy !== actor.id) {
            throw new Error("ไม่มีสิทธิ์ยกเลิกคำขอนี้");
        }
        const notificationMode = resolveCancellationNotificationMode(
            authorization,
            actor.id,
            request.requestedBy,
        );

        const cancelledAt = new Date();
        const cancelledRequest = await tx.stockRequest.updateMany({
            where: {
                id: requestId,
                status: StockRequestStatus.PENDING_ISSUE,
            },
            data: {
                status: StockRequestStatus.CANCELLED,
                cancelReason: reason ?? null,
                cancelledById: actor.id,
                cancelledAt,
            },
        });

        if (cancelledRequest.count === 0) {
            const existingRequest = await tx.stockRequest.findUnique({
                where: { id: requestId },
                select: { id: true },
            });
            if (!existingRequest) {
                throw new Error("ไม่พบคำขอเบิก");
            }
            throw new Error("คำขอนี้ถูกดำเนินการแล้ว");
        }

        const updated = await tx.stockRequest.findUniqueOrThrow({
            where: { id: requestId },
        });
        await createStockCommandAudit(
            tx,
            "STOCK_REQUEST_CANCEL",
            requestId,
            actor,
            defineStockAuditDetails("STOCK_REQUEST_CANCEL", {
                before: { status: request.status },
                after: { status: StockRequestStatus.CANCELLED },
                metadata: {
                    stockRequestId: requestId,
                    projectCode: request.projectCode,
                    reason: reason ?? null,
                },
            }),
        );
        await notifyStockRequestResult(
            requestId,
            updated.requestedBy,
            false,
            reason,
            tx,
        );
        const resultPayload = buildStockRequestResultEmailPayload(
            request,
            "CANCELLED",
            reason ?? null,
            cancelledAt,
        );
        if (notificationMode === "REQUESTER") {
            await notifyStockRequestProcessorsRequestCancelledByRequester(
                requestId,
                getUserDisplayName(request.requester),
                tx,
            );
        } else {
            await enqueueStockRequestResultEmail(
                resultPayload,
                tx,
            );
        }
        await enqueueStockRequestResultLine(resultPayload, tx);

        return updated;
    });
}

function resolveCancellationNotificationMode(
    authorization: StockCapabilityAuthorization,
    actorId: number,
    requestedBy: number,
): StockCancellationNotificationMode {
    if (requestedBy === actorId) return "REQUESTER";
    return authorization.scopes.includes("ALL")
        ? "PROCESSOR"
        : "REQUESTER";
}
