# การแจ้งเตือนของระบบลา

เอกสารนี้บอกว่าเหตุการณ์ใดของคำขอลาแจ้งใคร และกฎที่ต้องคงไว้ กฎร่วมของทุกโมดูลอยู่ใน [การแจ้งเตือน](../integrations/notifications.md)

## หลักการ

- ใช้คำว่า "คำขอลา" ในข้อความใหม่ทั้งหมด หลีกเลี่ยง "ใบลา"
- เหตุการณ์ที่มีอีเมลต้อง enqueue ผ่าน `notification_outbox` แล้วให้ processor ส่งอีเมลและสร้าง in-app notification ให้ผู้รับหลัก
- confirmation ในระบบที่ส่งกลับถึงผู้กระทำเองให้สร้างใน transaction ของ action นั้นได้ทันที
- การส่งคำขอลาใหม่ไม่ต้องสร้าง self notification ให้พนักงาน
- In-app notification ต้องเป็นข้อความสรุป ไม่ใส่เหตุผลการลา เหตุผลฉุกเฉิน เหตุผลพิเศษ หรือเหตุผลไม่อนุมัติแบบเต็ม
- HR/admin ไม่ได้รับ notification อัตโนมัติ ใช้รายงานและ dashboard แทน
- การเปลี่ยนผู้อนุมัติใช้ cancel-before-reassign: ห้ามแก้ `approverId` ของคำขอเดิมที่ยัง `PENDING`; พนักงานต้องยกเลิกแล้วส่งคำขอใหม่
- request creation กับ manager reassignment serialize ด้วย `Employee` row lock เดียวกัน และคำขอใหม่ต้องอ่าน manager/User ล่าสุด
- worker กับ cancellation serialize ด้วย `LeaveRequest` row lock; การตรวจ `PENDING` และการสร้าง `LEAVE_REQUESTED` in-app ต้อง atomic ใน transaction เดียวกัน
- transactional authorization ต้อง fail closed โดยตรวจ User และ Employee ใน Prisma transaction client จริง ห้าม fallback เมื่อ delegate หรือ row lock ไม่พร้อม

## Event Matrix

| เหตุการณ์ | ผู้กระทำ | ผู้รับหลัก | ช่องทางผู้รับหลัก | NHFapp LINE | Self confirmation | ปลายทาง |
| --- | --- | --- | --- | --- | --- | --- |
| ส่งคำขอลาใหม่ | พนักงาน | ผู้อนุมัติ | Email + in-app | ผู้อนุมัติที่ active และมี link (`LEAVE_ACTION_LINE`, `action=approve`) | ไม่มี | `managerApproval` |
| อนุมัติคำขอลา | ผู้อนุมัติ | พนักงาน | Email + in-app | พนักงานที่ active และมี link (`LEAVE_RESULT_LINE`) | ไม่มี | `leaveHistory` |
| ไม่อนุมัติคำขอลา | ผู้อนุมัติ | พนักงาน | Email + in-app | พนักงานที่ active และมี link (`LEAVE_RESULT_LINE`) | ไม่มี | `leaveHistory` |
| ยกเลิกคำขอที่ยังรออนุมัติ | พนักงาน | ผู้อนุมัติ | Email + in-app | ผู้อนุมัติที่ active และมี link (`LEAVE_CANCELLED_LINE`, `action=review`) | In-app ถึงพนักงาน | ผู้อนุมัติไป `managerApproval`, พนักงานไป `leaveHistory` |
| แจ้งไม่ได้ใช้วันลา | พนักงาน | ผู้อนุมัติ | Email + in-app | ผู้อนุมัติที่ active และมี link (`LEAVE_NOT_TAKEN_REQUESTED_LINE`, `action=not-taken`) | In-app ถึงพนักงาน | ผู้อนุมัติไป `managerApproval`, พนักงานไป `leaveHistory` |
| ยืนยันไม่ได้ใช้วันลา | ผู้อนุมัติ | พนักงาน | Email + in-app | พนักงานที่ active และมี link (`LEAVE_NOT_TAKEN_CONFIRMED_LINE`) | ไม่มี | `leaveHistory` |
| ขอยกเลิกวันลาที่อนุมัติแล้ว | พนักงาน | ผู้อนุมัติ | Email + in-app | ผู้อนุมัติที่ active และมี link (`LEAVE_CANCELLATION_REQUESTED_LINE`, `action=review`) | In-app ถึงพนักงาน | ผู้อนุมัติไป `managerApproval`, พนักงานไป `leaveHistory` |
| ยืนยันยกเลิกวันลาที่อนุมัติแล้ว | ผู้อนุมัติ | พนักงาน | Email + in-app | พนักงานที่ active และมี link (`LEAVE_CANCELLED_AFTER_APPROVAL_LINE`) | ไม่มี | `leaveHistory` |
| ไม่อนุมัติการยกเลิกวันลา | ผู้อนุมัติ | พนักงาน | In-app | ไม่มี | ไม่มี | `leaveHistory` |

