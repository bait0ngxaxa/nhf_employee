# NHF Employee — Pagination scroll: offset กลาง, งานต่อของ Stock และโมดูล Leave

Base: `main` @ `4538a0b7` (รวม PR #39 แล้ว)
Branch: `fix/leave-pagination-scroll` · PR: [#40](https://github.com/bait0ngxaxa/nhf_employee/pull/40)
วันที่ตรวจ: 10 ธันวาคม 2026
ขอบเขต: แก้ข้อสังเกตจาก review ของ PR #39 สองข้อ (offset ของ anchor ใน Dashboard และ offset ของ LIFF ที่เขียนซ้ำ) และนำ `usePaginationScrollAnchor` ไปใช้กับรายการแบ่งหน้าในโมดูล Leave 9 รายการใน Dashboard และ 4 รายการใน LIFF; ไม่แตะ IT, Employee/Audit และ Routine; ไม่มีการ merge หรือ deploy

เอกสารอ้างอิงของรูปแบบนี้ (สาเหตุ ข้อตกลงการใช้งาน ค่าคงที่ offset ทางเลือกที่ไม่ใช้ และตารางสถานะการนำไปใช้) อยู่ที่ [docs/engineering/pagination-scroll.md](../engineering/pagination-scroll.md)

## ข้อสังเกตจาก review ของ PR #39 ที่แก้ในงานนี้

- หลังเลื่อน anchor ของ Stock Dashboard ชิดกับ navbar เพราะ `block: "start"` จัดตามขอบ scrollport และไม่สนใจ padding ของ `<main>` (`py-4`, `lg:p-6`, `2xl:p-8`)
- offset ของ LIFF `scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]` ถูกเขียนซ้ำในสามไฟล์ของ Stock LIFF และจะถูกคัดลอกไปทุกรายการใหม่
- หัวข้อ “นอกขอบเขต / งานต่อ” ในบันทึกของ Stock ระบุรายการที่ได้รับผลกระทบไว้เพียง 6 รายการ

## การตัดสินใจ

- พฤติกรรมของ `usePaginationScrollAnchor` ไม่เปลี่ยน (ใช้ `block: "start"` เสมอ ยังไม่ตรวจว่า anchor มองเห็นอยู่หรือไม่) และ `git diff main -- hooks/usePaginationScrollAnchor.ts` ว่าง
- กฎจาก PR #39 ยังใช้ทั้งหมด: เลื่อนจอเฉพาะจากการกดตัวเปลี่ยนหน้าของผู้ใช้ ไม่เลื่อนจาก setter ของ model, effect บนค่าหน้า, การรีเซ็ตเมื่อค้นหา/กรอง, การ clamp หรือ Back/Forward; ไม่ใส่การเลื่อนไว้ใน `components/Pagination.tsx`; ไม่ย้าย focus
- offset มาจากแหล่งเดียวคือ `lib/ui/scroll-anchor.ts` ไม่ใช้ `scroll-padding` บน `<main>` เพราะจะกระทบเป้าหมายการเลื่อนที่มี margin ของตัวเองอยู่แล้ว (เช่น `StockAnalyticsDetails` ที่ใช้ `scroll-mt-24`) และการเลื่อนตาม focus
- `DASHBOARD_SCROLL_ANCHOR_CLASS = "scroll-mt-4 lg:scroll-mt-6 2xl:scroll-mt-8"` ตรงกับ padding ด้านบนของ `<main>` แต่ละ breakpoint; `LIFF_SCROLL_ANCHOR_CLASS` คงค่าเดิมจาก PR #39 พร้อมคำอธิบายที่มาจาก `LiffHeader`
- Tailwind v4: เอกสาร Tailwind (ผ่าน Context7, “Detecting classes in source files”) ระบุว่าสแกนทุกไฟล์ยกเว้นไฟล์ใน `.gitignore`, `node_modules`, ไฟล์ binary, CSS และ lock file; โปรเจกต์ใช้ `@import "tailwindcss"` ผ่าน `@tailwindcss/postcss` โดยไม่มี `@source` จึงสแกน `lib/ui/scroll-anchor.ts` ได้ ยืนยันโดยคอมไพล์ `app/globals.css` ด้วย `@tailwindcss/postcss` ของโปรเจกต์ ผลลัพธ์มี `.scroll-mt-4`, `.lg\:scroll-mt-6`, `.\32 xl\:scroll-mt-8` และ `scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]` ครบ (class สุดท้ายตอนนี้มีอยู่เฉพาะในไฟล์ `.ts` นี้ จึงยืนยันการสแกน `.ts` โดยตรง)
- รายการอนุมัติ 6 section ใช้ primitive ใหม่ `ApprovalPaginatedSection` ซึ่งเป็นเจ้าของ hook, render wrapper `<div ref className>` ครอบ `children` และ render `ApprovalPagination` (ต่อกับ `goToPage`) ไว้ท้ายสุด section ที่อยู่เคียงกันที่ `xl:grid-cols-2` จึงมี anchor ของตัวเอง markup, class และตำแหน่งของ `LeaveHistoryFilters` คงเดิม; `ApprovalPagination` ไม่ export แล้วและเลิกใช้ `Math.max/min` เพราะ hook clamp ให้
- `Card` ส่งต่อ props ทั้งหมดไปยัง `div` (React 19 ส่ง `ref` เป็น prop) จึงใช้ `Card` เป็น anchor ของ `ApproverManagement` และ `LeaveCarryCreditManagement` ได้โดยตรง
- `handlePreviousPage` / `handleNextPage` ของ `useApproverManagementModel` และ `useLeaveCarryCreditModel` ไม่มีผู้ใช้แล้ว (`git grep` ในโมดูล leave ไม่พบ ส่วนชื่อเดียวกันใน audit/employee เป็นของ provider ตัวเอง) จึงลบออก การรีเซ็ตเป็นหน้า 1 เมื่อค้นหา/กรอง และ `safePage` clamp ของ model คงเดิม
- ประวัติการลา: wrapper ของ section (หัวข้อ + ตัวกรอง + รายการ) อยู่ใน `EmployeeLeaveDashboard` จึงสร้าง hook ที่นั่นจาก `model.metadata` / `model.setPage` ก่อน early return และส่ง `goToPage` ลงไปเป็น `onPageChange`; `EmployeeLeaveHistoryList` เรียก `onPageChange(currentPage ± 1)`
- LIFF: `ApprovalSection` ห่อ `onPageChange(category, page)` ด้วย `useCallback` เป็น callback ต่อหมวด และเรียก hook ก่อน `return null` ของหมวดที่ว่าง; `LiffLeaveApp` ที่เรียก `setProfilePage(1)` เมื่อเปลี่ยนตัวกรองไม่ถูกแก้
- Impeccable: เป็นงาน UI แบบ refine เท่านั้น (scroll margin) ไม่มีการเปลี่ยนรูปลักษณ์ ใช้ spacing cadence `1rem / 1.5rem / 2rem` จาก `DESIGN.md` ซึ่งตรงกับ padding ของ `<main>`

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `9da0e63ba6fc571897518e51792a049741db10cf`

`refactor(ui): share pagination scroll anchor offsets`

- `lib/ui/scroll-anchor.ts` (ใหม่)
- Stock Dashboard: `StockBrowse.tsx`, `StockAdminInventory.tsx`, `StockAdminRequests.tsx`, `StockMyRequests.tsx` — เพิ่ม `DASHBOARD_SCROLL_ANCHOR_CLASS` ด้วย `cn(...)` ไม่เปลี่ยน logic
- Stock LIFF: `LiffStockBrowse.tsx`, `LiffStockMyRequests.tsx`, `LiffStockProcessorQueue.tsx` — ใช้ `LIFF_SCROLL_ANCHOR_CLASS` แทน class ที่เขียนเอง
- `modules/stock/presentation/dashboard/components/StockPaginationAnchorOffsets.test.tsx` (ใหม่)

### Commit 2: `88c9e8bdf3f2c695396016dcc47e4128dcec95f1`

`fix(leave): scroll to list top on dashboard pagination`

- `modules/leave/presentation/dashboard/components/ApprovalDashboardPrimitives.tsx` — `ApprovalPaginatedSection`
- `ManagerApprovalDashboard.tsx` (รอพิจารณา, รอยืนยันไม่ได้ใช้วันลา, รอยืนยันยกเลิก, ประวัติการพิจารณา) และ `AdminLeaveRecoveryDashboard.tsx` (กู้คืนไม่ได้ใช้วันลา, กู้คืนคำขอยกเลิก)
- `ApproverManagement.tsx`, `hooks/useApproverManagementModel.ts`
- `LeaveCarryCreditManagement.tsx`, `hooks/useLeaveCarryCreditModel.ts`
- `EmployeeLeaveDashboard.tsx`, `components/EmployeeLeaveHistoryList.tsx`
- Tests: `components/ApprovalDashboardPrimitives.test.tsx` (ใหม่), `ApproverManagement.pagination.test.tsx` (ใหม่ เพราะ swr mock ของ `ApproverManagement.navigation.test.tsx` มีพนักงานเพียง 2 คน), ขยาย `LeaveCarryCreditManagement.test.tsx`, `EmployeeLeaveDashboard.test.tsx` (mock ของ `EmployeeLeaveHistoryList` เพิ่มปุ่มหน้าถัดไปที่เรียก `onPageChange`) และ `components/EmployeeLeaveHistoryList.test.tsx`

### Commit 3: `7df88fb1125152539bfec1a0a22bdf9426573979`

`fix(leave): scroll to list top on LIFF pagination`

- `modules/leave/presentation/liff/LiffLeaveHistory.tsx`
- `modules/leave/presentation/liff/LiffLeaveApprovals.tsx`
- `modules/leave/presentation/liff/LiffLeaveComponents.test.tsx` — stub `scrollIntoView` / `matchMedia` ทั้งไฟล์ (test เดิม “renders history cards…” กดปุ่มหน้าถัดไป ซึ่งตอนนี้เลื่อนจอ หากไม่ stub jsdom จะ log `TypeError` แม้ test ยังผ่าน) และเพิ่มกลุ่มทดสอบใหม่; ไม่ได้แก้ assertion เดิม

### Commit 4: commit ที่มีบันทึกฉบับนี้

`docs: record pagination scroll pattern and Leave rollout`

- `docs/engineering/pagination-scroll.md` (ใหม่)
- `docs/verification/stock-pagination-scroll.md` — แทนรายการ “นอกขอบเขต / งานต่อ” ด้วยลิงก์ไปยังตารางสถานะ และเพิ่มหัวข้องานต่อเนื่องของ Stock
- `docs/verification/leave-pagination-scroll.md` (บันทึกนี้)
- `docs/README.md` ไม่ได้แก้ เพราะไม่มีดัชนีของ `docs/engineering/` อยู่ก่อน

## Tests ที่เพิ่ม

- `StockPaginationAnchorOffsets.test.tsx` (4 tests): anchor ทั้งสี่ของ Stock Dashboard มี class ของ `DASHBOARD_SCROLL_ANCHOR_CLASS`; test scroll เดิมของ Stock ผ่านโดยไม่แก้
- `ApprovalDashboardPrimitives.test.tsx` (4 tests): wrapper มี offset และ pagination อยู่ท้าย; กดหน้าถัดไปและเลขหน้าเรียก `onPageChange` ด้วยหน้าที่ clamp แล้วและเลื่อนเฉพาะ section ของตัวเองเมื่อมีสอง section; rerender ด้วย `metadata.currentPage` ใหม่ไม่เลื่อน; `totalPages <= 1` หรือไม่มี metadata ไม่ render pagination
- `ApproverManagement.pagination.test.tsx` (2 tests) และ `LeaveCarryCreditManagement.test.tsx` (+2): กดหน้าถัดไปแล้วเลื่อน `Card`; ค้นหาแล้วรีเซ็ตเป็นหน้า 1 ไม่เลื่อน
- `EmployeeLeaveDashboard.test.tsx` (+2): กดหน้าถัดไปเรียก `setPage(2)` และเลื่อน section ประวัติการลา; เปลี่ยนหน้าจาก model (rerender) ไม่เลื่อน; `EmployeeLeaveHistoryList.test.tsx` (+1): ก่อนหน้า/ถัดไป/เลขหน้าเรียก `onPageChange` ด้วย `currentPage ± 1` และเลขหน้าที่กด
- `LiffLeaveComponents.test.tsx` (+4): `LiffLeaveHistory` กดหน้าถัดไป → `onPageChange(2)` และเลื่อน section; parent rerender เป็นหน้า 2 ไม่เลื่อน; `LiffLeaveApprovals` เปลี่ยนหน้าหมวดหนึ่งเรียก `onPageChange(category, page)` และเลื่อนเฉพาะ section ของหมวดนั้น; หมวดที่ว่างไม่ render และเมื่อได้รายการภายหลังลำดับ hook ไม่พัง

### ตรวจว่า test จับข้อบกพร่องได้

stash ไฟล์ component กลับเป็นโค้ดของ `main` ชั่วคราวแล้วรัน test จากนั้นคืนโค้ดใหม่:

- Dashboard: `ApproverManagement.tsx` + `useApproverManagementModel.ts` และ `LeaveCarryCreditManagement.tsx` + `useLeaveCarryCreditModel.ts` → test การกดปุ่ม 2 ตัวล้ม (`changes page and scrolls the approver card…`, `changes page and scrolls the employee card…`) 11 ตัวผ่าน
- LIFF: `LiffLeaveHistory.tsx` และ `LiffLeaveApprovals.tsx` → 3 test ล้ม (history, หมวดหนึ่ง, หมวดที่ว่างแล้วได้รายการ) 15 ตัวผ่าน
- คืนโค้ดใหม่แล้ว test ทั้งหมดผ่าน

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- __tests__/hooks/usePaginationScrollAnchor.test.tsx modules/stock/presentation/dashboard/components/StockBrowse.test.tsx modules/stock/presentation/dashboard/components/StockAdminRequests.test.tsx modules/stock/presentation/dashboard/components/StockPaginationAnchorOffsets.test.tsx modules/stock/__tests__/liff-pagination-scroll.test.tsx modules/stock/__tests__/liff-components.test.tsx modules/stock/__tests__/liff-app.test.tsx modules/leave/presentation/dashboard modules/leave/presentation/liff` | 37 files, 309 tests ผ่าน และไม่มี `TypeError` ถูก log |
| `npm run lint:strict` | ผ่าน (0 warnings) |
| `npm run architecture:check` | ผ่าน (1573 files) |
| `npm run typecheck` | ไม่มี error ในโค้ดของ repository; error เดียวอยู่ใน `.next/types/validator.ts` ที่อ้าง route `app/api/leave/export` ซึ่งถูกลบไปใน #37 — เป็น build artifact เก่าในเครื่อง (`.next` ถูก gitignore) เหมือนที่บันทึกไว้ใน PR #39 |
| คอมไพล์ `app/globals.css` ด้วย `@tailwindcss/postcss` ของโปรเจกต์ | มี class ของ offset ครบทั้งสี่ (ดูหัวข้อการตัดสินใจ) |
| `git grep -n "history.pushState" modules/stock` | พบเฉพาะ `StockProvider.tsx:75` ใน `updateStockUrl` |
| `git diff main -- components/Pagination.tsx hooks/usePaginationScrollAnchor.ts modules/stock/presentation/dashboard/context/` | ว่าง |
| `git grep -nF "4.75rem" -- modules components lib` | พบเฉพาะ `lib/ui/scroll-anchor.ts` |
| ตรวจ `git diff` หาอักขระเสียก่อนแต่ละ commit | ไม่พบ |

## GitHub CI

Run: [48510742284](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48510742284) · SHA ที่ทดสอบ: `7340f7050586a47f8f7dab762f2208b121d032fb` (commit 4 ก่อนเพิ่มผล CI ในบันทึกนี้)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 491 files, 5821 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-48510742284-1` และ `-probe`) |
| Production Build | success |

commit ที่เพิ่มผล CI นี้เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ CI ของ HEAD ใหม่ต้องตรวจซ้ำบน PR

## การตรวจด้วยมือ (manual verification)

**ยังไม่ได้รัน** — งานนี้ไม่ได้เปิด browser ทดสอบจริงทั้ง Dashboard และ LIFF จึงยังไม่มีผลที่สังเกตเห็นจริงสำหรับรายการต่อไปนี้ ซึ่งผู้ตรวจควรทดสอบก่อนอนุมัติ:

- Dashboard (desktop และ mobile) ทั้ง 9 รายการของ Leave: เลื่อนลงถึงแถบเปลี่ยนหน้า กดถัดไป / เลขหน้า / ก่อนหน้า → เห็นด้านบนของ section นั้นพร้อมช่องว่างเท่า padding ของ `<main>`; ที่ `xl` section ที่อยู่เคียงกัน กดเปลี่ยนหน้าในคอลัมน์ขวาแล้วเลื่อนไปที่ section ของคอลัมน์ขวา
- Stock Dashboard ทั้งสี่รายการเว้นช่องว่างเดียวกัน
- เปลี่ยนการค้นหา/ตัวกรอง (รีเซ็ตเป็นหน้า 1), อนุมัติหรือไม่อนุมัติรายการจนหน้าสุดท้ายว่าง (model clamp) และ Back/Forward: ไม่มีการกระโดดบังคับ
- LIFF: ประวัติการลาและรายการอนุมัติ 3 หมวด หัวข้อไม่ถูก `LiffHeader` บัง
- เปิด reduced motion ของระบบปฏิบัติการ → เลื่อนทันที
