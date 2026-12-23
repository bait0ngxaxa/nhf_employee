import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isBuiltin } from "node:module";
import ts from "typescript";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceExtensions = new Set([
    ".cjs",
    ".cts",
    ".js",
    ".jsx",
    ".mjs",
    ".mts",
    ".ts",
    ".tsx",
]);
const ignoredDirectoryNames = new Set([
    ".git",
    ".next",
    ".turbo",
    ".vercel",
    "build",
    "coverage",
    "dist",
    "generated",
    "graphify-out",
    "node_modules",
    "out",
    "storybook-static",
]);

function pathIsWithin(candidatePath, parentPath) {
    const relativePath = relative(parentPath, candidatePath);
    return (
        relativePath === ""
        || (
            relativePath !== ".."
            && !relativePath.startsWith(`..${sep}`)
            && !isAbsolute(relativePath)
        )
    );
}

function getPathSegments(candidatePath, parentPath) {
    if (!pathIsWithin(candidatePath, parentPath)) {
        return null;
    }

    const relativePath = relative(parentPath, candidatePath);
    return relativePath === ""
        ? []
        : relativePath.split(/[\\/]+/).filter(Boolean);
}

function getSourceFiles(directoryPath) {
    if (!existsSync(directoryPath)) {
        return [];
    }

    const entries = readdirSync(directoryPath, { withFileTypes: true });
    return entries.flatMap((entry) => {
        const entryPath = resolve(directoryPath, entry.name);
        if (entry.isDirectory()) {
            if (ignoredDirectoryNames.has(entry.name.toLowerCase())) {
                return [];
            }

            return getSourceFiles(entryPath);
        }

        return sourceExtensions.has(extname(entry.name)) ? [entryPath] : [];
    });
}

function getImportSourcePath(specifier, importerPath, rootPath) {
    if (specifier === "@/modules" || specifier.startsWith("@/modules/")) {
        return resolve(rootPath, specifier.slice(2));
    }

    if (specifier === "@/shared" || specifier.startsWith("@/shared/")) {
        return resolve(rootPath, specifier.slice(2));
    }

    if (specifier === "modules" || specifier.startsWith("modules/")) {
        return resolve(rootPath, specifier);
    }

    if (specifier === "shared" || specifier.startsWith("shared/")) {
        return resolve(rootPath, specifier);
    }

    if (specifier.startsWith(".")) {
        return resolve(dirname(importerPath), specifier);
    }

    return null;
}

function getOwner(filePath, modulesRoot, sharedRoot) {
    const moduleSegments = getPathSegments(filePath, modulesRoot);
    if (moduleSegments !== null && moduleSegments.length > 0) {
        return {
            kind: "module",
            name: moduleSegments[0],
        };
    }

    if (getPathSegments(filePath, sharedRoot) !== null) {
        return { kind: "shared", name: null };
    }

    return { kind: "external", name: null };
}

function getArchitectureTarget(specifier, importerPath, rootPath, modulesRoot, sharedRoot) {
    const importPath = getImportSourcePath(specifier, importerPath, rootPath);
    if (importPath === null) {
        return null;
    }

    const moduleSegments = getPathSegments(importPath, modulesRoot);
    if (moduleSegments !== null && moduleSegments.length > 0) {
        return {
            kind: "modules",
            moduleName: moduleSegments[0],
            pathSegments: moduleSegments.slice(1),
            isPublicEntryPoint: moduleSegments.length === 1
                || (moduleSegments.length === 2 && moduleSegments[1] === "client"),
        };
    }

    if (getPathSegments(importPath, sharedRoot) !== null) {
        return {
            kind: "shared",
            moduleName: null,
            isPublicEntryPoint: false,
        };
    }

    return null;
}

function getModuleDependencyViolation(owner, moduleSpecifier) {
    if (
        owner.kind === "module"
        && moduleSpecifier === "@/lib/services/outbox/processor"
    ) {
        return "Business modules must not depend on the global Outbox Processor; schedule it from the delivery/composition layer.";
    }

    return null;
}

const leaveApiRouteDirectories = [
    "app/api/leave",
    "app/api/line/leave",
];

const leavePresentationRouteDirectories = [
    "app/dashboard/leave",
    "app/liff/leave",
];

const routinePresentationRouteDirectories = [
    "app/dashboard/routine",
    "app/liff/routine",
];
const routinePresentationRouteFiles = [
    "app/dashboard/routine/page.tsx",
    "app/dashboard/routine/loading.tsx",
    "app/liff/routine/page.tsx",
];

const employeeApiRouteDirectory = "app/api/employees";
const employeeDashboardRouteDirectory = "app/dashboard/employees";
const departmentApiRouteDirectory = "app/api/departments";
const employeeDashboardFeatureRouteFiles = [
    "app/dashboard/employees/page.tsx",
    "app/dashboard/employees/loading.tsx",
    "app/dashboard/employees/new/page.tsx",
    "app/dashboard/employees/import/page.tsx",
];
const notificationApiRouteFiles = [
    "app/api/notifications/route.ts",
    "app/api/notifications/all/route.ts",
    "app/api/notifications/[id]/read/route.ts",
    "app/api/notifications/mark-all-read/route.ts",
];
const auditApiRouteFiles = [
    "app/api/audit-logs/route.ts",
    "app/api/audit-logs/cleanup/route.ts",
];
const lineITApiRouteDirectory = "app/api/line/it";
const auditDashboardRouteFiles = [
    "app/dashboard/audit/page.tsx",
    "app/dashboard/audit/loading.tsx",
];
const notificationDashboardRouteFiles = [
    "app/dashboard/notifications/page.tsx",
    "app/dashboard/notifications/loading.tsx",
];
const dashboardNavbarFile = "components/dashboard/layout/DashboardNavbar.tsx";
const legacyEmployeeServerPrefixes = [
    "@/lib/services/employee",
    "@/lib/validations/employee",
];
const legacyEmployeePresentationPrefixes = [
    "@/components/employee",
    "@/components/dashboard/context/employee",
    "@/components/dashboard/sections/EmployeeManagementSection",
    "@/components/dashboard/sections/AddEmployeeSection",
];
const deletedEmployeeCompatibilityPrefixes = [
    "@/types/employees",
    "@/constants/employees",
    "@/lib/helpers/employee-helpers",
    "@/lib/helpers/csv-helpers",
    "@/hooks/useCSVImport",
    "@/components/employee/EditStatusModal",
];

const legacyLeavePresentationPrefixes = [
    "@/components/dashboard/leave",
    "@/components/dashboard/sections/LeaveManagementSection",
    "@/components/liff/leave",
    "@/hooks/leave",
    "@/hooks/useLeaveApprovals",
    "@/hooks/useLeaveProfile",
    "@/lib/client/liff-leave",
];

const legacyLeaveImportPrefixes = [
    "@/constants/leave",
    "@/lib/email/templates/leave-action",
    "@/lib/email/templates/leave-event",
    "@/lib/email/templates/leave-result",
    "@/lib/line/flex-messages/leave",
    "@/lib/line/leave-links",
    "@/lib/server/leave-api",
    "@/lib/server/leave-not-taken-api",
    "@/lib/server/leave-request-api",
    "@/lib/services/leave",
    "@/lib/ssot/leave-attachments",
    "@/lib/types/leave",
    "@/lib/uploads/leave",
    "@/lib/validations/leave-attachments",
    "@/lib/validations/leave-report",
    "@/lib/validations/leave",
];
const legacyNotificationPresentationPrefixes = [
    "@/components/dashboard/notifications",
];
const legacyAuditPresentationPrefixes = [
    "@/components/audit",
    "@/components/dashboard/context/audit-logs",
    "@/components/dashboard/sections/AuditLogsSection",
    "@/lib/audit-log/display",
    "@/constants/audit",
];
const legacyAuthBrowserPrefixes = [
    "@/components/auth",
    "@/lib/auth/client",
];
const deletedLineCompatibilityPaths = [
    "@/lib/auth/liff",
    "@/lib/client/liff",
    "@/lib/client/liff-home",
    "@/components/liff/LiffBootstrap",
    "@/lib/line/account-link",
    "@/lib/line/api",
    "@/lib/line/liff-home",
    "@/lib/line/liff-session",
    "@/lib/line/liff-types",
    "@/lib/line/verify-id-token",
];
const deletedStockCompatibilityPaths = [
    "@/components/liff/stock",
    "@/lib/client/liff-stock",
    "@/lib/types/stock-liff",
];
const deletedStockProviderPaths = [
    "@/lib/email/templates/stock-request-result",
    "@/lib/line/flex-messages/stock",
    "@/lib/line/flex-messages/stock-low",
    "@/lib/line/flex-messages/stock-request-result",
];

function hasImportPrefix(moduleSpecifier, prefix) {
    return moduleSpecifier === prefix || moduleSpecifier.startsWith(`${prefix}/`);
}

function getLeaveRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const isPresentationRoute = leavePresentationRouteDirectories.some((directory) =>
        pathIsWithin(filePath, resolve(rootPath, directory)),
    );
    const isLeavePresentation = pathIsWithin(
        filePath, resolve(rootPath, "modules/leave/presentation"),
    );
    const leaveModuleRoot = resolve(rootPath, "modules/leave");
    const isLeaveModuleInternal = pathIsWithin(filePath, leaveModuleRoot)
        && ![
            resolve(leaveModuleRoot, "index.ts"),
            resolve(leaveModuleRoot, "client.ts"),
        ].includes(filePath);
    if (isPresentationRoute || isLeavePresentation) {
        if ([...legacyLeaveImportPrefixes, ...legacyLeavePresentationPrefixes].some((prefix) =>
            hasImportPrefix(normalizedSpecifier, prefix),
        )) {
            return "Leave presentation must not depend on legacy Leave ownership paths; routes use @/modules/leave/client and module internals use local contracts.";
        }
        if (isPresentationRoute && hasImportPrefix(normalizedSpecifier, "@/modules/leave")
            && normalizedSpecifier !== "@/modules/leave/client") {
            return "Leave presentation routes must use @/modules/leave/client.";
        }
    }
    if (isLeaveModuleInternal && ["@/modules/leave", "@/modules/leave/client"].includes(normalizedSpecifier)) {
        return "Leave module internals must use local contracts instead of their own public barrel.";
    }
    const isLeaveApiRoute = leaveApiRouteDirectories.some((directory) =>
        pathIsWithin(filePath, resolve(rootPath, directory)),
    );
    if (!isLeaveApiRoute) {
        return null;
    }

    if (legacyLeaveImportPrefixes.some((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    )) {
        return "Leave API routes must use the Leave module public API \"@/modules/leave\" instead of legacy Leave ownership paths.";
    }
    if (hasImportPrefix(normalizedSpecifier, "@/modules/leave")
        && normalizedSpecifier !== "@/modules/leave") {
        return "Leave API routes must use the server entry @/modules/leave.";
    }

    return null;
}

function getRoutineRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const isRoutinePresentationRoute = routinePresentationRouteDirectories.some((directory) =>
        pathIsWithin(filePath, resolve(rootPath, directory)),
    );
    if (!isRoutinePresentationRoute) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (hasImportPrefix(normalizedSpecifier, "@/modules/routine")
        && normalizedSpecifier !== "@/modules/routine/client") {
        return "Routine presentation routes must use @/modules/routine/client instead of the Routine server entry or deep Routine imports.";
    }

    return null;
}

function getRoutineDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const routineModuleRoot = resolve(rootPath, "modules/routine");
    if (!pathIsWithin(filePath, routineModuleRoot)
        || filePath === resolve(routineModuleRoot, "index.ts")
        || filePath === resolve(routineModuleRoot, "client.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if ([
        "@/modules/routine",
        "@/modules/routine/index",
        "@/modules/routine/client",
    ].includes(normalizedSpecifier)) {
        return "Routine module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getStockRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const isStockLiffRoute = pathIsWithin(
        filePath,
        resolve(rootPath, "app/liff/stock"),
    );
    const isStockLiffPresentation = pathIsWithin(
        filePath,
        resolve(rootPath, "modules/stock/presentation/liff"),
    );

    if (isStockLiffRoute
        && hasImportPrefix(normalizedSpecifier, "@/modules/stock")
        && normalizedSpecifier !== "@/modules/stock/client") {
        return "Stock LIFF routes must use @/modules/stock/client.";
    }

    if (isStockLiffPresentation
        && ["@/modules/stock", "@/modules/stock/client"].includes(normalizedSpecifier)) {
        return "Stock LIFF presentation internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getLineITApiRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!pathIsWithin(filePath, resolve(rootPath, lineITApiRouteDirectory))) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const forbiddenPrefixes = [
        "@/modules/it/application",
        "@/modules/it/infrastructure",
        "@/modules/notification",
        "@/modules/audit",
        "@/lib/db/prisma",
        "@/lib/services/outbox/processor",
        "@/app/api/it",
    ];
    const forbiddenPrefix = forbiddenPrefixes.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return forbiddenPrefix === undefined
        ? null
        : `LIFF IT API routes must not import "${forbiddenPrefix}"; use the IT public application seam and approved shared route infrastructure.`;
}

function getStockLiffRouteCompositionViolations(rootPath, sourceFiles) {
    const routePath = resolve(rootPath, "app/liff/stock/page.tsx");
    if (!sourceFiles.includes(routePath)) return [];

    const imports = getImports(routePath);
    const normalizedSpecifiers = imports.map((record) => {
        const resolvedImport = record.moduleSpecifier.startsWith("@/")
            ? resolve(rootPath, record.moduleSpecifier.slice(2))
            : getImportSourcePath(record.moduleSpecifier, routePath, rootPath);
        return resolvedImport === null
            ? record.moduleSpecifier
            : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    });

    if (normalizedSpecifiers.includes("@/modules/stock/client")) return [];
    if (normalizedSpecifiers.some((specifier) =>
        hasImportPrefix(specifier, "@/modules/stock")
        || deletedStockCompatibilityPaths.some((prefix) =>
            hasImportPrefix(specifier, prefix),
        ),
    )) {
        return [];
    }

    return [`app/liff/stock/page.tsx must consume Stock LIFF presentation through "@/modules/stock/client".`];
}

function getRoutinePresentationRouteCompositionViolations(rootPath, sourceFiles) {
    const clientEntry = "@/modules/routine/client";
    const violations = [];

    for (const routePath of routinePresentationRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedSpecifiers = getImports(filePath).map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(clientEntry)) continue;
        if (normalizedSpecifiers.some((specifier) =>
            hasImportPrefix(specifier, "@/modules/routine"),
        )) continue;

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Routine presentation through "${clientEntry}".`,
        );
    }

    return violations;
}

function getDeletedStockCompatibilityViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = deletedStockCompatibilityPaths.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Stock compatibility path "${deletedPath}" must not be imported; use @/modules/stock/client or Stock-owned contracts.`;
}

function getDeletedStockProviderViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = deletedStockProviderPaths.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Stock provider composition path "${deletedPath}" must not be imported; use Stock-owned notification composition.`;
}

function getStockProviderDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const providerRoots = [
        resolve(rootPath, "lib/email"),
        resolve(rootPath, "lib/line"),
    ];
    if (!providerRoots.some((providerRoot) => pathIsWithin(filePath, providerRoot))) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (hasImportPrefix(normalizedSpecifier, "@/modules/stock")) {
        return "Generic Email/LINE provider code must not import Stock business composition or payload contracts; Stock owns message meaning.";
    }

    return null;
}

function getEmployeeDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const employeeModuleRoot = resolve(rootPath, "modules/employee");
    const isEmployeeModule = pathIsWithin(filePath, employeeModuleRoot);
    const isEmployeeInternal = pathIsWithin(filePath, employeeModuleRoot)
        && ![
            resolve(employeeModuleRoot, "index.ts"),
            resolve(employeeModuleRoot, "client.ts"),
        ].includes(filePath);
    const isEmployeePresentation = pathIsWithin(
        filePath,
        resolve(employeeModuleRoot, "presentation"),
    );
    if (isEmployeeModule && hasImportPrefix(normalizedSpecifier, "@/modules/leave")) {
        return "Employee module must not depend on Leave; inject the Employee offboarding-responsibility port at the composition boundary.";
    }
    if (isEmployeePresentation
        && ["@/modules/employee", "@/modules/employee/client"].includes(normalizedSpecifier)) {
        return "Employee presentation internals must use local contracts instead of their own public barrel.";
    }
    if (isEmployeeInternal
        && ["@/modules/employee", "@/modules/employee/client"].includes(normalizedSpecifier)) {
        return "Employee module internals must use local contracts instead of their own public barrel.";
    }

    if (!pathIsWithin(filePath, resolve(rootPath, employeeApiRouteDirectory))) return null;
    if (legacyEmployeeServerPrefixes.some((prefix) => hasImportPrefix(normalizedSpecifier, prefix))) {
        return "Employee API routes must use the Employee module public API \"@/modules/employee\".";
    }
    if (hasImportPrefix(normalizedSpecifier, "@/modules/employee")
        && normalizedSpecifier !== "@/modules/employee") {
        return "Employee API routes must use the server entry @/modules/employee.";
    }
    return null;
}

function getDepartmentRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!pathIsWithin(filePath, resolve(rootPath, departmentApiRouteDirectory))) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (hasImportPrefix(normalizedSpecifier, "@/modules/department")
        && normalizedSpecifier !== "@/modules/department") {
        return "Department API routes must use the server entry @/modules/department.";
    }

    return null;
}

function getDepartmentDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const departmentModuleRoot = resolve(rootPath, "modules/department");
    if (!pathIsWithin(filePath, departmentModuleRoot)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    const isDepartmentInternal = ![
        resolve(departmentModuleRoot, "index.ts"),
    ].includes(filePath);
    if (isDepartmentInternal
        && ["@/modules/department", "@/modules/department/client"].includes(normalizedSpecifier)) {
        return "Department module internals must use local contracts instead of their own public barrel.";
    }

    if (hasImportPrefix(normalizedSpecifier, "@/modules/employee")) {
        return "Department module must not depend on Employee; keep the Department capability independent.";
    }

    return null;
}

function getDeletedEmployeeCompatibilityViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = deletedEmployeeCompatibilityPrefixes.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Employee compatibility path "${deletedPath}" must not be imported.`;
}

function getDeletedNotificationPresentationViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = legacyNotificationPresentationPrefixes.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Notification presentation path "${deletedPath}" must not be imported; use @/modules/notification/client.`;
}

function getEmployeeDashboardRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!pathIsWithin(filePath, resolve(rootPath, employeeDashboardRouteDirectory))) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (legacyEmployeePresentationPrefixes.some((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    )) {
        return "Employee Dashboard routes must use @/modules/employee/client instead of legacy Employee presentation paths.";
    }

    if (hasImportPrefix(normalizedSpecifier, "@/modules/employee/presentation")) {
        return "Employee Dashboard routes must use @/modules/employee/client instead of deep Employee presentation imports.";
    }

    const isFeatureRoute = employeeDashboardFeatureRouteFiles.some((routePath) =>
        pathIsWithin(filePath, resolve(rootPath, routePath)),
    );
    if (isFeatureRoute
        && hasImportPrefix(normalizedSpecifier, "@/modules/employee")
        && normalizedSpecifier !== "@/modules/employee/client") {
        return "Employee Dashboard routes must use @/modules/employee/client.";
    }

    return null;
}

function getEmployeeDashboardRouteCompositionViolations(rootPath, sourceFiles) {
    const clientEntry = "@/modules/employee/client";
    const violations = [];

    for (const routePath of employeeDashboardFeatureRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const imports = getImports(filePath);
        const normalizedSpecifiers = imports.map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(clientEntry)) continue;

        const hasEmployeePresentationImport = normalizedSpecifiers.some((specifier) =>
            hasImportPrefix(specifier, "@/modules/employee")
            || legacyEmployeePresentationPrefixes.some((prefix) =>
                hasImportPrefix(specifier, prefix),
            ),
        );
        if (hasEmployeePresentationImport) continue;

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Employee presentation through "${clientEntry}".`,
        );
    }

    return violations;
}

function getScriptKind(filePath) {
    switch (extname(filePath)) {
        case ".js":
        case ".mjs":
        case ".cjs":
            return ts.ScriptKind.JS;
        case ".jsx":
            return ts.ScriptKind.JSX;
        case ".tsx":
            return ts.ScriptKind.TSX;
        default:
            return ts.ScriptKind.TS;
    }
}

function getStringLiteralText(node) {
    return ts.isStringLiteralLike(node) ? node.text : null;
}

function getImports(filePath, runtimeOnly = false) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        runtimeOnly ? ts.transpileModule(contents, {
            fileName: filePath,
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ESNext,
                jsx: ts.JsxEmit.Preserve,
            },
        }).outputText : contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const imports = [];

    function addImport(node, moduleSpecifier) {
        if (moduleSpecifier !== null) {
            imports.push({
                line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
                moduleSpecifier,
            });
        }
    }

    function visit(node) {
        if (ts.isImportDeclaration(node)) {
            addImport(node, getStringLiteralText(node.moduleSpecifier));
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
            addImport(node, getStringLiteralText(node.moduleSpecifier));
        } else if (
            ts.isImportEqualsDeclaration(node)
            && ts.isExternalModuleReference(node.moduleReference)
        ) {
            addImport(node, getStringLiteralText(node.moduleReference.expression));
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
            addImport(node, getStringLiteralText(node.argument.literal));
        } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
            const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
            const isRequireCall = (
                ts.isIdentifier(node.expression)
                && node.expression.text === "require"
            );
            const isTestModuleMock = (
                ts.isPropertyAccessExpression(node.expression)
                && ts.isIdentifier(node.expression.expression)
                && ["vi", "jest"].includes(node.expression.expression.text)
                && ["mock", "doMock"].includes(node.expression.name.text)
            );
            if (isDynamicImport || isRequireCall || isTestModuleMock) {
                addImport(node, getStringLiteralText(node.arguments[0]));
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return imports;
}

function resolveSourcePath(importTarget) {
    if (importTarget === null) return null;

    return [
        ...[...sourceExtensions].map((extension) => `${importTarget}${extension}`),
        ...[...sourceExtensions].map((extension) => resolve(importTarget, `index${extension}`)),
        ...(sourceExtensions.has(extname(importTarget)) ? [importTarget] : []),
    ].find((candidate) => existsSync(candidate)) ?? null;
}

function getRuntimeImportTarget(specifier, importerPath, rootPath) {
    const importTarget = specifier.startsWith("@/")
        ? resolve(rootPath, specifier.slice(2))
        : getImportSourcePath(specifier, importerPath, rootPath);

    return {
        importTarget,
        sourcePath: resolveSourcePath(importTarget),
    };
}

function hasUseClientDirective(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );

    for (const statement of sourceFile.statements) {
        if (!ts.isExpressionStatement(statement)
            || !ts.isStringLiteralLike(statement.expression)) {
            return false;
        }
        if (statement.expression.text === "use client") return true;
    }

    return false;
}

function isTestSource(filePath, rootPath) {
    const repositoryPath = relativeFilePath(filePath, rootPath);
    return repositoryPath.split("/").includes("__tests__")
        || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(repositoryPath);
}

function getStaticPropertyName(node) {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (ts.isElementAccessExpression(node)
        && node.argumentExpression !== undefined
        && ts.isStringLiteralLike(node.argumentExpression)) {
        return node.argumentExpression.text;
    }
    return null;
}

function getStaticBindingPropertyName(node) {
    return getStaticPropertyName(node)
        ?? (ts.isIdentifier(node) ? node.text : null);
}

