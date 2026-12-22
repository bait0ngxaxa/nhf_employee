import { isDashboardTabEnabled } from "./features";

export const APP_ROUTES = {
    home: "/",
    login: "/login",
    signup: "/signup",
    refreshSession: "/auth/refresh",
    dashboard: "/dashboard",
    dashboardMore: "/dashboard/more",
    dashboardAnnouncements: "/dashboard/announcements",
    dashboardLeave: "/dashboard/leave",
    dashboardStock: "/dashboard/stock",
    dashboardRoutine: "/dashboard/routine",
    dashboardEmailRequest: "/dashboard/email-request",
    dashboardITAnalytics: "/dashboard/it/analytics",
    dashboardIT: "/dashboard/it",
    dashboardITQueue: "/dashboard/it/queue",
    dashboardEmployees: "/dashboard/employees",
    dashboardEmployeeNew: "/dashboard/employees/new",
    dashboardEmployeeImport: "/dashboard/employees/import",
    dashboardAudit: "/dashboard/audit",
    dashboardNotifications: "/dashboard/notifications",
    dashboardSessions: "/dashboard/sessions",
    dashboardAuthorizationAdministration: "/dashboard/authorization",
    accessDenied: "/access-denied",
    forgotPassword: "/forgot-password",
    resetPassword: "/reset-password",
    line: {
        root: "/liff",
        stock: "/liff/stock",
        leave: "/liff/leave",
        routine: "/liff/routine",
        it: "/liff/it",
        itTicket: (id: number | string): string => `/liff/it/${id}`,
    },
} as const;

export function isLiffAppPath(pathname: string | null | undefined): boolean {
    return pathname === APP_ROUTES.line.root
        || Boolean(pathname?.startsWith(`${APP_ROUTES.line.root}/`));
}

export const APP_DASHBOARD_TABS = {
    dashboard: "dashboard",
    more: "more",
    announcements: "announcements",
    leaveManagement: "leave-management",
    leaveHistory: "leave-history",
    managerApproval: "manager-approval",
    stock: "stock",
    routine: "routine",
    emailRequest: "email-request",
    employeeManagement: "employee-management",
    addEmployee: "add-employee",
    importEmployee: "import-employee",
    auditLogs: "audit-logs",
    notifications: "notifications",
    sessions: "sessions",
    itEquipment: "it-equipment",
    itWorkspace: "it-workspace",
    itTickets: "it-tickets",
    itTicketQueue: "it-ticket-queue",
    itAnalytics: "it-analytics",
    authorizationAdministration: "authorization-administration",
} as const;

export type DashboardMenuId =
    (typeof APP_DASHBOARD_TABS)[keyof typeof APP_DASHBOARD_TABS];

export const IT_DASHBOARD_TAB_QUERY_KEY = "itTab" as const;
export const IT_DASHBOARD_TABS = Object.freeze({
    myTickets: "my-tickets",
    queue: "queue",
    analytics: "analytics",
} as const);
export type ITDashboardTab = (typeof IT_DASHBOARD_TABS)[keyof typeof IT_DASHBOARD_TABS];

export function toDashboardITTabPath(tab: ITDashboardTab): string {
    return `${APP_ROUTES.dashboardIT}?${IT_DASHBOARD_TAB_QUERY_KEY}=${tab}`;
}

export const DASHBOARD_MENU_PATHS: Readonly<Record<DashboardMenuId, string>> = {
    dashboard: APP_ROUTES.dashboard,
    more: APP_ROUTES.dashboardMore,
    announcements: APP_ROUTES.dashboardAnnouncements,
    "leave-management": APP_ROUTES.dashboardLeave,
    "leave-history": `${APP_ROUTES.dashboardLeave}?leaveTab=my-leave`,
    "manager-approval": `${APP_ROUTES.dashboardLeave}?leaveTab=approvals`,
    stock: APP_ROUTES.dashboardStock,
    "it-equipment": APP_ROUTES.dashboardStock,
    "it-workspace": APP_ROUTES.dashboardIT,
    "it-tickets": APP_ROUTES.dashboardIT,
    "it-ticket-queue": APP_ROUTES.dashboardITQueue,
    "it-analytics": APP_ROUTES.dashboardITAnalytics,
    routine: APP_ROUTES.dashboardRoutine,
    "email-request": APP_ROUTES.dashboardEmailRequest,
    "employee-management": APP_ROUTES.dashboardEmployees,
    "add-employee": APP_ROUTES.dashboardEmployeeNew,
    "import-employee": APP_ROUTES.dashboardEmployeeImport,
    "audit-logs": APP_ROUTES.dashboardAudit,
    notifications: APP_ROUTES.dashboardNotifications,
    sessions: APP_ROUTES.dashboardSessions,
    "authorization-administration": APP_ROUTES.dashboardAuthorizationAdministration,
};

