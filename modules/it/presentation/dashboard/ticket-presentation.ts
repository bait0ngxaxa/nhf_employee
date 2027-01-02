import {
    getITTicketAutoCloseAt,
    IT_OPERATOR_QUEUE_MAX_LIMIT,
    IT_TICKET_ACTIVITY_ACTOR_SIDES,
    IT_TICKET_STATUS_LABELS,
    IT_TICKET_PRIORITY_LABELS,
    IT_TICKET_TYPE_LABELS,
    type ITTicketCommentSubmission,
    type ITTicketAttachmentSummary,
    type ITTicketActivityActorSide,
    type ITTicketActivityItem,
    type ITTicketActivityPage,
    type ITTicketConversationItem,
    type ITTicketConversationPage,
    type ITAssignableOperator,
    type ITOperatorQueueViewCounts,
    type ITOperatorReferenceData,
    type ITOperatorTicket,
    type ITOperatorTicketList,
    type ITOperatorTicketMutationSnapshot,
    type ITRequesterTicket,
    type ITRequesterTicketDetail,
    type ITRequesterTicketList,
    type ITOperatorTicketDetail,
} from "../../contracts";
import type { ITTicketPriority, ITTicketStatus, ITTicketType } from "@prisma/client";

export const IT_TICKET_STATUS_STYLES: Readonly<Record<ITTicketStatus, string>> = {
    OPEN: "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
    IN_PROGRESS: "bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200",
    WAITING_REQUESTER: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
    RESOLVED: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100",
    CLOSED: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
    CANCELLED: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
};

export const IT_TICKET_PRIORITY_STYLES: Readonly<Record<ITTicketPriority, string>> = {
    P0: "bg-rose-100 text-rose-900 ring-1 ring-inset ring-rose-300 dark:bg-rose-950/60 dark:text-rose-100 dark:ring-rose-800",
    P1: "bg-orange-100 text-orange-900 ring-1 ring-inset ring-orange-300 dark:bg-orange-950/60 dark:text-orange-100 dark:ring-orange-800",
    P2: "bg-sky-100 text-sky-900 ring-1 ring-inset ring-sky-300 dark:bg-sky-950/60 dark:text-sky-100 dark:ring-sky-800",
    P3: "bg-slate-100 text-slate-800 ring-1 ring-inset ring-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-600",
};

const IT_TICKET_ACTIVITY_DATE_FORMATTER = new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeZone: "Asia/Bangkok",
});

/** Shown to a requester while IT waits for them: any message they send ends the wait. */
export const IT_TICKET_REPLY_RESUMES_HINT =
    `เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น “${IT_TICKET_STATUS_LABELS.IN_PROGRESS}”`;
export const IT_TICKET_REPLY_RESUMED_MESSAGE =
    `ส่งข้อความแล้ว คำขอกลับไปเป็น “${IT_TICKET_STATUS_LABELS.IN_PROGRESS}”`;

export const IT_TICKET_CLOSED_REQUESTER_HINT = "ถ้ายังพบปัญหา กรุณาสร้างคำขอใหม่";

/** Tells a requester how long they can reopen a resolved Ticket; `nowMs` is the load time. */
export function describeITTicketReopenPeriod(resolvedAt: string | null, nowMs: number): string {
    const closesAt = resolvedAt === null ? null : getITTicketAutoCloseAt(new Date(resolvedAt));
    return closesAt !== null && nowMs < closesAt.getTime()
        ? `IT แจ้งว่าแก้ไขแล้ว ถ้ายังไม่หาย แจ้งกลับได้ภายใน ${formatITTicketDate(closesAt.toISOString())} หลังจากนั้นระบบจะปิดคำขอให้`
        : "IT แจ้งว่าแก้ไขแล้ว ถ้ายังไม่หาย แจ้งกลับได้ก่อนที่ระบบจะปิดคำขอ";
}

/** Marks text that is still on screen although its form is gone. */
export const IT_TICKET_UNSENT_MESSAGE_LABEL = "ข้อความนี้ยังไม่ได้ส่ง";
export const IT_TICKET_MESSAGE_REFUSED_MESSAGE =
    `สถานะคำขอเปลี่ยนไปแล้ว ${IT_TICKET_UNSENT_MESSAGE_LABEL}`;

/** The Ticket's current status refused the message: the whole command rolled back. */
export function isITTicketMessageRefusal(payload: unknown): boolean {
    return isITTicketResponseRecord(payload)
        && (payload.code === "INVALID_TRANSITION" || payload.code === "TICKET_NOT_COMMENTABLE");
}

