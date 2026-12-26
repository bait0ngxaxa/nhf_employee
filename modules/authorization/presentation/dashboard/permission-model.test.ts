import { describe, expect, it } from "vitest";

import {
    EMPTY_PERMISSION_DRAFT,
    TEAM_INHERITED_SOURCE,
    buildPermissionRows,
    describeSources,
    getGrantableScopes,
    getNextScopeOnToggle,
    getOwnGrants,
    getTeamRoleInheritedGrants,
    getUserInheritedGrants,
    isBaseCapability,
    isIncompleteITOperator,
    planGrantChanges,
    setDraftScope,
    summarizeChanges,
    toggleGrantWithoutEffect,
    type InheritedGrant,
    type OwnGrant,
    type PermissionAudience,
    type PermissionCapability,
    type PermissionDraft,
    type PermissionRow,
} from "./permission-model";
import type {
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationUserDetailData,
} from "./types";

function capability(
    key: PermissionCapability["key"],
    supportedScopes: PermissionCapability["supportedScopes"],
    defaultScopes: PermissionCapability["defaultScopes"] = [],
): PermissionCapability {
    const [domain] = key.split(".");
    return {
        key,
        domain: domain as PermissionCapability["domain"],
        supportedScopes,
        defaultScopes,
        administrativelyGrantable: true,
    };
}

const employeeRead = capability("employee.read", ["ALL"], ["ALL"]);
const routineRead = capability("routine.task.read", ["CREATED", "ASSIGNED", "ALL"], ["CREATED", "ASSIGNED"]);
const stockProcess = capability("stock.request.process", ["ALL"]);
const emailRead = capability("email.request.read", ["OWN", "ALL"]);
const emailUpdate = capability("email.request.update", ["OWN", "ALL"]);
const itRead = capability("it.ticket.read", ["OWN", "ALL"], ["OWN"]);
const itComment = capability("it.ticket.comment", ["OWN", "ALL"], ["OWN"]);
const itManage = capability("it.ticket.manage", ["ALL"]);
const CAPABILITIES = [
    employeeRead, routineRead, stockProcess, emailRead, emailUpdate, itRead, itComment, itManage,
];

function own(capabilityKey: string, scope: string, hasEffect = true): OwnGrant {
    return { capabilityKey, scope, hasEffect };
}

function inherited(capabilityKey: string, scope: string, source = "ได้จากทีมคลัง"): InheritedGrant {
    return { capabilityKey, scope, source };
}

function draftOf(entries: Record<string, string | null>): PermissionDraft {
    return { ...EMPTY_PERMISSION_DRAFT, scopes: new Map(Object.entries(entries)) };
}

function rowOf(
    capabilityKey: string,
    { grants = [], from = [], draft = EMPTY_PERMISSION_DRAFT, audience = "USER" }: {
        readonly grants?: readonly OwnGrant[];
        readonly from?: readonly InheritedGrant[];
        readonly draft?: PermissionDraft;
        readonly audience?: PermissionAudience;
    },
): PermissionRow {
    const row = buildPermissionRows({
        capabilities: CAPABILITIES,
        audience,
        ownGrants: grants,
        inheritedGrants: from,
        draft,
        plan: planGrantChanges(grants, draft),
    }).find((item) => item.capabilityKey === capabilityKey);
    if (!row) throw new Error(`No row for ${capabilityKey}`);
    return row;
}

