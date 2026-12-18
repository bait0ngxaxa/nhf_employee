# NHF Employee — ปรับหน้าตาการ์ดเบิกวัสดุ, dialog ตัวเลือกย่อย และพรีวิวรูป

Base: `main` @ `ba8d6cf9`
Branch: `feat/stock-card-redesign` · PR: [#48](https://github.com/bait0ngxaxa/nhf_employee/pull/48)
วันที่ตรวจ: 18 ธันวาคม 2026
ขอบเขต: UI/style เท่านั้น ไม่เปลี่ยน business logic, API หรือข้อมูล; ไม่มีการ merge หรือ deploy รายละเอียดการออกแบบอยู่ใน [docs/engineering/stock-card-redesign.md](../engineering/stock-card-redesign.md)

## Commits และไฟล์ที่เปลี่ยน

ไฟล์ทั้งหมดอยู่ใน `modules/stock/presentation/dashboard/components/`

| Commit | ไฟล์ |
| --- | --- |
| 1. `e1035bc2` `feat(stock): redesign browse card` | `StockBrowseGrid.tsx`, `StockBrowseGrid.test.tsx` (ใหม่) |
| 2. `288472cc` `feat(stock): redesign variant picker dialog` | `StockVariantPickerDialog.tsx`, `StockVariantPickerDialog.test.tsx` |
| 3. `84d83c1b` `feat(stock): redesign image preview as a lightbox` | `StockImagePreviewSurface.tsx`, `StockImagePreviewSurface.test.tsx` (ใหม่) |
| 4. `3ae47c53` `docs: record stock card redesign` | เอกสารสองฉบับ |
| 5. `docs: record CI for stock card redesign` | บันทึกฉบับนี้ |

## รายละเอียดที่ต่างจาก brief

- วงโฟกัสของรูปการ์ดเป็น inset ตาม brief แต่วาดบน overlay แทนตัวปุ่ม เพราะรูปจะทับวงที่อยู่บนปุ่ม
- `line-clamp-2` ของชิปหมวดหมู่อยู่ใน span ชั้นใน เพราะภาพจริงแสดงเศษบรรทัดที่สามใน padding
- ปุ่มขยายใน dialog ต่ำกว่า `md` ขนาด 24px (การ์ดและ `md` ขึ้นไป 32px) เพื่อไม่ให้บังรูปขนาด 64px
- แถวที่หมดแต่กำลังดูอยู่ใช้กรอบแบบ active เพื่อให้รู้ว่ารูปเป็นของแถวใด

## Tests

| ไฟล์ | กรณี |
| --- | --- |
| `StockBrowseGrid.test.tsx` (7 ใหม่) | หมวดหมู่อยู่นอกปุ่มรูปและมี icon ขยาย; เปิดพรีวิวและปิดด้วย Esc; ไม่มีรูป; "มี N ตัวเลือก" เปิด picker; ตัวเลือกเดียวเพิ่มตรงและแถบในรายการเบิก; ปุ่มวัสดุหมดไม่มี icon; รอจ่ายแสดงเฉพาะเมื่อมากกว่า 0 |
| `StockVariantPickerDialog.test.tsx` (+2) | ชิปสรุปเปลี่ยนตาม "เลือก", + และ −; คลิกแถวเปลี่ยนรูป และแถวที่หมดไม่มี class `opacity-*` |
| `StockImagePreviewSurface.test.tsx` (3 ใหม่) | คลิกฉากหลังปิด; คลิกรูป กรอบรูป และชื่อไม่ปิด; ปุ่มปิดเรียก `onClose` หนึ่งครั้ง |

ไม่ได้แก้ test เดิม

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run test -- modules/stock/presentation/dashboard modules/stock/__tests__` | 42 files, 336 tests ผ่าน |
| `npm run lint:strict` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1588 files) |
| `npm run typecheck` | ผ่าน |
| ตรวจ `git diff` หา U+FFFD ก่อน commit | ไม่พบ |

## GitHub CI

Run ของโค้ด: [50239484148](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50239484148) · SHA ที่ทดสอบ: `84d83c1b8f74ec2c02b1afb8ff5b4e8d319cd033` (commit 3)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success |
| Full MySQL Integration | success |
| Production Build | success |

Run ของ commit 4 (เปลี่ยนเฉพาะเอกสาร): [50239495664](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50239495664) · `3ae47c535c20bdb3dcd234120f69a0a42e85b230` — Code Quality, Full MySQL Integration (29 files, 256 tests, cleanup ยืนยันแล้ว) และ Production Build success แต่ **Unit Tests failure** (5901 ผ่าน, 1 ล้ม)

- test ที่ล้ม: `modules/it/presentation/dashboard/email-request/EmailRequestForm.navigation.test.tsx` หาปุ่ม "ส่งคำร้องเดิมอีกครั้ง" ไม่พบ PR นี้ไม่ได้แก้ไฟล์ใดในโมดูล IT
- รันไฟล์นี้เดี่ยวในเครื่อง 5 ครั้ง ล้ม 1 ครั้งด้วยข้อผิดพลาดเดียวกัน จึงเป็น test ที่ไม่เสถียรอยู่เดิม
- สาเหตุที่น่าจะเป็นจากการอ่าน test: `waitFor` รอเพียงให้ `apiPost` ถูกเรียก แล้วหาปุ่มด้วย `getByRole` ทันทีโดยไม่รอให้ฟอร์มออกจากสถานะกำลังส่ง
- ไม่ได้แก้ใน PR นี้เพราะอยู่นอกขอบเขต ควรแก้ใน PR แยก

ผล CI ของ HEAD สุดท้าย (commit 5 เปลี่ยนเฉพาะไฟล์นี้) ตรวจบน PR #48

## การตรวจด้วยมือ (manual verification)

ไม่ได้เปิดแอปจริงเพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render **component จริง** จาก working tree ด้วย harness ชั่วคราวนอก repository (esbuild, `app/globals.css` และ Tailwind ของโครงการ, ฟอนต์ Noto Sans Thai, `SectionShell` จริง, พื้นที่ว่างแทน sidebar 256px / 288px, `next/image` แทนด้วย `<img>`) แล้วถ่ายภาพและวัดด้วย Chrome headless ข้อมูลและรูปเป็นข้อมูลสมมติ ยังไม่ได้ตรวจบนอุปกรณ์จริงหรือด้วย screen reader จริง

### การ์ด (สว่างและมืด)

ข้อมูล: อยู่ในรายการเบิก, หลายตัวเลือก, หมดและไม่มีรูป, เพิ่งเพิ่ม, หมวดหมู่ยาว, ชื่อยาว, ไม่มีคำอธิบาย, จำนวนหลายหลัก

| จอ | ความกว้างการ์ด | ผล |
| --- | --- | --- |
| 375px | 309px | ไม่ล้นแนวนอน |
| 768px | 333px | แถวคงเหลือและปุ่มตรงกันทุกแถวของ grid |
| 1280px เปิด sidebar | 209px | ตรงกันทุกแถว; แถบในรายการเบิกและจำนวนหลายหลักขึ้นบรรทัดใหม่ได้ |
| 1536px เปิด sidebar | 261px | ตรงกันทุกแถว |

- SKU ที่ยาวจน "มี N ตัวเลือก" ขึ้นบรรทัดใหม่จะทำให้แถวคงเหลือของการ์ดนั้นต่ำกว่าใบข้างเคียง แต่ปุ่มยังตรงกัน (ไม่ได้อยู่ในชุดข้อมูลที่วัด)
- วงโฟกัสจากคีย์บอร์ดมองเห็นบนรูป
- ที่ 209px ชื่อยาวเกิน 2 บรรทัดมีเศษบรรทัดที่สามโผล่เล็กน้อยใต้ชื่อ มาจาก `min-h-11` ของ `StockItemName` ซึ่ง brief ให้คงไว้

### Dialog (สว่างและมืด)

| จอ | ขนาด dialog | ผล |
| --- | --- | --- |
| 375×812 | 343×780 | คอลัมน์เดียว ไม่ล้น |
| 768×1024 | 768×792 | สองคอลัมน์ ไม่ล้น; dialog กว้างเต็มจอเพราะ `md:max-w-[900px]` |
| 1280×800 | 900×721 | สองคอลัมน์ ไม่ล้น |

- ชื่อตัวเลือกยาวขึ้นบรรทัดใหม่ และแถวที่หมดมี opacity 1
- Tab ต่อจากรูปไปตามลำดับแถว: ชื่อ → เลือก → − (เมื่อกดได้) → +
- Esc ครั้งแรกและคลิกฉากหลังปิดเฉพาะพรีวิว; Esc ครั้งถัดไปปิด dialog

### พรีวิว

- จาก dialog: รูปสูง 900×2400 ที่ 375, 768 และ 1280px; จากการ์ด: รูปกว้าง 2400×900 ที่ 375 และ 1280px (สว่างและมืด) รูปอยู่ในจอและไม่เสียสัดส่วน
- คลิกที่รูปไม่ปิด; คลิกฉากหลังปิด