/** Tells an operator that the requester wrote last. */
export function getITTicketRequesterMessageLabel(
    { isReply }: NonNullable<ITOperatorTicket["latestRequesterMessage"]>,
): string {
    return isReply ? "ผู้แจ้งตอบแล้ว" : "ผู้แจ้งส่งข้อความเพิ่ม";
}

export function isITTicketResponseRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isITTicketType(value: unknown): value is ITTicketType {
    return typeof value === "string"
        && Object.prototype.hasOwnProperty.call(IT_TICKET_TYPE_LABELS, value);
}

export function isITTicketStatus(value: unknown): value is ITTicketStatus {
    return typeof value === "string"
        && Object.prototype.hasOwnProperty.call(IT_TICKET_STATUS_LABELS, value);
}

export function isITTicketPriority(value: unknown): value is ITTicketPriority {
    return typeof value === "string"
        && Object.prototype.hasOwnProperty.call(IT_TICKET_PRIORITY_LABELS, value);
}

export function parseITRequesterTicket(value: unknown): ITRequesterTicket | null {
    if (!isITTicketResponseRecord(value)
        || !Number.isSafeInteger(value.id)
        || !isITTicketType(value.type)
        || typeof value.title !== "string"
        || typeof value.description !== "string"
        || !isITTicketStatus(value.status)
        || typeof value.createdAt !== "string"
        || typeof value.updatedAt !== "string"
        || (value.resolvedAt !== null && typeof value.resolvedAt !== "string")) {
        return null;
    }

    return {
        id: value.id as number,
        type: value.type,
        title: value.title,
        description: value.description,
        status: value.status,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt,
        resolvedAt: value.resolvedAt,
    };
}

export function parseITRequesterTicketDetail(
    value: unknown,
): ITRequesterTicketDetail | null {
    if (!isITTicketResponseRecord(value) || !Array.isArray(value.initialAttachments)) {
        return null;
    }
    const ticket = parseITRequesterTicket(value);
    if (ticket === null) return null;
    const initialAttachments = value.initialAttachments.map(parseITTicketAttachmentSummary);
    if (initialAttachments.some((attachment) => attachment === null)) return null;
    return {
        ...ticket,
        initialAttachments: initialAttachments.filter(
            (attachment): attachment is ITTicketAttachmentSummary => attachment !== null,
        ),
    };
}

function isPositiveSafeInteger(value: unknown): value is number {
    return typeof value === "number"
        && Number.isSafeInteger(value)
        && value > 0;
}

function isNullablePositiveSafeInteger(value: unknown): value is number | null {
    return value === null || isPositiveSafeInteger(value);
}

function isNullableString(value: unknown): value is string | null {
    return value === null || typeof value === "string";
}

function parseOperatorIdentity(value: unknown): {
    readonly userId: number;
    readonly displayName: string;
} | null {
    if (!isITTicketResponseRecord(value)
        || !isPositiveSafeInteger(value.userId)
        || typeof value.displayName !== "string") {
        return null;
    }
    return { userId: value.userId, displayName: value.displayName };
}

/** `undefined` marks an invalid value, because `null` is a valid one. */
function parseLatestRequesterMessage(
    value: unknown,
): ITOperatorTicket["latestRequesterMessage"] | undefined {
    if (value === null) return null;
    return isITTicketResponseRecord(value)
        && isISODateTime(value.createdAt)
        && typeof value.isReply === "boolean"
        ? { createdAt: value.createdAt, isReply: value.isReply }
        : undefined;
}