function getAuditLogAliases(sourceFile) {
    const declarations = [];
    const aliases = new Set();

    function collectDeclarations(node) {
        if (ts.isVariableDeclaration(node)) declarations.push(node);
        ts.forEachChild(node, collectDeclarations);
    }

    collectDeclarations(sourceFile);

    let changed = true;
    while (changed) {
        changed = false;
        for (const declaration of declarations) {
            const initializer = declaration.initializer;
            if (initializer === undefined) continue;

            if (ts.isIdentifier(declaration.name)
                && (
                    getStaticPropertyName(initializer) === "auditLog"
                    || (ts.isIdentifier(initializer) && aliases.has(initializer.text))
                )
                && !aliases.has(declaration.name.text)) {
                aliases.add(declaration.name.text);
                changed = true;
            }

            if (!ts.isObjectBindingPattern(declaration.name)) continue;
            for (const element of declaration.name.elements) {
                if (!ts.isBindingElement(element)) continue;
                const propertyName = element.propertyName ?? element.name;
                if (getStaticBindingPropertyName(propertyName) !== "auditLog"
                    || !ts.isIdentifier(element.name)
                    || aliases.has(element.name.text)) {
                    continue;
                }
                aliases.add(element.name.text);
                changed = true;
            }
        }
    }

    return aliases;
}