describe("grantable scopes", () => {
    it("offers only what the default policy does not already give", () => {
        expect(getGrantableScopes(employeeRead, "TEAM")).toEqual([]);
        expect(getGrantableScopes(routineRead, "TEAM")).toEqual(["ALL"]);
        expect(getGrantableScopes(stockProcess, "TEAM")).toEqual(["ALL"]);
    });

    it("puts the widest scope first when more than one can be chosen", () => {
        expect(getGrantableScopes(emailRead, "USER")).toEqual(["ALL", "OWN"]);
        expect(getGrantableScopes(emailUpdate, "TEAM_ROLE")).toEqual(["ALL", "OWN"]);
    });

    it("never offers the TEAM scope to a person", () => {
        const teamScoped = capability("stock.report.read", ["TEAM", "ALL"]);

        expect(getGrantableScopes(teamScoped, "TEAM")).toEqual(["ALL", "TEAM"]);
        expect(getGrantableScopes(teamScoped, "USER")).toEqual(["ALL"]);
    });

    it("separates base capabilities from ones that the server does not let us grant", () => {
        const deferred = { ...stockProcess, administrativelyGrantable: false };

        expect(isBaseCapability(employeeRead, "USER")).toBe(true);
        expect(isBaseCapability(routineRead, "USER")).toBe(false);
        expect(getGrantableScopes(deferred, "TEAM")).toEqual([]);
        expect(isBaseCapability(deferred, "TEAM")).toBe(false);
    });
});

describe("own and inherited grants", () => {
    it("keeps valid grants and marks the ones that change nothing", () => {
        const grant = (capabilityKey: string, scope: string) => ({
            capabilityKey, scope, capability: null, validation: { status: "VALID" as const },
        });
        const grants: readonly AuthorizationAdministrationGrantProjectionData[] = [
            grant("employee.read", "ALL"),
            grant("routine.task.read", "CREATED"),
            grant("stock.request.process", "ALL"),
            {
                ...grant("old.capability", "ALL"),
                validation: { status: "INVALID", code: "UNKNOWN_PERSISTED_CAPABILITY", reason: "unknown" },
            },
        ];

        expect(getOwnGrants(grants, CAPABILITIES, "TEAM")).toEqual([
            own("employee.read", "ALL", false),
            own("routine.task.read", "CREATED", false),
            own("stock.request.process", "ALL"),
        ]);
    });

    it("gives a TeamRole the valid grants of its Team", () => {
        expect(getTeamRoleInheritedGrants({
            teamGrants: [
                { teamId: 1, capabilityKey: "stock.request.process", scope: "ALL", capability: null, validation: { status: "VALID" } },
                { teamId: 1, capabilityKey: "old.capability", scope: "ALL", capability: null, validation: { status: "INVALID", code: "UNKNOWN_PERSISTED_CAPABILITY", reason: "unknown" } },
            ],
        })).toEqual([inherited("stock.request.process", "ALL", TEAM_INHERITED_SOURCE)]);
    });

    it("names the Team and TeamRole a person gets a grant from, and skips direct grants", () => {
        const team = { id: 1, key: "stock", name: "คลัง", isActive: true };
        const teamRole = { id: 2, teamId: 1, key: "head", name: "หัวหน้าคลัง", isActive: true };
        const base = { capability: "stock.request.process", scope: "ALL" } as const;
        const permissions = [{
            capability: { ...stockProcess, registered: true, description: "", supportedChannels: ["DASHBOARD"], runtimeAuthorizationMode: "CENTRAL_ONLY", administrativeStatus: "GRANTABLE" },
            allowed: true,
            scopes: ["ALL"],
            grants: [
                { ...base, source: { type: "TEAM", teamId: 1 }, origin: { type: "TEAM", teamId: 1, team } },
                { ...base, source: { type: "TEAM_ROLE", teamId: 1, teamRoleId: 2 }, origin: { type: "TEAM_ROLE", teamId: 1, team, teamRoleId: 2, teamRole } },
                { ...base, source: { type: "USER", userId: 7 }, origin: { type: "USER", userId: 7 } },
            ],
        }] satisfies AuthorizationAdministrationUserDetailData["resolverEffectivePermissions"];

        const grants = getUserInheritedGrants({ resolverEffectivePermissions: permissions });

        expect(grants).toHaveLength(2);
        expect(describeSources(grants)).toBe("ได้จากทีมคลัง · ได้จากหน้าที่ หัวหน้าคลัง ในทีมคลัง");
        expect(describeSources([...grants, ...grants])).toBe(describeSources(grants));
    });
});

