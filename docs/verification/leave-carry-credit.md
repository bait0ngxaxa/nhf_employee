# NHF Employee — Leave legacy carry credit

Base: `main` @ `bbcf5bc1`
Branch: `feat/leave-carry-credit` · Draft PR: [#36](https://github.com/bait0ngxaxa/nhf_employee/pull/36)
วันที่ตรวจ: 7 ธันวาคม 2026
ขอบเขต: ยอดลาสะสมเดิมรายบุคคล (`leave.carry_credit.manage`) ตาม [ADR 0004](../adr/0004-leave-legacy-carry-credit.md) และ [สเปก](../features/leave-carry-credit.md); ไม่มีการ merge หรือ deploy

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `b654267dd33bdd0d6cfeaf71edd74f3ab1670688`

`feat(leave): add carry credit capability, schema and audit actions`

- Capability `leave.carry_credit.manage` ใน registry (leave, `ALL`, `DASHBOARD`), administration catalog (`CENTRAL_ONLY`), presentation ภาษาไทย, `LEAVE_CAPABILITIES` (default scopes ว่าง), residual rule และ `canManageCarryCredits`
- Prisma model `LeaveCarryCredit`, back-relation ใน `Employee`, migration `20261207090000_leave_carry_credit` (ตาราง, unique `(employeeId, leaveType)`, FK, CHECK `halfDays > 0`, leave type และเลขที่อ้างอิงไม่ว่าง) และ audit actions สองค่าต่อท้าย enum เดิม
- Audit details types, allowlisted read projection, label และข้อความแสดงผลภาษาไทย
- ADR 0004 และคำศัพท์ **ยอดลาสะสมเดิม** ใน `CONTEXT.md`
- ปรับ test/fixture ที่นับ registry, catalog และ presentation capabilities (นับ 47 → 48, `CENTRAL_ONLY` 20 → 21) โดยไม่ลด assertion

### Commit 2: `32d92bb691d78593dd35a9c3bcd3008e0f59f539`

`feat(leave): resolve legacy carry credits and add grant/update commands`

- Pure resolver `modules/leave/domain/carry-credit.ts` และการเชื่อมเข้า `ensureLeaveQuotaForYear`, `reconcileLeaveQuotaForward`, projection และรายงาน
- Commands `modules/leave/application/carry-credit/{grant,update,queries,shared}.ts`, schema `modules/leave/schemas/carry-credit.ts`, HTTP adapter `modules/leave/server/carry-credit-api.ts`
- Routes `app/api/leave/carry-credits/route.ts` (GET/POST/PATCH) และ `app/api/leave/carry-credits/preview/route.ts`
- `LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES` (16 KiB) และ rate-limit scope `leave-carry-credit`
- Unit, application, route และ MySQL integration tests

### Commit 3: `a802e20dd32b008fffc8c29b10b8547ab995ec1a`

`feat(leave): add carry credit dashboard, quota line and report sheet`

- แท็บ **ยอดลาสะสมเดิม**, dialog เพิ่ม/แก้ไข, hooks และ client API
- `carryCreditDays` ใน projection, การ์ดโควต้า Dashboard และ LIFF
- ชีต **ยอดลาสะสมเดิม** ในรายงาน และสเปก `docs/features/leave-carry-credit.md`

### Commit 4: commit ที่มีบันทึกฉบับนี้

`docs(leave): record carry credit release step and verification` — ขั้นตอน release ใน `production-deployment.md`, ลิงก์ใน `docs/README.md` และบันทึกนี้

## การตัดสินใจเชิงพฤติกรรม

- **ที่เก็บ:** ตารางแยก หนึ่งรายการต่อพนักงานต่อประเภทการลา ผูกปีการลาปัจจุบันที่ server คำนวณ (Asia/Bangkok)
- **สูตร:** ยอดยกมา(N) = ยอดยกมาจากปีก่อน + ยอดลาสะสมเดิมในช่วง `(ปีแถวก่อนหน้า, N]` ทุกเส้นทางเรียก `resolveOpeningCarryBalanceHalfDays` เดียวกันและโหลดคอลัมน์ `leaveType, year, halfDays` ชุดเดียวกัน รายงานโหลด credit ของพนักงานทั้งหมดในคำค้นเดียวแล้วจัดกลุ่มด้วย `Map`
- **Concurrency (แก้ไขตาม review ในหัวข้อด้านล่าง):** mutation ของ Leave ทั้งหมดอยู่ใน `runSerializableTransaction` ภายใต้ InnoDB SERIALIZABLE คำสั่ง `SELECT` ธรรมดาในธุรกรรมถูกแปลงเป็น `SELECT ... FOR SHARE` อยู่แล้ว (MySQL Reference Manual, “Transaction Isolation Levels”) จึงไม่มี snapshot race; `FOR SHARE` ที่เขียนชัดเจนใน `loadLeaveCarryCreditsForShare` คงไว้เป็น defense-in-depth ความเสี่ยงจริงคือลำดับการล็อก ซึ่งแก้โดยเขียน credit ก่อนแตะแถวโควต้า deadlock ที่ InnoDB ยังตรวจพบ retry ผ่าน `runSerializableTransaction` เดิม
- **ลำดับ mutation:** CSRF → pre-auth rate limit → session → authenticated rate limit → bounded body → zod → ตรวจสิทธิ์ `ALL` ภายในธุรกรรม → ล็อกพนักงานเป้าหมาย → business rules → persist + ensure + reconcile + audit ในธุรกรรมเดียว → response
- **Idempotency:** เพิ่มซ้ำได้ 409 แบบกำหนดได้ (pre-check ใต้ล็อก + map `P2002`); แก้ไขด้วยค่าเดิมเป็น no-op ไม่มี audit
- **เพิ่มให้ตนเอง:** อนุญาต ใช้ detective controls (`isSelfGrant`, เลขที่อ้างอิงบังคับ, ป้ายในตาราง/รายงาน, คำเตือนใน UI, `isSelfCorrection` ใน audit การแก้ไข) ช่องทางตรวจทานคือแท็บยอดลาสะสมเดิมของผู้มีสิทธิ์ ไม่ใช่รายงาน (รายงานจำกัดตามทีม/ประวัติการอนุมัติของผู้ส่งออก)
- **Audit (แก้ไขตาม review ในหัวข้อด้านล่าง):** บันทึกการใช้งานเก็บเฉพาะข้อเท็จจริงที่ไม่ใช่ข้อความอิสระ (อายุ 90 วัน) ประวัติถาวรพร้อมเหตุผลอยู่ใน `leave_carry_credit_revisions` ซึ่งเห็นได้เฉพาะผู้มี `leave.carry_credit.manage` read projection ใช้ allowlist และ fail closed; ผู้บันทึกเก็บใน `createdById` ด้วยเพราะ audit มี retention 90 วัน
- **รายงาน:** เพิ่มชีตเฉพาะเมื่อมีรายการ เพื่อไม่เปลี่ยนโครงสร้าง workbook เดิมของรายงานที่ไม่มีข้อมูลนี้

## Invariants ที่รักษาไว้

- นโยบายยกยอดเดิม: ลากิจ/ลาพักร้อนยกยอดแบบมีเครื่องหมายไม่มีเพดาน ลาป่วยไม่ยกยอดและไม่รับยอดลาสะสมเดิม
- `totalHalfDays` ยังเป็นสิทธิประจำปีตามนโยบาย; กฎคำขอเกินโควต้ากรณีพิเศษ การอนุมัติ การยกเลิก และการแจ้งไม่ได้ใช้วันลาไม่เปลี่ยน
- `usedHalfDays` ไม่ถูกแก้โดยการเพิ่ม/แก้ไขยอด
- ADMIN ไม่มีสิทธิ์โดยปริยาย (`NO_APPLICABLE_GRANT`) และ LIFF ถูกปฏิเสธ (`CHANNEL_NOT_SUPPORTED`)
- ไม่มีการลบ และรายการของปีที่ผ่านมาอ่านอย่างเดียว

## Verification ที่รันจริงในเครื่อง

| คำสั่ง | ผล |
| --- | --- |
| `npx prisma validate`, `npx prisma generate` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1,539 ไฟล์) |
| `npx eslint --max-warnings=0` กับไฟล์/โมดูลที่เปลี่ยน | ผ่าน |
| `npx vitest run` ชุดที่กระทบ: `modules/leave`, `modules/audit`, `modules/authorization`, `modules/line`, `__tests__/api/leave-*`, `line-*`, `audit-log-route-privacy`, `authorization-administration-effective-access`, `phase-11c2c2-*`, `__tests__/constants`, `__tests__/auth`, `__tests__/lib`, `LiffHome`, `DashboardProvider`, `dashboard-leave-page` | 174 ไฟล์ / 1,876 tests ผ่าน |
| `npm run test:integration:mysql` | **ไม่ได้รันในเครื่อง**: เครื่องนี้ไม่มี Docker; ยืนยันผ่าน CI job Full MySQL Integration แทน |

