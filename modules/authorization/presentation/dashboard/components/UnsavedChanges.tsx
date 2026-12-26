"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactElement,
    type ReactNode,
} from "react";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface UnsavedChangesContextValue {
    /** Runs the action at once, or after the user agrees to drop the draft. */
    readonly requestLeave: (action: () => void) => void;
    readonly setDirty: (dirty: boolean) => void;
    /** Where the save bar is rendered, so it spans the whole workspace. */
    readonly barSlot: HTMLElement | null;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue | null>(null);

export function useUnsavedChanges(): UnsavedChangesContextValue {
    const value = useContext(UnsavedChangesContext);
    if (!value) throw new Error("useUnsavedChanges must be used within UnsavedChangesProvider");
    return value;
}

/** The draft stays with its editor; only the fact that it exists is shared. */
export function useReportUnsavedChanges(dirty: boolean): void {
    const { setDirty } = useUnsavedChanges();
    useEffect(() => {
        if (!dirty) return;
        const warnBeforeUnload = (event: BeforeUnloadEvent): void => event.preventDefault();
        setDirty(true);
        window.addEventListener("beforeunload", warnBeforeUnload);
        return () => {
            setDirty(false);
            window.removeEventListener("beforeunload", warnBeforeUnload);
        };
    }, [dirty, setDirty]);
}

export function UnsavedChangesProvider({
    children,
}: {
    readonly children: ReactNode;
}): ReactElement {
    const dirtyRef = useRef(false);
    const returnFocusRef = useRef<HTMLElement | null>(null);
    const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
    const [pending, setPending] = useState<{ readonly action: () => void } | null>(null);

    const setDirty = useCallback((dirty: boolean): void => {
        dirtyRef.current = dirty;
    }, []);

    const requestLeave = useCallback((action: () => void): void => {
        if (!dirtyRef.current) {
            action();
            return;
        }
        returnFocusRef.current = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        setPending({ action });
    }, []);

    const value = useMemo(
        () => ({ requestLeave, setDirty, barSlot }),
        [barSlot, requestLeave, setDirty],
    );

    return (
        <UnsavedChangesContext.Provider value={value}>
            {children}
            {/* The negative offsets mirror the bottom padding of <main> in
                DashboardLayoutClient: sticky is measured from inside that padding. */}
            <div
                ref={setBarSlot}
                className="sticky -bottom-4 lg:-bottom-6 2xl:-bottom-8 z-20 -mx-4 -mb-5 mt-5 sm:-mx-6 sm:-mb-7 sm:mt-7 xl:-mx-8"
            />
            <AlertDialog
                open={pending !== null}
                onOpenChange={(open) => { if (!open) setPending(null); }}
            >
                <AlertDialogContent
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        // Leaving may already have moved focus to the new content.
                        if (document.activeElement === document.body) returnFocusRef.current?.focus();
                    }}
                >
                    <AlertDialogHeader>
                        <AlertDialogTitle>ทิ้งการเปลี่ยนแปลงที่ยังไม่บันทึก?</AlertDialogTitle>
                        <AlertDialogDescription>
                            รายการที่ติ๊กไว้ยังไม่มีผลกับใคร ถ้าไปต่อจะต้องติ๊กใหม่
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>อยู่หน้านี้ต่อ</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => pending?.action()}>
                            ทิ้งและไปต่อ
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </UnsavedChangesContext.Provider>
    );
}
