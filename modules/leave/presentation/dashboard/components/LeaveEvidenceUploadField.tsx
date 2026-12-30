"use client";

import Image from "next/image";
import {
    FileText,
    ImagePlus,
    ShieldCheck,
    Trash2,
} from "lucide-react";
import {
    useEffect,
    useId,
    useRef,
    useState,
    type ChangeEvent,
} from "react";

import { checkPdf } from "../../pdf";
import { validateLeaveAttachments } from "../../../schemas/attachments";
import { Button } from "@/components/ui/button";
import { LEAVE_ATTACHMENT_IMAGE_TYPES, LEAVE_ATTACHMENT_MAX_FILES, LEAVE_ATTACHMENT_MAX_MB, LEAVE_ATTACHMENT_MAX_TOTAL_MB } from "../../../infrastructure/attachments/constants";

interface LeaveEvidenceUploadFieldProps {
    attachments: readonly File[];
    attachmentError: string | null;
    disabled: boolean;
    checking: boolean;
    setChecking: (checking: boolean) => void;
    addAttachments: (files: readonly File[]) => void;
    removeAttachment: (index: number) => void;
}

interface AttachmentPreview {
    file: File;
    url: string;
}

function formatFileSize(sizeBytes: number): string {
    const sizeKilobytes = Math.ceil(sizeBytes / 1024);
    if (sizeKilobytes < 1024) {
        return `${Math.max(1, sizeKilobytes)} KB`;
    }

    return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LeaveEvidenceUploadField({
    attachments,
    attachmentError,
    disabled,
    checking,
    setChecking,
    addAttachments,
    removeAttachment,
}: LeaveEvidenceUploadFieldProps) {
    const pdfInput = useRef<HTMLInputElement>(null);
    const pending = useRef<AbortController | null>(null);
    const [pdfMessage, setPdfMessage] = useState("");

    // Reset replaces the attachment list even when the form stays mounted.
    useEffect(() => () => {
        if (!pending.current) return;
        pending.current.abort();
        pending.current = null;
        setChecking(false);
    }, [attachments, disabled, setChecking]);

    const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (!files.length || pending.current || disabled) return;
        setPdfMessage("");
        if (!files.some((file) => file.type === "application/pdf")) {
            addAttachments(files);
            return;
        }
        try {
            validateLeaveAttachments([...attachments, ...files]);
        } catch (error) {
            if (error instanceof Error) setPdfMessage(error.message);
            return;
        }
        const controller = new AbortController();
        pending.current = controller;
        setChecking(true);
        try {
            for (const file of files) {
                if (file.type !== "application/pdf") continue;
                const message = await checkPdf(file, controller.signal);
                if (controller.signal.aborted) return;
                if (message) {
                    setPdfMessage(message);
                    return;
                }
            }
            addAttachments(files);
        } finally {
            if (pending.current === controller) {
                pending.current = null;
                setChecking(false);
            }
        }
    };

    const inputId = useId();
    const descriptionId = useId();
    const errorId = useId();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const objectUrlsRef = useRef(new Map<File, string>());
    const [previews, setPreviews] = useState<AttachmentPreview[]>([]);

    useEffect(() => {
        const objectUrls = objectUrlsRef.current;
        const activeFiles = new Set(attachments);

        for (const [file, url] of objectUrls) {
            if (!activeFiles.has(file)) {
                URL.revokeObjectURL(url);
                objectUrls.delete(file);
            }
        }

        const nextPreviews = attachments.map((file) => {
            if (file.type === "application/pdf") return { file, url: "" };
            const existingUrl = objectUrls.get(file);
            if (existingUrl) {
                return { file, url: existingUrl };
            }

            const url = URL.createObjectURL(file);
            objectUrls.set(file, url);
            return { file, url };
        });
        setPreviews(nextPreviews);
    }, [attachments]);

    useEffect(
        () => () => {
            for (const url of objectUrlsRef.current.values()) {
                URL.revokeObjectURL(url);
            }
            objectUrlsRef.current.clear();
        },
        [],
    );

    const hasReachedLimit = attachments.length >= LEAVE_ATTACHMENT_MAX_FILES;
    const pickerDisabled = disabled || checking || hasReachedLimit;
    const describedBy = attachmentError
        ? `${descriptionId} ${errorId}`
        : descriptionId;

    return (
        <section className="grid gap-3" aria-labelledby={`${inputId}-label`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                    id={`${inputId}-label`}
                    htmlFor={inputId}
                    className="text-sm font-medium text-foreground"
                >
                    ไฟล์แนบประกอบคำขอลา{" "}
                    <span className="font-normal text-muted-foreground">
                        (ไม่บังคับ)
                    </span>
                </label>
                <span className="text-xs font-medium text-muted-foreground">
                    {attachments.length}/{LEAVE_ATTACHMENT_MAX_FILES} ไฟล์
                </span>
            </div>

            <div
                className="rounded-xl border border-border bg-muted/30 p-3 sm:p-4"
                aria-invalid={attachmentError ? true : undefined}
            >
                <input ref={pdfInput} type="file" accept="application/pdf" multiple
                    aria-label="เลือกไฟล์ PDF ประกอบคำขอลา" className="sr-only"
                    disabled={pickerDisabled} onChange={(event) => void handleFileChange(event)} />
                {checking && <p role="status">กำลังตรวจสอบไฟล์…</p>}
                {pdfMessage && <p role="alert" className="text-sm text-destructive">{pdfMessage}</p>}
                <input
                    ref={inputRef}
                    id={inputId}
                    type="file"
                    multiple
                    accept={LEAVE_ATTACHMENT_IMAGE_TYPES.join(",")}
                    disabled={pickerDisabled}
                    aria-label="เลือกไฟล์รูปภาพประกอบคำขอลา"
                    aria-describedby={describedBy}
                    className="sr-only"
                    onChange={(event) => void handleFileChange(event)}
                />

                {previews.length > 0 ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                        {previews.map(({ file, url }, index) => (
                            <article
                                key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
                                className="min-w-0 overflow-hidden rounded-lg border border-border bg-background"
                            >
                                <div className="relative aspect-[4/3] bg-muted">
                                    {file.type === "application/pdf" ? (
                                        <FileText aria-hidden="true" className="absolute inset-0 m-auto size-10" />
                                    ) : <Image
                                        src={url}
                                        alt={`ตัวอย่างรูปภาพ ${file.name}`}
                                        fill
                                        sizes="(max-width: 640px) 100vw, 320px"
                                        unoptimized
                                        className="object-cover"
                                    />}
                                </div>
                                <div className="flex items-center gap-2 p-3">
                                    <div className="min-w-0 flex-1">
                                        <p
                                            className="truncate text-sm font-medium text-foreground"
                                            title={file.name}
                                        >
                                            {file.name}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatFileSize(file.size)}
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={disabled || checking}
                                        aria-label={`ลบไฟล์แนบ ${file.name}`}
                                        onClick={() => removeAttachment(index)}
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    >
                                        <Trash2 aria-hidden="true" />
                                    </Button>
                                </div>
                            </article>
                        ))}
                    </div>
                ) : (
                    <div className="py-2 text-center text-sm text-muted-foreground">
                        ยังไม่มีไฟล์แนบ
                    </div>
                )}

                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={pickerDisabled}
                        onClick={() => inputRef.current?.click()}
                        className="w-full sm:w-auto"
                    >
                        <ImagePlus aria-hidden="true" />
                        {attachments.length > 0
                            ? "เพิ่มรูปภาพ"
                            : "เลือกรูปภาพ"}
                    </Button>
                    <Button type="button" variant="outline" disabled={pickerDisabled}
                        onClick={() => pdfInput.current?.click()} className="w-full sm:w-auto">
                        <FileText aria-hidden="true" /> เลือก PDF
                    </Button>
                    <p
                        id={descriptionId}
                        className="text-xs leading-5 text-muted-foreground"
                    >
                        JPG, PNG, WEBP หรือ PDF ไม่เกิน {LEAVE_ATTACHMENT_MAX_MB} MB
                        ต่อไฟล์ และรวมไม่เกิน {LEAVE_ATTACHMENT_MAX_TOTAL_MB} MB
                    </p>
                </div>
            </div>

            <div className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                <ShieldCheck
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-primary"
                />
                <p>
                    ไฟล์แนบเป็นข้อมูลส่วนบุคคลและใช้ประกอบการพิจารณาคำขอลาเท่านั้น
                </p>
            </div>

            {attachmentError ? (
                <p
                    id={errorId}
                    role="alert"
                    aria-live="assertive"
                    className="text-sm font-medium text-destructive"
                >
                    {attachmentError}
                </p>
            ) : null}
        </section>
    );
}
