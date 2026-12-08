import { cache } from "react";
import { cookies } from "next/headers";

import { resolveAuthenticatedAccount } from "@/modules/auth";
import { findActiveUserTeams } from "@/modules/authorization";
import {
    buildEmployeeAuthorizationContext,
    findCurrentEmployeeProjection,
    getEmployeePresentationCapabilities,
} from "@/modules/employee";
import {
    applyLeaveReportRelationship,
    buildLeaveAuthorizationContext,
    canViewLeaveReports,
    getCurrentEmployeeLeaveProjection,
    getLeavePresentationCapabilities,
} from "@/modules/leave";
import { getRoutinePresentationCapabilities } from "@/modules/routine";
import {
    buildStockAuthorizationContext,
    getStockPresentationCapabilities,
} from "@/modules/stock";
import {
    buildDepartmentAuthorizationContext,
    getDepartmentPresentationCapabilities,
} from "@/modules/department";
import {
    buildAuditAuthorizationContext,
    getAuditPresentationCapabilities,
} from "@/modules/audit";
import {
    buildNotificationAuthorizationContext,
    getNotificationPresentationCapabilities,
} from "@/modules/notification";
import {
    buildEmailRequestAuthorizationContext,
    getEmailRequestPresentationCapabilities,
} from "@/modules/it";
import {
    buildITAuthorizationContext,
    getITPresentationCapabilities,
} from "@/modules/it";
import type { AuthenticatedUser } from "@/modules/auth/client";
import { HYBRID_ACCESS_COOKIE_NAME } from "@/lib/auth/hybrid/constants";
import { getUserDisplayName } from "@/shared/identity/display";

export type CurrentUserProjection = AuthenticatedUser;

async function projectCurrentUser(): Promise<CurrentUserProjection | null> {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get(HYBRID_ACCESS_COOKIE_NAME)?.value;
    const account = await resolveAuthenticatedAccount(accessToken);
    if (!account) return null;

    const employee = await findCurrentEmployeeProjection(account.userId);
    if (!employee) return null;

    const teams = await findActiveUserTeams(account.userId);

    const employeeAuthorizationContext = buildEmployeeAuthorizationContext(
        {
            id: account.userId,
            role: account.role,
        },
        employee.id,
    );

    const [
        leave,
        authorizedLeaveCapabilities,
        employeeCapabilities,
        routineCapabilities,
        stockCapabilities,
        departmentCapabilities,
        auditCapabilities,
        notificationCapabilities,
        emailRequestCapabilities,
        itCapabilities,
    ] = await Promise.all([
        getCurrentEmployeeLeaveProjection(
            employee.id,
            employee.isManager,
        ),
        getLeavePresentationCapabilities(
            buildLeaveAuthorizationContext(
                {
                    id: account.userId,
                    role: account.role,
                },
                employee.id,
                "DASHBOARD",
            ),
        ),
        getEmployeePresentationCapabilities(employeeAuthorizationContext),
        getRoutinePresentationCapabilities(
            {
                id: account.userId,
                role: account.role,
                email: account.email,
            },
            employee.id,
        ),
        getStockPresentationCapabilities(
            buildStockAuthorizationContext(
                {
                    id: account.userId,
                    role: account.role,
                },
                employee.id,
                "DASHBOARD",
            ),
        ),
        getDepartmentPresentationCapabilities(
            buildDepartmentAuthorizationContext(
                {
                    id: account.userId,
                    role: account.role,
                },
                employee.id,
            ),
        ),
        getAuditPresentationCapabilities(
            buildAuditAuthorizationContext(
                {
                    id: account.userId,
                    role: account.role,
                },
                employee.id,
            ),
        ),
        getNotificationPresentationCapabilities(
            buildNotificationAuthorizationContext(
                {
                    id: account.userId,
                    role: account.role,
                },
                employee.id,
            ),
        ),
        getEmailRequestPresentationCapabilities(
            buildEmailRequestAuthorizationContext({
                id: account.userId,
                role: account.role,
            }),
        ),
        getITPresentationCapabilities(
            buildITAuthorizationContext(
                { id: account.userId, role: account.role },
                employee.id,
            ),
        ),
    ]);

    const leaveCapabilities = applyLeaveReportRelationship(
        authorizedLeaveCapabilities,
        leave.hasAssignedReportRelationship,
    );

    return {
        id: String(account.userId),
        employeeId: employee.id,
        role: account.role,
        email: account.email,
        name: getUserDisplayName({
            name: account.name,
            email: account.email,
            employee: {
                firstName: employee.firstName,
                lastName: employee.lastName,
                nickname: employee.nickname,
            },
        }),
        department: employee.departmentName ?? undefined,
        teams,
        isManager: employee.isManager,
        canApproveLeave:
            leaveCapabilities.canReadAssignedApprovals
            && leave.canApproveLeave,
        canViewLeaveReports: canViewLeaveReports(leaveCapabilities),
        leaveCapabilities,
        routineCapabilities,
        stockCapabilities,
        employeeCapabilities,
        departmentCapabilities,
        auditCapabilities,
        notificationCapabilities,
        emailRequestCapabilities,
        itCapabilities,
    };
}

export const getCurrentUserProjection: () => Promise<CurrentUserProjection | null> =
    cache(projectCurrentUser);
