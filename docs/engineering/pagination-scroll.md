# การเลื่อนกลับไปต้นรายการเมื่อเปลี่ยนหน้า (pagination scroll)

ใช้เอกสารนี้เมื่อเพิ่มหรือแก้รายการที่มีการแบ่งหน้าใน Dashboard หรือ LINE LIFF

## ปัญหาและเหตุผล

ถ้าไม่ทำอะไร เมื่อกดเปลี่ยนหน้า ตำแหน่งจอจะค้างอยู่ที่แถบเปลี่ยนหน้าและผู้ใช้ต้องเลื่อนขึ้นเองเพื่อดูแถวแรก สาเหตุมีสามข้อ:

1. **การเปลี่ยนหน้าด้วย native History ไม่เลื่อนจอ** — บางรายการ (เช่น `updateStockUrl` ใน `modules/stock/presentation/dashboard/context/StockProvider.tsx`) เขียนสถานะหน้าลง URL ด้วย `window.history.pushState` / `replaceState` เอกสาร Next.js 16 (`node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md`) ระบุว่าวิธีนี้ sync กับ `useSearchParams` ข้อมูลจึงอัปเดต แต่การเลื่อนไปด้านบนเป็นพฤติกรรมของ `router.push` / `<Link>` (ค่าเริ่มต้น `scroll: true` ตาม `use-router.md`) ไม่ใช่ของ `pushState`
2. **การเปลี่ยนหน้าด้วย React state ไม่เลื่อนจอ** — รายการส่วนใหญ่ (Leave, LIFF) เก็บหน้าใน `useState` หรือ model hook การ render ใหม่ไม่ได้เปลี่ยนตำแหน่งการเลื่อน
3. **Dashboard เลื่อนใน `<main>` ไม่ใช่ document** — `components/dashboard/layout/DashboardLayoutClient.tsx` ล็อก shell ไว้ที่ `h-dvh` และ `<main id="main">` เป็น scroll container (`overflow-y-auto`) ตัวรีเซ็ตการเลื่อนที่มีอยู่ทำงานเฉพาะเมื่อเปลี่ยนเมนู (`selectedMenu`) ดังนั้น `window.scrollTo` จะไม่มีผล ส่วน LIFF เลื่อนที่ document ใต้ `LiffHeader` แบบ sticky

## ข้อตกลงการใช้งาน (contract)

