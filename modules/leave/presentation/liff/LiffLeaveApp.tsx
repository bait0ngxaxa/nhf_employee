"use client";

import { useSearchParams } from "next/navigation";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ReactElement,
} from "react";
import { toast } from "sonner";

import { ErrorState, LoadingState } from "@/components/ui/state";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
    cancelLiffLeave,
    confirmLiffLeaveNotTaken,
    decideLiffLeaveCancellation,
    fetchLiffLeaveApprovals,
    fetchLiffLeaveProfile,
    fetchLiffLeaveRequest,
    requestLiffLeaveNotTaken,
    submitLiffLeaveDecision,
} from "./api";
import { fetchLiffHome } from "@/modules/line/client";
import {
    isRecoveredLiffMutation,
    LIFF_SESSION_RECOVERED_MUTATION_MESSAGE,
    LiffApiError,
} from "@/modules/line/client";
import type { LeaveHistoryFilters } from "../../application/queries/history-filters";
import type { LeavePresentationCapabilities } from "../../application/types";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import { describeApprovalLeave, describeDecisionEffect, isApproverAction, listApprovalWarnings } from "../approval-request";
import type { ApproverLeaveAction, EmployeeLeaveAction, LiffLeaveApprovalItem, LiffLeaveApprovalsResponse, LiffLeaveProfileResponse, LiffLeaveRequestDetail as LiffLeaveRequestDetailData } from "../types";

import { LiffLeaveApprovals, countWaitingApprovals } from "./LiffLeaveApprovals";
import {
    LiffLeaveDecisionSheet,
    type LiffLeaveMutationIntent,
} from "./LiffLeaveDecisionSheet";
import { LiffLeaveHistory } from "./LiffLeaveHistory";
import { LiffLeaveOverview } from "./LiffLeaveOverview";
import { LiffLeaveRequestDetail } from "./LiffLeaveRequestDetail";
import { LiffLeaveRequestForm } from "./LiffLeaveRequestForm";
import type { LiffHomeResponse } from "@/modules/line/client";

type LeaveViewState = "LOADING" | "READY" | "ERROR";
type LeaveTab = "mine" | "approvals";
type ApprovalCategory = "pending" | "notTakenPending" | "cancellationPending";
type LeaveDeepLinkNoticeSession = {
    intentKey: string | null;
    notice: string | null;
};

const INITIAL_APPROVAL_PAGES = {
    pendingPage: 1,
    notTakenPage: 1,
    cancellationPage: 1,
} as const;

const EMPTY_APPROVALS: LiffLeaveApprovalsResponse = {
    pending: [],
    notTakenPending: [],
    cancellationPending: [],
    metadata: {
        pending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
        notTakenPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
        cancellationPending: { currentPage: 1, totalPages: 0, totalItems: 0, itemsPerPage: 10 },
    },
    hasActionableWork: false,
};

const DEEP_LINK_ACTIONS = new Set(["approve", "review", "cancel", "not-taken"]);

type LeaveDeepLinkAction = "approve" | "review" | "cancel" | "not-taken";

export type LeaveDeepLinkIntent =
    | { kind: "none" }
    | {
        kind: "invalid";
        key: string;
        message: string;
    }
    | {
        kind: "detail";
        key: string;
        requestId: string;
        actionIntent: LeaveDeepLinkAction | null;
    };

export function parseLiffLeaveDeepLink(searchParams: Pick<URLSearchParams, "get">): LeaveDeepLinkIntent {
    const requestId = searchParams.get("requestId");
    if (!requestId) {
        return { kind: "none" };
    }

    const rawActionIntent = searchParams.get("action");
    const actionIntent = rawActionIntent && DEEP_LINK_ACTIONS.has(rawActionIntent)
        ? rawActionIntent as LeaveDeepLinkAction
        : null;
    const key = `${requestId}:${rawActionIntent ?? ""}`;

    if (!/^[A-Za-z0-9_-]{1,64}$/.test(requestId)) {
        return {
            kind: "invalid",
            key,
            message: "ลิงก์คำขอลาไม่ถูกต้อง กำลังแสดงรายการของคุณตามปกติ",
        };
    }

    return {
        kind: "detail",
        key,
        requestId,
        actionIntent,
    };
}