describe("rows", () => {
    it("locks a row that another source already covers", () => {
        expect(rowOf("stock.request.process", { from: [inherited("stock.request.process", "ALL")] }))
            .toMatchObject({ locked: true, choices: [] });
        expect(rowOf("email.request.read", { from: [inherited("email.request.read", "ALL")] }).locked).toBe(true);
        expect(rowOf("stock.request.process", {}).locked).toBe(false);
    });

    it("keeps a row editable when the target also has its own grant", () => {
        const row = rowOf("stock.request.process", {
            grants: [own("stock.request.process", "ALL")],
            from: [inherited("stock.request.process", "ALL")],
        });

        expect(row).toMatchObject({ locked: false, scope: "ALL", persisted: true });
        expect(row.inherited).toHaveLength(1);
    });

    it("offers a person who inherits only OWN just the scope that adds something", () => {
        const from = [inherited("email.request.read", "OWN")];
        const row = rowOf("email.request.read", { from });

        expect(row).toMatchObject({ locked: false, scope: null, choices: ["ALL"] });
        expect(getNextScopeOnToggle(row, [])).toBe("ALL");
    });

    it("ignores an inherited scope that changes nothing", () => {
        expect(rowOf("routine.task.read", { from: [inherited("routine.task.read", "CREATED")] }))
            .toMatchObject({ locked: false, inherited: [] });
    });

    it("lets a pending addition be undone after another source starts to cover it", () => {
        const row = rowOf("stock.request.process", {
            from: [inherited("stock.request.process", "ALL")],
            draft: draftOf({ "stock.request.process": "ALL" }),
        });

        expect(row).toMatchObject({ locked: false, scope: "ALL" });
    });

    it("has no row for a base capability", () => {
        expect(() => rowOf("employee.read", {})).toThrow("No row for employee.read");
    });
});

describe("planGrantChanges", () => {
    it("never touches a capability the user did not touch", () => {
        const plan = planGrantChanges(
            [own("stock.request.process", "ALL"), own("employee.read", "ALL", false)],
            draftOf({ "email.request.read": "OWN" }),
        );

        expect(plan.add).toEqual([{ capabilityKey: "email.request.read", scope: "OWN" }]);
        expect(plan.remove).toEqual([]);
        expect(plan.changes).toMatchObject([{ kind: "ADD", from: null, to: "OWN" }]);
    });

    it.each(["email.request.read", "email.request.update"])(
        "counts a scope change of %s once",
        (capabilityKey) => {
            const plan = planGrantChanges(
                [own(capabilityKey, "ALL")],
                draftOf({ [capabilityKey]: "OWN" }),
            );

            expect(plan.add).toEqual([{ capabilityKey, scope: "OWN" }]);
            expect(plan.remove).toEqual([{ capabilityKey, scope: "ALL" }]);
            expect(plan.changes).toMatchObject([{ kind: "CHANGE", from: "ALL", to: "OWN" }]);
            expect(summarizeChanges(plan.changes)).toBe("เปลี่ยน 1 รายการ");
        },
    );

    it("handles both scopes persisted at once", () => {
        const both = [own("email.request.read", "OWN"), own("email.request.read", "ALL")];

        expect(rowOf("email.request.read", { grants: both }).scope).toBe("ALL");
        expect(planGrantChanges(both, draftOf({ "email.request.read": "OWN" }))).toMatchObject({
            add: [],
            remove: [{ capabilityKey: "email.request.read", scope: "ALL" }],
            changes: [{ kind: "CHANGE", from: "ALL", to: "OWN" }],
        });
        const removal = planGrantChanges(both, draftOf({ "email.request.read": null }));
        expect(removal.remove).toHaveLength(2);
        expect(removal.changes).toMatchObject([{ kind: "REMOVE" }]);
    });

    it("drops an item that a refresh shows as already satisfied", () => {
        const draft = draftOf({ "stock.request.process": "ALL", "email.request.read": null });

        expect(planGrantChanges([own("stock.request.process", "ALL")], draft))
            .toEqual({ add: [], remove: [], changes: [] });
    });

    it("stages the removal of a grant without effect and undoes it", () => {
        const grants = [own("routine.task.read", "CREATED", false), own("routine.task.read", "ALL")];
        const staged = toggleGrantWithoutEffect(EMPTY_PERMISSION_DRAFT, own("routine.task.read", "CREATED"));

        expect(planGrantChanges(grants, staged)).toMatchObject({
            add: [],
            remove: [{ capabilityKey: "routine.task.read", scope: "CREATED" }],
            changes: [{ kind: "REMOVE", hasEffect: false }],
        });
        const undone = toggleGrantWithoutEffect(staged, own("routine.task.read", "CREATED"));
        expect(planGrantChanges(grants, undone).changes).toEqual([]);
    });

    it("summarizes each kind of change once", () => {
        const plan = planGrantChanges(
            [own("email.request.read", "ALL"), own("stock.request.process", "ALL")],
            draftOf({ "email.request.read": "OWN", "stock.request.process": null, "it.ticket.read": "ALL", "it.ticket.comment": "ALL" }),
        );

        expect(summarizeChanges(plan.changes)).toBe("เพิ่ม 2 · เปลี่ยน 1 · นำออก 1 รายการ");
    });
});