- ใช้ `usePaginationScrollAnchor` (`hooks/usePaginationScrollAnchor.ts`) จาก **การกดตัวเปลี่ยนหน้าของผู้ใช้เท่านั้น** ส่ง `goToPage` ให้ `onPageChange` และให้ปุ่มก่อนหน้า/ถัดไปเรียก `goToPage(currentPage ± 1)` hook จะ clamp หน้าให้อยู่ในช่วง ถ้าหน้าไม่เปลี่ยนจะไม่ทำอะไร จากนั้นวัดก่อนว่าด้านบนของ anchor (ลบด้วย `scroll-margin-top` ของ anchor เอง) อยู่ในพื้นที่ที่มองเห็นของ scroll container หรือไม่ แล้วจึงเรียก callback และ **เลื่อนจอเฉพาะเมื่อด้านบนของ anchor มองไม่เห็น** ด้วย `scrollIntoView({ block: "start" })` (เป็น `"auto"` เมื่อ `prefers-reduced-motion: reduce`) การวัดทำครั้งเดียวก่อนเปลี่ยนหน้า จึงสะท้อนสิ่งที่ผู้ใช้เห็นตอนกด ถ้าวัด anchor ไม่ได้ (`getBoundingClientRect()` กว้างและสูงเป็น 0 เช่นยังไม่ถูก layout, `display: none` หรือ jsdom) จะเลื่อนจอ รายละเอียดอยู่ในหัวข้อ “การตัดสินใจ” ด้านล่าง
- ห้ามเลื่อนจอจาก setter ของ model/provider, effect ที่ผูกกับค่าหน้า, การรีเซ็ตเป็นหน้า 1 เมื่อค้นหา/กรอง, การ clamp เมื่อรายการหดลง หรือ Back/Forward การเปลี่ยนหน้าเหล่านี้ต้องไม่ดึงจอ
- ไม่ย้าย focus: focus อยู่ที่ปุ่มที่กด จึงกดถัดไปด้วยคีย์บอร์ดซ้ำได้
- **คงแถวเดิมไว้ระหว่างโหลดหน้าอื่น** (จางลงและมี `aria-busy`) ถ้าแทนรายการด้วย skeleton หน้าจะเตี้ยลง การเลื่อนแบบ smooth จึงหยุดผิดตำแหน่ง และปุ่มที่กดหายไปพร้อม focus รายการ IT ทั้งสาม (`ITTicketSelfService`, `LiffITApp`, `EmailRequestHistory`) ใช้ `modules/it/presentation/useITPagedList.ts` ร่วมกัน: ยอดรวมและปุ่มเปลี่ยนหน้าอยู่ตลอด เลขหน้าคือหน้าที่ขอ และเมื่อโหลดไม่สำเร็จแสดงข้อผิดพลาดแทนแถวเดิม ไม่ให้แถวเดิมดูเหมือนเป็นหน้าใหม่ ปุ่มที่หน้าแรกและหน้าสุดท้ายของรายการเหล่านี้ใช้ `aria-disabled` เพราะ `disabled` ทำให้ปุ่มที่เพิ่งกดเสีย focus
- **ตำแหน่ง anchor** คือด้านบนของ section ของรายการนั้นเอง ได้แก่ element ที่ครอบหัวข้อ section (ถ้ามีหัวข้ออยู่เหนือรายการโดยตรง) ตัวกรอง/แถบเครื่องมือ และผลลัพธ์ ห้ามใช้หัวหน้าเพจหรือแถบแท็บ ถ้า wrapper ของ section อยู่ใน component แม่ ให้สร้าง hook ใน component แม่แล้วส่ง `goToPage` ลงไปทาง prop `onPageChange` เดิม เรียก hook ก่อน early return เสมอ (rules of hooks)
- section ที่อยู่เคียงกัน (เช่น `xl:grid-cols-2`) ต้องมี anchor ของตัวเองแยกกัน — ดู `ApprovalPaginatedSection` ใน `modules/leave/presentation/dashboard/components/ApprovalDashboardPrimitives.tsx`
- ห้ามใส่การเลื่อนจอไว้ใน `components/Pagination.tsx` หรือ pagination ทั่วไปอื่น เพราะ component เหล่านี้ไม่รู้เป้าหมายและใช้ร่วมกันหลายโมดูล

### Offset ของ anchor

`block: "start"` จัดให้ anchor ชิดขอบ scroll container และไม่สนใจ padding ของ container จึงต้องใส่ scroll margin ที่ anchor ค่าทั้งสองอยู่ที่เดียวคือ `lib/ui/scroll-anchor.ts` (เป็นชื่อ class เต็มเพื่อให้ Tailwind v4 automatic source detection อ่านจากไฟล์ `.ts` ได้):

| ค่าคงที่ | ค่า | ใช้เมื่อ |
| --- | --- | --- |
| `DASHBOARD_SCROLL_ANCHOR_CLASS` | `scroll-mt-4 lg:scroll-mt-6 2xl:scroll-mt-8` | รายการใน Dashboard ตรงกับ padding ด้านบนของ `<main>` (`py-4`, `lg:p-6`, `2xl:p-8`) หลังเลื่อนจะเหลือช่องว่างเท่า padding เดิม ถ้าแก้ padding ของ `<main>` ต้องแก้ค่านี้ด้วย |
| `LIFF_SCROLL_ANCHOR_CLASS` | `scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]` | รายการใน LINE LIFF เผื่อ `LiffHeader` แบบ sticky (ลิงก์ `min-h-11` + `py-2` + เส้นขอบ + safe area) และเว้นอีกประมาณ `1rem` |

ใช้ร่วมกับ class เดิมด้วย `cn(...)` ห้ามคัดลอกค่า offset ไปเขียนซ้ำในไฟล์อื่น

ค่าคงที่ทั้งสองยังกำหนดความหมายของคำว่า “มองเห็น” ด้วย: hook ถือว่าด้านบนของ section มองเห็นเมื่อขอบบนของ anchor ลบ `scroll-margin-top` ยังอยู่ต่ำกว่าหรือเท่ากับขอบบนของพื้นที่ที่มองเห็น ใน Dashboard จึงหมายถึงมองเห็นพร้อมช่องว่างเท่า padding ของ `<main>` และใน LIFF ด้านบนที่ถูก `LiffHeader` บังนับว่ามองไม่เห็น ถ้าแก้ padding ของ `<main>` หรือความสูงของ `LiffHeader` ต้องแก้ค่าใน `lib/ui/scroll-anchor.ts` ด้วย มิฉะนั้นทั้งตำแหน่งหลังเลื่อนและการตัดสินว่าจะเลื่อนหรือไม่จะผิด