const DASHBOARD_PATH_MENU_ENTRIES: ReadonlyArray<
    readonly [string, DashboardMenuId]
> = [
    [APP_ROUTES.dashboardMore, APP_DASHBOARD_TABS.more],
    [APP_ROUTES.dashboardAnnouncements, APP_DASHBOARD_TABS.announcements],
    [APP_ROUTES.dashboardEmployeeImport, APP_DASHBOARD_TABS.importEmployee],
    [APP_ROUTES.dashboardEmployeeNew, APP_DASHBOARD_TABS.addEmployee],
    [APP_ROUTES.dashboardEmployees, APP_DASHBOARD_TABS.employeeManagement],
    [APP_ROUTES.dashboardLeave, APP_DASHBOARD_TABS.leaveManagement],
    [APP_ROUTES.dashboardStock, APP_DASHBOARD_TABS.stock],
    [APP_ROUTES.dashboardRoutine, APP_DASHBOARD_TABS.routine],
    [APP_ROUTES.dashboardEmailRequest, APP_DASHBOARD_TABS.emailRequest],
    [APP_ROUTES.dashboardITAnalytics, APP_DASHBOARD_TABS.itWorkspace],
    [APP_ROUTES.dashboardITQueue, APP_DASHBOARD_TABS.itWorkspace],
    [APP_ROUTES.dashboardIT, APP_DASHBOARD_TABS.itWorkspace],
    [APP_ROUTES.dashboardAudit, APP_DASHBOARD_TABS.auditLogs],
    [APP_ROUTES.dashboardNotifications, APP_DASHBOARD_TABS.notifications],
    [APP_ROUTES.dashboardSessions, APP_DASHBOARD_TABS.sessions],
    [
        APP_ROUTES.dashboardAuthorizationAdministration,
        APP_DASHBOARD_TABS.authorizationAdministration,
    ],
    [APP_ROUTES.dashboard, APP_DASHBOARD_TABS.dashboard],
];

export function toDashboardMenuPath(menuId: string): string {
    return DASHBOARD_MENU_PATHS[menuId as DashboardMenuId]
        ?? APP_ROUTES.dashboard;
}

export function getDashboardMenuIdFromPathname(
    pathname: string | null | undefined,
): DashboardMenuId {
    if (!pathname) {
        return APP_DASHBOARD_TABS.dashboard;
    }

    const match = DASHBOARD_PATH_MENU_ENTRIES.find(([path]) =>
        pathname === path || pathname.startsWith(`${path}/`),
    );

    return match?.[1] ?? APP_DASHBOARD_TABS.dashboard;
}

export const STOCK_DASHBOARD_TABS = {
    browse: "browse",
    myRequests: "my-requests",
    adminRequests: "admin-requests",
    inventory: "inventory",
    reports: "reports",
} as const;

export type StockDashboardTab =
    (typeof STOCK_DASHBOARD_TABS)[keyof typeof STOCK_DASHBOARD_TABS];

export function toDashboardLeaveTabPath(leaveTab: string): string {
    const params = new URLSearchParams({ leaveTab });
    return `${APP_ROUTES.dashboardLeave}?${params.toString()}`;
}

export function toDashboardStockTabPath(
    stockTab: StockDashboardTab,
): string {
    const params = new URLSearchParams({ stockTab });
    return `${APP_ROUTES.dashboardStock}?${params.toString()}`;
}

export function toDashboardRoutineTaskPath(
    taskId: number,
    occurrenceId?: number,
): string {
    const params = new URLSearchParams({ taskId: String(taskId) });
    if (occurrenceId !== undefined) {
        params.set("occurrenceId", String(occurrenceId));
    }

    return `${APP_ROUTES.dashboardRoutine}?${params.toString()}`;
}

export type DashboardPageSearchParams = Readonly<
    Record<string, string | string[] | undefined>
>;

const LEGACY_DASHBOARD_TAB_TARGETS: Readonly<
    Record<
        string,
        {
            menuId: DashboardMenuId;
            leaveTab?: "my-leave" | "approvals";
        }
    >
