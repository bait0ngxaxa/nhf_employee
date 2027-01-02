import type { ReactElement } from "react";

import { Button } from "@/components/ui/button";

/** Lets a person leave a page whose submission can no longer be confirmed, after they accepted the risk. */
export function ITUnconfirmedSubmissionExit({ acknowledged, acknowledgedMessage, confirmMessage, onAcknowledge }: {
    readonly acknowledged: boolean;
    readonly acknowledgedMessage: string;
    readonly confirmMessage: string;
    readonly onAcknowledge: () => void;
}): ReactElement {
    return acknowledged ? <p role="status">{acknowledgedMessage}</p> : (
        <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal"
            onClick={() => { if (window.confirm(confirmMessage)) onAcknowledge(); }}
        >
            รับทราบความเสี่ยงและอนุญาตให้ออกจากหน้านี้
        </Button>
    );
}