### ทางเลือกที่ไม่ใช้

- **`router.push` แทน native History** — native History ถูกเลือกเพื่อให้การเขียน URL commit ทันทีและไม่ถูกการเขียนที่เก่ากว่าแซง การ debounce ของช่องค้นหาและการจัดการ popstate พึ่งพาพฤติกรรมนี้
- **effect ที่ผูกกับค่าหน้าหรือ URL** — ทำงานกับการเปลี่ยนหน้าโดยโปรแกรมด้วย (clamp, รีเซ็ตเมื่อกรอง, Back/Forward) ซึ่งต้องไม่เลื่อนจอ
- **เลื่อนจอภายใน `Pagination`** — component ทั่วไปไม่รู้ว่าต้องเลื่อนไปที่ใด และถูกใช้ร่วมกับโมดูลอื่น
- **`window.scrollTo`** — Dashboard เลื่อนใน `<main>` ไม่ใช่ document และ LIFF จะไม่เผื่อ sticky header
- **`scroll-padding` บน `<main>`** — จะเลื่อนตำแหน่งของเป้าหมายการเลื่อนที่มี margin ของตัวเองอยู่แล้ว (เช่นหัวข้อใน `StockAnalyticsDetails` ที่ใช้ `scroll-mt-24`) และการเลื่อนตาม focus ด้วย ซึ่งอยู่นอกขอบเขต

### เมื่อเพิ่มรายการแบ่งหน้าใหม่

1. ใช้ `usePaginationScrollAnchor` ส่ง `goToPage` ให้ `onPageChange` และให้ปุ่มก่อนหน้า/ถัดไปเรียก `goToPage(currentPage ± 1)` ไม่ต้อง clamp เอง ไม่เลื่อนจอจาก setter, effect, การรีเซ็ตเมื่อค้นหา/กรอง, การ clamp ตามผลตอบกลับ หรือ flow สร้าง/รีเฟรช
2. เลือก anchor เป็นด้านบนของ section ของรายการนั้นเอง (หัวข้อที่อยู่เหนือรายการโดยตรง ตัวกรอง/แถบเครื่องมือ และผลลัพธ์) ไม่ใช่หัวหน้าเพจหรือแถบแท็บ ถ้า wrapper อยู่ใน component แม่ ให้สร้าง hook ที่แม่แล้วส่ง `goToPage` ลงไป ถ้า element นั้นมี ref อยู่แล้วให้ใช้ `anchorRef` ของ hook แทน ไม่ซ้อน ref
3. ใส่ `DASHBOARD_SCROLL_ANCHOR_CLASS` (Dashboard) หรือ `LIFF_SCROLL_ANCHOR_CLASS` (LIFF) จาก `lib/ui/scroll-anchor.ts` ด้วย `cn(...)` ห้ามเขียนค่า offset เอง
4. เรียก hook ก่อน early return ทุกจุด (loading, error, ไม่มีสิทธิ์, ไม่มีข้อมูล)
5. Tests: stub `scrollIntoView` และ `matchMedia` แล้วคืนค่าหลัง test (ถ้า test เดิมในไฟล์กดปุ่มเปลี่ยนหน้า ให้ stub ทั้งไฟล์); มีอย่างน้อยหนึ่ง test ว่ากดตัวเปลี่ยนหน้าแล้วเรียก setter และเลื่อน anchor ด้วย `block: "start"` และหนึ่ง test ว่าการเปลี่ยนหน้าโดยโปรแกรมไม่เลื่อนจอ; หา anchor ด้วย role/label/หัวข้อ ไม่ใช้ selector ของ class Tailwind

## รายการที่ไม่ใช้ hook นี้

หาผู้ใช้ปัจจุบันได้จากการค้น `usePaginationScrollAnchor` รายการต่อไปนี้ไม่ใช้โดยตั้งใจ:

- รายละเอียดใน `LeaveReportDetail.tsx` และ `StockAnalyticsDetails.tsx` เลื่อนไปที่หัวข้อเองเมื่อเปลี่ยนหน้า
- คิวผู้ดำเนินการ IT การแจ้งเตือน และ Routine LIFF เป็นแบบ "โหลดเพิ่ม" ซึ่งต่อแถวท้ายรายการ การคงตำแหน่งไว้จึงถูกต้อง