function getAuditLogDelegateAccesses(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const aliases = getAuditLogAliases(sourceFile);
    const accesses = [];

    function visit(node) {
        if (ts.isCallExpression(node)
            && (ts.isPropertyAccessExpression(node.expression)
                || ts.isElementAccessExpression(node.expression))) {
            const operation = getStaticPropertyName(node.expression);
            const delegate = node.expression.expression;
            const isAuditLogDelegate = getStaticPropertyName(delegate) === "auditLog"
                || (ts.isIdentifier(delegate) && aliases.has(delegate.text));
            if (operation !== null && isAuditLogDelegate) {
                accesses.push({
                    line: sourceFile.getLineAndCharacterOfPosition(
                        node.expression.getStart(sourceFile),
                    ).line + 1,
                    operation,
                });
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return accesses;
}

function isAuditLogSupportSource(filePath, rootPath) {
    if (isTestSource(filePath, rootPath)) return true;
    if (pathIsWithin(filePath, resolve(rootPath, "prisma"))) return true;

    const segments = relativeFilePath(filePath, rootPath)
        .split("/")
        .map((segment) => segment.toLowerCase());
    return segments.some((segment) => [
        "fixture",
        "fixtures",
        "__fixtures__",
        "test-support",
        "test-utils",
    ].includes(segment));
}

function getAuditLogPersistenceViolation(filePath, rootPath) {
    const auditInfrastructureRoot = resolve(rootPath, "modules/audit/infrastructure");
    if (pathIsWithin(filePath, auditInfrastructureRoot)
        || isAuditLogSupportSource(filePath, rootPath)) {
        return null;
    }

    const accesses = getAuditLogDelegateAccesses(filePath);
    if (accesses.length === 0) return null;

    const firstAccess = accesses[0];
    return `${relativeFilePath(filePath, rootPath)}:${firstAccess.line} direct AuditLog Prisma delegate access must be owned by modules/audit/infrastructure/.`;
}

const lineAccountLinkDelegateOperations = new Set([
    "create",
    "createMany",
    "update",
    "updateMany",
    "findMany",
    "findFirst",
    "findUnique",
    "count",
    "delete",
    "deleteMany",
    "upsert",
]);

function getLineAccountLinkDelegateAccesses(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const declarations = [];
    const clientAliases = new Set([
        "prisma",
        "tx",
        "client",
        "db",
        "transaction",
        "transactionClient",
    ]);
    const delegateAliases = new Set();
    const accesses = [];

    function collectDeclarations(node) {
        if (ts.isVariableDeclaration(node)) declarations.push(node);
        ts.forEachChild(node, collectDeclarations);
    }

    collectDeclarations(sourceFile);

    function isKnownClientExpression(node) {
        return ts.isIdentifier(node) && clientAliases.has(node.text);
    }

    function isLineAccountLinkDelegateExpression(node) {
        if (ts.isIdentifier(node)) return delegateAliases.has(node.text);
        if (!ts.isPropertyAccessExpression(node)
            && !ts.isElementAccessExpression(node)) {
            return false;
        }

        return getStaticPropertyName(node) === "lineAccountLink"
            && isKnownClientExpression(node.expression);
    }

    let changed = true;
    while (changed) {
        changed = false;
        for (const declaration of declarations) {
            if (!ts.isIdentifier(declaration.name)
                || declaration.initializer === undefined) {
                continue;
            }

            const initializer = declaration.initializer;
            if (isKnownClientExpression(initializer)
                && !clientAliases.has(declaration.name.text)) {
                clientAliases.add(declaration.name.text);
                changed = true;
            }
            if (isLineAccountLinkDelegateExpression(initializer)
                || (ts.isIdentifier(initializer)
                    && delegateAliases.has(initializer.text))) {
                if (!delegateAliases.has(declaration.name.text)) {
                    delegateAliases.add(declaration.name.text);
                    changed = true;
                }
            }
        }
    }

    function collectDestructuredAliases(node) {
        if (!ts.isVariableDeclaration(node)
            || !ts.isObjectBindingPattern(node.name)
            || node.initializer === undefined
            || !isKnownClientExpression(node.initializer)) {
            ts.forEachChild(node, collectDestructuredAliases);
            return;
        }

        for (const element of node.name.elements) {
            if (!ts.isBindingElement(element) || !ts.isIdentifier(element.name)) continue;
            const propertyName = element.propertyName ?? element.name;
            if (getStaticBindingPropertyName(propertyName) === "lineAccountLink") {
                delegateAliases.add(element.name.text);
            }
        }
        ts.forEachChild(node, collectDestructuredAliases);
    }

    collectDestructuredAliases(sourceFile);

    function visit(node) {
        if (ts.isCallExpression(node)
            && (ts.isPropertyAccessExpression(node.expression)
                || ts.isElementAccessExpression(node.expression))
            && lineAccountLinkDelegateOperations.has(getStaticPropertyName(node.expression))) {
            const delegate = node.expression.expression;
            if (isLineAccountLinkDelegateExpression(delegate)) {
                accesses.push({
                    line: sourceFile.getLineAndCharacterOfPosition(
                        node.expression.getStart(sourceFile),
                    ).line + 1,
                });
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return accesses;
}

function isLinePersistenceSupportSource(filePath, rootPath) {
    if (isTestSource(filePath, rootPath)) return true;
    if (pathIsWithin(filePath, resolve(rootPath, "prisma"))) return true;

    const segments = relativeFilePath(filePath, rootPath)
        .split("/")
        .map((segment) => segment.toLowerCase());
    return segments.some((segment) => [
        "fixture",
        "fixtures",
        "__fixtures__",
        "test-support",
        "test-utils",
        "seed",
        "support",
    ].includes(segment));
}

function getLineAccountLinkPersistenceViolation(filePath, rootPath) {
    const lineInfrastructureRoot = resolve(rootPath, "modules/line/infrastructure");
    if (pathIsWithin(filePath, lineInfrastructureRoot)
        || isLinePersistenceSupportSource(filePath, rootPath)) {
        return null;
    }

    const accesses = getLineAccountLinkDelegateAccesses(filePath);
    if (accesses.length === 0) return null;

    const firstAccess = accesses[0];
    return `${relativeFilePath(filePath, rootPath)}:${firstAccess.line} direct LineAccountLink Prisma delegate access must be owned by modules/line/infrastructure/.`;
}

function getDeletedAuthBrowserDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (isTestSource(filePath, rootPath)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = legacyAuthBrowserPrefixes.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Auth browser path "${deletedPath}" must not be imported; use @/modules/auth/client.`;
}

function getDeletedLineCompatibilityViolation(filePath, rootPath, moduleSpecifier) {
    if (isTestSource(filePath, rootPath)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = deletedLineCompatibilityPaths.find((prefix) =>
        normalizedSpecifier === prefix || normalizedSpecifier.startsWith(`${prefix}/`),
    );

    return deletedPath === undefined
        ? null
        : `Deleted LINE compatibility path "${deletedPath}" must not be imported; use @/modules/line or @/modules/line/client.`;
}

const authPersistenceDelegateOperations = new Set([
    "create",
    "createMany",
    "update",
    "updateMany",
    "findMany",
    "findFirst",
    "findUnique",
    "count",
    "delete",
    "deleteMany",
    "upsert",
]);

const authPersistenceDelegates = new Set([
    "authRefreshToken",
    "passwordResetToken",
]);

function getAuthPersistenceDelegateAccesses(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const declarations = [];
    const clientAliases = new Set([
        "prisma",
        "tx",
        "client",
        "db",
        "transaction",
        "transactionClient",
    ]);
    const delegateAliases = new Set();
    const accesses = [];

    function collectDeclarations(node) {
        if (ts.isVariableDeclaration(node)) declarations.push(node);
        ts.forEachChild(node, collectDeclarations);
    }

    collectDeclarations(sourceFile);

    function isKnownClientExpression(node) {
        return ts.isIdentifier(node) && clientAliases.has(node.text);
    }

    function isAuthDelegateExpression(node) {
        if (ts.isIdentifier(node)) return delegateAliases.has(node.text);
        if (!ts.isPropertyAccessExpression(node)
            && !ts.isElementAccessExpression(node)) {
            return false;
        }

        const delegateName = getStaticPropertyName(node);
        return delegateName !== null
            && authPersistenceDelegates.has(delegateName)
            && isKnownClientExpression(node.expression);
    }

    let changed = true;
    while (changed) {
        changed = false;
        for (const declaration of declarations) {
            if (!ts.isIdentifier(declaration.name)
                || declaration.initializer === undefined) {
                continue;
            }

            const initializer = declaration.initializer;
            if (isKnownClientExpression(initializer)
                && !clientAliases.has(declaration.name.text)) {
                clientAliases.add(declaration.name.text);
                changed = true;
            }
            if (isAuthDelegateExpression(initializer)
                || (ts.isIdentifier(initializer)
                    && delegateAliases.has(initializer.text))) {
                if (!delegateAliases.has(declaration.name.text)) {
                    delegateAliases.add(declaration.name.text);
                    changed = true;
                }
            }
        }
    }

    function collectDestructuredAliases(node) {
        if (!ts.isVariableDeclaration(node)
            || !ts.isObjectBindingPattern(node.name)
            || node.initializer === undefined
            || !isKnownClientExpression(node.initializer)) {
            ts.forEachChild(node, collectDestructuredAliases);
            return;
        }

        for (const element of node.name.elements) {
            if (!ts.isBindingElement(element) || !ts.isIdentifier(element.name)) continue;
            const propertyName = element.propertyName ?? element.name;
            if (getStaticBindingPropertyName(propertyName) !== null
                && authPersistenceDelegates.has(getStaticBindingPropertyName(propertyName))) {
                delegateAliases.add(element.name.text);
            }
        }
        ts.forEachChild(node, collectDestructuredAliases);
    }

    collectDestructuredAliases(sourceFile);

    function visit(node) {
        if (ts.isCallExpression(node)
            && (ts.isPropertyAccessExpression(node.expression)
                || ts.isElementAccessExpression(node.expression))
            && authPersistenceDelegateOperations.has(getStaticPropertyName(node.expression))) {
            const delegate = node.expression.expression;
            if (isAuthDelegateExpression(delegate)) {
                accesses.push({
                    line: sourceFile.getLineAndCharacterOfPosition(
                        node.expression.getStart(sourceFile),
                    ).line + 1,
                });
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return accesses;
}

function isAuthPersistenceSupportSource(filePath, rootPath) {
    if (isTestSource(filePath, rootPath)) return true;
    if (pathIsWithin(filePath, resolve(rootPath, "prisma"))) return true;

    const segments = relativeFilePath(filePath, rootPath)
        .split("/")
        .map((segment) => segment.toLowerCase());
    return segments.some((segment) => [
        "fixture",
        "fixtures",
        "__fixtures__",
        "test-support",
        "test-utils",
        "seed",
        "support",
    ].includes(segment));
}

function isAuthApiRoute(filePath, rootPath) {
    const relativePath = relativeFilePath(filePath, rootPath);
    return relativePath.startsWith("app/api/auth/");
}

function getAuthPersistenceViolation(filePath, rootPath) {
    const authInfrastructureRoot = resolve(rootPath, "modules/auth/infrastructure/persistence");
    if (pathIsWithin(filePath, authInfrastructureRoot)
        || isAuthPersistenceSupportSource(filePath, rootPath)) {
        return null;
    }

    const accesses = getAuthPersistenceDelegateAccesses(filePath);
    if (accesses.length === 0) return null;

    const firstAccess = accesses[0];
    if (isAuthApiRoute(filePath, rootPath)) {
        return `${relativeFilePath(filePath, rootPath)}:${firstAccess.line} Auth API routes must delegate AuthRefreshToken/PasswordResetToken persistence through @/modules/auth.`;
    }
    return `${relativeFilePath(filePath, rootPath)}:${firstAccess.line} direct AuthRefreshToken/PasswordResetToken Prisma delegate access must be owned by modules/auth/infrastructure/persistence/.`;
}

const notificationDelegateOperations = new Set([
    "create",
    "createMany",
    "update",
    "updateMany",
    "findMany",
    "findFirst",
    "findUnique",
    "count",
    "delete",
    "deleteMany",
    "upsert",
]);

const emailRequestDelegateOperations = new Set([
    "aggregate",
    "create",
    "createMany",
    "createManyAndReturn",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "findMany",
    "findFirst",
    "findFirstOrThrow",
    "findUnique",
    "findUniqueOrThrow",
    "count",
    "delete",
    "deleteMany",
    "groupBy",
    "upsert",
]);

function getEmailRequestDelegateAccess(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const delegateNames = new Set(["emailRequest", "emailRequestIdempotency"]);
    const delegateAliases = new Set();
    let accessNode = null;

    function collectAliases(node) {
        if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
            if (ts.isIdentifier(node.name)
                && (ts.isPropertyAccessExpression(node.initializer)
                    || ts.isElementAccessExpression(node.initializer))
                && delegateNames.has(getStaticPropertyName(node.initializer))) {
                delegateAliases.add(node.name.text);
            } else if (ts.isObjectBindingPattern(node.name)
                && ts.isIdentifier(node.initializer)) {
                for (const element of node.name.elements) {
                    let propertyName = ts.isIdentifier(element.name)
                        ? element.name.text
                        : null;
                    if (element.propertyName !== undefined) {
                        propertyName = ts.isIdentifier(element.propertyName)
                            || ts.isStringLiteralLike(element.propertyName)
                            ? element.propertyName.text
                            : null;
                    }
                    if (propertyName !== null
                        && delegateNames.has(propertyName)
                        && ts.isIdentifier(element.name)) {
                        delegateAliases.add(element.name.text);
                    }
                }
            }
        }

        ts.forEachChild(node, collectAliases);
    }

    collectAliases(sourceFile);

    function visit(node) {
        if (accessNode !== null) return;
        if (ts.isCallExpression(node)
            && (ts.isPropertyAccessExpression(node.expression)
                || ts.isElementAccessExpression(node.expression))
            && emailRequestDelegateOperations.has(getStaticPropertyName(node.expression))) {
            const delegate = node.expression.expression;
            const delegateName = getStaticPropertyName(delegate);
            if ((delegateName !== null && delegateNames.has(delegateName))
                || (ts.isIdentifier(delegate) && delegateAliases.has(delegate.text))) {
                accessNode = node.expression;
                return;
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return accessNode;
}

function getEmailRequestPersistenceViolation(filePath, rootPath) {
    const emailRequestInfrastructureRoot = resolve(rootPath, "modules/it/infrastructure");
    const prismaRoot = resolve(rootPath, "prisma");
    const supportSegments = relativeFilePath(filePath, rootPath)
        .split("/")
        .map((segment) => segment.toLowerCase());
    const isFixtureOrSupportSource = supportSegments.some((segment) => [
        "fixture",
        "fixtures",
        "__fixtures__",
        "test-support",
        "test-utils",
    ].includes(segment));
    if (pathIsWithin(filePath, emailRequestInfrastructureRoot)
        || pathIsWithin(filePath, prismaRoot)
        || isTestSource(filePath, rootPath)
        || isFixtureOrSupportSource) {
        return null;
    }

    const accessNode = getEmailRequestDelegateAccess(filePath);
    if (accessNode === null) return null;

    const line = accessNode.getSourceFile().getLineAndCharacterOfPosition(
        accessNode.getStart(accessNode.getSourceFile()),
    ).line + 1;
    return `${relativeFilePath(filePath, rootPath)}:${line} direct EmailRequest/EmailRequestIdempotency Prisma delegate access must be owned by modules/it/infrastructure/.`;
}

function getNotificationDelegateAccess(filePath) {
    const contents = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    let accessNode = null;

    function visit(node) {
        if (accessNode !== null) return;

        if (ts.isCallExpression(node)
            && ts.isPropertyAccessExpression(node.expression)
            && notificationDelegateOperations.has(node.expression.name.text)
        ) {
            const delegate = node.expression.expression;
            if (ts.isPropertyAccessExpression(delegate)
                && delegate.name.text === "notification"
            ) {
                accessNode = node.expression;
                return;
            }
        }

        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return accessNode;
}

function getDepartmentPersistenceViolation(filePath, rootPath) {
    const departmentInfrastructureRoot = resolve(rootPath, "modules/department/infrastructure");
    const prismaRoot = resolve(rootPath, "prisma");
    if (pathIsWithin(filePath, departmentInfrastructureRoot)
        || pathIsWithin(filePath, prismaRoot)
        || isTestSource(filePath, rootPath)) {
        return null;
    }

    const contents = readFileSync(filePath, "utf8");
    const accessMatch = /\bprisma\s*\.\s*department\b/.exec(contents);
    if (accessMatch === null || accessMatch.index === undefined) return null;

    const line = contents.slice(0, accessMatch.index).split(/\r?\n/).length;
    return `${relativeFilePath(filePath, rootPath)}:${line} direct Department Prisma access must be owned by modules/department/infrastructure/.`;
}

function isNotificationApiRoute(filePath, rootPath) {
    return notificationApiRouteFiles.some((routePath) =>
        filePath === resolve(rootPath, routePath),
    );
}

function getNotificationRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!isNotificationApiRoute(filePath, rootPath)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (hasImportPrefix(normalizedSpecifier, "@/modules/notification")
        && normalizedSpecifier !== "@/modules/notification") {
        return "Notification API routes must use the server entry @/modules/notification.";
    }

    return null;
}

function isAuditApiRoute(filePath, rootPath) {
    return auditApiRouteFiles.some((routePath) =>
        filePath === resolve(rootPath, routePath),
    );
}

function getAuditApiRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!isAuditApiRoute(filePath, rootPath)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (hasImportPrefix(normalizedSpecifier, "@/modules/audit")
        && normalizedSpecifier !== "@/modules/audit") {
        return "Audit API routes must use the server entry @/modules/audit.";
    }

    return null;
}

function getAuditDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const auditModuleRoot = resolve(rootPath, "modules/audit");
    if (!pathIsWithin(filePath, auditModuleRoot)
        || filePath === resolve(auditModuleRoot, "index.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if ([
        "@/modules/audit",
        "@/modules/audit/index",
        "@/modules/audit/client",
    ].includes(normalizedSpecifier)) {
        return "Audit module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getAuditDashboardRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!auditDashboardRouteFiles.some((routePath) =>
        filePath === resolve(rootPath, routePath),
    )) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (legacyAuditPresentationPrefixes.some((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    )) {
        return "Audit Dashboard routes must use @/modules/audit/client instead of legacy Audit presentation paths.";
    }

    if (hasImportPrefix(normalizedSpecifier, "@/modules/audit")
        && normalizedSpecifier !== "@/modules/audit/client") {
        return "Audit Dashboard routes must use @/modules/audit/client.";
    }

    return null;
}

function getDeletedAuditPresentationViolation(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const deletedPath = legacyAuditPresentationPrefixes.find((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    );

    return deletedPath === undefined
        ? null
        : `Deleted Audit presentation path "${deletedPath}" must not be imported; use @/modules/audit/client or local Audit presentation imports.`;
}

const auditProducerModuleNames = new Set([
    "employee",
    "leave",
    "stock",
    "routine",
]);

function getAuditLegacyDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (isAuditLogSupportSource(filePath, rootPath)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (normalizedSpecifier === "@/lib/audit-log/contracts") {
        return "Deleted Audit feature contracts must be owned by their producing capability.";
    }

    if (isAuthApiRoute(filePath, rootPath)
        && hasImportPrefix(normalizedSpecifier, "@/lib/server/audit")) {
        return "Auth API routes must use @/modules/audit directly instead of @/lib/server/audit.";
    }

    const producerModule = [...auditProducerModuleNames].find((moduleName) =>
        pathIsWithin(filePath, resolve(rootPath, `modules/${moduleName}`)),
    );
    if (producerModule !== undefined
        && hasImportPrefix(normalizedSpecifier, "@/lib/server/audit")) {
        return `${producerModule} production code must use its feature-owned Audit producer and @/modules/audit instead of @/lib/server/audit.`;
    }

    return null;
}

function getAuditDashboardRouteCompositionViolations(rootPath, sourceFiles) {
    const clientEntry = "@/modules/audit/client";
    const violations = [];

    for (const routePath of auditDashboardRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedSpecifiers = getImports(filePath).map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(clientEntry)) continue;

        const hasAuditPresentationImport = normalizedSpecifiers.some((specifier) =>
            hasImportPrefix(specifier, "@/modules/audit")
            || legacyAuditPresentationPrefixes.some((prefix) =>
                hasImportPrefix(specifier, prefix),
            ),
        );
        if (hasAuditPresentationImport) continue;

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Audit presentation through "${clientEntry}".`,
        );
    }

    return violations;
}

function getAuditApiRouteCompositionViolations(rootPath, sourceFiles) {
    const publicEntry = "@/modules/audit";
    const violations = [];

    for (const routePath of auditApiRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedSpecifiers = getImports(filePath).map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(publicEntry)) continue;

        const hasAuditDependency = normalizedSpecifiers.some((specifier) =>
            hasImportPrefix(specifier, publicEntry),
        );
        if (hasAuditDependency) continue;

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Audit through "${publicEntry}".`,
        );
    }

    return violations;
}

function getNotificationDashboardRouteDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (!notificationDashboardRouteFiles.some((routePath) =>
        filePath === resolve(rootPath, routePath),
    )) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (legacyNotificationPresentationPrefixes.some((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    )) {
        return "Notification Dashboard routes must use @/modules/notification/client instead of the deleted Notification presentation path.";
    }

    if (hasImportPrefix(normalizedSpecifier, "@/modules/notification")
        && normalizedSpecifier !== "@/modules/notification/client") {
        return "Notification Dashboard routes must use @/modules/notification/client.";
    }

    return null;
}

function getNotificationNavbarDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (filePath !== resolve(rootPath, dashboardNavbarFile)) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;

    if (legacyNotificationPresentationPrefixes.some((prefix) =>
        hasImportPrefix(normalizedSpecifier, prefix),
    )) {
        return "DashboardNavbar must use @/modules/notification/client instead of the deleted Notification presentation path.";
    }

    if (hasImportPrefix(normalizedSpecifier, "@/modules/notification")
        && normalizedSpecifier !== "@/modules/notification/client") {
        return "DashboardNavbar must consume Notification through @/modules/notification/client.";
    }

    return null;
}

function getNotificationDashboardRouteCompositionViolations(rootPath, sourceFiles) {
    const clientEntry = "@/modules/notification/client";
    const violations = [];

    for (const routePath of notificationDashboardRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedSpecifiers = getImports(filePath).map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(clientEntry)) continue;

        const hasNotificationPresentationImport = normalizedSpecifiers.some((specifier) =>
            hasImportPrefix(specifier, "@/modules/notification")
            || legacyNotificationPresentationPrefixes.some((prefix) =>
                hasImportPrefix(specifier, prefix),
            ),
        );
        if (hasNotificationPresentationImport) continue;

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Notification presentation through "${clientEntry}".`,
        );
    }

    return violations;
}

function getNotificationNavbarCompositionViolations(rootPath, sourceFiles) {
    const filePath = resolve(rootPath, dashboardNavbarFile);
    if (!sourceFiles.includes(filePath)) return [];

    const clientEntry = "@/modules/notification/client";
    const normalizedSpecifiers = getImports(filePath).map((record) => {
        const resolvedImport = record.moduleSpecifier.startsWith("@/")
            ? resolve(rootPath, record.moduleSpecifier.slice(2))
            : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
        return resolvedImport === null
            ? record.moduleSpecifier
            : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    });

    if (normalizedSpecifiers.includes(clientEntry)) return [];

    const hasNotificationDependency = normalizedSpecifiers.some((specifier) =>
        hasImportPrefix(specifier, "@/modules/notification")
        || legacyNotificationPresentationPrefixes.some((prefix) =>
            hasImportPrefix(specifier, prefix),
        ),
    );
    if (hasNotificationDependency) return [];

    return [
        `${relativeFilePath(filePath, rootPath)} must consume Notification through "${clientEntry}".`,
    ];
}

function getNotificationRouteCompositionViolations(rootPath, sourceFiles) {
    const publicEntry = "@/modules/notification";
    const violations = [];

    for (const routePath of notificationApiRouteFiles) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedSpecifiers = getImports(filePath).map((record) => {
            const resolvedImport = record.moduleSpecifier.startsWith("@/")
                ? resolve(rootPath, record.moduleSpecifier.slice(2))
                : getImportSourcePath(record.moduleSpecifier, filePath, rootPath);
            return resolvedImport === null
                ? record.moduleSpecifier
                : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
        });

        if (normalizedSpecifiers.includes(publicEntry)
            || normalizedSpecifiers.some((specifier) =>
                hasImportPrefix(specifier, publicEntry),
            )) {
            continue;
        }

        violations.push(
            `${relativeFilePath(filePath, rootPath)} must consume Notification through "${publicEntry}".`,
        );
    }

    return violations;
}

function getNotificationPersistenceViolation(filePath, rootPath) {
    const notificationInfrastructureRoot = resolve(
        rootPath,
        "modules/notification/infrastructure",
    );
    const prismaRoot = resolve(rootPath, "prisma");
    if (pathIsWithin(filePath, notificationInfrastructureRoot)
        || pathIsWithin(filePath, prismaRoot)
        || isTestSource(filePath, rootPath)
    ) {
        return null;
    }

    const accessNode = getNotificationDelegateAccess(filePath);
    if (accessNode === null) return null;

    const line = accessNode.getSourceFile().getLineAndCharacterOfPosition(
        accessNode.getStart(accessNode.getSourceFile()),
    ).line + 1;
    if (isNotificationApiRoute(filePath, rootPath)) {
        return `${relativeFilePath(filePath, rootPath)}:${line} Notification API routes must delegate Notification persistence through @/modules/notification.`;
    }

    return `${relativeFilePath(filePath, rootPath)}:${line} direct Notification Prisma delegate access must be owned by modules/notification/infrastructure/.`;
}

function getLegacyNotificationCompatibilityViolation(filePath, rootPath, moduleSpecifier) {
    if (isTestSource(filePath, rootPath)) return null;

    const modulesRoot = resolve(rootPath, "modules");
    if (!pathIsWithin(filePath, modulesRoot)) return null;

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    if (normalizedSpecifier !== "@/lib/services/notifications/in-app") {
        return null;
    }

    return "Business modules must use @/modules/notification instead of the deferred in-app compatibility adapter.";
}

function getNotificationDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const notificationModuleRoot = resolve(rootPath, "modules/notification");
    if (!pathIsWithin(filePath, notificationModuleRoot)
        || filePath === resolve(notificationModuleRoot, "index.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    const publicEntries = new Set([
        "@/modules/notification",
        "@/modules/notification/index",
        "@/modules/notification/client",
    ]);

    if (publicEntries.has(normalizedSpecifier)) {
        return "Notification module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getAuthDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const authModuleRoot = resolve(rootPath, "modules/auth");
    if (!pathIsWithin(filePath, authModuleRoot)
        || filePath === resolve(authModuleRoot, "index.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    if (normalizedSpecifier === "@/modules/auth"
        || normalizedSpecifier === "@/modules/auth/index"
        || normalizedSpecifier === "@/modules/auth/client") {
        return "Auth module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getLineDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const lineModuleRoot = resolve(rootPath, "modules/line");
    if (!pathIsWithin(filePath, lineModuleRoot)
        || filePath === resolve(lineModuleRoot, "index.ts")
        || filePath === resolve(lineModuleRoot, "client.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    if (normalizedSpecifier === "@/modules/line"
        || normalizedSpecifier === "@/modules/line/index"
        || normalizedSpecifier === "@/modules/line/client") {
        return "LINE module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getStockDependencyViolation(filePath, rootPath, moduleSpecifier) {
    const stockModuleRoot = resolve(rootPath, "modules/stock");
    const stockLiffPresentationRoot = resolve(
        rootPath,
        "modules/stock/presentation/liff",
    );
    if (!pathIsWithin(filePath, stockLiffPresentationRoot)
        || isTestSource(filePath, rootPath)
        || filePath === resolve(stockModuleRoot, "index.ts")
        || filePath === resolve(stockModuleRoot, "client.ts")) {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    if (normalizedSpecifier === "@/modules/stock"
        || normalizedSpecifier === "@/modules/stock/index"
        || normalizedSpecifier === "@/modules/stock/client") {
        return "Stock module internals must use local contracts instead of their own public barrel.";
    }

    return null;
}

function getOutboxProcessorStockDependencyViolation(filePath, rootPath, moduleSpecifier) {
    if (relativeFilePath(filePath, rootPath) !== "lib/services/outbox/processor.ts") {
        return null;
    }

    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    const normalizedSpecifier = resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
    if (hasImportPrefix(normalizedSpecifier, "@/modules/stock")
        && normalizedSpecifier !== "@/modules/stock"
        && normalizedSpecifier !== "@/modules/stock/index") {
        return "The global Outbox Processor must consume Stock dispatch through @/modules/stock, not a deep Stock import.";
    }

    return null;
}

function getSharedStatusPresentationViolation(rootPath) {
    const filePath = resolve(
        rootPath,
        "components/dashboard/shared/RequestStatusBadge.tsx",
    );
    if (!existsSync(filePath)) return null;

    const contents = readFileSync(filePath, "utf8");
    const featureStatusTokens = [
        "REQUEST_STATUS_META",
        "CANCELLATION_REQUESTED",
        "CANCELLED_AFTER_APPROVAL",
        "PENDING_ISSUE",
        "REJECTED_LEGACY",
    ];
    if (!featureStatusTokens.some((token) => contents.includes(token))) {
        return null;
    }

    return "Shared RequestStatusBadge must remain a neutral renderer; Leave and Stock status metadata belongs to their feature modules.";
}

function getClientReachableServerEntryViolations(
    rootPath,
    sourceFiles,
    moduleName,
    getRuntimeImports,
    clientEntry = `@/modules/${moduleName}/client`,
) {
    const serverEntry = resolve(rootPath, `modules/${moduleName}`);
    const displayName = moduleName[0].toUpperCase() + moduleName.slice(1);
    const pending = sourceFiles.filter((filePath) => (
        !isTestSource(filePath, rootPath) && hasUseClientDirective(filePath)
    ));
    const visited = new Set();
    const violations = [];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                record.moduleSpecifier,
                filePath,
                rootPath,
            );
            const importsServerEntry = importTarget === serverEntry
                || (sourcePath !== null
                    && pathIsWithin(sourcePath, serverEntry)
                    && /^index\.[cm]?[jt]sx?$/.test(relative(serverEntry, sourcePath)));

            if (importsServerEntry) {
                const boundaryMessage = clientEntry === null
                    ? `Browser ${displayName} data must be consumed through the existing HTTP/API boundary.`
                    : `use ${clientEntry}.`;
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    `Client-reachable runtime code must not import the ${displayName} server entry; ${boundaryMessage}`,
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getEmployeeClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/employee/client.ts");
    if (!existsSync(entryPath)) return [];
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client", "nodemailer", "@line/bot-sdk", "server-only",
        "next/server", "next/headers", "next/cache",
    ];
    const serverDirectories = [
        "lib/db", "lib/server", "lib/email", "lib/line",
        "modules/employee/server", "modules/employee/application", "modules/employee/infrastructure",
    ];
    while (pending.length > 0) {
        const filePath = pending.pop();
        if (visited.has(filePath)) continue;
        visited.add(filePath);
        for (const record of getRuntimeImports(filePath)) {
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                record.moduleSpecifier,
                filePath,
                rootPath,
            );
            if (isBuiltin(record.moduleSpecifier)
                || serverPackages.some((name) => hasImportPrefix(record.moduleSpecifier, name))
                || (importTarget !== null && serverDirectories.some((directory) =>
                    pathIsWithin(importTarget, resolve(rootPath, directory))))) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/employee/client.",
                ));
                continue;
            }
            if (sourcePath !== null) pending.push(sourcePath);
        }
    }
    return violations;
}

function getLeaveClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/leave/client.ts");
    if (!existsSync(entryPath)) return [];
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db", "lib/server", "lib/email", "lib/line",
        "modules/leave/server", "modules/leave/infrastructure/persistence",
        "modules/leave/infrastructure/notifications", "modules/leave/infrastructure/reports",
    ];
    while (pending.length > 0) {
        const filePath = pending.pop();
        if (visited.has(filePath)) continue;
        visited.add(filePath);
        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            if (isBuiltin(specifier) || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || (importTarget !== null && serverDirectories.some((directory) =>
                    pathIsWithin(importTarget, resolve(rootPath, directory))))) {
                violations.push(describeViolation(filePath, rootPath, record,
                    "Server-only runtime dependency is reachable from @/modules/leave/client."));
                continue;
            }
            if (sourcePath !== null) pending.push(sourcePath);
        }
    }
    return violations;
}

function getNotificationClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/notification/client.ts");
    if (!existsSync(entryPath)) return [];
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "modules/notification/application",
        "modules/notification/infrastructure",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || (importTarget !== null && serverDirectories.some((directory) =>
                    pathIsWithin(importTarget, resolve(rootPath, directory)),
                ))) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/notification/client.",
                ));
                continue;
            }
            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getAuthorizationClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/authorization/client.ts");
    if (!existsSync(entryPath)) return [];

    const authorizationServerEntry = resolve(rootPath, "modules/authorization");
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/auth/api",
        "lib/auth/context",
        "lib/auth/hybrid",
        "lib/auth/server",
        "lib/auth/workforce",
        "lib/auth/workforce-transaction",
        "lib/auth/csrf",
        "lib/auth/rate-limit",
        "modules/authorization/application",
        "modules/authorization/infrastructure",
        "modules/audit/application",
        "modules/audit/infrastructure",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesAuthorizationServerEntry = importTarget === authorizationServerEntry
                || sourcePath === resolve(authorizationServerEntry, "index.ts");
            const reachesServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/authorization/client.",
                ));
                continue;
            }

            if (reachesAuthorizationServerEntry) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "The Authorization browser graph must not reach the @/modules/authorization server entry.",
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getAuditClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/audit/client.ts");
    if (!existsSync(entryPath)) return [];

    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "modules/audit/application",
        "modules/audit/infrastructure",
    ];
    const serverModuleNames = [
        "audit",
        "employee",
        "leave",
        "stock",
        "routine",
        "notification",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );
            const serverModuleName = serverModuleNames.find((moduleName) => {
                const moduleRoot = resolve(rootPath, `modules/${moduleName}`);
                return importTarget === moduleRoot
                    || sourcePath === resolve(moduleRoot, "index.ts");
            });

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/audit/client.",
                ));
                continue;
            }

            if (serverModuleName !== undefined) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    `Audit client graph must not reach the ${serverModuleName} server entry.`,
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getAuthClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/auth/client.ts");
    if (!existsSync(entryPath)) return [];

    const authServerEntry = resolve(rootPath, "modules/auth");
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "bcrypt",
        "bcryptjs",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "lib/auth/api",
        "lib/auth/context",
        "lib/auth/hybrid",
        "lib/auth/server",
        "lib/auth/workforce",
        "modules/auth/application",
        "modules/auth/infrastructure",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesAuthServerEntry = importTarget === authServerEntry
                || sourcePath === resolve(authServerEntry, "index.ts");
            const reachesServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/auth/client.",
                ));
                continue;
            }

            if (reachesAuthServerEntry) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "The Auth browser graph must not reach the @/modules/auth server entry.",
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getLineClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/line/client.ts");
    if (!existsSync(entryPath)) return [];

    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "bcrypt",
        "bcryptjs",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "modules/auth/application",
        "modules/auth/infrastructure",
        "modules/employee/application",
        "modules/employee/infrastructure",
        "modules/leave/application",
        "modules/leave/infrastructure",
        "modules/line/application",
        "modules/line/infrastructure",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/line/client.",
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getStockClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/stock/client.ts");
    if (!existsSync(entryPath)) return [];

    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const stockServerRoot = resolve(rootPath, "modules/stock");
    const serverPackages = [
        "@prisma/client",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "modules/stock/application",
        "modules/stock/domain",
        "modules/stock/infrastructure",
        "modules/stock/schemas",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const importsStockServerEntry = importTarget === stockServerRoot
                || (sourcePath !== null
                    && pathIsWithin(sourcePath, stockServerRoot)
                    && /^index\.[cm]?[jt]sx?$/.test(relative(stockServerRoot, sourcePath)));
            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || importsStockServerEntry
                || (importTarget !== null && serverDirectories.some((directory) =>
                    pathIsWithin(importTarget, resolve(rootPath, directory))))) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/stock/client.",
                ));
                continue;
            }
            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getRoutineClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/routine/client.ts");
    if (!existsSync(entryPath)) return [];

    const routineServerRoot = resolve(rootPath, "modules/routine");
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "bcrypt",
        "bcryptjs",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/line",
        "lib/services/outbox",
        "lib/network/public-url",
        "lib/network/trusted-client-ip",
        "lib/ssot/http",
        "lib/auth/api",
        "lib/auth/context",
        "lib/auth/csrf",
        "lib/auth/hybrid",
        "lib/auth/rate-limit",
        "lib/auth/server",
        "lib/auth/workforce",
        "lib/auth/workforce-transaction",
        "modules/routine/application",
        "modules/routine/infrastructure",
        "modules/routine/server",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesRoutineServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );
            const reachesRoutineServerEntry = importTarget === routineServerRoot
                || (sourcePath !== null
                    && pathIsWithin(sourcePath, routineServerRoot)
                    && /^index\.[cm]?[jt]sx?$/.test(relative(routineServerRoot, sourcePath)));

            if (reachesRoutineServerEntry) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "The Routine browser graph must not reach the @/modules/routine server entry.",
                ));
                continue;
            }

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesRoutineServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/routine/client.",
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function getITClientGraphViolations(rootPath, getRuntimeImports) {
    const entryPath = resolve(rootPath, "modules/it/client.ts");
    if (!existsSync(entryPath)) return [];

    const itServerRoot = resolve(rootPath, "modules/it");
    const pending = [entryPath];
    const visited = new Set();
    const violations = [];
    const serverPackages = [
        "@prisma/client",
        "nodemailer",
        "@line/bot-sdk",
        "server-only",
        "next/server",
        "next/headers",
        "next/cache",
    ];
    const serverDirectories = [
        "lib/db",
        "lib/server",
        "lib/email",
        "lib/services/outbox",
        "modules/it/application",
        "modules/it/infrastructure",
    ];

    while (pending.length > 0) {
        const filePath = pending.pop();
        if (filePath === undefined || visited.has(filePath)) continue;
        visited.add(filePath);

        for (const record of getRuntimeImports(filePath)) {
            const specifier = record.moduleSpecifier;
            const { importTarget, sourcePath } = getRuntimeImportTarget(
                specifier,
                filePath,
                rootPath,
            );
            const reachesITServerEntry = importTarget === itServerRoot
                || (sourcePath !== null
                    && pathIsWithin(sourcePath, itServerRoot)
                    && /^index\.[cm]?[jt]sx?$/.test(relative(itServerRoot, sourcePath)));
            const reachesITServerDirectory = [importTarget, sourcePath].some((target) =>
                target !== null && serverDirectories.some((directory) =>
                    pathIsWithin(target, resolve(rootPath, directory)),
                ),
            );

            if (reachesITServerEntry) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Client-reachable runtime code must not import the IT server entry.",
                ));
                continue;
            }

            if (isBuiltin(specifier)
                || serverPackages.some((name) => hasImportPrefix(specifier, name))
                || reachesITServerDirectory) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    record,
                    "Server-only runtime dependency is reachable from @/modules/it/client.",
                ));
                continue;
            }

            if (sourcePath !== null) pending.push(sourcePath);
        }
    }

    return violations;
}

