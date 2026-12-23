"use client";

import { useCallback, useEffect, useMemo, type ReactElement } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { SectionHeader } from "@/components/ui/section-header";
import { SectionShell } from "@/components/ui/section-shell";
import { SectionTabs, type SectionTabItem } from "@/components/ui/section-tabs";
import {
    APP_ROUTES,
    IT_DASHBOARD_TAB_QUERY_KEY,
    IT_DASHBOARD_TABS,
    type ITDashboardTab,
} from "@/lib/ssot/routes";

import type { ITPresentationCapabilities } from "../../contracts";
import { ITAnalyticsDashboard } from "./ITAnalyticsDashboard";
import { ITTicketOperatorQueue } from "./ITTicketOperatorQueue";
import { ITTicketSelfService } from "./ITTicketSelfService";
import {
    parseITAnalyticsUrlState,
    writeITAnalyticsUrlState,
    type ITAnalyticsReportState,
} from "./analytics-url-state";
import {
    parseITOperatorQueueUrlFilters,
    writeITOperatorQueueUrlFilters,
    type ITOperatorQueueFilters,
} from "./operator-queue-url";
import { getVisibleITDashboardTabs, normalizeITDashboardTab } from "./workspace-projection";

export function ITWorkspace({
    capabilities,
}: {
    readonly capabilities: ITPresentationCapabilities;
}): ReactElement {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const visibleTabs = getVisibleITDashboardTabs(capabilities);
    const activeTab = normalizeITDashboardTab(
        searchParams.get(IT_DASHBOARD_TAB_QUERY_KEY),
        capabilities,
    );

    const toTabUrl = useCallback((tab: ITDashboardTab): string => {
        const params = new URLSearchParams(searchParams.toString());
        params.set(IT_DASHBOARD_TAB_QUERY_KEY, tab);
        const query = params.toString();
        return query ? `${pathname}?${query}` : APP_ROUTES.dashboardIT;
    }, [pathname, searchParams]);

    useEffect(() => {
        if (!activeTab || searchParams.get(IT_DASHBOARD_TAB_QUERY_KEY) === activeTab) return;
        router.replace(toTabUrl(activeTab), { scroll: false });
    }, [activeTab, router, searchParams, toTabUrl]);

    const reportState = parseITAnalyticsUrlState(searchParams);
    const queueFilters = useMemo(() => parseITOperatorQueueUrlFilters(searchParams), [searchParams]);
    const handleQueueFiltersChange = (next: ITOperatorQueueFilters, history: "push" | "replace"): void => {
        const params = writeITOperatorQueueUrlFilters(new URLSearchParams(searchParams.toString()), next);
        const url = `${pathname}?${params.toString()}`;
        // The page's server component does not depend on the queue parameters, so skip the server navigation.
        if (history === "push") window.history.pushState(null, "", url);
        else window.history.replaceState(null, "", url);
    };
    const handleReportStateChange = (next: ITAnalyticsReportState): void => {
        const params = writeITAnalyticsUrlState(new URLSearchParams(searchParams.toString()), next);
        router.push(`${pathname}?${params.toString()}`, { scroll: false });
    };

    const setActiveTab = (value: string): void => {
        const nextTab = normalizeITDashboardTab(value, capabilities);
        if (!nextTab || nextTab === searchParams.get(IT_DASHBOARD_TAB_QUERY_KEY)) return;
        router.push(toTabUrl(nextTab), { scroll: false });
    };

    const tabs: SectionTabItem[] = [
        {
            value: IT_DASHBOARD_TABS.myTickets,
            label: "คำขอของฉัน",
            visible: visibleTabs.includes(IT_DASHBOARD_TABS.myTickets),
            content: <ITTicketSelfService capabilities={capabilities} embedded />,
        },
        {
            value: IT_DASHBOARD_TABS.queue,
            label: "คิวงาน IT",
            visible: visibleTabs.includes(IT_DASHBOARD_TABS.queue),
            content: (
                <ITTicketOperatorQueue
                    embedded
                    canClaimTickets={capabilities.canManageTickets && capabilities.canCommentAllTickets}
                    filters={queueFilters}
                    onFiltersChange={handleQueueFiltersChange}
                />
            ),
        },
        {
            value: IT_DASHBOARD_TABS.analytics,
            label: "รายงาน",
            visible: visibleTabs.includes(IT_DASHBOARD_TABS.analytics),
            content: (
                <ITAnalyticsDashboard
                    embedded
                    canOpenOperatorQueue={capabilities.canReadAllTickets}
                    reportState={reportState}
                    onReportStateChange={handleReportStateChange}
                />
            ),
        },
    ];

    return (
        <SectionShell className="border-border-subtle/70 bg-dashboard-workspace">
            <SectionHeader
                asset="it-ticket"
                title="บริการ IT"
                subtitle="แจ้งปัญหา ติดตามคำขอ และจัดการงานบริการ IT"
            />
            {activeTab ? (
                <SectionTabs
                    value={activeTab}
                    onValueChange={setActiveTab}
                    tabs={tabs}
                    activeColor="var(--module-it-tab)"
                    ariaLabel="ส่วนงานบริการ IT"
                />
            ) : (
                <div role="status" className="border-y border-status-warning-border bg-status-warning-surface px-4 py-5 text-sm leading-6 text-status-warning-strong">
                    บัญชีนี้เปิดหน้าบริการ IT นี้ไม่ได้
                </div>
            )}
        </SectionShell>
    );
}
