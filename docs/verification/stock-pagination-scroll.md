# NHF Employee — Stock: เลื่อนกลับไปต้นรายการเมื่อเปลี่ยนหน้า

Base: `main` @ `025163d8`
Branch: `fix/stock-pagination-scroll` · Draft PR: [#39](https://github.com/bait0ngxaxa/nhf_employee/pull/39)
วันที่ตรวจ: 10 ธันวาคม 2026
ขอบเขต: การเปลี่ยนหน้าของรายการในโมดูล Stock ทั้ง Dashboard (4 รายการ) และ LINE LIFF (3 รายการ); ไม่มีการ merge หรือ deploy

## ปัญหา

ใน Dashboard และ LIFF ของ Stock เมื่อกดปุ่มเปลี่ยนหน้า ข้อมูลหน้าใหม่โหลดถูกต้อง แต่ตำแหน่งการเลื่อนจอยังค้างอยู่ที่แถบเปลี่ยนหน้า ผู้ใช้ต้องเลื่อนขึ้นเองเพื่อดูแถวแรกของหน้าใหม่

## สาเหตุ (ตรวจกับโค้ดที่ `025163d8` แล้ว)

1. **Dashboard เขียนสถานะหน้าด้วย native History ซึ่งไม่เลื่อนจอ** — `updateStockUrl` ใน `modules/stock/presentation/dashboard/context/StockProvider.tsx` เรียก `window.history.pushState` / `replaceState` และทั้ง `setItemsPage` (เลือกวัสดุ + คลังวัสดุ) กับ `setRequestsPage` (รายการคำขอ) ใช้ฟังก์ชันนี้ เอกสาร Next.js 16.4.5 (`node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md`) ระบุว่า `pushState`/`replaceState` sync กับ `useSearchParams` ข้อมูลจึงอัปเดตถูกต้อง แต่การเลื่อนกลับด้านบนเป็นพฤติกรรมของ `router.push` / `<Link>` (`scroll` ค่าเริ่มต้นเป็น `true` ตาม `use-router.md`) ไม่ใช่ของ `pushState` และไม่มีโค้ดใดใน Stock เลื่อนจอหลังเปลี่ยนหน้า
2. **Dashboard ไม่ได้เลื่อนที่ระดับ document** — `components/dashboard/layout/DashboardLayoutClient.tsx` ล็อก shell ไว้ที่ `h-dvh` และ `<main id="main">` เป็น scroll container (`overflow-y-auto`) โค้ดรีเซ็ตการเลื่อนที่มีอยู่ (`main.scrollTo({ top: 0 })`) ทำงานเฉพาะเมื่อ `selectedMenu` เปลี่ยน ซึ่งการเปลี่ยนหน้าไม่ได้เปลี่ยน ดังนั้น `window.scrollTo(0, 0)` จะไม่มีผล
3. **LIFF เก็บหน้าใน React state** — `modules/stock/presentation/liff/components/LiffStockApp.tsx` ใช้ `setCatalogPage`, `setRequestPage` และ `setProcessingPage` (`useState`) และไม่มีโค้ดเลื่อนจอหลังค่าเหล่านี้เปลี่ยน

## การตัดสินใจ

- เพิ่ม hook กลาง `hooks/usePaginationScrollAnchor.ts` คืนค่า `anchorRef` และ `goToPage(page)` ซึ่ง clamp หน้าให้อยู่ใน `[1, max(1, totalPages)]` ถ้าเท่ากับหน้าปัจจุบันจะไม่ทำอะไร มิฉะนั้นเรียก `onPageChange` แล้ว `anchorRef.current?.scrollIntoView({ block: "start", behavior })`
- `behavior` เป็น `"auto"` เมื่อ `prefers-reduced-motion: reduce` และเป็น `"smooth"` ในกรณีอื่น (รูปแบบเดียวกับ `StockAnalyticsDetails.tsx` และ `LeaveReportDetail.tsx`) ถ้าไม่มี `window.matchMedia` ถือว่าไม่ได้ลดการเคลื่อนไหว
- เลื่อนจอทันทีหลังเรียก callback เพราะ anchor อยู่เหนือรายการ ตำแหน่งจึงไม่ขึ้นกับว่าแถวใหม่ render แล้วหรือยัง
- เลื่อนเฉพาะเมื่อผู้ใช้กดตัวเปลี่ยนหน้า ไปที่ anchor ด้านบนของ section ของรายการนั้นเอง `scrollIntoView` ใช้ได้ทั้งกับ `<main>` ที่ซ้อนอยู่ (Dashboard) และ document scroll (LIFF) โดยไม่ผูก component รายการกับ layout
- ไม่ย้าย focus: focus ยังอยู่ที่ปุ่มที่กด จึงกด "ถัดไป" ด้วยคีย์บอร์ดซ้ำได้
- LIFF มี `LiffHeader` แบบ sticky `top-0` จึงใส่ `scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]` ที่ section ทั้งสาม (ลิงก์ใน header สูง `2.75rem` + padding `1rem` + เส้นขอบ + safe area และเว้นอีกประมาณ `1rem` ตามจังหวะ spacing ใน `DESIGN.md`) Dashboard ไม่ต้องใช้ เพราะ navbar เป็น sibling ของ `<main>` ไม่ได้อยู่ข้างใน

### ทางเลือกที่ไม่ใช้และเหตุผล

- **เปลี่ยน `updateStockUrl` กลับไปใช้ `router.push`** — native History ถูกเลือกไว้เพื่อให้การเขียน URL ในหน้า commit ทันทีและไม่ถูกการเขียนที่เก่ากว่าแซง การ debounce ของช่องค้นหาและการจัดการ popstate พึ่งพาพฤติกรรมนี้
- **effect ที่ผูกกับค่าหน้าหรือ URL (หรือเลื่อนจาก setter ใน `StockProvider` / `updateStockUrl`)** — เส้นทางเหล่านี้ทำงานกับการเปลี่ยนหน้าโดยโปรแกรมด้วย ซึ่งต้องไม่เลื่อนจอ ได้แก่ `reconcileItemsPage` ที่ clamp ไปหน้าสุดท้าย การค้นหา/หมวดหมู่/แท็บที่รีเซ็ตเป็นหน้า 1 การกด Back/Forward (popstate) และ LIFF ที่เรียก `setXPage(1)` เมื่อเปลี่ยนตัวกรอง
- **เลื่อนจอภายใน `components/Pagination.tsx` หรือ `LiffStockPagination.tsx`** — เป็น component ทั่วไปที่ไม่รู้ว่าเป้าหมายคืออะไร และใช้ร่วมกับโมดูลอื่น จึงไม่แก้ props หรือ markup
- **`window.scrollTo`** — Dashboard เลื่อนใน `<main>` ไม่ใช่ document จึงไม่มีผล และ LIFF จะไม่เผื่อ sticky header

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `f202a60bf837e3077dc9d7a8ff58aa1562cf25a6`

`feat(ui): add pagination scroll anchor hook`

- `hooks/usePaginationScrollAnchor.ts`
- `__tests__/hooks/usePaginationScrollAnchor.test.tsx`

### Commit 2: `e65c34fef8222fff307e027bbb7e056f6446d1af`

`fix(stock): scroll to list top on dashboard pagination`

- `modules/stock/presentation/dashboard/components/StockBrowse.tsx` — anchor คือ root wrapper ที่มี `StockBrowseFilters` (ย้ายการคำนวณ `totalPages` ขึ้นก่อน early return เพื่อเรียก hook ได้ตาม rules of hooks)
- `modules/stock/presentation/dashboard/components/StockAdminInventory.tsx` — สร้าง hook ใน component ชั้นนอกที่ถือค่าหน้า anchor คือ root wrapper ที่มี `StockBrowseFilters`
- `modules/stock/presentation/dashboard/components/StockAdminRequests.tsx` — anchor คือ section รายการคำขอ (มีแถบค้นหา/ตัวกรองและผลลัพธ์)
- `modules/stock/presentation/dashboard/components/StockMyRequests.tsx` — anchor คือ section รายการคำขอ
- ทั้งสี่ไฟล์ส่ง `goToPage` ให้ `onPageChange` / `onPreviousPage` / `onNextPage` และเอา `Math.max` / `Math.min` ที่ซ้ำออก
- `modules/stock/presentation/dashboard/components/StockBrowse.test.tsx` (ใหม่)
- `modules/stock/presentation/dashboard/components/StockAdminRequests.test.tsx` — เพิ่มกลุ่มทดสอบการเปลี่ยนหน้า และเอา mock `Pagination: () => null` ออกเพื่อทดสอบปุ่มจริง; test เดิมทุกตัวมี `totalRequests = 1` ซึ่ง `Pagination` จริงไม่ render อะไร จึงไม่ได้แก้ assertion เดิม

### Commit 3: `3fb22abc1493e5dd2c8b78ce02528029afcf5646`

`fix(stock): scroll to list top on LIFF pagination`

- `modules/stock/presentation/liff/components/LiffStockBrowse.tsx` (`catalog.page`, `catalog.totalPages`)
- `modules/stock/presentation/liff/components/LiffStockMyRequests.tsx` (`response.page`, `response.totalPages`)
- `modules/stock/presentation/liff/components/LiffStockProcessorQueue.tsx` (`response.page`, `response.totalPages`)
- `modules/stock/__tests__/liff-pagination-scroll.test.tsx` (ใหม่; วางใต้ `modules/stock/__tests__/` เพราะ project `dom` ของ Vitest ไม่ include `modules/stock/presentation/liff/**` และไม่ได้ขยาย glob)
- `LiffStockApp` ไม่ถูกแก้ การรีเซ็ต `setXPage(1)` เมื่อเปลี่ยนตัวกรองยังคงเดิม

### Commit 4: commit ที่มีบันทึกฉบับนี้

`docs(stock): record pagination scroll fix`

## Tests ที่เพิ่ม

- `__tests__/hooks/usePaginationScrollAnchor.test.tsx` (8 tests): ถัดไป/ก่อนหน้า/หน้าที่ระบุ เรียก `onPageChange` ด้วยหน้าที่ clamp แล้วและเรียก `scrollIntoView` หนึ่งครั้งบน anchor ด้วย `block: "start"`; หน้าที่เกินช่วงถูก clamp; หน้าเดิมหรือหน้าที่ clamp แล้วเท่ากับหน้าเดิมไม่เรียกทั้ง callback และ scroll; reduced motion → `"auto"`, ปกติ → `"smooth"`, ไม่มี `matchMedia` → `"smooth"`; ไม่มี anchor ยังเปลี่ยนหน้าและไม่ throw
- `StockBrowse.test.tsx` และ `StockAdminRequests.test.tsx` (อย่างละ 2 tests): กด `ไปยังหน้าถัดไป` และปุ่มเลขหน้าแล้วเรียก setter และ scroll anchor; การเปลี่ยนหน้าจาก context (rerender) ไม่เรียก `scrollIntoView`
- `liff-pagination-scroll.test.tsx` (2 tests): กด `หน้าถัดไป` เรียก `onPageChange(2)` และ scroll section; rerender ด้วย `page = 2` จาก parent ไม่ scroll
- jsdom ไม่มี `scrollIntoView` และ `matchMedia` จึง stub ต่อ test แล้วคืนค่าเดิมใน `afterEach`
- ตรวจว่า test จับ regression ได้: stash เฉพาะ component (`StockBrowse.tsx`, `StockAdminRequests.tsx`, `LiffStockBrowse.tsx`) กลับไปเป็นโค้ดเดิมแล้วรัน test ใหม่ — test การกดปุ่มล้มตามคาด (dashboard 2 failed, LIFF 1 failed) และผ่านเมื่อคืนโค้ดใหม่

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- __tests__/hooks/usePaginationScrollAnchor.test.tsx modules/stock/presentation/dashboard/components/StockBrowse.test.tsx modules/stock/presentation/dashboard/components/StockAdminRequests.test.tsx modules/stock/__tests__/liff-pagination-scroll.test.tsx modules/stock/__tests__/liff-components.test.tsx modules/stock/__tests__/liff-app.test.tsx` | 6 files, 56 tests ผ่าน |
| `npm run lint:strict` | ผ่าน (0 warnings) |
| `npm run architecture:check` | ผ่าน (1569 files) |
| `npm run typecheck` | ไม่มี error ในโค้ดของ repository; มี error เดียวใน `.next/types/validator.ts` ที่อ้าง `app/api/leave/export/route.js` ซึ่งถูกลบไปใน #37 — เป็น build artifact เก่าในเครื่อง (`.next` ถูก gitignore, สร้างเมื่อ 28 พ.ย. 2026) ไม่เกี่ยวกับ PR นี้ |
| `git grep -n "history.pushState" modules/stock` | พบเฉพาะ `StockProvider.tsx:75` ใน `updateStockUrl` (กลไก navigation ไม่ถูกเปลี่ยน) |
| `git diff main -- components/Pagination.tsx modules/stock/presentation/liff/components/LiffStockPagination.tsx modules/stock/presentation/dashboard/context/` | ว่าง |
| ตรวจ `git diff` หาอักขระเสีย (`�`) ก่อนแต่ละ commit | ไม่พบ |

## GitHub CI

Run: [48503759355](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48503759355) · SHA ที่ทดสอบ: `78ba5754f4b8d38ad7f20d9be675cd25e3c2c84c` (commit 4 ก่อนเพิ่มผล CI ในบันทึกนี้)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 488 files, 5802 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-48503759355-1` และ `-probe`) |
| Production Build | success |

