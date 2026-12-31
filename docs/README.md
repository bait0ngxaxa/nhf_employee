# ดัชนีเอกสาร

เอกสารอธิบายระบบปัจจุบัน ถ้าเอกสารกับโค้ดไม่ตรงกัน **ให้ถือโค้ดเป็นหลัก** แล้วแก้เอกสารใน PR เดียวกัน กฎการเขียนเอกสารอยู่ใน [AGENTS.md](../AGENTS.md#repository-documents) ประวัติของงานเก่าอยู่ใน Git และ PR

## เริ่มต้น

- [README โครงการ](../README.md): ติดตั้งและรันในเครื่อง
- [AGENTS.md](../AGENTS.md): กฎที่ต้องทำตามก่อนแก้โค้ดหรือส่ง PR
- [Context](../CONTEXT.md): ความหมายของคำในงาน อ่านก่อนตั้งชื่อหรือเขียนข้อความ
- [Product](../PRODUCT.md): ผู้ใช้และเป้าหมายของระบบ
- [Design](../DESIGN.md): สี ตัวอักษร component และถ้อยคำบนหน้าจอ
- [Agent notes](./agents/): วิธีที่ agent ใช้เอกสารโดเมน issue และ label

## สถาปัตยกรรม

- [Module boundaries](./architecture/module-boundaries.md): อ่านก่อนแก้โมดูลใด ๆ เพื่อดูหน้าที่และกฎเฉพาะของโมดูล
- [Dependency rules](./architecture/dependency-rules.md): อ่านเมื่อ import ข้ามโมดูลหรือ architecture check ไม่ผ่าน
- [Authorization](./architecture/authorization.md): อ่านเมื่อเพิ่มหรือตรวจสิทธิ์ หรือเลือกผู้รับแจ้งเตือน
- [Auth and session](./architecture/auth-session.md): อ่านเมื่อแก้การเข้าสู่ระบบ เซสชัน รหัสผ่าน หรือการเชื่อม LINE
- [Runtime hardening](./architecture/runtime-hardening.md): อ่านเมื่อแก้ rate limit, retry, outbox หรือ CSRF
- [IT module design](./architecture/it-module-design.md): อ่านเมื่อแก้ Ticket หรือคำร้องพนักงานใหม่
- [Announcement ticker](./architecture/announcement-ticker.md): อ่านเมื่อแก้แถบประกาศ
- [XLSX exports](./architecture/xlsx-exports.md): อ่านเมื่อเพิ่มหรือแก้ไฟล์ Excel
- [Employee hire-date cutover](./architecture/employee-hire-date-migration.md): อ่านก่อนรัน cutover วันเริ่มงาน
- [ADRs](./adr/): เหตุผลของการตัดสินใจเรื่องการลา การแจ้งเตือน และการเก็บ audit log

## ฟีเจอร์และการเชื่อมต่อ

- [การแจ้งเตือน](./integrations/notifications.md): อ่านเมื่อเพิ่มเหตุการณ์ ช่องทาง หรือ template
- [การแจ้งเตือนของระบบลา](./features/leave-notifications.md): อ่านเมื่อแก้ผู้รับหรือเหตุการณ์ของการลา
- [หน้าวันลาของพนักงานและผู้อนุมัติ](./features/leave-pages.md): อ่านเมื่อแก้หน้าวันลาของฉันหรือหน้าผู้อนุมัติบน Dashboard หรือ LIFF
- [ปฏิทินวันหยุดและวันลาสุทธิ](./features/leave-holiday-reference.md): อ่านเมื่อแก้การนับวันลาหรือการซิงก์วันหยุด
- [ยอดลาสะสมเดิม](./features/leave-carry-credit.md): อ่านเมื่อแก้ยอดยกมา
- [รายงานการลา](./features/leave-reports.md): อ่านเมื่อแก้ตัวชี้วัด ขอบเขต หรือ Excel การลา
- [Stock analytics](./features/stock-analytics.md): อ่านเมื่อแก้รายงาน Stock

## Engineering

- [GitHub Actions CI](./engineering/GITHUB_ACTIONS_CI.md): อ่านเมื่อ CI ไม่ผ่าน หรือแก้ workflow และ integration test
- [Malformed JSON contract](./engineering/JSON_BODY_CONTRACT.md): อ่านเมื่อเพิ่ม API ที่รับ JSON
- [Query performance](./engineering/query-performance.md): อ่านก่อนแก้ query ที่ช้าหรือเพิ่ม index
- [หน้าจอเปิดแอป](./engineering/app-launch-screen.md): อ่านเมื่อแก้หน้าต่ออายุเซสชันหรือหน้าโหลดหลัก
- [การเปลี่ยนหน้าในรายการ](./engineering/pagination-scroll.md): อ่านเมื่อเพิ่มรายการที่แบ่งหน้า
- [ชิปสถานะและการตัดคำไทย](./engineering/status-chip-wrapping.md): อ่านเมื่อแก้ตารางหรือป้ายสถานะ
- [คิวงาน IT](./engineering/it-queue-redesign.md): อ่านเมื่อแก้หน้าจอคิวหรือรายละเอียด Ticket
- [หน้าจัดการสิทธิ์](./engineering/permission-administration.md): อ่านเมื่อแก้หน้าจอให้หรือนำสิทธิ์ออก
- [ปฏิทินเลือกวันลา](./engineering/leave-date-picker-redesign.md): อ่านเมื่อแก้ฟอร์มขอลา
- [การ์ดเบิกวัสดุ](./engineering/stock-card-redesign.md) และ [ตะกร้าเบิกวัสดุ](./engineering/stock-cart-redesign.md): อ่านเมื่อแก้หน้าจอเบิกวัสดุ

## Production

ขั้นตอน deploy ทุกอย่างอยู่ใน runbook ฉบับเดียว เอกสารอื่นให้ลิงก์มาที่นี่ ไม่เขียนขั้นตอนซ้ำ

- [Production Deployment & LIFF Runbook](./operations/production-deployment.md): อ่านก่อน deploy, rollback, ตั้ง cron, เปลี่ยน Rich Menu หรือตั้งค่า LINE
- [Production Acceptance](./operations/production-acceptance.md): ผลตรวจ production และรายการที่ยังไม่ได้ตรวจกับเครื่องจริง
- [Storage and attachments](./operations/storage-and-attachments.md): อ่านเมื่อสำรอง กู้คืน หรือย้ายไฟล์แนบ
- [Cloudflare Tunnel](./operations/cloudflare-tunnel.md): อ่านเมื่อแก้เส้นทางเครือข่ายหรือปิด endpoint จากภายนอก
- [Routine reminder test](./operations/verification/routine-reminder.md): ขั้นตอนทดสอบการแจ้งเตือนงานประจำด้วยมือ
- [Leave special-reason audit remediation](./operations/leave-special-reason-audit-remediation.md): แผนที่ยังไม่ได้รัน และต้องขออนุมัติก่อน

## ข้อมูลอ้างอิงและผลที่สคริปต์เขียน

- [IT analytics chart smoke test](./testing/it-analytics-chart-smoke.md): วิธีตรวจกราฟ IT ในเบราว์เซอร์
- [IT analytics profile](./verification/it-analytics-performance/README.md): ผลที่ `scripts/profile-it-analytics.mjs` เขียน
- [Rich Menu previews](./verification/rich-menu-signature-blue/README.md): ภาพที่ `scripts/preview-nhf-rich-menu.ts` เขียน
- [Reference files](./reference/): ไฟล์ต้นทางของงานประจำ
