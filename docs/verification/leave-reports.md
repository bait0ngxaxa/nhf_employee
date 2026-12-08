# Verification: รายงานการลา (Analytics dashboard + Excel ตามขอบเขต ASSIGNED / ALL)

บันทึกส่งมอบของงานตาม [ADR 0005](../adr/0005-leave-report-scopes.md) และ [สเปกรายงานการลา](../features/leave-reports.md) เป็นหลักฐานทางเทคนิค ณ เวลาที่เขียน ไม่ใช่การตรวจรับทางธุรกิจ (UAT) หรือการอนุมัติ deploy

- Repository: `bait0ngxaxa/nhf_employee`, base `main` (`c573a5e0`), task branch `feat/leave-report-analytics`

## Commits

| Commit | ขอบเขต |
| --- | --- |
| `e4aee807` | Phase 1 Authorization: `leave.report.read` / `leave.report.export`, catalog, Thai presentation, default `ASSIGNED`, effective access, presentation capabilities, การแสดงแท็บรีพอร์ต, ADR 0005, CONTEXT.md |
| `cbd282c0` | Phase 2 Domain + query + analytics route |
| `cc62e6ae` | Fix ค่าเฉลี่ยต่อคนที่เป็นเศษครึ่งวัน (พบจาก MySQL integration CI) |
| `a480a58c` | Phase 3 Dashboard UI |
| `f9d0a013` | Phase 4 Excel ใหม่, `GET /api/leave/reports/export`, ลบ route/scope/loader เดิม, เอกสาร |

หมายเหตุประวัติ commit: `cc62e6ae` ติดการย้ายไฟล์ (`git mv`) สองไฟล์ที่ stage ไว้สำหรับ phase 3 โดยไม่ได้ตั้งใจ ทำให้ commit นั้นเดี่ยว ๆ typecheck ไม่ผ่าน (CI run 47982075053 job Code Quality/Production Build) `a480a58c` แก้ import ครบแล้ว ไม่ได้ rewrite history เพราะนโยบายห้าม force-push

## การตัดสินใจที่สำคัญ

- Request data ของ `ASSIGNED` ใช้ `approverId` (ผู้อนุมัติตอนยื่น ไม่รวม exception approver) ส่วนยอดคงเหลือใช้ `managerId` + `ACTIVE` + `deletedAt = null`
- client ส่งเพียง `view`; server resolve capability แล้วปฏิเสธ 403 เมื่อ scope ไม่ครอบคลุม ไม่ downgrade
- แดชบอร์ดไม่โหลดข้อความอิสระ; Excel `ALL` แปลงข้อความเป็นเครื่องหมายใน `toLeaveExportRequest` ก่อนสร้างไฟล์
- ยอดคงเหลือใช้ resolver เดียวกับรายงานเดิมและ quota projection (`toLeaveReportQuotaHalfDays` ซึ่งย้ายไปอยู่ใน `report-entitlement.ts` ร่วมกับ `loadReportCarryCredits`)
- คำขอเกิน 3,000 รายการตอบ 400 พร้อมจำนวน ไม่ตัดข้อมูล
- ไม่มี migration, index หรือ caching layer

## Routes

- เพิ่ม `GET /api/leave/reports/analytics`, `GET /api/leave/reports/export`
- ลบ `GET /api/leave/export` (รวม `yearsOnly`), `LEAVE_REPORT_SCOPES`, loader `current-team` / `approver-history`, ตัวเลือกประเภทรีพอร์ตใน UI

## คำสั่งที่รันในเครื่อง (Windows, Node 24)

| คำสั่ง | ผล |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | ผ่าน (ไม่นับ type ที่ generate ไว้เก่าใน `.next/` ซึ่งอ้าง route ที่ลบแล้ว และไม่อยู่ใน repository) |
| `npm run lint:strict` | ผ่าน 0 warning |
| `npm run architecture:check` | ผ่าน (1,564 ไฟล์) |
| `npx vitest run modules/leave modules/authorization __tests__/auth __tests__/api __tests__/constants __tests__/context __tests__/dashboard-leave-page.test.tsx __tests__/components/LiffHome.test.tsx` | 188 ไฟล์ / 2,415 tests ผ่าน |
| `npm run test:integration:mysql` | ไม่ได้รัน: เครื่องนี้ไม่มี Docker ใช้ CI เป็นหลักฐาน |
| ตรวจภาพจริงด้วย fixture แยก (esbuild + Chrome headless, ข้อมูลจำลอง ไม่แตะ API/DB) | 1280px light/dark, 390px และ 320px ใน iframe: ไม่มี horizontal overflow; พบและแก้ตาราง `sr-only` ที่ดันความกว้าง, ป้ายเดือนซ้อน, ปฏิทินเวลาอัปเดต, การจัดแนวตาราง และปีที่เลือกต้องอยู่ในตัวเลือก |

