"use client";

import { useState, type ReactElement } from "react";

import { SectionTabs } from "@/components/ui/section-tabs";
import type { LeavePresentationCapabilities } from "../../application/types";
import { LEAVE_THEME_COLOR } from "./leaveTheme";
import { LeaveReportAnalytics } from "./reports/LeaveReportAnalytics";
import { LeaveReportExportPanel } from "./reports/LeaveReportExportPanel";

type ReportCapabilities = Pick<LeavePresentationCapabilities, "canReadLeaveReports" | "canExportLeaveReports">;

/**
 * Leave reports (ADR 0005): ภาพรวม needs leave.report.read, รายงาน Excel needs
 * leave.report.export. The server re-checks the view on every request.
 */
export function LeaveReportsDashboard({ capabilities }: { capabilities?: ReportCapabilities }): ReactElement | null {
    const [tab, setTab] = useState("overview");
    const read = capabilities?.canReadLeaveReports;
    const exportable = capabilities?.canExportLeaveReports;
    const canRead = read !== undefined && (read.assigned || read.organization);
    const canExport = exportable !== undefined && (exportable.assigned || exportable.organization);

    if (!canRead && !canExport) return null;
    if (!canRead) return <LeaveReportExportPanel />;
    if (!canExport) return <LeaveReportAnalytics availability={read} />;

    return (
        <SectionTabs
            value={tab}
            onValueChange={setTab}
            activeColor={LEAVE_THEME_COLOR}
            ariaLabel="มุมมองรายงานการลา"
            tabs={[
                { value: "overview", label: "ภาพรวม", content: <LeaveReportAnalytics availability={read} /> },
                { value: "export", label: "รายงาน Excel", content: <LeaveReportExportPanel /> },
            ]}
        />
    );
}
