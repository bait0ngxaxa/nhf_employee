import { prisma } from "@/lib/db/prisma";

interface OperatorFixture {
    readonly userId: number;
    readonly employeeId: number;
}

interface OperatorEligibilityLoss {
    readonly reason: string;
    readonly lose: (operator: OperatorFixture) => Promise<unknown>;
    readonly restore: (operator: OperatorFixture) => Promise<unknown>;
}

function missingGrant(capabilityKey: string): OperatorEligibilityLoss {
    return {
        reason: `no ${capabilityKey}`,
        lose: ({ userId }) => prisma.userCapabilityGrant.deleteMany({ where: { userId, capabilityKey } }),
        restore: ({ userId }) => prisma.userCapabilityGrant.create({
            data: { userId, capabilityKey, scope: "ALL" },
        }),
    };
}

/** Every way an assignee stops being an eligible operator, and the way back. */
export const OPERATOR_ELIGIBILITY_LOSSES: readonly OperatorEligibilityLoss[] = [
    {
        reason: "inactive employee",
        lose: ({ employeeId }) => prisma.employee.update({
            where: { id: employeeId }, data: { status: "INACTIVE" },
        }),
        restore: ({ employeeId }) => prisma.employee.update({
            where: { id: employeeId }, data: { status: "ACTIVE" },
        }),
    },
    {
        reason: "inactive account",
        lose: ({ userId }) => prisma.user.update({ where: { id: userId }, data: { isActive: false } }),
        restore: ({ userId }) => prisma.user.update({ where: { id: userId }, data: { isActive: true } }),
    },
    missingGrant("it.ticket.read"),
    missingGrant("it.ticket.comment"),
    missingGrant("it.ticket.manage"),
];
