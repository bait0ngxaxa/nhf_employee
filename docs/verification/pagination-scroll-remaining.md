# NHF Employee — Pagination scroll: รายการที่เหลือ (IT, Audit, Employee, Routine)

Base: `main` @ `50e2d708` (รวม PR #39 และ PR #40 แล้ว)
Branch: `fix/pagination-scroll-remaining` · PR: [#41](https://github.com/bait0ngxaxa/nhf_employee/pull/41)
วันที่ตรวจ: 10 ธันวาคม 2026
ขอบเขต: นำ `usePaginationScrollAnchor` ไปใช้กับ 9 รายการสุดท้ายที่มีสถานะ “รอทำ” ในตารางของ [docs/engineering/pagination-scroll.md](../engineering/pagination-scroll.md) หลังงานนี้ทุกแถวในตารางเป็น “เสร็จแล้ว” หรือ “ไม่ต้องทำ”; ไม่มีการ merge หรือ deploy

## การตัดสินใจ

- `hooks/usePaginationScrollAnchor.ts`, `lib/ui/scroll-anchor.ts` และ `components/Pagination.tsx` ไม่เปลี่ยน (`git diff main` ของทั้งสามไฟล์ว่าง) คำถามเรื่องการเลื่อนจอแม้ anchor มองเห็นอยู่แล้วยังเปิดอยู่ ไม่ได้เพิ่มการตรวจการมองเห็น
- ใช้กฎทั้งหมดในเอกสาร engineering: เลื่อนจอเฉพาะจากการกดตัวเปลี่ยนหน้าของผู้ใช้; ไม่เลื่อนจาก setter ของ provider/model, effect บนค่าหน้า, การรีเซ็ตเมื่อค้นหา/กรอง, การ clamp ตามผลตอบกลับ หรือ flow สร้าง/รีเฟรช; ไม่ย้าย focus; anchor คือด้านบนของ section ของรายการนั้น; เรียก hook ก่อน early return ทุกจุด; Dashboard ใช้ `DASHBOARD_SCROLL_ANCHOR_CLASS` และ LIFF ใช้ `LIFF_SCROLL_ANCHOR_CLASS` รวมด้วย `cn(...)`
- ปุ่มก่อนหน้า/ถัดไปที่เขียนเองเรียก `goToPage(currentPage ± 1)` และเอา `Math.max/min` ออก เพราะ hook clamp ให้
- `handlePreviousPage` / `handleNextPage` ใน `AuditLogsProvider` และ `EmployeeProvider` คงไว้ เพราะ `git grep` ยังพบใน context type ที่ export (`modules/audit/presentation/dashboard/types.ts`, `modules/employee/presentation/dashboard/context/types.ts`) และใน test ของ Employee
- `EmployeeList`: region `รายชื่อพนักงาน` มี `ref={directoryRef}` ซึ่งเป็น `detailsFocusFallbackRef` ของ dialog รายละเอียดอยู่แล้ว จึงใช้ `anchorRef` ของ hook แทน `directoryRef` ทั้ง component (element เดิม ชนิด `RefObject<HTMLDivElement | null>` เดิม) ไม่เพิ่ม ref ที่สองหรือ callback ref และส่ง `onPageChange: handlePageChange` เพื่อคง `startTransition` ของ provider
- `ResultStep`: anchor คือการ์ด “รายการที่นำเข้าไม่สำเร็จ” ไม่ใช่การ์ดสรุป และ hook ทำงานเสมอแม้ไม่มีการ์ดนี้
- Routine: hook อยู่ใน `RoutineOccurrencePanel` และ `RoutineTaskSettings` ซึ่งถือหัวข้อ ตัวกรอง และรายการ ส่วน `RoutineOccurrenceList` / `RoutineTaskList` ไม่ถูกแก้ เพราะเรียก `onPageChange(data.pagination.page ± 1)` อยู่แล้วและไม่มีการ clamp
- Impeccable: เป็นงาน refine ที่เพิ่มเพียง scroll margin จากค่าคงที่เดิม ไม่เปลี่ยนรูปลักษณ์

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `f33b28352fd24dcab1da0ac283e4df0004bbd98d`

`fix(it): scroll to list top on pagination`

- `modules/it/presentation/dashboard/ITTicketSelfService.tsx` — anchor คือ `<section aria-labelledby="it-ticket-list-heading">`; `currentPage: page`, `totalPages: list?.pagination.totalPages ?? 1`; hook อยู่ด้านบนของ component และ `setPage(1)` หลังสร้างคำขอคงเดิม
- `modules/it/presentation/dashboard/email-request/EmailRequestHistory.tsx` — anchor คือ `Card` ภายนอก; hook อยู่ก่อน `return null` เมื่อไม่มี `user`
- `modules/it/presentation/liff/LiffITApp.tsx` (`LiffITTicketList`) — anchor คือ `<section aria-labelledby="liff-it-ticket-list-heading">` ใช้ offset LIFF; hook อยู่ก่อน early return ของฟอร์มสร้างคำขอ
- Tests: `ITTicketSelfService.pagination.test.tsx` (ใหม่), ขยาย `EmailRequestHistory.test.tsx` และ `LiffITApp.test.tsx` (stub `scrollIntoView` / `matchMedia` ทั้งไฟล์ เพราะ test เดิม “pages through the existing requester list pagination” กดปุ่มถัดไป)

### Commit 2: `3b6b02ea7f477bbae2450a006bedfe126592aff2`

`fix(audit): scroll to list top on pagination`

- `modules/audit/presentation/dashboard/AuditLogViewer.tsx` — hook อยู่ก่อน early return ของ skeleton และ error; anchor คือ `Card` ที่ใช้ `cn(DASHBOARD_SCROLL_ANCHOR_CLASS, className ?? "rounded-xl border-border-subtle shadow-none")`
- Tests: ขยาย `AuditLogsSection.test.tsx` (ผ่าน provider จริงและ SWR fetcher)

### Commit 3: `6d9f6afb5415eba5f212ecdd128b0632342ea465`

`fix(employee): scroll to list top on pagination`

- `modules/employee/presentation/dashboard/EmployeeList.tsx` — ดูหัวข้อการตัดสินใจ; hook อยู่ก่อน `return null` เมื่อ `!canReadEmployees`
- `modules/employee/presentation/import/PreviewStep.tsx` — anchor คือ `Card` ของขั้นตอน; ปุ่มยังถูกปิดระหว่าง `isLoading`
- `modules/employee/presentation/import/ResultStep.tsx` — anchor คือการ์ดแถวที่ไม่สำเร็จ
- Tests: `PreviewStep.test.tsx` (ใหม่), ขยาย `EmployeeList.details.test.tsx` และ `ResultStep.test.tsx`; `ResultStep.test.tsx` และ `useImportCSV.test.tsx` stub ทั้งไฟล์ เพราะ test เดิมกดปุ่ม “หน้าถัดไป” (ก่อน stub jsdom log `TypeError` 7 ครั้งแม้ test ผ่าน)

### Commit 4: `89c3d09ec5f1653ac3ad6c795de4f67d6de4122c`

`fix(routine): scroll to list top on pagination`

- `modules/routine/presentation/dashboard/RoutineSection.tsx` — hook ใน `RoutineOccurrencePanel` (`currentPage: page`, `totalPages: data?.pagination.pages ?? 1`) และ `RoutineTaskSettings` (`currentPage: taskPage`, `totalPages: tasks?.pagination.pages ?? 1` จาก SWR ของรายการแม่แบบงานใน component เดียวกัน) anchor คือ root `<div>` ของแต่ละ panel
- Tests: ขยาย `RoutineSection.test.tsx` — stub ทั้งไฟล์ และ fixture ของ SWR mock ใน `beforeEach` คืนข้อมูล 3 หน้าสำหรับ key ของ occurrences และ tasks (เดิมคืน `data: undefined` ขณะที่ list stub ยังมีปุ่มหน้าถัดไป ซึ่ง hook clamp เป็นหน้าเดียวอย่างถูกต้อง ทำให้ test เดิม 5 ตัวล้ม) ไม่ได้แก้ assertion เดิม

### Commit 5: commit ที่มีบันทึกฉบับนี้

`docs: complete pagination scroll rollout record`

- `docs/engineering/pagination-scroll.md` — ตารางสถานะ 9 แถวเป็น “เสร็จแล้ว (PR นี้)” พร้อมหมายเหตุ, แถวของ PR #40 เปลี่ยนจาก “PR นี้” เป็น “PR #40”, เพิ่มหัวข้อ “เมื่อเพิ่มรายการแบ่งหน้าใหม่” และลิงก์บันทึกนี้ในย่อหน้าแรก
- `docs/verification/pagination-scroll-remaining.md` (บันทึกนี้)

## Tests ที่เพิ่ม

| รายการ | ไฟล์ | กดแล้วเลื่อน anchor | เปลี่ยนหน้าโดยไม่ได้กด ไม่เลื่อน |
| --- | --- | --- | --- |
| IT: คำขอของฉัน | `ITTicketSelfService.pagination.test.tsx` | กดถัดไป → โหลดหน้า 2 และเลื่อน region “รายการคำขอ” | สร้างคำขอที่หน้า 2 → กลับหน้า 1 โดยไม่เลื่อน |
| IT: ประวัติคำร้องพนักงานใหม่ | `EmailRequestHistory.test.tsx` | กดถัดไป → `setCurrentPage(2)` และเลื่อน `Card` | rerender ด้วย `currentPage` ใหม่จาก context |
| IT LIFF | `LiffITApp.test.tsx` | กดถัดไป → `fetchTickets(2)` และเลื่อน region “รายการคำขอ” | สร้างคำขอที่หน้า 2 → กลับหน้า 1 โดยไม่เลื่อน |
| Audit log | `AuditLogsSection.test.tsx` | กดถัดไปและเลขหน้า 3 → โหลดหน้าและเลื่อน `Card` | พิมพ์ค้นหา → กลับหน้า 1 โดยไม่เลื่อน |
| รายชื่อพนักงาน | `EmployeeList.details.test.tsx` | กดถัดไปและเลขหน้า 3 → `handlePageChange` และเลื่อน region | ค้นหาแล้วรีเซ็ตเป็นหน้า 1 (rerender ด้วยค่าจาก provider); และหลังเปลี่ยนหน้า focus fallback ของ dialog รายละเอียดยังกลับไปที่ region |
| นำเข้า: ตรวจสอบข้อมูล | `PreviewStep.test.tsx` | กดถัดไป/ก่อนหน้า → เลื่อน `Card` ของขั้นตอน | rerender ด้วยข้อมูลใหม่ขณะ `isLoading` (ปุ่มถูกปิด) |
| นำเข้า: แถวที่ไม่สำเร็จ | `ResultStep.test.tsx` | กดถัดไป → เลื่อนการ์ดแถวที่ไม่สำเร็จ ไม่ใช่การ์ดสรุป | rerender จากผลที่ไม่มีแถวผิดพลาดเป็นผลที่มี |
| Routine: ติดตามรายการตามกำหนด | `RoutineSection.test.tsx` | ปุ่มของ list → หน้า 2 และเลื่อน panel | เปลี่ยนตัวกรองหน่วยงาน และ `reconcilePage` จากผลตอบกลับ |
| Routine: แม่แบบงาน | `RoutineSection.test.tsx` | ปุ่มของ list → เลื่อน panel | เปลี่ยนตัวกรองหมวดหมู่ → กลับหน้า 1 |

ทุก test stub `scrollIntoView` / `matchMedia` และคืนค่าหลัง test, หา anchor ด้วย role, label, หัวข้อ หรือ `data-slot="card"` ของ `Card` ไม่ใช้ selector ของ class Tailwind

### ตรวจว่า test จับข้อบกพร่องได้

ใส่ไฟล์ component เวอร์ชัน `main` ชั่วคราวแล้วรัน test จากนั้นคืนโค้ดใหม่:

- IT (`ITTicketSelfService.tsx`, `LiffITApp.tsx`): 2 test การกดปุ่มล้ม 29 ตัวผ่าน — ในรอบแรก test เดิมของ `LiffITApp.test.tsx` ล้มตามไปด้วย เพราะ test ใหม่ที่ล้มกลางทางทิ้งค่า `mockResolvedValueOnce` ไว้ในคิว (`vi.clearAllMocks()` ไม่ล้างคิวนี้) จึงเปลี่ยน test ใหม่ให้ใช้ `mockImplementation` ตามเลขหน้า / `mockResolvedValue` ซึ่ง `beforeEach` เขียนทับ แล้วตรวจซ้ำได้ผลข้างต้น
- Audit (`AuditLogViewer.tsx`): 1 test ล้ม 2 ตัวผ่าน
- Employee (`EmployeeList.tsx`, `PreviewStep.tsx`, `ResultStep.tsx`): 3 test การกดปุ่มล้ม 25 ตัวผ่าน (test focus fallback ผ่านทั้งสองแบบ เพราะพฤติกรรมนั้นไม่เปลี่ยน)
- Routine (`RoutineSection.tsx`): 2 test การกดปุ่มล้ม 36 ตัวผ่าน
- คืนโค้ดใหม่แล้ว test ทั้งหมดผ่าน

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- __tests__/hooks/usePaginationScrollAnchor.test.tsx modules/it/presentation modules/audit/presentation modules/employee/presentation modules/routine/presentation` | 60 files, 582 tests ผ่าน และไม่มี `TypeError` ถูก log |
| `npm run lint:strict` | ผ่าน (exit 0) |
| `npm run architecture:check` | ผ่าน (1575 files) |
| `npm run typecheck` | ไม่มี error ในโค้ดของ repository; error เดียวอยู่ใน `.next/types/validator.ts` (build artifact เก่าในเครื่องที่อ้าง route ที่ถูกลบไปใน #37 และ `.next` ถูก gitignore) เหมือน PR #39 และ #40 |
| `git diff main -- hooks/usePaginationScrollAnchor.ts lib/ui/scroll-anchor.ts components/Pagination.tsx` | ว่าง |
| `git grep -n "Math.max(1, .*- 1)\|Math.min(.*+ 1)" -- modules/it/presentation modules/audit/presentation modules/employee/presentation modules/routine/presentation` | เหลือเพียง `modules/it/presentation/dashboard/analytics-view.ts:125` ซึ่งเป็นการตัดความยาวข้อความ ไม่ใช่การแบ่งหน้า |
| ตรวจ `git diff` หาอักขระเสียก่อนแต่ละ commit | ไม่พบ |

## GitHub CI

Run: [48519125768](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48519125768) · SHA ที่ทดสอบ: `af0235a05da6e14c403f592e6ca1f9334d641b8d` (commit 5 ก่อนเพิ่มผล CI ในบันทึกนี้)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 493 files, 5840 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-48519125768-1` และ `-probe`) |
| Production Build | success |

commit ที่เพิ่มผล CI นี้เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ CI ของ HEAD ใหม่ต้องตรวจซ้ำบน PR

## การตรวจด้วยมือ (manual verification)

**ยังไม่ได้รัน** — งานนี้ไม่ได้เปิด browser ทดสอบจริง จึงยังไม่มีผลที่สังเกตเห็นจริงสำหรับรายการต่อไปนี้ ซึ่งผู้ตรวจควรทดสอบก่อนอนุมัติ:

- Dashboard (desktop และ mobile) ทุกรายการ: เลื่อนลงถึงแถบเปลี่ยนหน้า กดถัดไป / ก่อนหน้า (และเลขหน้าเมื่อมี) → เห็นด้านบนของ section พร้อมช่องว่างเท่า padding ของ `<main>`
- ไม่มีการกระโดดบังคับเมื่อ: ค้นหา/กรอง, สร้างคำขอ IT (ทั้ง Dashboard และ LIFF), Routine clamp หน้าตามผลตอบกลับ, Back/Forward
- รายชื่อพนักงาน: เปลี่ยนหน้าแล้วเปิดและปิด dialog รายละเอียด focus กลับเหมือนเดิม
- นำเข้าพนักงาน: เปลี่ยนหน้าในขั้นตรวจสอบ แล้วนำเข้าไฟล์ที่มีแถวไม่สำเร็จและเปลี่ยนหน้าในรายการผิดพลาด
- LIFF IT: หัวข้อรายการไม่ถูก `LiffHeader` บัง
- เปิด reduced motion ของระบบปฏิบัติการ → เลื่อนทันที
