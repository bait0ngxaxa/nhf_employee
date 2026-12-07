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
- **Concurrency:** `ensureLeaveQuotaForYear` และ `reconcileLeaveQuotaForward` อ่าน credit ด้วย `SELECT year, halfDays FROM leave_carry_credits WHERE employeeId = ? AND leaveType = ? FOR SHARE` (parameterized `$queryRaw`) การเพิ่มยอดที่แข่งกับการอนุมัติหรือการยื่นคำขอจึงเรียงลำดับกันที่ index `(employeeId, leaveType)` ไม่เพิ่มการล็อกแถวพนักงานในเส้นทางอนุมัติ จึงไม่มีลำดับล็อกใหม่กับล็อกผู้อนุมัติ/ผู้กระทำ deadlock ที่ InnoDB ตรวจพบ retry ผ่าน `runSerializableTransaction` เดิม
- **ลำดับ mutation:** CSRF → pre-auth rate limit → session → authenticated rate limit → bounded body → zod → ตรวจสิทธิ์ `ALL` ภายในธุรกรรม → ล็อกพนักงานเป้าหมาย → business rules → persist + ensure + reconcile + audit ในธุรกรรมเดียว → response
- **Idempotency:** เพิ่มซ้ำได้ 409 แบบกำหนดได้ (pre-check ใต้ล็อก + map `P2002`); แก้ไขด้วยค่าเดิมเป็น no-op ไม่มี audit
- **เพิ่มให้ตนเอง:** อนุญาต ใช้ detective controls (`isSelfGrant`, เลขที่อ้างอิงบังคับ, ป้ายในตาราง/รายงาน, คำเตือนใน UI, `isSelfCorrection` ใน audit การแก้ไข)
- **Audit:** เก็บจำนวนวัน เลขที่อ้างอิง เหตุผล สิทธิรวมก่อน/หลัง และเหตุผลการแก้ไข เพราะการแก้ไขเขียนทับตาราง read projection ใช้ allowlist และ fail closed; ผู้บันทึกเก็บใน `createdById` ด้วยเพราะ audit มี retention 90 วัน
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

## ข้อจำกัดและสิ่งที่ไม่ได้ทดสอบ

- ไม่ได้ตรวจ UI ด้วยการเปิดแอปจริง เพราะต้องใช้ฐานข้อมูลและ session; ยืนยันด้วย component tests (การมองเห็นตามสิทธิ์, validation, คำเตือนเพิ่มให้ตนเอง, สถานะ preview, การกันรายการซ้ำ, parity Dashboard/LIFF) ควรทำ UAT บน staging ก่อนใช้งานจริง
- Integration tests ของ concurrency ใช้ `Promise.allSettled` จึงยืนยัน invariant หลังทั้งสองธุรกรรมจบ ไม่ได้บังคับลำดับ interleaving ทุกแบบ
- CI success เป็นหลักฐานทางเทคนิค ไม่ใช่การอนุมัติทาง engineering, UAT หรือการอนุญาต deploy

## หนี้ทางเทคนิคที่รู้อยู่ (P1, ไม่แก้ในงานนี้)

- `calculateOpeningCarryBalanceHalfDays` ใช้ `totalHalfDays` ของปีเป้าหมายปิดยอดของปีก่อน
- `normalizeQuota` เขียนทับ `totalHalfDays` ของแถวปีเก่า
