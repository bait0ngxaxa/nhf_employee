# NHF Employee — ปฏิทินเลือกวันลาแบบแถบสรุป และหน้าตรวจสอบคำขอ

Base: `main` @ `36c406a9`
Branch: `feat/leave-date-picker-redesign` · PR: [#52](https://github.com/bait0ngxaxa/nhf_employee/pull/52)
วันที่ตรวจ: 20 ธันวาคม 2026
ขอบเขต: UI และ state การเลือกวันใน `modules/leave/presentation` เท่านั้น ไม่เปลี่ยน domain, API, schema หรือ Prisma; ไม่มีการ merge หรือ deploy การออกแบบอยู่ใน [docs/engineering/leave-date-picker-redesign.md](../engineering/leave-date-picker-redesign.md)

## Commits และไฟล์หลัก

| Commit | ไฟล์ |
| --- | --- |
| 1. `e6e5bcf7` `feat(leave): slot-based date selection with auto-commit and explicit rejection` | `useLeaveRequestFormModel.ts`, `leave-date-selection.ts` (ใหม่) และ tests |
| 2. `a2d4c033` `feat(leave): selection tray replaces holiday popover and confirm step` | `LeaveDateCalendar.tsx`, `LeaveDateTray.tsx` (ใหม่), `HolidayDetails.tsx`, `holiday-display.ts`, `LeaveRequestFormFields.tsx`, พื้นที่เลื่อนของทั้งสองฟอร์ม, tests, test helper และสคริปต์ตรวจเบราว์เซอร์ |
| 3. `be478d9c` `feat(leave): emphasise calculated leave days in review` | `LeaveRequestSummary.tsx`, `LeaveDayBreakdown.tsx` (ใหม่), `LeaveRequestReview.tsx` และ tests |
| 4. `4c228a70` `docs: record leave date picker redesign` | เอกสารสามฉบับและภาพหน้าจอ |
| 5. `f4612ff3` `docs: record CI for leave date picker redesign` | บันทึกฉบับนี้ |
| 6. `5345432b` `fix(leave): treat a day before the start as a new start when rejecting` (หลัง review) | `leave-date-selection.ts`, tests และเอกสารออกแบบ |
| 7. `369c790a` `fix(leave): cap skipped-day names in the tray` (หลัง review) | `LeaveDateTray.tsx` และ test |
| 8. `docs: record CI for leave date picker redesign` (หลัง review) | บันทึกฉบับนี้ |

Commit 1 และ 2 ยัง typecheck ไม่ผ่านเมื่อแยกเดี่ยว เพราะผู้เรียก API เดิมถูกแก้ใน commit ถัดไป ครบเมื่อถึง commit 3 จึงแนะนำให้ squash merge

## รายละเอียดที่ต่างจาก brief

- แถบใช้ `-bottom-5` แทน `bottom-0` เพราะ padding ของพื้นที่เลื่อนทำให้มีช่องว่างใต้แถบ
- เมื่อการตรวจสอบถูกระงับ ใช้ `scrollIntoView({ block: "end" })` แทน `nearest` เพราะ `nearest` พาแถบไปขอบบนและปฏิทินหลุดจอ
- หน้าตรวจสอบเลื่อนไปต้นเนื้อหาก่อนรับ focus เดิมเปิดมาที่ตำแหน่งเลื่อนของขั้นตอน 1 จึงไม่เห็นวันลาสุทธิ
- ถ้าข้อความปฏิเสธบังวันที่เพิ่งแตะ ปฏิทินเลื่อนเท่าที่จำเป็นให้เห็น
- วันที่ในคำขอซึ่งกลายเป็นวันหยุดภายหลัง แสดงคำเตือนพร้อมวันที่ในคำขอ โดยไม่แสดงจำนวนวัน
- ชื่อวันหยุดระหว่างส่งซ้ำหลังไม่ได้รับผล มาจากปฏิทินรุ่นที่ตรวจสอบไว้ เหมือนตัวเลข
- พื้นที่เลื่อนของทั้งสองฟอร์มเพิ่ม `relative` และปิด scroll anchoring (เหตุผลอยู่ในเอกสารออกแบบ)
- แก้สคริปต์ `scripts/check-leave-calendar.mjs` และ `scripts/check-leave-holiday-calendar.mjs` ซึ่งอยู่นอกรายการไฟล์ใน brief เพราะทั้งสองทดสอบปุ่มและ popover ที่ถูกถอดออก

## Tests ที่เปลี่ยน

| ไฟล์ | การเปลี่ยนแปลง |
| --- | --- |
| `leave-date-selection.test.ts` (ใหม่) | กฎของแต่ละช่อง เหตุผลที่เลือกไม่ได้ วันแนะนำ ขอบปี และขอบเขตการค้น |
| `leave-date-draft.test.ts` | แทนขั้นยืนยันด้วยการบันทึกทันที เพิ่มช่องวันที่ การปฏิเสธ ตัวอย่างช่วง การคืนค่า และการระงับการตรวจสอบ ยังยืนยันว่า draft ที่ไม่ครบตรวจสอบหรือส่งไม่ได้ |
| `LeaveDateCalendar.test.tsx` | กรณี popover และปุ่มยืนยันเปลี่ยนเป็นแถบสรุป คงการตรวจปี พ.ศ., ข้ามปี, ข้อมูลไม่พร้อม, ครึ่งวัน และลาย้อนหลัง |
| `leave-form-calendar-session.test.tsx` | ข้อความจำนวนวันย้ายมาที่แถบ เพิ่มการปฏิเสธ แก้ด่วน และตัวอย่างช่วงในกรณี "ไม่เรียกข้อมูล" กรณีกลับมาปีเดิมใช้ช่วงที่ยังไม่ครบ เพราะวันที่ครบจะเปลี่ยนปีของคำขอทันที |
| `LeaveRequestSummary.test.tsx` | ทดสอบหน้าตรวจสอบใหม่ทั้งหมด และเนื้อหาของ Dashboard กับ LIFF ตรงกันทั้งหน้า ไม่ใช่เฉพาะสรุป |
| `holiday-display.test.ts`, `LeaveRequestForm.test.tsx` | รูปแบบวันที่สั้น ชื่อวันหยุด และสรุปใหม่ |

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| Vitest ของ `modules/leave` นอก presentation | 52 files, 642 tests ผ่าน |
| Vitest ของ `modules/leave/presentation` (สองชุดพร้อมกัน) | 379 tests: 373 ผ่าน, 6 หมดเวลา 5 วินาทีใน `LeaveDateCalendar.test.tsx` และ `leave-form-calendar-session.test.tsx` |
| สองไฟล์ข้างต้นรันเดี่ยว | 86 tests ผ่านทั้งหมด ช้าสุด 2.4 วินาที จึงสรุปว่าเกิดจากการแย่งทรัพยากร ไม่ได้เพิ่ม timeout |
| 5 ไฟล์ของปฏิทินและหน้าตรวจสอบ หลังแก้รอบสุดท้าย | 120 tests ผ่าน |
| `npm run lint:strict`, `npm run typecheck`, `npm run architecture:check` | ผ่าน (1605 files) |
| `scripts/check-leave-calendar.mjs` | 4 กรณีผ่าน |
| `scripts/check-leave-holiday-calendar.mjs dates` / `sessions` | 8 และ 6 กรณีผ่าน |
| ตรวจ `git diff` หา U+FFFD | ไม่พบ |
| หลัง review: Vitest ของ `modules/leave/presentation` (รันทีละชุด) | 37 files, 387 tests ผ่าน |
| หลัง review: `npm run lint:strict`, `npm run typecheck`, `npm run architecture:check` | ผ่านทั้งหมด |
| หลัง review: `scripts/check-leave-holiday-calendar.mjs dates` / `sessions` | 8 และ 6 กรณีผ่าน |

MySQL integration ไม่ได้รันในเครื่อง ตรวจบน CI

## GitHub CI

Run: [50592572594](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50592572594) · SHA ที่ทดสอบ: `369c790a3c9769c02f97917ccd98aec326fc2d0b` (commit 7 โค้ดล่าสุด)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 507 files, 6031 tests ผ่าน |
| Full MySQL Integration | success — 30 files, 272 tests ผ่าน; cleanup ยืนยันแล้ว |
| Production Build | success |

commit 8 เปลี่ยนเฉพาะบันทึกฉบับนี้ ซึ่งระบุ SHA ของตัวเองไม่ได้ ผล CI ของ HEAD สุดท้ายจึงอยู่ในคำอธิบาย PR #52

## ตรวจด้วยเบราว์เซอร์

ใช้ฟอร์มจริงกับ CSS ของโครงการใน Chrome แบบ headless และข้อมูลจำลอง ไม่ใช่แอปที่ล็อกอิน: Dashboard 1280px และ LIFF 375px ทั้งโหมดสว่างและมืด

- ช่วงคร่อมวันหยุดและเสาร์–อาทิตย์, แตะวันหยุดเป็นวันสิ้นสุดแล้วแก้ด่วน, แตะเสาร์เป็นวันเริ่ม, แก้เฉพาะวันเริ่ม, วันเดียวและครึ่งวัน, กดตรวจสอบขณะช่วงไม่ครบ
- หน้าตรวจสอบ: ปกติ, เกินสิทธิ์, ลาย้อนหลังครึ่งวัน
- สคริปต์ยืนยันที่ 320/390/768/1280px ว่าแถบมองเห็นขณะเลื่อนปฏิทิน ไม่บังวันที่ถูกปฏิเสธหรือวันที่ focus ด้วยคีย์บอร์ด ปุ่มในแถบสูงอย่างน้อย 44px เลือกวันด้วยลูกศรและ Enter ได้ และ Tab อยู่ใน dialog

ภาพ: [Dashboard สว่าง](leave-date-picker-redesign/dashboard-light.png) · [Dashboard มืด](leave-date-picker-redesign/dashboard-dark.png) · [LIFF สว่าง](leave-date-picker-redesign/liff-light.png) · [LIFF มืด](leave-date-picker-redesign/liff-dark.png)

## ข้อจำกัดที่ทราบ

- ยังไม่ได้ทดสอบกับ screen reader จริง, LINE client, iOS Safari หรืออุปกรณ์จริง ตรวจเฉพาะโครงสร้าง role และ live region ใน tests
- บนจอ 375×740px ตอนเปิดฟอร์ม LIFF แถบแบบวันเดียวและหัวฟอร์มเหลือที่ให้เห็นเพียงหัวปฏิทิน ต้องเลื่อนลงเล็กน้อยเพื่อเห็นวันที่
