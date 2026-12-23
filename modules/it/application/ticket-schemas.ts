import { ITTicketPriority, ITTicketStatus, ITTicketType } from "@prisma/client";
import { z } from "zod";

import {
    IT_TICKET_CANCEL_MESSAGE_MAX_LENGTH,
    IT_TICKET_DESCRIPTION_MAX_LENGTH,
    IT_TICKET_COMMENT_MAX_LENGTH,
    IT_TICKET_DATABASE_INT_MAX,
    IT_TICKET_TITLE_MAX_LENGTH,
} from "../contracts";
import { isWellFormedITCommentText } from "../domain/ticket-conversation";

export {
    IT_TICKET_COMMENT_MAX_LENGTH,
    IT_TICKET_DESCRIPTION_MAX_LENGTH,
    IT_TICKET_TITLE_MAX_LENGTH,
};

export const createITTicketInputSchema = z.object({
    type: z.nativeEnum(ITTicketType),
    title: z.string()
        .trim()
        .min(1, "กรุณาระบุหัวข้อ Ticket")
        .max(IT_TICKET_TITLE_MAX_LENGTH, "หัวข้อ Ticket ต้องไม่เกิน 200 ตัวอักษร"),
    description: z.string()
        .trim()
        .min(1, "กรุณาระบุรายละเอียด Ticket")
        .max(IT_TICKET_DESCRIPTION_MAX_LENGTH, "รายละเอียด Ticket ต้องไม่เกิน 10,000 ตัวอักษร"),
}).strict();

const transitionITTicketStatusObjectSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    // Waiting always asks the requester something, so it goes through the comment command.
    targetStatus: z.nativeEnum(ITTicketStatus).exclude(["WAITING_REQUESTER"]),
    message: z.string()
        .trim()
        .min(1)
        .max(IT_TICKET_CANCEL_MESSAGE_MAX_LENGTH)
        .refine(isWellFormedITCommentText)
        .optional(),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

/** Cancelling requires a message to the requester; no other transition accepts one. */
function hasValidITTicketStatusMessage(
    input: Pick<z.infer<typeof transitionITTicketStatusObjectSchema>, "targetStatus" | "message">,
): boolean {
    return (input.targetStatus === "CANCELLED") === (input.message !== undefined);
}

export const transitionITTicketStatusInputSchema =
    transitionITTicketStatusObjectSchema.refine(hasValidITTicketStatusMessage);

export const assignITTicketInputSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    assigneeUserId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX).nullable(),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

export const setITTicketCategoryInputSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    categoryId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX).nullable(),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

export const setITTicketPriorityInputSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    priority: z.nativeEnum(ITTicketPriority),
    reason: z.string().trim().min(1).max(500).optional(),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

export const claimITTicketInputSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

const triageITTicketObjectSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    priority: setITTicketPriorityInputSchema.shape.priority.optional(),
    reason: setITTicketPriorityInputSchema.shape.reason,
    categoryId: setITTicketCategoryInputSchema.shape.categoryId.optional(),
    assigneeUserId: assignITTicketInputSchema.shape.assigneeUserId.optional(),
    expectedVersion: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
}).strict();

type ITTicketTriageFields = Pick<
    z.infer<typeof triageITTicketObjectSchema>,
    "priority" | "reason" | "categoryId" | "assigneeUserId"
>;

/** An omitted field is unchanged, so a triage must name one; a reason explains a priority. */
function hasValidITTicketTriageFields(input: ITTicketTriageFields): boolean {
    if (input.reason !== undefined && input.priority === undefined) return false;
    return input.priority !== undefined
        || input.categoryId !== undefined
        || input.assigneeUserId !== undefined;
}

export const triageITTicketInputSchema =
    triageITTicketObjectSchema.refine(hasValidITTicketTriageFields);

export const transitionITTicketStatusBodySchema = transitionITTicketStatusObjectSchema
    .omit({ ticketId: true })
    .refine(hasValidITTicketStatusMessage);
export const assignITTicketBodySchema = assignITTicketInputSchema.omit({ ticketId: true });
export const setITTicketCategoryBodySchema = setITTicketCategoryInputSchema.omit({
    ticketId: true,
});
export const setITTicketPriorityBodySchema = setITTicketPriorityInputSchema.omit({
    ticketId: true,
});

export const claimITTicketBodySchema = claimITTicketInputSchema.omit({ ticketId: true });
export const triageITTicketBodySchema = triageITTicketObjectSchema
    .omit({ ticketId: true })
    .refine(hasValidITTicketTriageFields);

const ticketCommentObjectSchema = z.object({
    ticketId: z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX),
    body: z.string()
        .trim()
        .min(1, "กรุณาระบุข้อความตอบกลับ")
        .max(IT_TICKET_COMMENT_MAX_LENGTH, "ข้อความตอบกลับยาวเกินขีดจำกัดของระบบ")
        .refine(isWellFormedITCommentText, "ข้อความตอบกลับมีรูปแบบอักขระไม่ถูกต้อง"),
}).strict();

/** Only the requester endpoints may reopen; operator schemas reject the flag. */
export const createITTicketCommentInputSchema = ticketCommentObjectSchema.extend({
    reopen: z.boolean().optional(),
});

export const createITTicketCommentBodySchema = createITTicketCommentInputSchema.omit({
    ticketId: true,
});

/** Only the operator endpoint may ask and wait; requester schemas keep rejecting the flag. */
export const createITOperatorTicketCommentInputSchema = ticketCommentObjectSchema.extend({
    waitForRequester: z.literal(true).optional(),
});

export const createITOperatorTicketCommentBodySchema =
    createITOperatorTicketCommentInputSchema.omit({ ticketId: true });

export type CreateITTicketInput = z.infer<typeof createITTicketInputSchema>;
export type TransitionITTicketStatusInput = z.infer<
    typeof transitionITTicketStatusInputSchema
>;
export type AssignITTicketInput = z.infer<typeof assignITTicketInputSchema>;
export type SetITTicketCategoryInput = z.infer<typeof setITTicketCategoryInputSchema>;
export type SetITTicketPriorityInput = z.infer<typeof setITTicketPriorityInputSchema>;
export type ClaimITTicketInput = z.infer<typeof claimITTicketInputSchema>;
export type TriageITTicketInput = z.infer<typeof triageITTicketInputSchema>;
export type CreateITTicketCommentInput = z.infer<typeof createITTicketCommentInputSchema>;
