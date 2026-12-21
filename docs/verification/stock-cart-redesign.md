# NHF Employee — ปรับปุ่มตะกร้าและ drawer ตะกร้ารายการเบิก (แบบ A)

Base: `main` @ `7a086fc3`
Branch: `feat/stock-cart-redesign` · PR: [#54](https://github.com/bait0ngxaxa/nhf_employee/pull/54)
วันที่ตรวจ: 21 ธันวาคม 2026
ขอบเขต: UI ของ `StockBrowseCartBar.tsx` และ `StockBrowseCartPanel.tsx` เท่านั้น ไม่เปลี่ยน hook, store, API หรือตะกร้าใน LIFF; ไม่มีการ merge หรือ deploy รายละเอียดการออกแบบอยู่ใน [docs/engineering/stock-cart-redesign.md](../engineering/stock-cart-redesign.md)

## Commits และไฟล์ที่เปลี่ยน

ไฟล์ component อยู่ใน `modules/stock/presentation/dashboard/components/`

| Commit | ไฟล์ |
| --- | --- |
| 1. `9af0e24c` `feat(stock): clearer cart button` | `StockBrowseCartBar.tsx`, `StockBrowseCartBar.test.tsx` (ใหม่) |
| 2. `9596eb3b` `feat(stock): redesign cart drawer` | `StockBrowseCartBar.tsx`, `StockBrowseCartPanel.tsx`, `StockBrowseCartBar.test.tsx`, `StockBrowseCartPanel.test.tsx` (ใหม่) |
| 3. `533312e3` `docs: record stock cart redesign` | เอกสารสองฉบับและภาพใน `docs/verification/stock-cart-redesign/` |
| 4. `docs: record CI for stock cart redesign` | บันทึกฉบับนี้ |

## Tests

| ไฟล์ | กรณี |
| --- | --- |
| `StockBrowseCartBar.test.tsx` (7 ใหม่) | badge แสดง `cartSize` และข้อความแสดงทั้งสองจำนวน, ไม่มี "กดเพื่อเปิดตะกร้า" และไม่มี `aria-label`; คลิกเปิด dialog ชื่อ "ตะกร้ารายการเบิก"; Escape ไม่ปิด Sheet ขณะ `submitting`; Escape ในช่องจำนวนคืนค่าโดยไม่ปิด Sheet; Escape ที่อื่นยังปิด Sheet; bump เฉพาะเมื่อจำนวนชิ้นเพิ่ม (ไม่ตอน mount, ไม่ตอนลด); ไม่ bump เมื่อ `prefers-reduced-motion: reduce` |
| `StockBrowseCartPanel.test.tsx` (15 ใหม่) | หัว drawer เป็นชื่อและคำอธิบายของ Sheet, ไม่มีการ์ดสรุป / "ยกเลิกทั้งหมด" / "จำนวนที่เบิก:"; ชื่อย่อว่าง: ปุ่มกดได้ ไม่เรียก `onSubmit` แสดง error โฟกัสช่อง และพิมพ์แล้ว error หาย; มีชื่อย่อ: `onSubmit` หนึ่งครั้ง; − / + เรียก ∓1; disabled ที่ 1 และที่คงเหลือ พร้อม "เบิกครบจำนวนคงเหลือแล้ว"; พิมพ์ `30` จาก 12 → `(id, 18)`; Enter; `999` → clamp และ "เบิกได้สูงสุด 40 ตัว"; `0` และค่าว่างคืนค่าโดยไม่เรียก; Escape คืนค่า; แถวไม่มีคุณสมบัติไม่มีบรรทัดที่สอง และรูปสำรองไม่มีข้อความ; ถังขยะเรียก `onRemove`; dialog ล้างตะกร้าใช้ข้อความใหม่และยืนยันเรียก `onClear`; ขณะส่งทุก control disabled |

ไม่ได้แก้ test เดิม `StockBrowse.test.tsx` mock hook จึงไม่กระทบ

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run modules/stock/presentation/dashboard/components/StockBrowseCart` | 2 files, 22 tests ผ่าน |
| `npx vitest run modules/stock` | 49 files, 422 tests ผ่าน |
| `npm run lint:strict` | ผ่าน |
| `npm run typecheck` | ผ่าน |
| `npm run architecture:check` | ผ่าน (1607 files) |
| ตรวจ `git diff` หา U+FFFD ก่อนแต่ละ commit | ไม่พบ |
| `git diff main --stat` | เปลี่ยนเฉพาะ component สองไฟล์, test สองไฟล์ และเอกสาร |

## GitHub CI

Run: [50725233434](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/50725233434) · SHA ที่ทดสอบ: `533312e3182d8a14111032b0f3747c9673d9c1c2` (commit 3; มีโค้ดครบทั้งหมด)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 509 files, 6053 tests ผ่าน |
| Full MySQL Integration | success — 30 files, 272 tests ผ่าน; cleanup ยืนยันแล้ว |
| Production Build | success |

commit 4 เปลี่ยนเฉพาะบันทึกนี้ ผล CI ของ HEAD สุดท้ายตรวจบน PR #54

## การตรวจด้วยมือ (manual verification)

ไม่ได้เปิดแอปจริงเพราะต้องเข้าสู่ระบบและใช้ฐานข้อมูล จึง render **component จริง** จาก working tree ด้วย harness ชั่วคราวนอก repository แล้วถ่ายภาพและวัดด้วย Chrome headless ผ่าน DevTools Protocol (ความกว้างจอจำลองด้วย `Emulation.setDeviceMetricsOverride`, scale 2)

- esbuild bundle `StockBrowseCartBar` จริง; `next/image` แทนด้วย `<img>`
- CSS คือ `app/globals.css` ผ่าน `@tailwindcss/postcss` ของโครงการ และฟอนต์ Noto Sans Thai จาก build ของ Next
- ใส่ class `dashboard-app-shell` และแถบนำทางมือถือจำลองสูง 5rem ใต้ `lg`
- state ของตะกร้าเป็น `useState` ในหน้า harness ที่ clamp จำนวนแบบเดียวกับ hook ข้อมูลและรูปเป็นข้อมูลสมมติ

ยังไม่ได้ตรวจบนอุปกรณ์จริง ด้วย screen reader จริง หรือกับ `useStockBrowseCart` จริง

### ปุ่มตะกร้า

| ภาพ | ผล |
| --- | --- |
| [375 สว่าง](stock-cart-redesign/bar-375-light.png), [375 มืด](stock-cart-redesign/bar-375-dark.png) | เต็มความกว้าง มุม `rounded-2xl` อยู่เหนือแถบนำทางมือถือ; ไม่มีเส้นแบ่งก่อน "ดูตะกร้า" |
| [1280 สว่าง](stock-cart-redesign/bar-1280-light.png), [1280 มืด](stock-cart-redesign/bar-1280-dark.png) | กว้างตามเนื้อหา ทรง pill มีเส้นแบ่งก่อน "ดูตะกร้า" |

### Drawer

| จอ | ภาพ | ผล (วัดจาก DOM) |
| --- | --- | --- |
| 375×812 | [สว่าง 1](stock-cart-redesign/drawer-375-light-1items.png), [สว่าง 6](stock-cart-redesign/drawer-375-light-6items.png), [มืด 1](stock-cart-redesign/drawer-375-dark-1items.png), [มืด 6](stock-cart-redesign/drawer-375-dark-6items.png) | กว้าง 375px ไม่ล้นแนวนอน |
| 1280×800 | [สว่าง 1](stock-cart-redesign/drawer-1280-light-1items.png), [สว่าง 6](stock-cart-redesign/drawer-1280-light-6items.png), [มืด 1](stock-cart-redesign/drawer-1280-dark-1items.png), [มืด 6](stock-cart-redesign/drawer-1280-dark-6items.png) | กว้าง 480px |

- 6 รายการ: รายการเลื่อนได้ (`scrollHeight > clientHeight`) ทั้งสองจอ เลื่อนรายการลงสุด (`scrollTop` 470) แล้วหัว drawer ยังอยู่ที่ top 0 และ footer ยังอยู่ ([ภาพ](stock-cart-redesign/drawer-375-light-6items-scrolled.png))
- 1 รายการ: รายการไม่เลื่อน footer อยู่ล่างสุด
- ชื่อยาวขึ้นบรรทัดใหม่ สระและวรรณยุกต์ไม่ถูกตัด; ที่ 375px ข้อความคงเหลือขึ้นบรรทัดใต้ stepper, ที่ 480px อยู่บรรทัดเดียวกัน
- ปุ่ม "ล้างตะกร้า" และปุ่มปิดอยู่แนวเดียวกันและไม่ทับกัน

### State

| State | ภาพ | ผล |
| --- | --- | --- |
| ชื่อย่อว่างแล้วกดยืนยัน | [สว่าง](stock-cart-redesign/state-error-375-light.png), [มืด](stock-cart-redesign/state-error-375-dark.png) | กรอบแดง ข้อความ error พร้อม icon; focus อยู่ที่ `stock-project-code` และ `aria-invalid="true"` |
| พิมพ์ 999 (คงเหลือ 40) | [สว่าง](stock-cart-redesign/state-clamp-375-light.png), [มืด](stock-cart-redesign/state-clamp-375-dark.png) | จำนวนเป็น 40, หัวเป็น "รวม 45 ชิ้น", แสดง "เบิกได้สูงสุด 40 ตัว" และ + disabled |
| เบิกครบคงเหลือ | [สว่าง](stock-cart-redesign/state-limit-375-light.png) | "เบิกครบจำนวนคงเหลือแล้ว" และ + disabled |
| Dialog ล้างตะกร้า | [สว่าง](stock-cart-redesign/state-clear-375-light.png), [มืด](stock-cart-redesign/state-clear-375-dark.png) | ข้อความใหม่ครบ; focus แรกอยู่ที่ "ไม่ล้าง" |
| กำลังส่ง | [สว่าง](stock-cart-redesign/state-submitting-375-light.png), [มืด](stock-cart-redesign/state-submitting-375-dark.png) | ทุก control disabled, ปุ่มแสดง spinner และ "กำลังส่งคำขอเบิก…"; focus อยู่ที่ปุ่มปิด |

### Keyboard (1280×800, กดปุ่มจริงผ่าน `Input.dispatchKeyEvent`)

- เปิด drawer แล้ว focus แรกอยู่ที่ "ล้างตะกร้า" ลำดับ Tab (2 รายการ, รายการที่ 2 เบิกครบ): ถังขยะ 1 → − 1 → ช่องจำนวน 1 → + 1 → ถังขยะ 2 → − 2 → ช่องจำนวน 2 → ช่องชื่อย่อ → ยืนยัน → ปิดตะกร้า → ล้างตะกร้า → วนกลับ (+ 2 ข้ามเพราะ disabled)
- พิมพ์ 30 แล้วกด Enter: ช่องเป็น 30 และหัวเป็น "1 รายการ · รวม 30 ชิ้น"; drawer ยังเปิด
- พิมพ์ 30 แล้วกด Escape: ช่องกลับเป็น 12 ไม่มีการเปลี่ยนจำนวน focus ออกจากช่อง และ drawer ยังเปิด; กด Tab ต่อ focus กลับเข้า drawer
- กดยืนยันโดยชื่อย่อว่าง: focus ย้ายไปช่องชื่อย่อ (ดู state ด้านบน)

### ยังไม่ได้ตรวจ

- การเคลื่อนไหว bump ไม่ได้บันทึกเป็นภาพ ตรวจด้วย unit test เท่านั้น
- อุปกรณ์จริง, iOS safe-area จริง และ screen reader จริง
