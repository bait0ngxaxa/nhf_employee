// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ITAuthorizationContext } from "./authorization";

const mocks = vi.hoisted(() => ({
    audience: vi.fn(),
    enqueue: vi.fn(),
    readState: vi.fn(),
    applyFacts: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/db/transaction", () => ({
    hasPrismaErrorCode: () => false,
    runSerializableTransaction: (callback: (tx: unknown) => unknown) => callback({}),
}));
vi.mock("./authorization", async (importOriginal) => ({
    ...await importOriginal<object>(),
    resolveITCapabilityInTransaction: async () => ({ scopes: ["OWN"], decision: { reason: null } }),
}));
vi.mock("./workforce", () => ({ assertITActorCurrentWorkforce: vi.fn() }));
vi.mock("./operator-audience", () => ({ findITOperatorAudience: mocks.audience }));
vi.mock("./ticket-audit", () => ({ createITTicketCommentAudit: vi.fn() }));
vi.mock("./ticket-mutation-facts", () => ({
    applyITTicketMutationFacts: mocks.applyFacts,
    prepareITTicketStatus: (_scope: unknown, status: string) => status,
}));
vi.mock("../infrastructure/notifications/outbox", () => ({
    enqueueITTicketNotificationIntents: mocks.enqueue,
}));
vi.mock("../infrastructure/persistence/ticket-repository", () => ({
    findITTicketForMutation: async () => ({ id: 19 }),
}));
vi.mock("../infrastructure/persistence/ticket-conversation-repository", () => ({
    createITTicketComment: async () => ({
        id: "cmr-comment", createdAt: new Date("2026-11-06T03:00:00.000Z"),
        kind: "REQUESTER", body: "ยังไม่หายค่ะ", attachments: [],
        author: { name: "ผู้แจ้ง", email: "requester@example.test", employee: null },
    }),
    createITTicketCommentIdempotency: vi.fn(),
    findITTicketCommentReplay: async () => null,
    findRequesterITTicketReadState: mocks.readState,
}));

import { postITRequesterTicketComment } from "./ticket-comment-commands";

const REQUESTER = 41;
const ASSIGNEE = 52;
const PEER = 53;
const LEAVER = 77;
const context = {
    authorizationActor: { userId: REQUESTER, employeeId: 91, systemRole: "USER", channel: "DASHBOARD" },
} as ITAuthorizationContext;

async function recipientsOf(
    status: string,
    assignedToUserId: number | null,
    eligible: readonly number[] = [ASSIGNEE, PEER],
): Promise<unknown> {
    mocks.readState.mockResolvedValue({ id: 19, requesterUserId: REQUESTER, assignedToUserId, status });
    mocks.audience.mockResolvedValue(eligible.map((userId) => ({ userId })));
    await postITRequesterTicketComment(
        context,
        { ticketId: 19, body: "ยังไม่หายค่ะ", reopen: status === "RESOLVED" },
        { idempotencyKey: "4f5f1f5e-1f0c-4a53-9d5a-0a6c0f0e0b11" },
    );
    expect(mocks.applyFacts).toHaveBeenCalledTimes(status === "IN_PROGRESS" ? 0 : 1);
    const payloads = mocks.enqueue.mock.lastCall?.[1] as {
        event: string; audience: string; recipientUserId: number;
    }[];
    expect(payloads.every(({ event }) => event === "REQUESTER_COMMENTED")).toBe(true);
    return payloads.map(({ audience, recipientUserId }) => [audience, recipientUserId]);
}

beforeEach(() => vi.clearAllMocks());

describe.each([
    ["a comment", "IN_PROGRESS"],
    ["a reply that resumes the work", "WAITING_REQUESTER"],
    ["a reopen", "RESOLVED"],
])("recipients of %s", (_label, status) => {
    it("is the assignee while eligible", async () => {
        expect(await recipientsOf(status, ASSIGNEE)).toEqual([["ASSIGNEE", ASSIGNEE]]);
    });

    it.each([["an ineligible", LEAVER], ["an empty", null]])("is the queue for %s assignee", async (_case, assignee) => {
        expect(await recipientsOf(status, assignee)).toEqual([
            ["OPERATOR_QUEUE", ASSIGNEE], ["OPERATOR_QUEUE", PEER],
        ]);
    });

    it("never includes the author", async () => {
        expect(await recipientsOf(status, REQUESTER, [REQUESTER, PEER])).toEqual([]);
        mocks.applyFacts.mockClear();
        expect(await recipientsOf(status, LEAVER, [REQUESTER, PEER])).toEqual([["OPERATOR_QUEUE", PEER]]);
        mocks.applyFacts.mockClear();
        // The author is the stored assignee and has lost the operator permission.
        expect(await recipientsOf(status, REQUESTER, [PEER])).toEqual([["OPERATOR_QUEUE", PEER]]);
    });
});