export function parseITOperatorTicket(value: unknown): ITOperatorTicket | null {
    if (!isITTicketResponseRecord(value)
        || !isPositiveSafeInteger(value.id)
        || !isITTicketType(value.type)
        || typeof value.title !== "string"
        || typeof value.description !== "string"
        || !isITTicketStatus(value.status)
        || !isITTicketPriority(value.priority)
        || !isNullableString(value.triagedAt)
        || typeof value.isTriaged !== "boolean"
        || value.isTriaged !== (value.triagedAt !== null)
        || typeof value.needsAssignee !== "boolean"
        || !isPositiveSafeInteger(value.version)
        || typeof value.createdAt !== "string"
        || typeof value.updatedAt !== "string"
        || !isNullableString(value.resolvedAt)
        || !isITTicketResponseRecord(value.requester)
        || !isNullablePositiveSafeInteger(value.requester.departmentId)
        || !isNullableString(value.requester.departmentNameSnapshot)) {
        return null;
    }

    const requesterIdentity = parseOperatorIdentity(value.requester);
    if (requesterIdentity === null) return null;
    const latestRequesterMessage = parseLatestRequesterMessage(value.latestRequesterMessage);
    if (latestRequesterMessage === undefined) return null;

    let assignee: ITOperatorTicket["assignee"] = null;
    if (value.assignee !== null) {
        const parsedAssignee = parseOperatorIdentity(value.assignee);
        if (parsedAssignee === null) return null;
        assignee = parsedAssignee;
    }

    let triagedBy: ITOperatorTicket["triagedBy"] = null;
    if (value.triagedBy !== null) {
        const parsedTriagedBy = parseOperatorIdentity(value.triagedBy);
        if (parsedTriagedBy === null) return null;
        triagedBy = parsedTriagedBy;
    }
    if ((value.isTriaged && triagedBy === null) || (!value.isTriaged && triagedBy !== null)) {
        return null;
    }

    let category: ITOperatorTicket["category"] = null;
    if (value.category !== null) {
        if (!isITTicketResponseRecord(value.category)
            || !isPositiveSafeInteger(value.category.id)
            || typeof value.category.key !== "string"
            || typeof value.category.name !== "string"
            || typeof value.category.isActive !== "boolean") {
            return null;
        }
        category = {
            id: value.category.id,
            key: value.category.key,
            name: value.category.name,
            isActive: value.category.isActive,
        };
    }

    return {
        id: value.id,
        type: value.type,
        title: value.title,
        description: value.description,
        status: value.status,
        priority: value.priority,
        triagedAt: value.triagedAt,
        isTriaged: value.isTriaged,
        triagedBy,
        requester: {
            ...requesterIdentity,
            departmentId: value.requester.departmentId,
            departmentNameSnapshot: value.requester.departmentNameSnapshot,
        },
        assignee,
        needsAssignee: value.needsAssignee,
        category,
        version: value.version,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt,
        resolvedAt: value.resolvedAt,
        latestRequesterMessage,
    };
}

export function parseITOperatorTicketDetail(value: unknown): ITOperatorTicketDetail | null {
    if (!isITTicketResponseRecord(value) || !Array.isArray(value.initialAttachments)) {
        return null;
    }
    const ticket = parseITOperatorTicket(value);
    if (ticket === null) return null;
    const initialAttachments = value.initialAttachments.map(parseITTicketAttachmentSummary);
    if (initialAttachments.some((attachment) => attachment === null)) return null;
    return {
        ...ticket,
        initialAttachments: initialAttachments.filter(
            (attachment): attachment is ITTicketAttachmentSummary => attachment !== null,
        ),
    };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseITOperatorQueueViewCounts(value: unknown): ITOperatorQueueViewCounts | null {
    if (!isITTicketResponseRecord(value)
        || !isNonNegativeSafeInteger(value.unclaimed)
        || !isNonNegativeSafeInteger(value.mine)
        || !isNonNegativeSafeInteger(value.waitingRequester)
        || !isNonNegativeSafeInteger(value.awaitingClosure)
        || !isNonNegativeSafeInteger(value.active)) {
        return null;
    }
    return {
        unclaimed: value.unclaimed,
        mine: value.mine,
        waitingRequester: value.waitingRequester,
        awaitingClosure: value.awaitingClosure,
        active: value.active,
    };
}

export function parseITOperatorTicketList(value: unknown): ITOperatorTicketList | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || !Array.isArray(value.tickets)
        || (value.nextCursor !== null && typeof value.nextCursor !== "string")
        || !isPositiveSafeInteger(value.limit)) {
        return null;
    }
    const viewCounts = parseITOperatorQueueViewCounts(value.viewCounts);
    if (viewCounts === null) return null;
    if (value.limit > IT_OPERATOR_QUEUE_MAX_LIMIT || value.tickets.length > value.limit) {
        return null;
    }

    const tickets = value.tickets.map(parseITOperatorTicket);
    if (tickets.some((ticket) => ticket === null)) return null;

    return {
        tickets: tickets.filter((ticket): ticket is ITOperatorTicket => ticket !== null),
        nextCursor: value.nextCursor,
        limit: value.limit,
        viewCounts,
    };
}

