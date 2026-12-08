"use client";

import { useState, type ReactElement } from "react";

import { SectionTabs } from "@/components/ui/section-tabs";
import type {
    LeavePresentationCapabilities,
    LeaveReportScopeAvailability,
} from "../../application/types";
import { LEAVE_THEME_COLOR } from "./leaveTheme";
import { LeaveReportAnalytics } from "./reports/LeaveReportAnalytics";
import { LeaveReportExportPanel } from "./reports/LeaveReportExportPanel";

function usable(availability: LeaveReportScopeAvailability | undefined): LeaveReportScopeAvailability | null {
    return availability && (availability.assigned || availability.organization) ? availability : null;
}

type ReportCapabilities = Pick<LeavePresentationCapabilities, "canReadLeaveReports" | "canExportLeaveReports">;

/**
 * Leave reports (ADR 0005): ภาพรวม needs leave.report.read, รายงาน Excel needs
 * leave.report.export. The server re-checks the view on every request.
 */
export function LeaveReportsDashboard({ capabilities }: { capabilities?: ReportCapabilities }): ReactElement | null {
    const [tab, setTab] = useState("overview");
    const read = usable(capabilities?.canReadLeaveReports);
    const exportable = usable(capabilities?.canExportLeaveReports);

    if (!read && !exportable) return null;
    if (!read && exportable) return <LeaveReportExportPanel availability={exportable} />;
    if (read && !exportable) return <LeaveReportAnalytics availability={read} />;
    if (!read || !exportable) return null;

    return (
        <SectionTabs
            value={tab}
            onValueChange={setTab}
            activeColor={LEAVE_THEME_COLOR}
            ariaLabel="มุมมองรายงานการลา"
            tabs={[
                { value: "overview", label: "ภาพรวม", content: <LeaveReportAnalytics availability={read} /> },
                { value: "export", label: "รายงาน Excel", content: <LeaveReportExportPanel availability={exportable} /> },
            ]}
        />
    );
}
