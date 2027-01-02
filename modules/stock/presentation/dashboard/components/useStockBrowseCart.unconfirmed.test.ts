import { act, renderHook, type RenderHookResult } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { apiPost } from "@/lib/client/api-client";
import { clearStockBrowseCart, getStockBrowseCartStore } from "./stockBrowseCart.store";
import { useStockBrowseCart, type StockRequestSubmitter } from "./useStockBrowseCart";

vi.mock("@/lib/client/api-client", () => ({ apiPost: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const STORAGE_KEY = "stock:browse-cart:v1:user:7";
const LOCKED = "ยังไม่รู้ผลการส่งคำขอเบิกเดิม กรุณายืนยันผลในตะกร้าก่อนเพิ่มรายการ";
const NO_CHANGE = { changed: false, adjustedCount: 0, removedCount: 0 };

function createItem(id: number) {
    const variants = [{
        id: id * 10,
        sku: `SKU-${id}`,
        unit: "ชิ้น",
        imageUrl: null,
        availableQuantity: 9,
        attributeValues: [],
    }];
    return { id, name: `วัสดุ ${id}`, imageUrl: null, defaultVariantId: id * 10, variants };
}
const PEN = createItem(1);
const PAPER = createItem(2);

const failure = (status?: number): Error => Object.assign(new Error(`failed ${status}`), { status });
const stored = (): { pendingIdempotency: { key: string } | null; cartItems: unknown[] } =>
    JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");

type Cart = ReturnType<typeof useStockBrowseCart>;
type Send = ReturnType<typeof vi.fn<StockRequestSubmitter>>;

function openScreen(send: Send, extra: {
    onSubmitted?: () => void;
    onSubmitError?: (error: unknown) => void;
} = {}): RenderHookResult<Cart, { userId: number }> {
    return renderHook(({ userId }) => useStockBrowseCart({
        userId,
        canCreateRequests: true,
        onSubmitted: extra.onSubmitted ?? vi.fn(),
        onSubmitError: extra.onSubmitError,
        submitRequest: send,
    }), { initialProps: { userId: 7 } });
}

function fill(cart: { current: Cart }): void {
    act(() => {
        cart.current.addVariantToCart(PEN, PEN.variants[0], 5);
        cart.current.setProjectCode("NHF-2570");
    });
}

async function submit(cart: { current: Cart }): Promise<void> {
    await act(async () => cart.current.submitRequest());
}

/** A request whose answer the test gives later. */
function createSlowSend(): {
    send: Send;
    answer: (error?: Error) => Promise<void>;
} {
    const answers: Array<(error?: Error) => void> = [];
    const send = vi.fn<StockRequestSubmitter>(() => new Promise<void>((resolve, reject) => {
        answers.push((error) => error ? reject(error) : resolve());
    }));
    return {
        send,
        answer: (error) => act(async () => { answers.shift()?.(error); }),
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    clearStockBrowseCart("7");
    clearStockBrowseCart("8");
    window.localStorage.clear();
});

describe("the result of a Stock request", () => {
    it.each([
        ["no answer", undefined],
        ["500", 500],
        ["503", 503],
    ])("keeps the key and the content for a retry after %s", async (_name, status) => {
        const send = vi.fn<StockRequestSubmitter>().mockRejectedValueOnce(failure(status));
        const { result } = openScreen(send);
        fill(result);
        await submit(result);
        expect(result.current.unconfirmed).toBe(true);
        expect(result.current.submitting).toBe(false);

        await submit(result);
        expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
        expect(result.current.unconfirmed).toBe(false);
        expect(result.current.cartSize).toBe(0);
        expect(stored()).toMatchObject({ pendingIdempotency: null, cartItems: [] });
    });

    it.each([400, 401, 403, 404, 409, 429])("unlocks after a first answer %i and sends with a new key", async (status) => {
        const send = vi.fn<StockRequestSubmitter>().mockRejectedValueOnce(failure(status));
        const { result } = openScreen(send);
        fill(result);
        await submit(result);
        expect(result.current.unconfirmed).toBe(false);
        expect(stored()).toMatchObject({ pendingIdempotency: null, cartItems: [{ qty: 5 }] });
        await submit(result);
        expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);
        expect(send.mock.calls[1][1]).not.toBe(send.mock.calls[0][1]);
    });

    it.each([401, 403, 429])("stays locked when a retry gets %i", async (status) => {
        const send = vi.fn<StockRequestSubmitter>()
            .mockRejectedValueOnce(failure())
            .mockRejectedValueOnce(failure(status));
        const { result } = openScreen(send);
        fill(result);
        await submit(result);
        await submit(result);
        expect(result.current.unconfirmed).toBe(true);
        await submit(result);
        expect(send.mock.calls[2]).toEqual(send.mock.calls[0]);
    });

    it.each([400, 409])("unlocks when a retry gets %i", async (status) => {
        const send = vi.fn<StockRequestSubmitter>()
            .mockRejectedValueOnce(failure(503))
            .mockRejectedValueOnce(failure(status));
        const { result } = openScreen(send);
        fill(result);
        await submit(result);
        await submit(result);
        expect(result.current.unconfirmed).toBe(false);
        await submit(result);
        expect(send.mock.calls[2][1]).not.toBe(send.mock.calls[0][1]);
    });

    it.each([
        [503, true, "ระบบขัดข้อง"],
        [undefined, true, "ระบบขัดข้อง"],
        [400, false, "ระบบขัดข้อง"],
        [404, false, "ไม่พบข้อมูลวัสดุที่เปิดดูได้"],
    ])("reads the status %s of the Dashboard answer and keeps its message", async (status, unconfirmed, message) => {
        vi.mocked(apiPost).mockResolvedValue({
            success: false, error: "x", errorThai: "ระบบขัดข้อง", code: "UNKNOWN_ERROR", status,
        });
        const { result } = renderHook(() => useStockBrowseCart({
            userId: 7, canCreateRequests: true, onSubmitted: vi.fn(),
        }));
        fill(result);
        await submit(result);
        expect(result.current.unconfirmed).toBe(unconfirmed);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
    });
});

describe("a Stock cart whose result is unknown", () => {
    async function openLocked(): Promise<{ result: { current: Cart }; before: string | null; unmount: () => void }> {
        const { result, unmount } = openScreen(
            vi.fn<StockRequestSubmitter>().mockRejectedValueOnce(failure()),
        );
        fill(result);
        await submit(result);
        vi.mocked(toast.error).mockClear();
        return { result, before: window.localStorage.getItem(STORAGE_KEY), unmount };
    }

    it.each<[string, (cart: Cart) => unknown, unknown?]>([
        ["add", (cart) => cart.addDirectItem(PAPER)],
        ["add by the picker", (cart) => cart.addVariantsToCart(PAPER, [{ variant: PAPER.variants[0], quantity: 1 }])],
        ["change the quantity", (cart) => cart.updateCartQuantity(10, -1)],
        ["remove", (cart) => cart.removeFromCart(10)],
        ["the project code", (cart) => cart.setProjectCode("OTHER")],
        ["reconcileAvailability", (cart) => cart.reconcileAvailability([
            { ...PEN, variants: [{ ...PEN.variants[0], availableQuantity: 1 }] },
        ]), NO_CHANGE],
        ["reconcileVariantAvailability", (cart) => cart.reconcileVariantAvailability([
            { id: 10, availableQuantity: 0 },
        ]), NO_CHANGE],
    ])("does not change by: %s", async (_name, change, expected) => {
        const { result, before } = await openLocked();
        let returned: unknown;
        act(() => { returned = change(result.current); });
        expect(returned).toEqual(expected);
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(before);
        expect(result.current).toMatchObject({
            cartCount: 5, projectCode: "NHF-2570", unconfirmed: true, recentlyAddedItemId: PEN.id,
        });
    });

    it("says why nothing can be added", async () => {
        const { result } = await openLocked();
        act(() => result.current.addDirectItem(PAPER));
        expect(result.current.canAddToCart()).toBe(false);
        expect(vi.mocked(toast.error).mock.calls).toEqual([[LOCKED], [LOCKED]]);
    });

    it("opens locked on a screen and a page that open again", async () => {
        const { unmount } = await openLocked();
        unmount();
        const key = stored().pendingIdempotency?.key;
        const send = vi.fn<StockRequestSubmitter>().mockResolvedValue(undefined);
        const again = openScreen(send);
        expect(again.result.current.unconfirmed).toBe(true);
        await submit(again.result);
        expect(send.mock.calls[0][1]).toBe(key);
    });

    it("opens locked when the page closed while it was sending", () => {
        const { send } = createSlowSend();
        const { result } = openScreen(send);
        fill(result);
        act(() => { void result.current.submitRequest(); });
        const left = window.localStorage.getItem(STORAGE_KEY) ?? "";
        expect(JSON.parse(left).pendingIdempotency.key).toBe(send.mock.calls[0][1]);
        // User 8 reads what a new page would read.
        window.localStorage.setItem("stock:browse-cart:v1:user:8", left);
        const { result: page } = renderHook(() => useStockBrowseCart({
            userId: 8, canCreateRequests: true, onSubmitted: vi.fn(),
        }));
        expect(page.current).toMatchObject({ unconfirmed: true, submitting: false, cartCount: 5 });
    });

    it("forgets the key after clearing", async () => {
        const { result } = await openLocked();
        act(() => result.current.clearCart());
        expect(result.current).toMatchObject({ unconfirmed: false, cartSize: 0, projectCode: "" });
        expect(stored().pendingIdempotency).toBeNull();
    });
});

describe("settling before the screen reacts", () => {
    it.each([
        [409, 2],
        [undefined, 5],
        [503, 5],
    ])("after %s the cart holds %i pieces", async (status, pieces) => {
        const box: { cart?: { current: Cart } } = {};
        const { result } = openScreen(
            vi.fn<StockRequestSubmitter>().mockRejectedValueOnce(failure(status)),
            { onSubmitError: () => {
                box.cart?.current.reconcileVariantAvailability([{ id: 10, availableQuantity: 2 }]);
            } },
        );
        box.cart = result;
        fill(result);
        await submit(result);
        expect(result.current.cartCount).toBe(pieces);
    });
});

describe("an answer that comes after the screen closed", () => {
    it("shows the request as being sent on the screen that opens again, and sends nothing twice", async () => {
        const { send, answer } = createSlowSend();
        const first = openScreen(send);
        fill(first.result);
        act(() => { void first.result.current.submitRequest(); });
        first.unmount();

        const second = openScreen(send);
        expect(second.result.current).toMatchObject({ submitting: true, unconfirmed: false });
        await submit(second.result);
        act(() => {
            second.result.current.addDirectItem(PAPER);
            second.result.current.clearCart();
        });
        expect(send).toHaveBeenCalledTimes(1);
        expect(second.result.current.cartCount).toBe(5);

        await answer();
        expect(second.result.current).toMatchObject({ submitting: false, unconfirmed: false, cartSize: 0 });
        expect(stored()).toMatchObject({ pendingIdempotency: null, cartItems: [] });
    });

    it.each([
        [409, false],
        [undefined, true],
    ])("applies a late %s to the screen that opened again", async (status, unconfirmed) => {
        const { send, answer } = createSlowSend();
        const first = openScreen(send);
        fill(first.result);
        act(() => { void first.result.current.submitRequest(); });
        first.unmount();
        const second = openScreen(send);
        await answer(failure(status));
        expect(second.result.current).toMatchObject({ submitting: false, unconfirmed, cartCount: 5 });
    });

    it("stores the result when nobody opened the screen again, and then leaves the cart alone", async () => {
        const { send, answer } = createSlowSend();
        const first = openScreen(send);
        fill(first.result);
        act(() => { void first.result.current.submitRequest(); });
        first.unmount();
        await answer(failure(409));
        expect(stored()).toMatchObject({ pendingIdempotency: null, cartItems: [{ qty: 5 }] });

        const second = openScreen(send);
        act(() => second.result.current.addDirectItem(PAPER));
        const before = window.localStorage.getItem(STORAGE_KEY);
        // The closed screen still gets its availability answer.
        expect(first.result.current.reconcileVariantAvailability([{ id: 10, availableQuantity: 1 }]))
            .toEqual(NO_CHANGE);
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(before);
    });

    it("settles the cart of the user who sent it", async () => {
        const { send, answer } = createSlowSend();
        const { result, rerender } = openScreen(send);
        fill(result);
        act(() => { void result.current.submitRequest(); });
        rerender({ userId: 8 });
        act(() => result.current.addDirectItem(PAPER));
        expect(result.current).toMatchObject({ submitting: false, cartCount: 1 });
        await answer();
        expect(stored()).toMatchObject({ pendingIdempotency: null, cartItems: [] });
        expect(result.current.cartCount).toBe(1);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it.each([
        ["success", undefined],
        ["refusal", failure(409)],
    ])("ignores a late %s after the sign-out cleared the cart and a new item was added", async (_name, error) => {
        const { send, answer } = createSlowSend();
        const first = openScreen(send);
        fill(first.result);
        act(() => { void first.result.current.submitRequest(); });
        first.unmount();
        clearStockBrowseCart("7");

        const second = openScreen(send);
        act(() => second.result.current.addDirectItem(PAPER));
        const before = window.localStorage.getItem(STORAGE_KEY);
        await answer(error);
        expect(second.result.current.cartCount).toBe(1);
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(before);
    });

    it("ignores a late answer after the retry succeeded and a new item was added", async () => {
        const { result } = openScreen(vi.fn<StockRequestSubmitter>().mockRejectedValueOnce(failure()));
        fill(result);
        await submit(result);
        const key = stored().pendingIdempotency?.key ?? "";
        await submit(result);
        act(() => result.current.addDirectItem(PAPER));

        const store = getStockBrowseCartStore(STORAGE_KEY);
        for (const late of ["saved", "refused", "unconfirmed"] as const) {
            expect(store.settleSubmission(key, late)).toBe(false);
        }
        expect(result.current).toMatchObject({ cartCount: 1, unconfirmed: false });
    });
});