function parseAssignableOperator(value: unknown): ITAssignableOperator | null {
    if (!isITTicketResponseRecord(value)
        || !isPositiveSafeInteger(value.userId)
        || !isPositiveSafeInteger(value.employeeId)
        || typeof value.displayName !== "string") {
        return null;
    }
    return {
        userId: value.userId,
        employeeId: value.employeeId,
        displayName: value.displayName,
    };
}

export function parseITOperatorReferenceData(value: unknown): ITOperatorReferenceData | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || !Array.isArray(value.categories)
        || !Array.isArray(value.assignableOperators)) {
        return null;
    }

    const categories = value.categories.map((category): ITOperatorReferenceData["categories"][number] | null => {
        if (!isITTicketResponseRecord(category)
            || !isPositiveSafeInteger(category.id)
            || typeof category.key !== "string"
            || typeof category.name !== "string") {
            return null;
        }
        return { id: category.id, key: category.key, name: category.name };
    });
    const assignableOperators = value.assignableOperators.map(parseAssignableOperator);
    if (categories.some((category) => category === null)
        || assignableOperators.some((operator) => operator === null)) {
        return null;
    }

    return {
        categories: categories.filter((category): category is ITOperatorReferenceData["categories"][number] =>
            category !== null,
        ),
        assignableOperators: assignableOperators.filter(
            (operator): operator is ITAssignableOperator => operator !== null,
        ),
    };
}

export function parseITOperatorTicketMutationSnapshot(value: unknown): {
    readonly ticket: ITOperatorTicketMutationSnapshot;
    readonly changed: boolean;
} | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || typeof value.changed !== "boolean"
        || !isITTicketResponseRecord(value.ticket)
        || !isPositiveSafeInteger(value.ticket.id)
        || !isPositiveSafeInteger(value.ticket.version)
        || !isITTicketStatus(value.ticket.status)
        || !isITTicketPriority(value.ticket.priority)
        || !isNullableString(value.ticket.triagedAt)
        || typeof value.ticket.isTriaged !== "boolean"
        || value.ticket.isTriaged !== (value.ticket.triagedAt !== null)
        || !isNullablePositiveSafeInteger(value.ticket.triagedByUserId)
        || ((value.ticket.isTriaged as boolean)
            !== (value.ticket.triagedByUserId !== null))
        || !isNullablePositiveSafeInteger(value.ticket.assignedToUserId)
        || !isNullablePositiveSafeInteger(value.ticket.categoryId)
        || typeof value.ticket.updatedAt !== "string") {
        return null;
    }
    return {
        changed: value.changed,
        ticket: {
            id: value.ticket.id,
            version: value.ticket.version,
            status: value.ticket.status,
            priority: value.ticket.priority,
            triagedAt: value.ticket.triagedAt,
            triagedByUserId: value.ticket.triagedByUserId,
            isTriaged: value.ticket.isTriaged,
            assignedToUserId: value.ticket.assignedToUserId,
            categoryId: value.ticket.categoryId,
            updatedAt: value.ticket.updatedAt,
        },
    };
}

export function isITOperatorMutationVersionConflict(value: unknown): boolean {
    return isITTicketResponseRecord(value)
        && value.code === "MUTATION_CONFLICT"
        && (value.reason === "STALE_VERSION" || value.reason === "CONCURRENT_WRITE");
}

export function parseITRequesterTicketList(value: unknown): ITRequesterTicketList | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || !Array.isArray(value.tickets)
        || !isITTicketResponseRecord(value.pagination)) {
        return null;
    }

    const tickets = value.tickets.map(parseITRequesterTicket);
    const pagination = value.pagination;
    if (tickets.some((ticket) => ticket === null)
        || !Number.isSafeInteger(pagination.page)
        || !Number.isSafeInteger(pagination.limit)
        || !Number.isSafeInteger(pagination.total)
        || !Number.isSafeInteger(pagination.totalPages)) {
        return null;
    }

    return {
        tickets: tickets.filter((ticket): ticket is ITRequesterTicket => ticket !== null),
        pagination: {
            page: pagination.page as number,
            limit: pagination.limit as number,
            total: pagination.total as number,
            totalPages: pagination.totalPages as number,
        },
    };
}