## CI

| Run | SHA | Code Quality | Unit Tests | Full MySQL Integration | Production Build |
| --- | --- | --- | --- | --- | --- |
| [47784890420](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47784890420) | `32d92bb6` (commit 2) | success | success (479 ไฟล์) | success (27 ไฟล์ รวม `leave-carry-credit.integration.test.ts` 4 tests; cleanup verified) | success |
| [47787971482](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47787971482) | `a802e20d` (commit 3) | success | success | success | success |
| [47788313167](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47788313167) | `5493ee17` (commit 4) | success | success (480 ไฟล์ / 5,707 tests) | success (27 ไฟล์ / 245 tests รวม carry credit 4 tests; disposable cleanup verified) | success |

Commit ที่อัปเดตตารางนี้เป็นเอกสารอย่างเดียว ผล CI ของ commit นั้นตรวจใน PR checks ของ HEAD ล่าสุด

## Review fixes (8 ธันวาคม 2026)

แก้ตาม review ของ PR #36 บน branch เดิม กฎธุรกิจทั้งหมดคงเดิม (หนึ่งรายการต่อพนักงานต่อประเภท, ปีปัจจุบันเท่านั้น, PERSONAL/VACATION, ทีละครึ่งวัน, เลขที่อ้างอิงบังคับ, เพิ่มให้ตนเองได้พร้อม `isSelfGrant`, ไม่มีการลบ, ปีที่ผ่านมาอ่านอย่างเดียว, สูตรและ resolver `resolveOpeningCarryBalanceHalfDays` เดียว)

