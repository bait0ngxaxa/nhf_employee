"use client";

import { useEffect, useRef, type ReactElement } from "react";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** `takeFocus` is set when a calendar change closed the review step under the employee. */
export function LeaveFormError({ message, takeFocus }: { message: string | null; takeFocus: boolean }): ReactElement | null {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (takeFocus) ref.current?.focus();
    }, [takeFocus]);
    if (!message) return null;
    return (
        <Alert ref={ref} tabIndex={-1} variant="destructive" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertDescription className="break-words leading-6">{message}</AlertDescription>
        </Alert>
    );
}
