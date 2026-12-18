# NHF Employee — ชิปสถานะไม่ตัดบรรทัด และตารางคิว IT

Base: `main` @ `7cd02d41`
Branch: `fix/status-badge-nowrap` · PR: [#47](https://github.com/bait0ngxaxa/nhf_employee/pull/47)
วันที่ตรวจ: 18 ธันวาคม 2026
ขอบเขต: UI/style เท่านั้น ไม่เปลี่ยน business logic, API หรือข้อมูล; ไม่มีการ merge หรือ deploy รายละเอียดสาเหตุและการออกแบบอยู่ใน [docs/engineering/status-chip-wrapping.md](../engineering/status-chip-wrapping.md)

## การตัดสินใจ

- ชิปที่แสดงค่าจากชุดคำตายตัว (สถานะและ Priority ของ IT, สถานะการประเมิน, สถานะคำขอลาและเบิกวัสดุ) ไม่ตัดบรรทัด ส่วน badge ข้อความอิสระยังตัดได้ และไม่แก้ class พื้นฐานของ `components/ui/badge.tsx` (เจ้าของอนุมัติ)
- ตารางคิว IT ลดจาก 10 เป็น 8 คอลัมน์โดยรวมข้อมูลที่เกี่ยวข้อง ไม่ตัดข้อมูลทิ้ง; คง table layout แบบอัตโนมัติและ breakpoint `2xl`; ไม่ใช้ `table-fixed` หรือ `<colgroup>` (เจ้าของอนุมัติ)
- **ความกว้างจริงต่างจาก brief:** brief ประมาณพื้นที่ ~1184px แต่คิวอยู่ใน `SectionShell` (`border` + `lg:p-10`) และ `<main>` มี scrollbar แนวตั้ง 15px วัดจริงที่ 1536px เปิด sidebar ได้ 1085px ขณะที่ min-content ของ 8 คอลัมน์ด้วยข้อมูลกรณีแย่สุดเท่ากับ 1142px ได้แจ้งเจ้าของพร้อมทางเลือกที่วัดแล้ว รอบแรกเจ้าของเลือกคงตาม spec (`min-w-[1100px]`, padding `px-4`) ตารางจึงยังเลื่อนประมาณ 57px ที่ 1536px เปิด sidebar
- **หลัง review (commit 7):** เจ้าของให้แก้ให้พอดีที่ 1536px เปิด sidebar เพราะ 1536px คือจอ 1920×1080 ที่ scaling 125% ของ Windows ใช้ `px-3` ทุก `<th>`/`<td>` ของตาราง, หัวข้อ `min-w-40`, ตาราง `min-w-[1000px]` (ดู [ความกว้างขั้นต่ำและ padding](../engineering/status-chip-wrapping.md#ความกว้างขั้นต่ำและ-padding))
- **หลัง review (commit 6):** หัวข้อ Ticket เป็นข้อความอิสระที่อาจมีคำยาวตัดไม่ได้ (URL, path) ซึ่ง `break-words` ไม่ลด min-content จึงให้ลิงก์หัวข้อใช้ `[overflow-wrap:anywhere]` พร้อมพื้นขั้นต่ำ `min-w-*`; ชื่อคนยังใช้ `break-words` + `WordSafeName`
- test ของ component ระดับ `modules/it/presentation/` วางไว้ใน `modules/it/presentation/dashboard/` (`ITTicketBadges.test.tsx`, `WordSafeName.test.tsx`) เพราะ `vitest.config.ts` ค้นหา test `.tsx` ของ IT เฉพาะใน `dashboard/**` และ `liff/**` ทำตามแบบเดียวกับ `dashboard/ITTicketActivity.test.tsx` ที่ทดสอบ `../ITTicketActivity` และไม่แก้ config; test guard เป็น `.ts` จึงอยู่ที่ `modules/it/presentation/ticket-chip-ownership.test.ts` ได้ (project node ค้นหา `modules/it/**/*.test.ts`)
- `TicketAssignment` / `TicketCategory` ใช้ร่วมกันระหว่างตารางและการ์ดบนจอเล็ก จึงเพิ่ม prop `wordSafe` ที่ตารางใช้เท่านั้น การ์ดบนจอเล็กจึง render เหมือนเดิมทุกประการ

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `0b996c7f0467349fed43cf92c860a585f9d66598`

`fix(it): keep ticket status and priority chips on one line`

- `modules/it/presentation/ITTicketBadges.tsx` (ใหม่) — `ITTicketStatusBadge`, `ITTicketPriorityBadge`
- แทนชิปเดิม 5 จุดของสถานะและ 2 จุดของ Priority: `ITTicketOperatorQueue.tsx`, `ITTicketOperatorDetail.tsx`, `ITTicketSelfService.tsx`, `ITTicketDetail.tsx`, `liff/LiffITApp.tsx`; ลบ `TicketStatus` / `TicketPriority` ภายในไฟล์
- `ITTicketOperatorQueue.tsx` — `whitespace-nowrap` ให้ `TicketTriage` ทั้งสองแบบและ `<th>` ทุกช่องของตาราง
- `modules/it/presentation/dashboard/ITTicketBadges.test.tsx`, `modules/it/presentation/ticket-chip-ownership.test.ts` (ใหม่)

### Commit 2: `965ce97fb297100c59b8cf5e96c8611bf4ac7daa`

`fix(ui): keep request status badges on one line`

- `components/dashboard/shared/RequestStatusBadge.tsx` — เพิ่ม `shrink-0 whitespace-nowrap`; ลำดับ `cn` เดิม
- `__tests__/components/RequestStatusBadge.test.tsx` (ใหม่)

### Commit 3: `64521868aa0f14969f512628d0a2b0ea405f4ec8`

`fix(it): fit the operator queue table without horizontal scroll`

- `ITTicketOperatorQueue.tsx` — 8 คอลัมน์, `min-w-[1100px]`, `break-words` แทน `[overflow-wrap:anywhere]` ในเซลล์ข้อความของตาราง, ลบ `max-w-*` บน `<td>`, หัวข้อ `block min-w-48`, `isTicketAgeShown`, prop `wordSafe`
- `modules/it/presentation/WordSafeName.tsx` (ใหม่), `modules/it/presentation/dashboard/WordSafeName.test.tsx` (ใหม่)
- `__tests__/components/dashboard/it-ticket-operator.test.tsx` — เพิ่ม `describe("desktop table layout")` และแก้ assertion เดิมหนึ่งบรรทัด (ด้านล่าง)

### Commit 4: `91a82d8c080e22391dce9362607bd09a494e6d71`

`docs: record status chip and queue table layout`

- `DESIGN.md` (หัวข้อ Chips และ Thai-First Hierarchy Rule), `docs/engineering/status-chip-wrapping.md`, `docs/verification/status-chip-wrapping.md`

### Commit 5: `988558259aeb1dd4c923be4d345272b902704c5f`

`docs: record CI for status chip wrapping` — เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ (ผล CI ของ commit 4)

### Commit 6: `e5365fc3` (หลัง review)

`fix(it): break long tokens in queue ticket titles`

- `ITTicketOperatorQueue.tsx` — ลิงก์หัวข้อในตารางเพิ่ม `[overflow-wrap:anywhere]` (คง `block` และ `min-w-*`)
- `it-ticket-operator.test.tsx` — test ใหม่สำหรับลิงก์หัวข้อ และเปลี่ยน assertion "ไม่มี `[overflow-wrap:anywhere]` ในตาราง" ให้ตรวจเฉพาะเซลล์ผู้แจ้ง ผู้รับผิดชอบ และหมวดหมู่

### Commit 7: `9fb5758d057a81cd34cd7d976c428f5a19559986` (หลัง review)

`fix(it): fit the queue table at 1536px with the sidebar open`

- `ITTicketOperatorQueue.tsx` — ตารางบนจอกว้างเท่านั้น: `px-4` → `px-3` ทั้ง 8 `<th>` และ 8 `<td>`, หัวข้อ `min-w-48` → `min-w-40`, `min-w-[1100px]` → `min-w-[1000px]`
- `it-ticket-operator.test.tsx` — assertion ความกว้างตารางเป็น `min-w-[1000px]`

### Commit 8: commit ที่มีการแก้เอกสารรอบนี้

`docs: update status chip records after review`

- `docs/engineering/status-chip-wrapping.md`, `docs/verification/status-chip-wrapping.md`

## Tests

| ไฟล์ | กรณี |
| --- | --- |
| `modules/it/presentation/dashboard/ITTicketBadges.test.tsx` (11) | ทุกสถานะ (6) และทุก Priority (4) แสดงข้อความไทย มี `whitespace-nowrap`, `shrink-0`, `w-fit` และ class สีจาก style map; ข้อความยาวสุด "รอข้อมูลจากผู้แจ้ง" และ "P0 — วิกฤต" |
| `modules/it/presentation/ticket-chip-ownership.test.ts` (1) | ใน `modules/it/presentation` (ไม่นับ test) มีเพียง `ITTicketBadges.tsx` และ `dashboard/ticket-presentation.ts` ที่อ้างถึง `IT_TICKET_STATUS_STYLES` / `IT_TICKET_PRIORITY_STYLES` |
| `__tests__/components/RequestStatusBadge.test.tsx` (2) | ข้อความ "ยกเลิกหลังอนุมัติ" และ icon อยู่ใน badge ที่มี `whitespace-nowrap shrink-0`; `className="whitespace-normal"` ของผู้เรียก override ได้ |
| `modules/it/presentation/dashboard/WordSafeName.test.tsx` (3) | "ชณิชา พลายเถื่อน (แป้ง)" → 3 ส่วน `whitespace-nowrap` และข้อความเท่าเดิม; ช่องว่างเกิน/หัวท้ายเหลือช่องเดียว; ค่าส่วนเดียว → 1 ส่วน |
| `__tests__/components/dashboard/it-ticket-operator.test.tsx` (+5) | หัวคอลัมน์ 8 ช่องตามลำดับ มี `whitespace-nowrap` และตาราง `min-w-[1000px]` (เดิม `min-w-[1100px]` ก่อน commit 7); "ยังไม่ประเมิน" อยู่ในเซลล์เดียวกับชิป Priority; Ticket ที่เปิดอยู่มีอายุคำขอ (`aria-label` "อายุคำขอ …") ในเซลล์วันที่สร้าง และ Ticket ที่ปิดแล้วไม่มีอายุและไม่มี "—" ในเซลล์นั้น; ชื่อผู้แจ้งและผู้รับผิดชอบเป็นส่วน `whitespace-nowrap` ผ่าน `WordSafeName`, ข้อความตายตัวเป็น `whitespace-nowrap` และเซลล์ผู้แจ้ง ผู้รับผิดชอบ หมวดหมู่ใช้ `break-words` โดยไม่มี `[overflow-wrap:anywhere]` ทั้งเซลล์และ element ภายใน; ลิงก์หัวข้อมี `block`, `[overflow-wrap:anywhere]` และ `min-w-*` (commit 6); การ์ดบนจอเล็กยังแสดงการประเมิน อายุคำขอ และ "—" |

test เดิมที่แก้: `it-ticket-operator.test.tsx` บรรทัด `expect(screen.getAllByText("อารี ใจเย็น")).toHaveLength(2)` เปลี่ยนเป็น 1 และเพิ่มการตรวจเซลล์ในตารางด้วยชื่อที่เข้าถึงได้ เพราะ `getByText` จับเฉพาะข้อความของ element นั้นเอง เมื่อชื่อในตารางถูกแยกเป็นส่วน `whitespace-nowrap` จึงพบเฉพาะในการ์ด; assertion จำนวน "ยังไม่ประเมิน" (2) และอายุคำขอ (2) ยังผ่านโดยไม่แก้ เพราะข้อความเพียงย้ายเซลล์ test เดิมอื่น (`it-ticket-self-service.test.tsx`, `ITTicketOperatorDetail.test.tsx`, `LiffITApp.test.tsx`, `ticket-presentation.test.ts`) ผ่านโดยไม่แก้

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- <ITTicketBadges, ticket-chip-ownership, it-ticket-operator, it-ticket-self-service, ITTicketOperatorDetail, LiffITApp, ticket-presentation>` (หลัง commit 1) | 7 files, 135 tests ผ่าน |
| `npm run test -- __tests__/components/RequestStatusBadge.test.tsx modules/leave/presentation` (commit 2) | 36 files, 305 tests ผ่าน |
| `npm run test -- modules/stock/presentation/dashboard modules/stock/__tests__` (commit 2) | 40 files, 324 tests ผ่าน |
| `it-ticket-operator.test.tsx` ก่อนแก้ assertion (commit 3) | ล้ม 1 test ที่ `getAllByText("อารี ใจเย็น")` ได้ 1 แทน 2 ตามที่อธิบายข้างบน |
| `npm run test -- modules/it/presentation __tests__/components/dashboard __tests__/components/RequestStatusBadge.test.tsx modules/leave/presentation modules/stock/presentation/dashboard modules/stock/__tests__` (HEAD commit 3) | 114 files, 1012 tests ผ่าน |
| `npm run typecheck` | ผ่าน (exit 0) |
| `npm run lint:strict` | ผ่าน (exit 0) |
| `npm run architecture:check` | ผ่าน (1586 files) |
| `git grep -n "min-w-\[1420px\]" -- modules/it` | ว่าง |
| `git grep -n "function TicketStatus\|function TicketPriority" -- modules/it` | ว่าง |
| `git diff origin/main --stat` | เฉพาะไฟล์ในขอบเขต (14 ไฟล์ก่อน commit เอกสาร) |
| ตรวจ `git diff` หาอักขระเสีย (U+FFFD) ก่อนแต่ละ commit | ไม่พบ |
| ทดสอบ mutation: ลบ `[overflow-wrap:anywhere]` ออกจากลิงก์หัวข้อชั่วคราว แล้วรัน test หัวข้อ (commit 6) | test ใหม่ล้ม 1; คืนไฟล์แล้ว diff เหลือเฉพาะการแก้ของ commit 6 |
| `npm run test -- __tests__/components/dashboard/it-ticket-operator.test.tsx` (commit 6) | 49 tests ผ่าน |
| `npm run test -- modules/it/presentation __tests__/components/dashboard __tests__/components/RequestStatusBadge.test.tsx` (commit 7) | 39 files, 386 tests ผ่าน |
| `npm run typecheck`, `npm run lint:strict`, `npm run architecture:check` (commit 7) | ผ่านทั้งหมด (exit 0; architecture 1586 files) |
| CSS ที่ Tailwind 4.3.5 ของโครงการสร้าง | `.break-words { overflow-wrap: break-word }`, `.whitespace-nowrap { white-space: nowrap }`, `.min-w-48 { min-width: calc(var(--spacing) * 48) }` |

## GitHub CI

Run ล่าสุดของโค้ด: [50228386152](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50228386152) · SHA ที่ทดสอบ: `9fb5758d057a81cd34cd7d976c428f5a19559986` (commit 7)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 501 files, 5890 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-50228386152-1` และ `-probe`) |
| Production Build | success |

Run ก่อนหน้า: [50225494539](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50225494539) (`91a82d8c`, commit 4) และ [50226575633](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50226575633) (`98855825`, commit 5) ผ่านครบ 4 job

commit 8 เปลี่ยนเฉพาะเอกสาร ผล CI ของ HEAD สุดท้ายตรวจบน PR #47

## การตรวจด้วยมือ (manual verification)

ไม่ได้เปิดแอปจริงเพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render **component จริง** จาก working tree ด้วย Vite harness ชั่วคราว (นอก repository) ที่ใช้ `app/globals.css` และ Tailwind ของโครงการ ฟอนต์ `assets/fonts/NotoSansThai-Variable.ttf` และ mock `fetch` แล้วถ่ายภาพ/วัดด้วย Chrome headless (Windows, scrollbar แบบ classic) โครงหน้าจำลองชั้นของ dashboard จริง: sidebar `2xl:w-72` / `w-20`, `<main>` `2xl:p-8 overflow-y-auto` และ `SectionShell` จริง เทียบกับ `main` (`git archive origin/main`) ใน harness เดียวกัน

ข้อมูลกรณีแย่สุด: หัวข้อยาว, แผนก "ฝ่ายบริหารยุทธศาสตร์และพัฒนาระบบสุขภาพปฐมภูมิ", "P0 — วิกฤต", "รอข้อมูลจากผู้แจ้ง", "ปิดงานแล้ว", "ยังไม่ประเมิน", "ยังไม่มีผู้รับผิดชอบ", หมวดหมู่ที่ปิดใช้งาน, "ค้างไม่ถึง 1 วัน", ชื่อ "ชณิชา พลายเถื่อน (แป้ง)" / "ยิ่งยศ จิตรภักดี" / "สมศักดิ์ เจริญพรประเสริฐ" และหมวดหมู่ "อีเมล / Microsoft 365", "เครื่องพิมพ์ / อุปกรณ์ต่อพ่วง"

### ตารางคิว IT (`2xl`)

| จอ | พื้นที่ | ก่อน (`main`) | หลัง |
| --- | --- | --- | --- |
| 1920px | 1278px | ตาราง 1420px เลื่อน 142px, เห็น 8/10 คอลัมน์ | ตาราง 1278px **ไม่เลื่อน**, 8/8 คอลัมน์ |
| 1536px ย่อ sidebar | 1278px | เลื่อน 142px, 8/10 | **ไม่เลื่อน**, 8/8 |
| 1536px เปิด sidebar | 1085px | เลื่อน 335px, 7/10 | รอบแรก (commit 3): ตาราง 1142px เลื่อน 57px, 7/8; หลัง commit 7: **ไม่เลื่อน**, 8/8 |

- ก่อน: ชิปและข้อความตัดบรรทัดทุกจอ เช่น "P0 — \|วิกฤต", "รอข้อมูลจากผู้\|แจ้ง", "ยังไม่\|ประเมิน", "กำลังดำเนิน\|การ", "(ปิดใช้\|งาน)" และนามสกุล "เจริญพร\|ประเสริฐ"
- หลัง (ทุกจอ): ไม่มีชิป หัวคอลัมน์ หรือข้อความ `whitespace-nowrap` ใดตัดบรรทัด; ชื่อตัดเฉพาะระหว่างส่วนของชื่อ ไม่ตัดใน "พลายเถื่อน", "จิตรภักดี" หรือ "เจริญพรประเสริฐ"; ที่ 1920px และ 1536px ย่อ sidebar ทุกจุดตัดบรรทัดในหัวข้อและหมวดหมู่อยู่ที่ขอบคำ (เช่น "อีเมล / Microsoft \|365", "เครื่องพิมพ์ / \|อุปกรณ์ต่อพ่วง") ไม่มีการตัดกลางคำ
- ที่ 1536px เปิด sidebar คอลัมน์ใกล้ min-content จึงยังมีการตัดที่ขอบคำในพจนานุกรมภายในคำประสม "การเข้า\|ถึง" (หมวดหมู่ที่ปิดใช้งาน) และ "รหัส\|ผ่าน" (หัวข้อ) ทั้งก่อนและหลัง commit 7 แต่ไม่มีการตัดกลางคำแบบตัวอักษร
- `word-break: keep-all` (ใส่ด้วย CSS ชั่วคราวในตารางเดิม): จุดตัดบรรทัดเหมือนเดิมทุกจุด ไม่ช่วยภาษาไทย
- โหมดมืดที่ 1920px: สีชิปและข้อความเหมือนเดิม อ่านได้

### รอบแก้หลัง review (commit 6 และ 7)

ข้อมูลกรณีแย่สุดชุดเดิม และเปลี่ยนหัวข้อ #105 เป็น `เปิดลิงก์ไม่ได้ https://intranet.nhf.or.th/sharepoint/sites/finance/Shared%20Documents/report-2569.xlsx`

| ขั้น | จอ | ตาราง | เลื่อน | คอลัมน์ |
| --- | --- | --- | --- | --- |
| ก่อน commit 6 (`98855825`) | 1536px ย่อ sidebar (1278px) | 1504px, คอลัมน์หัวข้อ 586px | 226px | 6/8 |
| หลัง commit 6 | 1536px ย่อ sidebar, 1920px | 1278px | 0 | 8/8 |
| หลัง commit 7 | 1536px เปิด sidebar (1085px) | 1085px | 0 | 8/8 |
| หลัง commit 7 | 1536px ย่อ sidebar (1278px) | 1278px | 0 | 8/8 |
| หลัง commit 7 | 1920px (1278px) | 1278px | 0 | 8/8 |
| หลัง commit 7 ไม่มีหัวข้อ URL | 1536px เปิด sidebar | 1085px | 0 | 8/8 |

- min-content ของตาราง (วัดด้วย `width: min-content; min-width: 0` ชั่วคราว) หลัง commit 7 = 1046px ทั้งมีและไม่มีหัวข้อ URL จึงเหลือที่ว่าง 39px ที่ 1085px
- ทุกจอหลัง commit 7: ไม่มีชิป หัวคอลัมน์ หรือข้อความ `whitespace-nowrap` ใดตัดบรรทัด; ชื่อตัดเฉพาะระหว่างส่วนของชื่อ; URL ตัดภายในตัวเอง (เช่น "https://intranet.nhf.or.th/s\|harepoint/…" ที่ 1085px)
- โหมดมืดที่ 1536px เปิด sidebar: ชิปและข้อความอ่านได้ ไม่มีการเลื่อน

### พื้นผิวอื่น

| พื้นผิว | ความกว้าง | ผล |
| --- | --- | --- |
| คิว IT การ์ดบนจอเล็ก (ต่ำกว่า `2xl`) | 1280px | เหมือน `main` ยกเว้นชิปใช้ component ใหม่; ชิปบรรทัดเดียว |
| รายการคำขอของฉัน, รายละเอียด Ticket ของผู้แจ้ง, รายละเอียด Ticket ของเจ้าหน้าที่, LIFF รายการ, LIFF รายละเอียด | 320px | ชิปทุกตัวสูง 28px (บรรทัดเดียว) รวม "รอข้อมูลจากผู้แจ้ง" และ "P0 — วิกฤต"; ไม่มี element ใดเกินขอบ 320px และไม่มีชิปเกินการ์ด |
| LIFF รายการ โหมดมืด | 320px | ชิปบรรทัดเดียว สีอ่านได้ |
| รายละเอียดรายงานการลา (`LeaveReportDetail`) | 760–1100px | badge ทั้ง 4 สถานะบรรทัดเดียว รวม "ยกเลิกหลังอนุมัติ"; ที่ 760px ตาราง `min-w-2xl` เลื่อนในกรอบของตัวเองเหมือนเดิม |

หมายเหตุ: ที่ 320px ใช้ viewport 504px (ค่าต่ำสุดของ Chrome headless) และจำกัดความกว้างของ component เป็น 320px; Tailwind breakpoint ที่เล็กที่สุดคือ `sm` (640px) และไฟล์เหล่านี้ไม่มี breakpoint กำหนดเองต่ำกว่านั้น class แบบ responsive จึงเหมือนที่ 320px

`RequestStatusBadge`: ใน `main` ก็ไม่พบ badge ตัดบรรทัดกับข้อมูลรายงานการลาที่ทุกความกว้างที่ลอง (760–1100px) เพราะตารางไม่มีคอลัมน์ข้อความอิสระที่ยาวพอจะบีบคอลัมน์สถานะ commit 2 จึงเป็นการป้องกันตามกฎของชิปค่าตายตัว ไม่ใช่การแก้ปัญหาที่ทำซ้ำได้

ข้อจำกัดของการตรวจ: ไม่ได้ทดสอบบนแอปจริงที่เข้าสู่ระบบ บนจอสัมผัส หรือบนเบราว์เซอร์อื่นนอกจาก Chrome (Windows); harness จำลองชั้นของ dashboard ด้วย class เดียวกัน แต่ไม่ได้ render `DashboardLayoutClient` ทั้งหมด