### Commit R1: `28f1076b`

`fix(leave): minimize carry credit audit details and add revision history`

- `modules/leave/domain/audit.ts`: audit details ของ `LEAVE_CARRY_CREDIT_GRANT`/`UPDATE` ไม่มีข้อความอิสระ (type ห้าม `reason`/`correctionReason`) เพิ่ม `changedFields` และ `hasCorrectionReason: true` สำหรับการแก้ไข
- `grant.ts`, `update.ts`, `shared.ts` (`appendLeaveCarryCreditRevision`): เขียน revision หนึ่งแถวในธุรกรรมเดียวกันเมื่อเพิ่ม (`correctionReason = null`) และเมื่อแก้ไขจริง; การแก้ไขด้วยค่าเดิมไม่เขียน
- `modules/audit/application/details-projection.ts`: allowlist ตัด `reason`/`correctionReason` แม้มีในแถวเดิม แปลง `correctionReason` เดิมเป็น `hasCorrectionReason` และ fail closed; `display.ts` แสดงเฉพาะเครื่องหมายช่องที่แก้
- Prisma model `LeaveCarryCreditRevision` + migration `20261208090000_leave_carry_credit_revisions` (FK `RESTRICT`, index `(carryCreditId, createdAt)`, CHECK `halfDays > 0`); migration เดิม `20261207090000_leave_carry_credit` ไม่ถูกแก้
- `queries.ts`: overview แนบ revision ต่อรายการ เรียงเก่า→ใหม่ ชื่อผู้บันทึกและผู้แก้ไขมาจาก user query เดียว (ไม่มี N+1); dialog แก้ไขแสดงประวัติแบบอ่านอย่างเดียว
- Tests: projection ของแถวที่มี `reason`/`correctionReason`, display, revision writes (เพิ่ม/แก้ไข/no-op), รูปแบบ overview, component test ของประวัติ และ MySQL integration (เพิ่ม + แก้ไขสองครั้ง = สาม revision ตามลำดับ แถว credit ตรงกับ revision ล่าสุด audit ไม่มีข้อความเหตุผล)

