# NHF Employee — ผู้แจ้งเปิดอีกครั้งและปิดอัตโนมัติ (PR 4 จาก 4)

Base: `main` @ `34db09cd`
Branch: `feat/it-reopen-auto-close`
วันที่ตรวจ: 23 ธันวาคม 2026
ขอบเขต: ผู้แจ้งเปิด Ticket ที่ `RESOLVED` อีกครั้งพร้อมข้อความ, ระบบปิด Ticket ที่ `RESOLVED` ครบ 7 วัน, หน้าจอของทั้งสองฝ่าย และการแก้ตาม review ของ PR 3 (ข้อความที่ยังไม่ส่งไม่หายเมื่อโหลดใหม่ไม่สำเร็จ) ตาราง transition, `IT_TICKET_COMMENTABLE_STATUSES`, มุมมองและลำดับของคิว, เหตุการณ์แจ้งเตือน และนิยามของรายงานไม่เปลี่ยน เหตุผลของการออกแบบอยู่ใน [docs/engineering/it-queue-redesign.md](../engineering/it-queue-redesign.md#เปิดอีกครั้งและปิดอัตโนมัติ-pr-4)

ผล CI อยู่บน pull request เท่านั้น

## Commits และไฟล์หลัก

| Commit | ไฟล์หลัก |
| --- | --- |
| 1. `fix(it): keep unsent work when a ticket refresh fails` | `ITTicketOperatorDetail.tsx`, `ITTicketConversation.tsx`, `LiffITConversation.tsx`, `ITTicketUnsentMessage.tsx`, `focus-recovery.ts` |
| 2. `feat(it): let requesters reopen a resolved ticket` | `domain/ticket-conversation.ts`, `ticket-comment-commands.ts`, `useITTicketReopen.ts`, `ticket-presentation.ts`, route ของ comment ฝั่งผู้แจ้ง |
| 3. `feat(it): close resolved tickets after seven days` | `ticket-auto-close.ts`, `app/api/cron/it-ticket-auto-close/route.ts`, migration `20261223090000_it_ticket_system_event_actor` |
| 4. `feat(it): show operators when a resolved ticket closes` | `ITTicketNextStep.tsx`, `ITTicketTransitionDialog.tsx` |
| 5. `docs: record requester reopen and automatic closure` | เอกสารและภาพใน `docs/verification/it-reopen-auto-close/` |

## Tests

| ไฟล์ | สิ่งที่ตรวจ |
| --- | --- |
| `ticket-auto-close.integration.test.ts` | ก่อนครบ 7 วันหนึ่งมิลลิวินาทีและครบพอดี, `resolvedAt` คงเดิม, event และ Audit ไม่มีผู้ใช้, ไม่มีการแจ้งเตือน, กิจกรรมอ่านได้ทั้งสองฝ่าย, แก้ไขใหม่แล้วนับใหม่, สองรอบพร้อมกัน, แข่งกับการเปิดอีกครั้ง, Ticket ที่ล้มเหลวไม่หยุดรายการอื่น |
| `it-ticket-auto-close-cron.test.ts` | `503`, `403`, `200`, `500` พร้อม counters และไม่เปิดเผยรายละเอียดของ error |
| `ticket-conversation.integration.test.ts` | เปิดอีกครั้งผ่าน Dashboard และ LIFF, ส่งซ้ำ, แข่งกับการปิด, ข้อความธรรมดายังถูกปฏิเสธ, มุมมองและจำนวนของคิว |
| `ticket-attachments.integration.test.ts`, `ticket-notifications.integration.test.ts` | เปิดอีกครั้งพร้อมรูปและ rollback, `REQUESTER_COMMENTED` ครั้งเดียวต่อช่องทาง |
| `ticket-conversation.test.ts`, `ticket-schemas.test.ts`, `it-comment-routes.test.ts`, `line-it-ticket-routes.test.ts` | กฎตามฝั่งและสถานะ, hash เดิมไม่เปลี่ยน, `reopen` รับเฉพาะ endpoint ของผู้แจ้ง |
| `dispatch.test.ts` | เหตุการณ์ที่ไม่มีผู้ดำเนินการ |
| `ITTicketNextStep.test.tsx`, `ITTicketOperatorDetail.actions.test.tsx` | แผงของ `RESOLVED` ก่อนและหลังครบกำหนด, dialog ปิดงาน, โหลดใหม่ไม่สำเร็จขณะพิมพ์ |
| `it-ticket-self-service.test.tsx`, `LiffITConversation.test.tsx`, `ticket-presentation.test.ts` | ฟอร์มเปิดอีกครั้ง, ข้อความที่ถูกปฏิเสธยังอยู่, focus, ข้อความของกิจกรรม |

### สัญญาเดิมที่เปลี่ยน

| เดิม | ใหม่ |
| --- | --- |
| กิจกรรม `STATUS_CHANGED` มี `resumedByRequester` | มี `actorSide` (`REQUESTER`, `OPERATOR`, `SYSTEM`) ที่ parser บังคับ |
| ผู้แจ้งที่ `RESOLVED` เห็นว่าอ่านได้อย่างเดียว | เห็นกำหนดเวลาและปุ่ม `ยังไม่หาย` ประโยคเดิมแสดงเมื่อไม่มีสิทธิ์ส่งข้อความ |
| ผู้แจ้งที่ `CLOSED` เห็นว่าอ่านได้อย่างเดียว | เพิ่ม "ถ้ายังพบปัญหา กรุณาสร้างคำขอใหม่" |
| การแจ้งเตือน `RESOLVED` บอกให้ตรวจสอบผล | บอกว่าแจ้งกลับได้ภายใน 7 วัน |
| "แก้ไขแล้ว รอปิดงาน" และ `ปิดงาน` เป็นปุ่มหลัก | บอกเวลาที่ระบบจะปิด และเป็นปุ่มรองทั้งคู่ |
| โหลด Ticket ใหม่ไม่สำเร็จแล้วหน้าของเจ้าหน้าที่ถูกแทนด้วยข้อผิดพลาด | ข้อมูลเดิมและข้อความที่พิมพ์ยังอยู่ การดำเนินการถูกพัก |
| `ITTicketEvent.actorUserId` มีค่าเสมอ | เป็นค่าว่างเมื่อระบบปิด |

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run` เฉพาะ `modules/it` และ test ของ IT ใน `__tests__` (2 ชุด) | 91 files, 1055 tests ผ่าน, 1 skipped |
| `npx vitest run __tests__/architecture` | 297 tests ผ่าน เมื่อไม่มีงานอื่นรันพร้อมกัน |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1636 files) |
| `npm run test:integration:mysql` | 31 files, 307 tests ผ่าน รวมการใช้ migration ใหม่; cleanup ยืนยันแล้ว (โค้ดของ commit 4) |
| ค้นหา U+FFFD, mojibake และ BOM ใน diff ก่อนแต่ละ commit | ไม่พบ |

Docker ของเครื่องนี้อยู่ใน WSL จึงเรียก `docker` ผ่านตัวส่งต่อชั่วคราวนอก repository และรันจาก worktree แยก โดยพัก cache ลำดับไฟล์ของ Vitest ไว้ เพื่อให้ลำดับเหมือนเครื่องที่ไม่มี cache (เหตุผลอยู่ใน[บันทึกของ PR 3](it-requester-reply.md#คำสั่งที่รันจริงและผลลัพธ์-local-windows))

รอบก่อนหน้าไม่ผ่านหนึ่ง test ของ PR นี้ เพราะจำนวน `active` ที่คาดไว้ไม่นับ Ticket ที่เปิดอีกครั้ง แก้ที่ test แล้วรันทั้งชุดใหม่

test `allows the current Routine browser graph` ใน `check-architecture.test.ts` เกินเวลา 30 วินาทีสองครั้งขณะเครื่องรันงานอื่นพร้อมกัน และผ่านเมื่อรันลำพัง

## การตรวจด้วยมือ (manual verification)

**ไม่ได้เปิดแอปจริง** เพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render component จริงด้วย harness ชั่วคราวนอก repository และตรวจด้วย Microsoft Edge headless ผ่าน DevTools Protocol ใช้ CSS และ token ของโครงการ กับฟอนต์ Noto Sans Thai ส่วน router และ API เป็นตัวจำลอง ภาพไม่มี sidebar และหัวของแอป

### ผู้แจ้ง

| หน้าจอ | `RESOLVED` | ฟอร์มเปิดอยู่ | หลังเปิดอีกครั้ง | ถูกปฏิเสธ |
| --- | --- | --- | --- | --- |
| Dashboard 1440 | [ภาพ](it-reopen-auto-close/requester-1440-resolved.png) | [สว่าง](it-reopen-auto-close/requester-1440-form.png), [มืด](it-reopen-auto-close/requester-1440-dark-form.png) | [ภาพ](it-reopen-auto-close/requester-1440-reopened.png) | [ภาพ](it-reopen-auto-close/requester-1440-refused.png) |
| Dashboard 375px | [ภาพ](it-reopen-auto-close/requester-375-resolved.png), [เลยกำหนด](it-reopen-auto-close/requester-375-overdue.png) | [ภาพ](it-reopen-auto-close/requester-375-form.png) | [ภาพ](it-reopen-auto-close/requester-375-reopened.png) | [ภาพ](it-reopen-auto-close/requester-375-refused.png) |
| LIFF 375px | [ภาพ](it-reopen-auto-close/liff-375-resolved.png) | [สว่าง](it-reopen-auto-close/liff-375-form.png), [มืด](it-reopen-auto-close/liff-375-dark-form.png) | [ภาพ](it-reopen-auto-close/liff-375-reopened.png) | [ภาพ](it-reopen-auto-close/liff-375-refused.png) |

### เจ้าหน้าที่

| หน้าจอ | ภาพ |
| --- | --- |
| `RESOLVED` ก่อนครบกำหนด | [สว่าง](it-reopen-auto-close/operator-1440-resolved.png), [มืด](it-reopen-auto-close/operator-1440-resolved-dark.png) |
| `RESOLVED` หลังครบกำหนด | [ภาพ](it-reopen-auto-close/operator-1440-overdue.png) |
| dialog ปิดงาน | [ภาพ](it-reopen-auto-close/operator-1440-close-dialog.png) |
| โหลดใหม่ไม่สำเร็จขณะพิมพ์ข้อความ | [1440](it-reopen-auto-close/operator-1440-refresh-failed.png), [375px](it-reopen-auto-close/operator-375-refresh-failed.png) |

### กิจกรรมที่มีการเปิดอีกครั้งและการปิดอัตโนมัติ

[เจ้าหน้าที่](it-reopen-auto-close/operator-1440-activity-closed.png), [ผู้แจ้ง Dashboard](it-reopen-auto-close/requester-1440-activity-closed.png), [ผู้แจ้ง LIFF](it-reopen-auto-close/liff-375-activity-closed.png)

### ใช้คีย์บอร์ดอย่างเดียว

ตรวจด้วย Tab และ Enter ทั้ง Dashboard และ LIFF

| ขั้นตอน | focus หลังเสร็จ |
| --- | --- |
| กด `ยังไม่หาย` | ช่องข้อความ |
| กด `ไม่ส่งแล้ว` | ปุ่ม `ยังไม่หาย` และข้อความที่พิมพ์ยังอยู่เมื่อเปิดใหม่ |
| ส่งสำเร็จ | ข้อความยืนยัน |
| ถูกปฏิเสธ | กล่องแจ้งพร้อมข้อความที่ยังไม่ได้ส่ง |
| เจ้าหน้าที่กด `โหลดอีกครั้ง` สำเร็จ | หัวข้อ "ขั้นต่อไป" |

ระหว่างรอเซิร์ฟเวอร์ ปุ่มส่งถูกปิด focus จึงอยู่ที่หน้าเอกสารชั่วครู่ และย้ายไปตำแหน่งในตารางเมื่อเสร็จ ไม่พบการเลื่อนแนวนอนในทุกความกว้างที่ตรวจ

### ข้อจำกัดที่รู้

- เจ้าหน้าที่ที่กลับมาดำเนินการหรือเปิดอีกครั้งให้ Ticket ที่ตัวเองแจ้ง จะอ่านในกิจกรรมเหมือนผู้แจ้ง (ยอมรับแล้ว)
- หลังการปิดอัตโนมัติครั้งแรก build เก่าอ่านกิจกรรมของ Ticket เหล่านั้นไม่ได้ ดู[ลำดับการเปิดใช้](../operations/production-deployment.md#ลำดับการเปิดใช้การปิด-it-ticket-อัตโนมัติ)

### ยังไม่ได้ตรวจ

- แอปจริงกับ session, router ของ Next และฐานข้อมูลจริง และการเรียก endpoint ผ่าน crontab จริง
- หน้า Audit กับรายการที่ไม่มีผู้ใช้ ตรวจจากโค้ดเท่านั้น: ช่องผู้ใช้แสดง "-"
- LIFF ในแอป LINE จริง และการส่ง Email กับ LINE จริง
- อุปกรณ์จริง screen reader จริง และ IME จริง
