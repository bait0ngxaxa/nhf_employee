/** A control that was disabled or removed while pending no longer holds keyboard focus. */
export function isKeyboardFocusLost(): boolean {
    const active = document.activeElement;
    return active === null
        || active === document.body
        || (active instanceof HTMLButtonElement && active.disabled);
}