### Commit R2: `6c336e25`

`fix(leave): order carry credit writes to avoid quota/credit lock cycle`

- การเพิ่ม: ล็อกพนักงาน → insert credit + revision → อ่านแถวโควต้าแบบไม่เขียนเพื่อคำนวณสิทธิรวมก่อน (`projectEffectiveEntitlementDaysInTransaction` ใช้ `projectLeaveQuotas`) → `ensureLeaveQuotaForYear` + `reconcileLeaveQuotaForward`; ค่าหลังบันทึกมาจากแถวที่ ensure แล้ว การอ่านค่าก่อนทำหลัง insert เพราะภายใต้ SERIALIZABLE การอ่านแถวโควต้าก่อน insert ก็ได้ S lock ซึ่งยังเกิด cycle กับการอนุมัติได้ และ insert ไม่เปลี่ยนแถวโควต้า ค่าที่ได้จึงเท่ากัน
- การแก้ไข: แก้แถว credit + revision ก่อนแตะแถวโควต้า; no-op อ่าน projection อย่างเดียว ไม่ upsert โควต้า ไม่มี revision หรือ audit
- Tests: ลำดับการเรียก (credit ก่อนโควต้า), no-op ไม่เขียน `leaveQuota`, และ MySQL integration ที่ให้การเพิ่มกับการอนุมัติของพนักงานคนเดียวกันแข่งกัน 5 รอบ ทุกรอบต้องไม่มีความล้มเหลว และยอดยกมาสุดท้ายรวม credit

### Commit R3: commit ที่มีบันทึกส่วนนี้

`docs(leave): correct carry credit concurrency rationale and review surface` — ADR 0004, สเปก, ขั้นตอน release และบันทึกนี้ รวมถึงแก้ comment ของ `loadLeaveCarryCreditsForShare`

### Verification ที่รันจริงในเครื่อง

| คำสั่ง | ผล |
| --- | --- |
| `npx prisma validate`, `npx prisma generate` | ผ่าน |
| `npx prisma migrate diff --from-schema-datamodel <schema ก่อนแก้> --to-schema-datamodel prisma/schema.prisma --script` | ใช้สร้าง SQL ของ migration ใหม่ แล้วเพิ่ม CHECK ด้วยมือ |
| `npm run typecheck` | ผ่าน |
| `npm run lint:strict` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1,540 ไฟล์) |
| `npm run test -- modules/leave/application/carry-credit modules/leave/server/carry-credit-api.test.ts modules/audit modules/leave/presentation/dashboard modules/leave/infrastructure/reports modules/leave/application/authorization.test.ts modules/authorization modules/leave/domain` (หลัง R1) | 74 ไฟล์ / 721 tests ผ่าน |
| `npm run test -- modules/leave/application modules/leave/domain modules/leave/server modules/audit` (หลัง R2) | 42 ไฟล์ / 459 tests ผ่าน |
| `npm run test:integration:mysql` | **ไม่ได้รันในเครื่อง**: ไม่มี Docker; ยืนยันผ่าน CI job Full MySQL Integration |

### CI ของ review fixes

| Run | SHA | Code Quality | Unit Tests | Full MySQL Integration | Production Build |
| --- | --- | --- | --- | --- | --- |
| [47970494449](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/47970494449) | `b8b83db6` (R3 รวม R1–R2) | success | success (481 ไฟล์ / 5,718 tests) | success (27 ไฟล์ / 247 tests รวม `leave-carry-credit.integration.test.ts` 6 tests; disposable cleanup verified) | success |

Commit ที่อัปเดตตารางนี้เป็นเอกสารอย่างเดียว ผล CI ของ commit นั้นตรวจใน PR checks ของ HEAD ล่าสุด

