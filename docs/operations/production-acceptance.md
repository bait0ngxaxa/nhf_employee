# Production Acceptance and Evidence

**Status: PASS / ACCEPTED**

**Production verification date: 2026-09-27**

**Production release SHA: NOT RECORDED**

**Evidence level:** Production operator confirmed. Detailed device identifiers, screenshots, command output, counters, Rich Menu IDs and timestamps were not supplied for this record.

Production operator ยืนยันผลการตรวจรับ แต่ไม่ได้ส่ง exact deployed revision มาพร้อมหลักฐาน จึงไม่สามารถระบุ production release SHA ของผล PASS นี้ได้

ผลนี้เป็นคำยืนยันของ production operator ว่าได้ทดสอบ production ครบทุกจุดที่กำหนดและผ่านแล้ว เอกสารนี้บันทึกผลปัจจุบัน ไม่อ้างว่าบันทึก checklist เก่ามีหลักฐาน production ในวันที่จัดทำเอกสารนั้น

| Gate | Result | Evidence |
| --- | --- | --- |
| Release/application health และ public HTTPS | PASS | Production operator confirmed |
| Database backup/migration readiness | PASS | Production operator confirmed |
| Production environment, secrets และ feature flags | PASS | Production operator confirmed |
| LINE Provider, Login channel, LIFF ID และ NHFapp Messaging API relationship | PASS | Production operator confirmed |
| LIFF identity, account linking และ returning linked user | PASS | Production operator confirmed |
| LIFF session expiry/recovery; mutation ไม่ replay อัตโนมัติ | PASS | Production operator confirmed |
| Enabled Stock, Leave และ Routine flows | PASS | Production operator confirmed |
| IT requester flow และ cross-module navigation | PASS | Production operator confirmed |
| Deep links และ authorization isolation | PASS | Production operator confirmed |
| Android LINE LIFF และ iPhone LINE LIFF | PASS | Production operator confirmed |
| Routine scheduler และ notification outbox | PASS | Production operator confirmed |
| Enabled Email/LINE deliveries | PASS | Production operator confirmed |
| Persistent Leave/IT attachments และ private access | PASS | Production operator confirmed |
| Rich Menu read-only status, dry-run และ launch readiness | PASS | Production operator confirmed |
| Launch monitoring | PASS | Production operator confirmed |

Rich Menu mutation/activation เป็น final launch control หลัง acceptance ตาม [production runbook](./production-deployment.md). สถานะ PASS นี้ใช้กับการตรวจ production วันที่ระบุเท่านั้น: **ทุก release ในอนาคตต้องทำ post-deploy LIFF gate และบันทึก acceptance ใหม่** ห้ามรับช่วง PASS นี้โดยอัตโนมัติ. รายละเอียด checklist รุ่นก่อนยังดูได้จาก Git history ของเอกสาร acceptance รุ่นก่อน โดยไม่ถือสถานะ `NOT RUN` เก่าว่าเป็นผลปัจจุบัน

Acceptance ของ release ถัดไปต้องบันทึก release SHA, verification date, operator/evidence level และผล GO / NO-GO ตาม [production runbook](./production-deployment.md)

## ยังไม่ได้ตรวจกับระบบหรืออุปกรณ์จริง

รายการนี้มาหลังการตรวจ production วันที่ข้างต้น หรือไม่มีหลักฐานว่าเคยตรวจ การทดสอบที่ผ่านมาใช้ test อัตโนมัติ หรือ component กับข้อมูลจำลองใน Chrome/Edge บน Windows เมื่อตรวจแล้ว ให้ลบรายการออกและบันทึกผลใน acceptance ของ release นั้น

### ทุกหน้าจอ

- หน้าจอที่เปลี่ยนตั้งแต่พฤศจิกายน 2569 กับเซสชัน router และฐานข้อมูลจริง
- screen reader จริง, แป้นพิมพ์ไทย (IME) บนมือถือ, Safari บน iPhone, safe area ของเครื่องจริง และแป้นพิมพ์บนจอที่บังฟอร์ม
- ฟอนต์ไทยที่ผู้ใช้เห็นจริงบน production

### Auth และหน้าจอเปิดแอป

- token หมดอายุแล้วเปิดแอปใหม่ ทั้งเครือข่ายเร็วและช้า: โลโก้ไม่ขยับ และไปถึง Dashboard
- refresh ไม่สำเร็จ: เห็น "กรุณาเข้าสู่ระบบใหม่" แล้วไปหน้าเข้าสู่ระบบ
- กด Back กลับมาที่ `/auth/refresh` บน Android
- โหมดมืดและ reduced motion ของหน้าจอเปิดแอป

