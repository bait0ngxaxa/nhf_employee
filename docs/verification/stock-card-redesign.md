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
| 5. `e748f2f4` `docs: record CI for stock card redesign` | บันทึกฉบับนี้ |
| 6. `a2b07a85` `fix(stock): keep the variant dialog off the screen edges` (หลัง review) | `StockVariantPickerDialog.tsx` |
| 7. `94de4356` `fix(stock): give clamped titles room for Thai marks` (หลัง review) | `StockBrowseGrid.tsx`, `StockVariantPickerDialog.tsx` |
| 8. `e224319e` `fix(stock): keep the preview open when its image is clicked` (หลัง review) | `StockVariantPickerDialog.tsx`, `StockVariantPickerDialog.test.tsx` |
| 9. `docs: update stock card records after review` | เอกสารสองฉบับ |

## รายละเอียดที่ต่างจาก brief

- วงโฟกัสของรูปการ์ดเป็น inset ตาม brief แต่วาดบน overlay แทนตัวปุ่ม เพราะรูปจะทับวงที่อยู่บนปุ่ม
- `line-clamp-2` ของชิปหมวดหมู่อยู่ใน span ชั้นใน เพราะภาพจริงแสดงเศษบรรทัดที่สามใน padding
- ปุ่มขยายใน dialog ต่ำกว่า `md` ขนาด 24px (การ์ดและ `md` ขึ้นไป 32px) เพื่อไม่ให้บังรูปขนาด 64px
- แถวที่หมดแต่กำลังดูอยู่ใช้กรอบแบบ active เพื่อให้รู้ว่ารูปเป็นของแถวใด

## Tests

| ไฟล์ | กรณี |
| --- | --- |
| `StockBrowseGrid.test.tsx` (7 ใหม่) | หมวดหมู่อยู่นอกปุ่มรูปและมี icon ขยาย; เปิดพรีวิวและปิดด้วย Esc; ไม่มีรูป; "มี N ตัวเลือก" เปิด picker; ตัวเลือกเดียวเพิ่มตรงและแถบในรายการเบิก; ปุ่มวัสดุหมดไม่มี icon; รอจ่ายแสดงเฉพาะเมื่อมากกว่า 0 |
| `StockVariantPickerDialog.test.tsx` (+5) | ชิปสรุปเปลี่ยนตาม "เลือก", + และ −; คลิกแถวเปลี่ยนรูป และแถวที่หมดไม่มี class `opacity-*`; กดรูปในพรีวิวแล้วพรีวิวและ dialog ยังเปิด; กดฉากหลังปิดเฉพาะพรีวิว; Esc ปิดพรีวิวก่อนแล้วจึงปิด dialog (commit 8) |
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
| หลัง review: `npm run test -- modules/stock/presentation/dashboard` และ `npm run test -- modules/stock/__tests__` | 19 files, 127 tests และ 23 files, 212 tests ผ่าน |
| หลัง review: `npm run lint:strict`, `npm run typecheck`, `npm run architecture:check` | ผ่านทั้งหมด |

## GitHub CI

### หลัง review

Run ล่าสุดของโค้ด: [50243892196](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50243892196) · SHA ที่ทดสอบ: `e224319ebb322eb7ff0c8549f5216b0310ccf2f2` (commit 8)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 503 files, 5905 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ยืนยันแล้ว |
| Production Build | success |

commit 9 เปลี่ยนเฉพาะเอกสาร ผล CI ของ HEAD สุดท้ายตรวจบน PR #48

### ก่อน review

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

Run ของ commit 5: [50241336594](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50241336594) · `e748f2f48925991d3d3d22d1585ed1a2e517afaf` — ผ่านครบ 4 job (Unit Tests 503 files, 5902 tests)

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
- ที่ 209px ชื่อยาวเกิน 2 บรรทัดมีเศษบรรทัดที่สามโผล่เล็กน้อยใต้ชื่อ เดิมบันทึกว่ามาจาก `min-h-11` ซึ่งไม่ถูกต้อง สาเหตุคือ line height แน่นจนสระบนและวรรณยุกต์ของบรรทัดที่สามล้นขึ้นมา แก้แล้วใน commit 7

### Dialog (สว่างและมืด)

