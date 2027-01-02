"use client"

import * as React from "react"

const DialogOpenerContext = React.createContext<HTMLElement | null>(null)

function getFocusedOpener(): HTMLElement | null {
  if (typeof document === "undefined") return null
  const focused = document.activeElement
  if (!(focused instanceof HTMLElement) || focused === document.body) return null
  // A menu item disappears with its menu. The button of the menu stays.
  const menuButtonId = focused
    .closest('[role="menu"]')
    ?.getAttribute("aria-labelledby")
  return menuButtonId ? document.getElementById(menuButtonId) : focused
}

/**
 * Most dialogs open from state, so Radix knows no trigger to return to. This
 * remembers the focused control in the render that opens the dialog: later, a
 * field with `autoFocus` may already have the focus, or a menu may be closed.
 */
export function DialogOpenerProvider({
  open = false,
  children,
}: {
  open?: boolean
  children: React.ReactNode
}): React.ReactElement {
  const [remembered, setRemembered] = React.useState(() => ({
    open,
    opener: open ? getFocusedOpener() : null,
  }))

  if (remembered.open !== open) {
    setRemembered({ open, opener: open ? getFocusedOpener() : remembered.opener })
  }

  return (
    <DialogOpenerContext.Provider value={remembered.opener}>
      {children}
    </DialogOpenerContext.Provider>
  )
}

/**
 * Nothing useful has the focus. When the opener disappears inside an outer
 * dialog, Radix puts the focus on the frame of that dialog.
 */
export function isFocusLost(): boolean {
  const focused = document.activeElement
  return focused === null
    || focused === document.body
    || focused.matches('[role="dialog"], [role="alertdialog"]')
}

/**
 * Gives the focus back when the dialog closes, unless the caller's handler
 * prevents it or the focus already went to another control. It does not prevent
 * the event, so that Radix still returns to a real trigger.
 */
export function useDialogReturnFocus(
  onCloseAutoFocus?: (event: Event) => void,
  fallbackFocusRef?: React.RefObject<HTMLElement | null>
): (event: Event) => void {
  const opener = React.useContext(DialogOpenerContext)

  return (event) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented) return
    // The browser ignores focus() on a control that is gone, hidden or disabled.
    for (const target of [opener, fallbackFocusRef?.current]) {
      if (!isFocusLost()) return
      target?.focus({ preventScroll: true })
    }
  }
}