> = {
    dashboard: { menuId: APP_DASHBOARD_TABS.dashboard },
    "leave-management": { menuId: APP_DASHBOARD_TABS.leaveManagement },
    "manager-approval": {
        menuId: APP_DASHBOARD_TABS.leaveManagement,
        leaveTab: "approvals",
    },
    "leave-history": {
        menuId: APP_DASHBOARD_TABS.leaveManagement,
        leaveTab: "my-leave",
    },
    stock: { menuId: APP_DASHBOARD_TABS.stock },
    "it-equipment": { menuId: APP_DASHBOARD_TABS.stock },
    routine: { menuId: APP_DASHBOARD_TABS.routine },
    "email-request": { menuId: APP_DASHBOARD_TABS.emailRequest },
    "employee-management": {
        menuId: APP_DASHBOARD_TABS.employeeManagement,
    },
    "add-employee": { menuId: APP_DASHBOARD_TABS.addEmployee },
    "import-employee": { menuId: APP_DASHBOARD_TABS.importEmployee },
    announcements: { menuId: APP_DASHBOARD_TABS.announcements },
    "audit-logs": { menuId: APP_DASHBOARD_TABS.auditLogs },
    notifications: { menuId: APP_DASHBOARD_TABS.notifications },
    sessions: { menuId: APP_DASHBOARD_TABS.sessions },
    "authorization-administration": {
        menuId: APP_DASHBOARD_TABS.authorizationAdministration,
    },
};

const DASHBOARD_QUERY_KEYS_BY_MENU: Readonly<
    Partial<Record<DashboardMenuId, readonly string[]>>
> = {
    "leave-management": ["leaveTab"],
    stock: [
        "stockTab",
        "stockItemsPage",
        "stockInventoryPage",
        "stockSearch",
        "stockCategoryId",
        "stockRequestsPage",
    ],
    routine: ["routineTab", "taskId", "occurrenceId"],
};

const VALID_LEAVE_TABS = new Set<string>([
    "my-leave",
    "approvals",
    "recovery",
    "reports",
    "approver-settings",
    "carry-credits",
]);
const VALID_STOCK_TABS = new Set<string>(Object.values(STOCK_DASHBOARD_TABS));
const VALID_ROUTINE_TABS = new Set<string>([
    "mine",
    "all",
    "manage",
    "settings",
    "import",
]);

function getSingleSearchParam(
    searchParams: DashboardPageSearchParams,
    key: string,
): string | null {
    const value = searchParams[key];
    return typeof value === "string" ? value : null;
}

function isPositiveIntegerParam(value: string): boolean {
    const parsed = Number(value);
    return /^\d+$/.test(value)
        && Number.isSafeInteger(parsed)
        && parsed > 0;
}

function isValidDashboardQueryParam(key: string, value: string): boolean {
    if (key === "leaveTab") {
        return VALID_LEAVE_TABS.has(value);
    }
    if (key === "stockTab") {
        return VALID_STOCK_TABS.has(value);
    }
    if (key === "routineTab") {
        return VALID_ROUTINE_TABS.has(value);
    }
    if (
        key === "stockItemsPage"
        || key === "stockInventoryPage"
        || key === "stockRequestsPage"
        || key === "stockCategoryId"
        || key === "taskId"
        || key === "occurrenceId"
    ) {
        return isPositiveIntegerParam(value);
    }
    return key === "stockSearch";
}

function appendSafeDashboardQueryParams(
    target: URLSearchParams,
    searchParams: DashboardPageSearchParams,
    menuId: DashboardMenuId,
): void {
    const allowedKeys = DASHBOARD_QUERY_KEYS_BY_MENU[menuId] ?? [];
    for (const key of allowedKeys) {
        const value = getSingleSearchParam(searchParams, key);
        if (value !== null && isValidDashboardQueryParam(key, value)) {
            target.set(key, value);
        }
    }
}

