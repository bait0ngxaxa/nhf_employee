import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EmailRequestProvider } from "./EmailRequestProvider";
import { useEmailRequestContext } from "./EmailRequestContext";
import useSWR from "swr";
import { toast } from "sonner";

import { apiPost } from "@/lib/client/api-client";
import type { ApiResponse } from "@/lib/client/api-client";
import { REQUEST_BODY_INVALID_JSON_MESSAGE } from "@/lib/ssot/request-limits";

// Mock useSWR
vi.mock("swr");

// Mock api-client
vi.mock("@/lib/client/api-client", () => ({
    apiGet: vi.fn(),
    apiPost: vi.fn(),
}));

// Mock sonner toast
vi.mock("sonner", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}));

const TestComponent = () => {
    const {
        formData,
        handleInputChange,
        handleSubmit,
        emailRequests,
        isFormLoading,
        formError,
        hasUnresolvedSubmission,
    } = useEmailRequestContext();

    return (
        <div>
            <div data-testid="unresolved">{String(hasUnresolvedSubmission)}</div>
            <div data-testid="loading-state">
                {isFormLoading ? "Loading" : "Idle"}
            </div>
            <div data-testid="error-state">{formError}</div>
            <input
                data-testid="input-thaiName"
                name="thaiName"
                value={formData.thaiName}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-englishName"
                name="englishName"
                value={formData.englishName}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-phone"
                name="phone"
                value={formData.phone}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-nickname"
                name="nickname"
                value={formData.nickname}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-position"
                name="position"
                value={formData.position}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-department"
                name="department"
                value={formData.department}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-replyEmail"
                name="replyEmail"
                value={formData.replyEmail}
                onChange={handleInputChange}
            />
            <input
                data-testid="input-needsDocumentSystem"
                name="documentSystemDecision"
                type="radio" value="REQUIRED"
                checked={formData.documentSystemDecision === "REQUIRED"}
                onChange={handleInputChange}
            />
            <input data-testid="input-sharedDriveDecision" name="sharedDriveDecision" type="radio" value="REQUIRED" checked={formData.sharedDriveDecision === "REQUIRED"} onChange={handleInputChange} />
            <input
                data-testid="input-sharedDrive-it"
                name="sharedDriveAccess"
                type="checkbox"
                value="it"
                checked={formData.sharedDriveAccess.includes("it")}
                onChange={handleInputChange}
            />
            <button data-testid="submit-btn" onClick={handleSubmit}>
                Submit
            </button>
            <ul data-testid="request-list">
                {emailRequests.map((req) => (
                    <li key={req.id}>{req.thaiName}</li>
                ))}
            </ul>
        </div>
    );
};