export function readITRequesterError(
    payload: unknown,
    status: number,
    operation: "list" | "detail" | "create",
): string {
    if (status === 401) return "กรุณาเข้าสู่ระบบอีกครั้ง";
    if (status === 403) {
        return {
            list: "บัญชีนี้เปิดรายการคำขอไม่ได้",
            detail: "บัญชีนี้เปิดรายละเอียดคำขอไม่ได้",
            create: "บัญชีนี้ส่งคำขอแจ้งปัญหา IT ไม่ได้",
        }[operation] + " หากต้องใช้งาน กรุณาติดต่อทีม IT";
    }
    if (status === 404) return "ไม่พบคำขอที่เปิดดูได้";
    if (status >= 500) return "บริการ IT ขัดข้องชั่วคราว กรุณาลองอีกครั้ง";
    if ((status === 400 || status === 422 || status === 409)
        && isITTicketResponseRecord(payload) && typeof payload.error === "string") {
        return payload.error;
    }
    if (status === 409) return "ดำเนินการต่อไม่ได้ กรุณาตรวจสอบสถานะคำขอล่าสุด";
    return {
        list: "ไม่สามารถโหลดรายการคำขอได้ กรุณาลองอีกครั้ง",
        detail: "ไม่สามารถโหลดคำขอได้ กรุณาลองอีกครั้ง",
        create: "ไม่สามารถส่งคำขอได้ กรุณาลองอีกครั้ง",
    }[operation];
}

export function readITOperatorError(
    payload: unknown,
    status: number,
    operation: "list" | "detail" | "update" = "list",
): string {
    if (status === 401) return "กรุณาเข้าสู่ระบบอีกครั้ง";
    if (status === 403) {
        return {
            list: "บัญชีนี้เปิดข้อมูลคิว IT Ticket ไม่ได้",
            detail: "บัญชีนี้เปิดรายละเอียด IT Ticket ไม่ได้",
            update: "บัญชีนี้บันทึกการเปลี่ยนแปลง IT Ticket ไม่ได้",
        }[operation];
    }
    if (status === 404) return "ไม่พบ Ticket ที่เปิดดูได้";
    if (status >= 500) return operation === "detail"
        ? "ไม่สามารถโหลด Ticket ได้ กรุณาลองอีกครั้ง"
        : "ไม่สามารถเชื่อมต่อคิว IT Ticket ได้ กรุณาลองอีกครั้ง";
    if (status === 409) {
        return isITTicketResponseRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : "Ticket ถูกเปลี่ยนแปลงหรือไม่สามารถดำเนินการตามสถานะปัจจุบันได้";
    }
    if ((status === 400 || status === 422 || status === 409)
        && isITTicketResponseRecord(payload) && typeof payload.error === "string") {
        return payload.error;
    }
    return operation === "detail"
        ? "ไม่สามารถโหลด Ticket ได้ กรุณาลองอีกครั้ง"
        : "ไม่สามารถเชื่อมต่อคิว IT Ticket ได้ กรุณาลองอีกครั้ง";
}

export function formatITTicketDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "ไม่ระบุ";
    return new Intl.DateTimeFormat("th-TH", {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(date);
}

export function formatITTicketDay(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "ไม่ระบุ" : IT_TICKET_ACTIVITY_DATE_FORMATTER.format(date);
}

/** Completed units elapsed since a date; informational, not an SLA measure. */
export function formatITTicketElapsed(since: string, nowMs: number = Date.now()): string {
    const sinceMs = Date.parse(since);
    if (Number.isNaN(sinceMs)) return "ไม่ระบุ";
    const minutes = Math.floor(Math.max(0, nowMs - sinceMs) / 60_000);
    if (minutes < 1) return "ไม่ถึง 1 นาที";
    if (minutes < 60) return `${minutes} นาที`;
    const hours = Math.floor(minutes / 60);
    return hours < 24 ? `${hours} ชม.` : `${Math.floor(hours / 24)} วัน`;
}

export function formatITTicketActivityTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "ไม่ระบุ";
    return new Intl.DateTimeFormat("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Asia/Bangkok",
    }).format(date);
}

export function formatITTicketActivityTimestamp(value: string, ticketCreatedAt: string): string {
    const activityDate = new Date(value);
    if (Number.isNaN(activityDate.getTime())) return "ไม่ระบุ";
    const time = formatITTicketActivityTime(value);
    const activityDay = IT_TICKET_ACTIVITY_DATE_FORMATTER.format(activityDate);
    const receivedDate = new Date(ticketCreatedAt);
    if (!Number.isNaN(receivedDate.getTime())
        && activityDay === IT_TICKET_ACTIVITY_DATE_FORMATTER.format(receivedDate)) {
        return time;
    }
    return `${activityDay} · ${time}`;
}

