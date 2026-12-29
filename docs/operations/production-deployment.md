# Production Deployment & LIFF Runbook

**สถานะ: CURRENT / CANONICAL** — เอกสารหลักเพียงฉบับเดียวสำหรับการ deploy production และเปิดใช้ Unified LIFF/Rich Menu; [ผลตรวจรับ production ปัจจุบัน](./production-acceptance.md) บันทึกแยกตาม release

เอกสารนี้ใช้สำหรับเตรียม ตรวจรับ deploy และเปิดใช้งาน NHFapp ใน production รวมทั้ง LINE/LIFF

หลักการสำคัญ:

- application deployment กับ Rich Menu activation เป็นคนละ launch control
- Rich Menu ใหม่ต้องเป็นขั้นตอนสุดท้าย หลังตรวจระบบบน smartphone ครบแล้ว
- `npm run line:richmenu:provision -- --apply` และ `npm run line:richmenu:set-default -- --apply` เป็นคำสั่งที่เปลี่ยน production state ผู้ปฏิบัติงานที่ได้รับอนุญาตเป็นผู้รันเองเท่านั้น
- เอกสาร acceptance ที่ใช้บันทึกผลจริงอยู่ที่ [LIFF Production Acceptance](./production-acceptance.md)

## 1. Architecture

```text
LINE Provider
│
├── LINE Login Channel
│   └── LIFF App
│       └── NEXT_PUBLIC_LINE_LIFF_ID
│
└── NHFapp Messaging API Channel
    └── NHF Official Account
        └── LINE_APP_CHANNEL_ACCESS_TOKEN

Unified Rich Menu
        ↓
https://liff.line.me/<LIFF_ID>/...
        ↓
LIFF Endpoint URL: https://<production-domain>/liff
        ↓
LiffBootstrap
        ↓
LINE identity / account-link decision
        ↓
NHFapp HttpOnly LIFF session
        ↓
Shared LIFF Shell
        ↓
Stock | Leave | Routine | IT
```

Application identity flow:

```text
LIFF
    → LINE Login identity / ID token `sub`
    → LineAccountLink.lineUserId
    → NHFapp HttpOnly LIFF session
```

Personal targeted notification flow:

```text
Leave / Routine / Stock-result notification
    → application User
    → LineAccountLink.lineUserId
    → LINE_APP_CHANNEL_ACCESS_TOKEN
    → targeted LINE push
```

LINE user IDs are provider-scoped. The LINE Login Channel containing the LIFF
app and the NHFapp Messaging API Channel represented by
`LINE_APP_CHANNEL_ACCESS_TOKEN` **MUST belong to the same LINE Provider**.
This is a human LINE Developers Console requirement; the application does not
try to derive Provider identity from a token.

### บทบาทของแต่ละส่วน

| ส่วน | บทบาทใน production |
| --- | --- |
| LINE Provider | ต้องเป็นเจ้าของทั้ง LINE Login Channel ที่มี LIFF และ NHFapp Messaging API Channel ที่ใช้ `LINE_APP_CHANNEL_ACCESS_TOKEN` |
| NHF Official Account | OA ที่ผู้ใช้เพิ่มเป็นเพื่อน และ associated กับ NHFapp Messaging API Channel; Rich Menu และ personal Leave/Routine/Stock-result/IT Ticket/Email Request push ส่งผ่าน channel นี้ |
| LINE Login Channel | ตรวจสอบ LIFF identity และใช้สร้าง LIFF application; `LINE_LOGIN_CHANNEL_ID` ต้องเป็น channel เดียวกับ LIFF app และอยู่ใต้ Provider เดียวกับ NHFapp Messaging API Channel |
| NHFapp Messaging API Channel | ใช้ `LINE_APP_CHANNEL_ACCESS_TOKEN` สำหรับ Unified Rich Menu และ personal Leave/Routine/Stock-result/IT Ticket/Email Request push; IT ใช้ผู้รับตาม capability ที่ตั้งค่าไว้ |
| Existing Stock Messaging integration | ใช้ `LINE_STOCK_CHANNEL_ACCESS_TOKEN` สำหรับ Stock request และ low-stock LINE broadcast ตาม integration เดิม |
| Existing IT compatibility transport | `LINE_IT_CHANNEL_ACCESS_TOKEN` remains a low-level compatibility setting; current Email Request and IT Ticket LINE use NHFapp personal delivery |
| LIFF | จุดเข้าใช้งานจาก LINE และส่ง ID token ระยะสั้นให้ server ตรวจสอบ identity |
| `LiffBootstrap` | เรียก `liff.init`, ตรวจ LINE login, สร้าง/กู้ NHFapp session และนำผู้ใช้ไป account-link เมื่อยังไม่ link |
| NHFapp HttpOnly LIFF session | cookie `nhf_liff_session` ที่ server เซ็นและตรวจอายุ ใช้ยืนยัน workforce session ของ NHFapp |
| account linking | ผูก LINE user ID กับ NHFapp user ที่ login ไว้; conflict ต้อง fail และห้ามเขียนทับ link เดิม |
| feature flags | ควบคุม Leave และ Routine จาก `NEXT_PUBLIC_*`; ค่าถูกฝังตอน build |
| Routine scheduler | สร้าง occurrence และ enqueue reminder work ลง notification outbox; ไม่ได้ส่งข้อความเอง |
| Notification outbox | claim/process งานค้างและ dispatch event ตาม channel ที่กำหนด: Routine in-app/email/LINE, Stock personal LINE + legacy LINE, IT Ticket Inbox/Email/personal LINE, Email Request parent fan-out ไป Inbox และ per-recipient Email/personal LINE ตาม configured capability, และ Leave in-app/email/personal LINE |

ID token เป็น identity assertion ที่อายุสั้น ใช้ตรวจสอบกับ LINE แล้วไม่ใช่ NHF session ระยะยาว ห้ามบันทึก ID token, cookie หรือ Authorization header ลง log

### Live LIFF modules

| Module | Route | พฤติกรรม production |
| --- | --- | --- |
| Home | `/liff` | แสดง workforce identity และสถานะ Stock, Leave, Routine, IT ตาม capability projection |
| Stock | `/liff/stock` | catalog, search/filter, variants, cart, availability reconciliation, submit request, My Requests, detail, cancellation และ processor flow ตามสิทธิ์ |
| Leave | `/liff/leave` | quota, create, validation, attachment, history, detail, cancellation, not-taken และ approver flow ตาม flag/สิทธิ์ |
| Routine | `/liff/routine` | summary, timing filters, pagination, detail, own-task create/edit/delete, occurrence reads, version conflict และ reminder deep link ตาม flag/สิทธิ์ |
| IT requester | `/liff/it`, `/liff/it/[ticketId]` | แจ้งปัญหา สร้าง/ติดตาม Ticket และสนทนาใน Ticket ตาม requester capability; ไม่มี operator navigation |

ทุก route ใช้ shared shell และ bootstrap/session boundary เดียวกัน:

```text
/liff
/liff/stock
/liff/leave
/liff/routine
```

## 2. Production environment variables

ใช้ `.env.example` เป็นรายการตั้งต้น ห้ามคัดลอกค่า secret ตัวอย่างไป production และห้ามใส่ค่า secret ใน `NEXT_PUBLIC_*`

### 2.1 Unified LIFF และ application baseline

| Variable | ใช้ทำอะไร | เจ้าของ/แหล่งค่าเชิงปฏิบัติการ |
| --- | --- | --- |
| `NEXT_PUBLIC_LINE_LIFF_ID` | LIFF ID ที่ client ใช้ `liff.init` และใช้สร้าง Rich Menu URL | LINE Login Console; เป็น identifier ที่เปิดเผยได้และต้องตั้งก่อน build |
| `LINE_LOGIN_CHANNEL_ID` | channel ID ที่ server ส่งให้ LINE ID-token verification ตรวจ `aud` | LINE Login Channel ใน LINE Developers Console |
| `LINE_APP_CHANNEL_ACCESS_TOKEN` | token ของ NHFapp Messaging API Channel สำหรับ Unified Rich Menu, targeted Leave/Routine/Stock push, IT Ticket events ทุกเหตุการณ์ใน `modules/it/domain/ticket-notification.ts` และ Email Request personal LINE สำหรับผู้มี `email.request.read / ALL`; ไม่ได้กำหนด Stock legacy channel | secret manager / NHFapp Messaging API Channel ของ NHF Official Account |
| `LINE_APP_CHANNEL_SECRET` | channel secret ของ NHFapp Messaging API Channel | LINE Developers Console; เก็บใน secret manager |
| `LINE_LIFF_SESSION_SECRET` | secret สำหรับเซ็น NHFapp HttpOnly LIFF session | secret manager; production ต้องยาวอย่างน้อย 32 ตัวอักษรและต้องสุ่ม |
| `LINE_LIFF_SESSION_TTL_SECONDS` | อายุ LIFF session | deployment configuration; integer `1` ถึง `86400` |
| `NEXT_PUBLIC_FEATURE_LEAVE` | เปิด/ปิด Leave | release configuration ก่อน build; `true` เพื่อเปิด |
| `NEXT_PUBLIC_FEATURE_ROUTINE` | เปิด/ปิด Routine | release configuration ก่อน build; `true` เพื่อเปิด |
| `DATABASE_URL` | MySQL/Prisma สำหรับ user, link, Stock, Leave, Routine และ outbox | database secret/configuration |
| `AUTH_ACCESS_TOKEN_SECRET` | secret ของ normal NHFapp authentication/dashboard | secret manager; ไม่ใช้ร่วมกับ LIFF session secret |
| `PUBLIC_APPROVE_URL` | public HTTPS origin สำหรับ dashboard/approval และ notification links ที่ไม่ใช่ LIFF | deployment configuration; ห้ามเป็น localhost ใน production |

หมายเหตุ: `CSRF_ENFORCEMENT_MODE` ถูกนำออกเมื่อ 2026-11-14 และไม่มีผลแม้ยังตั้งค้างไว้บน server; ทุก guarded route บังคับ CSRF เสมอ

ตัวอย่างชื่อ variable เท่านั้น:

```env
NEXT_PUBLIC_LINE_LIFF_ID=
LINE_LOGIN_CHANNEL_ID=
LINE_APP_CHANNEL_ACCESS_TOKEN=
LINE_APP_CHANNEL_SECRET=
LINE_LIFF_SESSION_SECRET=
LINE_LIFF_SESSION_TTL_SECONDS=3600
NEXT_PUBLIC_FEATURE_LEAVE=false
NEXT_PUBLIC_FEATURE_ROUTINE=false
```

ห้ามเติมค่าจริงในเอกสารนี้ และห้ามส่ง token, secret, ID token หรือ cookie เข้า log

### 2.2 LIFF session และ feature semantics

- หากไม่ตั้ง `LINE_LIFF_SESSION_TTL_SECONDS` implementation ใช้ default `3600` วินาที (1 ชั่วโมง)
- ค่าที่ตั้งต้องเป็น integer มากกว่า `0` และไม่เกิน `86400` วินาที (24 ชั่วโมง)
- production ที่ตั้ง `LINE_LIFF_SESSION_SECRET` สั้นกว่า 32 ตัวอักษรจะไม่ผ่าน configuration validation
- session หมดอายุแล้ว read request กู้ session และ replay ได้หนึ่งครั้ง; mutation ไม่ replay อัตโนมัติ
- ใน production หากไม่ตั้ง Leave/Routine flag จะได้ disabled เพราะ fallback ไม่เปิด feature เมื่อ `NODE_ENV=production`
- `NEXT_PUBLIC_*` ถูกฝังใน client bundle ต้องตั้งก่อน `npm run build` และ rebuild เมื่อเปลี่ยนค่า

| Module | Source of truth | เมื่อปิด |
| --- | --- | --- |
| Stock | ไม่มี Stock feature flag ใน implementation ปัจจุบัน | ยัง available ตามสิทธิ์ปกติ |
| Leave | `NEXT_PUBLIC_FEATURE_LEAVE` | Home, direct route และ Leave API สอดคล้องกันว่า unavailable/ปฏิเสธ |
| Routine | `NEXT_PUBLIC_FEATURE_ROUTINE` | Home, direct route และ Routine API unavailable; scheduler ตอบ successful no-op |

### 2.3 Email, storage และ maintenance

| Variable/asset | ใช้เมื่อ |
| --- | --- |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | เลือก provider และกำหนด sender ของอีเมล production ผ่าน Microsoft Graph |
| `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Microsoft Entra application authentication สำหรับ Microsoft Graph |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Manual rollback provider; ตั้งค่าครบเมื่อเลือก `EMAIL_PROVIDER="smtp"` |
| `.uploads/` | รูป Stock และ private attachments ของ Leave/IT; ต้องอยู่บน persistent disk (`.uploads/private/leave/` และ `.uploads/private/it/` ต้องไม่เปิดเป็น public files) |
| `LEAVE_ATTACHMENT_CLEANUP_SECRET` | เปิด scheduled orphan cleanup ของ private leave attachments |
| `IT_ATTACHMENT_CLEANUP_SECRET` | ป้องกัน scheduled orphan cleanup ของ private IT attachments |
| `AUTH_CLEANUP_SECRET`, `AUDIT_LOG_CLEANUP_SECRET` | เปิด maintenance endpoint ของ auth/audit ตาม deployment policy |

Outbound email production ใช้ Microsoft Graph แบบ application authentication
(OAuth 2.0 client credentials) โดยไม่ต้องมี interactive/delegated user login:

```dotenv
EMAIL_PROVIDER="microsoft-graph"
EMAIL_FROM="nhfapp@thainhf.org"
EMAIL_FROM_NAME="NHFapp"

