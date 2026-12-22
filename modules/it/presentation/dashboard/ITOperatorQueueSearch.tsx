import { useEffect, useEffectEvent, useId, useState, type ReactElement } from "react";
import { Search } from "lucide-react";

import { useDebouncedValue } from "@/hooks/useDebouncedValue";

import {
    IT_OPERATOR_QUEUE_SEARCH_MAX_LENGTH,
    IT_OPERATOR_QUEUE_SEARCH_MAX_TERMS,
    normalizeITOperatorQueueSearch,
} from "../../contracts";

/**
 * Queue search with a local draft. `value` is the applied search ("" for none).
 * Requested searches are remembered until `value` reaches them, so the URL
 * catching up with typing is told apart from an external change (Back, a link),
 * which replaces the draft.
 */
export function ITOperatorQueueSearch({ value, onApply }: {
    readonly value: string;
    readonly onApply: (search: string) => void;
}): ReactElement {
    const errorId = useId();
    const [draft, setDraft] = useState(value);
    const [composing, setComposing] = useState(false);
    const [previousValue, setPreviousValue] = useState(value);
    const [requests, setRequests] = useState<readonly { readonly search: string }[]>([]);
    const debouncedDraft = useDebouncedValue(draft);

    // A draft over the term limit has no applicable search until it is shortened.
    const search = draft.trim() === "" ? "" : normalizeITOperatorQueueSearch(draft);

    if (value !== previousValue) {
        setPreviousValue(value);
        const requestIndex = requests.findIndex((request) => request.search === value);
        setRequests(requestIndex === -1 ? [] : requests.slice(requestIndex + 1));
        if (requestIndex === -1) setDraft(value);
    } else if (
        !composing
        && search !== null
        && debouncedDraft === draft
        && search !== (requests.at(-1)?.search ?? value)
    ) {
        setRequests([...requests, { search }]);
    }

    const latestRequest = requests.at(-1);
    const applyRequest = useEffectEvent(onApply);
    useEffect(() => {
        if (latestRequest) applyRequest(latestRequest.search);
    }, [latestRequest]);

    return (
        <div className="min-w-0 flex-[1_1_20rem]">
            <div className="relative">
                <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-content-muted"
                />
                <input
                    type="search"
                    aria-label="ค้นหา Ticket"
                    aria-invalid={search === null}
                    aria-describedby={search === null ? errorId : undefined}
                    placeholder="ค้นหาเลข Ticket หัวข้อ หรือชื่อผู้แจ้ง"
                    maxLength={IT_OPERATOR_QUEUE_SEARCH_MAX_LENGTH}
                    autoComplete="off"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onCompositionStart={() => setComposing(true)}
                    onCompositionEnd={(event) => {
                        setComposing(false);
                        setDraft(event.currentTarget.value);
                    }}
                    className="h-11 w-full min-w-0 rounded-md border border-input bg-background pl-9 pr-3 text-base text-content-body outline-none placeholder:text-content-muted focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-status-danger-border-strong md:text-sm"
                />
            </div>
            {search === null ? (
                <p id={errorId} role="alert" className="mt-1 text-sm text-status-danger-strong">
                    {`ค้นหาได้ครั้งละไม่เกิน ${IT_OPERATOR_QUEUE_SEARCH_MAX_TERMS} คำ`}
                </p>
            ) : null}
        </div>
    );
}