## ยกเลิกเลขที่อ้างอิง (10 ธันวาคม 2026)

Branch: `refactor/leave-carry-credit-drop-reference-no` · Draft PR: [#38](https://github.com/bait0ngxaxa/nhf_employee/pull/38) · base `main` ที่ `2bbc03b3` (หลัง merge #36 และ #37)

การตัดสินใจของเจ้าของระบบตาม [ADR 0004](../adr/0004-leave-legacy-carry-credit.md) ส่วนแก้ไขเพิ่มเติม 2026-12-10: การเพิ่มและแก้ไขยอดลาสะสมเดิมบังคับเฉพาะเหตุผล กฎอื่นคงเดิมทั้งหมด

### Commits

- `8a52720a` `refactor(leave): drop carry credit reference number (migration + domain + API + audit)`
  - migration ใหม่ `20261210090000_leave_carry_credit_drop_reference_no`: ต่อท้ายเลขที่อ้างอิงที่ไม่ว่างเข้า `reason` ของ `leave_carry_credits` และ `leave_carry_credit_revisions` (`CHAR(10 USING utf8mb4)` + `(เลขที่อ้างอิงเดิม: …)`) → `DROP CHECK leave_carry_credits_values_valid` → เพิ่ม CHECK `halfDays > 0 AND leaveType IN ('PERSONAL','VACATION')` → ลบคอลัมน์ทั้งสองตาราง; migration เดิมไม่ถูกแก้
  - `prisma/schema.prisma`, `modules/leave/schemas/carry-credit.ts` (ลบ field, limit, message; `.strict()` คงเดิมจึงปฏิเสธ `referenceNo` ด้วย 400), `application/carry-credit/{grant,update,shared,queries}.ts` (`changedFields` = `days` | `reason`), `domain/audit.ts`, `audit/application/details-projection.ts` (ไม่แสดง `referenceNo` ที่ค้างในแถวเก่า และกรอง `changedFields` ให้เหลือค่าที่รู้จัก), `audit/presentation/dashboard/display.ts`, `effective-access.ts` (ต้องระบุเหตุผลทุกครั้ง), comment ของ `LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES` (ขนาด 16 KiB คงเดิม)
  - tests: application, API (POST/PATCH ที่ยังส่ง `referenceNo` ได้ 400), projection ของแถว audit เก่าที่มี `referenceNo` และ `changedFields: ["referenceNo","reason"]` → ได้ `["reason"]`, display, request limits, integration เดิม และ integration ใหม่ `leave-carry-credit-drop-reference-no.integration.test.ts`
- `7d964118` `refactor(leave): remove carry credit reference number from UI and reports` — ชีต **ยอดลาสะสมเดิม** ไม่มีคอลัมน์เลขที่อ้างอิง, dialog/form model/ตาราง/ประวัติการแก้ไขไม่มีช่องนี้, ช่องเหตุผลมีคำแนะนำ “อธิบายที่มาของยอด เช่น ตรวจสอบกับ HR แล้ว หรือเลขที่เอกสาร (ถ้ามี)” และคงคำเตือนเพิ่มให้ตนเอง
- commit ที่มีบันทึกส่วนนี้ `docs(leave): record removal of the carry credit reference number` — ADR 0004, สเปก, ขั้นตอน release ใน `production-deployment.md` และบันทึกนี้ (`docs/engineering/UX_DISTILLATION.md` ไม่ได้กล่าวถึงฟีเจอร์นี้จึงไม่แก้)

### Migration กับข้อมูลเดิม

- ฐานข้อมูลว่าง: runner ของ CI apply ทุก migration แล้ว test ยืนยันว่าไม่มีคอลัมน์ในทั้งสองตาราง และ CHECK ใหม่ไม่อ้างถึงคอลัมน์ที่ลบ
- ฐานข้อมูลที่มีแถว: test สร้างตารางสำเนารูปแบบก่อน migration (รวม CHECK เดิม) ใส่แถวภาษาไทย รันคำสั่งทุกคำสั่งของ migration โดยเปลี่ยนชื่อตาราง แล้วยืนยันข้อความ `reason` ที่ต่อท้าย แถว revision ที่เลขว่างไม่ถูกแก้ และ CHECK ใหม่ยังปฏิเสธ `halfDays = 0` และ `SICK`

### Verification ที่รันจริงในเครื่อง

| คำสั่ง | ผล |
| --- | --- |
| `npx prisma validate`, `npx prisma generate` | ผ่าน |
| `npm run test -- modules/leave/application/carry-credit modules/leave/server/carry-credit-api.test.ts modules/leave/presentation/dashboard/LeaveCarryCreditManagement.test.tsx modules/audit/application/details-projection.test.ts modules/audit/presentation/dashboard/display.test.ts modules/leave/infrastructure/reports __tests__/lib/request-limits.test.ts` | 11 ไฟล์ / 124 tests ผ่าน (หลังแก้ test ตารางหนึ่งจุด) |
| `npm run test -- __tests__/api/authorization-administration-effective-access.test.ts modules/authorization/application/production-readiness.test.ts modules/authorization/presentation/dashboard/permission-presentation.test.ts modules/leave/application` | 22 ไฟล์ / 305 tests ผ่าน |
| `npm run architecture:check` | ผ่าน (1,565 ไฟล์) |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ไม่มี error ในซอร์ส; error เดียวมาจาก `.next/types/validator.ts` เก่าในเครื่อง (git-ignored) ที่ยังอ้าง route `app/api/leave/export` ซึ่งถูกลบใน #37 |
| `npm run test:integration:mysql` | **ไม่ได้รันในเครื่อง**: ไม่มี Docker; ยืนยันผ่าน CI job Full MySQL Integration |

### CI

| Run | SHA | Code Quality | Unit Tests | Full MySQL Integration | Production Build |
| --- | --- | --- | --- | --- | --- |
| [48497361538](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48497361538) | `7d964118` (commit โค้ดทั้งสอง) | success | success (485 ไฟล์ / 5,788 tests) | success (29 ไฟล์ / 256 tests รวม migration test 2 tests; disposable cleanup verified) | success |

Commit ที่เพิ่มบันทึกนี้เป็นเอกสารอย่างเดียว ผล CI ของ commit นั้นตรวจใน PR checks ของ HEAD ล่าสุด

### ข้อจำกัด

- ไม่ได้เปิดแอปจริงตรวจ UI; ยืนยันด้วย component tests
- เหตุผลเดิมที่ยาวใกล้ 1,000 ตัวอักษรอาจยาวเกินขีดจำกัดหลังต่อท้าย การแก้ไขรายการนั้นต้องย่อเหตุผลก่อน
- คำขอที่ยังส่งช่องที่ยกเลิก (หน้าเว็บที่เปิดค้างจากรุ่นก่อน) ได้ข้อความ unrecognized key ของ zod ตามพฤติกรรมเดิมของช่องที่ไม่รู้จัก

## ข้อจำกัดและสิ่งที่ไม่ได้ทดสอบ

- ไม่ได้ตรวจ UI ด้วยการเปิดแอปจริง เพราะต้องใช้ฐานข้อมูลและ session; ยืนยันด้วย component tests (การมองเห็นตามสิทธิ์, validation, คำเตือนเพิ่มให้ตนเอง, สถานะ preview, การกันรายการซ้ำ, parity Dashboard/LIFF) ควรทำ UAT บน staging ก่อนใช้งานจริง
- Integration tests ของ concurrency ใช้ `Promise.allSettled` จึงยืนยัน invariant หลังทั้งสองธุรกรรมจบ ไม่ได้บังคับลำดับ interleaving ทุกแบบ
- CI success เป็นหลักฐานทางเทคนิค ไม่ใช่การอนุมัติทาง engineering, UAT หรือการอนุญาต deploy

## หนี้ทางเทคนิคที่รู้อยู่ (P1, ไม่แก้ในงานนี้)

- `calculateOpeningCarryBalanceHalfDays` ใช้ `totalHalfDays` ของปีเป้าหมายปิดยอดของปีก่อน
- `normalizeQuota` เขียนทับ `totalHalfDays` ของแถวปีเก่า