commit ที่เพิ่มผล CI นี้เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ CI ของ HEAD ใหม่ต้องตรวจซ้ำบน PR

## การตรวจด้วยมือ (manual verification)

**ยังไม่ได้รัน** — งานนี้ไม่ได้เปิด browser ทดสอบจริงทั้ง Dashboard และ LIFF จึงยังไม่มีผลที่สังเกตเห็นจริงสำหรับรายการต่อไปนี้ ซึ่งผู้ตรวจควรทดสอบก่อนอนุมัติ:

- Dashboard ความกว้าง desktop และ mobile ทั้ง 4 รายการ: เลื่อนลงล่างสุด กดถัดไป → เห็นด้านบนของ section รายการ; ทดสอบปุ่มเลขหน้าและก่อนหน้าด้วย
- Back/Forward หลังเปลี่ยนหน้า: ไม่มีการกระโดดบังคับ; พิมพ์ค้นหา (รีเซ็ตเป็นหน้า 1): ไม่กระโดด; สลับแท็บ: พฤติกรรมเดิม
- เปิด reduced motion ของระบบปฏิบัติการ → เลื่อนทันทีไม่มี animation
- LIFF ตรวจเหมือนกันทั้ง 3 รายการ และดูว่าหัวข้อ section ไม่ถูก `LiffHeader` บัง (`scroll-mt-*`) ส่วน Dashboard ให้ดูว่าแถวแรกไม่ถูกตัด (ยังไม่ได้ใส่ `scroll-mt-*` เพราะ navbar อยู่นอก `<main>`)

