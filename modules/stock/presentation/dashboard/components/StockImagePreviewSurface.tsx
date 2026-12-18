"use client";

import Image from "next/image";
import { X } from "lucide-react";

type StockImagePreviewSurfaceProps = {
    imageUrl: string;
    itemName: string;
    onClose: () => void;
    ariaLabel: string;
};

export function StockImagePreviewSurface({
    imageUrl,
    itemName,
    onClose,
    ariaLabel,
}: StockImagePreviewSurfaceProps) {
    return (
        <div
            className="pointer-events-auto fixed inset-0 z-[100] flex flex-col gap-4 bg-surface-inverted/85 p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            onClick={onClose}
        >
            <div
                className="flex items-center justify-between gap-3"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="min-w-0">
                    <div className="text-xs font-semibold text-content-on-brand/70">
                        พรีวิวรูปวัสดุ
                    </div>
                    <div className="truncate text-base font-bold text-content-on-brand sm:text-lg">
                        {itemName}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-content-on-brand/25 bg-content-on-brand/10 text-content-on-brand outline-none transition-colors duration-200 hover:bg-content-on-brand/20 focus-visible:ring-2 focus-visible:ring-action-primary-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-inverted"
                    aria-label="ปิดพรีวิวรูป"
                >
                    <X className="h-5 w-5" aria-hidden="true" />
                </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center">
                <div
                    className="max-w-[920px] rounded-2xl bg-surface-raised p-2 sm:p-3"
                    onClick={(event) => event.stopPropagation()}
                >
                    <Image
                        src={imageUrl}
                        alt={itemName}
                        width={1200}
                        height={900}
                        sizes="(max-width: 900px) 100vw, 920px"
                        loading="eager"
                        unoptimized
                        className="h-auto max-h-[calc(100vh-10rem)] w-auto max-w-full rounded-xl object-contain supports-[height:100dvh]:max-h-[calc(100dvh-10rem)]"
                    />
                </div>
            </div>
            <p className="hidden text-center text-xs text-content-on-brand/70 sm:block">
                กด Esc หรือคลิกนอกรูปเพื่อปิด
            </p>
        </div>
    );
}
