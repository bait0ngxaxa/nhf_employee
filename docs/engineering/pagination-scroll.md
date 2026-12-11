# การเลื่อนกลับไปต้นรายการเมื่อเปลี่ยนหน้า (pagination scroll)

เอกสารอ้างอิงที่ยังใช้งานอยู่ของรูปแบบนี้ ใช้เมื่อเพิ่มหรือแก้รายการที่มีการแบ่งหน้าใน Dashboard หรือ LINE LIFF บันทึกการส่งมอบของแต่ละ PR อยู่ใน [Stock](../verification/stock-pagination-scroll.md), [Leave](../verification/leave-pagination-scroll.md) [IT, Audit, Employee, Routine](../verification/pagination-scroll-remaining.md) และ [กฎการมองเห็น (ข้ามการเลื่อนเมื่อด้านบนของ section อยู่ในจอ)](../verification/pagination-scroll-visibility.md)

## ปัญหาและเหตุผล

เมื่อกดเปลี่ยนหน้า ข้อมูลหน้าใหม่โหลดถูกต้อง แต่ตำแหน่งจอยังค้างอยู่ที่แถบเปลี่ยนหน้า ผู้ใช้ต้องเลื่อนขึ้นเองเพื่อดูแถวแรก สาเหตุมีสามข้อ:

1. **การเปลี่ยนหน้าด้วย native History ไม่เลื่อนจอ** — บางรายการ (เช่น `updateStockUrl` ใน `modules/stock/presentation/dashboard/context/StockProvider.tsx`) เขียนสถานะหน้าลง URL ด้วย `window.history.pushState` / `replaceState` เอกสาร Next.js 16 (`node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md`) ระบุว่าวิธีนี้ sync กับ `useSearchParams` ข้อมูลจึงอัปเดต แต่การเลื่อนไปด้านบนเป็นพฤติกรรมของ `router.push` / `<Link>` (ค่าเริ่มต้น `scroll: true` ตาม `use-router.md`) ไม่ใช่ของ `pushState`
2. **การเปลี่ยนหน้าด้วย React state ไม่เลื่อนจอ** — รายการส่วนใหญ่ (Leave, LIFF) เก็บหน้าใน `useState` หรือ model hook การ render ใหม่ไม่ได้เปลี่ยนตำแหน่งการเลื่อน
3. **Dashboard เลื่อนใน `<main>` ไม่ใช่ document** — `components/dashboard/layout/DashboardLayoutClient.tsx` ล็อก shell ไว้ที่ `h-dvh` และ `<main id="main">` เป็น scroll container (`overflow-y-auto`) ตัวรีเซ็ตการเลื่อนที่มีอยู่ทำงานเฉพาะเมื่อเปลี่ยนเมนู (`selectedMenu`) ดังนั้น `window.scrollTo` จะไม่มีผล ส่วน LIFF เลื่อนที่ document ใต้ `LiffHeader` แบบ sticky

## ข้อตกลงการใช้งาน (contract)

- ใช้ `usePaginationScrollAnchor` (`hooks/usePaginationScrollAnchor.ts`) จาก **การกดตัวเปลี่ยนหน้าของผู้ใช้เท่านั้น** ส่ง `goToPage` ให้ `onPageChange` และให้ปุ่มก่อนหน้า/ถัดไปเรียก `goToPage(currentPage ± 1)` hook จะ clamp หน้าให้อยู่ในช่วง ถ้าหน้าไม่เปลี่ยนจะไม่ทำอะไร จากนั้นวัดก่อนว่าด้านบนของ anchor (ลบด้วย `scroll-margin-top` ของ anchor เอง) อยู่ในพื้นที่ที่มองเห็นของ scroll container หรือไม่ แล้วจึงเรียก callback และ **เลื่อนจอเฉพาะเมื่อด้านบนของ anchor มองไม่เห็น** ด้วย `scrollIntoView({ block: "start" })` (เป็น `"auto"` เมื่อ `prefers-reduced-motion: reduce`) การวัดทำครั้งเดียวก่อนเปลี่ยนหน้า จึงสะท้อนสิ่งที่ผู้ใช้เห็นตอนกด ถ้าวัด anchor ไม่ได้ (`getBoundingClientRect()` กว้างและสูงเป็น 0 เช่นยังไม่ถูก layout, `display: none` หรือ jsdom) จะเลื่อนจอเหมือนเดิม รายละเอียดอยู่ในหัวข้อ “การตัดสินใจ” ด้านล่าง
- ห้ามเลื่อนจอจาก setter ของ model/provider, effect ที่ผูกกับค่าหน้า, การรีเซ็ตเป็นหน้า 1 เมื่อค้นหา/กรอง, การ clamp เมื่อรายการหดลง หรือ Back/Forward การเปลี่ยนหน้าเหล่านี้ต้องไม่ดึงจอ
- ไม่ย้าย focus: focus อยู่ที่ปุ่มที่กด จึงกดถัดไปด้วยคีย์บอร์ดซ้ำได้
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
5. Tests: stub `scrollIntoView` และ `matchMedia` แล้วคืนค่าหลัง test (ถ้า test เดิมในไฟล์กดปุ่มเปลี่ยนหน้า ให้ stub ทั้งไฟล์); มีอย่างน้อยหนึ่ง test ว่ากดตัวเปลี่ยนหน้าแล้วเรียก setter และเลื่อน anchor ด้วย `block: "start"` และหนึ่ง test ว่าการเปลี่ยนหน้าโดยโปรแกรมไม่เลื่อนจอ; หา anchor ด้วย role/label/หัวข้อ ไม่ใช้ selector ของ class Tailwind; ยืนยันว่า test ล้มเมื่อย้อน component กลับเป็นโค้ดเดิม

