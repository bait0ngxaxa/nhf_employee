# NHF Employee — Pagination scroll: ข้ามการเลื่อนเมื่อด้านบนของ section มองเห็นอยู่แล้ว

Base: `main` @ `9e6d82cc` (รวม PR #39–#41 แล้ว)
Branch: `fix/pagination-scroll-visibility` · PR: [#42](https://github.com/bait0ngxaxa/nhf_employee/pull/42)
วันที่ตรวจ: 11 ธันวาคม 2026
ขอบเขต: ปิดคำถามที่เปิดอยู่ใน [docs/engineering/pagination-scroll.md](../engineering/pagination-scroll.md) — `usePaginationScrollAnchor` เลื่อนจอเฉพาะเมื่อด้านบนของ section มองไม่เห็น และเก็บงานค้างสองข้อจาก review ของ PR #40 / #41; ไม่มีการ merge หรือ deploy

## การตัดสินใจ

- กฎ (เจ้าของอนุมัติ): เลื่อนจอเฉพาะเมื่อขอบบนของ anchor ลบ `scroll-margin-top` ที่คำนวณแล้ว อยู่เหนือขอบบนของพื้นที่ที่มองเห็นของ scroll container (เผื่อ 1px) ตรวจเฉพาะขอบบน วัดครั้งเดียวก่อน `onPageChange` และถ้าวัด anchor ไม่ได้ (rect เป็น 0 ทั้งกว้างและสูง) ให้เลื่อนเหมือนเดิม รายละเอียด เหตุผล และทางเลือกที่ไม่ใช้ (`block: "nearest"`, `IntersectionObserver`) อยู่ในหัวข้อ “การตัดสินใจ” ของเอกสาร engineering
- แก้ไฟล์ production ของ hook ไฟล์เดียว (`hooks/usePaginationScrollAnchor.ts`) helper `findScrollContainer` และ `isAnchorTopVisible` เป็น private และทดสอบผ่าน hook; ไม่แตะจุดเรียกใช้ทั้ง 25 จุด, `components/Pagination.tsx` หรือ `lib/ui/scroll-anchor.ts` (`git diff main` ของสองไฟล์หลังว่าง)
- ตรวจกับเอกสารทางการผ่าน Context7 (MDN): `overflow` — แกนที่เป็น `visible` ทำงานเป็น `auto` เมื่ออีกแกนไม่ใช่ `visible` / `clip` จึงต้องตรวจ `scrollHeight > clientHeight`; `overlay` เป็น alias เดิมของ `auto`; `scrollIntoView` — `block: "nearest"` จัดชิดขอบล่างเมื่อ element ใกล้ขอบล่าง และไม่ได้ระบุเรื่อง `scroll-margin` ในการตรวจ “มองเห็นอยู่แล้ว”
- `handlePreviousPage` / `handleNextPage` ใน Audit และ Employee ไม่มีผู้ใช้ใน production หลัง PR #41 จึงลบออก (`handlePageChange` ของ Employee ซึ่งครอบ `startTransition` คงไว้) `git grep` ทั้ง repository (ยกเว้น `docs/`) ไม่พบชื่อทั้งสองในโมดูลอื่น จึงไม่มีรายการที่ต้องรายงานเพิ่ม
- `EmployeeLeaveDashboard`: wrapper ของประวัติการลาเปลี่ยนเป็น `<section aria-labelledby="employee-leave-history-heading">` และใส่ `id` ที่ `h2` “ประวัติการลา” class, ref และ layout คงเดิม generic ของ hook เปลี่ยนจาก `HTMLDivElement` เป็น `HTMLElement` เพราะ ref ของ `<section>` ต้องการชนิดนี้ (ไม่เช่นนั้น typecheck ไม่ผ่าน)

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `8ce15baaa1828bb0baf4d6c3a293c3127149d0b3`

`feat(ui): skip pagination scroll when the section top is visible`

- `hooks/usePaginationScrollAnchor.ts` — `findScrollContainer`, `isAnchorTopVisible`; `goToPage`: clamp → early return เมื่อหน้าเดิม → วัด `needsScroll` → `onPageChange` → เลื่อนเมื่อ `needsScroll`; reduced motion และการตรวจ `matchMedia` คงเดิม; JSDoc ระบุกฎการมองเห็นและ fallback
- `__tests__/hooks/usePaginationScrollAnchor.test.tsx` — เพิ่ม 10 test (รายละเอียดด้านล่าง) test เดิม 8 ตัวไม่แก้

### Commit 2: `c7335b20ca850b430a43bbbc1b1caeada0d7dd2b`

`refactor(audit,employee): remove unused page step handlers`

- `modules/audit/presentation/dashboard/AuditLogsProvider.tsx`, `types.ts`
- `modules/employee/presentation/dashboard/context/EmployeeProvider.tsx`, `context/types.ts`
- key ใน mock ของ `EmployeeList.test.tsx`, `EmployeeList.details.test.tsx`, `EmployeeSearchControls.test.tsx`

### Commit 3: `9e347526fb2fe878e322941f1f06c111db2d1f55`

`test(leave): locate the history scroll anchor by role`

- `modules/leave/presentation/dashboard/EmployeeLeaveDashboard.tsx` — ดูหัวข้อการตัดสินใจ
- `modules/leave/presentation/dashboard/EmployeeLeaveDashboard.test.tsx` — `screen.getByRole("region", { name: "ประวัติการลา" })` แทน `.closest(".space-y-4")`

### Commit 4: commit ที่มีบันทึกฉบับนี้

`docs: record pagination scroll visibility rule`

- `docs/engineering/pagination-scroll.md` — contract ของ hook ตามกฎใหม่, หัวข้อ “การตัดสินใจ” (แทนคำถามที่เปิดอยู่), หมายเหตุว่าค่า offset กำหนดความหมายของ “มองเห็น”, ข้อจำกัดที่ทราบของรายการ IT ขณะโหลด และลิงก์บันทึกนี้ในย่อหน้าแรก
- `docs/verification/pagination-scroll-visibility.md` (บันทึกนี้)

## Tests ที่เพิ่ม (`__tests__/hooks/usePaginationScrollAnchor.test.tsx`)

mock `getBoundingClientRect` ของ anchor และ container, `scrollHeight` / `clientHeight` / `clientTop` ด้วย `Object.defineProperty`; `getComputedStyle` ของ jsdom ไม่ได้ใช้ค่า `scroll-margin-top` / `overflow-y` จากการตั้งค่าโดยตรง จึง spy `window.getComputedStyle` เฉพาะ `describe` นี้ (ส่งค่าที่ override สำหรับ element ที่กำหนด ที่เหลือใช้ค่าจริง) และคืนค่าใน `afterEach`

| กรณี | ผลที่คาด |
| --- | --- |
| container แบบ Dashboard, ด้านบนของ anchor อยู่ต่ำกว่าขอบ container + margin | เรียก `onPageChange`, ไม่เลื่อน |
| ด้านบนของ anchor อยู่เหนือขอบ container | เลื่อน 1 ครั้งด้วย `block: "start"` บน anchor |
| ด้านบนอยู่ใน container แต่อยู่ในระยะ `scroll-margin-top` (8px ใต้ขอบ, margin 16px) | เลื่อน |
| container มีเส้นขอบบน (`clientTop` 4px) ทำให้ด้านบนอยู่ในระยะ margin | เลื่อน |
| document เลื่อน, `rect.top = 120`, margin `76px` | ไม่เลื่อน |
| document เลื่อน, `rect.top = 40`, margin `76px` (ใต้ `LiffHeader`) | เลื่อน |
| บรรพบุรุษ `overflow-y: auto` ที่ `scrollHeight === clientHeight` | ถูกข้าม (ไม่วัด rect ของมัน) ใช้ container ตัวจริงด้านบน |
| anchor วัดไม่ได้ (rect เป็น 0 ทั้งหมด) | เลื่อน |
| `onPageChange` ย้าย rect ของ anchor ออกนอกจอ | ไม่เลื่อน (ตัดสินจาก rect ก่อนเรียก) |
| `onPageChange` ย้าย rect ของ anchor เข้ามาในจอ | เลื่อน (ตัดสินจาก rect ก่อนเรียก) |

### ตรวจว่า test จับข้อบกพร่องได้

ใส่ `hooks/usePaginationScrollAnchor.ts` เวอร์ชัน `main` ชั่วคราวแล้วรันไฟล์ test: 4 test ของกรณี “ไม่เลื่อน” ล้ม (มองเห็นใน container, document เลื่อนและมองเห็น, ข้ามบรรพบุรุษที่ไม่เลื่อน, ตัดสินก่อน `onPageChange`) 14 ตัวผ่าน; คืนโค้ดใหม่แล้วผ่านทั้ง 18 ตัว

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- __tests__/hooks/usePaginationScrollAnchor.test.tsx` | 1 file, 18 tests ผ่าน |
| `npm run test -- __tests__/hooks/usePaginationScrollAnchor.test.tsx modules/stock/presentation modules/leave/presentation modules/it/presentation modules/audit/presentation modules/employee/presentation modules/routine/presentation` (หลัง commit 1, ไม่ได้แก้ test ของ component ใด) | 112 files, 1007 tests ผ่าน — fallback (jsdom rect เป็น 0) ทำให้ test การเลื่อนของทุกโมดูลผ่านโดยไม่แก้ |
| `npm run test -- modules/audit modules/employee` (หลัง commit 2) | 38 files, 409 tests ผ่าน |
| `npm run test -- modules/leave/presentation` (หลัง commit 3) | 35 files, 303 tests ผ่าน |
| `npm run lint:strict` (หลัง commit 1) และ `eslint --max-warnings=0` กับไฟล์ที่เปลี่ยนใน commit 2–3 | ผ่าน |
| `npm run architecture:check` | ผ่าน (1575 files) |
| `npm run typecheck` (หลังแต่ละ commit) | ไม่มี error ในโค้ดของ repository; error เดียวอยู่ใน `.next/types/validator.ts` (build artifact เก่าในเครื่อง ถูก gitignore) เหมือน PR #39–#41 |
| `git grep -n "handlePreviousPage\|handleNextPage" -- modules/audit modules/employee` | ว่าง |
| `git grep -n 'closest<\?[A-Za-z]*>\?("\.' -- '*.test.tsx'` | ว่าง |
| `git diff main --stat` | จุดเรียกใช้ที่เปลี่ยนมีเพียง `EmployeeLeaveDashboard.tsx` (commit 3) และไฟล์ provider/type ของ commit 2 |
| ตรวจ `git diff` หาอักขระเสียก่อนแต่ละ commit | ไม่พบ |

## GitHub CI

Run: [48703993424](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48703993424) · SHA ที่ทดสอบ: `a705409ab70d3d2bbb98460c2087c931f02923c5` (commit 4 ก่อนเพิ่มผล CI ในบันทึกนี้)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 493 files, 5850 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-48703993424-1` และ `-probe`) |
| Production Build | success |

commit ที่เพิ่มผล CI นี้เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ CI ของ HEAD ใหม่ต้องตรวจซ้ำบน PR

## การตรวจด้วยมือ (manual verification)

**ยังไม่ได้รัน** — ในเซสชันนี้ Claude in Chrome extension ไม่ได้เชื่อมต่อ และ repository ไม่มี Playwright/Puppeteer จึงไม่ได้เปิด browser ทดสอบจริง ไม่มีผลที่สังเกตเห็นจริงสำหรับรายการต่อไปนี้ ซึ่งต้องทดสอบก่อนอนุมัติ:

- **มองเห็นอยู่แล้ว**: จอใหญ่ เปิดรายการที่เห็นด้านบนของ section พร้อมแถบเปลี่ยนหน้า (เช่น ยอดลาสะสมเดิม หรือรายการ Stock ที่สั้น) กดถัดไป → หน้าเปลี่ยนและจอไม่ขยับ
- **เลื่อนลงแล้ว**: เลื่อนถึงท้ายรายการยาวแล้วกดถัดไป → เลื่อนครั้งเดียวไปที่ด้านบนของ section พร้อมช่องว่างปกติใต้ navbar ตรวจโมดูลละหนึ่งรายการ (Stock, Leave, IT, Audit, Employee, Routine)
- **ขอบของช่องว่าง**: เลื่อนให้ด้านบนของ section อยู่ใต้ navbar โดยมีช่องว่างน้อยกว่าปกติ กดถัดไป → ปรับครั้งเดียวให้มีช่องว่างปกติ
- **LIFF**: หัวข้อ section ถูก `LiffHeader` บังบางส่วน กดถัดไป → เลื่อน; หัวข้อมองเห็นเต็มใต้ header → ไม่เลื่อน
- **รายการ IT** (Dashboard และ LIFF สลับเป็นตัวยึดตำแหน่งขณะโหลด): จากท้ายรายการกดถัดไป → เลื่อน smooth ครั้งเดียวไม่เด้ง และบันทึกว่าหยุดสั้นกว่าเล็กน้อยหรือไม่
- Back/Forward, การรีเซ็ตเมื่อค้นหา/กรอง และการสร้างคำขอ IT ยังไม่เลื่อนจอ
- เปิด reduced motion ของระบบปฏิบัติการ → เลื่อนทันที