### เมนูและการเปลี่ยนหน้าในรายการ

- เมนู Dashboard และ LIFF ด้วยบัญชีสิทธิ์จำกัด บริการที่ปิด ลิงก์ลึก และคำเตือนเมื่อมีข้อมูลที่ยังไม่บันทึก
- กดเปลี่ยนหน้าจากท้ายรายการแล้วเห็นต้นรายการ ในทุกโมดูล ทั้ง Dashboard และ LIFF โดยหัวข้อไม่ถูกแถบบนบัง
- ค้นหา กรอง กด Back/Forward หรือเปลี่ยนหน้าขณะเห็นต้นรายการอยู่แล้ว: จอไม่กระโดด
- รายการ IT ซึ่งสลับเป็นโครงโหลดระหว่างเปลี่ยนหน้า: จอหยุดถูกตำแหน่งหรือไม่
- เปิดและปิดรายละเอียดพนักงานหลังเปลี่ยนหน้า: focus กลับที่รายการ

### IT

- คิวงาน: เปลี่ยนมุมมองแล้วตอบสนองทันที และเปิด Ticket แล้วกลับมาได้มุมมองและตัวกรองเดิม
- อีเมลและ LINE จริงของเหตุการณ์ `CANCELLED` และ `PRIORITY_ESCALATED`
- ผู้แจ้งตอบกลับและเปิดเรื่องอีกครั้งใน LIFF บนแอป LINE จริง
- การปิด Ticket อัตโนมัติผ่าน crontab จริง และหน้าบันทึกการใช้งานของรายการที่ไม่มีผู้ใช้

### Leave

- [ ] บน Android และ iPhone เครื่องจริง เปิด LIFF เลือก PDF และถ่ายภาพแนบในคำขอเดียวกันด้วยข้อมูลจำลอง ตรวจว่าผู้ยื่นอ่านทั้งสองไฟล์ได้
- [ ] บนอุปกรณ์ทั้งสอง เปิดในฐานะผู้อนุมัติผ่าน LIFF โดยไม่มี Dashboard session ตรวจข้อความไทยและภาพสแกนทุกหน้า ทดลองขยาย 200% เลื่อนแนวนอน ย่อ 100% และสลับไฟล์ ตรวจซ้ำใน Dashboard

- ปฏิทินเลือกวันลาและหน้าตรวจสอบในแอป LINE บน Android และ iPhone ทั้งด้วยการแตะและแป้นพิมพ์
- คำขอที่คร่อมวันหยุด ครึ่งวัน และเกินสิทธิ์ กับปฏิทินวันหยุดจริงของปีปัจจุบันและปีถัดไป
- ปฏิทินเปลี่ยนรุ่นระหว่างทบทวน และเครือข่ายขาดหลังส่ง: เหตุผลและไฟล์ยังอยู่ และส่งซ้ำแล้วไม่ได้คำขอที่สอง
- อนุมัติ ยกเลิก และแจ้งไม่ได้ใช้วันลาหลังปฏิทินเปลี่ยน: ยอดที่หักและคืนตรงกับที่บันทึก และรายงานตรงกับ Excel
- ผู้ยื่นเพิ่มเหตุผลพิเศษในคำขอที่รออนุมัติ แล้วผู้อนุมัติลองอีกครั้ง
- ยอดลาสะสมเดิม: เพิ่ม แก้ไข และดูประวัติด้วยบัญชีที่ได้สิทธิ์
- รายงานการลาทั้งองค์กรด้วยบัญชีที่ได้ขอบเขต `ALL` และความเร็วกับข้อมูลจริง

### Stock

- การ์ดเบิกวัสดุ การเลือกตัวเลือก พรีวิวรูป และตะกร้าบนจอสัมผัสจริง
- ภาพรวมรายงาน Stock ด้วยสิทธิ์จริงของ production และความเร็วกับข้อมูลจริง

### LINE Rich Menu และข้อความ

- เมนูที่แสดงในแชต LINE จริง การแตะทั้งสี่ช่อง เมนูรายบุคคลที่ทับเมนูหลัก และขั้นตอนย้อนกลับ
- `npm run line:flex:validate-contract` ด้วย access token ที่ใช้ได้
- อีเมลใน Outlook และ Gmail และข้อความ LINE บน Android และ iPhone ตามรายการใน [การแจ้งเตือน](../integrations/notifications.md#manual-acceptance)
