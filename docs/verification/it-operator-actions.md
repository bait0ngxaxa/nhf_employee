# NHF Employee — การทำงานของเจ้าหน้าที่ IT (PR 2 จาก 4)

Base: `main` @ `d4be7a5c`
Branch: `feat/it-operator-actions`
วันที่ตรวจ: 22 ธันวาคม 2026
ขอบเขต: รับงาน ประเมินและมอบหมายครั้งเดียว ถามแล้วรอ ยกเลิกพร้อมเหตุผล ห้ามมอบหมาย Ticket ที่จบแล้ว และหน้ารายละเอียดของเจ้าหน้าที่ ตาราง transition ลำดับของคิว schema หน้าจอ LIFF และนิยามของรายงานไม่เปลี่ยน ไม่มีไฟล์ใต้ `prisma/` และไม่มีการ merge หรือ deploy เหตุผลของการออกแบบอยู่ใน [docs/engineering/it-queue-redesign.md](../engineering/it-queue-redesign.md#การทำงานของเจ้าหน้าที่-pr-2)

ผล CI อยู่บน pull request เท่านั้น

## Commits และไฟล์หลัก

| Commit | ไฟล์หลัก |
| --- | --- |
| 1. `refactor(it): let one ticket mutation record several facts` | `application/ticket-mutation-facts.ts` (ใหม่), `ticket-commands.ts` |
| 2. `feat(it): claim and triage tickets in one step` | `ticket-commands.ts`, `ticket-schemas.ts`, `domain/ticket-priority.ts`, route `claim` และ `triage`, `lib/ssot/routes.ts` |
| 3. `feat(it): require a message to wait for or cancel a ticket` | `ticket-comment-commands.ts`, `operator-authority.ts` (ใหม่), `domain/ticket-notification*.ts`, `notifications/dispatch.ts`, route `comments` และ `status` |
| 4. `feat(it): claim tickets from the queue` | `useITTicketClaim.ts` (ใหม่), `ITOperatorQueueList.tsx`, `ITTicketOperatorQueue.tsx`, `ITWorkspace.tsx` |
| 5. `feat(it): put operator actions beside the ticket` | `ITTicketNextStep.tsx`, `ITTicketTriageForm.tsx`, `ITTicketTransitionDialog.tsx`, `focus-recovery.ts` (ใหม่), `ITTicketOperatorDetail.tsx`, `ITTicketConversation.tsx` |
| 6. `docs: record the IT operator actions` | เอกสารสามไฟล์และภาพใน `docs/verification/it-operator-actions/` |

## Tests

| ไฟล์ | สิ่งที่ตรวจ |
| --- | --- |
| `ticket-operator-commands.test.ts` (ใหม่), `ticket-schemas.test.ts`, `ticket-priority.test.ts` | claim และ triage, ช่องที่ต้องมี, ผู้รับแจ้งเตือนเมื่อ P1 มีผู้รับผิดชอบใหม่ |
| `operator-routes.test.ts`, `it-comment-routes.test.ts`, `it-ticket-operator-outbox-wakeup.test.ts` | route, การ map error, `waitForRequester` เฉพาะ endpoint ของเจ้าหน้าที่, การปลุก outbox |
| `ticket-notification.test.ts`, `line-flex.test.ts`, `ticket-email.test.ts`, `line-dispatch.test.ts` | เหตุการณ์ `CANCELLED` ทั้งสามช่องทาง และ payload ไม่มีข้อความ |
| `ticket-workflow`, `ticket-conversation`, `ticket-notifications`, `ticket-attachments` (integration) | version เพิ่มหนึ่งครั้ง, rollback ทั้งชุด, claim แข่งกัน, ส่งซ้ำได้ผลเดิม, สิทธิ์สามอย่าง, แจ้งเตือนครั้งเดียวต่อช่องทาง |
| `ITTicketOperatorQueue.claim.test.tsx` (ใหม่) | ปุ่มและคอลัมน์, สำเร็จ, `409`, `403`, ผลที่ไม่แน่นอนสี่แบบ, focus |
| `ITTicketNextStep.test.tsx` (ใหม่) | ข้อความและปุ่มของทุกสถานะ ทั้งมีและไม่มีผู้รับผิดชอบ และเมื่อไม่มีสิทธิ์ตอบกลับ |
| `ITTicketOperatorDetail.actions.test.tsx` (ใหม่) | แบบประเมิน, สองโหมดของช่องตอบกลับรวมการส่งซ้ำ, หน้าต่างยกเลิก, focus |

### สัญญาเดิมที่เปลี่ยน

| เดิม | ใหม่ |
| --- | --- |
| เปลี่ยนเป็น `WAITING_REQUESTER` ผ่าน endpoint ของสถานะได้ | ได้ `400`; ต้องส่งข้อความด้วย `waitForRequester` |
| ยกเลิกด้วย manage `ALL` และไม่มีข้อความ | ต้องมีข้อความ และ read, comment, manage `ALL` |
| การยกเลิกไม่แจ้งเตือน | แจ้งผู้แจ้งครั้งเดียวต่อช่องทาง |
| Ticket ที่ถูกยกเลิกไม่มี comment ใหม่ | มีเหตุผลของเจ้าหน้าที่หนึ่งข้อความ |
| มอบหมาย Ticket ที่จบแล้วได้ | `409 ASSIGNMENT_TERMINAL` |
| ปุ่ม "บันทึกผู้รับผิดชอบ", "บันทึกหมวดหมู่", "บันทึก/ยืนยัน Priority" | ปุ่ม "บันทึก" ปุ่มเดียว หนึ่งคำขอ |
| ปุ่มบันทึก Priority ปิดเมื่อยังไม่มีเหตุผล | กดได้ แต่แสดงข้อผิดพลาดและย้าย focus ไปช่องเหตุผลโดยไม่ส่งคำขอ |
| ปุ่ม "รอข้อมูลจากผู้แจ้ง" และ "ยกเลิก" | "ถามผู้แจ้ง" (ไปช่องตอบกลับ) และ "ยกเลิก Ticket" |

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run modules/it __tests__/api/it- __tests__/it-comment __tests__/api/line-it __tests__/components/dashboard/it- __tests__/lib/module-json __tests__/dashboard-it` (3 shard) | 87 files, 963 tests ผ่าน, 1 skipped |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1630 files) |
| `npm run test:integration:mysql` | 30 files, 281 tests ผ่าน; cleanup ยืนยันแล้ว (โค้ดของ commit 5) |
| `npm run line:flex:validate-contract` | **ไม่ได้ผลตรวจ** — LINE ตอบ `401` ทุกรายการ เพราะ access token ในเครื่องใช้ไม่ได้ ตัวตรวจ Flex แบบ offline ใน `line-flex.test.ts` ผ่านสำหรับ `CANCELLED` |
| ค้นหา U+FFFD ใน diff ก่อนแต่ละ commit | ไม่พบ |

Docker ของเครื่องนี้อยู่ใน WSL จึงเรียก `docker` ผ่านตัวส่งต่อชั่วคราวนอก repository และรันจาก worktree แยก คำสั่งใช้ container ชั่วคราวของตัวเองเท่านั้น

ระหว่างทำงาน การรันครั้งแรก (commit 1) มี 9 tests ของ `routine-reminder-assignees` และ `system-role-lifecycle` ไม่ผ่าน เพราะข้อมูลที่ test ไฟล์อื่นเหลือไว้ รันซ้ำแล้วผ่าน ไม่เกี่ยวกับไฟล์ที่แก้ แต่แสดงว่าชุดนี้ขึ้นกับลำดับไฟล์

## การตรวจด้วยมือ (manual verification)

**ไม่ได้เปิดแอปจริง** เพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render component จริง (`DashboardLayoutClient`, `ITWorkspace`, `ITTicketOperatorDetail`) ด้วย harness ชั่วคราวนอก repository และตรวจด้วย Microsoft Edge 159 headless ผ่าน DevTools Protocol ใช้ CSS และฟอนต์ของโครงการ ส่วน router และ API เป็นตัวจำลองที่ตอบด้วยข้อมูลสมมติ

### หน้ารายละเอียด

เปิด sidebar ไว้ ข้อมูลเป็นรายละเอียดสั้น

| สถานะ | 1440×900 | 1536×864 | 375×812 | ขอบล่างของปุ่มหลักที่ 1440×900 |
| --- | --- | --- | --- | --- |
| `OPEN` ไม่มีผู้รับผิดชอบ | [สว่าง](it-operator-actions/1440-open-light.png), [มืด](it-operator-actions/1440-open-dark.png) | [สว่าง](it-operator-actions/1536-open-light.png), [มืด](it-operator-actions/1536-open-dark.png) | [สว่าง](it-operator-actions/375-open-light.png), [มืด](it-operator-actions/375-open-dark.png) | 408px |
| `IN_PROGRESS` | [สว่าง](it-operator-actions/1440-in-progress-light.png), [มืด](it-operator-actions/1440-in-progress-dark.png) | [สว่าง](it-operator-actions/1536-in-progress-light.png), [มืด](it-operator-actions/1536-in-progress-dark.png) | [สว่าง](it-operator-actions/375-in-progress-light.png), [มืด](it-operator-actions/375-in-progress-dark.png) | 408px |
| `WAITING_REQUESTER` | [สว่าง](it-operator-actions/1440-waiting-light.png), [มืด](it-operator-actions/1440-waiting-dark.png) | [สว่าง](it-operator-actions/1536-waiting-light.png), [มืด](it-operator-actions/1536-waiting-dark.png) | [สว่าง](it-operator-actions/375-waiting-light.png), [มืด](it-operator-actions/375-waiting-dark.png) | 432px |
| `RESOLVED` | [สว่าง](it-operator-actions/1440-resolved-light.png), [มืด](it-operator-actions/1440-resolved-dark.png) | [สว่าง](it-operator-actions/1536-resolved-light.png), [มืด](it-operator-actions/1536-resolved-dark.png) | [สว่าง](it-operator-actions/375-resolved-light.png), [มืด](it-operator-actions/375-resolved-dark.png) | 408px |
| `CANCELLED` | [สว่าง](it-operator-actions/1440-cancelled-light.png), [มืด](it-operator-actions/1440-cancelled-dark.png) | [สว่าง](it-operator-actions/1536-cancelled-light.png), [มืด](it-operator-actions/1536-cancelled-dark.png) | [สว่าง](it-operator-actions/375-cancelled-light.png), [มืด](it-operator-actions/375-cancelled-dark.png) | ไม่มีปุ่ม |

- ปุ่มหลักอยู่ในหน้าจอแรกทุกสถานะที่ 1440×900 ไม่มีการเลื่อนแนวนอน และปุ่ม ลิงก์ และ select ทุกตัวสูงอย่างน้อย 44px ทั้งสามความกว้าง
- [ผู้ที่อ่านได้อย่างเดียว](it-operator-actions/1440-readonly-light.png), [ไม่มีสิทธิ์ตอบกลับ และหัวข้อยาว](it-operator-actions/1440-long-nocomment-light.png), [ช่องตอบกลับที่ 375px](it-operator-actions/375-composer-light.png)
- [แบบประเมินที่ขาดเหตุผล](it-operator-actions/triage-missing-reason-light.png), หน้าต่างยกเลิกที่ขาดเหตุผล ([สว่าง](it-operator-actions/cancel-missing-reason-light.png), [มืด](it-operator-actions/cancel-missing-reason-dark.png), [375px](it-operator-actions/375-cancel-missing-reason-light.png))

### คิวพร้อมปุ่มรับงาน

ข้อมูลกรณีแย่สุด: หัวข้อที่มี URL ยาว ชื่อแผนกยาว หมวดหมู่ที่ปิดใช้งาน `รอข้อมูลจากผู้แจ้ง` และ `ยังไม่มีผู้รับผิดชอบ`

| container | รูปแบบ | min-content เดิม → ใหม่ | เลื่อนแนวนอน | ภาพ |
| --- | --- | --- | --- | --- |
| 768px, งานที่เปิดอยู่ทั้งหมด | ตาราง | 576px → **668px** | ไม่มี | – |
| 768px, ทุกสถานะ | ตาราง | 614px → **712px** | ไม่มี | [สว่าง](it-operator-actions/queue-768-container-light.png) |
| จอ 1440 | ตาราง | 668px | ไม่มี | [มืด](it-operator-actions/queue-1440-dark.png) |
| จอ 375 | การ์ด | – | ไม่มี | [สว่าง](it-operator-actions/375-queue-light.png), [มืด](it-operator-actions/375-queue-dark.png) |

ปุ่ม 72×44px ในตาราง ในการ์ดกดโดนปุ่ม ไม่ใช่ลิงก์ที่ครอบการ์ด

### คีย์บอร์ดอย่างเดียว (1440×900)

| ขั้นตอน | focus หลังเสร็จ |
| --- | --- |
| [รับงานจากคิว](it-operator-actions/queue-focus-claim-light.png) ด้วย Enter ([ผล](it-operator-actions/queue-claimed-light.png)) แล้วเปิด Ticket | หัวรายการ |
| แบบประเมิน: เปลี่ยน Priority แล้วบันทึกโดยไม่มีเหตุผล | ช่องเหตุผล |
| ใส่เหตุผล เลือกผู้รับผิดชอบ และบันทึก (หนึ่งคำขอ) | หัวข้อ "ประเมินและมอบหมาย" |
| "ถามผู้แจ้ง" → [พิมพ์](it-operator-actions/ask-and-wait-light.png) → ส่งและรอผู้แจ้งตอบ | ช่องตอบกลับ แล้วหัวข้อ "การสนทนา" |
| ยกเลิกโดยไม่มีเหตุผล | ช่องเหตุผล |
| ยกเลิกแล้วเซิร์ฟเวอร์ปฏิเสธ | ปุ่มยืนยัน ข้อความยังอยู่ |
| ลองใหม่สำเร็จ | หัวข้อ Ticket และเหตุผลปรากฏในบทสนทนา |

### ยังไม่ได้ตรวจ

- แอปจริงกับ session, router ของ Next และฐานข้อมูลจริง
- การส่ง Email และ LINE จริงของ `CANCELLED`
- อุปกรณ์จริง screen reader จริง และ IME จริง