| จอ | ขนาด dialog | ผล |
| --- | --- | --- |
| 375×812 | 343×780 | คอลัมน์เดียว ไม่ล้น |
| 768×1024 | 768×792 | สองคอลัมน์ ไม่ล้น; ตอนนั้น dialog กว้างเต็มจอ แก้แล้วใน commit 6 (ดู [รอบแก้หลัง review](#รอบแก้หลัง-review)) |
| 1280×800 | 900×721 | สองคอลัมน์ ไม่ล้น |

- ชื่อตัวเลือกยาวขึ้นบรรทัดใหม่ และแถวที่หมดมี opacity 1
- Tab ต่อจากรูปไปตามลำดับแถว: ชื่อ → เลือก → − (เมื่อกดได้) → +
- Esc ครั้งแรกและคลิกฉากหลังปิดเฉพาะพรีวิว; Esc ครั้งถัดไปปิด dialog

### พรีวิว

- จาก dialog: รูปสูง 900×2400 ที่ 375, 768 และ 1280px; จากการ์ด: รูปกว้าง 2400×900 ที่ 375 และ 1280px (สว่างและมืด) รูปอยู่ในจอและไม่เสียสัดส่วน
- จากการ์ด: คลิกที่รูปไม่ปิด; คลิกฉากหลังปิด (รอบนี้ไม่ได้ทดสอบคลิกที่รูปเมื่อเปิดจาก dialog ซึ่งพบปัญหาภายหลัง)

### รอบแก้หลัง review

harness แบบเดิม วัดก่อนแก้ (`e748f2f4`) และหลังแก้ทั้งสามข้อ

**ขอบ dialog (commit 6)** CSS ที่ Tailwind สร้าง: `max-width: min(720px, calc(100% - 2rem))` และ `max-width: min(900px, calc(100% - 2rem))`

| จอ | ก่อน: กว้าง / ขอบแต่ละข้าง | หลัง: กว้าง / ขอบแต่ละข้าง |
| --- | --- | --- |
| 640px | 640 / 0 | 608 / 16 |
| 700px | 700 / 0 | 668 / 16 |
| 768px | 768 / 0 | 736 / 16 |
| 931px | 900 / 15.5 | 899 / 16 |
| 1280px | 900 / 190 | 900 / 190 |

**เศษบรรทัดที่สาม (commit 7)** นับพิกเซลสีเข้มใน 6 แถวล่างสุดของกรอบชื่อ ใช้ชื่อที่ทุกคำขึ้นต้นด้วยพยัญชนะที่มีสระบนและวรรณยุกต์ ("ที่นี่ที่นั่น…") และชื่อเครื่องพิมพ์ฉลาก

| ตำแหน่ง | ก่อน | หลัง |
| --- | --- | --- |
| การ์ด 209px ที่จอ 1280px (5 ชื่อที่ถูกตัด) | พบทุกชื่อ สูงสุด 29px ต่อแถว | 0 ทุกชื่อ |
| ชื่อใน dialog ที่ 375px | 18px | 0 |
| ชื่อใน dialog ที่ 700px | 4px | 0 |

การ์ดทั้ง 8 ใบสูง 427px เท่ากัน แถวคงเหลือ (299px) และปุ่ม (366px) ตรงกันทุกใบ

**คลิกรูปในพรีวิวที่เปิดจาก dialog (commit 8): ทำซ้ำได้** ผลเหมือนกันที่ 375 และ 1280px

| การกระทำ | ก่อน | หลัง |
| --- | --- | --- |
| คลิกรูป หรือแถบชื่อ | พรีวิวปิด | พรีวิวและ dialog ยังเปิด |
| คลิกฉากหลัง หรือปุ่มปิด | ปิดเฉพาะพรีวิว | ปิดเฉพาะพรีวิว |
| Esc ครั้งแรก / ครั้งที่สอง | ปิดพรีวิว / ปิด dialog | เหมือนเดิม |
| คลิกนอก dialog เมื่อไม่มีพรีวิว | ปิด dialog | เหมือนเดิม |
| แตะรูป หรือแถบชื่อ (touch) | ไม่ได้วัด | พรีวิวและ dialog ยังเปิด |
| แตะฉากหลัง หรือปุ่มปิด (touch) | ไม่ได้วัด | ปิดเฉพาะพรีวิว |

- ต่างจาก brief: guard ที่ดูเฉพาะ `previewImageUrl` ยังทำให้การแตะฉากหลังปิดทั้งพรีวิวและ dialog จึงตรวจ element ที่ถูกกดเพิ่ม
- ลองถอด guard ออก test "กดรูป" ล้มตามคาด แต่ jsdom ไม่จำลองลำดับของการแตะฉากหลัง เคสนั้นจึงยืนยันด้วย harness เท่านั้น (จำลอง touch ใน Chrome ไม่ใช่อุปกรณ์จริง)
- ยืนยัน `onInteractOutside` ("Can be prevented") จากซอร์ส `@radix-ui/react-dialog` 1.1.15 และ `react-dismissable-layer` 1.1.11 ที่ติดตั้งในโครงการ ไม่ได้ตรวจผ่าน Context7 เพราะใช้งานไม่ได้ในรอบนี้; `components/ui/dialog.tsx` ส่ง prop ต่อผ่าน `{...props}`

## งานที่แยกทำภายหลัง

โฟกัสคีย์บอร์ดของพรีวิวที่เปิดจาก dialog และ test ที่ไม่เสถียรของโมดูล IT ดู [docs/engineering/stock-card-redesign.md](../engineering/stock-card-redesign.md#งานที่แยกทำภายหลัง)