function isISODateTime(value: unknown): value is string {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isNullableITTicketStatus(value: unknown): value is ITTicketStatus | null {
    return value === null || isITTicketStatus(value);
}

function isActivityActorSide(value: unknown): value is ITTicketActivityActorSide {
    return IT_TICKET_ACTIVITY_ACTOR_SIDES.some((side) => side === value);
}

function isNullableDisplayName(value: unknown): value is string | null {
    return value === null || typeof value === "string";
}

export function parseITTicketConversationItem(value: unknown): ITTicketConversationItem | null {
    if (!isITTicketResponseRecord(value)
        || typeof value.id !== "string"
        || value.id.length < 1
        || value.id.length > 30
        || !isISODateTime(value.createdAt)
        || typeof value.authorDisplayName !== "string"
        || (value.authorSide !== "REQUESTER" && value.authorSide !== "OPERATOR")
        || typeof value.body !== "string"
        || !Array.isArray(value.attachments)
        || value.attachments.length > 3) {
        return null;
    }
    const attachments = value.attachments.map(parseITTicketAttachmentSummary);
    if (attachments.some((attachment, index) =>
        attachment === null || attachment.position !== index,
    )) return null;
    return {
        id: value.id,
        createdAt: value.createdAt,
        authorDisplayName: value.authorDisplayName,
        authorSide: value.authorSide,
        body: value.body,
        attachments: attachments.filter(
            (attachment): attachment is ITTicketAttachmentSummary => attachment !== null,
        ),
    };
}

export function parseITTicketActivityItem(value: unknown): ITTicketActivityItem | null {
    if (!isITTicketResponseRecord(value)
        || !isISODateTime(value.occurredAt)
        || !isPositiveSafeInteger(value.id)
        || typeof value.actorDisplayName !== "string") {
        return null;
    }
    const base = {
        id: value.id,
        occurredAt: value.occurredAt,
        actorDisplayName: value.actorDisplayName,
    };

    if (value.type === "CREATED") return { type: "CREATED", ...base };
    if (value.type === "ASSIGNED" || value.type === "UNASSIGNED") {
        if (!isNullableDisplayName(value.fromAssigneeDisplayName)
            || !isNullableDisplayName(value.toAssigneeDisplayName)) {
            return null;
        }
        return {
            type: value.type,
            ...base,
            fromAssigneeDisplayName: value.fromAssigneeDisplayName,
            toAssigneeDisplayName: value.toAssigneeDisplayName,
        };
    }
    if (value.type === "STATUS_CHANGED") {
        if (!isNullableITTicketStatus(value.fromStatus)
            || !isNullableITTicketStatus(value.toStatus)
            || !isActivityActorSide(value.actorSide)) {
            return null;
        }
        return {
            type: "STATUS_CHANGED",
            ...base,
            fromStatus: value.fromStatus,
            toStatus: value.toStatus,
            actorSide: value.actorSide,
        };
    }
    if (value.type === "CATEGORY_CHANGED") {
        if (!isNullableDisplayName(value.fromCategoryName)
            || !isNullableDisplayName(value.toCategoryName)) {
            return null;
        }
        return {
            type: "CATEGORY_CHANGED",
            ...base,
            fromCategoryName: value.fromCategoryName,
            toCategoryName: value.toCategoryName,
        };
    }
    if (value.type === "PRIORITY_TRIAGED" || value.type === "PRIORITY_CHANGED") {
        if (!isITTicketPriority(value.fromPriority)
            || !isITTicketPriority(value.toPriority)
            || (value.reason !== null
                && (typeof value.reason !== "string" || value.reason.length > 500))) {
            return null;
        }
        return {
            type: value.type,
            ...base,
            fromPriority: value.fromPriority,
            toPriority: value.toPriority,
            reason: value.reason,
        };
    }
    return null;
}

export function describeITTicketActivityItem(
    item: ITTicketActivityItem,
    audience: "DASHBOARD" | "LIFF",
): string {
    let description: string;
    switch (item.type) {
        case "CREATED":
            description = "สร้างคำขอแล้ว";
            break;
        case "ASSIGNED":
            description = audience === "LIFF"
                ? "อัปเดตการรับเรื่อง"
                : item.toAssigneeDisplayName === null
                    ? item.fromAssigneeDisplayName === null
                        ? "นำผู้รับผิดชอบออก"
                        : `นำ ${item.fromAssigneeDisplayName} ออกจากผู้รับผิดชอบ`
                    : `มอบหมายให้ ${item.toAssigneeDisplayName}`;
            break;
        case "UNASSIGNED":
            description = audience === "LIFF"
                ? "อัปเดตการรับเรื่อง"
                : item.fromAssigneeDisplayName === null
                    ? "นำผู้รับผิดชอบออก"
                    : `นำ ${item.fromAssigneeDisplayName} ออกจากผู้รับผิดชอบ`;
            break;
        case "STATUS_CHANGED":
            if (item.actorSide === "REQUESTER" && item.fromStatus === "RESOLVED") {
                description = audience === "LIFF"
                    ? "เปิดงานอีกครั้งตามที่คุณแจ้ง"
                    : "เปิดงานอีกครั้ง เพราะผู้แจ้งยังพบปัญหา";
            } else if (item.actorSide === "REQUESTER") {
                description = audience === "LIFF"
                    ? "กลับมาดำเนินการหลังคุณตอบกลับ"
                    : "กลับมาดำเนินการหลังผู้แจ้งตอบ";
            } else if (item.fromStatus === "RESOLVED" && item.toStatus === "IN_PROGRESS") {
                description = "เปิดงานอีกครั้ง";
            } else if (item.toStatus === "IN_PROGRESS" && item.fromStatus === "WAITING_REQUESTER") {
                description = "กลับมาดำเนินการ";
            } else if (item.toStatus === "IN_PROGRESS" && item.fromStatus === "OPEN") {
                description = "เริ่มดำเนินการ";
            } else if (item.toStatus === "WAITING_REQUESTER") {
                description = `เปลี่ยนเป็น ${IT_TICKET_STATUS_LABELS.WAITING_REQUESTER}`;
            } else if (item.toStatus === "RESOLVED") {
                description = "ทำเครื่องหมายว่าแก้ไขแล้ว";
            } else if (item.toStatus === "CLOSED") {
                description = item.actorSide === "SYSTEM" ? "ปิดงานอัตโนมัติ" : "ปิดงาน";
            } else if (item.toStatus === "CANCELLED") {
                description = "ยกเลิก";
            } else if (item.toStatus !== null) {
                description = `เปลี่ยนเป็น ${IT_TICKET_STATUS_LABELS[item.toStatus]}`;
            } else {
                description = "อัปเดตสถานะ Ticket";
            }
            break;
        case "CATEGORY_CHANGED":
            description = audience === "LIFF"
                ? "ปรับข้อมูลการจัดหมวดหมู่"
                : `เปลี่ยนหมวดหมู่จาก ${item.fromCategoryName ?? "ไม่จัดหมวดหมู่"} เป็น ${item.toCategoryName ?? "ไม่จัดหมวดหมู่"}`;
            break;
        case "PRIORITY_TRIAGED":
            description = `ยืนยันระดับความสำคัญ ${IT_TICKET_PRIORITY_LABELS[item.toPriority]}`;
            break;
        case "PRIORITY_CHANGED":
            description = `เปลี่ยนระดับความสำคัญจาก ${IT_TICKET_PRIORITY_LABELS[item.fromPriority]} เป็น ${IT_TICKET_PRIORITY_LABELS[item.toPriority]}${item.reason === null ? "" : ` เหตุผล: ${item.reason}`}`;
            break;
    }
    return description;
}

export function describeITTicketActivityActor(
    item: ITTicketActivityItem,
    audience: "DASHBOARD" | "LIFF",
): string {
    if (item.type === "STATUS_CHANGED" && item.actorSide === "SYSTEM") return "ระบบ";
    if (audience === "DASHBOARD") return item.actorDisplayName;
    const actedByRequester = item.type === "CREATED"
        || (item.type === "STATUS_CHANGED" && item.actorSide === "REQUESTER");
    return actedByRequester ? "คุณ" : "เจ้าหน้าที่ IT";
}

function parseITTicketAttachmentSummary(value: unknown): ITTicketAttachmentSummary | null {
    if (!isITTicketResponseRecord(value)
        || typeof value.id !== "string"
        || !/^[a-f0-9]{32}$/.test(value.id)
        || typeof value.originalName !== "string"
        || value.originalName.length < 1
        || value.originalName.length > 255
        || value.originalName.trim().length === 0
        || value.originalName !== value.originalName.trim()
        || /[\\/]/.test(value.originalName)
        || /\p{Cc}/u.test(value.originalName)
        || value.originalName.includes("..")
        || value.contentType !== "image/webp"
        || !Number.isSafeInteger(value.sizeBytes)
        || (value.sizeBytes as number) <= 0
        || !Number.isSafeInteger(value.width)
        || (value.width as number) <= 0
        || (value.width as number) > 2400
        || !Number.isSafeInteger(value.height)
        || (value.height as number) <= 0
        || (value.height as number) > 2400
        || !Number.isSafeInteger(value.position)
        || (value.position as number) < 0
        || (value.position as number) >= 3) {
        return null;
    }
    return {
        id: value.id,
        originalName: value.originalName,
        contentType: "image/webp",
        sizeBytes: value.sizeBytes as number,
        width: value.width as number,
        height: value.height as number,
        position: value.position as number,
    };
}

export function parseITTicketConversationPage(value: unknown): ITTicketConversationPage | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || !Array.isArray(value.items)
        || (value.olderCursor !== null && typeof value.olderCursor !== "string")
        || typeof value.hasMore !== "boolean"
        || (value.hasMore && typeof value.olderCursor !== "string")) {
        return null;
    }
    const items = value.items.map(parseITTicketConversationItem);
    if (items.some((item) => item === null)) return null;
    return {
        items: items.filter((item): item is ITTicketConversationItem => item !== null),
        olderCursor: value.olderCursor,
        hasMore: value.hasMore,
    };
}

