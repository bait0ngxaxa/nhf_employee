"use client";

import { LeavePdfViewer } from "../../LeavePdfViewer";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
    ChevronLeft,
    ChevronRight,
    ExternalLink,
    FileImage,
    X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { fetchLeaveAttachmentImage } from "../api";
import type { LeaveAttachmentSummary } from "../../types";
import { cn } from "@/lib/ui/utils";

interface LeaveAttachmentViewerDialogProps {
    open: boolean;
    attachments: LeaveAttachmentSummary[];
    onOpenChange: (open: boolean) => void;
}

type PrivateImageState = {
    viewUrl: string;
    status: "loaded" | "error";
    objectUrl?: string;
    pdf?: Blob;
};

export function LeaveAttachmentViewerDialog({
    open,
    attachments,
    onOpenChange,
}: LeaveAttachmentViewerDialogProps): React.JSX.Element | null {
    if (!attachments[0]) {
        return null;
    }

    const attachmentIdentity = JSON.stringify(
        attachments.map((attachment) => [attachment.id, attachment.viewUrl, attachment.contentType]),
    );
    const sessionKey = `${open ? "open" : "closed"}:${attachmentIdentity}`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                forceMount
                showCloseButton={false}
                scrollMode="area"
                className="flex flex-col gap-4 overflow-hidden rounded-xl p-0 sm:max-w-4xl"
            >
                {open ? (
                    <LeaveAttachmentViewerSession
                        key={sessionKey}
                        attachments={attachments}
                    />
                ) : (
                    <DialogTitle className="sr-only">ไฟล์แนบคำขอลา</DialogTitle>
                )}
            </DialogContent>
        </Dialog>
    );
}