## สถานะการนำไปใช้

| รายการ | ไฟล์ | สถานะ | หมายเหตุ |
| --- | --- | --- | --- |
| Stock: เลือกวัสดุ | `modules/stock/presentation/dashboard/components/StockBrowse.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR #40 |
| Stock: คลังวัสดุ | `modules/stock/presentation/dashboard/components/StockAdminInventory.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR #40 |
| Stock: คำขอเบิกทั้งหมด | `modules/stock/presentation/dashboard/components/StockAdminRequests.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR #40 |
| Stock: คำขอเบิกของฉัน | `modules/stock/presentation/dashboard/components/StockMyRequests.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR #40 |
| Stock LIFF: เลือกวัสดุ / คำขอของฉัน / รอดำเนินการ | `modules/stock/presentation/liff/components/LiffStockBrowse.tsx`, `LiffStockMyRequests.tsx`, `LiffStockProcessorQueue.tsx` | เสร็จแล้ว (PR #39) | ย้าย offset มาใช้ `LIFF_SCROLL_ANCHOR_CLASS` ใน PR #40 |
| Leave: รายการอนุมัติ 6 section | `modules/leave/presentation/dashboard/components/ApprovalDashboardPrimitives.tsx`, `ManagerApprovalDashboard.tsx`, `AdminLeaveRecoveryDashboard.tsx` | เสร็จแล้ว (PR #40) | `ApprovalPaginatedSection` หนึ่ง anchor ต่อ section |
| Leave: กำหนดผู้อนุมัติ | `modules/leave/presentation/dashboard/ApproverManagement.tsx` | เสร็จแล้ว (PR #40) | anchor คือ `Card` |
| Leave: ยอดลาสะสมเดิม | `modules/leave/presentation/dashboard/LeaveCarryCreditManagement.tsx` | เสร็จแล้ว (PR #40) | anchor คือ `Card` |
| Leave: ประวัติการลาของฉัน | `modules/leave/presentation/dashboard/EmployeeLeaveDashboard.tsx`, `components/EmployeeLeaveHistoryList.tsx` | เสร็จแล้ว (PR #40) | hook อยู่ที่ dashboard ซึ่งถือ wrapper ของ section |
| Leave LIFF: ประวัติการลา | `modules/leave/presentation/liff/LiffLeaveHistory.tsx` | เสร็จแล้ว (PR #40) | |
| Leave LIFF: รายการอนุมัติ 3 หมวด | `modules/leave/presentation/liff/LiffLeaveApprovals.tsx` | เสร็จแล้ว (PR #40) | hook ต่อหมวดใน `ApprovalSection` |
| IT: คำขอของฉัน | `modules/it/presentation/dashboard/ITTicketSelfService.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ section รายการคำขอ (`it-ticket-list-heading`); `setPage(1)` หลังสร้างคำขอไม่เลื่อนจอ |
| IT: ประวัติคำร้องพนักงานใหม่ | `modules/it/presentation/dashboard/email-request/EmailRequestHistory.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` ที่มีหัวข้อและปุ่มรีเฟรช; hook อยู่ก่อน early return เมื่อไม่มี `user` |
| IT LIFF: คำขอของฉัน | `modules/it/presentation/liff/LiffITApp.tsx` (`LiffITTicketList`) | เสร็จแล้ว (PR นี้) | anchor คือ section รายการคำขอ (`liff-it-ticket-list-heading`) ใช้ offset LIFF; hook อยู่ก่อน early return ของฟอร์มสร้างคำขอ |
| Audit log | `modules/audit/presentation/dashboard/AuditLogViewer.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` (รวม offset กับ `className` ของผู้เรียกหรือค่าเริ่มต้น); hook อยู่ก่อน early return ของ skeleton และ error |
| รายชื่อพนักงาน | `modules/employee/presentation/dashboard/EmployeeList.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ region `รายชื่อพนักงาน` ซึ่งเป็น focus fallback ของ dialog รายละเอียดอยู่แล้ว ใช้ `anchorRef` ของ hook แทน `directoryRef` เดิม (ref เดียว) และส่งผ่าน `handlePageChange` เพื่อคง `startTransition` |
| นำเข้าพนักงาน: ตรวจสอบข้อมูล | `modules/employee/presentation/import/PreviewStep.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` ของขั้นตอน; ปุ่มยังถูกปิดระหว่าง `isLoading` |
| นำเข้าพนักงาน: แถวที่ไม่สำเร็จ | `modules/employee/presentation/import/ResultStep.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` รายการที่นำเข้าไม่สำเร็จ ไม่ใช่การ์ดสรุป; hook ทำงานเสมอแม้ไม่มีการ์ดนี้ |
| Routine: ติดตามรายการตามกำหนด | `modules/routine/presentation/dashboard/RoutineSection.tsx` (`RoutineOccurrencePanel`), `RoutineOccurrenceList.tsx` | เสร็จแล้ว (PR นี้) | hook อยู่ใน panel ซึ่งถือหัวข้อ ตัวกรอง และรายการ; การรีเซ็ตตาม query identity และ `reconcilePage` ไม่เลื่อนจอ |
| Routine: แม่แบบงาน | `modules/routine/presentation/dashboard/RoutineSection.tsx` (`RoutineTaskSettings`), `RoutineTaskList.tsx` | เสร็จแล้ว (PR นี้) | hook อยู่ใน `RoutineTaskSettings`; `setTaskPage(1)` เมื่อค้นหา/กรองไม่เลื่อนจอ |
| Leave report: รายละเอียด | `modules/leave/presentation/dashboard/reports/LeaveReportDetail.tsx` | ไม่ต้องทำ | เลื่อนไปที่หัวข้อเองเมื่อหน้ารายละเอียดเปลี่ยนอยู่แล้ว |
| Stock analytics: รายละเอียด | `modules/stock/presentation/dashboard/components/StockAnalyticsDetails.tsx` | ไม่ต้องทำ | เลื่อนไปที่หัวข้อเองเมื่อหน้ารายละเอียดเปลี่ยนอยู่แล้ว |
| IT: คิวผู้ดำเนินการ | `modules/it/presentation/dashboard/ITTicketOperatorQueue.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" ต่อแถวท้ายรายการ การคงตำแหน่งไว้จึงถูกต้อง |
| การแจ้งเตือน | `modules/notification/presentation/dashboard/NotificationsPageContent.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" |
| Routine LIFF | `modules/routine/presentation/liff/LiffRoutineApp.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" |

## การตัดสินใจ

### เลื่อนจอเฉพาะเมื่อด้านบนของ section มองไม่เห็น (11 ธันวาคม 2026)

คำถามที่เปิดไว้จาก review ของ PR #39 (hook เลื่อนจอทุกครั้งแม้ anchor มองเห็นอยู่แล้ว ทำให้รายการสั้นหรือจอใหญ่ดันหัวเพจและแถบแท็บออกจากจอโดยไม่จำเป็น) เจ้าของตัดสินแล้วว่า **เลื่อนจอเฉพาะเมื่อด้านบนของ section มองไม่เห็น** แก้ที่ `hooks/usePaginationScrollAnchor.ts` จุดเดียว ไม่แตะจุดเรียกใช้ทั้ง 25 จุด `components/Pagination.tsx` หรือ `lib/ui/scroll-anchor.ts`

- **นิยามของ “มองเห็น”**: ขอบบนของ anchor ลบ `scroll-margin-top` ที่คำนวณแล้ว อยู่ต่ำกว่าหรือเท่ากับขอบบนของพื้นที่ที่มองเห็นของ scroll container (เผื่อ 1px สำหรับ layout แบบ subpixel) scroll container คือบรรพบุรุษที่ใกล้ที่สุดซึ่ง `overflow-y` เป็น `auto` / `scroll` / `overlay` **และ** `scrollHeight > clientHeight` ถ้าไม่มีถือว่า document เลื่อน (LIFF) และใช้ขอบบนของ viewport (`0`)
- **ต้องตรวจ `scrollHeight > clientHeight`**: ตาม CSS Overflow (MDN `overflow`) ถ้าแกนหนึ่งเป็น `visible` และอีกแกนไม่ใช่ `visible` / `clip` แกนที่เป็น `visible` จะทำงานเป็น `auto` บรรพบุรุษที่ตั้งเพียง `overflow-x` จึงมี `overflow-y` เป็น `auto` แม้ไม่เคยเลื่อนแนวตั้ง ส่วน `hidden` / `clip` ไม่นับเป็น scroll container (wrapper ของ Dashboard ที่ครอบ navbar และ `<main>` ใช้ `overflow-hidden` และ `<main>` ถูกพบก่อนอยู่แล้ว)
- **ตรวจเฉพาะขอบบน**: ผู้ใช้เพิ่งกดตัวเปลี่ยนหน้าที่ด้านล่างของ section ด้านบนจึงมีได้แค่มองเห็นหรืออยู่เหนือพื้นที่ที่มองเห็น ไม่มีทางอยู่ต่ำกว่า
- **วัดก่อนเรียก `onPageChange`**: การตัดสินสะท้อนสิ่งที่ผู้ใช้เห็นตอนกด จากนั้นเปลี่ยนหน้า แล้วจึงเลื่อนถ้าจำเป็น หนึ่งการตัดสินต่อหนึ่งการกด ไม่มี effect, observer, การลองซ้ำ หรือการเลื่อนรอบสอง
- **วัดไม่ได้ให้เลื่อน**: ถ้า `getBoundingClientRect()` กว้างและสูงเป็น 0 (ยังไม่ถูก layout, `display: none`, jsdom) ใช้พฤติกรรมเดิมคือเลื่อน ใน browser จริง anchor มีขนาดเสมอ และทำให้ test ของ component ทุกตัว (jsdom) ยังยืนยันการเรียก `scrollIntoView` ได้โดยไม่ต้องแก้

ทางเลือกที่ไม่ใช้:

- **`block: "nearest"`** — กับ anchor ที่สูงกว่า viewport จะจัดขอบล่างแทนขอบบน (MDN `scrollIntoView`: ถ้าใกล้ขอบล่างจะจัดชิดขอบล่าง) การแก้ต้องเพิ่ม element sentinel ที่ทั้ง 25 จุดเรียกใช้ และเอกสารไม่ได้ระบุว่าการตรวจ “มองเห็นอยู่แล้ว” นับ `scroll-margin` หรือไม่ ซึ่งกรณี sticky header ของ LIFF ขึ้นกับเรื่องนี้
- **`IntersectionObserver`** — ทำงานแบบ asynchronous และต้องมี observer ที่อยู่ตลอดเพื่อตรวจครั้งเดียวตอนกด

## ข้อจำกัดที่ทราบ

- **รายการ IT สลับเป็นตัวยึดตำแหน่งขณะโหลด** — `ITTicketSelfService` (Dashboard) แสดง `TicketListSkeleton` แทนรายการระหว่างโหลด และ `LiffITTicketList` (LIFF) ก็สลับเป็นสถานะโหลดเช่นกัน เมื่อกดหน้าถัดไปจากท้ายรายการ hook ตัดสินจาก layout ก่อนเปลี่ยนหน้าและเลื่อนจอครั้งเดียวตามปกติ แต่ระหว่างเลื่อนแบบ smooth section อาจเตี้ยลงชั่วคราวจนเลื่อนไปได้ไม่ถึงตำแหน่งเดิม (หยุดสั้นกว่าเล็กน้อย) ผลการตรวจด้วยมือ: ยังไม่ได้รัน (ดู[บันทึก](../verification/pagination-scroll-visibility.md)) ถ้ารบกวนผู้ใช้ ให้แก้โดยคงข้อมูลหน้าก่อนไว้และลดความทึบขณะโหลด แบบเดียวกับ `LiffStockBrowse` (`opacity-70` + `aria-busy`) ไม่ได้แก้ใน PR ของกฎการมองเห็น