function relativeFilePath(filePath, rootPath) {
    return relative(rootPath, filePath).split(sep).join("/");
}

const capabilityRecipientPolicyFiles = Object.freeze([
    "modules/routine/application/recipients.ts",
    "modules/routine/application/scheduler.ts",
    "modules/routine/application/reminders.ts",
    "modules/stock/infrastructure/notifications/notifications.ts",
    "modules/stock/infrastructure/notifications/outbox.ts",
    "modules/it/application/email-request/notifications.ts",
]);

const legacyEmailRequestOwnershipPrefixes = Object.freeze([
    "components/email",
    "components/dashboard/context/email-request",
    "components/dashboard/feedback/EmailRequestSectionSkeleton.tsx",
    "constants/email-request.ts",
    "hooks/useEmailRequestHistory.ts",
    "lib/line/flex-messages/email-request.ts",
    "lib/services/email-request",
    "lib/validations/email-request.ts",
    "types/email-request.ts",
]);

function getLegacyEmailRequestOwnershipViolation(filePath, rootPath) {
    if (isTestSource(filePath, rootPath)) return null;

    const relativePath = relativeFilePath(filePath, rootPath);
    const legacyPrefix = legacyEmailRequestOwnershipPrefixes.find((prefix) =>
        relativePath === prefix || relativePath.startsWith(`${prefix}/`),
    );
    if (legacyPrefix === undefined) return null;

    return `${relativePath} is a retired Email Request ownership path; use modules/it.`;
}

function normalizeImportSpecifier(filePath, rootPath, moduleSpecifier) {
    const resolvedImport = moduleSpecifier.startsWith("@/")
        ? resolve(rootPath, moduleSpecifier.slice(2))
        : getImportSourcePath(moduleSpecifier, filePath, rootPath);
    return resolvedImport === null
        ? moduleSpecifier
        : `@/${relativeFilePath(resolvedImport, rootPath).replace(/\.[cm]?[jt]sx?$/, "")}`;
}

function getEmailRequestCompositionViolations(rootPath, sourceFiles) {
    const violations = [];
    const serverRoutePath = resolve(rootPath, "app/api/email-request/route.ts");
    if (sourceFiles.includes(serverRoutePath)) {
        const normalizedImports = getImports(serverRoutePath).map((record) =>
            normalizeImportSpecifier(serverRoutePath, rootPath, record.moduleSpecifier),
        );
        if (!normalizedImports.includes("@/modules/it")
            && !normalizedImports.includes("@/modules/it/index")) {
            violations.push(
                "app/api/email-request/route.ts must consume Email Request through @/modules/it.",
            );
        }
    }

    for (const routePath of [
        "app/dashboard/email-request/page.tsx",
        "app/dashboard/email-request/loading.tsx",
        "components/dashboard/sections/EmailRequestSection.tsx",
    ]) {
        const filePath = resolve(rootPath, routePath);
        if (!sourceFiles.includes(filePath)) continue;

        const normalizedImports = getImports(filePath).map((record) =>
            normalizeImportSpecifier(filePath, rootPath, record.moduleSpecifier),
        );
        if (!normalizedImports.includes("@/modules/it/client")) {
            violations.push(
                `${routePath} must consume Email Request presentation through @/modules/it/client.`,
            );
        }
    }

    return violations;
}

