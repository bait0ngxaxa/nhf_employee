# การแจ้งเตือน

เอกสารนี้อธิบายว่าระบบแจ้งใคร ผ่านช่องทางใด และกฎที่ทุกโมดูลต้องทำเหมือนกัน
กฎการ retry, rate limit และการจอง outbox อยู่ใน
[Runtime hardening](../architecture/runtime-hardening.md#outbox-and-provider-delivery)
ความเป็นเจ้าของของแต่ละโมดูลอยู่ใน
[Module boundaries](../architecture/module-boundaries.md#notification)

## ใครเป็นเจ้าของอะไร

| ส่วน | เจ้าของ |
| --- | --- |
| เหตุการณ์ ผู้รับ ข้อความ ปลายทาง และช่องทางที่ใช้ | โมดูลของงานนั้น (IT, Leave, Routine, Stock) |
| แถวใน Inbox และสถานะอ่านแล้ว | `modules/notification/` |
| การจองแถว retry และแถวที่ส่งไม่สำเร็จ | `lib/services/outbox/` |
| การเรียกผู้ให้บริการอีเมลและ LINE | `lib/email/` และ `lib/line/` |
| สี ชื่อผู้ส่ง หัวเรื่อง และโครงข้อความ | `shared/notifications/presentation.ts` และตัว render กลาง |

```text
ธุรกรรมของงาน
    ├── แถวใน Inbox (บางเหตุการณ์เขียนทันทีในธุรกรรมเดียวกัน)
    └── แถวใน NotificationOutbox
            ↓
        outbox processor จองแถวแล้วเรียก dispatcher ของโมดูลเจ้าของ
            ↓
        โมดูลตรวจสถานะและผู้รับปัจจุบันอีกครั้ง
            ├── Inbox
            ├── อีเมล
            └── LINE
```

กฎที่ทุกโมดูลต้องทำตาม:

- เขียนแถว outbox ในธุรกรรมเดียวกับการเปลี่ยนข้อมูล ถ้าข้อมูลไม่ถูกบันทึก ต้องไม่มีการแจ้งเตือน
- แยกแถวของ LINE ออกจากแถวของอีเมล เมื่อ LINE ล้มเหลว อีเมลต้องไม่ถูกส่งซ้ำ
- `eventKey` ต้องได้ค่าเดิมทุกครั้งจากเหตุการณ์และผู้รับเดิม เพื่อไม่ให้มีแถวซ้ำ
- ก่อนส่งต้องอ่านสถานะ ผู้รับ และเจ้าของงานปัจจุบัน ถ้าไม่ตรงแล้วให้ปิดแถวเป็น `SUPERSEDED` โดยไม่เรียกผู้ให้บริการ
- ผู้รับที่ไม่มีบัญชีใช้งาน ไม่มีอีเมลที่ใช้ได้ หรือไม่ได้เชื่อม LINE ไม่ใช่ข้อผิดพลาด ให้ปิดเฉพาะแถวของช่องทางนั้น
- เลือกผู้รับแบบทีมงานจากสิทธิ์ที่ตั้งค่าไว้เท่านั้น ห้ามเลือกจากบทบาท `ADMIN` แผนก หรือรายชื่อในโค้ด

การส่งอีเมลและ LINE เป็นแบบอย่างน้อยหนึ่งครั้ง ผู้รับจึงอาจได้ข้อความซ้ำเมื่อเครือข่ายขัดข้อง
หลังผู้ให้บริการรับข้อความไปแล้ว `Message-ID` ของอีเมลใช้เทียบเหตุการณ์ได้ แต่ไม่ป้องกันการส่งซ้ำ
ส่วน retry key ของ LINE กันซ้ำได้ภายใน 24 ชั่วโมง

## ช่องทางของแต่ละเหตุการณ์

ชื่อเหตุการณ์ หัวข้อ และผู้รับที่แน่นอนอยู่ในโค้ดของแต่ละโมดูล ตารางนี้บอกนโยบายช่องทาง

| กลุ่มเหตุการณ์ | ผู้รับ | Inbox | อีเมล | LINE |
| --- | --- | --- | --- | --- |
| Ticket IT ทุกเหตุการณ์ใน `modules/it/domain/ticket-notification.ts` | ผู้ขอ ผู้รับผิดชอบ หรือคิว IT ตามเหตุการณ์ ยกเว้นผู้กระทำเอง | มี | มี | ส่วนตัว |
| คำขออีเมลพนักงานใหม่ และการแก้ไขสิทธิ์ | ผู้ใช้ที่ได้สิทธิ์ `email.request.read` แบบ `ALL` | มี | มี | ส่วนตัว |
| การลา: งานที่รอผู้อนุมัติ และผลลัพธ์ถึงพนักงาน | ผู้อนุมัติปัจจุบัน หรือเจ้าของคำขอ | มี | มี | ส่วนตัว |
| การลา: ใบยืนยันถึงผู้ที่กดเอง และผลไม่อนุมัติการยกเลิก | เจ้าของคำขอ | มี | ไม่มี | ไม่มี |
| Routine: งานใกล้กำหนด และสัญญาใกล้สิ้นสุด | ตามขอบเขตผู้รับของงาน | มี | มี | ส่วนตัว |
| Stock: จ่ายแล้ว หรือถูกเจ้าหน้าที่ยกเลิก | ผู้ขอ | มี | มี | ส่วนตัว |
| Stock: ผู้ขอยกเลิกเอง | ผู้ขอ และผู้มีสิทธิ์ `stock.request.process` แบบ `ALL` | มีทั้งสองกลุ่ม | ไม่มี | ส่วนตัวถึงผู้ขอ |
| Stock: คำขอใหม่ | ผู้มีสิทธิ์ `stock.request.process` แบบ `ALL` | มี | ไม่มี | broadcast ของ Stock |
| Stock: ของใกล้หมด | ผู้มีสิทธิ์ `stock.inventory.manage` แบบ `ALL` | มี | ไม่มี | broadcast ของ Stock |
| ตั้งรหัสผ่านใหม่ | เจ้าของบัญชี | ไม่มี | มี | ไม่มี |

broadcast ของ Stock ส่งถึงทุกคนที่ติดตาม LINE OA ของ Stock จึงไม่ได้กรองตามสิทธิ์เหมือน Inbox

## LINE

มีสองช่องทางที่ห้ามใช้แทนกัน:

- **LINE ส่วนตัว** ส่งผ่าน NHFapp LINE OA ด้วย `sendAppLineNotification()` โมดูลส่ง `userId`
  แล้วส่วนกลางหา LINE user จาก `LineAccountLink` ใช้ `LINE_APP_CHANNEL_ACCESS_TOKEN`
- **broadcast ของ Stock** ส่งด้วย `sendStockLineBroadcast()` ใช้
  `LINE_STOCK_CHANNEL_ACCESS_TOKEN` แถวสองประเภทนี้ไม่มี `eventKey` จึงสร้าง retry key
  จากเลขแถว outbox

ช่องทาง LINE Login ที่มี LIFF และช่องทาง Messaging API ของ NHFapp ต้องอยู่ใต้ Provider เดียวกัน
เพราะ LINE user ID ต่างกันในแต่ละ Provider

ลิงก์ในข้อความเป็นเพียงทางเข้า ระบบตรวจตัวตนและสิทธิ์อีกครั้งเมื่อเปิด

| ผู้รับ | ปลายทางของ LINE |
| --- | --- |
| ผู้ขอ Ticket | LIFF `/liff/it/<ticketId>` |
| เจ้าหน้าที่ IT | Dashboard `/dashboard/it/queue/<ticketId>` เพราะไม่มี LIFF สำหรับเจ้าหน้าที่ |
| การลา | LIFF พร้อม `action` ตามงานที่ต้องทำ (`modules/leave/infrastructure/notifications/links.ts`) |
| Routine: ผู้รับผิดชอบ | LIFF ของ Routine |
| Routine: ผู้มีสิทธิ์อ่านทั้งหมด | Dashboard |
| Stock: ผู้ขอ | LIFF ของ Stock |

ถ้าผู้รับเปิดลิงก์ Dashboard โดยไม่มีเซสชัน ระบบพาไปหน้าเข้าสู่ระบบโดยไม่จำปลายทาง
หลังเข้าสู่ระบบจึงอาจไปหน้าแรกแทน Ticket

การเลิกใช้ broadcast ของ Stock ทำได้เมื่อกำหนดผู้รับของแต่ละเหตุการณ์แล้ว ผู้รับทุกคนเชื่อม LINE แล้ว
มีการเฝ้าดูแถวที่ส่งไม่สำเร็จ และยืนยันว่าไม่มีระบบอื่นใช้ token นี้

## กฎเฉพาะโมดูล

**Ticket IT** ทุกช่องทางใช้ payload และเงื่อนไขชุดเดียวกัน อีเมลและ LINE มีเพียงเลข Ticket
ข้อความของเหตุการณ์ และลิงก์ ไม่มีรายละเอียด ข้อความสนทนา ไฟล์ หรือข้อมูลสิทธิ์
เงื่อนไขที่ทำให้แถวหมดอายุอยู่ใน
[IT module design](../architecture/it-module-design.md#notifications)

ข้อความของผู้แจ้ง รวมถึงข้อความที่ทำให้งานเดินต่อและการเปิดอีกครั้ง (`REQUESTER_COMMENTED`)
ส่งถึงผู้รับผิดชอบขณะที่คนนั้นยังเป็นเจ้าหน้าที่ที่มีสิทธิ์ ถ้าไม่มีผู้รับผิดชอบ หรือคนนั้นดูแลงานต่อไม่ได้แล้ว
ส่งถึงเจ้าหน้าที่ทุกคนในคิว ยกเว้นผู้เขียนเอง การแจ้ง P1 ใช้กฎเดียวกัน
กฎอยู่ที่ `modules/it/domain/ticket-assignee.ts` และคำนวณทั้งตอนสร้างแถวและตอนส่ง
แถวของคิวจึงถูกทิ้งเมื่อมีคนที่มีสิทธิ์รับงานแล้ว หรือผู้รับผิดชอบเดิมได้สิทธิ์คืน
การส่งไม่เปลี่ยนผู้รับ ถ้าผู้รับผิดชอบเสียสิทธิ์หลังสร้างแถวแล้ว แถวนั้นถูกทิ้งและไม่ส่งให้คนอื่นแทน

**คำขออีเมลพนักงานใหม่** แถว `EMAIL_REQUEST` เป็นแถวแม่ แล้วแตกเป็น Inbox อีเมล และ LINE
แยกรายผู้รับ อีเมลส่งไปที่อีเมลบัญชีของผู้รับ ไม่ใช่ `replyEmail` ในคำขอ

**การลา** งานที่รอผู้อนุมัติถูกตรวจซ้ำโดยล็อกคำขอก่อนส่ง ส่วนข้อความผลลัพธ์ส่งเสมอ
เพราะเป็นเรื่องที่เกิดขึ้นแล้ว ตัวตนของการแจ้งผู้อนุมัติมาจาก `approvalActionVersion`
ซึ่งเพิ่มเมื่อผู้อนุมัติที่มีผลเปลี่ยน ถ้างานย้ายจาก A ไป B แล้วกลับมาที่ A
A ต้องได้แจ้งใหม่อีกครั้ง จึงห้ามสร้าง key จากผู้รับเพียงอย่างเดียว
รายละเอียดอยู่ใน [การแจ้งเตือนของระบบลา](../features/leave-notifications.md)

**Routine** แถวที่ยังไม่ถึงเวลาถูกเลื่อนออกไป แถวที่เลยกำหนด หรือมาจาก `reminderVersion` เก่าถูกปิด

## ค่าที่ต้องตั้ง

| ตัวแปร | ใช้กับ |
| --- | --- |
| `NEXT_PUBLIC_LINE_LIFF_ID`, `LINE_LOGIN_CHANNEL_ID` | เปิด LIFF และตรวจตัวตน LINE |
| `LINE_LIFF_SESSION_SECRET`, `LINE_LIFF_SESSION_TTL_SECONDS` | เซสชัน LIFF |
| `LINE_APP_CHANNEL_ACCESS_TOKEN` | LINE ส่วนตัว |
| `LINE_STOCK_CHANNEL_ACCESS_TOKEN` | broadcast ของ Stock |
| `LINE_IT_CHANNEL_SECRET`, `LINE_STOCK_CHANNEL_SECRET` | ตรวจลายเซ็นของ `/api/line/webhook` |

`LINE_IT_CHANNEL_ACCESS_TOKEN` และ `LINE_WEBHOOK_URL` ยังถูกอ่านใน `lib/line/index.ts`
แต่ไม่มีโค้ดส่วนใดเรียกฟังก์ชันที่ใช้ค่าสองตัวนี้ `/api/line/webhook` ไม่รับ `LINE_APP_CHANNEL_SECRET`

ขั้นตอนตั้งค่าและตรวจบนเครื่องจริงอยู่ใน
[Production deployment](../operations/production-deployment.md)

## Notification content contract

Domain modules own the canonical event title, concise summary, category,
reference, semantic status and CTA intent. Inbox, Email and LINE render the same
event meaning; channel shortening must not change the actor, result or required
action. Shared code owns presentation only, never business audiences or workflow.

- **Email subject:** `[NHFapp][Module] <event>`; Module is `IT`, `Leave`,
  `Routine`, `Stock` or `Account`. Append a short reference when useful. Use
  `notificationSubject()` to remove CR/LF from dynamic subject content.
- **Sender names, module labels and call-to-action labels** come from
  `shared/notifications/presentation.ts`. Do not write them in a module.
- **Categories:** `Ticket IT` and `คำขออีเมลพนักงานใหม่` for IT, `คำขอลา` for Leave,
  `งานตามกำหนด` and `สัญญา` for Routine, `คำขอเบิกวัสดุ` and `คลังวัสดุ` for Stock.
- **Email structure:** pale page background, centered table-based card,
  NHFapp/module header, hidden preheader, category, event heading, concise intro,
  structured details, primary CTA, fallback URL and compact automated-message
  footer. All templates, including password reset, use
  `lib/email/templates/notification.ts`. Inputs are plain text and escaped
  centrally; the renderer accepts no raw HTML. Domains retain their existing field
  selection and URL construction. Password reset tokens remain in the existing
  action URL and are excluded from the subject and preheader.
- **LINE Flex:** branded NHFapp/module/category header, event title first in the
  body, wrapped context and structured details/status, then one primary CTA in the
  footer. Use `lib/line/notification-flex.ts`; domains supply existing content,
  typed semantic status, action label and destination.
- **LINE altText:** `<canonical module label>: <event title>`, optionally followed
  by a short reference/task name. Keep within 400 characters; do not add employee
  contacts, private content or unnecessary actor names to the preview.
- **In-app:** title states the event; message contains short context/reference,
  without repeating the title. Name an actor only when the payload identifies the
  actor. Email Request `thaiName` is the requested employee, so creation reads
  `มีคำขออีเมลพนักงานใหม่` / `สำหรับ <thaiName> (<position>, <department>)`.
- **Call to action:** use the review label when the reader must decide, and the
  details label when the message only informs, even if both open the same page.

IT Email and LINE exclude the description, comments, attachments, grants and
contact details.

## Shared presentation design system

Email and LINE use serializable channel-safe tokens from
`shared/notifications/presentation.ts`, which holds their names and values. The brand colors, the semantic status
colors and the call-to-action color are separate. Producers pass a status from
typed event data; presentation code never guesses it from a localized title.
Success is for a confirmed outcome, such as approved Leave, a resolved Ticket or
issued Stock. Warning marks work that needs attention, including Routine reminders
and requests waiting for review. Rejected Leave and cancelled Stock use danger.
Neutral is for a fact that is not a failure, such as a confirmed Leave
cancellation. A text title or status label always carries the meaning next to the
color.

All active module Email producers delegate their HTML shell to
`generateNotificationEmailHTML()`: IT and Email Request wrappers, Leave event
templates, Routine reminders, Stock results and Account password reset. Active
IT, Leave, Routine and Stock Flex producers call `buildNotificationFlex()`.
Modules own canonical content and existing field selection; the shared renderers
own brand layout, detail/status primitives and CTA presentation.

Email uses inline styles and presentation tables without JavaScript, Tailwind,
remote fonts or runtime CSS variables. The font stack is
`'Noto Sans Thai', Tahoma, Arial, sans-serif`; email clients may not have Noto Sans
Thai available, so Tahoma/Arial and the client's Thai-capable fallback remain
important. Email-safe pixel sizes follow the app's label/body/title hierarchy:
12px metadata, 14px dense body and CTA, 16px identity, and 18px event title.
Outlook, Gmail and Apple Mail can differ in support for border radius, line breaking
and width constraints. The content remains readable without images or custom fonts,
with a text alternative provided by each sending workflow.

Flex messages use only the typed Bubble, Box, Text, Separator and Button subset in
`types/api.ts`. They do not use HTML, custom fonts, image assets or unsupported CSS
properties. The supported structure follows LINE's [Flex Message elements](https://developers.line.biz/en/docs/messaging-api/flex-message-elements/)
and [Flex Message layout](https://developers.line.biz/en/docs/messaging-api/flex-message-layout/)
documentation. LINE may render the same JSON differently across OS versions, app
versions, fonts and device widths. The official [Flex Message Simulator](https://developers.line.biz/flex-simulator/)
can preview JSON without sending a message; simulator preview does not replace
acceptance on supported LINE devices.

#### LINE Flex constraints and accessibility

The shared renderer uses URI buttons. LINE limits a Flex button action label to
40 characters and its URI to 10,000 characters; accepted URI schemes are `http`,
`https`, `line` and `tel`. LINE deprecates the `line://` URI scheme and recommends
HTTPS links for LINE and LIFF features. A Bubble's JSON definition is limited to
30 KB, and Flex `altText` to 1,500 characters. The contract test measures Bubble
size using UTF-8 bytes. The application keeps its shorter 400-character `altText`
convention through `notificationAltText()`; 400 is an NHFapp limit, not the
provider limit. See the [Messaging API reference](https://developers.line.biz/en/reference/messaging-api/nojs/)
and [LINE URL scheme guidance](https://developers.line.biz/en/docs/messaging-api/using-line-url-scheme/).

The test helper separates LINE constraints from NHFapp conventions. Provider
checks accept empty Box `contents` arrays and do not require the optional Bubble
`body`; the NHFapp application contract requires a body, a 400-character
`altText` cap, scalable text and buttons, wrapping for long text, and URI-only
notification actions. The helper models the Flex component subset emitted by
NHFapp; LINE's endpoint remains the provider authority for message validation.

LINE documents a 40-character action-label limit but does not define whether
Unicode labels are counted as grapheme clusters, code points, or UTF-16 units.
The local provider check enforces the limit for ASCII labels, where those units
agree. The NHFapp test contract applies a conservative 40 UTF-16 code-unit cap
for action labels. To inspect provider handling of Thai combining marks and
emoji at the boundary, run `npm run line:flex:validate-contract` with a valid
`LINE_APP_CHANNEL_ACCESS_TOKEN`. It calls LINE's
[`validate/push` endpoint](https://developers.line.biz/en/reference/messaging-api/nojs/)
with message objects only; the endpoint validates the `messages` array and does
not send messages. The probe treats only HTTP 200 and 400 as validation results;
all other statuses fail. Expected 400 responses must include structured LINE
error details identifying the specific action field and its tested length limit.
Unicode boundary probes report acceptance or a matching length rejection, and
fail if LINE reports an unrelated validation error.

Shared Flex text and buttons set `scaling: true` so supported LINE clients can
honor the user's font-size setting. Clients that ignore `scaling` still receive
wrapped text and the normal Flex keyword sizes. Important content remains in
separate text components; the templates do not combine scaling with
`adjustMode: "shrink-to-fit"`.

`notificationFlexDetail(label, value)` uses a compact, wrapping horizontal row
for predictable fields such as dates, counts and request references. Pass
`"stacked"` for variable or long text such as notes, reasons and task descriptions.
Both layouts keep label and value in separate scalable text components. Text
wrapping and flexible column proportions let rows grow naturally on narrow screens.

### Reusing the templates for a module

1. Keep event titles, selected details, status mapping, action labels and URL
   construction in the owning module's current notification producer.
2. Pass plain-text content to `generateNotificationEmailHTML()` or call
   `buildNotificationFlex()` with the canonical module key and category label.
3. Reuse `NOTIFICATION_COLORS`, `NOTIFICATION_STATUS_COLORS`,
   `notificationFlexText()`, `notificationFlexDetail()` and
   `notificationFlexStatus()` instead of adding local color values or layout
   copies. Use the default compact detail row for predictable values and the
   explicit `"stacked"` layout for long variable content.
4. Set status only from an explicit typed event/state. Keep the current subject,
   `altText`, CTA label, destination and privacy field selection conventions.

### Manual acceptance

- **Outlook:** inspect desktop and mobile. Check Thai wrapping, long values, the
  fallback URL, blocked images/fonts, card width and CTA readability.
- **Gmail:** inspect web and mobile, including a narrow viewport. Check status
  text/color, long organization and task names, line breaks and CTA navigation.
- **LINE:** load the deterministic JSON examples below in the Flex Message
  Simulator. Check narrow-screen wrapping, large LINE font settings, module
  identity, status text, Stock item preview/overflow and the primary URI action.
  Confirm on iOS and Android LINE clients before release when device acceptance
  is required.

Examples for independent inspection: [sample Email HTML](./examples/notification-email-sample.html)
and [Stock result LINE Flex JSON](./examples/notification-line-flex-sample.json),
[Routine reminder LINE Flex JSON](./examples/notification-line-flex-routine-sample.json).