## นอกขอบเขต / งานต่อ

สถานะของทุกรายการที่ตรวจแล้ว (เสร็จแล้ว / รอทำ / ไม่ต้องทำ) ย้ายไปอยู่ในตาราง “สถานะการนำไปใช้” ของ [docs/engineering/pagination-scroll.md](../engineering/pagination-scroll.md) ซึ่งเป็นแหล่งอ้างอิงเดียวที่อัปเดตต่อเนื่อง รายการเดิมในหัวข้อนี้ระบุไว้เพียง 6 รายการ

## งานต่อเนื่องของ Stock ใน PR ถัดไป (`fix/leave-pagination-scroll`)

- anchor ทั้งสี่ของ Stock Dashboard ใช้ `DASHBOARD_SCROLL_ANCHOR_CLASS` (`scroll-mt-4 lg:scroll-mt-6 2xl:scroll-mt-8`) เพราะ `block: "start"` ไม่สนใจ padding ของ `<main>` หลังเลื่อน anchor จึงเคยชิดกับ navbar ตอนนี้เว้นช่องว่างเท่า padding เดิม
- section ทั้งสามของ Stock LIFF ใช้ `LIFF_SCROLL_ANCHOR_CLASS` แทน class `scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]` ที่เคยเขียนซ้ำสามไฟล์ ค่าทั้งสองอยู่ที่ `lib/ui/scroll-anchor.ts`
- รายละเอียดและผลตรวจอยู่ใน [leave-pagination-scroll.md](./leave-pagination-scroll.md)
