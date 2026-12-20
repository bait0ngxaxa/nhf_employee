"use client";

import { useMemo, useState } from "react";
import useSWR, { type SWRResponse } from "swr";
import { getBusinessDate } from "../domain/business-date";
import { isSupportedHolidayYear, type HolidayReference } from "../schemas/holiday-reference";
import { fetchHolidayReference, HolidayReferenceClientError, type HolidayReferenceChannel } from "./holiday-reference-client";

export type HolidayReferenceState = SWRResponse<HolidayReference, unknown> & {
    supported: boolean;
    /** Eligibility confirmed by the server during this form session; null while unknown or after a failed refresh. */
    publicDates: ReadonlySet<string> | null;
};

let lastSession = 0;

function nextHolidaySession(): number {
    lastSession += 1;
    return lastSession;
}

/**
 * Identifies one opening of a leave form; null while it is closed. The forms stay
 * mounted when their dialog closes, so this, not mounting, bounds how long a calendar
 * is trusted: a new session never reads a calendar cached by an earlier one.
 */
export function useHolidaySession(open: boolean): number | null {
    const [session, setSession] = useState<number | null>(() => open ? nextHolidaySession() : null);
    if (open === (session === null)) setSession(open ? nextHolidaySession() : null);
    return session;
}

/**
 * `refreshOnYearChange` belongs to the one consumer that follows calendar navigation,
 * so returning to a year refreshes it once while choosing a date never does.
 */
export function useHolidayReference(
    channel: HolidayReferenceChannel,
    year: number,
    session: number | null,
    { refreshOnYearChange = false }: { refreshOnYearChange?: boolean } = {},
): HolidayReferenceState {
    const supported = isSupportedHolidayYear(year, getBusinessDate(new Date()).year);
    const result = useSWR<HolidayReference, unknown>(supported && session !== null ? ["holiday-reference", channel, year, session] : null,
        async () => {
            const data = await fetchHolidayReference(channel, year);
            if (data.year !== year) throw new HolidayReferenceClientError(true);
            return data;
        }, { revalidateOnFocus: false, shouldRetryOnError: false, revalidateIfStale: refreshOnYearChange });
    const data = result.data;
    const publicDates = useMemo(() => data?.year === year
        ? new Set(data.events.filter(event => event.classification === "public-holiday").map(event => event.date))
        : null, [data, year]);
    return { ...result, supported, publicDates: result.error ? null : publicDates };
}
