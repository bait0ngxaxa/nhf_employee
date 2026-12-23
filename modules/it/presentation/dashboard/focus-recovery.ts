import { useEffect, useRef, type FocusEvent, type RefObject } from "react";

/** A control that was disabled or removed while pending no longer holds keyboard focus. */
export function isKeyboardFocusLost(): boolean {
    const active = document.activeElement;
    return active === null
        || active === document.body
        || (active instanceof HTMLButtonElement && active.disabled);
}

/**
 * Moves keyboard focus to what a form reported, or to its section heading when it
 * reported nothing, once the form disappears while focus was inside it. Focus that
 * was elsewhere on the page stays where it is.
 */
export function useHiddenFormFocusRecovery(
    formVisible: boolean,
    outcomeRef: RefObject<HTMLElement | null>,
    headingRef?: RefObject<HTMLElement | null>,
): {
    readonly onFocus: () => void;
    readonly onBlur: (event: FocusEvent<HTMLFormElement>) => void;
} {
    const heldFocusRef = useRef(false);

    useEffect(() => {
        if (formVisible || !heldFocusRef.current) return;
        heldFocusRef.current = false;
        if (isKeyboardFocusLost()) (outcomeRef.current ?? headingRef?.current)?.focus();
    }, [formVisible, headingRef, outcomeRef]);

    return {
        onFocus: () => { heldFocusRef.current = true; },
        onBlur: (event) => {
            if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) {
                heldFocusRef.current = false;
            }
        },
    };
}
