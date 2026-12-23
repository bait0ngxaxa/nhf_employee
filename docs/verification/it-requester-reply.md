# NHF Employee — ผู้แจ้งตอบแล้วงานเดินต่อ (PR 3 จาก 4)

Base: `main` @ `00ad8969`
Branch: `feat/it-requester-reply`
วันที่ตรวจ: 23 ธันวาคม 2026
ขอบเขต: ข้อความของผู้แจ้งเปลี่ยน `WAITING_REQUESTER` เป็น `IN_PROGRESS`, หน้าจอของผู้แจ้งหลังตอบ, สัญญาณ "ผู้แจ้งตอบแล้ว" ในคิวและหน้ารายละเอียด และการแก้ตาม review ของ PR 2 ตาราง transition ลำดับของคิว schema เหตุการณ์แจ้งเตือน และนิยามของรายงานไม่เปลี่ยน ไม่มีไฟล์ใต้ `prisma/` เหตุผลของการออกแบบอยู่ใน [docs/engineering/it-queue-redesign.md](../engineering/it-queue-redesign.md#ผู้แจ้งตอบแล้วงานเดินต่อ-pr-3)

ผล CI อยู่บน pull request เท่านั้น

## Commits และไฟล์หลัก

| Commit | ไฟล์หลัก |
| --- | --- |
| 1. `fix(it): offer queue claims only to eligible operators` | `ITWorkspace.tsx`, `ITTicketOperatorQueue.tsx` |
| 2. `feat(it): resume waiting tickets when the requester replies` | `domain/ticket-conversation.ts`, `ticket-comment-commands.ts`, `ticket-conversation-activity-queries.ts`, `ticket-presentation.ts` |
| 3. `feat(it): show requesters that their reply resumed the ticket` | `ITTicketConversation.tsx`, `ITTicketDetail.tsx`, `LiffITConversation.tsx` |
| 4. `feat(it): flag tickets whose last message is from the requester` | `contracts.ts`, `ticket-query-repository.ts`, `ticket-dto.ts`, `ITOperatorQueueList.tsx`, `ITTicketNextStep.tsx` |
| 5. `docs: record the requester reply resume` | เอกสารสามไฟล์และภาพใน `docs/verification/it-requester-reply/` |

## Tests

| ไฟล์ | สิ่งที่ตรวจ |
| --- | --- |
| `ticket-conversation.test.ts` | กฎการเปลี่ยนสถานะตามฝั่งและสถานะ |
| `ticket-queries.test.ts` | `latestRequesterMessage` ในรายการและรายละเอียด, DTO ของผู้แจ้งไม่มี field นี้ |
| `ticket-presentation.test.ts` | parser ของ field ใหม่, ข้อความและผู้ดำเนินการของกิจกรรมทั้ง Dashboard และ LIFF |
| `ticket-conversation.integration.test.ts` | ตอบผ่าน Dashboard และ LIFF, ส่งซ้ำและพร้อมกัน, สองข้อความพร้อมกัน, แข่งกับการกลับมาดำเนินการและการยกเลิก, ข้อความของเจ้าหน้าที่, มุมมองและจำนวนของคิว, จำนวน query |
| `ticket-attachments.integration.test.ts` | ตอบพร้อมรูปหลายครั้งได้ผลเดียว, rollback ข้อความ สถานะ และไฟล์ |
| `ticket-notifications.integration.test.ts` | `REQUESTER_COMMENTED` ครั้งเดียวต่อช่องทางและไม่มีอย่างอื่น, การแจ้งเตือนที่รออยู่ถูกยกเลิก |
| `ITTicketOperatorQueue*.test.tsx`, `ITWorkspace.test.tsx` | สัญญาณในตารางและการ์ด, สิทธิ์ของปุ่ม `รับงาน`, focus อยู่ในช่องค้นหา |
| `ITTicketNextStep.test.tsx`, `ITTicketOperatorDetail.actions.test.tsx` | ทุกกรณีของ `WAITING_REQUESTER`, สัญญาณหายหลังเจ้าหน้าที่ตอบ, ร่างการประเมินยังอยู่ |
| `it-ticket-self-service.test.tsx`, `LiffITApp.test.tsx`, `LiffITConversation.test.tsx` | หน้าและข้อความยืนยันยังอยู่เมื่อโหลดใหม่สำเร็จและไม่สำเร็จ, `401`/`403`/`404`, ไม่มีคำขอเพิ่มในสถานะอื่น |

### สัญญาเดิมที่เปลี่ยน

| เดิม | ใหม่ |
| --- | --- |
| ข้อความของผู้แจ้งใน `WAITING_REQUESTER` ไม่เปลี่ยนสถานะ (conversation และ attachments integration, `LiffITApp`, `it-ticket-self-service`) | เปลี่ยนเป็น `IN_PROGRESS` และ version เพิ่มหนึ่ง |
| "การตอบกลับจะไม่เปลี่ยนสถานะ…" | "เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น “กำลังดำเนินการ”" |
| เจ้าหน้าที่ส่งข้อความอย่างเดียวแล้วไม่โหลด Ticket ใหม่ | โหลดใหม่ทุกครั้งที่ยืนยันแล้ว |
| `WAITING_REQUESTER` มีปุ่มหลัก "กลับมาดำเนินการ" เสมอ | เป็นปุ่มหลักเฉพาะเมื่อผู้แจ้งตอบแล้ว |
| คิวรับ `canManageTickets` | `canClaimTickets` (manage และ comment `ALL`) |
| หลังรับงาน focus ไปหัวรายการเสมอ | เฉพาะเมื่อ focus หายไป |
| กิจกรรม `STATUS_CHANGED` และ `ITOperatorTicket` | มี `resumedByRequester` และ `latestRequesterMessage` ที่ parser บังคับ |

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run` เฉพาะ `modules/it` และ test ของ IT ใน `__tests__` (2 ชุด) | 90 files, 1014 tests ผ่าน, 1 skipped |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1630 files) |
| `npm run test:integration:mysql` | 30 files, 294 tests ผ่าน; cleanup ยืนยันแล้ว (โค้ดของ commit 4) |
| ค้นหา U+FFFD, mojibake และ BOM ใน diff ก่อนแต่ละ commit | ไม่พบ |

Docker ของเครื่องนี้อยู่ใน WSL จึงเรียก `docker` ผ่านตัวส่งต่อชั่วคราวนอก repository และรันจาก worktree แยก

สองรอบแรกของชุด integration ไม่ผ่าน นอกจากเทสต์ของ PR นี้ที่ต้องแก้แล้ว มี 4 tests ของ `system-role-lifecycle` ไม่ผ่านทั้งสองรอบ เพราะพบบัญชี ADMIN ที่ test ไฟล์อื่นเหลือไว้ Vitest เรียงไฟล์ตามผลและเวลาที่ cache ในเครื่อง รอบที่สามพัก cache นั้นไว้ ลำดับจึงเป็นแบบเครื่องที่ไม่มี cache และผ่านทั้งหมด ไม่ได้หาไฟล์ต้นเหตุ และไม่ได้รัน `main` ในลำดับเดียวกันเพื่อเทียบ แต่ PR 2 พบอาการของไฟล์เดียวกัน

## จำนวน query ของคิว

วัดด้วย Prisma query log กับ MySQL จริง: 5 Tickets, 10 ข้อความ เรียก `findOperatorITTickets` หนึ่งหน้า

| | จำนวน `SELECT` |
| --- | --- |
| ไม่อ่าน comment | 3 (tickets, users, employees) |
| อ่าน comment ล่าสุด | 4 |

query ที่เพิ่มมีหนึ่งคำสั่งต่อหน้า:

```sql
SELECT id, kind, createdAt, ticketId FROM it_ticket_comments
WHERE ticketId IN (?,?,?,?,?) ORDER BY createdAt DESC, id DESC
```

ไม่มี `LIMIT` Prisma จึงอ่าน comment ทั้งหมดของ Ticket ในหน้า (สองคอลัมน์เล็กกับ key) แล้วตัดในหน่วยความจำ integration test ตรวจว่าเพิ่มหนึ่ง query และไม่อ่าน `body`

## การตรวจด้วยมือ (manual verification)

**ไม่ได้เปิดแอปจริง** เพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render component จริงด้วย harness ชั่วคราวนอก repository และตรวจด้วย Microsoft Edge headless ผ่าน DevTools Protocol ใช้ CSS และ token ของโครงการ กับฟอนต์ Noto Sans Thai ส่วน router และ API เป็นตัวจำลอง ภาพไม่มี sidebar และหัวของแอป แต่ความกว้างของเนื้อหาที่ 1440 เท่ากับเมื่อเปิด sidebar (1136px)

### คิวที่มีทั้งสองสัญญาณ

ข้อมูลกรณีแย่สุด: หัวข้อที่มี URL ยาว ชื่อแผนกยาว หมวดหมู่ที่ปิดใช้งาน `รอข้อมูลจากผู้แจ้ง`, `ผู้แจ้งส่งข้อความเพิ่ม` และ `ยังไม่มีผู้รับผิดชอบ`

| container | min-content | เลื่อนแนวนอน | ภาพ |
| --- | --- | --- | --- |
| 768px, งานที่เปิดอยู่ทั้งหมด | 665px | ไม่มี | [สว่าง](it-requester-reply/queue-768-container-light.png) |
| 768px, ทุกสถานะ | 712px (เท่าเดิม) | ไม่มี | – |
| จอ 1440 | 665px | ไม่มี | [มืด](it-requester-reply/queue-1440-dark.png) |
| จอ 375 (การ์ด) | – | ไม่มี | [สว่าง](it-requester-reply/queue-375-light.png) |

สัญญาณทุกอันอยู่ในบรรทัดเดียว และใช้สีต่างจาก `ยังไม่ประเมิน Priority` ทั้งโหมดสว่างและมืด

### หน้ารายละเอียดของเจ้าหน้าที่

| สถานะ | ปุ่มหลัก | ภาพ |
| --- | --- | --- |
| `WAITING_REQUESTER` ไม่มีสัญญาณ | ไม่มี | [สว่าง](it-requester-reply/operator-waiting-1440-light.png), [มืด](it-requester-reply/operator-waiting-1440-dark.png) |
| `WAITING_REQUESTER` มีสัญญาณ | กลับมาดำเนินการ | [สว่าง](it-requester-reply/operator-waiting-signal-1440-light.png), [มืด](it-requester-reply/operator-waiting-signal-1440-dark.png), [375px](it-requester-reply/operator-waiting-signal-375-light.png) |
| `IN_PROGRESS` มีสัญญาณ | ทำเครื่องหมายว่าแก้ไขแล้ว | [สว่าง](it-requester-reply/operator-progress-1440-light.png), [มืด](it-requester-reply/operator-progress-1440-dark.png) |

### ผู้แจ้ง

| หน้าจอ | ก่อนตอบ | หลังตอบ | โหลดใหม่ไม่สำเร็จ |
| --- | --- | --- | --- |
| Dashboard 1440 | [ภาพ](it-requester-reply/requester-1440-before.png) | [ภาพ](it-requester-reply/requester-1440-after.png) | [ภาพ](it-requester-reply/requester-1440-failed-after.png) |
| Dashboard 375px | [ภาพ](it-requester-reply/requester-375-before.png) | [ภาพ](it-requester-reply/requester-375-after.png) | – |
| LIFF 375px | [ภาพ](it-requester-reply/liff-375-before.png) | [ภาพ](it-requester-reply/liff-375-after.png), [มืด](it-requester-reply/liff-375-dark-after.png) | [ภาพ](it-requester-reply/liff-375-failed-after.png) |

หลังตอบมีคำขอเพิ่มเฉพาะ Ticket กับกิจกรรม (LIFF โหลดบทสนทนาด้วยตามกลไกเดิม) ภาพหลังตอบเปิดประวัติไว้เพื่อแสดงรายการใหม่

### ข้อจำกัดที่รู้

- เมื่อเจ้าหน้าที่ส่งข้อความสำเร็จแต่โหลด Ticket ใหม่ไม่สำเร็จ หน้ารายละเอียดของเจ้าหน้าที่แสดงข้อผิดพลาดแทนเนื้อหาจนกว่าจะกดโหลดอีกครั้ง เป็นกลไกเดิมของหน้านั้น แต่ตอนนี้เกิดได้หลังข้อความทุกแบบ ร่างการประเมินไม่หาย
- เจ้าหน้าที่ที่กลับมาดำเนินการให้ Ticket ที่ตัวเองแจ้ง จะเห็นกิจกรรมว่า "หลังผู้แจ้งตอบ" (ยอมรับแล้ว)

### ยังไม่ได้ตรวจ

- แอปจริงกับ session, router ของ Next และฐานข้อมูลจริง
- LIFF ในแอป LINE จริง และการส่ง Email กับ LINE จริง
- อุปกรณ์จริง screen reader จริง และ IME จริง