MICROSOFT_TENANT_ID="..."
MICROSOFT_CLIENT_ID="..."
MICROSOFT_CLIENT_SECRET="..."
```

หากไม่ได้กำหนด `EMAIL_PROVIDER` ระบบใช้ `microsoft-graph` เป็นค่าเริ่มต้น;
provider value ที่ไม่รองรับจะไม่ส่งอีเมล

ใน Microsoft Entra ให้เพิ่ม Microsoft Graph **Application permission** `Mail.Send`
และ grant **admin consent** ก่อนเปิดส่งจริง แอปส่งในนาม mailbox
`nhfapp@thainhf.org`; ต้องตั้ง `EMAIL_FROM` ให้ตรงกับ mailbox นี้ ห้ามใส่ค่า
credential จริงใน repository หรือเอกสาร

Graph `202 Accepted` หมายถึงคำขอได้รับการยอมรับให้ process เท่านั้น ไม่ได้ยืนยันว่า
อีเมลส่งถึง mailbox ปลายทางแล้ว

Manual rollback ใช้ `EMAIL_PROVIDER="smtp"` พร้อม SMTP Gmail configuration ด้านล่าง
แล้ว reload/restart application เพื่อให้ process โหลดค่าใหม่ ไม่มี automatic
Graph → SMTP fallback โดยตั้งใจ เพื่อไม่ให้การส่งซ้ำจากผลลัพธ์ Graph ที่คลุมเครือ
สร้างอีเมลซ้ำจากคนละ provider

```dotenv
EMAIL_PROVIDER="smtp"
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="it.nhfservice@gmail.com"
SMTP_PASS="..."
```

รายละเอียด permission, backup, restore, reverse proxy และ cleanup ของ Leave/IT attachments อยู่ใน [Storage and attachment operations](./storage-and-attachments.md)

### Existing notification integrations

ห้ามนำ `LINE_APP_CHANNEL_ACCESS_TOKEN` ไปแทน token ของ integration เดิมโดยอัตโนมัติ แต่ละ channel เป็น configuration แยกกัน:

| Integration | Variables | Current responsibility |
| --- | --- | --- |
| Existing Stock Messaging integration | `LINE_STOCK_CHANNEL_ACCESS_TOKEN`, `LINE_STOCK_CHANNEL_SECRET` | Stock request LINE broadcast และ low-stock LINE broadcast |
| Existing IT compatibility/webhook | `LINE_IT_CHANNEL_ACCESS_TOKEN`, `LINE_IT_CHANNEL_SECRET` | Legacy low-level transport compatibility and inbound webhook signature verification; Email Request no longer uses team-user or broadcast delivery |
| Retained legacy outbound webhook compatibility | `LINE_WEBHOOK_URL` | optional external compatibility integration; แยกจาก inbound `/api/line/webhook`, ไม่ใช่ LIFF endpoint และไม่ใช่ `LINE_APP` token; live external usage ต้องยืนยันก่อนถอดออก |

Email Request and IT Ticket now use the Unified NHFapp Messaging API for personal
LINE. Legacy `LINE_IT_TEAM_USER_ID`/broadcast delivery is retired for Email Request;
the variable has no current runtime consumer. `LINE_IT_CHANNEL_SECRET` remains
used by the inbound `/api/line/webhook` signature check. The generic low-level
`LINE_IT_CHANNEL_ACCESS_TOKEN` sender exports remain compatibility code, with no
current Email Request producer.

```text
EMAIL_REQUEST parent outbox
    → configured `email.request.read / ALL` audience
    → per-recipient EMAIL_REQUEST_EMAIL / EMAIL_REQUEST_LINE child rows
    → selected email provider or sendAppLineNotification({ userId, ... }) independently
    → account email or LineAccountLink
    → canonical Email Request Dashboard route

IT_TICKET_IN_APP + IT_TICKET_EMAIL + eligible IT_TICKET_LINE
    → transactionally persisted with Ticket business fact
    → shared Inbox / selected email provider / sendAppLineNotification({ userId, ... })
    → requester Dashboard / requester LIFF, or operator Dashboard Ticket
```

IT Ticket LINE covers every event in `modules/it/domain/ticket-notification.ts`. Requester destinations continue
to use `/liff/it/<ticketId>` through the existing LIFF URL builder. Operator
destinations use the canonical `/dashboard/it/queue/<ticketId>` Dashboard Ticket
route already used by the operator queue UI. Operator LIFF is not introduced;
LIFF remains requester-only. Existing login and authenticated return behavior is
unchanged. Email and LINE include a short event message, Ticket number, and CTA;
they omit Ticket descriptions, comment bodies, attachment content/storage keys,
and authorization grant details. Ticket recipient and stale-event policies remain
unchanged.
Leave notification ใช้ **in-app และ email** ผ่าน Leave notification/outbox workflow เดิม และเพิ่ม targeted personal LINE ผ่าน NHFapp OA สำหรับ workflow events ตาม [การแจ้งเตือน](../integrations/notifications.md) โดยไม่เปลี่ยน recipient semantics หรือ authorization ของ Leave

`BOOTSTRAP_ADMIN_EMAILS` ใช้ตอน seed/bootstrap เท่านั้น ส่วน `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` ใช้เมื่อ deployment เลือก Docker Compose MySQL

crontab ของ maintenance/cron endpoint รันบนเครื่องเดียวกับแอปและเรียก `http://127.0.0.1:3000` โดยตรง ไม่เรียกผ่าน public domain เพราะ endpoint เหล่านี้ถูกปิดจากภายนอกที่ Cloudflare Tunnel (ดู [Scheduled Maintenance](#scheduled-maintenance)) ส่วน link ใน notification ใช้ `PUBLIC_APPROVE_URL` ไม่ใช่ Host ของ request ที่ cron ส่งมา

Shared secret ของ maintenance/cron endpoint ทุกตัว (`AUTH_CLEANUP_SECRET`, `AUDIT_LOG_CLEANUP_SECRET`, `IT_ATTACHMENT_CLEANUP_SECRET`, `LEAVE_ATTACHMENT_CLEANUP_SECRET`, `NOTIFICATION_OUTBOX_CRON_SECRET`, `ROUTINE_SCHEDULER_CRON_SECRET`, `IT_TICKET_AUTO_CLOSE_CRON_SECRET`) ต้องยาว **อย่างน้อย 32 ตัวอักษรหลัง trim**; ค่าที่สั้นกว่าถือว่ายังไม่ได้กำหนดและ endpoint ตอบ `503` เช่นเดียวกับ `AUTH_ACCESS_TOKEN_SECRET` ที่ต้องยาวอย่างน้อย 32 ตัวอักษร มิฉะนั้นการออกและตรวจ access token จะล้มเหลว ใช้เช่น `openssl rand -base64 48` สร้างค่าใหม่

## 3. LINE Developers Console checklist

### Provider และ channel architecture

- [ ] LINE Login Channel ที่มี LIFF และ NHFapp Messaging API Channel ที่ใช้ `LINE_APP_CHANNEL_ACCESS_TOKEN` อยู่ใต้ **LINE Provider เดียวกัน** — หากต่าง Provider ให้ `NO-GO`
- [ ] บันทึก Provider display name/identifier (ถ้า console แสดง), `LINE_LOGIN_CHANNEL_ID` และ NHFapp Messaging API Channel ID เป็น safe evidence เท่านั้น
- [ ] LIFF application อยู่บน LINE Login Channel เดียวกับ `LINE_LOGIN_CHANNEL_ID`
- [ ] NHFapp Messaging API Channel เป็น channel ของ OA ที่ผู้ใช้จะเพิ่มเป็นเพื่อนและเป็น OA ที่ส่ง Unified Rich Menu/personal Leave-Routine-Stock-result push
- [ ] ห้ามพยายาม derive หรือยืนยัน Provider identity จาก channel access token ใน application/operator script; ตรวจใน LINE Developers Console โดย human operator

### LINE Login / LIFF application

- [ ] Production Channel ID ตรงกับ `LINE_LOGIN_CHANNEL_ID`
- [ ] มี LIFF application production และ LIFF ID ตรงกับ `NEXT_PUBLIC_LINE_LIFF_ID`
- [ ] ตั้ง scope `openid` เพราะ code ใช้ `liff.getIDToken()` และ server ตรวจ ID token
- [ ] ไม่เพิ่ม `profile`/`email` scope ที่ code ไม่ได้ใช้โดยไม่มีการอนุมัติเปลี่ยน integration
- [ ] LIFF Endpoint URL เป็น base application endpoint แบบ HTTPS:

  ```text
  https://<production-domain>/liff
  ```

- [ ] production domain, HTTPS certificate และ reverse proxy ใช้งานได้
- [ ] LIFF app เปิดให้กลุ่มผู้ใช้ที่ตั้งใจให้ใช้งานได้
- [ ] staging/production ใช้ LIFF ID, endpoint และ token คนละชุดอย่างชัดเจน

LIFF Endpoint URL คือ `/liff` ไม่ใช่ module route ส่วน Rich Menu action ใช้ URL ที่ผ่าน builder เดิม:

```text
https://liff.line.me/<LIFF_ID>/stock
https://liff.line.me/<LIFF_ID>/leave
https://liff.line.me/<LIFF_ID>/routine
```

## 4. Messaging API และ Official Account checklist

- [ ] `LINE_APP_CHANNEL_ACCESS_TOKEN` เป็น token ของ NHFapp Messaging API Channel ที่ผูกกับ NHF Official Account ถูกตัว
- [ ] `LINE_APP_CHANNEL_SECRET` เป็น channel secret ของ NHFapp Messaging API Channel เดียวกัน
- [ ] token มีสิทธิ์สำหรับ Unified Rich Menu และ personal Leave/Routine/Stock-result/IT requester Ticket push
- [ ] OA ตรงกับ token คือ OA ที่ test identities เพิ่มเป็นเพื่อน
- [ ] ยืนยันด้วย human console check ว่า LINE Login Channel และ NHFapp Messaging API Channel อยู่ใต้ LINE Provider เดียวกัน
- [ ] ไม่มี token/channel secret ใน `NEXT_PUBLIC_*`, source control, shell transcript, application log หรือ monitoring payload
- [ ] หลัง scheduler/outbox พร้อม ทดสอบ Routine LINE push ด้วย linked test user และตรวจ deep link

### Existing notification integrations checklist

- [ ] หาก Stock LINE notifications ยังเปิดใช้ ให้ตรวจ `LINE_STOCK_CHANNEL_ACCESS_TOKEN`/`LINE_STOCK_CHANNEL_SECRET` และทดสอบ Stock request/low-stock broadcast แยกจาก `LINE_APP`
- [ ] สำหรับ Email Request / IT Ticket personal LINE ให้ตรวจ `LINE_APP_CHANNEL_ACCESS_TOKEN`, configured capability recipients และ `LineAccountLink`; `LINE_IT_TEAM_USER_ID`/broadcast ไม่ใช่ current delivery path
- [ ] Leave acceptance ตรวจ **in-app, email และ personal LINE** ตาม workflow ปัจจุบัน; ยืนยันว่า unlinked user ยังไม่กระทบช่องทางเดิม และ LIFF action ให้ server ตรวจ authorization อีกครั้ง
- [ ] หากใช้ `/api/line/webhook` ให้ตั้ง secrets ของ webhook integration ตาม code ปัจจุบัน (`LINE_IT_CHANNEL_SECRET`/`LINE_STOCK_CHANNEL_SECRET`)

## 5. Unified Rich Menu source of truth

ใช้ source เดียวเท่านั้น:

```text
assets/line/nhf-rich-menu.png
scripts/generate-nhf-rich-menu.ts
lib/line/rich-menu.ts
scripts/line-rich-menu.ts
```

สำหรับ production Unified LIFF ให้ใช้ package commands ใน section นี้เท่านั้น ไม่ใช้ helper/เอกสาร Rich Menu แบบ Routine-only ที่เป็น historical artifact

เมนู Unified มี layout คงที่:

```text
Stock | Leave | Routine | IT
```

แบ่งเป็นสี่พื้นที่แนวนอนเท่ากัน ขนาดละ `625×843` pixels ที่ x=`0`, `625`, `1250`, `1875`; พื้นที่ IT เปิด requester root `/liff/it` ผ่าน LIFF URL มาตรฐาน. ต้องคง validation: PNG/JPEG ที่อ่านได้, asset ปัจจุบันเป็น PNG, `2500×843` pixels, ไม่เกิน `1,000,000` bytes, tappable areas อยู่ใน bounds และไม่ทับกัน และทุก action เป็น `https://liff.line.me/<LIFF_ID>/...`

### คำสั่ง

```bash
npm run line:richmenu:status
npm run line:richmenu:provision
npm run line:richmenu:provision -- --apply
```

| คำสั่ง | ความหมาย |
| --- | --- |
| `status` | อ่าน configuration และ current Messaging API default เมื่อ token พร้อม; ไม่เปลี่ยน LINE state |
| `provision` | validate config, URL, feature state และ asset แบบ dry-run; ไม่เรียก LINE mutation API |
| `provision -- --apply` | validate → create → upload → set default → GET verify; เปลี่ยน production state |