function getEmailRequestOutboxProcessorViolation(rootPath) {
    const filePath = resolve(rootPath, "lib/services/outbox/processor.ts");
    if (!existsSync(filePath)) return null;

    const source = readFileSync(filePath, "utf8");
    const hasPublicDispatcherImport = /import\s*\{[^}]*\bdispatchITEmailRequestOutbox\b[^}]*\}\s*from\s*["']@\/modules\/it["']/.test(source);
    const callsPublicDispatcher = /\bdispatchITEmailRequestOutbox\s*\(/.test(source);
    const ownsEmailRequestSemantics = /\b(?:EmailRequestData|parseEmailRequestOutboxPayload|generateEmailRequestFlexMessage|LINE_IT_TEAM_USER_ID|needsDocumentSystem|sharedDriveAccess|replyEmail)\b/.test(source);

    if (hasPublicDispatcherImport && callsPublicDispatcher && !ownsEmailRequestSemantics) {
        return null;
    }

    return "The shared Outbox Processor must delegate Email Request semantics through the public @/modules/it dispatcher.";
}

function getCapabilityRecipientRoleViolations(rootPath, sourceFiles) {
    const forbiddenRolePatterns = [
        /\bRole\.ADMIN\b/,
        /\brole\s*===\s*["']ADMIN["']/,
        /\brole\s*:\s*["']ADMIN["']/,
    ];

    return capabilityRecipientPolicyFiles.flatMap((relativePath) => {
        const filePath = resolve(rootPath, relativePath);
        if (!sourceFiles.includes(filePath)) return [];

        const source = readFileSync(filePath, "utf8");
        return forbiddenRolePatterns.some((pattern) => pattern.test(source))
            ? [`${relativePath} must not use User.role ADMIN for business notification recipient policy.`]
            : [];
    });
}

function describeViolation(filePath, rootPath, importRecord, message) {
    return `${relativeFilePath(filePath, rootPath)}:${importRecord.line} imports "${importRecord.moduleSpecifier}": ${message}`;
}

function getBoundaryViolation(owner, target) {
    if (owner.kind === "shared" && target.kind === "modules") {
        return "shared/ cannot depend on business modules.";
    }

    if (target.kind !== "modules" || target.moduleName === null) {
        return null;
    }

    const publicApi = `@/modules/${target.moduleName}`;

    const isAuthPresentationConsumer = owner.kind === "external"
        || (owner.kind === "module" && owner.name !== "auth");

    if (isAuthPresentationConsumer
        && target.moduleName === "auth"
        && target.pathSegments[0] === "presentation") {
        return "Auth presentation consumers must use @/modules/auth/client.";
    }

    const isLinePresentationConsumer = owner.kind === "external"
        || (owner.kind === "module" && owner.name !== "line");

    if (isLinePresentationConsumer
        && target.moduleName === "line"
        && target.pathSegments[0] === "presentation") {
        return "LINE presentation consumers must use @/modules/line/client.";
    }

    if (target.isPublicEntryPoint) {
        return null;
    }

    if (owner.kind === "module" && owner.name === target.moduleName) {
        return null;
    }

    if (owner.kind === "module") {
        return `cross-module dependencies must use the target module public entry point "${publicApi}".`;
    }

    return `external consumers must use the target module public API "${publicApi}".`;
}

// Production has no reverse proxy in the request path, so every API body read
// must be bounded. Route handlers read bodies only through
// lib/server/request-body.ts (or helpers built on it, such as
// lib/server/route-json-body.ts) with a limit from lib/ssot/request-limits.ts.
// The rule covers app/api plus the places route helpers live: module
// presentation layers (modules/**/presentation/**) and lib/server/**. Tests are
// excluded. Reads on a locally constructed Request (e.g. lib/server/request-body.ts
// readBoundedFormData and modules/it/presentation/http/ticket-create-request.ts
// re-parsing already-bounded bytes) are not reads of the incoming request and are
// not flagged, so they need no exemption.
const rawRequestBodyMethods = new Set(["json", "text", "formData", "arrayBuffer", "blob"]);
const rawRequestBodyIdentifiers = new Set(["request", "req"]);
const rawRequestBodyTypeNames = new Set(["Request", "NextRequest"]);
/** Each exemption must state why the file cannot use the bounded reader. */
const rawRequestBodyExemptions = new Map([
    [
        "app/api/line/webhook/route.ts",
        "LINE signature verification must run over the exact raw body bytes; reading through the bounded UTF-8 decoder could change those bytes.",
    ],
]);

function isRawRequestBodyScope(filePath, rootPath) {
    const repositoryPath = relativeFilePath(filePath, rootPath);
    return pathIsWithin(filePath, resolve(rootPath, "app/api"))
        || pathIsWithin(filePath, resolve(rootPath, "lib/server"))
        || /^modules\/(?:[^/]+\/)+presentation\//.test(repositoryPath);
}

function getRequestTypedParameterNames(sourceFile) {
    const names = new Set(rawRequestBodyIdentifiers);

    function visit(node) {
        if (
            ts.isParameter(node)
            && ts.isIdentifier(node.name)
            && node.type !== undefined
            && ts.isTypeReferenceNode(node.type)
            && ts.isIdentifier(node.type.typeName)
            && rawRequestBodyTypeNames.has(node.type.typeName.text)
        ) {
            names.add(node.name.text);
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return names;
}

function isRequestReceiver(expression, requestNames) {
    if (ts.isIdentifier(expression)) return requestNames.has(expression.text);
    // request.clone().json() reads the same unbounded stream.
    return ts.isCallExpression(expression)
        && ts.isPropertyAccessExpression(expression.expression)
        && expression.expression.name.text === "clone"
        && ts.isIdentifier(expression.expression.expression)
        && requestNames.has(expression.expression.expression.text);
}

// Body reads are zero-argument calls; this cheap prefilter skips the TypeScript
// parse for the many route files whose only matches are e.g. NextResponse.json({...}).
const rawRequestBodyCallPattern = /\.(?:json|text|formData|arrayBuffer|blob)\(\s*\)/;

function getRawRequestBodyReads(filePath) {
    const contents = readFileSync(filePath, "utf8");
    if (!rawRequestBodyCallPattern.test(contents)) return [];
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const requestNames = getRequestTypedParameterNames(sourceFile);
    const reads = [];

    function visit(node) {
        if (
            ts.isCallExpression(node)
            && ts.isPropertyAccessExpression(node.expression)
            && rawRequestBodyMethods.has(node.expression.name.text)
            && isRequestReceiver(node.expression.expression, requestNames)
        ) {
            reads.push({
                line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
                method: node.expression.name.text,
            });
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return reads;
}

function getRawRequestBodyReadViolations(
    rootPath,
    sourceFiles,
    exemptions = rawRequestBodyExemptions,
) {
    const violations = [];
    const exemptFilesWithReads = new Set();

    for (const filePath of sourceFiles) {
        if (!isRawRequestBodyScope(filePath, rootPath) || isTestSource(filePath, rootPath)) continue;
        const reads = getRawRequestBodyReads(filePath);
        if (reads.length === 0) continue;

        const repositoryPath = relativeFilePath(filePath, rootPath);
        if (exemptions.has(repositoryPath)) {
            exemptFilesWithReads.add(repositoryPath);
            continue;
        }
        for (const read of reads) {
            violations.push(
                `${repositoryPath}:${read.line} reads the request body with request.${read.method}() directly. `
                + "Read it through a bounded reader from lib/server/request-body.ts "
                + "(for JSON routes, readRouteJsonBody in lib/server/route-json-body.ts) "
                + "with a limit from lib/ssot/request-limits.ts, or add a justified entry "
                + "to rawRequestBodyExemptions in scripts/check-architecture.mjs.",
            );
        }
    }

    for (const exemptPath of exemptions.keys()) {
        if (
            sourceFiles.includes(resolve(rootPath, exemptPath))
            && !exemptFilesWithReads.has(exemptPath)
        ) {
            violations.push(
                `${exemptPath} is listed in rawRequestBodyExemptions but no longer reads the request body directly; remove the stale exemption.`,
            );
        }
    }

    return violations;
}

// Every browser-callable mutation in app/api must pass the shared CSRF contract
// in lib/auth/csrf.ts (trusted Origin + X-Requested-With) before it
// authenticates, reads the body or causes side effects. Only machine-to-machine
// endpoints with their own authentication may be exempt.
const trustedMutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const trustedMutationModule = "@/lib/auth/csrf";
/** Each exemption must state why the route is not a browser mutation. */
const trustedMutationExemptions = new Map([
    [
        "app/api/cron/notification-outbox/route.ts",
        "Machine-to-machine cron trigger authenticated by a shared secret; sent by the scheduler, never by a browser, so it carries no Origin.",
    ],
    [
        "app/api/cron/routine-scheduler/route.ts",
        "Machine-to-machine cron trigger authenticated by a shared secret; sent by the scheduler, never by a browser, so it carries no Origin.",
    ],
    [
        "app/api/cron/it-ticket-auto-close/route.ts",
        "Machine-to-machine cron trigger authenticated by a shared secret; sent by the scheduler, never by a browser, so it carries no Origin.",
    ],
    [
        "app/api/auth/cleanup/route.ts",
        "Machine-to-machine maintenance endpoint authenticated by a shared secret; not called by browser clients.",
    ],
    [
        "app/api/audit-logs/cleanup/route.ts",
        "Machine-to-machine maintenance endpoint authenticated by a shared secret; not called by browser clients.",
    ],
    [
        "app/api/it/attachments/cleanup/route.ts",
        "Machine-to-machine maintenance endpoint authenticated by a shared secret; not called by browser clients.",
    ],
    [
        "app/api/leave/attachments/cleanup/route.ts",
        "Machine-to-machine maintenance endpoint authenticated by a shared secret; not called by browser clients.",
    ],
    [
        "app/api/line/webhook/route.ts",
        "Called by LINE platform servers (no browser Origin) and authenticated by the LINE HMAC signature over the raw body.",
    ],
]);

function isRouteHandlerSource(filePath) {
    return /^route\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(filePath.split(/[\\/]/).at(-1) ?? "");
}

function hasExportModifier(node) {
    return ts.canHaveModifiers(node)
        && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function getTrustedMutationLocalNames(sourceFile) {
    const names = { wrapper: new Set(), assertion: new Set() };
    for (const statement of sourceFile.statements) {
        if (
            !ts.isImportDeclaration(statement)
            || getStringLiteralText(statement.moduleSpecifier) !== trustedMutationModule
            || statement.importClause?.isTypeOnly
        ) continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
        for (const element of bindings.elements) {
            if (element.isTypeOnly) continue;
            const importedName = (element.propertyName ?? element.name).text;
            if (importedName === "withTrustedMutation") names.wrapper.add(element.name.text);
            if (importedName === "assertTrustedMutationRequest") names.assertion.add(element.name.text);
        }
    }
    return names;
}

function isCallTo(node, localNames) {
    return ts.isCallExpression(node)
        && ts.isIdentifier(node.expression)
        && localNames.has(node.expression.text);
}

function containsAwait(node) {
    let found = false;
    function visit(child) {
        if (found) return;
        // Awaits inside nested functions do not run before the statement completes.
        if (ts.isFunctionLike(child)) return;
        if (ts.isAwaitExpression(child)) {
            found = true;
            return;
        }
        ts.forEachChild(child, visit);
    }
    visit(node);
    return found;
}

function containsCallTo(node, localNames) {
    let found = false;
    function visit(child) {
        if (found) return;
        if (ts.isFunctionLike(child)) return;
        if (isCallTo(child, localNames)) {
            found = true;
            return;
        }
        ts.forEachChild(child, visit);
    }
    visit(node);
    return found;
}

/**
 * A function-declaration handler is guarded when a top-level statement of its
 * body calls the CSRF guard before the body's first await, i.e. before
 * authentication, body reads or persistence can start.
 */
function assertsTrustedMutationFirst(body, guardNames) {
    if (body === undefined || guardNames.size === 0) return false;
    for (const statement of body.statements) {
        if (containsCallTo(statement, guardNames)) return true;
        if (containsAwait(statement)) return false;
    }
    return false;
}

function getUnguardedMutationHandlers(filePath) {
    const contents = readFileSync(filePath, "utf8");
    if (!/\b(?:POST|PUT|PATCH|DELETE)\b/.test(contents)) return [];
    const sourceFile = ts.createSourceFile(
        filePath,
        contents,
        ts.ScriptTarget.Latest,
        true,
        getScriptKind(filePath),
    );
    const localNames = getTrustedMutationLocalNames(sourceFile);
    const unguarded = [];
    const lineOf = (node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

    for (const statement of sourceFile.statements) {
        if (
            ts.isFunctionDeclaration(statement)
            && hasExportModifier(statement)
            && statement.name !== undefined
            && trustedMutationMethods.has(statement.name.text)
        ) {
            // Also accepts the curried form `return withTrustedMutation(handler)(request)`.
            const guardNames = new Set([...localNames.assertion, ...localNames.wrapper]);
            if (!assertsTrustedMutationFirst(statement.body, guardNames)) {
                unguarded.push({ method: statement.name.text, line: lineOf(statement) });
            }
            continue;
        }
        if (ts.isVariableStatement(statement) && hasExportModifier(statement)) {
            for (const declaration of statement.declarationList.declarations) {
                if (!ts.isIdentifier(declaration.name) || !trustedMutationMethods.has(declaration.name.text)) continue;
                if (declaration.initializer === undefined || !isCallTo(declaration.initializer, localNames.wrapper)) {
                    unguarded.push({ method: declaration.name.text, line: lineOf(declaration) });
                }
            }
            continue;
        }
        // Re-exports such as `export { handler as POST }` cannot be verified.
        if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
            for (const element of statement.exportClause.elements) {
                if (trustedMutationMethods.has(element.name.text)) {
                    unguarded.push({ method: element.name.text, line: lineOf(element) });
                }
            }
        }
    }
    return unguarded;
}

function getTrustedMutationViolations(rootPath, sourceFiles) {
    const apiRoot = resolve(rootPath, "app/api");
    const violations = [];
    const exemptFilesWithMutations = new Set();

    for (const filePath of sourceFiles) {
        if (
            !pathIsWithin(filePath, apiRoot)
            || isTestSource(filePath, rootPath)
            || !isRouteHandlerSource(filePath)
        ) continue;
        const unguarded = getUnguardedMutationHandlers(filePath);
        if (unguarded.length === 0) continue;

        const repositoryPath = relativeFilePath(filePath, rootPath);
        if (trustedMutationExemptions.has(repositoryPath)) {
            exemptFilesWithMutations.add(repositoryPath);
            continue;
        }
        for (const handler of unguarded) {
            violations.push(
                `${repositoryPath}:${handler.line} exports ${handler.method} without the trusted-mutation CSRF guard. `
                + "Wrap it as `export const " + handler.method + " = withTrustedMutation(...)` "
                + "(or call assertTrustedMutationRequest before the first await) from lib/auth/csrf.ts, "
                + "or add a justified machine-to-machine entry to trustedMutationExemptions in scripts/check-architecture.mjs.",
            );
        }
    }

    for (const exemptPath of trustedMutationExemptions.keys()) {
        if (
            sourceFiles.includes(resolve(rootPath, exemptPath))
            && !exemptFilesWithMutations.has(exemptPath)
        ) {
            violations.push(
                `${exemptPath} is listed in trustedMutationExemptions but no longer exports an unguarded mutation; remove the stale exemption.`,
            );
        }
    }

    return violations;
}

function checkArchitecture(options = {}) {
    // Graph rules share transpilation results only within this synchronous scan.
    // Later scans must read edited files again, even for the same repository root.
    /** @type {Map<string, ReturnType<typeof getImports>>} */
    const runtimeImports = new Map();
    /** @param {string} filePath @returns {ReturnType<typeof getImports>} */
    const getRuntimeImports = (filePath) => {
        const cached = runtimeImports.get(filePath);
        if (cached !== undefined) {
            return cached;
        }
        const imports = getImports(filePath, true);
        runtimeImports.set(filePath, imports);
        return imports;
    };
    const rootPath = resolve(options.repositoryRoot ?? repositoryRoot);
    const modulesRoot = resolve(rootPath, "modules");
    const sharedRoot = resolve(rootPath, "shared");
    const architectureRoots = [modulesRoot, sharedRoot];
    const missingRoots = architectureRoots.filter((directoryPath) => !existsSync(directoryPath));
    const violations = missingRoots.map((directoryPath) => (
        `Missing architecture directory: ${relativeFilePath(directoryPath, rootPath)}/`
    ));

    if (missingRoots.length > 0) {
        return { sourceFiles: [], violations };
    }

    const sourceFiles = getSourceFiles(rootPath).sort();

    for (const filePath of sourceFiles) {
        const legacyEmailRequestOwnershipViolation =
            getLegacyEmailRequestOwnershipViolation(filePath, rootPath);
        if (legacyEmailRequestOwnershipViolation !== null) {
            violations.push(legacyEmailRequestOwnershipViolation);
        }

        const emailRequestPersistenceViolation = getEmailRequestPersistenceViolation(
            filePath,
            rootPath,
        );
        if (emailRequestPersistenceViolation !== null) {
            violations.push(emailRequestPersistenceViolation);
        }

        const departmentPersistenceViolation = getDepartmentPersistenceViolation(
            filePath,
            rootPath,
        );
        if (departmentPersistenceViolation !== null) {
            violations.push(departmentPersistenceViolation);
        }

        const notificationPersistenceViolation = getNotificationPersistenceViolation(
            filePath,
            rootPath,
        );
        if (notificationPersistenceViolation !== null) {
            violations.push(notificationPersistenceViolation);
        }

        const auditLogPersistenceViolation = getAuditLogPersistenceViolation(
            filePath,
            rootPath,
        );
        if (auditLogPersistenceViolation !== null) {
            violations.push(auditLogPersistenceViolation);
        }

        const lineAccountLinkPersistenceViolation =
            getLineAccountLinkPersistenceViolation(filePath, rootPath);
        if (lineAccountLinkPersistenceViolation !== null) {
            violations.push(lineAccountLinkPersistenceViolation);
        }

        const authPersistenceViolation = getAuthPersistenceViolation(
            filePath,
            rootPath,
        );
        if (authPersistenceViolation !== null) {
            violations.push(authPersistenceViolation);
        }

        const owner = getOwner(filePath, modulesRoot, sharedRoot);

        for (const importRecord of getImports(filePath)) {
            const lineITApiRouteDependencyViolation =
                getLineITApiRouteDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (lineITApiRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    lineITApiRouteDependencyViolation,
                ));
                continue;
            }

            const auditApiRouteDependencyViolation = getAuditApiRouteDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (auditApiRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    auditApiRouteDependencyViolation,
                ));
                continue;
            }

            const auditDashboardRouteDependencyViolation =
                getAuditDashboardRouteDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (auditDashboardRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    auditDashboardRouteDependencyViolation,
                ));
                continue;
            }

            const auditDependencyViolation = getAuditDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (auditDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    auditDependencyViolation,
                ));
                continue;
            }

            const auditLegacyDependencyViolation = getAuditLegacyDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (auditLegacyDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    auditLegacyDependencyViolation,
                ));
                continue;
            }

            const notificationDashboardRouteDependencyViolation =
                getNotificationDashboardRouteDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (notificationDashboardRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    notificationDashboardRouteDependencyViolation,
                ));
                continue;
            }

            const notificationNavbarDependencyViolation =
                getNotificationNavbarDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (notificationNavbarDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    notificationNavbarDependencyViolation,
                ));
                continue;
            }

            const departmentRouteDependencyViolation = getDepartmentRouteDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (departmentRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    departmentRouteDependencyViolation,
                ));
                continue;
            }

            const departmentDependencyViolation = getDepartmentDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (departmentDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    departmentDependencyViolation,
                ));
                continue;
            }

            const deletedEmployeeCompatibilityViolation =
                getDeletedEmployeeCompatibilityViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedEmployeeCompatibilityViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedEmployeeCompatibilityViolation,
                ));
                continue;
            }

            const deletedStockCompatibilityViolation =
                getDeletedStockCompatibilityViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedStockCompatibilityViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedStockCompatibilityViolation,
                ));
                continue;
            }

            const deletedStockProviderViolation = getDeletedStockProviderViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (deletedStockProviderViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedStockProviderViolation,
                ));
                continue;
            }

            const deletedNotificationPresentationViolation =
                getDeletedNotificationPresentationViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedNotificationPresentationViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedNotificationPresentationViolation,
                ));
                continue;
            }

            const deletedAuditPresentationViolation =
                getDeletedAuditPresentationViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedAuditPresentationViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedAuditPresentationViolation,
                ));
                continue;
            }

            const legacyNotificationCompatibilityViolation =
                getLegacyNotificationCompatibilityViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (legacyNotificationCompatibilityViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    legacyNotificationCompatibilityViolation,
                ));
                continue;
            }

            const leaveRouteDependencyViolation = getLeaveRouteDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (leaveRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    leaveRouteDependencyViolation,
                ));
                continue;
            }

            const routineRouteDependencyViolation = getRoutineRouteDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (routineRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    routineRouteDependencyViolation,
                ));
                continue;
            }

            const routineDependencyViolation = getRoutineDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (routineDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    routineDependencyViolation,
                ));
                continue;
            }

            const stockRouteDependencyViolation = getStockRouteDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (stockRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    stockRouteDependencyViolation,
                ));
                continue;
            }

            const employeeDependencyViolation = getEmployeeDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (employeeDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    employeeDependencyViolation,
                ));
                continue;
            }

            const employeeDashboardRouteDependencyViolation =
                getEmployeeDashboardRouteDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (employeeDashboardRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    employeeDashboardRouteDependencyViolation,
                ));
                continue;
            }

            const notificationRouteDependencyViolation =
                getNotificationRouteDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (notificationRouteDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    notificationRouteDependencyViolation,
                ));
                continue;
            }

            const notificationDependencyViolation = getNotificationDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (notificationDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    notificationDependencyViolation,
                ));
                continue;
            }

            const deletedAuthBrowserDependencyViolation =
                getDeletedAuthBrowserDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedAuthBrowserDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedAuthBrowserDependencyViolation,
                ));
                continue;
            }

            const deletedLineCompatibilityViolation =
                getDeletedLineCompatibilityViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (deletedLineCompatibilityViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    deletedLineCompatibilityViolation,
                ));
                continue;
            }

            const stockProviderDependencyViolation = getStockProviderDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (stockProviderDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    stockProviderDependencyViolation,
                ));
                continue;
            }

            const authDependencyViolation = getAuthDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (authDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    authDependencyViolation,
                ));
                continue;
            }

            const lineDependencyViolation = getLineDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (lineDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    lineDependencyViolation,
                ));
                continue;
            }

            const stockDependencyViolation = getStockDependencyViolation(
                filePath,
                rootPath,
                importRecord.moduleSpecifier,
            );
            if (stockDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    stockDependencyViolation,
                ));
                continue;
            }

            const outboxProcessorStockDependencyViolation =
                getOutboxProcessorStockDependencyViolation(
                    filePath,
                    rootPath,
                    importRecord.moduleSpecifier,
                );
            if (outboxProcessorStockDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    outboxProcessorStockDependencyViolation,
                ));
                continue;
            }

            const moduleDependencyViolation = getModuleDependencyViolation(
                owner,
                importRecord.moduleSpecifier,
            );
            if (moduleDependencyViolation !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    moduleDependencyViolation,
                ));
                continue;
            }

            const target = getArchitectureTarget(
                importRecord.moduleSpecifier,
                filePath,
                rootPath,
                modulesRoot,
                sharedRoot,
            );
            if (target === null) {
                continue;
            }

            const message = getBoundaryViolation(owner, target);
            if (message !== null) {
                violations.push(describeViolation(
                    filePath,
                    rootPath,
                    importRecord,
                    message,
                ));
            }
        }
    }

    violations.push(...getCapabilityRecipientRoleViolations(rootPath, sourceFiles));
    violations.push(...getRawRequestBodyReadViolations(
        rootPath,
        sourceFiles,
        // Test-only override; the repository check always uses the map above.
        options.rawRequestBodyExemptions ?? rawRequestBodyExemptions,
    ));
    violations.push(...getTrustedMutationViolations(rootPath, sourceFiles));
    violations.push(...getEmailRequestCompositionViolations(rootPath, sourceFiles));
    const emailRequestOutboxProcessorViolation =
        getEmailRequestOutboxProcessorViolation(rootPath);
    if (emailRequestOutboxProcessorViolation !== null) {
        violations.push(emailRequestOutboxProcessorViolation);
    }
    violations.push(...getEmployeeDashboardRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getAuditApiRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getAuditDashboardRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getNotificationDashboardRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getNotificationNavbarCompositionViolations(rootPath, sourceFiles));
    violations.push(...getNotificationRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getStockLiffRouteCompositionViolations(rootPath, sourceFiles));
    violations.push(...getRoutinePresentationRouteCompositionViolations(rootPath, sourceFiles));
    const sharedStatusPresentationViolation = getSharedStatusPresentationViolation(rootPath);
    if (sharedStatusPresentationViolation !== null) {
        violations.push(sharedStatusPresentationViolation);
    }
    violations.push(...getLeaveClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getEmployeeClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getNotificationClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getAuthorizationClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getAuditClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getAuthClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getLineClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getStockClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getRoutineClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getITClientGraphViolations(rootPath, getRuntimeImports));
    violations.push(...getClientReachableServerEntryViolations(rootPath, sourceFiles, "leave", getRuntimeImports));
    violations.push(...getClientReachableServerEntryViolations(rootPath, sourceFiles, "employee", getRuntimeImports));
    violations.push(...getClientReachableServerEntryViolations(rootPath, sourceFiles, "department", getRuntimeImports, null));
    violations.push(...getClientReachableServerEntryViolations(rootPath, sourceFiles, "notification", getRuntimeImports));
    violations.push(...getClientReachableServerEntryViolations(
        rootPath,
        sourceFiles,
        "auth",
        getRuntimeImports,
        "@/modules/auth/client",
    ));
    violations.push(...getClientReachableServerEntryViolations(
        rootPath,
        sourceFiles,
        "line",
        getRuntimeImports,
        "@/modules/line/client",
    ));
    return { sourceFiles, violations };
}

function reportResult(result) {
    if (result.violations.length === 0) {
        process.stdout.write(
            `Architecture check passed: checked ${result.sourceFiles.length} repository source file(s) for module boundaries.\n`,
        );
        return;
    }

    console.error(`Architecture check failed with ${result.violations.length} violation(s).`);
    for (const violation of result.violations) {
        console.error(`- ${violation}`);
    }
    process.exitCode = 1;
}

export { checkArchitecture, trustedMutationExemptions };

const isMainModule = process.argv[1] !== undefined
    && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
    reportResult(checkArchitecture());
}
