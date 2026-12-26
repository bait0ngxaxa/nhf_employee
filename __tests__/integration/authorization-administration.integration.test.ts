import { Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { getAuditLogs } from "@/modules/audit";
import { AuthorizationAdministrationAccessError } from "@/modules/authorization";
import {
    addAuthorizationAdministrationTeamGrant,
    addAuthorizationAdministrationTeamMember,
    addAuthorizationAdministrationTeamRoleGrant,
    addAuthorizationAdministrationUserGrant,
    changeAuthorizationAdministrationTeamGrants,
    changeAuthorizationAdministrationTeamRoleGrants,
    changeAuthorizationAdministrationUserGrants,
    createAuthorizationAdministrationTeam,
    createAuthorizationAdministrationTeamRole,
    removeAuthorizationAdministrationTeamMember,
    removeAuthorizationAdministrationUserGrant,
    updateAuthorizationAdministrationTeam,
    updateAuthorizationAdministrationTeamRole,
} from "@/modules/authorization";
import type { AuthorizationAdministrationMutationContext } from "@/modules/authorization";
import { authorization } from "@/modules/authorization";
import type { AuthorizationActor } from "@/modules/authorization";

const TEST_PREFIX = "phase10b-authz";

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) throw new Error("ไม่พบ DATABASE_URL สำหรับ integration test");
    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(databaseName)) {
        throw new Error("ปฏิเสธการรัน: DATABASE_URL ไม่ใช่ฐาน integration test");
    }
}