`provision` อาจล้มด้วย missing local configuration ได้โดยไม่ใช่ product failure ต้องรันใน environment ที่ตั้งใจใช้งานและแก้ config ให้ครบ

### ขั้นตอนเปลี่ยนภาพ Unified Rich Menu v1.5 สำหรับผู้ปฏิบัติงานที่ได้รับอนุญาต

1. ยืนยัน Official Account และ Messaging API Channel เป้าหมายจาก LINE Developers Console และแหล่งจัดเก็บ secret ที่องค์กรอนุมัติ ใช้ไฟล์ `.env` เพื่อโหลดค่าตามขั้นตอนที่กำหนด และยืนยันตัวตนของช่องทางแยกต่างหาก เก็บ access token ไว้ใน secret store และงดแสดงค่าใน log หรือหลักฐานตรวจรับ
2. รัน `npm run line:richmenu:status` แล้วบันทึก default Rich Menu ID ปัจจุบันในบันทึกการปฏิบัติงานที่จำกัดสิทธิ์ หากระบุ ID เดิมไม่ได้ สถานะกำกวม หรือเมนูจัดการจาก OA Manager ให้หยุดตรวจสอบกับเจ้าของช่องทาง และจัดทำขั้นตอนกู้คืนที่เหมาะกับระบบที่ใช้งานจริงก่อนขอเปิดใช้ภาพใหม่
3. รัน `npm run line:richmenu:verify` เพื่อตรวจลายนิ้วมือของไฟล์ต้นทางและความถูกต้องของ PNG แบบออฟไลน์ หากไฟล์ต้นทางเปลี่ยนตามที่อนุมัติหรือการเผยแพร่ไฟล์ค้าง ให้ตรวจสาเหตุ รัน `npm run line:richmenu:asset` ตรวจภาพที่ความกว้าง 320–430px และขนาดเต็ม รัน verify ซ้ำ แล้วส่ง PNG กับ manifest ให้ตรวจพร้อมกัน เมื่อผ่านแล้วจึงรัน `npm run line:richmenu:provision` แบบ dry-run เพื่อตรวจขนาด 2500 × 843px จำนวนไบต์ พื้นที่กดทั้งสี่ URL LIFF และสถานะโมดูล ทั้งสามคำสั่งทำงานโดยไม่เรียก LINE API
4. ขออนุมัติภาพ ช่องทางเป้าหมาย default ID เดิม การจับคู่ปลายทาง และแผน rollback จากนั้นผู้ปฏิบัติงานที่ได้รับอนุญาตจึงรัน `npm run line:richmenu:provision -- --apply` ตาม launch gate ในคู่มือนี้ คำสั่งสร้างเมนู อัปโหลดภาพ ตั้ง default และตรวจผล หาก LINE ตอบกลับกำกวม ให้ตรวจสถานะก่อนดำเนินการครั้งถัดไป
5. รัน `npm run line:richmenu:status` เพื่อยืนยัน default ID ใหม่ เปิดแชต LINE บนมือถืออีกครั้ง แล้วแตะทั้งสี่ช่อง ตรวจปลายทาง LIFF หน้าของโมดูลที่ยังไม่เปิดใช้ การเชื่อมบัญชี และสิทธิ์ผู้ใช้ เผื่อเวลาให้ค่า default เผยแพร่ไปยังแอป และตรวจว่าบัญชีทดสอบมี per-user Rich Menu ที่แสดงทับ default หรือไม่ เก็บการตั้งค่า per-user ตามเดิม [วิธีตั้ง default Rich Menu ของ LINE](https://developers.line.biz/en/docs/messaging-api/using-rich-menus/)
6. เก็บเมนูเดิมไว้ระหว่างตรวจรับ หากต้องย้อนกลับ ใช้ dry-run ของ `set-default` กับ ID เดิมที่ยืนยันแล้วก่อนขออนุมัติ `--apply` ตามตัวอย่างด้านล่าง ตรวจสถานะที่คืนกลับและเปิดแชตบนมือถือเพื่อยืนยันภาพอีกครั้ง

### Rollback helper

คำสั่ง set default ใช้ target ที่ operator ระบุ และ dry-run เป็นค่าเริ่มต้น:

```bash
npm run line:richmenu:set-default -- --rich-menu-id=<previous-richMenuId>
npm run line:richmenu:set-default -- --rich-menu-id=<previous-richMenuId> --apply
```

รับประกันว่า validate รูปแบบ `richmenu-...`, พิมพ์ target ก่อน operation, ไม่มี `--apply` ไม่เรียก API, มี `--apply` POST แล้ว GET verify, ไม่ลบเมนูใด ๆ และไม่พิมพ์ channel access token ใน provider error

ก่อนเปิดเมนูใหม่ต้องบันทึก previous default ID, new ID, timestamp, operator และ deployment SHA ถ้า status เป็น `not-set`, `managed-elsewhere` หรือ `unavailable` ห้ามเดา rollback ID ให้ resolve กับ LINE/OA owner ก่อน

ห้ามลบเมนูเดิมจนพ้น acceptance/monitoring window

## 6. Database และ deployment readiness

Phase 5B มี forward-only migration สำหรับเพิ่ม enum ของ personal LINE child outbox
(`20260902090000_add_app_line_notification_outbox_types`) โดยไม่เพิ่ม column หรือแก้ข้อมูลเดิม

Production database rule:

```bash
npx prisma migrate deploy
```

ต้อง backup database ตาม deployment policy ก่อน migration ห้ามใช้ `prisma migrate dev`, `prisma db push` หรือ destructive manual SQL เป็นขั้นตอนปกติของ production rollback

Audit record เก่าของ `LEAVE_REQUEST_SPECIAL_REASON_UPDATE` ที่เคยเก็บข้อความเหตุผลพิเศษดิบ ถูกป้องกันที่ API แล้ว
การแก้ข้อมูลใน database เป็นงานแยกที่ต้องได้รับอนุมัติก่อน ดู [Leave special-reason audit remediation](./leave-special-reason-audit-remediation.md)

Application rollback หลัง forward migration ต้องใช้ application version ที่รองรับ schema ปัจจุบัน หากมี attachment schema อยู่ ให้เก็บ schema และไฟล์ไว้ แล้ว deploy forward fix ที่ทดสอบแล้วแทนการ drop/ย้อน migration แบบฉุกละหุก

## 7. Routine scheduler และ notification outbox

### 7.1 Routine scheduler

Entry point:

```text
POST /api/cron/routine-scheduler
Header: x-routine-secret: <ROUTINE_SCHEDULER_SECRET>
Secret source: ROUTINE_SCHEDULER_CRON_SECRET
```

Contract ที่ operator ต้องตรวจ:

| เงื่อนไข | ผลที่คาดหวัง |
| --- | --- |
| secret ไม่ได้ตั้ง | HTTP `503` |
| header ไม่ตรง | HTTP `403` |
| Routine feature disabled | HTTP สำเร็จ, `success: true`, `featureEnabled: false`, counters เป็นศูนย์ และไม่สร้าง occurrence/reminder |
| secret ถูกต้อง + Routine enabled | scheduler executes; ถ้าไม่มี error จะ `success: true` |
| execution มี item error | HTTP `500`, `success: false` และมี counters เพื่อสืบสวน |

fields ที่ต้องอ่านจาก response/log:

```text
occurrencesCreated
remindersConsidered
outboxEnqueued
duplicatesSkipped
inactiveSkipped
noRecipientSkipped
errors
contractRemindersConsidered
contractOutboxEnqueued
contractDuplicatesSkipped
contractNoRecipientSkipped
```

`contract*` เป็น current contract-reminder counters ที่ต้องเก็บใน acceptance evidence เมื่อ response มีค่าเหล่านี้

Scheduler ทำหน้าที่สร้าง occurrence และ enqueue parent reminder work เท่านั้น ไม่ได้ส่ง email/LINE เอง

### 7.2 Notification outbox

Entry point:

```text
POST /api/cron/notification-outbox
Header: x-outbox-secret: <NOTIFICATION_OUTBOX_SECRET>
Secret source: NOTIFICATION_OUTBOX_CRON_SECRET
```

Contract:

| เงื่อนไข | ผลที่คาดหวัง |
| --- | --- |
| secret ไม่ได้ตั้ง | HTTP `503` |
| header ไม่ตรง | HTTP `403` |
| header ถูกต้อง | เรียก `processOutbox()` และคืน `success`, `processed`, `failed` |

ปัจจุบัน processor claim ได้สูงสุด 10 รายการต่อ invocation, retry สูงสุด 3 attempts และรายการที่ไม่สำเร็จตาม policy จะเข้าสถานะ `DEAD`

Flow ที่ต้องเข้าใจตรงกัน:

```text
Routine scheduler
    → สร้าง occurrence
    → enqueue parent reminder work

Notification outbox
    → claim parent work
    → สร้าง in-app notification
    → enqueue/process email child event เมื่อมี email ที่ถูกต้อง
    → enqueue/process LINE child event เมื่อมี LineAccountLink
```

ทั้งสอง job ต้องมี owner/configuration แยกกัน แม้จะเรียกใน schedule เดียวกันได้

### 7.3 Cron ownership และความถี่

- application ไม่มี in-process cron; external scheduler เป็น owner ของ HTTP invocation
- production ต้องมี owner เดียวต่อ job อย่าตั้ง scheduler หลายตัวให้เรียก endpoint เดียวกันโดยไม่ตั้งใจ
- repository ไม่ hardcode ความถี่ของ external scheduler; operator ต้องตัดสินใจและบันทึกความถี่จริงใน evidence
- deployment documentation เดิมยกตัวอย่างเรียก scheduler และ outbox ทุก 1 นาที ซึ่งเป็น operational choice ไม่ใช่ contract ที่ application บังคับ
- cron เรียก `http://127.0.0.1:3000` โดยตรง จึงไม่มี proxy timeout คั่นกลาง; ตั้ง client/job timeout (`--max-time`) ตาม workload และให้น้อยกว่ารอบของ cron เพื่อไม่ให้ invocation ซ้อนกันโดยไม่จำเป็น
- monitor HTTP status และ response body ของทั้งสอง endpoint แยกกัน

ตัวอย่าง smoke command รันบนเครื่อง origin ใช้ shell variable ของ cron runner และไม่พิมพ์ค่า secret:

```bash
curl --fail --silent --show-error --max-time 50 --request POST \
  --header "x-routine-secret: ${ROUTINE_SCHEDULER_CRON_SECRET}" \
  http://127.0.0.1:3000/api/cron/routine-scheduler

curl --fail --silent --show-error --max-time 50 --request POST \
  --header "x-outbox-secret: ${NOTIFICATION_OUTBOX_CRON_SECRET}" \
  http://127.0.0.1:3000/api/cron/notification-outbox
```

ใช้ placeholder/secret manager เท่านั้น ห้ามใส่ค่า secret จริงใน shell history และห้ามใช้ `set -x` รอบคำสั่งที่มี secret-bearing header

### 7.4 Reminder acceptance

ใช้ dedicated test task/occurrence และ test identity ที่ตกลงกับ operator:

```text
occurrence generated
→ reminder considered
→ parent outbox event created
→ notification outbox runs
→ in-app notification visible
→ email delivery เมื่อ provider/recipient พร้อม
→ Routine targeted LINE push delivery เมื่อ LINE account linked และ OA เป็นเพื่อน
→ LIFF deep link เปิด task/occurrence ที่ถูกต้อง
```

ผู้รับที่ไม่มี `LineAccountLink` ต้องยังได้ช่องทางที่เปิดใช้งานอยู่โดยไม่สร้าง Routine LINE child event ให้ผู้รับคนนั้น
Leave notification acceptance ให้ตรวจ **in-app, email และ personal LINE** ตาม [การแจ้งเตือน](../integrations/notifications.md) โดยยืนยันว่า unlinked user ยังได้ช่องทางเดิม และ LINE action link เปิด LIFF ที่ให้ server ตรวจ authorization อีกครั้ง

## 8. Leave attachment production readiness

ทำตาม [Storage and attachment operations](./storage-and-attachments.md) และยืนยันอย่างน้อย:

- `.uploads/private/leave` เป็น persistent storage และ process user อ่าน/เขียนได้
- ไม่ expose directory นี้ด้วย Nginx static `alias` หรือ public URL
- database table `leave_attachments` กับ private files ถูก backup/restore เป็น snapshot ที่สอดคล้องกัน
- production ปัจจุบันไม่มี Nginx ใน request path (Cloudflare Tunnel → Next.js โดยตรง) จึงไม่มี reverse-proxy body limit; request boundary 25 MB ของ attachment ถูกบังคับในชั้นแอปแล้ว และ limit ในชั้นแอปทั้งหมดสรุปไว้ที่ [App-level request body limits](./storage-and-attachments.md#app-level-request-body-limits) หากใช้ topology สำรองผ่าน Nginx ให้คง `client_max_body_size 25m` และ timeout ที่เหมาะสม
- upload รองรับ JPG, PNG, WEBP และจัดเก็บผลลัพธ์เป็น WebP
- จำกัดสูงสุด 3 ไฟล์, ไฟล์ละไม่เกิน 8 MB, รวมไม่เกิน 20 MB และ request boundary 25 MB
- ผู้ใช้ทดสอบเลือกภาพจาก smartphone แล้ว upload/retrieve ได้จริง
- ไฟล์ใหญ่เกิน, aggregate ใหญ่เกิน และภาพไม่ถูกต้องถูก reject อย่างปลอดภัย
- owner/approver ที่มีสิทธิ์เปิดได้ ส่วน employee อื่นและผู้ไม่มีสิทธิ์ถูกปฏิเสธโดยไม่เห็น storage path

## 9. ลำดับการ deploy production และ LIFF gate ที่ต้องผ่าน

ทำตามลำดับนี้ทุก release; [production acceptance](./production-acceptance.md) ของ release ก่อนหน้าใช้แทนการตรวจครั้งนี้ไม่ได้ หยุดเมื่อ gate ใดไม่ผ่าน และห้าม activate Rich Menu ใหม่ก่อน LIFF gate และ acceptance ผ่าน

1. Freeze release commit SHA และตรวจว่า source/artifact ตรงกับ revision ที่ review แล้ว
2. ตรวจ production configuration, LINE Provider, LINE Login channel, LIFF ID, NHFapp Messaging API Channel, Microsoft Entra email settings, SMTP rollback settings, feature flags และ `NEXT_PUBLIC_*` ก่อน build; ห้าม log หรือ commit ค่า secret
3. Backup MySQL และ persistent `.uploads/` จากช่วงเวลาที่สอดคล้องกัน รวม Leave และ IT private attachments; ตรวจสิทธิ์ของ non-root process ตาม [storage operations](./storage-and-attachments.md)
4. รัน `npm ci` และ `npx prisma generate`
5. รัน repository verification: `npm run architecture:check`, `npm run lint:strict`, `npm run typecheck` และ `npm run test -- path/to/relevant-release.test.ts`; พิจารณา `npm run test` เฉพาะ release ที่เสี่ยงกระทบหลายส่วน
6. รัน `npm run build` ด้วย configuration ที่สอดคล้องกับ production หลังตั้ง `NEXT_PUBLIC_*`
7. รัน `npx prisma migrate deploy` หลัง backup เท่านั้น; migration production เดินหน้า ห้ามใช้ `prisma migrate dev` หรือ `prisma db push` เป็นขั้นตอน deploy ปกติ
8. Deploy artifact/source ที่ตรงกับ release SHA แล้ว start/restart Next.js ผ่าน supervisor แบบ process เดียว โดย bind `127.0.0.1:3000` และใช้ persistent storage
9. ตรวจ origin health เช่น `curl --fail http://127.0.0.1:3000/` และ public HTTPS health ผ่าน Cloudflare Tunnel → `cloudflared` → Next.js `127.0.0.1:3000`; ยืนยันว่า maintenance/cron endpoint ตอบ `404` จากภายนอก ([Cloudflare Tunnel §9](./cloudflare-tunnel.md#9-การทดสอบจากภายนอก-origin-network)) และ validate ingress ด้วย `cloudflared tunnel ingress validate` เมื่อเปลี่ยน Tunnel configuration
10. **Mandatory LIFF post-deploy gate:** เปิด `/liff` ใน LINE in-app browser บน Android และ iPhone ตรวจ LIFF ID กับ production LINE Login channel และยืนยัน LINE Login Channel กับ NHFapp Messaging API Channel อยู่ใต้ Provider เดียวกัน
11. ทดสอบ LINE identity ที่ยังไม่ link เข้าสู่ account-link flow; linked user กลับมาแล้ว restore LIFF workforce session ได้; session หมดอายุแล้ว recovery ได้โดยไม่ replay mutation อัตโนมัติ
12. ทดสอบ Stock, Leave, Routine ที่เปิดใช้ และ IT requester flow รวม attachment, cross-module navigation, direct deep links และ server-side authorization เมื่อเปิด deep link โดยตรง
13. ตรวจ external owner ของ Routine scheduler และ notification outbox อย่างละหนึ่งราย ตรวจ invocation, outbox processing และ Email/LINE delivery ที่เปิดใช้ตาม contract ในหัวข้อ 7
14. รัน `npm run line:richmenu:status` แบบ read-only และ `npm run line:richmenu:provision` แบบ dry-run; ตรวจ URL, รูป และสี่พื้นที่ของเมนู โดยยังไม่ใช้ `--apply`
15. บันทึกผล release นี้ใน [production acceptance](./production-acceptance.md) ให้ครบ รวม device, storage, rollback readiness และ launch monitoring; human operator ตัดสิน GO/NO-GO
16. หลัง GO เท่านั้น บันทึก previous default Rich Menu ID, target/new ID ที่คาดหมาย, operator, เวลา และ SHA; จากนั้นผู้ปฏิบัติงานที่ได้รับอนุญาตรัน `npm run line:richmenu:provision -- --apply` เป็น final launch control
17. ตรวจ default menu ใหม่ด้วย `npm run line:richmenu:status`, เปิด chat ใหม่บน smartphone และติดตาม application, LIFF, scheduler, outbox, delivery และ attachments ระหว่าง post-launch monitoring

การ deploy application และ Rich Menu activation เป็นคนละ control. ถ้า status ไม่สามารถระบุ previous default menu/rollback target ได้ ให้หยุดก่อน `--apply`. Rollback application ต้องใช้ artifact ที่เข้ากันได้กับ forward-only schema; การคืน default Rich Menu ใช้ขั้นตอนในหัวข้อ 10

### Employee hire-date cutover — ทำครั้งเดียวก่อนเปิด feature

ใช้ขั้นตอนนี้เฉพาะ release ที่เริ่มใช้ nullable hire date ครั้งแรก โดยแทรกช่วงหยุด writes ก่อน start application รุ่นใหม่ ห้ามเพิ่ม cleanup เป็นงานที่รันทุก deployment และไม่ต้องให้ HR ตรวจหรืออนุมัติวันที่รายคน:

1. เตรียมและตรวจ release artifact รวม Node.js dependencies, CLI และ SQL ของ revision ที่ review แล้ว
2. สำรองฐานข้อมูลและทดสอบว่า restore ได้จริง เก็บ backup reference
3. หยุด application instances, imports, scheduler jobs และ integrations ทุกตัวที่เขียน employee พร้อมรอ requests เดิมจบ
4. ใช้ `npx prisma migrate deploy` เพื่อ apply nullable DATE และ durable receipt migrations
5. รัน `npm run employee:hire-date:assess` แบบ read-only
6. ตรวจจำนวนพนักงาน/วันที่และเป้าหมาย `host:port/database` ที่แสดง
7. รันคำสั่ง cutover ด้านล่างด้วย operator, verified backup reference และ target จริง
8. รัน `npm run employee:hire-date:verify` ต้องได้ `CUTOVER_VERIFIED` และไม่มี hire date ค้างอยู่ ณ ขอบเขตก่อนเปิด writes
9. Deploy/start application รุ่นใหม่
10. Smoke test employee create/edit/clear date, tenure และ CSV flows ด้วยบัญชีที่มีสิทธิ์
11. เปิดการใช้งานและ employee writers ตามปกติ

```sh
npm run employee:hire-date:cutover -- --apply --operator="operator@example.org" --backup-ref="verified-backup-reference" --confirm-writers-paused --confirm-target="127.0.0.1:3308/employee_nhf"
```

`cutover` ที่ไม่มี `--apply` เป็น dry run และไม่เขียนข้อมูล ไม่ต้องใช้ MySQL interactive client หรือกรอก expected counts เอง CLI อ่าน counts ใหม่ใน maintenance window และ SQL ตรวจ snapshot/จำนวนแถวอีกครั้งใน transaction หากไม่ตรงจะ rollback ทั้งหมด

ใช้ `DATABASE_URL` ตาม environment เดิม หรือกำหนด `EMPLOYEE_HIRE_DATE_DATABASE_URL` อย่างชัดเจนสำหรับบัญชี cutover ที่มีสิทธิ์เพิ่ม หากกำหนดค่าเฉพาะแล้วผิด/ว่าง CLI จะไม่ fallback ไปอีกฐาน ยืนยัน target ตามที่ assess แสดงจริง ภายใน Docker hostname/port อาจต่างจาก host CLI โหลด `.env*` จาก root ของ repository โดยไม่ขึ้นกับ working directory และไม่แสดง credentials

`--confirm-writers-paused` เป็นคำยืนยันของ operator ไม่ใช่หลักฐานว่า processes หยุดจริง เมื่อทำสำเร็จ receipt ป้องกันการรันซ้ำถาวร หลังกลับมาใช้งาน วันที่จริงที่กรอกใหม่เป็นข้อมูลที่ถูกต้อง และ verify อาจรายงาน `CUTOVER_VERIFIED_WITH_NEW_DATES` ได้ ห้ามล้างซ้ำเพื่อให้ count กลับเป็นศูนย์

หาก CALL ขาดการเชื่อมต่อ ผลอาจ commit แล้ว CLI ไม่ retry อัตโนมัติ ให้คง maintenance, รัน verify ใหม่ และให้ DBA ตรวจ routine ที่อาจค้างอยู่ CLI ไม่ overwrite routine เดิม การ verify ต้องมี audit evidence ครบ หาก audit หมดอายุตาม retention ให้ตรวจ archive/receipt แทนการ cleanup อีกครั้ง

รายละเอียดสิทธิ์ฐานข้อมูล, TLS, lifecycle, SQL สำหรับ troubleshooting และ rollback อยู่ใน [Employee hire date cutover](../architecture/employee-hire-date-migration.md)

### Leave legacy carry credit — ทำใน release ที่เพิ่มยอดลาสะสมเดิมครั้งแรก

Release นี้เพิ่มตาราง `leave_carry_credits` และ audit actions `LEAVE_CARRY_CREDIT_GRANT` / `LEAVE_CARRY_CREDIT_UPDATE` ผ่าน migration `20261207090000_leave_carry_credit` และตารางประวัติแบบเพิ่มต่อท้าย `leave_carry_credit_revisions` ผ่าน migration `20261208090000_leave_carry_credit_revisions` ทั้งสอง migration ต้อง apply พร้อมกันใน release เดียว ไม่มี backfill และไม่มีงานรันซ้ำทุก deployment กฎธุรกิจอยู่ใน [สเปกยอดลาสะสมเดิม](../features/leave-carry-credit.md)

1. Apply migration ทั้งสอง (`20261207090000_leave_carry_credit` แล้ว `20261208090000_leave_carry_credit_revisions`) ในขั้นตอนที่ 7 ของลำดับ deploy ด้านบน (`npx prisma migrate deploy` หลัง backup) และยืนยันว่า `npx prisma migrate status` ไม่มี migration ค้าง
2. หลัง application รุ่นใหม่ทำงานและผ่าน smoke test แล้ว ผู้ดูแลระบบ (ADMIN) ให้ความสามารถ **เพิ่มยอดลาสะสมเดิม** (`leave.carry_credit.manage`, ขอบเขต `ALL`) แก่ผู้ใช้ Team หรือ TeamRole ที่รับผิดชอบ ผ่าน Authorization Administration ADMIN ไม่มีสิทธิ์นี้โดยปริยาย
3. ให้ผู้ได้รับสิทธิ์ยืนยันว่าเห็นแท็บ **NHF Leave › ยอดลาสะสมเดิม** และผู้ไม่มีสิทธิ์ไม่เห็น ก่อนเริ่มบันทึกกรณีของ HR
4. บันทึกผลใน [production acceptance](./production-acceptance.md)

Rollback: ตารางและ enum values เป็นการเพิ่มเท่านั้น application รุ่นก่อนไม่อ่านตารางนี้ จึง rollback application ได้โดยไม่ย้อน schema (forward-only ตามหัวข้อนี้) ยอดยกมาที่ถูกบันทึกลง `leave_quotas` แล้วจะคงอยู่จนมีการคำนวณโควต้าครั้งถัดไปด้วยรุ่นก่อน ซึ่งจะคำนวณโดยไม่รวมยอดลาสะสมเดิม ถ้าต้องหยุดใช้ฟีเจอร์โดยไม่ rollback application ให้ถอนสิทธิ์ `leave.carry_credit.manage`; ห้ามลบแถวใน `leave_carry_credits` หรือ `leave_carry_credit_revisions` โดยตรง (FK ของ revision เป็น `RESTRICT`)

### Leave first carry-over year — ตรวจก่อนเปิดใช้โมดูล Leave

ระบบเริ่มที่ปีการลา 2027 และไม่ใช้แถวโควต้าของปีก่อนหน้า ([ADR 0006](../adr/0006-leave-first-carry-year.md)) ก่อนตั้ง `NEXT_PUBLIC_FEATURE_LEAVE=true` ให้รันคำสั่งอ่านอย่างเดียวนี้ และแจ้งผลให้เจ้าของระบบทราบ:

```sql
SELECT 'leave_quotas' AS source, year, leaveType, COUNT(*) AS rowCount
FROM leave_quotas
WHERE year < 2027
GROUP BY year, leaveType
UNION ALL
SELECT 'leave_carry_credits', year, leaveType, COUNT(*)
FROM leave_carry_credits
WHERE year < 2027
GROUP BY year, leaveType;
```

แถวที่พบไม่ต้องแก้หรือลบ: แถวใน `leave_quotas` ไม่มีผลต่อปี 2027 เป็นต้นไป รายการลาพักร้อนใน `leave_carry_credits` ถูกนับหนึ่งครั้งในยอดยกมาภายในสิทธิรวมสูงสุด 20 วัน และรายการลากิจไม่ถูกนับ การตรวจนี้มีไว้ให้ทราบว่ามีข้อมูลใดอยู่เท่านั้น

### Leave reports — ทำใน release ที่เปลี่ยนรายงานการลาเป็นแดชบอร์ดและ Excel ตามขอบเขตสิทธิ์

Release นี้เพิ่มความสามารถ `leave.report.read` และ `leave.report.export` (ADR 0005) ไม่มี migration, backfill หรือการเปลี่ยน grant อัตโนมัติ route เดิม `GET /api/leave/export` ถูกลบ รายละเอียดอยู่ใน [สเปกรายงานการลา](../features/leave-reports.md)

1. ผู้อนุมัติไม่ต้องตั้งค่าใด ๆ: ได้ขอบเขต `ASSIGNED` บน Dashboard โดยค่าเริ่มต้นของโดเมน (เห็นคำขอที่ยื่นถึงตนและยอดคงเหลือของทีมปัจจุบัน)
2. หลัง application รุ่นใหม่ผ่าน smoke test แล้ว ผู้ดูแลระบบ (ADMIN) มอบ **ดูรายงานการลา** (`leave.report.read`) และ/หรือ **ส่งออกรายงานการลา** (`leave.report.export`) ขอบเขต `ALL` แก่ผู้บริหารหรือ HR ที่ต้องเห็นทั้งองค์กร ผ่าน Authorization Administration ADMIN ไม่ได้ `ALL` โดยปริยาย
3. แจ้งผู้ใช้ว่ารายงาน "ทีมปัจจุบัน" และ "ประวัติการอนุมัติ" รวมเป็นมุมมอง **ทีมที่ฉันอนุมัติ** และไฟล์ทั้งองค์กรไม่มีข้อความเหตุผลการลา (แสดงเป็น ใช่/ไม่ใช่)

Rollback: ไม่มีการเปลี่ยน schema จึง rollback application ได้ตรง ๆ grant `leave.report.*` ที่มอบไว้จะไม่ถูกใช้โดยรุ่นก่อน (ถอนได้ภายหลังผ่าน Authorization Administration)

### Leave legacy carry credit — ทำใน release ที่ยกเลิกเลขที่อ้างอิง

Release นี้ใช้ migration `20261210090000_leave_carry_credit_drop_reference_no` ([ADR 0004](../adr/0004-leave-legacy-carry-credit.md) ส่วนแก้ไขเพิ่มเติม 2026-12-10) ซึ่ง **แก้ข้อมูลเดิมและลบคอลัมน์**: นำเลขที่อ้างอิงที่ไม่ว่างไปต่อท้าย `reason` ของ `leave_carry_credits` และ `leave_carry_credit_revisions` เป็นบรรทัด `(เลขที่อ้างอิงเดิม: ...)` แทนที่ CHECK `leave_carry_credits_values_valid` แล้วลบคอลัมน์ `referenceNo` ของทั้งสองตาราง

1. **Backup ฐานข้อมูลก่อน** ตามขั้นตอนที่ 7 ของลำดับ deploy ด้านบน และเก็บสำเนาสองตารางนี้แยกไว้เป็นหลักฐาน (`mysqldump` เฉพาะ `leave_carry_credits` และ `leave_carry_credit_revisions`)
2. รัน `npx prisma migrate deploy` แล้วยืนยันว่า `npx prisma migrate status` ไม่มี migration ค้าง
3. ตรวจผล: จำนวนแถวของทั้งสองตารางเท่ากับก่อน migration และ `SELECT COUNT(*) FROM leave_carry_credits WHERE reason LIKE '%เลขที่อ้างอิงเดิม:%'` เท่ากับจำนวนรายการที่มีเลขที่อ้างอิงก่อน migration (ทุกแถวเดิมมีเลขที่อ้างอิงเพราะ CHECK เดิมบังคับ)
4. หลัง smoke test ให้ผู้มี `leave.carry_credit.manage` โหลดแท็บ **NHF Leave › ยอดลาสะสมเดิม** ใหม่ หน้าที่เปิดค้างไว้จากรุ่นก่อนยังส่งช่องที่ยกเลิกแล้วและจะได้ 400 จนกว่าจะโหลดหน้าใหม่
5. บันทึกผลใน [production acceptance](./production-acceptance.md)

ถ้า migration ล้มเหลวกลางทาง: MySQL ไม่ย้อน DDL อัตโนมัติ และการรันคำสั่ง `UPDATE` ซ้ำจะต่อท้าย `reason` ซ้ำ ห้ามใช้ `prisma migrate resolve --applied` หรือรันซ้ำโดยไม่ตรวจ ให้ restore จาก backup ข้อ 1 แล้วจึงรันใหม่

Rollback: application รุ่นก่อนอ่านและเขียน `referenceNo` จึงใช้กับ schema ใหม่ไม่ได้ การ rollback application ต้อง restore สองตารางนี้จาก backup ข้อ 1 ด้วย (รายการที่บันทึกหรือแก้ไขหลัง release จะหายและต้องบันทึกใหม่) หรือ roll forward ด้วยการแก้ไขบน branch ใหม่

### Stock request — ตรวจ binary log ก่อน deploy release ที่สร้างคำขอเบิกด้วย READ COMMITTED

Release นี้ไม่มี migration แต่การสร้างคำขอเบิกใช้ isolation level `READ COMMITTED` ซึ่ง MySQL รองรับเฉพาะ binary log แบบ row-based รันคำสั่ง read-only นี้กับฐาน production ก่อน deploy:

```sql
SELECT @@log_bin, @@binlog_format;
```

- `ROW` (ค่าเริ่มต้นของ MySQL 8.0) หรือ `MIXED`: deploy ได้
- `STATEMENT` และ `@@log_bin` เป็น `1`: หยุดก่อน ต้องเปลี่ยน format ก่อน deploy ไม่เช่นนั้นการสร้างคำขอเบิกจะล้มเหลว
- `@@log_bin` เป็น `0`: deploy ได้

Rollback: ไม่มีการเปลี่ยน schema จึง rollback application ได้ตรง ๆ

## 10. Rich Menu rollback

### 10.1 Evidence ที่ต้อง capture ก่อน launch

```text
previous default richMenuId
new richMenuId
launch timestamp
operator
deployment commit SHA
```

ถ้าเมนูเดิมถูกจัดการโดย OA Manager/อีก channel หรือไม่สามารถอ่าน ID ได้ ให้หยุด launch จน owner ของ LINE configuration ระบุ rollback target ที่ deterministic

### 10.2 ขั้นตอน rollback เมนู

```text
incident detected
    → stop further rollout / stop Rich Menu activation
    → restore previous default richMenuId
    → verify current default with status
    → open smartphone chat and verify old menu
    → disable Leave/Routine feature flag เมื่อเหมาะสม
    → investigate application and preserve evidence
```

คำสั่งที่ใช้:

```bash
npm run line:richmenu:set-default -- --rich-menu-id=<previous-richMenuId>
npm run line:richmenu:set-default -- --rich-menu-id=<previous-richMenuId> --apply
npm run line:richmenu:status
```

การ rollback เป็นการ set previous default เท่านั้น ไม่ลบเมนูเดิม/เมนูใหม่โดยอัตโนมัติ และไม่ลบ `LineAccountLink`, Stock, Leave, Routine หรือ notification data

### 10.3 Application rollback แยกจาก Rich Menu rollback

- Rich Menu rollback: เปลี่ยน default บน Messaging API กลับไปยัง known previous ID
- Feature containment: เมื่อมี flag และเหมาะสม ให้ตั้ง `NEXT_PUBLIC_FEATURE_LEAVE=false` หรือ `NEXT_PUBLIC_FEATURE_ROUTINE=false` แล้ว rebuild/redeploy ตาม policy เพราะ flag ถูกฝังตอน build
- Application rollback: deploy previous known-good application artifact/commit ตาม process ปกติ
- Database: อย่าย้อน migration ด้วยการ drop table หรือ manual destructive SQL เป็นค่าเริ่มต้น ให้ใช้ application rollback ที่ compatible กับ forward schema หรือ forward migration ที่ทดสอบแล้ว

สอง control นี้เป็นอิสระต่อกัน: สามารถ rollback menu โดยปล่อย application deployed เพื่อสืบสวนได้ และสามารถ deploy application/test ก่อนโดยยังไม่เปิด menu

## 11. Launch monitoring window

ใช้ logs/monitoring architecture เดิม ไม่ต้องเพิ่ม observability platform ใน Phase 5B ตรวจอย่างน้อย:

- application HTTP 4xx/5xx และ error rate ของ `/liff`/`/api/line/*`
- LIFF initialization/session establishment และ account-link errors
- Stock mutation failures, duplicate/ambiguous submissions และ authorization errors
- Leave mutation failures, quota/approval errors และ attachment upload/retrieve failures
- Routine mutation conflicts (`409`), read errors และ unauthorized deep links
- scheduler HTTP failures, `errors` counter และ unexpected zero/no-op behavior
- outbox HTTP failures, `failed` counter, `DEAD` rows และ pending/retry backlog เมื่อ observable
- LINE provider/delivery failures และ OA friend/block status ของ test identities
- Email provider connection/send failures และ email delivery failures

### Stop conditions

ให้หยุด rollout และพิจารณา Rich Menu rollback/feature containment ทันทีเมื่อพบ:

- LIFF login/session establishment ล้มเหลวอย่างสม่ำเสมอ
- account link ไปผูกกับ user ผิดคน หรือ link conflict เขียนทับข้อมูลเดิม
- มีการ bypass authorization boundary
- Stock/Leave/Routine mutation สร้างรายการซ้ำหรือข้อมูลเสียหาย
- scheduler สร้าง occurrence/reminder ผิด หรือ `errors` เพิ่มขึ้นต่อเนื่อง
- outbox backlog/retry/DEAD โตจนควบคุมไม่ได้
- Rich Menu ใหม่พาไป broken route หรือผิด environment
- critical mobile action ใช้งานไม่ได้บน LINE in-app LIFF

ข้อผิดพลาดด้าน security/data integrity ต้อง contain/rollback ทันที ส่วน cosmetic defect เล็กน้อยให้ประเมินผลกระทบก่อน ไม่จำเป็นต้อง rollback menu ทุกกรณี

## 12. Test identities และ evidence

ห้าม seed หรือสร้าง production test records อัตโนมัติใน Phase 5B ให้ operator เตรียม/แมป identity ที่อนุมัติแล้ว:

```text
Test Employee
Test Leave Approver
Test Stock Processor
Employee-linked ADMIN
Inactive Employee
Unlinked LINE User
```

บันทึกผล release นี้ใน [Production Acceptance](./production-acceptance.md) ซึ่งครอบคลุม identity/session, Stock, Leave, Routine, requester IT, deep links, device/browser, scheduler/outbox, attachment, monitoring และ rollback

## 13. Final decision

ห้ามสรุป `GO` จาก automated tests เพียงอย่างเดียว `GO` ต้องเกิดหลัง production configuration, LINE console verification, real smartphone acceptance และ rollback evidence ครบแล้วโดย human operator

ผู้ปฏิบัติงาน production ที่ได้รับอนุญาตเท่านั้นเป็นผู้ใช้คำสั่ง mutation ของ Rich Menu และบันทึกหลักฐานก่อน/หลัง activation

## 14. Repository commands และ references

```bash
npm run architecture:check
npm run lint:strict
npm run typecheck
npm run test -- path/to/relevant.test.ts
# ใช้เฉพาะเมื่อจำเป็นต้องยืนยัน full suite
npm run test
npm run build
npm run line:richmenu:status
npm run line:richmenu:provision
npm run line:richmenu:set-default -- --rich-menu-id=<id>
```

References ภายใน:

- [LIFF Production Acceptance](./production-acceptance.md)
- [Storage and attachment operations](./storage-and-attachments.md)
- [Routine reminder manual test](./verification/routine-reminder.md)

Official references เดิมที่ใช้ประกอบการตรวจ LINE configuration:

- [LINE Developers — Use rich menus](https://developers.line.biz/en/docs/messaging-api/using-rich-menus/)
- [LINE Developers — Messaging API reference](https://developers.line.biz/en/reference/messaging-api/nojs/)
- [LINE Developers — LIFF API reference](https://developers.line.biz/en/reference/liff/)

## Platform, Nginx และ external maintenance

ลำดับที่ต้องทำจริงอยู่ในหัวข้อ 9; คำสั่งต่อไปนี้เป็นรายละเอียดของขั้นตอนนั้น โดยเฉพาะการติดตั้งครั้งแรก

### Production environment และ initial install

```bash
cp .env.example .env
```

ตั้งค่าอย่างน้อย:

- secret ทุกตัวเป็นค่าสุ่มที่ไม่ซ้ำกัน
- `PUBLIC_APPROVE_URL` เป็น public HTTPS origin จริง
- `DATABASE_URL` ให้ user/password/database ตรงกับค่า `MYSQL_*`
- Email provider, SMTP rollback, LINE และ feature flags ตาม integration ที่ต้องเปิด

ถ้าแอปรันบน host เดียวกับ Compose ให้ใช้:

```dotenv
DATABASE_URL="mysql://app_user:strong-password@127.0.0.1:3308/employee_nhf"
```

### MySQL service

```bash
docker compose config --quiet
docker compose up -d --wait
docker compose ps
```

Named volume `nhfemployee-data` เก็บข้อมูล MySQL แบบ persistent คำสั่ง `docker compose down` จะไม่ลบ volume แต่ **ห้าม** ใช้ `docker compose down --volumes` ใน production เว้นแต่ตั้งใจลบฐานข้อมูล

### Release verification commands

```bash
npm ci
npx prisma generate
npm run architecture:check
npm run lint:strict
npm run typecheck
npm run test -- path/to/relevant-release.test.ts
```

ให้ระบุ path ของ targeted tests ที่เกี่ยวข้องกับ release เสมอ อย่ารัน
`npm run test` แบบไม่ระบุ path ในรอบแก้ไขปกติ หากเป็น release ที่มีความเสี่ยงกว้าง
และจำเป็นต้องยืนยันทั้ง repository ให้รัน `npm run test` หลัง checks
ข้างต้นผ่านและ diff คงที่แล้ว

### Migration และ seed

สำรองฐานข้อมูลก่อน migration ทุกครั้ง แล้วรัน:

```bash
npx prisma migrate deploy
```

รัน seed เฉพาะการติดตั้งครั้งแรก หรือเมื่อต้องการ reconcile ข้อมูลตั้งต้น:

```bash
npm run db:seed
```

ห้ามใช้ `prisma migrate dev` หรือ `prisma db push` กับ production

### Build และ process supervisor

ตั้ง production environment ให้ครบก่อน build โดยเฉพาะ `NEXT_PUBLIC_*`:

```bash
npm run build
npm run start
```

`npm run start` ใช้ build จาก `.next/` และฟังพอร์ต `3000` ที่ `127.0.0.1` เท่านั้น ให้ใช้ process supervisor ของเครื่อง (เช่น systemd, Supervisor หรือ PM2 แบบ single process) เพื่อ:

- ตั้ง working directory เป็น project root
- โหลด `.env`/environment ของ production
- restart เมื่อ process ล้มเหลวหรือเครื่อง reboot
- รันด้วย non-root user ที่เขียน `.uploads/` ได้

หลังเริ่ม process ให้ตรวจจากเครื่อง origin:

```bash
curl --fail http://127.0.0.1:3000/
```


### Process topology และ rate-limit contract

Production topology ที่ repository รองรับในปัจจุบันคือ **หนึ่ง host และหนึ่ง
Next.js production process** ที่รัน `npm run start` bind `127.0.0.1:3000` และรับ
traffic จาก `cloudflared` บนเครื่องเดียวกันเท่านั้น. systemd, Supervisor และ PM2
ใช้ได้ในโหมด single process; PM2 cluster,
การรัน Next.js หลาย process และการกระจายไปหลาย host ยังไม่ใช่ topology
ที่รองรับ. Node.js อาจทำได้ในทางเทคนิค แต่ห้ามเปิดใช้โดยถือว่า rate limit
ปลอดภัยแล้ว.

Auth และ mutation rate limit ใน `lib/auth/rate-limit.ts` และ
`lib/security/mutation-rate-limit.ts` เป็น state ใน process เท่านั้น. Counter
ไม่แชร์ข้าม process/host และหายเมื่อ process restart; นี่เป็น tradeoff ที่ยอมรับ
สำหรับ topology ปัจจุบันและเป็น burst/brute-force control ไม่ใช่บัญชีโควตาถาวร.
ก่อนเปิด cluster หรือ horizontal scale ต้องมี backend ที่แชร์และ consume แบบ
atomic พร้อม deployment, failure policy, cleanup, integration test และ runbook
ที่รองรับ รวมถึง shared/object storage สำหรับ `.uploads/`.

Production topology จริงคือ `Cloudflare edge → Cloudflare Tunnel (cloudflared) →
Next.js http://127.0.0.1:3000` โดยไม่มี Nginx ใน request path และ host firewall
(`ufw`) ปิด inbound 80/443. แอปอ่าน client IP จาก `CF-Connecting-IP` เท่านั้น
(`lib/network/trusted-client-ip.ts`) และไม่ใช้ `X-Forwarded-For`, `X-Real-IP`
หรือ forwarding header อื่นเป็น fallback. ใน topology นี้ไม่มี Nginx คอยเขียนทับ
header ดังกล่าว ค่าจึงมาจาก request ที่ Cloudflare ส่งผ่าน `cloudflared` และ
trust boundary ขึ้นกับการที่ port 3000 รับได้เฉพาะ loopback. **ยืนยันแล้วเมื่อ
2026-11-09:** request จากภายนอกที่ client ใส่ `CF-Connecting-IP` มาเองถูก
Cloudflare ปฏิเสธด้วย error 1000 ก่อนถึง origin (ตรงกับ
[Cloudflare Error 1000](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1000/)
และ [Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/))
ดังนั้นภายใต้ topology ปัจจุบัน client ปลอม header นี้ไม่ได้และ per-IP rate limit
เชื่อถือได้ โดยมีเงื่อนไขว่า port 3000 bind เฉพาะ loopback, ไม่มี inbound 80/443,
`cloudflared` เป็น ingress เดียว และไม่มี Cloudflare Worker คั่นหน้าแอป; ต้อง
ยืนยันซ้ำเมื่อ topology เปลี่ยน รายละเอียดอยู่ใน
[Cloudflare Tunnel §1](./cloudflare-tunnel.md). ห้ามเปิด `127.0.0.1:3000` ออก Internet. public
hostname เปิดใช้งาน **ทั้งแอปพลิเคชัน** โดย configuration ของ Tunnel ไม่กำหนด
`path` allowlist ยกเว้น denylist ของ maintenance/cron endpoint ตาม
[Cloudflare Tunnel §6.1](./cloudflare-tunnel.md#61-ปิด-maintenance-และ-cron-endpoint-จากภายนอก).
การเปิด public ทุก path เป็นเพียง network reachability; Auth, authorization,
role, LIFF และ webhook signature ยังต้องถูกบังคับโดยแอปพลิเคชัน.

ถ้าไม่มีหรือมีค่า client identity ที่ไม่ถูกต้อง request จะอยู่ใน shared
`unknown` bucket สำหรับ pre-auth controls. local development/test ใช้ bucket นี้
ได้ แต่ไม่ควรใช้เป็นหลักฐานว่า production ระบุ client IP ได้. การแก้ traffic ที่
ถูกจัดเป็น `unknown` ต้องแก้ reverse-proxy/origin configuration ไม่ใช่เพิ่ม
fallback ที่เชื่อ header จาก client.


### Nginx และ Cloudflare

> **Topology สำรอง — ไม่ได้ใช้ใน production ปัจจุบัน:** production ส่ง traffic จาก
> `cloudflared` ตรงไปที่ `http://127.0.0.1:3000` จึงไม่ได้ติดตั้งหรือใช้ Nginx ใน
> request path ขั้นตอนในหัวข้อนี้ใช้เฉพาะเมื่อ owner ตัดสินใจกลับไปใช้
> `Cloudflare Tunnel → Nginx → Next.js` ห้ามแก้ Nginx เพื่อป้องกัน endpoint ใด ๆ
> ใน production ปัจจุบัน เพราะ request ไม่ผ่าน Nginx

ไฟล์ตัวอย่างอยู่ที่:

- `deployment/nginx/employee_nhf.cloudflare-origin.conf`
- `deployment/nginx/cloudflare-real-ip.conf`

ก่อนใช้ต้องแก้:

- `server_name` ให้เป็น hostname จริง
- path ของ Cloudflare Origin Certificate และ private key
- upstream ต้องคงที่ `127.0.0.1:3000` ตาม single-process production contract

ตัวอย่างติดตั้งบน Linux:

```bash
sudo cp deployment/nginx/cloudflare-real-ip.conf /etc/nginx/snippets/cloudflare-real-ip.conf
sudo cp deployment/nginx/employee_nhf.cloudflare-origin.conf /etc/nginx/sites-available/employee_nhf.conf
sudo ln -s /etc/nginx/sites-available/employee_nhf.conf /etc/nginx/sites-enabled/employee_nhf.conf
sudo nginx -t
sudo systemctl reload nginx
```

ขั้นตอน Cloudflare Tunnel แบบปัจจุบัน:

- [Cloudflare Tunnel Setup](./cloudflare-tunnel.md)

ระบบใช้ public Cloudflare Tunnel และไม่ใช้ Cloudflare Access
หรือ Zero Trust authentication gate.

> (topology สำรอง) รายการ Cloudflare IP ใน `cloudflare-real-ip.conf` ต้องตรวจเทียบกับรายการทางการเป็นระยะ และ origin firewall ควรอนุญาตเฉพาะ Cloudflare หรือ tunnel ที่ใช้งาน

ตัวอย่าง Nginx ต้องคง `client_max_body_size 25m;` สำหรับคำขอลาที่มีหลักฐาน และต้องไม่มี `location` ที่ expose
`.uploads/private` เป็น static file หรือ alias


## Scheduled Maintenance

แอปไม่มี in-process cron และไม่ควรพึ่ง request จากผู้ใช้เพื่อปลุก worker ใน production ให้ตั้ง external
scheduler เรียก endpoints ต่อไปนี้ด้วย `POST`

crontab รันบนเครื่องเดียวกับแอป จึงเรียก Next.js ที่ `http://127.0.0.1:3000` โดยตรง **ห้ามเรียกผ่าน public
domain** เพราะ endpoint เหล่านี้ถูกปิดจากภายนอกด้วย Cloudflare Tunnel ingress rule และจะตอบ `404`
([Cloudflare Tunnel §6.1](./cloudflare-tunnel.md#61-ปิด-maintenance-และ-cron-endpoint-จากภายนอก)) endpoint
เหล่านี้ไม่ใช้ Host หรือ `X-Forwarded-*` ของ request; link ใน notification สร้างจาก `PUBLIC_APPROVE_URL`

cron process ไม่ได้โหลด `.env` ของ Next.js อัตโนมัติ ต้องส่ง environment variables ให้ cron โดยตรง หรือสร้างไฟล์
เฉพาะสำหรับ cron ที่อ่านได้เฉพาะผู้ดูแลระบบ เช่น `/etc/employee_nhf/cron.env`:

```dotenv
ROUTINE_SCHEDULER_CRON_SECRET="replace-with-production-secret"
NOTIFICATION_OUTBOX_CRON_SECRET="replace-with-production-secret"
IT_TICKET_AUTO_CLOSE_CRON_SECRET="replace-with-production-secret"
AUDIT_LOG_CLEANUP_SECRET="replace-with-production-secret"
AUTH_CLEANUP_SECRET="replace-with-production-secret"
LEAVE_ATTACHMENT_CLEANUP_SECRET="replace-with-production-secret"
IT_ATTACHMENT_CLEANUP_SECRET="replace-with-production-secret"
```

ตั้ง permission เป็น `600` และใช้ secret คนละค่ากันทุกตัว แต่ละค่าต้องยาวอย่างน้อย 32 ตัวอักษรหลัง trim และต้องตรงกับ
ค่าใน environment ของ Next.js หาก scheduler platform รองรับ environment variables อยู่แล้ว ไม่ต้องสร้างไฟล์นี้
`APP_BASE_URL` ที่เคยใช้ในไฟล์นี้ไม่จำเป็นอีกต่อไป

ตัวอย่าง crontab ด้านล่างใช้ `/bin/bash` และโหลดไฟล์ดังกล่าวก่อนเรียก endpoint:

```cron
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
```

### Routine scheduler — ตัวอย่างทุก 1 นาที

สร้าง occurrence ตาม schedule และ enqueue reminder เข้า notification outbox แต่ไม่ได้ส่ง notification เอง ต้องตั้ง
Notification outbox worker ด้านล่างด้วย สำหรับ production ต้องตั้ง `NEXT_PUBLIC_FEATURE_ROUTINE=true` ก่อน build มิฉะนั้น
endpoint จะตอบสำเร็จแบบ no-op โดยไม่สร้าง occurrence หรือ reminder:

```cron
* * * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --max-time 50 --request POST --header "x-routine-secret: $ROUTINE_SCHEDULER_CRON_SECRET" "http://127.0.0.1:3000/api/cron/routine-scheduler"
```

### Notification outbox — ตัวอย่างทุก 1 นาที

```cron
* * * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --max-time 50 --request POST --header "x-outbox-secret: $NOTIFICATION_OUTBOX_CRON_SECRET" "http://127.0.0.1:3000/api/cron/notification-outbox"
```

Worker claim สูงสุด 10 รายการต่อ invocation และ process ตามลำดับเวลาสร้าง การเรียกทุก 1 นาทีช่วยระบาย backlog ต่อเนื่อง
Worker ส่งซ้ำสูงสุด 3 ครั้ง โดย backoff 1 และ 2 นาที รายการที่ล้มเหลวหลังครั้งที่ 3 เปลี่ยนเป็น `DEAD`

Routine scheduler กับ outbox worker เริ่มในนาทีเดียวกันได้ หาก worker ทำงานก่อน scheduler enqueue รายการใหม่ รายการนั้นจะถูก
process ในรอบถัดไป โดยอาจช้าสูงสุดประมาณ 1 นาที

### ปิด IT Ticket ที่แก้ไขแล้วครบ 7 วัน — ทุกชั่วโมง

```cron
17 * * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --max-time 300 --request POST --header "x-it-ticket-secret: $IT_TICKET_AUTO_CLOSE_CRON_SECRET" "http://127.0.0.1:3000/api/cron/it-ticket-auto-close"
```

ห้ามเพิ่มบรรทัดนี้พร้อมการ deploy ครั้งแรก ให้ทำตาม[ลำดับการเปิดใช้](#ลำดับการเปิดใช้การปิด-it-ticket-อัตโนมัติ)

| เงื่อนไข | ผลที่คาดหวัง |
| --- | --- |
| secret ไม่ได้ตั้งหรือสั้นกว่า 32 ตัวอักษร | HTTP `503` |
| header `x-it-ticket-secret` ไม่ตรง | HTTP `403` |
| ทำงานครบ | HTTP `200`, `success: true` และ `considered`, `closed`, `skipped`, `errors: 0` |
| บาง Ticket ปิดไม่สำเร็จ | HTTP `500`, `success: false` และ counters เดิม Ticket อื่นในรอบเดียวกันปิดตามปกติ |

- เลือก Ticket ที่ `RESOLVED` มาอย่างน้อย 7 วัน รอบละไม่เกิน 200 รายการ ที่เหลือทำในรอบถัดไป
- `skipped` คือ Ticket ที่ถูกเปิดอีกครั้ง ปิด หรือแก้ไขโดยคนอื่นระหว่างรอบ ไม่ใช่ข้อผิดพลาด
- เรียกซ้ำหรือซ้อนกันได้โดยไม่ปิดซ้ำ แต่ให้มี owner เดียวเหมือน job อื่น
- log ของแอปมีเฉพาะ ID ของ Ticket และชนิดของ error
- ไม่ส่งการแจ้งเตือน และไม่เกี่ยวกับ notification outbox

#### ลำดับการเปิดใช้การปิด IT Ticket อัตโนมัติ

1. **Deploy:** backup ฐานข้อมูล ตั้ง `IT_TICKET_AUTO_CLOSE_CRON_SECRET` ใน environment ของ Next.js และ `cron.env` รัน `npx prisma migrate deploy` แล้ว deploy ตาม[หัวข้อ 9](#9-ลำดับการ-deploy-production-และ-liff-gate-ที่ต้องผ่าน) migration `20261223090000_it_ticket_system_event_actor` ทำให้ `it_ticket_events.actorUserId` เป็นค่าว่างได้ ไม่แก้ข้อมูลเดิม
2. **ดูว่ารอบแรกจะปิดกี่รายการ** ด้วยคำสั่งอ่านอย่างเดียว:

   ```sql
   SELECT COUNT(*) AS due, MIN(resolvedAt) AS oldest
   FROM it_tickets
   WHERE status = 'RESOLVED' AND resolvedAt <= UTC_TIMESTAMP(3) - INTERVAL 7 DAY;
   ```

3. **รอ 7 วันหลัง deploy แล้วจึงเพิ่มบรรทัด crontab** Ticket ที่แก้ไขแล้วนานก่อน deploy ครบกำหนดทันที การรอทำให้ผู้แจ้งได้ใช้ปุ่ม `ยังไม่หาย` ก่อน รันคำสั่งในข้อ 2 อีกครั้งก่อนเพิ่ม
4. **Smoke test** บนเครื่อง origin เมื่อถึงเวลาเปิดใช้ คำสั่งแรกต้องได้ `403` และไม่ปิดอะไร คำสั่งที่สอง **ปิด Ticket ที่ครบกำหนดจริง** ต้องได้ `200` และ `errors: 0`:

   ```bash
   curl --silent --output /dev/null --write-out '%{http_code}\n' --request POST --header "x-it-ticket-secret: wrong" "http://127.0.0.1:3000/api/cron/it-ticket-auto-close"
   set -a; . /etc/employee_nhf/cron.env; set +a
   curl --fail --silent --show-error --max-time 300 --request POST --header "x-it-ticket-secret: $IT_TICKET_AUTO_CLOSE_CRON_SECRET" "http://127.0.0.1:3000/api/cron/it-ticket-auto-close"
   ```

**Rollback:** ลบบรรทัด crontab ก่อนเสมอ แล้วจึงย้อนแอปถ้าจำเป็น คง migration ไว้ หลังปิดอัตโนมัติครั้งแรก build เก่าอ่านกิจกรรมของ Ticket เหล่านั้นไม่ได้ เพราะคาดว่าทุกเหตุการณ์มีผู้ดำเนินการ จึงควรแก้ไปข้างหน้าแทนการย้อน Ticket ที่ปิดแล้วเปิดกลับไม่ได้ ผู้แจ้งต้องสร้างคำขอใหม่

### Audit log cleanup — วันละครั้ง

```cron
15 2 * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $AUDIT_LOG_CLEANUP_SECRET" "http://127.0.0.1:3000/api/audit-logs/cleanup"
```

ระบบลบ audit log ที่เก่ากว่า 90 วัน

### Auth token cleanup — วันละครั้ง

```cron
30 2 * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $AUTH_CLEANUP_SECRET" "http://127.0.0.1:3000/api/auth/cleanup"
```

ระบบลบ refresh token ที่หมดอายุหรือถูก revoke และเก่ากว่า retention window 7 วัน

### Leave attachment orphan cleanup — วันละครั้ง

ก่อนเปิด cron ให้รัน dry-run ด้วยตนเองหนึ่งครั้งและตรวจ counters ที่ตอบกลับ:

```bash
set -a
. /etc/employee_nhf/cron.env
set +a
curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $LEAVE_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/leave/attachments/cleanup?dryRun=true"
```

เมื่อผล dry-run ถูกต้องจึงเปิด cron ที่ลบจริง:

```cron
0 3 * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $LEAVE_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/leave/attachments/cleanup"
```

งานนี้ scan เฉพาะ private leave directory, เทียบ `storageKey` กับฐานข้อมูล และลบเฉพาะไฟล์ที่เก่ากว่า safety
window 24 ชั่วโมง จึงไม่ควรลบไฟล์ที่อยู่ระหว่าง request; endpoint ต้องมี header secret เสมอและไม่คืนชื่อไฟล์หรือ path

### IT attachment orphan cleanup — ตัวอย่างรายวัน

ก่อนเปิด job ที่ลบจริง ให้ operator โหลด cron environment แล้วรัน dry-run ด้วยตนเองและตรวจผล:

```bash
set -a
. /etc/employee_nhf/cron.env
set +a
curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $IT_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/it/attachments/cleanup?dryRun=true"
```

เมื่อผล dry-run ถูกต้องจึงเปิดตัวอย่าง job ของ external scheduler นี้:

```cron
45 2 * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $IT_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/it/attachments/cleanup?dryRun=true"
0 3 * * * . /etc/employee_nhf/cron.env && curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $IT_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/it/attachments/cleanup"
```

ตัวอย่างนี้คงเวลา dry-run `02:45` และ cleanup `03:00` จาก [Storage and attachment operations](./storage-and-attachments.md). Job ต้องมี external owner และใช้ `POST` กับ header `x-cleanup-secret`; ทำงานเฉพาะ `.uploads/private/it/` และห้ามเปิดเผยชื่อไฟล์, storage key หรือ private path. Secret ไม่ได้ตั้งจะตอบ `503`; secret ผิดจะตอบ `403`. รายละเอียดการคัดเลือก orphan และข้อจำกัด storage อยู่ในเอกสาร storage ข้างต้น

ทุก endpoint ตอบ `503` เมื่อไม่ได้ตั้ง secret หรือ secret สั้นกว่า 32 ตัวอักษรหลัง trim และ `403` เมื่อ header secret ไม่ตรง
(เทียบแบบ constant-time ใน `lib/security/shared-secret.ts`) Routine scheduler และการปิด IT Ticket อัตโนมัติตอบ `500` พร้อม
counters เมื่อบางรายการทำงานไม่สำเร็จ `curl --fail` จึงทำให้ cron run นั้นล้มและสามารถแจ้งเตือนผ่านระบบ monitoring ภายนอกได้

### ลำดับ cutover: cron ผ่าน loopback และปิด endpoint จากภายนอก

ทำตามลำดับนี้ หยุดเมื่อขั้นใดไม่ผ่าน ลำดับนี้สำคัญ: ถ้าปิด endpoint ที่ Tunnel ก่อนย้าย crontab cron เดิมที่ยิงผ่าน
public domain จะได้ `404` ทุกรอบ และถ้า deploy แอปก่อนแก้ secret ที่สั้น endpoint จะตอบ `503` และ login จะใช้ไม่ได้

1. **ยืนยันว่า secret ทุกตัวยาว ≥ 32 ตัวอักษรหลัง trim** ทั้งใน environment ของ Next.js และใน cron environment
   คำสั่งนี้พิมพ์เฉพาะชื่อ ความยาว และ `OK`/`TOO_SHORT_OR_MISSING` ไม่พิมพ์ค่า (แทน `<ENV_FILE>` ด้วยไฟล์
   environment ของ Next.js และ `/etc/employee_nhf/cron.env` ทีละไฟล์; ใน cron.env จะไม่มี
   `AUTH_ACCESS_TOKEN_SECRET` ซึ่งเป็นเรื่องปกติ) สคริปต์อ่านไฟล์ด้วย `grep`/`sed` ทีละตัวแปร **ไม่ source ไฟล์**
   จึงไม่รันคำสั่งที่อยู่ในค่า (เช่น `$(...)` หรือ backtick) และไม่พังเมื่อค่ามีช่องว่าง, `$` หรือ backtick
   รองรับ `export KEY=`, ค่าใน quote เดี่ยว/คู่, comment ท้ายบรรทัดของค่าที่ไม่มี quote และใช้บรรทัดสุดท้ายถ้าซ้ำ;
   ไม่ขยาย `$VAR` ในค่า (นับความยาวตามตัวอักษรในไฟล์) และไม่รองรับค่าหลายบรรทัด:

   ```bash
   sudo bash -s -- <ENV_FILE> <<'SH'
   f="$1"
   for v in AUTH_ACCESS_TOKEN_SECRET AUTH_CLEANUP_SECRET AUDIT_LOG_CLEANUP_SECRET IT_ATTACHMENT_CLEANUP_SECRET \
            LEAVE_ATTACHMENT_CLEANUP_SECRET NOTIFICATION_OUTBOX_CRON_SECRET ROUTINE_SCHEDULER_CRON_SECRET \
            IT_TICKET_AUTO_CLOSE_CRON_SECRET; do
     line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${v}[[:space:]]*=" "$f" | tail -n 1)"
     val="${line#*=}"
     val="$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
     case "$val" in
       \"*\") val="${val:1:${#val}-2}" ;;
       \'*\') val="${val:1:${#val}-2}" ;;
       *) val="$(printf '%s' "$val" | sed -e 's/[[:space:]]#.*$//')" ;;
     esac
     val="$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
     if [ "${#val}" -ge 32 ]; then s=OK; else s=TOO_SHORT_OR_MISSING; fi
     printf '%-34s %4d %s\n' "$v" "${#val}" "$s"
   done
   SH
   ```

   ค่าใดเป็น `TOO_SHORT_OR_MISSING` ให้สร้างใหม่ (เช่น `openssl rand -base64 48`) และอัปเดตทั้ง environment ของแอปและ
   cron.env ให้ตรงกันก่อนไปขั้นถัดไป การเปลี่ยน `AUTH_ACCESS_TOKEN_SECRET` ทำให้ access token เดิมใช้ไม่ได้และผู้ใช้ต้อง
   refresh session
2. **Deploy แอป** ตาม[หัวข้อ 9](#9-ลำดับการ-deploy-production-และ-liff-gate-ที่ต้องผ่าน) แล้วตรวจ
   `curl --fail http://127.0.0.1:3000/`
3. **เปลี่ยน crontab** ทุกบรรทัดให้เรียก `http://127.0.0.1:3000` ตามตัวอย่างด้านบน (`crontab -e` ของ user ที่เป็น owner
   ของ job) แล้วทดสอบด้วยมือบนเครื่อง origin ทีละ endpoint; ต้องได้ HTTP `200`:

   ```bash
   set -a; . /etc/employee_nhf/cron.env; set +a
   curl --fail --silent --show-error --max-time 50 --request POST --header "x-routine-secret: $ROUTINE_SCHEDULER_CRON_SECRET" "http://127.0.0.1:3000/api/cron/routine-scheduler"
   curl --fail --silent --show-error --max-time 50 --request POST --header "x-outbox-secret: $NOTIFICATION_OUTBOX_CRON_SECRET" "http://127.0.0.1:3000/api/cron/notification-outbox"
   curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $LEAVE_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/leave/attachments/cleanup?dryRun=true"
   curl --fail --silent --show-error --request POST --header "x-cleanup-secret: $IT_ATTACHMENT_CLEANUP_SECRET" "http://127.0.0.1:3000/api/it/attachments/cleanup?dryRun=true"
   ```

   `cron/it-ticket-auto-close` ปิด Ticket จริงและไม่มี dry-run จึงไม่อยู่ในรายการนี้ ให้ทำตาม
   [ลำดับการเปิดใช้](#ลำดับการเปิดใช้การปิด-it-ticket-อัตโนมัติ)

   `auth/cleanup` และ `audit-logs/cleanup` ไม่มี dry-run และลบข้อมูลตาม retention จริงเมื่อเรียก ให้ตรวจจากผลรอบ
   ตามตารางเวลาครั้งถัดไป หรือเรียกด้วยมือเฉพาะเมื่อยอมรับให้ cleanup รอบนั้นทำงานก่อนเวลา
4. **แก้ `cloudflared` config** เพิ่ม rule denylist ไว้ก่อน rule หลักของ hostname ตาม
   [Cloudflare Tunnel §6.1](./cloudflare-tunnel.md#61-ปิด-maintenance-และ-cron-endpoint-จากภายนอก) เก็บสำเนา config เดิม
   ไว้สำหรับ rollback จากนั้นรัน `cloudflared tunnel ingress validate` และ `cloudflared tunnel ingress rule <url>` ให้ได้ผล
   ตามที่ระบุ แล้วจึง `sudo systemctl restart cloudflared`
5. **ทดสอบจากภายนอก** (network ที่ไม่ใช่ origin) ตาม
   [Cloudflare Tunnel §9](./cloudflare-tunnel.md#9-การทดสอบจากภายนอก-origin-network): ทั้ง 7 endpoint ต้องได้ `404`
   และ `/`, `/dashboard`, `/api/line/webhook` ยังเดินทางถึงแอปตามปกติ จากนั้นติดตามว่า cron รอบถัดไปสำเร็จ

Rollback ของขั้น 4: คืน config เดิมของ `cloudflared`, validate และ restart; crontab ที่ใช้ loopback ทำงานต่อได้ไม่ว่า
Tunnel rule จะเป็นแบบใด


## Backup และ application rollback

- ก่อน deploy ให้สำรอง MySQL และ `.uploads/` พร้อมกันเพื่อให้ข้อมูลอ้างอิงไฟล์ตรงกัน
- สำรอง `.uploads/private/leave/` พร้อมตาราง `leave_attachments`; ขั้นตอน restore ให้ restore database และ directory จาก snapshot เวลาเดียวกัน แล้วตรวจจำนวน metadata/file ก่อนเปิด traffic
- rollback application ได้ด้วยการนำ source/build รุ่นก่อนกลับมารัน
- **Rollback floor:** ห้าม rollback application ไปรุ่นที่เก่ากว่า `099dc0ade8b114c40096cebe0e63c92b1ffc00e9` เพราะ migration `20260923110000_contract_routine_import_persistence` ลบตาราง Routine Import และคอลัมน์ `sourceFileName`, `sourceSheet`, `sourceRow` ของ `routine_tasks` ซึ่งรุ่นเก่ายังอ่านและเขียน และ migration `20260923120000_contract_routine_reminder_recipient_scope` ลบค่าผู้รับแจ้งเตือนแบบเก่าที่รุ่นเก่ายังเขียน รุ่นนี้เป็นขอบล่างสุดเท่านั้น release ที่ใหม่กว่าอาจมีข้อจำกัดเพิ่มในหัวข้อ Rollback ของ release นั้น
- Prisma migrations ใน repository ออกแบบให้เดินหน้า การย้อน schema ต้องทำเป็น migration ใหม่และทดสอบกับสำเนาข้อมูลก่อน
- migration เพิ่ม `leave_attachments` เป็น additive และไม่ลบ `attachmentUrl`; หากต้อง rollback application หลัง migration ให้คงตาราง/ไฟล์ไว้ เพราะรุ่นเก่าจะไม่อ่านข้อมูลใหม่ แล้ว deploy forward migration ที่ผ่านการทดสอบแทนการลบตาราง
- การลบ Compose named volume เป็น destructive operation และไม่ใช่ขั้นตอน rollback

รายละเอียด permission, restore, cleanup และแผนจัดการ `attachmentUrl` อยู่ใน [Storage and attachment operations](./storage-and-attachments.md)

## Leave holiday sync

ก่อนใช้ migration 20261220090000_leave_request_holiday ครั้งแรก ให้หยุดการยื่นลาและตรวจว่าตาราง leave_requests ที่มีอยู่ไม่มีข้อมูลด้วย `SELECT COUNT(*) FROM leave_requests;` หากพบแม้แต่หนึ่งรายการให้หยุดก่อน deploy เจ้าของฐานพัฒนาต้องตรวจสอบ สำรอง และตัดสินใจแยกต่างหากว่าจะเก็บฐานเดิมไว้และเตรียมฐานพัฒนาใหม่ที่ว่างอย่างไร ห้ามล้างฐานหรือผูกข้อมูลเดิมเข้ากับปฏิทินปัจจุบันอัตโนมัติ migration ตรวจซ้ำด้วยตารางชั่วคราว leave_requests_must_be_empty ก่อน ALTER TABLE หากเกิด duplicate key ให้ตรวจข้อมูลและสถานะ migration กับเจ้าของก่อนดำเนินการต่อ

ใช้ migration จาก PR #50 ก่อนเพิ่ม FK จากนั้นตรวจข้อมูลปีปัจจุบันและปีถัดไปก่อนเปิดรับคำขอครั้งแรก รวมปีก่อนหน้าหากมีการลาย้อนหลังข้ามช่วงปี ปีที่ยังไม่พร้อมจะยื่นไม่ได้ การซิงก์เพื่อกู้คืนใช้ขั้นตอนด้านล่าง ไม่เปลี่ยนยอดหรือปฏิทินของคำขอเดิม

ใช้ขั้นตอน deploy ปกติเดิม รวมถึง `npm ci`, `npx prisma generate`, `npx prisma migrate deploy` และ `npm run build` ไม่ต้องซิงก์วันหยุดทุกครั้งที่ deploy

CLI วันหยุดใช้ `tsx` ที่มีอยู่แล้วเช่นเดียวกับเครื่องมืออื่นใน repository ตามค่าเริ่มต้น [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/#omit) ติดตั้ง devDependencies ด้วย เครื่องที่รันงานต้องเก็บ `tsx` และแพ็กเกจที่จำเป็นไว้ การตั้ง `NODE_ENV=production` ใน shell ขณะติดตั้ง การตั้งค่า npm ให้ละเว้น dev การใช้ `npm ci --omit=dev` หรือการ [prune](https://docs.npmjs.com/cli/v11/commands/npm-prune/) ที่ตัด dev ภายหลังอาจทำให้ขาด `tsx` หากสภาพแวดล้อมติดตั้งละเว้น dev จึงค่อยเลือกใช้ `npm ci --include=dev` เพื่อให้รัน CLI ได้ การตั้ง `NODE_ENV=production` เฉพาะในแอปบน PM2 ไม่มีผลอัตโนมัติต่อ shell ที่แยกมารันคำสั่ง deploy

### ตั้งค่าครั้งแรก

1. ใช้บัญชีระบบของแอปใน release directory ที่มี source, tsconfig และ package.json ใช้ Node รุ่นเดียวกับ CI และตรวจว่าได้ติดตั้ง dependencies และสร้าง Prisma Client ตามขั้นตอนปกติแล้ว
2. ตรวจ DATABASE_URL สำหรับฐานเป้าหมายตามขั้นตอน deploy สำรองข้อมูลก่อน `npx prisma migrate deploy` แล้วตรวจ `npx prisma migrate status` ให้รวม 20261219030000_leave_holiday_snapshots การ migrate ไม่ติดต่อ Google
3. ใน environment เดียวกันรัน `npm run leave:holidays:sync -- --dry-run` เพื่อเทียบโดยไม่เขียน แล้ว `npm run leave:holidays:sync` และ `npm run leave:holidays:status` ตรวจ period current และ next แยกกันให้ READY ช่วงปกติคือปีกรุงเทพฯ ±2 ปี เก็บประวัตินอกช่วงไว้ เลือกปีเดียวด้วย `-- --year 2027` ทั้งสองคำสั่ง และเติม `--dry-run` หลังปีได้เฉพาะ sync ใช้ปี ค.ศ. 1900–9999

### งานประจำวันและการติดตามผล

1. ตั้ง crontab ของบัญชีแอปเพียงแห่งเดียว แยกจาก PM2 ตัวอย่างสำหรับเครื่องที่ cron ใช้ Asia/Bangkok หาก host เป็น UTC ใช้ `0 20 * * *` (วันก่อนหน้า) ตรวจ timedatectl และเวลาจริงของ daemon การตั้ง TZ ใน shell อย่างเดียวไม่เปลี่ยนเวลาที่ cron เรียก

```cron
0 3 * * * /usr/bin/flock -n /absolute/run/holiday.lock /bin/bash /absolute/bin/holiday-sync >> /absolute/log/holiday.log 2>&1 || /usr/bin/logger -p user.err "Leave holiday sync failed or busy"
```

ตัวอย่างไฟล์ holiday-sync ให้แทนที่ทุก path ตามเครื่อง สร้างไดเรกทอรี lock และ log ที่บัญชีนี้เขียนได้ จัด log rotation และจำกัดสิทธิ์ไฟล์ environment เป็น 0600 ใช้ไฟล์ shell ที่เชื่อถือได้สำหรับ export DATABASE_URL ห้ามพิมพ์ค่าลง log

```bash
set -eu
cd /absolute/app/current
export PATH=/absolute/nvm/versions/node/v24.22.1/bin:/usr/bin:/bin
. /absolute/config/holiday.env
: "${DATABASE_URL:?missing DATABASE_URL}"
export DATABASE_URL
/absolute/nvm/versions/node/v24.22.1/bin/npm run leave:holidays:sync
```

2. ทดสอบ wrapper ด้วยบัญชีเดียวกัน ตรวจ syslog, log รายปีและเวลารอบถัดไปหลัง 03:00 ให้ระบบเฝ้าระวังตรวจ exit ของ wrapper และ status ด้วย sync คืน 0 เมื่อผ่านทุกปี, 1 เมื่อมีปีล้มเหลวหรือระบบขัดข้อง, 2 เมื่อ argument ผิด status อ่านฐานอย่างเดียว คืน 0 เมื่อทุกปี READY, 1 หากมีคำเตือนหรืออ่านไม่สำเร็จ, 2 เมื่อ argument ผิด
3. ลำดับสถานะคือ UNAVAILABLE เมื่อไม่มีรุ่นถูกต้องหรือไม่มีเวลายืนยัน, DEGRADED เมื่อยังมีข้อมูลแต่ FAILED หรือ RUNNING, STALE เมื่อยืนยันเกิน 48 ชั่วโมง, READY ในกรณีอื่น ไม่มีผลบล็อกการลา หากผิดปกติตรวจ network, สิทธิ์ฐานข้อมูล, failure (ไทย/อังกฤษตามลำดับ) และความต่างของวัน แล้ว sync เฉพาะปีและตรวจ status ซ้ำ งานใหม่แทนที่งานค้างได้ หากต้องย้อน release ให้หยุด cron ก่อน คงตารางและประวัติไว้ แก้สาเหตุแล้วซิงก์ข้อมูลที่ผ่านการตรวจอีกครั้ง ห้ามแก้รุ่นเก่าหรือล้างฐาน

### กู้คืนข้อมูลรายปี

หากพบ UNAVAILABLE ให้ตรวจแหล่งข้อมูลและฐานข้อมูล แล้วลอง `npm run leave:holidays:sync -- --year 2027 --dry-run` โดยระบุปีที่มีปัญหา ตัวอย่างบางฟิลด์เมื่อรุ่น 3 เสียและเป็นรุ่นสูงสุด

```json
{"dryRun":true,"year":2027,"result":"UPDATED","recovered":true,"previousVersion":3,"version":4,"recoveryReason":"invalid-active-snapshot","added":null,"removed":null,"classificationChanges":null,"previousPublicCount":null}
```

Dry-run อ่านสถานะโดยไม่จองสิทธิ์หรือเขียนฐานข้อมูล ผลอาจเปลี่ยนหากงานอื่นเผยแพร่ระหว่างนั้น รันคำสั่งเดิมโดยเอา `--dry-run` ออก แล้วตรวจ `npm run leave:holidays:status -- --year 2027` หากต้นทางไม่ผ่านหรือ transaction ล้มเหลว ระบบคงตัวชี้และเวลายืนยันเดิมไว้ รุ่นที่เสียยังคงอ่านเป็น UNAVAILABLE ให้แก้สาเหตุและลองใหม่ หากพบ `inconsistent-active-pointer` ให้ตรวจสาเหตุที่ตัวชี้หายหรือไม่ตรงรุ่นสูงสุดด้วย

ตัวอย่างบางฟิลด์จาก status เมื่อการซิงก์ล่าสุดล้มเหลวแต่รุ่นเดิมยังผ่านการตรวจ

```json
{"year":2027,"health":"DEGRADED","isStale":true,"ageHours":96,"outcome":"FAILED","version":3}
```

`ageHours` วัดจาก verifiedAt ปัดเป็นทศนิยมสองตำแหน่งและไม่ต่ำกว่าศูนย์ `isStale` ใช้เวลาจริงก่อนปัดเศษ ครบ 48 ชั่วโมงพอดียังสด เกินแม้ 1 มิลลิวินาทีถือว่าเก่า ตรวจฟิลด์นี้แยกจาก DEGRADED ได้ทั้งกรณี FAILED และ RUNNING เมื่อไม่มีรุ่นที่ผ่านการตรวจหรือไม่มี verifiedAt ทั้งสองฟิลด์เป็น null
