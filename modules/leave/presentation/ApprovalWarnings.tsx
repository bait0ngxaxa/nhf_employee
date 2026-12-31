import type { ReactElement } from "react";

/** The warnings of `listApprovalWarnings`. They wrap and are never cut short. */
export function ApprovalWarnings({ warnings }: { warnings: readonly string[] }): ReactElement | null {
    if (warnings.length === 0) return null;
    return (
        <div className="flex flex-col items-start gap-2">
            {warnings.map((warning) => (
                <p
                    key={warning}
                    className="max-w-full rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-1.5 text-sm/6 text-status-warning-strong [overflow-wrap:anywhere]"
                >
                    {warning}
                </p>
            ))}
        </div>
    );
}
