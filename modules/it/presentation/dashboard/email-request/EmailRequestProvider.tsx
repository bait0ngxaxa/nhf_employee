"use client";

import {
    useState,
    useCallback,
    useMemo,
    useRef,
    type ChangeEvent,
    type FormEvent,
    type ReactNode,
    type ReactElement,
} from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { isSharedDriveOption } from "../../../domain/email-request/constants";
import { apiPost } from "@/lib/client/api-client";
import { API_ROUTES } from "@/lib/ssot/routes";
import { emailRequestSchema } from "../../../domain/email-request/validation";
import type { EmailRequestPresentationCapabilities } from "../../../domain/email-request/contracts";
import { isAnsweredBeforeIdempotencyKey, isSubmissionAccessDenied } from "@/lib/client/unconfirmed-submission";
import { EmailRequestContext } from "./EmailRequestContext";
import {
    type EmailRequestFormData,
    type Pagination,
    type EmailRequestContextValue,
} from "./types";
import type { EmailRequest } from "../../../domain/email-request/contracts";

const initialFormData: EmailRequestFormData = {
    thaiName: "",
    englishName: "",
    phone: "",
    nickname: "",
    position: "",
    department: "",
    replyEmail: "",
    documentSystemDecision: "UNDECIDED",
    sharedDriveDecision: "UNDECIDED",
    sharedDriveAccess: [],
};

interface EmailRequestProviderProps {
    children: ReactNode;
    capabilities: EmailRequestPresentationCapabilities;
}

const defaultPagination: Pagination = {
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
};

function getSubmitErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim().length > 0) {
        return error.message;
    }

    return "เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง";
}