function LeaveAttachmentViewerSession({
    attachments,
}: {
    readonly attachments: LeaveAttachmentSummary[];
}): React.JSX.Element | null {
    const [activeIndex, setActiveIndex] = useState(0);
    const [imageStates, setImageStates] = useState<Record<string, PrivateImageState>>({});
    const imageStatesRef = useRef<Record<string, PrivateImageState>>({});
    const pendingLoadsRef = useRef<Set<string>>(new Set());
    const objectUrlsRef = useRef<Set<string>>(new Set());
    const loadControllerRef = useRef<AbortController | null>(null);
    const attachmentCount = attachments.length;
    const safeActiveIndex = Math.min(activeIndex, Math.max(attachmentCount - 1, 0));
    const activeAttachment = attachments[safeActiveIndex];
    const activeImageState = activeAttachment
        ? imageStates[activeAttachment.id]
        : undefined;
    const activeLoadState =
        activeImageState?.viewUrl === activeAttachment?.viewUrl
            ? activeImageState.status
            : "loading";
    const activeImageUrl =
        activeLoadState === "loaded" ? activeImageState?.objectUrl : undefined;

    useEffect(() => {
        const controller = new AbortController();
        const pendingLoads = pendingLoadsRef.current;
        const objectUrls = objectUrlsRef.current;
        loadControllerRef.current = controller;

        return () => {
            controller.abort();
            if (loadControllerRef.current === controller) {
                loadControllerRef.current = null;
            }
            pendingLoads.clear();
            for (const objectUrl of objectUrls) {
                URL.revokeObjectURL(objectUrl);
            }
            objectUrls.clear();
            imageStatesRef.current = {};
        };
    }, []);

    useEffect(() => {
        const controller = loadControllerRef.current;
        if (!controller || attachmentCount === 0) {
            return;
        }

        const indexesToLoad = new Set([safeActiveIndex]);
        if (attachmentCount > 1) {
            indexesToLoad.add((safeActiveIndex + 1) % attachmentCount);
        }

        for (const index of indexesToLoad) {
            const attachment = attachments[index];
            if (!attachment || (index !== safeActiveIndex && attachment.contentType === "application/pdf")) {
                continue;
            }

            const requestKey = `${attachment.id}:${attachment.viewUrl}`;
            const currentState = imageStatesRef.current[attachment.id];
            if (
                currentState?.viewUrl === attachment.viewUrl ||
                pendingLoadsRef.current.has(requestKey)
            ) {
                continue;
            }

            pendingLoadsRef.current.add(requestKey);
            void (async (): Promise<void> => {
                try {
                    const blob = await fetchLeaveAttachmentImage(
                        attachment.id,
                        controller.signal,
                        attachment.contentType,
                    );
                    if (controller.signal.aborted) {
                        return;
                    }

                    const objectUrl = URL.createObjectURL(blob);
                    objectUrlsRef.current.add(objectUrl);
                    const nextState: PrivateImageState = {
                        viewUrl: attachment.viewUrl,
                        status: "loaded",
                        objectUrl,
                        ...(blob.type === "application/pdf" ? { pdf: blob } : {}),
                    };
                    imageStatesRef.current = {
                        ...imageStatesRef.current,
                        [attachment.id]: nextState,
                    };
                    setImageStates((current) => ({
                        ...current,
                        [attachment.id]: nextState,
                    }));
                } catch {
                    if (controller.signal.aborted) {
                        return;
                    }

                    const nextState: PrivateImageState = {
                        viewUrl: attachment.viewUrl,
                        status: "error",
                    };
                    imageStatesRef.current = {
                        ...imageStatesRef.current,
                        [attachment.id]: nextState,
                    };
                    setImageStates((current) => ({
                        ...current,
                        [attachment.id]: nextState,
                    }));
                } finally {
                    pendingLoadsRef.current.delete(requestKey);
                }
            })();
        }
    }, [attachmentCount, attachments, safeActiveIndex]);

    useEffect(() => {
        if (attachmentCount <= 1) {
            return undefined;
        }

        function handleKeyDown(event: KeyboardEvent): void {
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                setActiveIndex((current) =>
                    (current - 1 + attachmentCount) % attachmentCount,
                );
            }
            if (event.key === "ArrowRight") {
                event.preventDefault();
                setActiveIndex((current) => (current + 1) % attachmentCount);
            }
        }

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [attachmentCount]);

    if (!activeAttachment) {
        return null;
    }

    function changeImage(direction: -1 | 1): void {
        setActiveIndex(
            (current) => (current + direction + attachmentCount) % attachmentCount,
        );
    }

    return (
        <>
            <DialogHeader className="border-b border-border-subtle px-5 py-4 pr-14 text-left">
                <DialogTitle className="text-lg/7 text-content-heading">
                    ไฟล์แนบคำขอลา
                </DialogTitle>
                <DialogDescription className="text-sm/6 text-content-secondary">
                    ไฟล์ที่ {safeActiveIndex + 1} จาก {attachmentCount}
                </DialogDescription>
            </DialogHeader>

                <DialogClose asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-3 top-3 text-content-secondary"
                        aria-label="ปิดหน้าต่างไฟล์แนบ"
                    >
                        <X className="h-5 w-5" aria-hidden="true" />
                    </Button>
                </DialogClose>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5 sm:pb-5">
                    <div className="relative flex min-h-72 items-center justify-center overflow-hidden rounded-xl bg-surface-inverted sm:min-h-[28rem]">
                        {activeImageState?.pdf ? (
                            <LeavePdfViewer key={activeImageUrl} file={activeImageState.pdf} />
                        ) : activeImageUrl ? (
                            <Image
                                key={activeAttachment.id}
                                src={activeImageUrl}
                                alt={`ไฟล์แนบคำขอลา ไฟล์ที่ ${safeActiveIndex + 1} จาก ${attachmentCount}`}
                                fill
                                unoptimized
                                priority
                                sizes="(max-width: 640px) 100vw, 896px"
                                className="object-contain"
                            />
                        ) : null}

                        {activeLoadState === "loading" ? (
                            <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-inverted text-content-on-inverted"
                                role="status"
                            >
                                <div className="h-8 w-8 animate-pulse rounded-full bg-surface-inverted-muted motion-reduce:animate-none" />
                                <span className="text-sm">กำลังโหลดไฟล์แนบ…</span>
                            </div>
                        ) : null}

                        {activeLoadState === "error" ? (
                            <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-inverted-strong px-6 text-center text-content-on-inverted-strong"
                                role="alert"
                            >
                                <FileImage className="h-9 w-9 text-content-subtle" aria-hidden="true" />
                                <p className="text-sm/6">
                                    ไม่สามารถเปิดไฟล์แนบได้ กรุณาลองใหม่ภายหลัง
                                </p>
                            </div>
                        ) : null}

                        {attachmentCount > 1 ? (
                            <>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="icon"
                                    className="absolute left-3 top-1/2 -translate-y-1/2"
                                    aria-label="ดูไฟล์ก่อนหน้า"
                                    onClick={() => changeImage(-1)}
                                >
                                    <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="icon"
                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                    aria-label="ดูไฟล์ถัดไป"
                                    onClick={() => changeImage(1)}
                                >
                                    <ChevronRight className="h-5 w-5" aria-hidden="true" />
                                </Button>
                            </>
                        ) : null}
                    </div>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        {attachmentCount > 1 ? (
                            <div
                                className="flex gap-2 overflow-x-auto pb-1"
                                role="group"
                                aria-label="ไฟล์แนบทั้งหมด"
                            >
                                {attachments.map((attachment, index) => {
                                    const thumbnailUrl =
                                        imageStates[attachment.id]?.objectUrl;

                                    return (
                                        <button
                                            key={attachment.id}
                                            type="button"
                                            className={cn(
                                                "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-module-leave-solid focus-visible:ring-offset-2",
                                                index === safeActiveIndex
                                                    ? "border-module-leave-solid"
                                                    : "border-transparent hover:border-border-contrast",
                                            )}
                                            aria-label={`ดูไฟล์แนบที่ ${index + 1}`}
                                            aria-current={index === safeActiveIndex ? "true" : undefined}
                                            onClick={() => setActiveIndex(index)}
                                        >
                                            {thumbnailUrl && attachment.contentType !== "application/pdf" ? (
                                                <Image
                                                    src={thumbnailUrl}
                                                    alt=""
                                                    fill
                                                    unoptimized
                                                    loading="lazy"
                                                    sizes="64px"
                                                    className="object-cover"
                                                />
                                            ) : (
                                                <span className="text-sm font-medium text-content-secondary">
                                                    {index + 1}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <span className="text-sm text-content-muted">มีไฟล์แนบ 1 ไฟล์</span>
                        )}

                        {activeAttachment?.contentType === "application/pdf" ? (
                            activeImageUrl ? (
                                <Button variant="outline" size="sm" asChild>
                                    <a href={activeImageUrl} download="leave-attachment.pdf">ดาวน์โหลด PDF</a>
                                </Button>
                            ) : (
                                <Button variant="outline" size="sm" disabled>ดาวน์โหลด PDF</Button>
                            )
                        ) : activeImageUrl ? (
                            <Button variant="outline" size="sm" asChild>
                                <a
                                    href={activeImageUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                    เปิดไฟล์แนบในแท็บใหม่
                                </a>
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" disabled>
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                เปิดไฟล์แนบในแท็บใหม่
                            </Button>
                        )}
                    </div>
                </div>
        </>
    );
}