export function canUseLiffLeaveAction(
    action: EmployeeLeaveAction | ApproverLeaveAction,
    capabilities: LeavePresentationCapabilities | null,
): boolean {
    if (!capabilities) return false;

    switch (action) {
        case "CANCEL":
        case "REQUEST_CANCELLATION":
            return capabilities.canCancelOwnRequests;
        case "REQUEST_NOT_TAKEN":
            return capabilities.canRequestOwnNotTaken;
        case "APPROVE":
        case "REJECT":
            return capabilities.canApproveAssignedRequests;
        case "CONFIRM_NOT_TAKEN":
            return capabilities.canConfirmAssignedNotTaken;
        case "CONFIRM_CANCELLATION":
        case "REJECT_CANCELLATION":
            // LIFF cancellation decisions remain Leave-domain-authorized.
            return true;
    }
}

function getViewError(error: unknown): string {
    if (error instanceof LiffApiError) return error.message;
    return "ไม่สามารถโหลดข้อมูล Leave ได้ กรุณาลองใหม่อีกครั้ง";
}

export function LiffLeaveApp(): ReactElement {
    const searchParams = useSearchParams();
    const deepLinkIntent = parseLiffLeaveDeepLink(searchParams);
    const deepLinkIntentKey = deepLinkIntent.kind === "none"
        ? null
        : deepLinkIntent.key;
    const deepLinkRequestId = deepLinkIntent.kind === "detail"
        ? deepLinkIntent.requestId
        : null;
    const actionIntent = deepLinkIntent.kind === "detail"
        ? deepLinkIntent.actionIntent
        : null;
    const deepLinkHandledRef = useRef<string | null>(null);
    const [deepLinkNoticeSession, setDeepLinkNoticeSession] =
        useState<LeaveDeepLinkNoticeSession>({ intentKey: null, notice: null });
    if (deepLinkNoticeSession.intentKey !== deepLinkIntentKey) {
        setDeepLinkNoticeSession({
            intentKey: deepLinkIntentKey,
            notice: deepLinkIntent.kind === "invalid" ? deepLinkIntent.message : null,
        });
    }
    const [state, setState] = useState<LeaveViewState>("LOADING");
    const [viewError, setViewError] = useState<string | null>(null);
    const [profile, setProfile] = useState<LiffLeaveProfileResponse | null>(null);
    const [approvals, setApprovals] = useState<LiffLeaveApprovalsResponse>(EMPTY_APPROVALS);
    const [leaveCapabilities, setLeaveCapabilities] = useState<LeavePresentationCapabilities | null>(null);
    const [approvalError, setApprovalError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<LeaveTab>("mine");
    const [hadApprovalWork, setHadApprovalWork] = useState(false);
    const [profilePage, setProfilePage] = useState(1);
    const [historyFilters, setHistoryFilters] = useState<LeaveHistoryFilters>({});
    const [approvalPages, setApprovalPages] = useState({ ...INITIAL_APPROVAL_PAGES });
    const [isProfileLoading, setIsProfileLoading] = useState(false);
    const [isApprovalsLoading, setIsApprovalsLoading] = useState(false);
    const [requestFormOpen, setRequestFormOpen] = useState(false);
    const [selectedDetail, setSelectedDetail] = useState<LiffLeaveRequestDetailData | null>(null);
    const [selectedDetailActionIntent, setSelectedDetailActionIntent] = useState<string | null>(null);
    const [openingRequestId, setOpeningRequestId] = useState<string | null>(null);
    const [operationalNotice, setOperationalNotice] = useState<string | null>(null);
    const [mutationIntent, setMutationIntent] = useState<LiffLeaveMutationIntent | null>(null);
    const [mutationFromDetail, setMutationFromDetail] = useState(false);
    const [mutationError, setMutationError] = useState<string | null>(null);
    const [isMutating, setIsMutating] = useState(false);

    const initialRequestSequenceRef = useRef(0);
    const profileRequestSequenceRef = useRef(0);
    const approvalsRequestSequenceRef = useRef(0);
    const capabilityRequestSequenceRef = useRef(0);
    const detailRequestSequenceRef = useRef(0);
    const leaveCapabilitiesRef = useRef<LeavePresentationCapabilities | null>(null);
    const hasApprovalRelationshipRef = useRef(false);

    const acknowledgeDeepLinkNotice = useCallback((): void => {
        setDeepLinkNoticeSession((currentSession) =>
            currentSession.intentKey === deepLinkIntentKey && currentSession.notice !== null
                ? { ...currentSession, notice: null }
                : currentSession,
        );
    }, [deepLinkIntentKey]);

    useEffect(() => () => {
        initialRequestSequenceRef.current += 1;
        profileRequestSequenceRef.current += 1;
        approvalsRequestSequenceRef.current += 1;
        capabilityRequestSequenceRef.current += 1;
        detailRequestSequenceRef.current += 1;
    }, []);

    /** Moves to another detail (or none), so a row is never left marked as opening. */
    const startDetailSequence = useCallback((requestId: string | null): number => {
        setOpeningRequestId(requestId);
        detailRequestSequenceRef.current += 1;
        return detailRequestSequenceRef.current;
    }, []);

    const refreshApprovals = useCallback(async (
        pages: typeof INITIAL_APPROVAL_PAGES,
    ): Promise<void> => {
        const currentCapabilities = leaveCapabilitiesRef.current;
        if (
            currentCapabilities?.canReadAssignedApprovals !== true
            || !hasApprovalRelationshipRef.current
        ) {
            approvalsRequestSequenceRef.current += 1;
            setApprovals(EMPTY_APPROVALS);
            setApprovalError(null);
            setIsApprovalsLoading(false);
            return;
        }

        const requestSequence = ++approvalsRequestSequenceRef.current;
        setIsApprovalsLoading(true);
        setApprovalError(null);
        try {
            const nextApprovals = await fetchLiffLeaveApprovals(pages);
            if (requestSequence !== approvalsRequestSequenceRef.current) return;
            setApprovals(nextApprovals);
            if (nextApprovals.hasActionableWork) {
                hasApprovalRelationshipRef.current = true;
                setHadApprovalWork(true);
            }
        } catch (error) {
            if (requestSequence !== approvalsRequestSequenceRef.current) return;
            const message = getViewError(error);
            setApprovalError(message);
            toast.error(message);
        } finally {
            if (requestSequence === approvalsRequestSequenceRef.current) {
                setIsApprovalsLoading(false);
            }
        }
    }, []);

    const applyTrustedHomeProjection = useCallback((home: LiffHomeResponse): void => {
        const nextCapabilities = home.capabilities.leaveCapabilities;
        const nextHasApprovalRelationship = home.capabilities.canApproveLeave === true;
        leaveCapabilitiesRef.current = nextCapabilities;
        hasApprovalRelationshipRef.current = nextHasApprovalRelationship;
        setLeaveCapabilities(nextCapabilities);
        setHadApprovalWork(nextHasApprovalRelationship);

        if (!nextCapabilities.canReadOwnRequests) {
            profileRequestSequenceRef.current += 1;
            setProfile(null);
            setRequestFormOpen(false);
        }
        if (!nextCapabilities.canCreateOwnRequests) {
            setRequestFormOpen(false);
        }
        if (
            !nextCapabilities.canReadAssignedApprovals
            || !nextHasApprovalRelationship
        ) {
            approvalsRequestSequenceRef.current += 1;
            setApprovals(EMPTY_APPROVALS);
            setApprovalError(null);
            setIsApprovalsLoading(false);
        }
        setMutationIntent((current) => current && canUseLiffLeaveAction(
            current.action,
            nextCapabilities,
        ) ? current : null);
    }, []);

    const clearTrustedLeaveProjection = useCallback((): void => {
        leaveCapabilitiesRef.current = null;
        hasApprovalRelationshipRef.current = false;
        profileRequestSequenceRef.current += 1;
        approvalsRequestSequenceRef.current += 1;
        startDetailSequence(null);
        setLeaveCapabilities(null);
        setProfile(null);
        setApprovals(EMPTY_APPROVALS);
        setHadApprovalWork(false);
        setApprovalError(null);
        setIsProfileLoading(false);
        setIsApprovalsLoading(false);
        setRequestFormOpen(false);
        setSelectedDetail(null);
        setSelectedDetailActionIntent(null);
        setMutationIntent(null);
        setMutationError(null);
        setMutationFromDetail(false);
    }, [startDetailSequence]);

    const refreshTrustedHomeProjection = useCallback(async (): Promise<LiffHomeResponse> => {
        const requestSequence = ++capabilityRequestSequenceRef.current;
        const home = await fetchLiffHome();
        if (requestSequence !== capabilityRequestSequenceRef.current) {
            return home;
        }
        applyTrustedHomeProjection(home);
        return home;
    }, [applyTrustedHomeProjection]);

    const runInitialRequest = useCallback(async (requestSequence: number): Promise<void> => {
        try {
            const home = await fetchLiffHome();
            if (requestSequence !== initialRequestSequenceRef.current) return;
            applyTrustedHomeProjection(home);
            const nextProfile = home.capabilities.leaveCapabilities.canReadOwnRequests
                ? await fetchLiffLeaveProfile({ page: 1 })
                : null;
            if (requestSequence !== initialRequestSequenceRef.current) return;
            setProfile(nextProfile);
            setState("READY");
            if (
                home.capabilities.leaveCapabilities.canReadAssignedApprovals
                && home.capabilities.canApproveLeave
            ) {
                void refreshApprovals(INITIAL_APPROVAL_PAGES);
            }
        } catch (error) {
            if (requestSequence !== initialRequestSequenceRef.current) return;
            setViewError(getViewError(error));
            setState("ERROR");
        }
    }, [applyTrustedHomeProjection, refreshApprovals]);

    const retryInitialData = useCallback((): void => {
        const requestSequence = ++initialRequestSequenceRef.current;
        profileRequestSequenceRef.current += 1;
        approvalsRequestSequenceRef.current += 1;
        capabilityRequestSequenceRef.current += 1;
        startDetailSequence(null);
        setState("LOADING");
        setViewError(null);
        setApprovalError(null);
        leaveCapabilitiesRef.current = null;
        hasApprovalRelationshipRef.current = false;
        setLeaveCapabilities(null);
        setProfile(null);
        setApprovals(EMPTY_APPROVALS);
        setHadApprovalWork(false);
        setIsProfileLoading(false);
        setIsApprovalsLoading(false);
        setSelectedDetail(null);
        setSelectedDetailActionIntent(null);
        void runInitialRequest(requestSequence);
    }, [runInitialRequest, startDetailSequence]);

    useEffect(() => {
        const requestSequence = ++initialRequestSequenceRef.current;
        void runInitialRequest(requestSequence);
        return () => {
            if (initialRequestSequenceRef.current === requestSequence) {
                initialRequestSequenceRef.current += 1;
            }
        };
    }, [runInitialRequest]);

    const resolveDetail = useCallback(async (
        requestId: string,
        intent: string | null,
        requestSequence: number,
    ): Promise<void> => {
        try {
            const detail = await fetchLiffLeaveRequest(requestId);
            if (requestSequence !== detailRequestSequenceRef.current) return;
            setOpeningRequestId(null);
            setOperationalNotice(null);
            setSelectedDetail(detail);
            setSelectedDetailActionIntent(intent);
            if (detail.viewerRole === "APPROVER" && detail.availableActions.length > 0) {
                hasApprovalRelationshipRef.current = true;
                setHadApprovalWork(true);
                if (intent === "approve" || intent === "review") {
                    setActiveTab("approvals");
                }
            }
        } catch (error) {
            if (requestSequence !== detailRequestSequenceRef.current) return;
            setOpeningRequestId(null);
            setSelectedDetail(null);
            setSelectedDetailActionIntent(null);
            setOperationalNotice(
                error instanceof LiffApiError && error.status === 404
                    ? "ไม่พบคำขอลาที่เปิดดูได้"
                    : getViewError(error),
            );
        }
    }, []);

    const openDetail = useCallback(async (
        requestId: string,
        intent: string | null = null,
    ): Promise<void> => {
        acknowledgeDeepLinkNotice();
        const requestSequence = startDetailSequence(requestId);
        setOperationalNotice(null);
        setSelectedDetail(null);
        setSelectedDetailActionIntent(intent);
        await resolveDetail(requestId, intent, requestSequence);
    }, [acknowledgeDeepLinkNotice, resolveDetail, startDetailSequence]);

    const openDeepLinkDetail = useCallback(async (
        requestId: string,
        intent: string | null,
    ): Promise<void> => {
        const requestSequence = ++detailRequestSequenceRef.current;
        await resolveDetail(requestId, intent, requestSequence);
    }, [resolveDetail]);

    useEffect(() => {
        if (deepLinkIntentKey === null) {
            deepLinkHandledRef.current = null;
            return;
        }
        if (state !== "READY" || deepLinkHandledRef.current === deepLinkIntentKey) {
            return;
        }

        deepLinkHandledRef.current = deepLinkIntentKey;
        if (deepLinkIntent.kind === "invalid" || deepLinkRequestId === null) {
            return;
        }
        void openDeepLinkDetail(deepLinkRequestId, actionIntent);
    }, [
        actionIntent,
        deepLinkIntent,
        deepLinkIntentKey,
        deepLinkRequestId,
        openDeepLinkDetail,
        state,
    ]);

    const refreshProfile = useCallback(async (
        page: number = profilePage,
        filters: LeaveHistoryFilters = historyFilters,
    ): Promise<void> => {
        if (leaveCapabilitiesRef.current?.canReadOwnRequests !== true) {
            profileRequestSequenceRef.current += 1;
            setProfile(null);
            setRequestFormOpen(false);
            setIsProfileLoading(false);
            return;
        }

        const requestSequence = ++profileRequestSequenceRef.current;
        setIsProfileLoading(true);
        try {
            const nextProfile = await fetchLiffLeaveProfile({ page, filters });
            if (requestSequence !== profileRequestSequenceRef.current) return;
            setProfile(nextProfile);
        } catch (error) {
            if (requestSequence !== profileRequestSequenceRef.current) return;
            toast.error(getViewError(error));
        } finally {
            if (requestSequence === profileRequestSequenceRef.current) {
                setIsProfileLoading(false);
            }
        }
    }, [historyFilters, profilePage]);

    const startAction = useCallback((
        action: EmployeeLeaveAction | ApproverLeaveAction,
        request: LiffLeaveApprovalItem | LiffLeaveRequestDetailData,
    ): void => {
        if (!canUseLiffLeaveAction(action, leaveCapabilitiesRef.current)) {
            setOperationalNotice("บัญชีนี้ดำเนินการคำขอลานี้ไม่ได้ หากต้องดำเนินการ กรุณาติดต่อผู้ดูแลระบบ");
            return;
        }
        const fromDetail = selectedDetail !== null;
        startDetailSequence(null);
        setSelectedDetail(null);
        setSelectedDetailActionIntent(null);
        setMutationFromDetail(fromDetail);
        setMutationError(null);
        const { title, dates } = describeApprovalLeave(request);
        setMutationIntent({
            requestId: request.id,
            action,
            title,
            summary: dates,
            specialReason: request.specialReason,
            ...(isApproverAction(action) ? {
                employeeName: request.employee ? getEmployeeDisplayName(request.employee) : undefined,
                effect: describeDecisionEffect(action, request.durationDays),
                warnings: listApprovalWarnings("LEAVE", request),
            } : {}),
        });
    }, [selectedDetail, startDetailSequence]);

    const executeMutation = async (reason: string | undefined): Promise<void> => {
        if (!mutationIntent || isMutating) return;
        const { requestId, action } = mutationIntent;
        if (!canUseLiffLeaveAction(action, leaveCapabilitiesRef.current)) {
            setMutationIntent(null);
            setMutationError(null);
            setOperationalNotice("บัญชีนี้ดำเนินการคำขอลานี้ไม่ได้ หากต้องดำเนินการ กรุณาติดต่อผู้ดูแลระบบ");
            return;
        }
        setIsMutating(true);
        setMutationError(null);
        try {
            if (action === "CANCEL" || action === "REQUEST_CANCELLATION") {
                await cancelLiffLeave(requestId, reason);
            } else if (action === "REQUEST_NOT_TAKEN") {
                await requestLiffLeaveNotTaken(requestId, reason ?? "");
            } else if (action === "APPROVE" || action === "REJECT") {
                await submitLiffLeaveDecision({
                    leaveId: requestId,
                    action,
                    reason,
                    ...(action === "APPROVE" ? { expectedSpecialReason: mutationIntent.specialReason ?? null } : {}),
                });
            } else if (action === "CONFIRM_NOT_TAKEN") {
                await confirmLiffLeaveNotTaken(requestId, reason);
            } else {
                await decideLiffLeaveCancellation({
                    leaveId: requestId,
                    action: action === "CONFIRM_CANCELLATION" ? "CONFIRM" : "REJECT",
                    reason,
                });
            }

            const isEmployeeAction = action === "CANCEL"
                || action === "REQUEST_CANCELLATION"
                || action === "REQUEST_NOT_TAKEN";
            if (isEmployeeAction) {
                await refreshProfile();
            } else {
                const firstPages = { ...INITIAL_APPROVAL_PAGES };
                setApprovalPages(firstPages);
                await refreshApprovals(firstPages);
            }
            toast.success(getMutationSuccessMessage(action));
            setMutationIntent(null);
        } catch (error) {
            if (isRecoveredLiffMutation(error)) {
                const fromDetail = mutationFromDetail;
                const isEmployeeAction = action === "CANCEL"
                    || action === "REQUEST_CANCELLATION"
                    || action === "REQUEST_NOT_TAKEN";
                try {
                    const refreshedHome = await refreshTrustedHomeProjection();
                    if (isEmployeeAction) {
                        if (refreshedHome.capabilities.leaveCapabilities.canReadOwnRequests) {
                            await refreshProfile();
                        }
                    } else {
                        const firstPages = { ...INITIAL_APPROVAL_PAGES };
                        setApprovalPages(firstPages);
                        if (
                            refreshedHome.capabilities.leaveCapabilities.canReadAssignedApprovals
                            && refreshedHome.capabilities.canApproveLeave
                        ) {
                            await refreshApprovals(firstPages);
                        }
                    }
                    if (fromDetail) {
                        await openDetail(requestId, null);
                    }
                } catch {
                    clearTrustedLeaveProjection();
                }
                setOperationalNotice(LIFF_SESSION_RECOVERED_MUTATION_MESSAGE);
                setMutationIntent(null);
                setMutationError(null);
                setMutationFromDetail(false);
                return;
            }
            setMutationError(getViewError(error));
        } finally {
            setIsMutating(false);
        }
    };

    if (state === "ERROR") {
        return (
            <ErrorState
                title="เปิด Leave ไม่สำเร็จ"
                description={viewError ?? "กรุณาลองใหม่อีกครั้ง"}
                action={{ label: "ลองใหม่", onClick: retryInitialData }}
                className="min-h-[60svh] rounded-none border-0 bg-surface-subtle px-4 py-10"
            />
        );
    }

    if (state !== "READY") {
        return (
            <LoadingState
                label="กำลังโหลดข้อมูล Leave…"
                className="min-h-[60svh] rounded-none border-0 bg-surface-subtle px-4 py-10"
            />
        );
    }

    const canReadOwnRequests = leaveCapabilities?.canReadOwnRequests === true;
    const canReadAssignedApprovals = leaveCapabilities?.canReadAssignedApprovals === true;
    const canCreateOwnRequests = leaveCapabilities?.canCreateOwnRequests === true;
    const showApprovalTab = canReadAssignedApprovals
        && (hadApprovalWork || approvals.hasActionableWork);
    const waitingCount = countWaitingApprovals(approvals);
    const hasMineTab = canReadOwnRequests && profile !== null;
    const effectiveActiveTab = activeTab === "approvals" && showApprovalTab
        ? "approvals"
        : hasMineTab
            ? "mine"
            : showApprovalTab
                ? "approvals"
                : "mine";

    return (
        <main
            id="main"
            className="bg-surface-subtle px-[max(1rem,env(safe-area-inset-left))] pb-8 pt-5 pr-[max(1rem,env(safe-area-inset-right))]"
        >
            <div className="mx-auto w-full max-w-lg space-y-5">
                {operationalNotice ?? deepLinkNoticeSession.notice ? (
                    <div role="status" className="rounded-xl border border-status-warning-border bg-status-warning-surface px-3 py-3 text-sm leading-6 text-status-warning-strong">
                        {operationalNotice ?? deepLinkNoticeSession.notice}
                    </div>
                ) : null}
                {hasMineTab || showApprovalTab ? (
                    <Tabs
                        value={effectiveActiveTab}
                        onValueChange={(value) => {
                            if (value === "mine" && hasMineTab) setActiveTab("mine");
                            if (value === "approvals" && showApprovalTab) setActiveTab("approvals");
                        }}
                    >
                        {showApprovalTab ? (
                            <TabsList className={`grid w-full ${hasMineTab ? "grid-cols-2" : "grid-cols-1"} bg-surface-muted p-1`}>
                                {hasMineTab ? <TabsTrigger value="mine">วันลาของฉัน</TabsTrigger> : null}
                                <TabsTrigger value="approvals">
                                    รอพิจารณา{waitingCount > 0 ? ` ${waitingCount}` : ""}
                                </TabsTrigger>
                            </TabsList>
                        ) : null}
                        {hasMineTab && profile ? (
                            <TabsContent value="mine" className="mt-5 space-y-7">
                                <LiffLeaveOverview
                                    quotas={profile.quotas}
                                    canCreateRequests={canCreateOwnRequests}
                                    submissionState={profile.submissionState}
                                    onCreateRequest={() => {
                                        if (leaveCapabilitiesRef.current?.canCreateOwnRequests === true) {
                                            setRequestFormOpen(true);
                                        }
                                    }}
                                />
                                <LiffLeaveHistory
                                    profile={profile}
                                    filters={historyFilters}
                                    isLoading={isProfileLoading}
                                    onApplyFilters={(filters) => {
                                        setHistoryFilters(filters);
                                        setProfilePage(1);
                                        void refreshProfile(1, filters);
                                    }}
                                    onPageChange={(page) => {
                                        setProfilePage(page);
                                        void refreshProfile(page);
                                    }}
                                    openingRequestId={openingRequestId}
                                    onOpenDetail={(requestId) => void openDetail(requestId)}
                                />
                            </TabsContent>
                        ) : null}
                        {showApprovalTab ? (
                            <TabsContent value="approvals" className="mt-5 space-y-4">
                                <WorkspaceHeading asset="leave" size="liff">
                                    <h1 className="text-lg/8 font-bold tracking-tight text-content-heading">
                                        คำขอที่รอคุณพิจารณา
                                    </h1>
                                </WorkspaceHeading>
                                {approvalError ? (
                                    <ErrorState
                                        title="โหลดรายการรอพิจารณาไม่สำเร็จ"
                                        description={approvalError}
                                        action={{
                                            label: "ลองโหลดรายการอีกครั้ง",
                                            onClick: () => void refreshApprovals(approvalPages),
                                        }}
                                        className="min-h-64 border-border-subtle bg-surface-raised px-4 py-8"
                                    />
                                ) : (
                                    <LiffLeaveApprovals
                                        approvals={approvals}
                                        isLoading={isApprovalsLoading}
                                        openingRequestId={openingRequestId}
                                        onOpenDetail={(requestId) => void openDetail(requestId)}
                                        onAction={startAction}
                                        canUseAction={(action) => canUseLiffLeaveAction(action, leaveCapabilities)}
                                        onPageChange={(category, page) => {
                                            const pageKey: Record<ApprovalCategory, keyof typeof approvalPages> = {
                                                pending: "pendingPage",
                                                notTakenPending: "notTakenPage",
                                                cancellationPending: "cancellationPage",
                                            };
                                            const nextPages = { ...approvalPages, [pageKey[category]]: page };
                                            setApprovalPages(nextPages);
                                            void refreshApprovals(nextPages);
                                        }}
                                    />
                                )}
                            </TabsContent>
                        ) : null}
                    </Tabs>
                ) : (
                    <div
                        className="border-y border-status-warning-border bg-status-warning-surface px-4 py-5 text-sm leading-6 text-status-warning-strong"
                        role="status"
                    >
                        บัญชีนี้เปิดหน้าวันลานี้ไม่ได้
                    </div>
                )}
            </div>

            <LiffLeaveRequestForm
                open={requestFormOpen && canCreateOwnRequests && profile !== null}
                quotas={profile?.quotas ?? []}
                canCreateRequests={canCreateOwnRequests}
                onOpenChange={(open) => setRequestFormOpen(open && canCreateOwnRequests)}
                onSuccess={async () => {
                    setProfilePage(1);
                    if (leaveCapabilitiesRef.current?.canReadOwnRequests === true) {
                        await refreshProfile(1);
                    }
                }}
                onAmbiguousSubmit={async () => {
                    try {
                        setProfilePage(1);
                        const refreshedHome = await refreshTrustedHomeProjection();
                        if (refreshedHome.capabilities.leaveCapabilities.canReadOwnRequests) {
                            await refreshProfile(1);
                        }
                        if (!refreshedHome.capabilities.leaveCapabilities.canCreateOwnRequests) {
                            setRequestFormOpen(false);
                        }
                    } catch {
                        clearTrustedLeaveProjection();
                    }
                    setOperationalNotice(LIFF_SESSION_RECOVERED_MUTATION_MESSAGE);
                }}
            />
            <LiffLeaveRequestDetail
                canAmendOwnRequests={canCreateOwnRequests}
                onAmendSuccess={async () => {
                    setSelectedDetail(null);
                    setSelectedDetailActionIntent(null);
                    await refreshProfile();
                }}
                detail={selectedDetail}
                actionIntent={selectedDetailActionIntent}
                onOpenChange={(open) => {
                    if (!open) {
                        startDetailSequence(null);
                        setSelectedDetail(null);
                        setSelectedDetailActionIntent(null);
                    }
                }}
                onAction={startAction}
                canUseAction={(action) => canUseLiffLeaveAction(action, leaveCapabilities)}
            />
            <LiffLeaveDecisionSheet
                intent={mutationIntent}
                busy={isMutating}
                error={mutationError}
                onOpenChange={(open) => {
                    if (!open) {
                        setMutationIntent(null);
                        setMutationError(null);
                        setMutationFromDetail(false);
                    }
                }}
                onConfirm={executeMutation}
            />
        </main>
    );
}

function getMutationSuccessMessage(
    action: EmployeeLeaveAction | ApproverLeaveAction,
): string {
    const messages: Record<EmployeeLeaveAction | ApproverLeaveAction, string> = {
        CANCEL: "ยกเลิกคำขอลาเรียบร้อยแล้ว",
        REQUEST_CANCELLATION: "ส่งคำขอยกเลิกวันลาแล้ว",
        REQUEST_NOT_TAKEN: "ส่งคำขอแจ้งไม่ได้ใช้วันลาแล้ว",
        APPROVE: "อนุมัติคำขอลาเรียบร้อยแล้ว",
        REJECT: "ไม่อนุมัติคำขอลาเรียบร้อยแล้ว",
        CONFIRM_NOT_TAKEN: "ยืนยันและคืนโควต้าเรียบร้อยแล้ว",
        CONFIRM_CANCELLATION: "ยืนยันยกเลิกและคืนโควต้าเรียบร้อยแล้ว",
        REJECT_CANCELLATION: "ปิดคำขอยกเลิกแล้ว วันลาเดิมยังคงอนุมัติ",
    };
    return messages[action];
}
