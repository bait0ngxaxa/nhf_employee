import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import puppeteer from "puppeteer";

// Real Leave forms, Radix dialogs and project CSS; deterministic reference data
// at the HTTP boundary. No Next server, credentials or database required.
const output = await mkdtemp(join(tmpdir(), "nhf-holiday-smoke-"));
const screenshots = join(output, "screenshots");
await mkdir(screenshots, { recursive: true });
const mockClient = `export const apiGet = async (url) => {
    window.holidayFetchCount = (window.holidayFetchCount || 0) + 1;
    if (window.holidayFailure) return { success: false, error: "Unavailable" };
    const year = Number(new URL(url, "https://nhf.test").searchParams.get("year") || 2026);
    (window.holidayRequests ||= []).push(year);
    if (window.holidayCalendar) {
        const { revision, holidays } = window.holidayCalendar;
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { success: true, data: { year, revision, events: [year + "-01-01", ...holidays].filter(date => date.startsWith(year + "-"))
            .map(date => ({ date, name: "วันหยุดทดสอบ", classification: "public-holiday" })) } };
    }
    return { success: true, data: { year, revision: "fixture", events: [
        { date: "2026-11-05", name: "วันหยุดทดสอบ", classification: "public-holiday" },
        { date: "2026-11-02", name: "New Year's Day", classification: "observance" },
        { date: "2026-11-07", name: "Valentine's Day", classification: "observance" },
        { date: "2026-11-07", name: "รายการทดสอบเพิ่มเติมในวันเดียวกัน", classification: "unverified" },
        ...Array.from({ length: 24 }, (_, index) => ({ date: "2026-11-02", name: "รายการวันหยุดยาวสำหรับทดสอบการเลื่อนอ่านบนมือถือ ลำดับ " + (index + 1), classification: "observance" }))
    ] } };
};
export const apiPost = async (url, body) => {
    if (window.submitReply) {
        (window.submissions ||= []).push({ payload: JSON.parse(body.get("payload")), attachments: body.getAll("attachments").map(file => file.name) });
        return window.submitReply;
    }
    throw new Error("Mutations are forbidden in this smoke test");
};
export const apiPatch = apiPost;
export const apiPut = apiPost;
export const fetchWithRefresh = apiPost;
export const fetchLiffWithSessionRecovery = apiPost;
export const isRecoveredLiffUnauthorizedResponse = () => false;
export const LIFF_SESSION_RECOVERED_MUTATION_MESSAGE = "";
export class LiffApiError extends Error {}
export const unwrapLiffResponse = async response => response.data;
export const LIFF_API_REQUEST_OPTIONS = { skipAuthRefresh: true, credentials: "include" };
export const isRecoveredLiffMutation = () => false;`;
const bundle = await build({
    stdin: {
        contents: `import React from "react";
            import { createRoot } from "react-dom/client";
            import { LeaveRequestForm } from "./modules/leave/presentation/dashboard/LeaveRequestForm";
            import { LiffLeaveRequestForm } from "./modules/leave/presentation/liff/LiffLeaveRequestForm";
            const channel = new URLSearchParams(location.search).get("channel");
            const quotas = [{id:"quota", employeeId:1, year:2026, leaveType:"SICK", totalDays:30, usedDays:0, carryBalanceDays:0, effectiveTotalDays:30, remainingDays:30}];
            const close = () => { window.parentClosed = true; };
            // The real parents keep the form mounted and only toggle its open prop.
            function Session() {
                const [open, setOpen] = React.useState(false);
                return <><button onClick={() => setOpen(true)}>เปิดแบบฟอร์ม</button>{channel === "liff"
                    ? <LiffLeaveRequestForm open={open} quotas={quotas} onOpenChange={setOpen} onSuccess={close} />
                    : <LeaveRequestForm open={open} quotas={quotas} onCancel={() => setOpen(false)} onSuccess={close} />}</>;
            }
            createRoot(document.getElementById("root")).render(new URLSearchParams(location.search).has("session") ? <Session /> : channel === "liff"
                ? <LiffLeaveRequestForm open quotas={quotas} onOpenChange={close} onSuccess={close} />
                : <LeaveRequestForm open quotas={quotas} onCancel={close} onSuccess={close} />);`,
        resolveDir: process.cwd(), loader: "tsx",
    },
    bundle: true, write: false, jsx: "automatic",
    define: { "process.env": JSON.stringify({ NODE_ENV: "test", NEXT_PUBLIC_FEATURE_LEAVE: "true" }) },
    plugins: [{ name: "mock-authenticated-http", setup(builder) {
        builder.onResolve({ filter: /^@\/(lib\/client\/api-client|modules\/(auth|line)\/client)$/ }, () => ({ path: "mock-http", namespace: "mock" }));
        builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: mockClient, loader: "js" }));
    } }],
});
const css = await postcss([tailwind()]).process(await readFile("app/globals.css", "utf8"), { from: resolve("app/globals.css") });
await writeFile(join(output, "calendar.js"), bundle.outputFiles[0].contents);
await writeFile(join(output, "index.html"), `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css.css}</style><body><div id="root"></div><script src="calendar.js"></script></body></html>`, "utf8");
const browser = await puppeteer.launch({ executablePath: process.env.CHART_BROWSER_PATH || undefined, headless: true });
// Both parts are independent; pass one name to run it alone, e.g. in two parallel processes.
const part = process.argv[2];
assert.ok(part === undefined || part === "dates" || part === "sessions", "Usage: check-leave-holiday-calendar.mjs [dates|sessions]");
let cases = 0;
try {
    for (const channel of part === "sessions" ? [] : ["dashboard", "liff"]) {
        for (const width of [320, 390, 768, 1280]) {
            const page = await browser.newPage();
            const errors = [];
            page.on("pageerror", (error) => errors.push(error.message));
            page.setDefaultTimeout(10000);
            await page.setViewport({ width, height: 900, hasTouch: true });
            await page.evaluateOnNewDocument(() => {
                const NativeDate = Date;
                window.Date = class extends NativeDate {
                    constructor(...args) { super(...(args.length ? args : ["2026-11-01T12:00:00+07:00"])); }
                    static now() { return new NativeDate("2026-11-01T12:00:00+07:00").getTime(); }
                };
            });
            await page.goto(`${pathToFileURL(join(output, "index.html"))}?channel=${channel}`);
            await page.waitForSelector('[data-calendar-month="2026-11"]');
            await page.evaluate(() => Promise.all(document.getAnimations()
                .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
                .map(animation => animation.finished.catch(() => undefined))));
            const parent = channel === "liff" ? '[data-slot="sheet-content"]' : '[data-slot="dialog-content"]';
            const day = (number) => `[data-day="2026-11-${String(number).padStart(2, "0")}"] button`;
            const clickText = async (text) => {
                const element = await page.waitForSelector(`button ::-p-text(${text})`);
                await element.click();
            };
            const clickDay = async (number) => {
                const element = await page.waitForSelector(day(number));
                await element.click();
            };
            await page.waitForFunction(() => document.body.textContent.includes("รายการวันหยุดทั้งปี"));
            await clickDay(2);
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]');
            const bounds = await page.$eval('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', (node) => {
                const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
            });
            assert.ok(bounds.left >= 0 && bounds.right <= width && bounds.top >= 0 && bounds.bottom <= 900, `${channel}/${width}: popover viewport bounds`);
            const parentBounds = await page.$eval(parent, (node) => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
            assert.ok(bounds.left >= parentBounds.left && bounds.right <= parentBounds.right && bounds.top >= parentBounds.top && bounds.bottom <= parentBounds.bottom, `${channel}/${width}: popover modal clipping bounds`);
            // Exercise real wheel and touch input; DOM presence alone cannot prove scrollability.
            const detailsSelector = '[role="dialog"][aria-label="ข้อมูลวันหยุด"]';
            const listSelector = `${detailsSelector} [aria-label="รายการวันหยุดในวันที่เลือก"]`;
            const scrollRegion = await page.$(listSelector) ? listSelector : detailsSelector;
            const scrollBox = await page.$eval(scrollRegion, (node) => {
                const r = node.getBoundingClientRect();
                return { x: r.x + r.width / 2, top: r.top, height: r.height, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight };
            });
            assert.ok(scrollBox.scrollHeight > scrollBox.clientHeight && scrollBox.height >= 44, `${channel}/${width}: long reference scroll region`);
            await page.mouse.move(scrollBox.x, scrollBox.top + scrollBox.height / 2);
            await page.mouse.wheel({ deltaY: 120 });
            await page.waitForFunction((selector) => document.querySelector(selector).scrollTop > 0, { timeout: 3000 }, scrollRegion);
            await page.mouse.move(scrollBox.x, scrollBox.top + scrollBox.height / 2);
            await page.mouse.wheel({ deltaY: 5000 });
            await page.waitForFunction((selector) => {
                const node = document.querySelector(selector);
                const region = node.getBoundingClientRect();
                const last = node.querySelector("li:last-child").getBoundingClientRect();
                return last.top >= region.top && last.bottom <= region.bottom + 1;
            }, { timeout: 3000 }, scrollRegion).catch(async (error) => {
                const metrics = await page.$eval(scrollRegion, (node) => {
                    const region = node.getBoundingClientRect();
                    const last = node.querySelector("li:last-child").getBoundingClientRect();
                    return { top: region.top, bottom: region.bottom, lastTop: last.top, lastBottom: last.bottom, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight };
                });
                await page.screenshot({ path: join(screenshots, `${channel}-${width}-scroll-failure.png`), fullPage: true });
                throw new Error(`${channel}/${width}: last reference event not visible: ${JSON.stringify(metrics)}`, { cause: error });
            });
            assert.equal(await page.evaluate(() => window.parentClosed), undefined, "scrolling must not dismiss parent");
            await page.screenshot({ path: join(screenshots, `${channel}-${width}-long-events.png`), fullPage: true });
            const beforeTouch = await page.$eval(scrollRegion, (node) => node.scrollTop);
            const touchBox = await page.$eval(scrollRegion, (node) => {
                const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, top: r.top, height: r.height };
            });
            const direction = beforeTouch > 0 ? 1 : -1;
            const touchStart = direction > 0 ? touchBox.top + 8 : touchBox.top + touchBox.height - 8;
            const distance = Math.min(120, touchBox.height - 16);
            await page.touchscreen.touchStart(touchBox.x, touchStart);
            for (let step = 1; step <= 10; step++) {
                await page.touchscreen.touchMove(touchBox.x, touchStart + direction * distance * step / 10);
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
            await page.touchscreen.touchEnd();
            await page.waitForFunction((selector, previous, movement) => movement > 0
                ? document.querySelector(selector).scrollTop < previous
                : document.querySelector(selector).scrollTop > previous,
            { timeout: 3000 }, scrollRegion, beforeTouch, direction);
            await page.keyboard.press("Escape");
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', { hidden: true });
            assert.equal(await page.evaluate(() => window.parentClosed), undefined);
            assert.ok(await page.$eval(day(2), (node) => node === document.activeElement), "Escape restores day focus");
            await page.keyboard.press("ArrowRight");
            assert.ok(await page.$eval(day(3), (node) => node === document.activeElement), "arrow-key navigation");
            await page.keyboard.press("Enter");
            await clickText("ยืนยันวันที่ลา");
            // Tab remains inside the actual parent Dialog/Sheet.
            for (let index = 0; index < 35; index++) {
                await page.keyboard.press("Tab");
                assert.ok(await page.$eval(parent, (node) => node.contains(document.activeElement)), `${channel}/${width}: focus containment`);
            }
            await clickText("หลายวัน");
            await clickDay(2);
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]');
            const separation = await page.evaluate(() => {
                const grid = document.querySelector('[aria-label="เลือกวันที่ลา"] [role="grid"]').getBoundingClientRect();
                const details = document.querySelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]').getBoundingClientRect();
                return details.bottom <= grid.top || details.top >= grid.bottom || details.right <= grid.left || details.left >= grid.right;
            });
            assert.ok(separation, `${channel}/${width}: reference details must not cover date boundaries`);
            await clickDay(6);
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', { hidden: true });
            assert.equal(await page.$eval(day(4), (node) => node.getAttribute("aria-pressed")), "true", "range endpoint remains clickable after holiday start");
            await clickDay(6);
            assert.ok(await page.$eval('button ::-p-text(ยืนยันวันที่ลา)', (node) => node.closest("button").disabled), "incomplete range");
            await clickDay(9);
            assert.equal(await page.$eval(day(7), (node) => node.getAttribute("aria-pressed")), "true", "weekend inside range");
            assert.equal(await page.$eval(day(8), (node) => node.getAttribute("aria-pressed")), "true");
            await clickText("ยืนยันวันที่ลา");
            assert.ok(await page.evaluate(() => document.body.textContent.includes("วันทำงาน 2 วัน · วันลาสุทธิ 2 วัน")));
            await clickDay(7);
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]');
            assert.ok(await page.$eval('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', (node) => node.textContent.includes("รายการทดสอบเพิ่มเติมในวันเดียวกัน")));
            const weekendBounds = await page.$eval('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', (node) => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
            assert.ok(weekendBounds.left >= parentBounds.left && weekendBounds.right <= parentBounds.right && weekendBounds.top >= parentBounds.top && weekendBounds.bottom <= parentBounds.bottom, `${channel}/${width}: weekend details clipped by modal`);
            await page.screenshot({ path: join(screenshots, `${channel}-${width}.png`), fullPage: true });
            // Outside-click dismisses only the reference popover and still selects a date.
            await clickDay(10);
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', { hidden: true });
            await clickText("ยกเลิกวันที่ที่กำลังเลือก");
            await page.$eval("textarea", (node) => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(node, "พักรักษาตัว");
                node.dispatchEvent(new Event("input", { bubbles: true }));
            });
            await clickText("ตรวจสอบคำขอ");
            await page.waitForSelector('[role="group"][aria-label="ตรวจสอบคำขอลา"]');
            assert.ok(await page.$eval('[role="group"][aria-label="ตรวจสอบคำขอลา"]', (node) => node.textContent.includes("28 วัน")));
            await clickText("แก้ไข");
            assert.equal(await page.$eval("textarea", (node) => node.value), "พักรักษาตัว");
            assert.equal(await page.$eval(day(6), (node) => node.getAttribute("aria-pressed")), "true");
            await clickDay(5);
            assert.equal(await page.$eval(day(5), node => node.getAttribute("aria-disabled")), "true");
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]');
            await page.click('button[aria-label="เดือนถัดไป"]');
            await page.waitForSelector('[role="dialog"][aria-label="ข้อมูลวันหยุด"]', { hidden: true });
            const geometry = await page.$eval(parent, (node) => ({ width: node.clientWidth, scrollWidth: node.scrollWidth }));
            assert.ok(geometry.scrollWidth <= geometry.width + 1, `${channel}/${width}: horizontal overflow`);
            // A new year creates a fresh reference request; failed data must block selection.
            await page.evaluate(() => { window.holidayFailure = true; });
            await page.click('button[aria-label="เดือนถัดไป"]');
            await page.waitForFunction(() => document.body.textContent.includes("กรุณาเลือกปีที่มีข้อมูล"));
            await clickText("วันเดียว");
            await page.click('[data-day="2027-01-04"] button');
            assert.equal(await page.$eval('[data-day="2027-01-04"] button', node => node.getAttribute("aria-disabled")), "true");
            assert.ok(await page.evaluate(() => !document.body.textContent.includes("วันที่ในคำขอ: 4 มกราคม 2570")));
            assert.equal(await page.evaluate(() => window.parentClosed), undefined);
            assert.deepEqual(errors, []);
            await page.close(); cases++;
        }
    }
    const requestLog = [];
    for (const channel of part === "dates" ? [] : ["dashboard", "liff"]) {
        for (const width of [320, 390, 1280]) requestLog.push(await checkSessions(channel, width));
    }
    process.stdout.write(`Calendar session checks passed: ${requestLog.length} cases (revision V3 -> V4 in one page session).\n${requestLog.join("\n")}\n`);
    process.stdout.write(`Leave date-picker Chromium checks passed: ${cases} cases (Dashboard/LIFF × 320/390/768/1280px). Screenshots: ${screenshots}\n`);
} finally {
    await browser.close();
}

