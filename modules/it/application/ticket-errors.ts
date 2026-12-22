export type ITTicketErrorCode =
    | "INVALID_INPUT"
    | "WORKFORCE_DENIED"
    | "TICKET_NOT_FOUND"
    | "INVALID_TRANSITION"
    | "MUTATION_CONFLICT"
    | "IDEMPOTENCY_CONFLICT"
    | "ASSIGNEE_NOT_ELIGIBLE"
    | "TICKET_ALREADY_ASSIGNED"
    | "ASSIGNMENT_TERMINAL"
    | "CATEGORY_NOT_FOUND"
    | "CATEGORY_INACTIVE"
    | "PRIORITY_TERMINAL"
    | "TICKET_NOT_COMMENTABLE"
    | "QUEUE_CURSOR_STALE";

export class ITTicketError extends Error {
    readonly code: ITTicketErrorCode;

    constructor(code: ITTicketErrorCode, message: string) {
        super(message);
        this.name = "ITTicketError";
        this.code = code;
    }
}

export class ITTicketInputValidationError extends ITTicketError {
    constructor() {
        super("INVALID_INPUT", "ข้อมูล Ticket ไม่ถูกต้องหรือยาวเกินกำหนด");
        this.name = "ITTicketInputValidationError";
    }
}

export class ITWorkforceDeniedError extends ITTicketError {
    constructor() {
        super("WORKFORCE_DENIED", "ไม่สามารถดำเนินการได้สำหรับสถานะพนักงานปัจจุบัน");
        this.name = "ITWorkforceDeniedError";
    }
}

export class ITTicketNotFoundError extends ITTicketError {
    constructor() {
        super("TICKET_NOT_FOUND", "ไม่พบ Ticket ที่ระบุ");
        this.name = "ITTicketNotFoundError";
    }
}

export class ITTicketInvalidTransitionError extends ITTicketError {
    constructor() {
        super("INVALID_TRANSITION", "ไม่สามารถเปลี่ยนสถานะ Ticket ตามขั้นตอนที่กำหนดได้");
        this.name = "ITTicketInvalidTransitionError";
    }
}

export type ITTicketMutationConflictReason = "STALE_VERSION" | "CONCURRENT_WRITE";

export class ITTicketMutationConflictError extends ITTicketError {
    readonly reason: ITTicketMutationConflictReason;

    constructor(reason: ITTicketMutationConflictReason) {
        super("MUTATION_CONFLICT", "Ticket ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดข้อมูลล่าสุด");
        this.name = "ITTicketMutationConflictError";
        this.reason = reason;
    }
}

export class ITTicketIdempotencyConflictError extends ITTicketError {
    constructor() {
        super("IDEMPOTENCY_CONFLICT", "Idempotency-Key นี้ถูกใช้กับคำขออื่นแล้ว");
        this.name = "ITTicketIdempotencyConflictError";
    }
}

export class ITTicketAssigneeNotEligibleError extends ITTicketError {
    constructor() {
        super("ASSIGNEE_NOT_ELIGIBLE", "ผู้รับผิดชอบไม่มีคุณสมบัติตามที่กำหนด");
        this.name = "ITTicketAssigneeNotEligibleError";
    }
}

export class ITTicketAlreadyAssignedError extends ITTicketError {
    constructor() {
        super("TICKET_ALREADY_ASSIGNED", "Ticket นี้มีผู้รับผิดชอบแล้ว");
        this.name = "ITTicketAlreadyAssignedError";
    }
}

export class ITTicketAssignmentTerminalError extends ITTicketError {
    constructor() {
        super("ASSIGNMENT_TERMINAL", "ไม่สามารถเปลี่ยนผู้รับผิดชอบของ Ticket ที่สิ้นสุดแล้วได้");
        this.name = "ITTicketAssignmentTerminalError";
    }
}

export class ITTicketCategoryNotFoundError extends ITTicketError {
    constructor() {
        super("CATEGORY_NOT_FOUND", "ไม่พบหมวดหมู่ Ticket ที่ระบุ");
        this.name = "ITTicketCategoryNotFoundError";
    }
}

export class ITTicketCategoryInactiveError extends ITTicketError {
    constructor() {
        super("CATEGORY_INACTIVE", "หมวดหมู่ Ticket นี้ปิดใช้งานแล้ว");
        this.name = "ITTicketCategoryInactiveError";
    }
}

export class ITTicketPriorityTerminalError extends ITTicketError {
    constructor() {
        super("PRIORITY_TERMINAL", "ไม่สามารถประเมินหรือเปลี่ยน Priority ของ Ticket ที่สิ้นสุดแล้วได้");
        this.name = "ITTicketPriorityTerminalError";
    }
}

/**
 * The operator queue cursor's anchor Ticket no longer holds the sort position
 * it had when the page was issued, so continuing could duplicate or skip rows.
 */
export class ITTicketQueueCursorStaleError extends ITTicketError {
    constructor() {
        super("QUEUE_CURSOR_STALE", "ลำดับคิวมีการเปลี่ยนแปลงระหว่างโหลด กรุณาโหลดคิวใหม่");
        this.name = "ITTicketQueueCursorStaleError";
    }
}

export class ITTicketNotCommentableError extends ITTicketError {
    constructor() {
        super("TICKET_NOT_COMMENTABLE", "สถานะปัจจุบันไม่อนุญาตให้ตอบกลับ Ticket นี้");
        this.name = "ITTicketNotCommentableError";
    }
}
