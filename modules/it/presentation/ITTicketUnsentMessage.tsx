import { useId, type ReactElement } from "react";

import { Textarea } from "@/components/ui/textarea";

import { IT_TICKET_UNSENT_MESSAGE_LABEL } from "./dashboard/ticket-presentation";

/** Keeps a message whose form is gone available for copying. */
export function ITTicketUnsentMessage({ body }: { readonly body: string }): ReactElement {
    const fieldId = useId();
    return (
        <div className="space-y-2">
            <label htmlFor={fieldId} className="block text-sm font-semibold text-content-heading">
                {IT_TICKET_UNSENT_MESSAGE_LABEL}
            </label>
            <Textarea
                id={fieldId}
                value={body}
                readOnly
                rows={4}
                className="min-h-28 resize-y bg-surface-subtle text-base leading-7"
            />
        </div>
    );
}