ชื่อ type อยู่ใน `modules/leave/application/notifications/` และ `lib/services/outbox/types.ts` ผลไม่อนุมัติการยกเลิกใช้ in-app type `SYSTEM_ALERT` เพราะไม่มี type ของตัวเอง เหตุการณ์อื่นของการลาใช้ type เฉพาะ

## ผู้รับและ Snapshot

ผู้อนุมัติที่ตั้งค่าแล้วต้องเป็น Employee `ACTIVE` และไม่ถูก soft-delete มี User ที่ active และไม่ถูก soft-delete และมีอีเมลที่ผ่าน validation และไม่ลงท้ายด้วย `@temp.local` เพื่อรับ in-app และดำเนินการอนุมัติได้

Outbox payload ต้องเก็บ snapshot ของผู้รับหลัก ณ ตอนเกิดเหตุการณ์ เช่น email, user id, employee id และชื่อที่ใช้แสดงผล เพื่อไม่ให้การเปลี่ยนผู้อนุมัติภายหลังทำให้ notification เก่าไปผิดคน

ถ้าพนักงานมีอีเมลแต่ไม่มี user account สำหรับ in-app ให้ส่งอีเมลตามปกติและข้าม in-app โดยไม่ทำให้ outbox ล้ม เงื่อนไขนี้ไม่เกิดกับผู้อนุมัติที่ตั้งค่าแล้ว

การสร้าง `LEAVE_REQUESTED` in-app ของ worker ต้องอยู่ใน transaction เดียวกับการ lock และตรวจว่าคำขอยังเป็น `PENDING` เพื่อไม่ให้เกิด unread notification หลัง cancellation commit

การยืนยัน not-taken ต้องตรวจว่า caller เป็น original approver จาก `approverId` ก่อนเปิดเผยว่า original approver ยัง eligible หรือจำเป็นต้อง recovery หากไม่ใช่ original approver ให้ตอบ `403`; กรณีเป็น original approver แต่พ้นสภาพให้เข้าสู่ recovery flow

## Payload และ Formatting

Schema กลางของ payload อยู่ที่ `modules/leave/application/notifications/notification-payloads.ts` และข้อความไทยของช่วงวันที่ ประเภทลา ช่วงเวลา และสรุป อยู่ที่ `notification-format.ts` ในโฟลเดอร์เดียวกัน Payload เก็บวันที่เป็น ISO string แล้วจัดรูปแบบตอน render

จำนวนวันในอีเมล ในระบบ และ LINE มาจาก `durationHalfDays` ที่บันทึกไว้ ไม่คำนวณจากปฏิทินใหม่ การซิงก์ปฏิทินไม่สร้างข้อความถึงพนักงาน

คำขอลาใหม่ต้องแสดง flag สำคัญในข้อความถึงผู้อนุมัติ:

- ลาย้อนหลังกรณีฉุกเฉิน: แสดงในอีเมลพร้อมเหตุผลฉุกเฉิน และสรุปสั้นใน in-app
- คำขอลาเกินโควต้ากรณีพิเศษ: แสดงจำนวนวันที่เกินและเหตุผลพิเศษในอีเมล และสรุปสั้นใน in-app
- ลาพักร้อน: เตือนให้ผู้อนุมัติตรวจสอบสิทธิ์ของพนักงาน เพราะข้อมูลวันเริ่มงานในระบบยังไม่ครบ เป็นการเตือนเท่านั้น ไม่กั้นการอนุมัติ ข้อความและเงื่อนไขอยู่ที่ [`vacation-approval-notice.ts`](../../modules/leave/domain/vacation-approval-notice.ts)

## In-App Lifecycle

ทุก leave notification ต้องมี `referenceId = leaveId`

กันซ้ำด้วย `dedupeKey` เฉพาะ leave notification โดย key ประกอบจาก `userId + type + referenceId` เพื่อไม่กระทบ notification ประเภทอื่นที่ต้องมีหลายรายการต่อ reference เดียว ถ้า processor พบ duplicate จาก unique constraint ให้ถือว่าส่วน in-app สำเร็จแบบ no-op

เมื่อเหตุการณ์ทำให้งานค้างของผู้อนุมัติสิ้นสุด ให้ mark notification เดิมเป็นอ่านแล้วแทนการลบ:

