# การตรวจสอบ Leave holiday sync

- รัน `npm run test -- modules/leave/infrastructure/holidays modules/leave/server/holiday-reference-api.test.ts modules/leave/presentation/holiday-display.test.ts __tests__/api/leave-holiday-routes.test.ts` เพื่อตรวจ fixture ไทยและอังกฤษ การตรวจแหล่งข้อมูล hash เวลาไทย และ API เดิมโดยไม่เรียก Google จริง
- รัน `npm run test:integration:mysql` ตาม [คู่มือ CI](../engineering/GITHUB_ACTIONS_CI.md) ตรวจ migration ในฐานชั่วคราว การแข่งขันสอง connection, rollback เมื่อ identity ซ้ำ, ประวัติ A → B → A, การล้มเหลวบางปี และการอ่านโดยไม่เขียน ตรวจผล cleanup ทุกครั้ง
- ยืนยัน regression การลาและรายงานด้วย CI ทั้งสี่งานที่ SHA เดียวกัน การตรวจบนเครื่องจริงและการตั้งเวลาเป็นขั้นตอนแยกตาม [คู่มือ deploy](../operations/production-deployment.md#leave-holiday-sync)
