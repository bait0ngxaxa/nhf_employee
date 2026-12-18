import { Fragment, type ReactElement } from "react";

/**
 * Renders a person's name so a line can break only between its
 * space-separated parts. Thai has no spaces between words, so the browser's
 * dictionary would otherwise split an unknown surname ("พลาย|เถื่อน").
 */
export function WordSafeName({ value }: { readonly value: string }): ReactElement {
    const parts = value.split(/\s+/).filter((part) => part.length > 0);
    return (
        <>
            {parts.map((part, index) => (
                <Fragment key={index}>
                    {index > 0 ? " " : null}
                    <span className="whitespace-nowrap">{part}</span>
                </Fragment>
            ))}
        </>
    );
}
