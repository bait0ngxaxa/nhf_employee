import { useEffect, useRef } from "react";

/**
 * Dialogs opened from state have no trigger, so closing one would leave focus on
 * the page body. Call the returned function when opening; the control that had
 * focus gets it back once `open` turns false.
 */
export function useReturnFocus(open: boolean): () => void {
    const targetRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        if (open) return;
        const target = targetRef.current;
        targetRef.current = null;
        if (target?.isConnected) target.focus();
    }, [open]);

    return () => {
        targetRef.current = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
    };
}
