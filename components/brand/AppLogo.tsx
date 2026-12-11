import Image from "next/image";
import type { ReactElement } from "react";
import logoImage from "@/public/NHFapp_logo_v1.png";
import { APP_LOGO } from "@/constants/brand";
import { cn } from "@/lib/ui/utils";

type AppLogoVariant = "navbar" | "sidebar" | "mark" | "launch";

type AppLogoProps = {
    variant: AppLogoVariant;
    priority?: boolean;
    className?: string;
};

const LOGO_VARIANTS: Record<
    AppLogoVariant,
    {
        frameClassName: string;
        /** Largest rendered size; drives the requested image width, height and `sizes`. */
        sizePx: number;
    }
> = {
    navbar: {
        frameClassName: "size-10",
        sizePx: 40,
    },
    sidebar: {
        frameClassName: "size-10",
        sizePx: 40,
    },
    mark: {
        frameClassName: "size-10",
        sizePx: 40,
    },
    launch: {
        frameClassName: "size-16 sm:size-[72px]",
        sizePx: 72,
    },
};

export function AppLogo({
    variant,
    priority = false,
    className,
}: AppLogoProps): ReactElement {
    const logo = LOGO_VARIANTS[variant];

    return (
        <span
            className={cn(
                "relative inline-block shrink-0 overflow-hidden rounded-[13%] bg-surface-raised brand-logo-shadow",
                logo.frameClassName,
                className,
            )}
            aria-hidden="true"
        >
            <Image
                src={logoImage}
                alt={APP_LOGO.alt}
                width={logo.sizePx}
                height={logo.sizePx}
                priority={priority}
                sizes={`${logo.sizePx}px`}
                className="block h-full w-full object-contain"
            />
        </span>
    );
}