/** Scenarios A-D: calendar revisions change on the server while the page stays loaded. */
async function checkSessions(channel, width) {
    const label = `${channel}/${width}`;
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.setViewport({ width, height: 900, hasTouch: true });
    await page.evaluateOnNewDocument(() => {
        const NativeDate = Date;
        window.Date = class extends NativeDate {
            constructor(...args) { super(...(args.length ? args : ["2026-11-02T12:00:00+07:00"])); }
            static now() { return new NativeDate("2026-11-02T12:00:00+07:00").getTime(); }
        };
    });
    await page.goto(`${pathToFileURL(join(output, "index.html"))}?channel=${channel}&session`);
    const parent = channel === "liff" ? '[data-slot="sheet-content"]' : '[data-slot="dialog-content"]';
    const details = '[role="dialog"][aria-label="ข้อมูลวันหยุด"]';
    const day = (date) => `[data-day="${date}"] button`;
    const clickText = async (text) => { await (await page.waitForSelector(`button ::-p-text(${text})`)).click(); };
    const blocked = (date) => page.$eval(day(date), (node) => node.getAttribute("aria-disabled") === "true");
    const includes = (text) => page.waitForFunction((value) => document.body.textContent.includes(value), {}, text);
    const publish = (revision, holidays) => page.evaluate((value) => { window.holidayCalendar = value; }, { revision, holidays });
    const counts = [];
    // Returns the years requested since the previous call, so every step states its own cost.
    const expectRequests = async (reason, expected) => {
        const years = await page.evaluate(() => (window.holidayRequests ?? []).splice(0));
        assert.deepEqual(years, expected, `${label}: calendar requests for ${reason}`);
        counts.push(`${reason}=${years.length}`);
    };
    const settle = () => page.evaluate(() => Promise.all(document.getAnimations()
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => undefined))));
    const open = async () => {
        await clickText("เปิดแบบฟอร์ม");
        await page.waitForSelector(parent);
        await includes("รายการวันหยุดทั้งปี");
        await settle();
    };
    // The overlay can outlive the content by a frame and would swallow the next click.
    const closed = () => page.waitForFunction((selector) => !document.querySelector(`${selector}, [data-slot$="-overlay"]`), {}, parent);
    const close = async () => {
        await clickText("ยกเลิก");
        await closed();
    };
    const layoutIsSound = async () => {
        const sound = await page.$eval(parent, (node) => {
            const calendar = node.querySelector('[aria-label="เลือกวันที่ลา"]');
            return node.scrollWidth <= node.clientWidth + 1 && calendar.scrollWidth <= calendar.clientWidth + 1
                && document.documentElement.scrollWidth <= innerWidth
                && [...calendar.querySelectorAll("p")].every((paragraph) => paragraph.textContent.trim() !== "");
        });
        assert.ok(sound, `${label}: overflow or empty paragraph`);
        assert.ok(!await page.evaluate(() => document.body.textContent.includes("ใช้อ้างอิงเท่านั้น")), `${label}: obsolete policy copy`);
    };

    await publish("V3", ["2026-11-05"]);
    await new Promise((done) => setTimeout(done, 100));
    await expectRequests("page load with the form closed", []);

    // A: a removed holiday becomes selectable.
    await open();
    await expectRequests("first opening", [2026]);
    assert.ok(await blocked("2026-11-05"), `${label}: V3 holiday`);
    await page.click(day("2026-11-05"));
    await page.waitForSelector(details);
    await page.keyboard.press("Escape");
    await page.waitForSelector(details, { hidden: true });
    await layoutIsSound();
    await close();
    await publish("V4", []);
    await open();
    await expectRequests("reopening", [2026]);
    assert.equal(await blocked("2026-11-05"), false, `${label}: removed holiday selectable`);
    await page.click(day("2026-11-05"));
    await clickText("ยืนยันวันที่ลา");
    await includes("วันทำงาน 1 วัน · วันลาสุทธิ 1 วัน");

    // D: same-year browsing, date choices, typing and unrelated fields cost nothing.
    await page.type("textarea", "พักรักษาตัว");
    await clickText("หลายวัน");
    await page.click(day("2026-11-04"));
    await page.click(day("2026-11-09"));
    await clickText("ยืนยันวันที่ลา");
    await page.click('button[aria-label="เดือนถัดไป"]');
    await expectRequests("same-year navigation, dates and typing", []);
    await page.click('button[aria-label="เดือนถัดไป"]');
    await includes("รายการวันหยุดทั้งปี 2570");
    await expectRequests("another year", [2027]);
    // SWR shares responses younger than its two-second deduplication window.
    await new Promise((done) => setTimeout(done, 2100));
    await page.evaluate(() => {
        window.previewLost = false;
        window.previewObserver = new MutationObserver(() => { if (!document.body.textContent.includes("วันทำงาน 4 วัน")) window.previewLost = true; });
        window.previewObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.click('button[aria-label="เดือนก่อนหน้า"]');
    await page.waitForFunction(() => window.holidayRequests.length === 1);
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(node => node.textContent.trim() === "ตรวจสอบคำขอ").disabled);
    await expectRequests("returning to the first year", [2026]);
    assert.equal(await page.evaluate(() => { window.previewObserver.disconnect(); return window.previewLost; }), false, `${label}: duration preview flickered`);

    // C: the revision changes between review and submission.
    await (await page.waitForSelector('input[type="file"]')).uploadFile(resolve("public/NHFapp_logo_v1.png"));
    await includes("NHFapp_logo_v1.png");
    await clickText("ตรวจสอบคำขอ");
    await page.waitForSelector('[role="group"][aria-label="ตรวจสอบคำขอลา"]');
    await includes("วันทำงาน 4 วัน · วันลาสุทธิ 4 วัน");
    await publish("V5", ["2026-11-06"]);
    await page.evaluate(() => { window.submitReply = { success: false, status: 409, details: { code: "LEAVE_HOLIDAY_SNAPSHOT_CHANGED" } }; });
    await clickText("ยืนยันส่งคำขอลา");
    await includes("ปฏิทินวันหยุดเปลี่ยนแปลง");
    await includes("วันทำงาน 3 วัน · วันลาสุทธิ 3 วัน");
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(node => node.textContent.trim() === "ตรวจสอบคำขอ").disabled);
    await expectRequests("conflict recovery", [2026]);
    assert.equal(await page.$eval("textarea", (node) => node.value), "พักรักษาตัว");
    assert.ok(await page.$eval(parent, (node) => node.textContent.includes("NHFapp_logo_v1.png")), `${label}: attachment preserved`);
    const focused = await page.evaluate(() => document.activeElement.outerHTML.slice(0, 200));
    assert.ok(await page.$eval(parent, (node) => node.contains(document.activeElement)), `${label}: focus left the form: ${focused}`);
    await page.screenshot({ path: join(screenshots, `${channel}-${width}-conflict.png`) });
    await clickText("ตรวจสอบคำขอ");
    await page.waitForSelector('[role="group"][aria-label="ตรวจสอบคำขอลา"]');
    const submissions = await page.evaluate(() => window.submissions);
    assert.equal(submissions.length, 1, `${label}: no automatic resubmission`);
    assert.equal(submissions[0].payload.expectedRevision, "V4");
    assert.deepEqual(submissions[0].attachments, ["NHFapp_logo_v1.png"]);

    // B: an added holiday is unavailable after discarding and reopening.
    await clickText("แก้ไข");
    if (channel === "liff") {
        page.once("dialog", (dialog) => { void dialog.accept(); });
        await clickText("ยกเลิก");
    } else {
        await clickText("ยกเลิก");
        await clickText("ทิ้งข้อมูล");
    }
    await closed();
    await publish("V6", ["2026-11-06", "2026-11-10"]);
    await open();
    await expectRequests("reopening after discard", [2026]);
    assert.ok(await blocked("2026-11-10"), `${label}: added holiday unavailable`);
    await page.click(day("2026-11-10"));
    await page.waitForSelector(details);
    await page.keyboard.press("Escape");
    await page.waitForSelector(details, { hidden: true });
    await clickText("หลายวัน");
    await page.click(day("2026-11-09"));
    await page.click(day("2026-11-11"));
    await clickText("ยืนยันวันที่ลา");
    await includes("วันหยุดนักขัตฤกษ์ 1 วัน = วันทำงาน 2 วัน · วันลาสุทธิ 2 วัน");
    await layoutIsSound();
    await page.$eval('[aria-label="เลือกวันที่ลา"]', (node) => node.scrollIntoView({ block: "nearest" }));
    await page.screenshot({ path: join(screenshots, `${channel}-${width}-session.png`) });
    assert.deepEqual(errors, [], label);
    await page.close();
    return `${label}: ${counts.join(", ")}`;
}