export function parseITTicketActivityPage(value: unknown): ITTicketActivityPage | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || !Array.isArray(value.items)
        || (value.olderCursor !== null && typeof value.olderCursor !== "string")
        || typeof value.hasMore !== "boolean"
        || (value.hasMore && typeof value.olderCursor !== "string")) {
        return null;
    }
    const items = value.items.map(parseITTicketActivityItem);
    if (items.some((item) => item === null)) return null;
    return {
        items: items.filter((item): item is ITTicketActivityItem => item !== null),
        olderCursor: value.olderCursor,
        hasMore: value.hasMore,
    };
}

export function parseITTicketCommentSubmission(value: unknown): ITTicketCommentSubmission | null {
    if (!isITTicketResponseRecord(value)
        || value.success !== true
        || typeof value.replayed !== "boolean") {
        return null;
    }
    const comment = parseITTicketConversationItem(value.comment);
    if (comment === null) return null;
    return { comment, replayed: value.replayed };
}

export function mergeITTicketConversationItems(
    ...groups: readonly (readonly ITTicketConversationItem[])[]
): ITTicketConversationItem[] {
    const unique = new Map<string, ITTicketConversationItem>();
    for (const item of groups.flat()) {
        unique.set(item.id, item);
    }
    return [...unique.values()].sort((left, right) => {
        const timeDifference = Date.parse(left.createdAt) - Date.parse(right.createdAt);
        if (timeDifference !== 0) return timeDifference;
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
}

export function mergeITTicketActivityItems(
    ...groups: readonly (readonly ITTicketActivityItem[])[]
): ITTicketActivityItem[] {
    const unique = new Map<number, ITTicketActivityItem>();
    for (const item of groups.flat()) unique.set(item.id, item);
    return [...unique.values()].sort((left, right) => {
        const timeDifference = Date.parse(left.occurredAt) - Date.parse(right.occurredAt);
        return timeDifference !== 0 ? timeDifference : left.id - right.id;
    });
}

export function readITTicketReadError(
    payload: unknown,
    status: number,
    operator: boolean,
    operation: "read" | "comment" = "read",
): string {
    if (status === 401) return "กรุณาเข้าสู่ระบบอีกครั้ง";
    if (status === 403) return operation === "comment"
        ? "บัญชีนี้ส่งข้อความไม่ได้ หากต้องใช้งาน กรุณาติดต่อทีม IT"
        : "บัญชีนี้เปิดข้อมูลส่วนนี้ไม่ได้ หากต้องใช้งาน กรุณาติดต่อทีม IT";
    if (status === 404) return operator
        ? "ไม่พบ Ticket ที่ระบุ"
        : "ไม่พบคำขอที่เปิดดูได้";
    if (status >= 500) return "ระบบขัดข้องชั่วคราว กรุณาลองอีกครั้ง";
    if ((status === 400 || status === 422 || status === 409)
        && isITTicketResponseRecord(payload) && typeof payload.error === "string") {
        return payload.error;
    }
    return status === 409
        ? "ดำเนินการต่อไม่ได้ กรุณาตรวจสอบสถานะคำขอล่าสุด"
        : "ไม่สามารถดำเนินการได้ กรุณาตรวจสอบข้อมูลแล้วลองอีกครั้ง";
}
