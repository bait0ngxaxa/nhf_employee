# การตรวจสอบ Leave holiday sync

- รัน `npm run test -- modules/leave/infrastructure/holidays modules/leave/server/holiday-reference-api.test.ts modules/leave/presentation/holiday-display.test.ts __tests__/api/leave-holiday-routes.test.ts` เพื่อตรวจ fixture ไทยและอังกฤษ การตรวจแหล่งข้อมูล hash เวลาไทย และ API เดิมโดยไม่เรียก Google จริง
- รัน `npm run test:integration:mysql` ตาม [คู่มือ CI](../engineering/GITHUB_ACTIONS_CI.md) ตรวจ migration ในฐานชั่วคราว การแข่งขันสอง connection, rollback เมื่อ identity ซ้ำ, ประวัติ A → B → A, การล้มเหลวบางปี และการอ่านโดยไม่เขียน ตรวจผล cleanup ทุกครั้ง
- ยืนยัน regression การลาและรายงานด้วย CI ทั้งสี่งานที่ SHA เดียวกัน การตรวจบนเครื่องจริงและการตั้งเวลาเป็นขั้นตอนแยกตาม [คู่มือ deploy](../operations/production-deployment.md#leave-holiday-sync)

- ตรวจขอบเขตเวลา 48 ชั่วโมงและอีก 1 มิลลิวินาที รวมถึง FAILED และ RUNNING ที่มีข้อมูลเก่า ตรวจว่า status แสดงอายุจาก verifiedAt และไม่แก้สถานะ
- จำลอง hash ผิด รายการหาย และชื่อเปลี่ยนเฉพาะใน disposable MySQL ตรวจว่า dry-run ไม่เขียน การกู้คืนข้ามรุ่นเก่าทั้งหมดแม้ตัวชี้หาย การแข่งขันระหว่างสอง connection มีผู้เผยแพร่เพียงรายเดียว และ rollback รักษาประวัติเดิม

## วันลาสุทธิ

ตรวจด้วย `npm run test -- modules/leave/domain modules/leave/presentation __tests__/api/leave-request.test.ts`, `npm run test:integration:mysql`, `node scripts/check-leave-calendar.mjs` และ `node scripts/check-leave-holiday-calendar.mjs` สคริปต์เบราว์เซอร์ต้องมี Puppeteer และ Chrome ระบุ CHART_BROWSER_PATH ได้

- ตรวจปีปัจจุบันและปีถัดไปก่อนเปิดใช้งาน เลือกวันหยุดและเปิดรายละเอียดด้วยแป้นพิมพ์และจอสัมผัสทั้งสองช่องทาง
- ใช้ปฏิทินทดสอบที่มีวันหยุด 13–15 เมษายน 2570 เลือก 9–19 เมษายน ต้องได้ 4 วัน ตรวจครึ่งวันและยอดเกินสิทธิ์
- เปลี่ยนรุ่นระหว่างทบทวน ตรวจการเก็บไฟล์และเหตุผล ทดสอบเครือข่ายขาดหลังบันทึกและส่งซ้ำด้วยคีย์เดิม
- อนุมัติหลังเปลี่ยนรุ่น ตรวจยอดคืนเมื่อยกเลิกและไม่ได้ใช้วันลา เทียบรายงานรายเดือนกับ Excel รวมกรณีข้อมูลย้อนหลังเสีย ตรวจใน LINE บนอุปกรณ์จริงแยกจากการจำลอง
