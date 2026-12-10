# การเลื่อนกลับไปต้นรายการเมื่อเปลี่ยนหน้า (pagination scroll)

เอกสารอ้างอิงที่ยังใช้งานอยู่ของรูปแบบนี้ ใช้เมื่อเพิ่มหรือแก้รายการที่มีการแบ่งหน้าใน Dashboard หรือ LINE LIFF บันทึกการส่งมอบของแต่ละ PR อยู่ใน [Stock](../verification/stock-pagination-scroll.md) และ [Leave](../verification/leave-pagination-scroll.md)

## ปัญหาและเหตุผล

เมื่อกดเปลี่ยนหน้า ข้อมูลหน้าใหม่โหลดถูกต้อง แต่ตำแหน่งจอยังค้างอยู่ที่แถบเปลี่ยนหน้า ผู้ใช้ต้องเลื่อนขึ้นเองเพื่อดูแถวแรก สาเหตุมีสามข้อ:

1. **การเปลี่ยนหน้าด้วย native History ไม่เลื่อนจอ** — บางรายการ (เช่น `updateStockUrl` ใน `modules/stock/presentation/dashboard/context/StockProvider.tsx`) เขียนสถานะหน้าลง URL ด้วย `window.history.pushState` / `replaceState` เอกสาร Next.js 16 (`node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md`) ระบุว่าวิธีนี้ sync กับ `useSearchParams` ข้อมูลจึงอัปเดต แต่การเลื่อนไปด้านบนเป็นพฤติกรรมของ `router.push` / `<Link>` (ค่าเริ่มต้น `scroll: true` ตาม `use-router.md`) ไม่ใช่ของ `pushState`
2. **การเปลี่ยนหน้าด้วย React state ไม่เลื่อนจอ** — รายการส่วนใหญ่ (Leave, LIFF) เก็บหน้าใน `useState` หรือ model hook การ render ใหม่ไม่ได้เปลี่ยนตำแหน่งการเลื่อน
3. **Dashboard เลื่อนใน `<main>` ไม่ใช่ document** — `components/dashboard/layout/DashboardLayoutClient.tsx` ล็อก shell ไว้ที่ `h-dvh` และ `<main id="main">` เป็น scroll container (`overflow-y-auto`) ตัวรีเซ็ตการเลื่อนที่มีอยู่ทำงานเฉพาะเมื่อเปลี่ยนเมนู (`selectedMenu`) ดังนั้น `window.scrollTo` จะไม่มีผล ส่วน LIFF เลื่อนที่ document ใต้ `LiffHeader` แบบ sticky

## ข้อตกลงการใช้งาน (contract)

- ใช้ `usePaginationScrollAnchor` (`hooks/usePaginationScrollAnchor.ts`) จาก **การกดตัวเปลี่ยนหน้าของผู้ใช้เท่านั้น** ส่ง `goToPage` ให้ `onPageChange` และให้ปุ่มก่อนหน้า/ถัดไปเรียก `goToPage(currentPage ± 1)` hook จะ clamp หน้าให้อยู่ในช่วง ถ้าหน้าไม่เปลี่ยนจะไม่ทำอะไร จากนั้นเรียก callback แล้ว `scrollIntoView({ block: "start" })` (เป็น `"auto"` เมื่อ `prefers-reduced-motion: reduce`)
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

### ทางเลือกที่ไม่ใช้

- **`router.push` แทน native History** — native History ถูกเลือกเพื่อให้การเขียน URL commit ทันทีและไม่ถูกการเขียนที่เก่ากว่าแซง การ debounce ของช่องค้นหาและการจัดการ popstate พึ่งพาพฤติกรรมนี้
- **effect ที่ผูกกับค่าหน้าหรือ URL** — ทำงานกับการเปลี่ยนหน้าโดยโปรแกรมด้วย (clamp, รีเซ็ตเมื่อกรอง, Back/Forward) ซึ่งต้องไม่เลื่อนจอ
- **เลื่อนจอภายใน `Pagination`** — component ทั่วไปไม่รู้ว่าต้องเลื่อนไปที่ใด และถูกใช้ร่วมกับโมดูลอื่น
- **`window.scrollTo`** — Dashboard เลื่อนใน `<main>` ไม่ใช่ document และ LIFF จะไม่เผื่อ sticky header
- **`scroll-padding` บน `<main>`** — จะเลื่อนตำแหน่งของเป้าหมายการเลื่อนที่มี margin ของตัวเองอยู่แล้ว (เช่นหัวข้อใน `StockAnalyticsDetails` ที่ใช้ `scroll-mt-24`) และการเลื่อนตาม focus ด้วย ซึ่งอยู่นอกขอบเขต

## สถานะการนำไปใช้

