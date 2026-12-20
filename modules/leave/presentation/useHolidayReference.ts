"use client";

import { useMemo } from "react";
import useSWR, { type SWRResponse } from "swr";
import { getBusinessDate } from "../domain/business-date";
import { isSupportedHolidayYear, type HolidayReference } from "../schemas/holiday-reference";
import { fetchHolidayReference, HolidayReferenceClientError, type HolidayReferenceChannel } from "./holiday-reference-client";

export function useHolidayReference(channel: HolidayReferenceChannel, year: number): SWRResponse<HolidayReference, unknown> & { supported: boolean; publicDates: ReadonlySet<string> | null } {
    const supported = isSupportedHolidayYear(year, getBusinessDate(new Date()).year);
    const result = useSWR<HolidayReference, unknown>(supported ? ["holiday-reference", channel, year] : null,
        async () => {
            const data = await fetchHolidayReference(channel, year);
            if (data.year !== year) throw new HolidayReferenceClientError(true);
            return data;
        }, { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 2000, revalidateIfStale: false });
    const data = result.data;
    const publicDates = useMemo(() => data?.year === year
        ? new Set(data.events.filter(event => event.classification === "public-holiday").map(event => event.date))
        : null, [data, year]);
    return { ...result, supported, publicDates: result.error || result.isValidating ? null : publicDates };
}