export function resolveLegacyDashboardRedirect(
    searchParams: DashboardPageSearchParams,
): string | null {
    const rawLegacyTab = searchParams.tab;
    if (rawLegacyTab === undefined) {
        return null;
    }
    if (typeof rawLegacyTab !== "string") {
        return APP_ROUTES.dashboard;
    }

    const legacyTab = rawLegacyTab;

    const target = LEGACY_DASHBOARD_TAB_TARGETS[legacyTab];
    if (!target || !isDashboardTabEnabled(legacyTab)) {
        return APP_ROUTES.dashboard;
    }

    const targetUrl = new URL(
        toDashboardMenuPath(target.menuId),
        "http://dashboard.local",
    );
    const targetSearchParams = targetUrl.searchParams;

    if (target.leaveTab) {
        targetSearchParams.set("leaveTab", target.leaveTab);
    } else {
        appendSafeDashboardQueryParams(
            targetSearchParams,
            searchParams,
            target.menuId,
        );
    }

    const query = targetSearchParams.toString();
    return query
        ? `${targetUrl.pathname}?${query}`
        : targetUrl.pathname;
}

export const API_ROUTES = {
    announcements: { published: "/api/announcements", manage: "/api/announcements/manage" },
    auth: {
        forgotPassword: "/api/auth/forgot-password",
        hybridLogin: "/api/auth/hybrid-login",
        resetPassword: "/api/auth/reset-password",
        signup: "/api/auth/signup",
        refresh: "/api/auth/refresh",
        logout: "/api/auth/logout",
        logoutAll: "/api/auth/logout-all",
        me: "/api/auth/me",
        sessions: "/api/auth/sessions",
        revokeSession: "/api/auth/sessions/revoke",
        cleanup: "/api/auth/cleanup",
    },
    employees: {
        list: "/api/employees",
        export: "/api/employees/export",
        stats: "/api/employees/stats",
        import: "/api/employees/import",
        departments: "/api/departments",
        byId: (id: number | string): string => `/api/employees/${id}`,
    },
    notifications: {
        list: "/api/notifications",
        all: "/api/notifications/all",
        markAllRead: "/api/notifications/mark-all-read",
        read: (id: string): string => `/api/notifications/${id}/read`,
    },
    cron: {
        routineScheduler: "/api/cron/routine-scheduler",
    },
    leave: {
        holidays: "/api/leave/holidays",
        me: "/api/leave/me",
        specialReason: "/api/leave/special-reason",
        approvals: "/api/leave/approvals",
        adminRecovery: "/api/leave/admin/recovery",
        cancel: "/api/leave/cancel",
        request: "/api/leave/request",
        notTaken: "/api/leave/not-taken",
        approvers: "/api/leave/approvers",
        carryCredits: "/api/leave/carry-credits",
        carryCreditPreview: "/api/leave/carry-credits/preview",
        decision: "/api/leave/decision",
        reportsAnalytics: "/api/leave/reports/analytics",
        reportsExport: "/api/leave/reports/export",
        attachmentById: (id: string): string =>
            `/api/leave/attachments/${id}`,
    },
    auditLogs: {
        cleanup: "/api/audit-logs/cleanup",
    },
    authorizationAdministration: {
        overview: "/api/authorization/administration",
        users: "/api/authorization/administration/users",
        userSearch: (query: string): string =>
            `/api/authorization/administration/users?query=${encodeURIComponent(query)}`,
        teamById: (id: number | string): string =>
            `/api/authorization/administration/teams/${id}`,
        teamRoles: (teamId: number | string): string =>
            `/api/authorization/administration/teams/${teamId}/roles`,
        teamRoleById: (
            teamId: number | string,
            roleId: number | string,
        ): string =>
            `/api/authorization/administration/teams/${teamId}/roles/${roleId}`,
        teamMembers: (teamId: number | string): string =>
            `/api/authorization/administration/teams/${teamId}/members`,
        teamMemberById: (
            teamId: number | string,
            userId: number | string,
        ): string =>
            `/api/authorization/administration/teams/${teamId}/members/${userId}`,
        teamGrants: (teamId: number | string): string =>
            `/api/authorization/administration/teams/${teamId}/grants`,
        teamRoleGrants: (
            teamId: number | string,
            roleId: number | string,
        ): string =>
            `/api/authorization/administration/teams/${teamId}/roles/${roleId}/grants`,
        userById: (id: number | string): string =>
            `/api/authorization/administration/users/${id}`,
        userSystemRoleById: (id: number | string): string =>
            `/api/authorization/administration/users/${id}/system-role`,
        userGrants: (userId: number | string): string =>
            `/api/authorization/administration/users/${userId}/grants`,
    },
    uploads: {
        image: "/api/uploads/image",
    },
    emailRequest: {
        list: "/api/email-request",
    },
    itTickets: {
        list: "/api/it/tickets",
        byId: (id: number | string): string => `/api/it/tickets/${id}`,
        conversationById: (id: number | string): string => `/api/it/tickets/${id}/conversation`,
        activityById: (id: number | string): string => `/api/it/tickets/${id}/activity`,
        commentsById: (id: number | string): string => `/api/it/tickets/${id}/comments`,
    },
    itOperatorTickets: {
        list: "/api/it/operator/tickets",
        byId: (id: number | string): string => `/api/it/operator/tickets/${id}`,
        conversationById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/conversation`,
        activityById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/activity`,
        commentsById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/comments`,
        reference: "/api/it/operator/reference",
        assigneeById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/assignee`,
        categoryById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/category`,
        priorityById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/priority`,
        statusById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/status`,
        claimById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/claim`,
        triageById: (id: number | string): string =>
            `/api/it/operator/tickets/${id}/triage`,
    },
    itAnalytics: {
        dashboard: "/api/it/analytics",
    },
    itTicketAttachments: {
        byId: (id: string): string => `/api/it/attachments/${id}`,
    },
    line: {
        accountLink: "/api/line/account-link",
        liffSession: "/api/line/liff/session",
        home: "/api/line/home",
        leaveMe: "/api/line/leave/me",
        leaveSpecialReason: "/api/line/leave/special-reason",
        leaveHolidays: "/api/line/leave/holidays",
        leaveRequest: "/api/line/leave/request",
        leaveApprovals: "/api/line/leave/approvals",
        leaveCancel: "/api/line/leave/cancel",
        leaveNotTaken: "/api/line/leave/not-taken",
        leaveDecision: "/api/line/leave/decision",
        leaveRequestById: (id: string): string =>
            `/api/line/leave/requests/${id}`,
        leaveAttachmentById: (id: string): string =>
            `/api/line/leave/attachments/${id}`,
        stockItems: "/api/line/stock/items",
        stockCategories: "/api/line/stock/categories",
        stockAvailability: "/api/line/stock/availability",
        stockRequests: "/api/line/stock/requests",
        stockProcessing: "/api/line/stock/processing",
        stockRequestById: (id: number | string): string =>
            `/api/line/stock/requests/${id}`,
        stockCancelById: (id: number | string): string =>
            `/api/line/stock/requests/${id}/cancel`,
        stockIssueById: (id: number | string): string =>
            `/api/line/stock/requests/${id}/issue`,
        routineTasks: "/api/line/routine/tasks",
        routineSummary: "/api/line/routine/summary",
        routineReference: "/api/line/routine/reference",
        routineTaskById: (id: number | string): string =>
            `/api/line/routine/tasks/${id}`,
        itTickets: "/api/line/it/tickets",
        itTicketById: (id: number | string): string =>
            `/api/line/it/tickets/${id}`,
        itTicketConversationById: (id: number | string): string =>
            `/api/line/it/tickets/${id}/conversation`,
        itTicketActivityById: (id: number | string): string =>
            `/api/line/it/tickets/${id}/activity`,
        itTicketCommentsById: (id: number | string): string =>
            `/api/line/it/tickets/${id}/comments`,
        itAttachmentById: (id: string): string =>
            `/api/line/it/attachments/${id}`,
    },
    stock: {
        categories: "/api/stock/categories",
        items: "/api/stock/items",
        reportsExport: "/api/stock/reports/export",
        itemById: (id: number | string): string => `/api/stock/items/${id}`,
        adjustById: (id: number | string): string =>
            `/api/stock/items/${id}/adjust`,
        requests: "/api/stock/requests",
        issueById: (id: number | string): string =>
            `/api/stock/requests/${id}/issue`,
        cancelById: (id: number | string): string =>
            `/api/stock/requests/${id}/cancel`,
        reviewById: (id: number | string): string =>
            `/api/stock/requests/${id}/review`,
    },
    routines: {
        summary: "/api/routines/summary",
        occurrences: "/api/routines/occurrences",
        export: "/api/routines/export",
        occurrenceById: (id: number | string): string =>
            `/api/routines/occurrences/${id}`,
        occurrenceDueDateById: (id: number | string): string =>
            `/api/routines/occurrences/${id}/due-date`,
        occurrenceAssigneesById: (id: number | string): string =>
            `/api/routines/occurrences/${id}/assignees`,
        tasks: "/api/routines/tasks",
        taskById: (id: number | string): string => `/api/routines/tasks/${id}`,
        reference: "/api/routines/reference",
    },
} as const;