## CI

| Run | SHA | Code Quality | Unit Tests | Full MySQL Integration | Production Build |
| --- | --- | --- | --- | --- | --- |
| [47980341313](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47980341313) (dispatch) | `cbd282c0` | success | success | **failure**: leave-report-analytics, `RangeError` จากค่าเฉลี่ยที่เป็นเศษครึ่งวัน (deterministic application defect) → แก้ใน `cc62e6ae` | success |
| [47982075053](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47982075053) (dispatch) | `cc62e6ae` | **failure** (typecheck: rename ที่ติดมาโดยไม่ตั้งใจ) | success | success | **failure** (สาเหตุเดียวกัน) |
| [47985426823](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47985426823) (pull_request) | `f9d0a013` | success | success: 485 files / 5,781 tests | success: 28 files / 254 tests, disposable DB identity verified, cleanup verified (รวม cleanup-after-failure probe) | success |

commit นี้เปลี่ยนเฉพาะเอกสาร ต้องตรวจ CI ของ HEAD ใหม่อีกครั้งตาม AGENTS.md

## ช่องว่างที่ทราบ

- ไม่ได้รัน MySQL integration ในเครื่อง (ไม่มี Docker)
- ไม่ได้ทดสอบ end-to-end กับ production build + login จริง และไม่ได้วัด query plan กับข้อมูลขนาด production (overlap filter ไม่มี index เฉพาะ; ใช้ `approverId` index ใน ASSIGNED และ row cap 3,000)
- เอกสารสถาปัตยกรรมเชิงประวัติใน `docs/architecture/` ยังกล่าวถึง `GET /api/leave/export` ตามเวลาที่เขียน ไม่ได้แก้ย้อนหลัง
- UAT และการมอบ grant `ALL` ใน production เป็นงานของเจ้าของระบบ

## Review fixes ของ PR #37

| Commit | ขอบเขต |
| --- | --- |
| `bc5da00a` | Fix 1: `applyLeaveReportRelationship` ใน projection ของผู้ใช้ Dashboard ทำให้ `assigned` = ASSIGNED และมีความสัมพันธ์ผู้อนุมัติ, `organization` = ALL; ตัวสลับมุมมองแสดงเมื่อใช้งานได้ทั้งสองแบบ; การตรวจสิทธิ์ฝั่ง server ไม่เปลี่ยน |
| `3809ced8` | Fix 2: ป้ายและหมายเหตุของค่าเฉลี่ยต่อคน (สูตรเดิม) ในหน้าจอ สเปก และ ADR 0005 |

- Fix 3 (ไม่อ่านข้อความอิสระสำหรับ Excel ทั้งองค์กร): **ข้าม** ในรอบนี้ เพราะต้องเขียนเงื่อนไข `where` ของ Prisma (มุมมอง แผนกผ่าน relation ประเภท สถานะ และช่วงทับซ้อน) ซ้ำเป็น SQL ดิบเพื่อคำนวณเครื่องหมาย ซึ่งเสี่ยงให้กลุ่มคำขอไม่ตรงกับแดชบอร์ด ข้อความยังไม่ออกจาก `toLeaveExportRequest` และไม่อยู่ในไฟล์ (มี unit test และ MySQL integration ยืนยัน)
- คำสั่งที่รัน: `npx vitest run modules/leave/presentation/dashboard modules/leave/application __tests__/auth __tests__/constants __tests__/context __tests__/dashboard-leave-page.test.tsx` (57 ไฟล์ / 571 tests ผ่าน หลัง Fix 1), `npx vitest run modules/leave/presentation/dashboard/reports` (21 tests ผ่าน หลัง Fix 2), `npm run lint:strict`, `npm run architecture:check`, `tsc --noEmit` ผ่าน; ตรวจภาพการ์ด KPI ที่ 320px และ desktop โหมดมืดไม่มี overflow
- `npm run test:integration:mysql` ไม่ได้รัน (ไม่มี Docker)
- CI: [47990942055](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47990942055) (pull_request) บน `2948c265`: Code Quality success, Unit Tests success (485 ไฟล์ / 5,786 tests), Full MySQL Integration success (28 ไฟล์ / 254 tests, cleanup verified), Production Build success
- commit ที่บันทึกผลนี้เปลี่ยนเฉพาะเอกสาร ต้องตรวจ CI ของ HEAD ใหม่อีกครั้ง