- อนุมัติหรือไม่อนุมัติคำขอลา: mark `LEAVE_REQUESTED` ของผู้อนุมัติเป็นอ่านแล้ว
- พนักงานยกเลิกคำขอ: mark `LEAVE_REQUESTED` ของผู้อนุมัติเป็นอ่านแล้ว แล้วสร้าง `LEAVE_CANCELLED`
- ผู้อนุมัติยืนยันไม่ได้ใช้วันลา: mark `LEAVE_NOT_TAKEN_REQUESTED` ของผู้อนุมัติเป็นอ่านแล้ว แล้วสร้าง `LEAVE_NOT_TAKEN_CONFIRMED` ถึงพนักงาน
- พนักงานขอยกเลิกวันลาที่อนุมัติแล้ว: mark `LEAVE_APPROVED` ของพนักงานและ `LEAVE_REQUESTED` ของผู้อนุมัติเป็นอ่านแล้ว แล้วสร้าง `LEAVE_CANCELLATION_REQUESTED`
- ผู้อนุมัติยืนยันยกเลิก: mark `LEAVE_CANCELLATION_REQUESTED` ของผู้อนุมัติเป็นอ่านแล้ว แล้วสร้าง `LEAVE_CANCELLED_AFTER_APPROVAL` ถึงพนักงาน

ถ้าหา notification เดิมไม่เจอ ไม่ถือเป็น error ของ action ธุรกิจ

## Delivery Failure

ถ้า email service ส่งไม่สำเร็จและคืนค่า `false` ให้ handler ของ leave notification throw error เพื่อให้ processor mark outbox เป็น `FAILED` และ retry ตามระบบ outbox

ถ้า in-app notification ถูกสร้างสำเร็จแล้วแต่ email ล้มเหลว รอบ retry ถัดไปต้องไม่สร้าง in-app ซ้ำด้วย dedupe/no-op duplicate

การส่งอีเมลยังเป็น at-least-once: `Message-ID` ของ `LEAVE_ACTION` ผูกกับ `leaveId + approverUserId` เพื่อช่วยกันการส่งซ้ำของ identity เดิม แต่ไม่รับประกัน exactly-once จาก provider ภายนอก

LINE ส่วนตัวใช้แถว outbox แยกจาก Email/In-app หากผู้ใช้ไม่ link หรือไม่ active จะ supersede LINE delivery โดยไม่ทำให้ Email หรือ In-app ล้มเหลว ส่วน LINE provider failure จะ retry ตาม outbox policy ของ child row

Actionable Leave LINE (`LEAVE_ACTION_LINE`, `LEAVE_CANCELLATION_REQUESTED_LINE` และ `LEAVE_NOT_TAKEN_REQUESTED_LINE`) ต้อง lock และ revalidate current workflow state, effective approver และ recipient ก่อนเรียก provider หาก action ถูกดำเนินการหรือผู้อนุมัติเปลี่ยนไปแล้ว child จะเป็น `SUPERSEDED` โดยไม่ส่งข้อความ stale ส่วน result/informational LINE จะยังส่งตาม event snapshot เพื่อไม่ suppress ผลลัพธ์ที่เกิดขึ้นแล้ว

`LEAVE_ACTION_LINE` ใช้ `deliveryIdentity` เดียวกับ Leave action producer เป็นส่วนหนึ่งของ event key ร่วมกับ `leaveId` และ channel ดังนั้น retry ของ action generation เดิมใช้ key เดิม ขณะที่ assignment generation ใหม่ แม้กลับมาที่ผู้อนุมัติคนเดิม ต้องมี delivery identity ใหม่เพื่อให้ outbox dedupe ไม่กลืน notification ที่ถูกต้อง

Leave action generation เป็น state ที่ persist อยู่ใน `LeaveRequest.approvalActionVersion`
ไม่ใช่ retry count หรือ version ของ notification row คำขอใหม่กำหนดค่าเริ่มต้นเป็น `1`
และ producer สร้าง `deliveryIdentity` จาก `leaveId`, `approverUserId` และ version ที่อ่านได้
จากแถว Leave เดียวกัน เมื่อ effective approver เปลี่ยน การเขียน approver state และการเพิ่ม
version ต้องอยู่ใน transaction ที่ lock แถว Leave เดียวกัน หากเปลี่ยนจาก A ไป B แล้วกลับมา A
จะได้ A(v1), B(v2), A(v3) ทำให้ A รอบที่สองไม่ชนกับ delivery ของ A รอบแรก
ฟิลด์นี้ใช้กับ approval-action delivery identity เท่านั้น ไม่เปลี่ยน `LEAVE_ACTION` email
`Message-ID` เดิมหรือการ dedupe ของ in-app notification

แถวเก่าที่ใช้ identity `leaveId:approverUserId` ใช้ได้เฉพาะเมื่อคำขอยัง `PENDING` เป็น version `1`
และไม่มี exception approver แถวเก่าอื่นถูกปิดเป็น `SUPERSEDED` ผู้อนุมัติที่มีผลคือ exception
approver ถ้ามี มิฉะนั้นเป็นผู้อนุมัติเดิม เหมือนกับกฎสิทธิ์

## Email Template

Template อยู่ที่ `modules/leave/infrastructure/notifications/email-templates/` อีเมลถึงพนักงานแสดงชื่อผู้อนุมัติถ้ามีใน snapshot ถ้าไม่มีใช้คำว่า "ผู้อนุมัติ"
