import { useRef, useState, type ReactElement, type ReactNode } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"

interface SurfaceProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onCloseAutoFocus?: (event: Event) => void
  readonly name?: string
  readonly children?: ReactNode
}

function TestDialog({ name = "กล่อง", children, onCloseAutoFocus, ...root }: SurfaceProps): ReactElement {
  return (
    <Dialog {...root}>
      <DialogContent showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>รายละเอียด</DialogDescription>
        {children}
        <button type="button" onClick={() => root.onOpenChange(false)}>ปิด{name}</button>
      </DialogContent>
    </Dialog>
  )
}

function TestSheet({ name = "กล่อง", children, onCloseAutoFocus, ...root }: SurfaceProps): ReactElement {
  return (
    <Sheet {...root}>
      <SheetContent closeButtonLabel={`ปิด${name}`} onCloseAutoFocus={onCloseAutoFocus}>
        <SheetTitle>{name}</SheetTitle>
        <SheetDescription>รายละเอียด</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  )
}

function TestAlertDialog({ name = "กล่อง", children, onCloseAutoFocus, ...root }: SurfaceProps): ReactElement {
  return (
    <AlertDialog {...root}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle>{name}</AlertDialogTitle>
        <AlertDialogDescription>รายละเอียด</AlertDialogDescription>
        {children}
        <AlertDialogCancel>ปิด{name}</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const SURFACES = [
  { kind: "Dialog", Surface: TestDialog },
  { kind: "Sheet", Surface: TestSheet },
  { kind: "AlertDialog", Surface: TestAlertDialog },
]

function press(name: string): HTMLElement {
  const button = screen.getByRole("button", { name })
  button.focus()
  fireEvent.click(button)
  return button
}

/** Radix returns the focus in a timeout after the content is removed. */
async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

describe.each(SURFACES)("focus after closing a $kind opened from state", ({ Surface }) => {
  function Page({
    children,
    opener = {},
    onCloseAutoFocus,
  }: {
    readonly children?: ReactNode
    readonly opener?: { readonly disabled?: boolean; readonly gone?: boolean }
    readonly onCloseAutoFocus?: (event: Event) => void
  }): ReactElement {
    const [open, setOpen] = useState(false)
    return (
      <>
        {opener.gone ? null : (
          <button type="button" disabled={opener.disabled} onClick={() => setOpen(true)}>เปิด</button>
        )}
        <button type="button">อื่น</button>
        <Surface open={open} onOpenChange={setOpen} onCloseAutoFocus={onCloseAutoFocus}>{children}</Surface>
      </>
    )
  }

  it("returns to the button after Escape and after the close button, without scrolling", async () => {
    render(<Page />)
    const opener = press("เปิด")
    const focus = vi.spyOn(opener, "focus")
    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" })
    await waitFor(() => expect(opener).toHaveFocus())
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })

    press("เปิด")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it("returns to the button when a field with autoFocus took the focus first", async () => {
    render(<Page><input autoFocus aria-label="หัวข้อ" /></Page>)
    const opener = press("เปิด")
    expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveFocus()
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it.each([{ disabled: true }, { gone: true }])("does nothing when the button is %o", async (state) => {
    const { rerender } = render(<Page />)
    press("เปิด")
    rerender(<Page opener={state} />)
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await settle()
    expect(screen.queryByText("รายละเอียด")).not.toBeInTheDocument()
    expect(document.body).toHaveFocus()
  })

  it("leaves the focus that already moved to another control", async () => {
    render(<Page />)
    press("เปิด")
    const other = screen.getByRole("button", { name: "อื่น", hidden: true })
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    other.focus()
    await settle()
    expect(other).toHaveFocus()
  })

  it("lets a handler of the caller win", async () => {
    render(<Page onCloseAutoFocus={(event) => {
      event.preventDefault()
      screen.getByRole("button", { name: "อื่น" }).focus()
    }} />)
    const opener = press("เปิด")
    const focus = vi.spyOn(opener, "focus")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "อื่น" })).toHaveFocus())
    expect(focus).not.toHaveBeenCalled()
  })
})