async function cleanFixtures(): Promise<void> {
    await prisma.auditLog.deleteMany({
        where: { userEmail: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.userCapabilityGrant.deleteMany({
        where: { user: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamMembership.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamRoleCapabilityGrant.deleteMany({
        where: { teamRole: { team: { key: { startsWith: `${TEST_PREFIX}-` } } } },
    });
    await prisma.teamCapabilityGrant.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamRole.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.team.deleteMany({
        where: { key: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.user.deleteMany({
        where: { email: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.employee.deleteMany({
        where: { email: { startsWith: `${TEST_PREFIX}-employee-` } },
    });
    await prisma.department.deleteMany({
        where: { code: { startsWith: `${TEST_PREFIX}-department-` } },
    });
}

async function createUser(label: string, role: Role = Role.USER): Promise<{ id: number; email: string }> {
    const email = `${TEST_PREFIX}-${label}@integration.test`;
    const department = await prisma.department.create({
        data: {
            name: `${TEST_PREFIX}-department-${label}`,
            code: `${TEST_PREFIX}-department-${label}`,
        },
        select: { id: true },
    });
    const employee = await prisma.employee.create({
        data: {
            firstName: "Authorization",
            lastName: label,
            email: `${TEST_PREFIX}-employee-${label}@integration.test`,
            position: "Integration Test",
            departmentId: department.id,
            status: "ACTIVE",
        },
        select: { id: true },
    });
    return prisma.user.create({
        data: {
            email,
            name: `Phase 10B ${label}`,
            password: "integration-test-only",
            role,
            employeeId: employee.id,
        },
        select: { id: true, email: true },
    });
}

function mutationContext(actor: { id: number; email: string }): AuthorizationAdministrationMutationContext {
    return {
        principal: { userId: actor.id, systemRole: "ADMIN" },
        userEmail: actor.email,
        ipAddress: "203.0.113.10",
        userAgent: "phase-10b-integration",
    };
}

function userActor(userId: number): AuthorizationActor {
    return {
        userId,
        employeeId: null,
        systemRole: "USER",
        channel: "DASHBOARD",
    };
}

describe.sequential("Phase 10B authorization administration with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(async () => {
        await cleanFixtures();
    });

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("activates and deactivates a GRANTABLE Team grant through the resolver", async () => {
        const admin = await createUser("admin-team", Role.ADMIN);
        const target = await createUser("target-team");
        const team = await createAuthorizationAdministrationTeam(
            mutationContext(admin),
            { key: `${TEST_PREFIX}-team`, name: "Team test" },
        );

        await addAuthorizationAdministrationTeamGrant(
            mutationContext(admin),
            team.id,
            { capabilityKey: "audit.read", scope: "ALL" },
        );
        await addAuthorizationAdministrationTeamMember(
            mutationContext(admin),
            team.id,
            { userId: target.id },
        );

        const allowed = await authorization.resolve(userActor(target.id), "audit.read");
        expect(allowed).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "TEAM", teamId: team.id } }],
        });

        await removeAuthorizationAdministrationTeamMember(
            mutationContext(admin),
            team.id,
            target.id,
        );
        const denied = await authorization.resolve(userActor(target.id), "audit.read");
        expect(denied).toMatchObject({
            allowed: false,
            reason: "NO_APPLICABLE_GRANT",
        });

        const audit = await getAuditLogs({
            action: "TEAM_MEMBER_ADD",
            userId: admin.id,
            page: 1,
            limit: 20,
        });
        expect(audit.auditLogs).toHaveLength(1);
        expect(audit.auditLogs[0]).toMatchObject({
            entityType: "Team",
            entityId: team.id,
            details: {
                after: { teamId: team.id, userId: target.id, teamRoleId: null },
                metadata: { teamId: team.id, targetUserId: target.id },
            },
        });
    });

    it("activates a GRANTABLE TeamRole grant and disabling the role removes applicability", async () => {
        const admin = await createUser("admin-role", Role.ADMIN);
        const target = await createUser("target-role");
        const team = await createAuthorizationAdministrationTeam(
            mutationContext(admin),
            { key: `${TEST_PREFIX}-role-team`, name: "Role team" },
        );
        const role = await createAuthorizationAdministrationTeamRole(
            mutationContext(admin),
            team.id,
            { key: "operator", name: "Operator" },
        );
        await addAuthorizationAdministrationTeamRoleGrant(
            mutationContext(admin),
            team.id,
            role.id,
            { capabilityKey: "audit.read", scope: "ALL" },
        );
        await addAuthorizationAdministrationTeamMember(
            mutationContext(admin),
            team.id,
            { userId: target.id, teamRoleId: role.id },
        );

        const allowed = await authorization.resolve(userActor(target.id), "audit.read");
        expect(allowed).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "TEAM_ROLE", teamId: team.id, teamRoleId: role.id } }],
        });

        await updateAuthorizationAdministrationTeamRole(
            mutationContext(admin),
            team.id,
            role.id,
            { isActive: false },
        );
        const denied = await authorization.resolve(userActor(target.id), "audit.read");
        expect(denied).toMatchObject({
            allowed: false,
            reason: "NO_APPLICABLE_GRANT",
        });
    });

    it("activates and removes an exceptional direct User grant", async () => {
        const admin = await createUser("admin-user", Role.ADMIN);
        const target = await createUser("target-user");

        await addAuthorizationAdministrationUserGrant(
            mutationContext(admin),
            target.id,
            { capabilityKey: "audit.read", scope: "ALL" },
        );
        expect(await authorization.resolve(userActor(target.id), "audit.read")).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "USER", userId: target.id } }],
        });

        await removeAuthorizationAdministrationUserGrant(
            mutationContext(admin),
            target.id,
            { capabilityKey: "audit.read", scope: "ALL" },
        );
        expect(await authorization.resolve(userActor(target.id), "audit.read")).toMatchObject({
            allowed: false,
            reason: "NO_APPLICABLE_GRANT",
        });
    });

    it("rejects a stale ADMIN context after a committed role demotion without state or success Audit", async () => {
        const admin = await createUser("stale-actor", Role.ADMIN);
        const staleContext = mutationContext(admin);
        const key = `${TEST_PREFIX}-stale-actor-team`;

        await prisma.user.update({
            where: { id: admin.id },
            data: { role: Role.USER },
        });

        await expect(createAuthorizationAdministrationTeam(
            staleContext,
            { key, name: "Stale actor Team" },
        )).rejects.toBeInstanceOf(AuthorizationAdministrationAccessError);

        const [persistedTeam, successAudits] = await Promise.all([
            prisma.team.findUnique({ where: { key } }),
            prisma.auditLog.findMany({
                where: {
                    action: "TEAM_CREATE",
                    userId: admin.id,
                    userEmail: admin.email,
                },
            }),
        ]);
        expect(persistedTeam).toBeNull();
        expect(successAudits).toHaveLength(0);
    });

    it("permits lifecycle changes when historical grants cannot change effective access", async () => {
        const admin = await createUser("admin-unaffected", Role.ADMIN);
        const target = await createUser("target-unaffected");
        const context = mutationContext(admin);

        const emptyTeam = await createAuthorizationAdministrationTeam(
            context,
            { key: `${TEST_PREFIX}-empty-team`, name: "Empty team" },
        );
        await prisma.teamCapabilityGrant.create({
            data: {
                teamId: emptyTeam.id,
                capabilityKey: "routine.task.read",
                scope: "ALL",
            },
        });
        await expect(
            updateAuthorizationAdministrationTeam(
                context,
                emptyTeam.id,
                { isActive: false },
            ),
        ).resolves.toMatchObject({ isActive: false });

        const roleTeam = await createAuthorizationAdministrationTeam(
            context,
            { key: `${TEST_PREFIX}-inactive-role-team`, name: "Inactive role team" },
        );
        const inactiveRole = await createAuthorizationAdministrationTeamRole(
            context,
            roleTeam.id,
            { key: "historical", name: "Historical role" },
        );
        await prisma.teamRoleCapabilityGrant.create({
            data: {
                teamRoleId: inactiveRole.id,
                capabilityKey: "routine.task.read",
                scope: "ALL",
            },
        });
        await expect(
            updateAuthorizationAdministrationTeamRole(
                context,
                roleTeam.id,
                inactiveRole.id,
                { isActive: false },
            ),
        ).resolves.toMatchObject({ isActive: false });

        await addAuthorizationAdministrationTeamMember(
            context,
            roleTeam.id,
            { userId: target.id, teamRoleId: inactiveRole.id },
        );
        await expect(
            updateAuthorizationAdministrationTeam(
                context,
                roleTeam.id,
                { isActive: false },
            ),
        ).resolves.toMatchObject({ isActive: false });
    });

    it("applies one mixed grant batch per target and the resolver sees the result", async () => {
        const context = mutationContext(await createUser("batch-admin", Role.ADMIN));
        const member = await createUser("batch-member");
        const holder = await createUser("batch-holder");
        const team = await createAuthorizationAdministrationTeam(
            context,
            { key: `${TEST_PREFIX}-batch-team`, name: "Batch team" },
        );
        const role = await createAuthorizationAdministrationTeamRole(
            context,
            team.id,
            { key: "operator", name: "Operator" },
        );
        await addAuthorizationAdministrationTeamMember(
            context,
            team.id,
            { userId: member.id, teamRoleId: role.id },
        );
        const audit = { capabilityKey: "audit.read", scope: "ALL" };
        const manage = { capabilityKey: "it.ticket.manage", scope: "ALL" };
        const analytics = { capabilityKey: "it.analytics.read", scope: "ALL" };
        const process = { capabilityKey: "stock.request.process", scope: "ALL" };
        await addAuthorizationAdministrationTeamGrant(context, team.id, audit);
        await addAuthorizationAdministrationTeamRoleGrant(context, team.id, role.id, analytics);
        await addAuthorizationAdministrationUserGrant(context, holder.id, audit);

        await expect(changeAuthorizationAdministrationTeamGrants(
            context,
            team.id,
            { add: [manage], remove: [audit] },
        )).resolves.toEqual({ added: [manage], removed: [audit], unchanged: [] });
        await expect(changeAuthorizationAdministrationTeamRoleGrants(
            context,
            team.id,
            role.id,
            { add: [process], remove: [analytics] },
        )).resolves.toEqual({ added: [process], removed: [analytics], unchanged: [] });
        await expect(changeAuthorizationAdministrationUserGrants(
            context,
            holder.id,
            { add: [manage], remove: [audit] },
        )).resolves.toEqual({ added: [manage], removed: [audit], unchanged: [] });

        const keys = [audit, manage, analytics, process].map(({ capabilityKey }) => capabilityKey);
        const memberDecisions = await authorization.resolveMany(userActor(member.id), keys);
        expect(memberDecisions.get("audit.read")?.allowed).toBe(false);
        expect(memberDecisions.get("it.analytics.read")?.allowed).toBe(false);
        expect(memberDecisions.get("it.ticket.manage")).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "TEAM", teamId: team.id } }],
        });
        expect(memberDecisions.get("stock.request.process")).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "TEAM_ROLE", teamId: team.id, teamRoleId: role.id } }],
        });
        const holderDecisions = await authorization.resolveMany(userActor(holder.id), keys);
        expect(holderDecisions.get("audit.read")?.allowed).toBe(false);
        expect(holderDecisions.get("it.ticket.manage")).toMatchObject({
            allowed: true,
            grants: [{ source: { type: "USER", userId: holder.id } }],
        });
    });

    it("keeps neither the additions nor the removals of a batch when the audit append fails", async () => {
        const admin = await createUser("batch-rollback-admin", Role.ADMIN);
        const target = await createUser("batch-rollback-target");
        await prisma.userCapabilityGrant.create({
            data: { userId: target.id, capabilityKey: "audit.read", scope: "ALL" },
        });

        await expect(changeAuthorizationAdministrationUserGrants(
            { ...mutationContext(admin), userAgent: "x".repeat(70_000) },
            target.id,
            {
                add: [{ capabilityKey: "it.ticket.manage", scope: "ALL" }],
                remove: [{ capabilityKey: "audit.read", scope: "ALL" }],
            },
        )).rejects.toBeDefined();

        await expect(prisma.userCapabilityGrant.findMany({
            where: { userId: target.id },
            select: { capabilityKey: true, scope: true },
        })).resolves.toEqual([{ capabilityKey: "audit.read", scope: "ALL" }]);
    });

    it("lets two administrators send the same batch at once with one audit entry per change", async () => {
        const first = await createUser("batch-race-first", Role.ADMIN);
        const second = await createUser("batch-race-second", Role.ADMIN);
        const target = await createUser("batch-race-target");
        const audit = { capabilityKey: "audit.read", scope: "ALL" };
        const added = [
            { capabilityKey: "it.ticket.manage", scope: "ALL" },
            { capabilityKey: "it.analytics.read", scope: "ALL" },
        ];
        await prisma.userCapabilityGrant.create({ data: { userId: target.id, ...audit } });

        const results = await Promise.all([first, second].map((admin) =>
            changeAuthorizationAdministrationUserGrants(
                mutationContext(admin),
                target.id,
                { add: added, remove: [audit] },
            )));

        expect(results.map((result) => result.added.length + result.removed.length).sort())
            .toEqual([0, 3]);
        expect(results.map((result) => result.unchanged.length).sort()).toEqual([0, 3]);
        const grants = await prisma.userCapabilityGrant.findMany({
            where: { userId: target.id },
            select: { capabilityKey: true, scope: true },
        });
        expect(grants).toHaveLength(2);
        expect(grants).toEqual(expect.arrayContaining(added));
        const audits = await prisma.auditLog.findMany({
            where: {
                entityType: "User",
                entityId: target.id,
                userId: { in: [first.id, second.id] },
            },
            select: { action: true },
        });
        expect(audits.map(({ action }) => action).sort()).toEqual([
            "USER_CAPABILITY_GRANT_ADD",
            "USER_CAPABILITY_GRANT_ADD",
            "USER_CAPABILITY_GRANT_REMOVE",
        ]);
    });

    it("rolls back a Team mutation when strict audit append fails", async () => {
        const key = `${TEST_PREFIX}-rollback-team`;
        const admin = await createUser("rollback-audit", Role.ADMIN);
        const oversizedUserAgentContext = {
            ...mutationContext(admin),
            userAgent: "x".repeat(70_000),
        };

        await expect(
            createAuthorizationAdministrationTeam(
                oversizedUserAgentContext,
                { key, name: "Rollback team" },
            ),
        ).rejects.toBeDefined();

        await expect(
            prisma.team.findUnique({ where: { key } }),
        ).resolves.toBeNull();
    });
});