| รายการ | ไฟล์ | สถานะ | หมายเหตุ |
| --- | --- | --- | --- |
| Stock: เลือกวัสดุ | `modules/stock/presentation/dashboard/components/StockBrowse.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR นี้ |
| Stock: คลังวัสดุ | `modules/stock/presentation/dashboard/components/StockAdminInventory.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR นี้ |
| Stock: คำขอเบิกทั้งหมด | `modules/stock/presentation/dashboard/components/StockAdminRequests.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR นี้ |
| Stock: คำขอเบิกของฉัน | `modules/stock/presentation/dashboard/components/StockMyRequests.tsx` | เสร็จแล้ว (PR #39) | offset Dashboard เพิ่มใน PR นี้ |
| Stock LIFF: เลือกวัสดุ / คำขอของฉัน / รอดำเนินการ | `modules/stock/presentation/liff/components/LiffStockBrowse.tsx`, `LiffStockMyRequests.tsx`, `LiffStockProcessorQueue.tsx` | เสร็จแล้ว (PR #39) | ย้าย offset มาใช้ `LIFF_SCROLL_ANCHOR_CLASS` ใน PR นี้ |
| Leave: รายการอนุมัติ 6 section | `modules/leave/presentation/dashboard/components/ApprovalDashboardPrimitives.tsx`, `ManagerApprovalDashboard.tsx`, `AdminLeaveRecoveryDashboard.tsx` | เสร็จแล้ว (PR นี้) | `ApprovalPaginatedSection` หนึ่ง anchor ต่อ section |
| Leave: กำหนดผู้อนุมัติ | `modules/leave/presentation/dashboard/ApproverManagement.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` |
| Leave: ยอดลาสะสมเดิม | `modules/leave/presentation/dashboard/LeaveCarryCreditManagement.tsx` | เสร็จแล้ว (PR นี้) | anchor คือ `Card` |
| Leave: ประวัติการลาของฉัน | `modules/leave/presentation/dashboard/EmployeeLeaveDashboard.tsx`, `components/EmployeeLeaveHistoryList.tsx` | เสร็จแล้ว (PR นี้) | hook อยู่ที่ dashboard ซึ่งถือ wrapper ของ section |
| Leave LIFF: ประวัติการลา | `modules/leave/presentation/liff/LiffLeaveHistory.tsx` | เสร็จแล้ว (PR นี้) | |
| Leave LIFF: รายการอนุมัติ 3 หมวด | `modules/leave/presentation/liff/LiffLeaveApprovals.tsx` | เสร็จแล้ว (PR นี้) | hook ต่อหมวดใน `ApprovalSection` |
| IT: คำขอของฉัน | `modules/it/presentation/dashboard/ITTicketSelfService.tsx` | รอทำ | |
| IT: ประวัติคำขออีเมล | `modules/it/presentation/dashboard/email-request/EmailRequestHistory.tsx` | รอทำ | |
| IT LIFF | `modules/it/presentation/liff/LiffITApp.tsx` | รอทำ | |
| Audit log | `modules/audit/presentation/dashboard/AuditLogViewer.tsx` | รอทำ | |
| รายชื่อพนักงาน | `modules/employee/presentation/dashboard/EmployeeList.tsx` | รอทำ | |
| นำเข้าพนักงาน: ตรวจสอบ / ผลลัพธ์ | `modules/employee/presentation/import/PreviewStep.tsx`, `ResultStep.tsx` | รอทำ | |
| Routine: รายการงานที่เกิดขึ้น | `modules/routine/presentation/dashboard/RoutineOccurrenceList.tsx` | รอทำ | |
| Routine: รายการงาน | `modules/routine/presentation/dashboard/RoutineTaskList.tsx` | รอทำ | |
| Leave report: รายละเอียด | `modules/leave/presentation/dashboard/reports/LeaveReportDetail.tsx` | ไม่ต้องทำ | เลื่อนไปที่หัวข้อเองเมื่อหน้ารายละเอียดเปลี่ยนอยู่แล้ว |
| Stock analytics: รายละเอียด | `modules/stock/presentation/dashboard/components/StockAnalyticsDetails.tsx` | ไม่ต้องทำ | เลื่อนไปที่หัวข้อเองเมื่อหน้ารายละเอียดเปลี่ยนอยู่แล้ว |
| IT: คิวผู้ดำเนินการ | `modules/it/presentation/dashboard/ITTicketOperatorQueue.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" ต่อแถวท้ายรายการ การคงตำแหน่งไว้จึงถูกต้อง |
| การแจ้งเตือน | `modules/notification/presentation/dashboard/NotificationsPageContent.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" |
| Routine LIFF | `modules/routine/presentation/liff/LiffRoutineApp.tsx` | ไม่ต้องทำ | แบบ "โหลดเพิ่ม" |

## คำถามที่ยังเปิดอยู่

- **เลื่อนจอทุกครั้งแม้ anchor มองเห็นอยู่แล้ว** (จาก review ของ PR #39): ตอนนี้ hook เรียก `scrollIntoView({ block: "start" })` เสมอ ถ้ารายการสั้นจนเห็นทั้ง section อยู่แล้ว จอจะยังขยับให้ section ชิดด้านบน ยังไม่ได้ตัดสินว่าจะข้ามการเลื่อนเมื่อ anchor อยู่ในจอหรือไม่ การเปลี่ยนต้องทำที่ hook จุดเดียวและต้องได้รับอนุมัติจากเจ้าของ