describe("focus after closing a dialog in special places", () => {
  it("returns to the button when a successful action removes the whole dialog", async () => {
    function Page(): ReactElement {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>เปิด</button>
          {open ? (
            <TestDialog open onOpenChange={setOpen}>
              <button type="button" onClick={() => void Promise.resolve().then(() => setOpen(false))}>บันทึก</button>
            </TestDialog>
          ) : null}
        </>
      )
    }
    render(<Page />)
    const opener = press("เปิด")
    await act(async () => { press("บันทึก") })
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it("returns from an inner dialog to the outer one, and from there to the page", async () => {
    function Page(): ReactElement {
      const [outer, setOuter] = useState(false)
      const [inner, setInner] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOuter(true)}>เปิดนอก</button>
          <TestSheet name="นอก" open={outer} onOpenChange={setOuter}>
            <button type="button" onClick={() => setInner(true)}>เปิดใน</button>
            <TestAlertDialog name="ใน" open={inner} onOpenChange={setInner} />
          </TestSheet>
        </>
      )
    }
    render(<Page />)
    const pageButton = press("เปิดนอก")
    const outerButton = press("เปิดใน")
    fireEvent.click(screen.getByRole("button", { name: "ปิดใน" }))
    await waitFor(() => expect(outerButton).toHaveFocus())
    fireEvent.click(screen.getByRole("button", { name: "ปิดนอก" }))
    await waitFor(() => expect(pageButton).toHaveFocus())
  })

  it.each([true, false])("returns to the button of the menu (modal: %s)", async (modal) => {
    function Page(): ReactElement {
      const [open, setOpen] = useState(false)
      return (
        <>
          <DropdownMenu modal={modal}>
            <DropdownMenuTrigger>เมนู</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setOpen(true)}>ลบ</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <TestDialog open={open} onOpenChange={setOpen} />
        </>
      )
    }
    render(<Page />)
    const menuButton = screen.getByRole("button", { name: "เมนู" })
    menuButton.focus()
    fireEvent.keyDown(menuButton, { key: "Enter" })
    const item = await screen.findByRole("menuitem", { name: "ลบ" })
    item.focus()
    fireEvent.click(item)
    await settle()
    const close = screen.getByRole("button", { name: "ปิดกล่อง" })
    expect(close).toHaveFocus()
    fireEvent.click(close)
    await settle()
    expect(menuButton).toHaveFocus()
  })

  it("keeps the return to a real trigger", async () => {
    render(
      <Dialog>
        <DialogTrigger>เปิด</DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogTitle>กล่อง</DialogTitle>
          <DialogDescription>รายละเอียด</DialogDescription>
          <DialogClose>ปิดกล่อง</DialogClose>
        </DialogContent>
      </Dialog>,
    )
    const trigger = press("เปิด")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it("returns to the control of the last opening", async () => {
    function Page(): ReactElement {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>หนึ่ง</button>
          <button type="button" onClick={() => setOpen(true)}>สอง</button>
          <TestDialog open={open} onOpenChange={setOpen} />
        </>
      )
    }
    render(<Page />)
    press("หนึ่ง")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await settle()
    const second = press("สอง")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(second).toHaveFocus())
  })

  it("uses the fallback only when the opener cannot take the focus", async () => {
    function Page({ gone = false }: { readonly gone?: boolean }): ReactElement {
      const [open, setOpen] = useState(false)
      const fallbackRef = useRef<HTMLHeadingElement>(null)
      return (
        <>
          <h1 ref={fallbackRef} tabIndex={-1}>รายการ</h1>
          {gone ? null : <button type="button" onClick={() => setOpen(true)}>เปิด</button>}
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent closeLabel="ปิดกล่อง" fallbackFocusRef={fallbackRef}>
              <DialogTitle>กล่อง</DialogTitle>
              <DialogDescription>รายละเอียด</DialogDescription>
            </DialogContent>
          </Dialog>
        </>
      )
    }
    const { rerender } = render(<Page />)
    const opener = press("เปิด")
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(opener).toHaveFocus())

    press("เปิด")
    rerender(<Page gone />)
    fireEvent.click(screen.getByRole("button", { name: "ปิดกล่อง" }))
    await waitFor(() => expect(screen.getByRole("heading", { name: "รายการ" })).toHaveFocus())
  })
})