describe("draft", () => {
    it("becomes clean when a change is undone", () => {
        const grants = [own("email.request.read", "ALL"), own("email.request.read", "OWN")];
        const removed = setDraftScope(EMPTY_PERMISSION_DRAFT, grants, "email.request.read", null);
        const row = rowOf("email.request.read", { grants, draft: removed });

        expect(removed.scopes.size).toBe(1);
        expect(row.change?.kind).toBe("REMOVE");
        const restored = setDraftScope(removed, grants, "email.request.read", getNextScopeOnToggle(row, grants));
        expect(restored.scopes.size).toBe(0);
    });

    it("becomes clean when an addition is unticked", () => {
        const added = setDraftScope(EMPTY_PERMISSION_DRAFT, [], "stock.request.process", "ALL");

        expect(setDraftScope(added, [], "stock.request.process", null).scopes.size).toBe(0);
    });
});

describe("IT operator check", () => {
    const rows = (
        grants: readonly OwnGrant[],
        from: readonly InheritedGrant[] = [],
        draft = EMPTY_PERMISSION_DRAFT,
    ): readonly PermissionRow[] => buildPermissionRows({
        capabilities: CAPABILITIES,
        audience: "USER",
        ownGrants: grants,
        inheritedGrants: from,
        draft,
        plan: planGrantChanges(grants, draft),
    });

    it("needs reading, replying and managing together, from any source", () => {
        const manage = own("it.ticket.manage", "ALL");

        expect(isIncompleteITOperator(rows([]))).toBe(false);
        expect(isIncompleteITOperator(rows([manage]))).toBe(true);
        expect(isIncompleteITOperator(rows([manage, own("it.ticket.read", "ALL")]))).toBe(true);
        expect(isIncompleteITOperator(rows(
            [manage, own("it.ticket.read", "ALL")],
            [inherited("it.ticket.comment", "ALL")],
        ))).toBe(false);
        expect(isIncompleteITOperator(rows([], [inherited("it.ticket.manage", "ALL")]))).toBe(true);
    });

    it("follows the draft", () => {
        expect(isIncompleteITOperator(rows([], [], draftOf({ "it.ticket.manage": "ALL" })))).toBe(true);
        expect(isIncompleteITOperator(rows(
            [own("it.ticket.manage", "ALL")],
            [],
            draftOf({ "it.ticket.manage": null }),
        ))).toBe(false);
    });
});
