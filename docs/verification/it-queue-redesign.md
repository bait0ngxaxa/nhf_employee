# NHF Employee — คิวงาน IT แบบใหม่ (PR 1 จาก 4)

Base: `main` @ `c5e05244`
Branch: `feat/it-queue-redesign` · PR: [#55](https://github.com/bait0ngxaxa/nhf_employee/pull/55)
วันที่ตรวจ: 22 ธันวาคม 2026
ขอบเขต: มุมมอง จำนวน การค้นหา ตัวกรองใน URL แถวแบบกระชับ และป้ายของ `OPEN` ไม่เปลี่ยน mutation, state machine, การแจ้งเตือน, schema หรือลำดับของคิว; ไม่มีการ merge หรือ deploy การออกแบบอยู่ใน [docs/engineering/it-queue-redesign.md](../engineering/it-queue-redesign.md)

## Commits และไฟล์หลัก

| Commit | ไฟล์หลัก |
| --- | --- |
| 1. `2b284c28` `fix(it): label new tickets as awaiting pickup` | `contracts.ts`, `ticket-presentation.ts` และ test ที่ตรวจข้อความเดิม |
| 2. `4904168b` `feat(it): add queue views, counts and search` | `contracts.ts`, `domain/ticket-workflow.ts`, `application/ticket-queries.ts`, `ticket-query-repository.ts`, `ticket-presentation.ts` |
| 3. `b92f76a6` `feat(it): keep queue filters in the URL` | `operator-queue-url.ts`, `operator-queue-views.ts`, `useITOperatorQueue.ts`, `ITOperatorQueueSearch.tsx`, `ITWorkspace.tsx`, ลิงก์กลับใน `ITTicketOperatorDetail.tsx` |
| 4. `72c910a6` `feat(it): redesign the operator queue` | `ITTicketOperatorQueue.tsx`, `ITOperatorQueueViews.tsx`, `ITOperatorQueueToolbar.tsx`, `ITOperatorQueueList.tsx`, `operator-queue-filter-chips.ts` |
| 5. `docs: record the IT queue redesign` | เอกสารและภาพใน `docs/verification/it-queue-redesign/` |
| 6. `4aabe9ab` `fix(it): switch queue views without a server navigation` | `ITWorkspace.tsx` และ test |
| 7. `d30e7ab0` `fix(it): label times in mixed-status queue results` | `ITOperatorQueueList.tsx` และ test ใน `ITTicketOperatorQueue.test.tsx` |
| 8. `a8d71bee` `chore(it): update the workspace fixture queue payload` | `scripts/fixtures/workspace-header-responses.mjs` |
| 9. `docs: record the PR 55 review fixes` | เอกสารสองไฟล์ |

Commit 6–8 แก้ตามผล review ของ PR #55 ดู[หัวข้อท้ายเอกสาร](#การแก้ตามผล-review) ส่วนที่อยู่ก่อนหัวข้อนั้นบันทึกการตรวจของ commit 1–5

ไม่มีไฟล์ใต้ `prisma/`

## Tests

| ไฟล์ | สิ่งที่ตรวจ |
| --- | --- |
| `ticket-queries.test.ts` | `ACTIONABLE`; `me` เป็นผู้ใช้ที่ลงชื่อเข้าใช้และใช้ cursor ร่วมกับ ID จริง; `UNASSIGNED` + `me` ถูกปฏิเสธ; คำค้น เลข Ticket ขีดจำกัด และ cursor ที่ใช้กับคำค้นอื่น; ไม่มี query นับก่อนตรวจ read `ALL` |
| `ticket-workflow.integration.test.ts` | จำนวนทั้งห้าเท่ากับขนาดมุมมองจริงสำหรับเจ้าหน้าที่สองคน และเปลี่ยนตามสถานะและการมอบหมาย; ค้นหัวข้อไทย ชื่อ+นามสกุล ชื่อเล่น `#id` และแบ่งหน้าไม่ขาดไม่ซ้ำ |
| `operator-queue-url.test.ts`, `operator-queue-views.test.ts` | round trip, ค่าที่ผิดถูกตัดทิ้ง, หามุมมองได้ครบ |
| `ITWorkspace.test.tsx` | เขียนเฉพาะ key ของคิว, `push` / `replace`, คิวไม่ remount |
| `ITTicketOperatorQueue.test.tsx` (ใหม่) | การค้นหา การโหลดและ refresh มุมมอง ตัวกรอง ชิป หัวรายการ แถว เวลา และ empty state |
| `ITTicketOperatorDetail.test.tsx` | ลิงก์กลับคืนตัวกรอง หรือไปแท็บคิวเมื่อไม่มี |
| `ticket-presentation.test.ts` | parser ของ `viewCounts` และเวลาที่ผ่านไปที่ขอบ 1 นาที 1 ชั่วโมง 24 ชั่วโมง |

### Test เดิมที่แทนหรือเอาออก

| Test | เหตุผล |
| --- | --- |
| `renders operational identity and submits filters to the server` | ไม่มีปุ่มใช้ตัวกรองแล้ว; แทนด้วย `applies every select at once…` และ `shows the same facts…` |
| `shows eight columns in the agreed order` | เหลือ 4 คอลัมน์; แทนด้วย `groups one table body per priority under four column headers` |
| `stacks triage under the priority chip and age under the created date` | โครงแถวเปลี่ยน; แทนด้วย `shows the same facts…` และ `shows the time that matters in each view` |
| `breaks names only between their parts…`, `lets long tokens in the free-text title break…` | รวมเป็น `breaks names only between their parts and long titles anywhere above a minimum width` |
| `keeps triage and age in the mobile card list` | แทนด้วย `shows the same facts in the table and the cards` |
| `explains an empty awaiting-closure view` | แทนด้วย `explains an empty view` ครบหกมุมมอง |
| `counts awaiting closure only after read ALL is established` | แทนด้วย `runs no list or count query before read ALL is established` |
| `formats informational Ticket age…` | `formatITTicketAge` ถูกลบ; แทนด้วย test ของ `formatITTicketElapsed` |

test ของการแบ่งหน้า stale cursor และคำตอบที่มาช้ายังอยู่ใน `it-ticket-operator.test.tsx` ข้อความ "แสดง N รายการ" ในสอง test เปลี่ยนเป็นนับลิงก์ในตาราง เพราะมุมมองที่ไม่มีตัวกรองแสดงจำนวนทั้งหมดแทน

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run modules/it/presentation` | 33 files, 312 tests ผ่าน |
| `npx vitest run __tests__/components/dashboard/it-ticket __tests__/dashboard-it-compatibility-routes.test.tsx modules/it/application modules/it/domain` | 33 files, 448 tests ผ่าน |
| `npx eslint --max-warnings=0 modules/it __tests__/components/dashboard` | ผ่าน |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1616 files) |
| ค้นหา U+FFFD ใน diff ก่อนแต่ละ commit | ไม่พบ |

`npm run test:integration:mysql` รันในเครื่องนี้ไม่ได้เพราะไม่มี Docker ผลของ MySQL มาจาก CI เท่านั้น

## GitHub CI

Run: [51014447867](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/51014447867) · SHA ที่ทดสอบ: `72c910a636bb252736014d2aaa6678de368c4654` (commit 4; มีโค้ดครบทั้งหมด)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 511 files, 6122 tests ผ่าน |
| Full MySQL Integration | success — 30 files, 273 tests ผ่าน; cleanup ยืนยันแล้ว |
| Production Build | success |

commit 5 เปลี่ยนเฉพาะเอกสาร ผล CI ของ HEAD สุดท้ายตรวจบน PR #55

## การตรวจด้วยมือ (manual verification)

ไม่ได้เปิดแอปจริงเพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render **component จริง** (`DashboardLayoutClient`, `ITWorkspace`, `ITTicketOperatorDetail`) จาก working tree ด้วย harness ชั่วคราวนอก repository และตรวจด้วย Chrome headless ผ่าน DevTools Protocol ใช้ CSS และฟอนต์ Noto Sans Thai ของโครงการ ตัว router ของ Next แทนด้วย History API ที่หน่วง 80ms และ API ตอบด้วยข้อมูลสมมติ

### ความกว้างและแถวที่เห็น

ข้อมูลกรณีแย่สุด: หัวข้อที่มี URL ยาว ชื่อแผนกยาว `รอข้อมูลจากผู้แจ้ง`, `ยังไม่มีผู้รับผิดชอบ` และหมวดหมู่ที่ปิดใช้งาน

| จอ (เปิด sidebar) | container | รูปแบบ | min-content | เลื่อนแนวนอน | แถวที่เห็นเต็มในหน้าจอแรก | ภาพ |
| --- | --- | --- | --- | --- | --- | --- |
| 1440×900 | 1039px | ตาราง | 576px | ไม่มี | **4** | [สว่าง](it-queue-redesign/1440-light.png), [มืด](it-queue-redesign/1440-dark.png) |
| 1536×864 | 1087px | ตาราง | 576px | ไม่มี | 3 | [สว่าง](it-queue-redesign/1536-light.png), [มืด](it-queue-redesign/1536-dark.png) |
| 1920×1080 | 1280px | ตาราง | 576px | ไม่มี | 6 | [สว่าง](it-queue-redesign/1920-light.png), [มืด](it-queue-redesign/1920-dark.png) |
| 375×812 | 309px | การ์ด | – | ไม่มี | 0 (การ์ดแรกเริ่มที่ 661px) | [สว่าง](it-queue-redesign/375-light.png), [มืด](it-queue-redesign/375-dark.png), [หัวข้อยาว](it-queue-redesign/375-long-light.png) |
| บังคับ container 768px | 768px | ตาราง | 576px | ไม่มี | – | [สว่าง](it-queue-redesign/768-container-light.png) |

ชิปทุกอันสูง 28px (บรรทัดเดียว) ชื่อคนตัดเฉพาะระหว่างส่วน และปุ่ม ช่องค้นหา และ select ทุกตัวในคิวสูงอย่างน้อย 44px

### การทำงาน (1440×900)

- **ค้นหา → เปิด Ticket → กลับ:** คำค้น มุมมอง และตัวกรอง Priority กลับมาครบ ทั้งลิงก์กลับและปุ่ม Back การพิมพ์ไม่เพิ่มรายการใน history และช่องค้นหาไม่เสีย focus
- **พิมพ์แล้วเปลี่ยนมุมมองทันที:** กดมุมมองที่ 50–400ms หลังพิมพ์ ผลสุดท้ายมีทั้งมุมมองใหม่และคำค้นทุกครั้ง
- **Keyboard:** ลำดับ Tab คือ มุมมองทั้งหก → ค้นหา → ตัวกรองเพิ่มเติม → โหลดข้อมูลใหม่ → ชิป → ล้างทั้งหมด → แถว; Enter เปิดแผง ([ภาพ](it-queue-redesign/1440-panel-light.png)) และเปิด Ticket ([focus ของแถว](it-queue-redesign/1440-focus-row-light.png)); ล้างชิปแล้ว focus ไปชิปถัดไป และไปปุ่มตัวกรองเมื่อไม่มีชิปถัดไป
- **ตัวกรองและ empty state:** [ชิปของลิงก์ที่ไม่ตรงมุมมอง](it-queue-redesign/1440-chips-light.png), [ค้นหาไม่พบ](it-queue-redesign/1440-empty-search-light.png)
- **ลิงก์จากรายงาน:** เปิดลิงก์ทั้งหก (P0–P3, ยังไม่มีผู้รับผิดชอบ, ยังไม่ประเมิน) แล้วโหลดจนครบ จำนวน Ticket เท่ากับรายงาน (1, 2, 3, 26, 4, 12) ข้อมูลทั้งสองฝั่งมาจากชุดสมมติเดียวกัน จึงยืนยันลิงก์และตัวกรอง ไม่ใช่ SQL จริง

### ยังไม่ได้ตรวจ

- แอปจริงกับ session และฐานข้อมูลจริง (router จริงของ Next ตรวจแล้วใน[หัวข้อถัดไป](#การแก้ตามผล-review))
- อุปกรณ์จริง, screen reader จริง และ IME จริง (การ composition ตรวจด้วย unit test)

## การแก้ตามผล review

### คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run modules/it/presentation/dashboard/ITWorkspace.test.tsx modules/it/presentation/dashboard/ITTicketOperatorQueue.test.tsx` | 2 files, 44 tests ผ่าน |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน |
| `git grep -n "awaitingClosureCount" -- . ':!docs'` | ไม่พบ |
| ค้นหา U+FFFD ใน diff ก่อนแต่ละ commit | ไม่พบ |

ไม่ได้รัน `check-workspace-headers.mjs` หลังแก้ fixture

### GitHub CI

Run: [51018778659](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/51018778659) · SHA ที่ทดสอบ: `a8d71beea488f958b679a41cce40baf0eb5da1cb` (commit 8; commit โค้ดสุดท้าย)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 511 files, 6122 tests ผ่าน |
| Full MySQL Integration | success — 30 files, 273 tests ผ่าน; cleanup ยืนยันแล้ว |
| Production Build | success |

commit 9 เปลี่ยนเฉพาะเอกสาร ผล CI ของ HEAD สุดท้ายตรวจบน PR #55

### Router จริงของ Next

**ไม่ได้รันแอปจริงที่มี session และฐานข้อมูล** ใช้แอปชั่วคราวนอก repository ที่ build แบบ production ด้วย Next.js 16.4.5 ตัวเดียวกับโครงการ และใช้ `ITWorkspace`, `ITTicketOperatorDetail`, `DashboardLayoutClient` จริงกับ router, `Link` และ `useSearchParams` จริง หน้า `/dashboard/it` เป็น dynamic server component ที่หน่วง 600ms และ API ตอบข้อมูลสมมติหลัง 300ms ตรวจด้วย Chrome headless

กดมุมมอง "รอปิดงาน":

| | ก่อนแก้ (`5e565d84`) | หลังแก้ |
| --- | --- | --- |
| ปุ่มแสดงว่าเลือก และ skeleton ปรากฏ | 641ms | 22ms |
| แถวใหม่ปรากฏ | 953ms | 329ms |
| คำขอ `_rsc` ของหน้าคิว | 1 | 0 |
| คำขอรายการ | 1 | 1 |

หลังแก้ยังมีคำขอ `_rsc` ของ `/dashboard/it/queue/{id}` เมื่อแถวใหม่ปรากฏ เป็นการ prefetch ของ `Link` ในแถว ไม่ใช่การโหลดหน้าคิว และมีก่อนแก้เช่นกัน

- Back และ Forward คืนมุมมองและตัวกรองโดยไม่มีคำขอ `_rsc` ของหน้าคิว
- การพิมพ์ค้นหาไม่เพิ่มรายการใน history ส่งคำขอรายการครั้งเดียว และไม่เสีย focus
- เปิด Ticket แล้วกลับ ทั้งปุ่ม Back และลิงก์กลับ คืนมุมมอง ตัวกรอง Priority และคำค้น
- แท็บรายงานยังเปลี่ยนผ่าน router และ Back กลับมาที่คิวพร้อมตัวกรองเดิม

### คอลัมน์เวลาเมื่อไม่มีมุมมอง

วัดที่ `queueStatus=ALL` ด้วยข้อมูลกรณีแย่สุดเดิม และแทนค่าหนึ่งแถวด้วยวันที่ยาว `30 พ.ย. 2569`

| container | รูปแบบ | min-content | เลื่อนแนวนอน | ตัดภายในคำนำหรือค่า |
| --- | --- | --- | --- | --- |
| 1039px (จอ 1440) | ตาราง | 614px | ไม่มี | ไม่มี |
| บังคับ 768px | ตาราง | 614px | ไม่มี | ไม่มี |
| 309px (จอ 375) | การ์ด | – | ไม่มี | ไม่มี |

### เจ้าของต้องตรวจในแอปจริง

- กดมุมมองแล้วปุ่มและ skeleton ตอบสนองทันที และแท็บ Network ไม่มีคำขอ `_rsc` ของ `/dashboard/it`
- Back, Forward และการเปิด Ticket แล้วกลับ คืนมุมมองและตัวกรอง