function createIdempotencyKey(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }

    return `email_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

interface EmailRequestAttempt {
    readonly key: string;
    readonly payload: EmailRequestFormData;
}

function getValidationErrors(
    formData: EmailRequestFormData,
): {
    data: EmailRequestFormData | null;
    errors: Partial<Record<keyof EmailRequestFormData, string>>;
    firstErrorField: keyof EmailRequestFormData | null;
} {
    const validation = emailRequestSchema.safeParse(formData);
    if (validation.success) {
        return { data: validation.data, errors: {}, firstErrorField: null };
    }

    const errors: Partial<Record<keyof EmailRequestFormData, string>> = {};
    let firstErrorField: keyof EmailRequestFormData | null = null;

    validation.error.issues.forEach((issue) => {
        const field = issue.path[0] as keyof EmailRequestFormData;
        errors[field] ??= issue.message;
        firstErrorField ??= field;
    });

    return { data: null, errors, firstErrorField };
}

function getScrollBehavior(): ScrollBehavior {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return "auto";
    }

    return "smooth";
}

function focusInvalidField(field: keyof EmailRequestFormData): void {
    const element = document.getElementById(field);
    if (!(element instanceof HTMLElement)) {
        return;
    }

    element.scrollIntoView({
        behavior: getScrollBehavior(),
        block: "center",
    });
    element.focus({ preventScroll: true });
}

export function EmailRequestProvider({
    children,
    capabilities,
}: EmailRequestProviderProps): ReactElement {
    // List state
    const [currentPage, setCurrentPage] = useState(1);

    // Form state
    const [formData, setFormData] =
        useState<EmailRequestFormData>(initialFormData);
    const [isFormLoading, setIsFormLoading] = useState(false);
    const [hasUnresolvedSubmission, setHasUnresolvedSubmission] = useState(false);
    const [canLeaveUnresolvedSubmission, setCanLeaveUnresolvedSubmission] = useState(false);
    const [unresolvedExitAcknowledged, setUnresolvedExitAcknowledged] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<
        Partial<Record<keyof EmailRequestFormData, string>>
    >({});
    const pendingAttemptRef = useRef<EmailRequestAttempt | null>(null);

    // SWR for List
    const {
        data,
        mutate,
        isLoading,
        error: swrError,
    } = useSWR<{
        success: boolean;
        emailRequests: EmailRequest[];
        pagination: Pagination;
        error?: string;
    }>(capabilities.canReadRequests
        ? `${API_ROUTES.emailRequest.list}?page=${currentPage}&limit=10`
        : null);

    const { emailRequests, pagination, listError } = useMemo(() => {
        return {
            emailRequests: data?.success ? data.emailRequests : [],
            pagination: data?.success ? data.pagination : defaultPagination,
            listError:
                swrError || (data?.success === false ? data?.error : null),
        };
    }, [data, swrError]);

    const refreshList = useCallback(() => {
        if (capabilities.canReadRequests) {
            mutate();
        }
    }, [capabilities.canReadRequests, mutate]);

    // Form handlers
    const handleInputChange = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => {
            if (isFormLoading || hasUnresolvedSubmission) return;
            const { name, type, checked, value } = e.target;
            const field = name as keyof EmailRequestFormData;
            setFormData((prev) => {
                if (field === "documentSystemDecision" || field === "sharedDriveDecision") {
                    if (value !== "UNDECIDED" && value !== "NOT_REQUIRED" && value !== "REQUIRED") return prev;
                    return { ...prev, [field]: value,
                        sharedDriveAccess: field === "sharedDriveDecision" && value !== "REQUIRED" ? [] : prev.sharedDriveAccess };
                }

                if (field === "sharedDriveAccess") {
                    if (type !== "checkbox" || !isSharedDriveOption(value)) {
                        return prev;
                    }

                    const selected = new Set(prev.sharedDriveAccess);

                    if (checked) {
                        selected.add(value);
                    } else {
                        selected.delete(value);
                    }

                    return {
                        ...prev,
                        sharedDriveAccess: Array.from(selected),
                    };
                }

                return {
                    ...prev,
                    [field]: value,
                };
            });
            setFormError(null);
            setFieldErrors((current) => {
                if (!current[field]) {
                    return current;
                }

                const next = { ...current };
                delete next[field];
                return next;
            });
        },
        [hasUnresolvedSubmission, isFormLoading],
    );

    const acknowledgeUnresolvedExit = useCallback(() => setUnresolvedExitAcknowledged(true), []);

    const handleSubmit = useCallback(
        async (e: FormEvent): Promise<boolean> => {
            e.preventDefault();
            if (isFormLoading) {
                return false;
            }

            let attempt = pendingAttemptRef.current;
            if (!hasUnresolvedSubmission) {
                const validation = getValidationErrors(formData);
                if (!validation.data) {
                    setFieldErrors(validation.errors);
                    setFormError("กรุณาตรวจสอบข้อมูลที่กรอก");

                    if (validation.firstErrorField) {
                        focusInvalidField(validation.firstErrorField);
                    }

                    return false;
                }

                attempt = {
                    key: createIdempotencyKey(),
                    payload: {
                        ...validation.data,
                        sharedDriveAccess: [...validation.data.sharedDriveAccess],
                    },
                };
                pendingAttemptRef.current = attempt;
            } else if (!attempt) {
                return false;
            }

            setIsFormLoading(true);
            setCanLeaveUnresolvedSubmission(false);
            setUnresolvedExitAcknowledged(false);
            setFormError(null);
            setFieldErrors({});

            try {
                const response = await apiPost<{ success: boolean; error?: string }>(
                    API_ROUTES.emailRequest.list,
                    attempt.payload,
                    {
                        headers: { "Idempotency-Key": attempt.key },
                    },
                );

                if (response.success) {
                    setHasUnresolvedSubmission(false);
                    pendingAttemptRef.current = null;
                    setFormData(initialFormData);
                    toast.success("ส่งคำร้องพนักงานใหม่สำเร็จ", {
                        description: "คำร้องถูกส่งไปยังทีมไอทีแล้ว",
                    });
                    if (capabilities.canReadRequests) {
                        mutate();
                    }
                    return true;
                } else {
                    // 4xx except 409 (including malformed JSON → 400) is rejected before side effects;
                    // 5xx/409 means the outcome is unknown, so retain the attempt for retry.
                    // 401, 403 and 429 say nothing about an earlier uncertain attempt: that one stays
                    // unresolved and keeps its key.
                    const unresolved = response.status === undefined
                        || response.status >= 500
                        || response.status === 409
                        || (hasUnresolvedSubmission && isAnsweredBeforeIdempotencyKey(response.status));
                    setHasUnresolvedSubmission(unresolved);
                    setCanLeaveUnresolvedSubmission(unresolved && isSubmissionAccessDenied(response.status));
                    if (!unresolved) pendingAttemptRef.current = null;
                    setFormError(response.error || "เกิดข้อผิดพลาด");
                    return false;
                }
            } catch (err) {
                setHasUnresolvedSubmission(true);
                setFormError(getSubmitErrorMessage(err));
                return false;
            } finally {
                setIsFormLoading(false);
            }
        },
        [capabilities.canReadRequests, formData, hasUnresolvedSubmission, isFormLoading, mutate],
    );

    const value = useMemo<EmailRequestContextValue>(
        () => ({
            emailRequests,
            pagination,
            isListLoading: isLoading,
            listError: listError as string | null,
            currentPage,
            setCurrentPage,
            refreshList,
            formData,
            isFormLoading,
            hasUnresolvedSubmission,
            canLeaveUnresolvedSubmission,
            unresolvedExitAcknowledged,
            acknowledgeUnresolvedExit,
            formError,
            fieldErrors,
            handleInputChange,
            handleSubmit,
        }),
        [
            emailRequests,
            pagination,
            isLoading,
            listError,
            currentPage,
            setCurrentPage,
            refreshList,
            formData,
            isFormLoading,
            hasUnresolvedSubmission,
            canLeaveUnresolvedSubmission,
            unresolvedExitAcknowledged,
            acknowledgeUnresolvedExit,
            formError,
            fieldErrors,
            handleInputChange,
            handleSubmit,
        ],
    );

    return (
        <EmailRequestContext.Provider value={value}>
            {children}
        </EmailRequestContext.Provider>
    );
}