จุดที่ผิดได้ง่าย:

- `EmployeeList.tsx` ใช้ `anchorRef` ของ hook เป็น ref เดียวของ region ซึ่งเป็น focus fallback ของ dialog รายละเอียดด้วย
- `RoutineSection.tsx` และ `ITTicketSelfService.tsx` รีเซ็ตเป็นหน้า 1 เองเมื่อค้นหา กรอง หรือสร้างคำขอ การรีเซ็ตนี้ต้องไม่ผ่าน `goToPage`

## การตัดสินใจ

### เลื่อนจอเฉพาะเมื่อด้านบนของ section มองไม่เห็น (11 ธันวาคม 2026)

ถ้าเลื่อนทุกครั้ง รายการสั้นหรือจอใหญ่จะดันหัวเพจและแถบแท็บออกจากจอโดยไม่จำเป็น เจ้าของจึงตัดสินว่า **เลื่อนจอเฉพาะเมื่อด้านบนของ section มองไม่เห็น** กฎอยู่ที่ `hooks/usePaginationScrollAnchor.ts` จุดเดียว

- **นิยามของ “มองเห็น”**: ขอบบนของ anchor ลบ `scroll-margin-top` ที่คำนวณแล้ว อยู่ต่ำกว่าหรือเท่ากับขอบบนของพื้นที่ที่มองเห็นของ scroll container (เผื่อ 1px สำหรับ layout แบบ subpixel) scroll container คือบรรพบุรุษที่ใกล้ที่สุดซึ่ง `overflow-y` เป็น `auto` / `scroll` / `overlay` **และ** `scrollHeight > clientHeight` ถ้าไม่มีถือว่า document เลื่อน (LIFF) และใช้ขอบบนของ viewport (`0`)
- **ต้องตรวจ `scrollHeight > clientHeight`**: ตาม CSS Overflow (MDN `overflow`) ถ้าแกนหนึ่งเป็น `visible` และอีกแกนไม่ใช่ `visible` / `clip` แกนที่เป็น `visible` จะทำงานเป็น `auto` บรรพบุรุษที่ตั้งเพียง `overflow-x` จึงมี `overflow-y` เป็น `auto` แม้ไม่เคยเลื่อนแนวตั้ง ส่วน `hidden` / `clip` ไม่นับเป็น scroll container (wrapper ของ Dashboard ที่ครอบ navbar และ `<main>` ใช้ `overflow-hidden` และ `<main>` ถูกพบก่อนอยู่แล้ว)
- **ตรวจเฉพาะขอบบน**: ผู้ใช้เพิ่งกดตัวเปลี่ยนหน้าที่ด้านล่างของ section ด้านบนจึงมีได้แค่มองเห็นหรืออยู่เหนือพื้นที่ที่มองเห็น ไม่มีทางอยู่ต่ำกว่า
- **วัดก่อนเรียก `onPageChange`**: การตัดสินสะท้อนสิ่งที่ผู้ใช้เห็นตอนกด จากนั้นเปลี่ยนหน้า แล้วจึงเลื่อนถ้าจำเป็น หนึ่งการตัดสินต่อหนึ่งการกด ไม่มี effect, observer, การลองซ้ำ หรือการเลื่อนรอบสอง
- **วัดไม่ได้ให้เลื่อน**: ถ้า `getBoundingClientRect()` กว้างและสูงเป็น 0 (ยังไม่ถูก layout, `display: none`, jsdom) ให้เลื่อน ใน browser จริง anchor มีขนาดเสมอ ส่วน test ของ component (jsdom) จึงยืนยันการเรียก `scrollIntoView` ได้

ทางเลือกที่ไม่ใช้:

- **`block: "nearest"`** — กับ anchor ที่สูงกว่า viewport จะจัดขอบล่างแทนขอบบน (MDN `scrollIntoView`: ถ้าใกล้ขอบล่างจะจัดชิดขอบล่าง) การแก้ต้องเพิ่ม element sentinel ทุกจุดเรียกใช้ และเอกสารไม่ได้ระบุว่าการตรวจ “มองเห็นอยู่แล้ว” นับ `scroll-margin` หรือไม่ ซึ่งกรณี sticky header ของ LIFF ขึ้นกับเรื่องนี้
- **`IntersectionObserver`** — ทำงานแบบ asynchronous และต้องมี observer ที่อยู่ตลอดเพื่อตรวจครั้งเดียวตอนกด