describe("EmailRequestProvider", () => {
    const mockMutate = vi.fn();
    const mockUseSWR = vi.mocked(useSWR);
    const fullCapabilities = {
        canReadRequests: true,
        canCreateRequests: true,
        canUpdateOwnRequests: false, canUpdateAllRequests: false,
    } as const;

    function createSuccessResponse<T>(data: T): ApiResponse<T> {
        return {
            success: true,
            data,
            status: 200,
            requestId: "test-request-id",
        };
    }

    function createErrorResponse(message: string, status = 400): ApiResponse<never> {
        return {
            success: false,
            error: message,
            errorThai: message,
            code: "VALIDATION_ERROR",
            status,
            requestId: "test-request-id",
        };
    }

    function fillValidForm(): void {
        fireEvent.change(screen.getByTestId("input-thaiName"), {
            target: { value: "สมชาย ใจดี" },
        });
        fireEvent.change(screen.getByTestId("input-englishName"), {
            target: { value: "Somchai Jaidee" },
        });
        fireEvent.change(screen.getByTestId("input-phone"), {
            target: { value: "081-234-5678" },
        });
        fireEvent.change(screen.getByTestId("input-nickname"), {
            target: { value: "ชาย" },
        });
        fireEvent.change(screen.getByTestId("input-position"), {
            target: { value: "เจ้าหน้าที่บัญชี" },
        });
        fireEvent.change(screen.getByTestId("input-department"), {
            target: { value: "มสช." },
        });
        fireEvent.change(screen.getByTestId("input-replyEmail"), {
            target: { value: "reply@example.com" },
        });
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mockUseSWR.mockReturnValue({
            data: {
                success: true,
                emailRequests: [],
                pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
            },
            mutate: mockMutate,
            isLoading: false,
            isValidating: false,
            error: null,
        });
    });

    it("should render children and provide initial state", () => {
        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        expect(screen.getByTestId("loading-state").textContent).toBe("Idle");
        expect(screen.getByTestId("request-list").children.length).toBe(0);
    });

    it("should update form data on input change", () => {
        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        const input = screen.getByTestId("input-thaiName");
        fireEvent.change(input, { target: { value: "New Name" } });

        expect(input).toHaveValue("New Name");
    });

    it("should handle successful submission and show toast", async () => {
        vi.mocked(apiPost).mockResolvedValueOnce(
            createSuccessResponse({ success: true }),
        );

        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        fillValidForm();
        fireEvent.click(screen.getByTestId("input-needsDocumentSystem"));
        fireEvent.click(screen.getByTestId("input-sharedDriveDecision"));
        fireEvent.click(screen.getByTestId("input-sharedDrive-it"));
        const submitBtn = screen.getByTestId("submit-btn");
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(apiPost).toHaveBeenCalledWith(
                "/api/email-request",
                expect.objectContaining({
                    thaiName: "สมชาย ใจดี",
                    phone: "081-2345678",
                    documentSystemDecision: "REQUIRED",
                    sharedDriveDecision: "REQUIRED",
                    sharedDriveAccess: ["it"],
                }),
                {
                    headers: {
                        "Idempotency-Key": expect.any(String),
                    },
                },
            );
        });

        // Check that toast.success was called
        await waitFor(() => {
            expect(toast.success).toHaveBeenCalledWith(
                "ส่งคำร้องพนักงานใหม่สำเร็จ",
                expect.objectContaining({
                    description: "คำร้องถูกส่งไปยังทีมไอทีแล้ว",
                }),
            );
        });

        expect(mockMutate).toHaveBeenCalled();
    });

    it("should handle submission failure", async () => {
        vi.mocked(apiPost).mockResolvedValueOnce(createErrorResponse("API Error"));

        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        fillValidForm();
        const submitBtn = screen.getByTestId("submit-btn");
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(screen.getByTestId("error-state").textContent).toBe(
                "API Error",
            );
        });
    });

    it("reuses the idempotency key after an uncertain failure", async () => {
        vi.mocked(apiPost)
            .mockResolvedValueOnce(createErrorResponse("Network Error", 503))
            .mockResolvedValueOnce(createSuccessResponse({ success: true }));

        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        fillValidForm();
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));

        const firstConfig = vi.mocked(apiPost).mock.calls[0]?.[2];
        const secondConfig = vi.mocked(apiPost).mock.calls[1]?.[2];
        expect(new Headers(firstConfig?.headers).get("Idempotency-Key")).toBe(
            new Headers(secondConfig?.headers).get("Idempotency-Key"),
        );
    });

    it.each([400, 500])("clears rejected 400 attempts and retains unknown 500 attempts (status %s)", async (status) => {
        vi.mocked(apiPost).mockResolvedValue(createErrorResponse(REQUEST_BODY_INVALID_JSON_MESSAGE, status));
        render(<EmailRequestProvider capabilities={fullCapabilities}><TestComponent /></EmailRequestProvider>);
        fillValidForm();
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(screen.getByTestId("error-state")).toHaveTextContent(REQUEST_BODY_INVALID_JSON_MESSAGE));
        expect(screen.getByTestId("unresolved")).toHaveTextContent(String(status === 500));
        const originalPayload = vi.mocked(apiPost).mock.calls[0]?.[1];
        const firstKey = new Headers(vi.mocked(apiPost).mock.calls[0]?.[2]?.headers).get("Idempotency-Key");
        expect(firstKey).toBeTruthy();
        fireEvent.change(screen.getByTestId("input-position"), { target: { value: "ผู้จัดการ" } });
        expect(screen.getByTestId("input-position")).toHaveValue(status === 400 ? "ผู้จัดการ" : "เจ้าหน้าที่บัญชี");
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
        const nextKey = new Headers(vi.mocked(apiPost).mock.calls[1]?.[2]?.headers).get("Idempotency-Key");
        if (status === 400) {
            expect(nextKey).not.toBe(firstKey);
            expect(vi.mocked(apiPost).mock.calls[1]?.[1]).toMatchObject({ position: "ผู้จัดการ" });
        } else {
            expect(nextKey).toBe(firstKey);
            expect(vi.mocked(apiPost).mock.calls[1]?.[1]).toEqual(originalPayload);
        }
    });

    it("keeps an uncertain email request immutable and retries it with the original key", async () => {
        vi.mocked(apiPost).mockResolvedValue(createErrorResponse("Network Error", 503));

        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        fillValidForm();
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
        const originalPayload = vi.mocked(apiPost).mock.calls[0]?.[1];
        fireEvent.change(screen.getByTestId("input-position"), {
            target: { value: "ผู้จัดการ" },
        });
        expect(screen.getByTestId("input-position")).not.toHaveValue("ผู้จัดการ");
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));

        const secondPayload = vi.mocked(apiPost).mock.calls[1]?.[1];
        expect(secondPayload).toEqual(originalPayload);
        const firstConfig = vi.mocked(apiPost).mock.calls[0]?.[2];
        const secondConfig = vi.mocked(apiPost).mock.calls[1]?.[2];
        expect(new Headers(firstConfig?.headers).get("Idempotency-Key")).toBe(
            new Headers(secondConfig?.headers).get("Idempotency-Key"),
        );
    });

    it("keeps an uncertain request locked with its key when the retry is rate limited", async () => {
        const limitedMessage = "มีคำขอมากเกินไป กรุณาลองใหม่ภายหลัง";
        vi.mocked(apiPost)
            .mockResolvedValueOnce(createErrorResponse("Network Error", 503))
            .mockResolvedValueOnce(createErrorResponse(limitedMessage, 429))
            .mockResolvedValueOnce(createSuccessResponse({ success: true }));
        render(<EmailRequestProvider capabilities={fullCapabilities}><TestComponent /></EmailRequestProvider>);
        fillValidForm();
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(screen.getByTestId("unresolved")).toHaveTextContent("true"));

        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(screen.getByTestId("error-state")).toHaveTextContent(limitedMessage));
        expect(screen.getByTestId("unresolved")).toHaveTextContent("true");
        fireEvent.change(screen.getByTestId("input-position"), { target: { value: "ผู้จัดการ" } });
        expect(screen.getByTestId("input-position")).toHaveValue("เจ้าหน้าที่บัญชี");

        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(3));
        const calls = vi.mocked(apiPost).mock.calls;
        const keys = calls.map((call) => new Headers(call[2]?.headers).get("Idempotency-Key"));
        expect(keys[0]).toBeTruthy();
        expect(new Set(keys).size).toBe(1);
        expect(calls[1]?.[1]).toEqual(calls[0]?.[1]);
        expect(calls[2]?.[1]).toEqual(calls[0]?.[1]);
        await waitFor(() => expect(screen.getByTestId("unresolved")).toHaveTextContent("false"));
    });

    it("unlocks the form and uses a new key when the first attempt is rate limited", async () => {
        const limitedMessage = "มีคำขอมากเกินไป กรุณาลองใหม่ภายหลัง";
        vi.mocked(apiPost)
            .mockResolvedValueOnce(createErrorResponse(limitedMessage, 429))
            .mockResolvedValueOnce(createSuccessResponse({ success: true }));
        render(<EmailRequestProvider capabilities={fullCapabilities}><TestComponent /></EmailRequestProvider>);
        fillValidForm();
        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(screen.getByTestId("error-state")).toHaveTextContent(limitedMessage));
        expect(screen.getByTestId("unresolved")).toHaveTextContent("false");
        expect(screen.getByTestId("input-thaiName")).toHaveValue("สมชาย ใจดี");
        fireEvent.change(screen.getByTestId("input-position"), { target: { value: "ผู้จัดการ" } });
        expect(screen.getByTestId("input-position")).toHaveValue("ผู้จัดการ");

        fireEvent.click(screen.getByTestId("submit-btn"));
        await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
        const keys = vi.mocked(apiPost).mock.calls
            .map((call) => new Headers(call[2]?.headers).get("Idempotency-Key"));
        expect(keys[1]).toBeTruthy();
        expect(keys[1]).not.toBe(keys[0]);
        await waitFor(() => expect(screen.getByTestId("loading-state")).toHaveTextContent("Idle"));
    });

    it("should display data from SWR", () => {
        mockUseSWR.mockReturnValue({
            data: {
                success: true,
                emailRequests: [
                    { id: 1, thaiName: "Test User 1" },
                    { id: 2, thaiName: "Test User 2" },
                ],
                pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
            },
            mutate: mockMutate,
            isLoading: false,
            isValidating: false,
            error: null,
        });

        render(
            <EmailRequestProvider capabilities={fullCapabilities}>
                <TestComponent />
            </EmailRequestProvider>,
        );

        const list = screen.getByTestId("request-list");
        expect(list.children.length).toBe(2);
        expect(list.textContent).toContain("Test User 1");
    });

    it("does not start the list GET request for create-only authority", () => {
        render(
            <EmailRequestProvider
                capabilities={{ canReadRequests: false, canCreateRequests: true, canUpdateOwnRequests: false, canUpdateAllRequests: false }}
            >
                <TestComponent />
            </EmailRequestProvider>,
        );

        expect(mockUseSWR).toHaveBeenCalledWith(null);
        expect(screen.getByTestId("request-list").children).toHaveLength(0);
    });
});
