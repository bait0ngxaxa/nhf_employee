# หน้าจอเปิดแอป (App launch screen)

หน้าจอเดียวที่ผู้ใช้เห็นระหว่างเปิดแอปก่อนรู้ปลายทาง ออกแบบตาม mockup ที่เจ้าของอนุมัติ: Design canvas “NHFapp launch screen” — <https://claude.ai/artifact/TxCgSqZWnxnXFa7nGb88Kf>

## ทำไมผู้ใช้เห็นหน้าจอโหลดแทบทุกครั้ง

access token มีอายุ 15 นาที (`DEFAULT_ACCESS_TOKEN_TTL_SECONDS` ใน `lib/auth/hybrid/tokens.ts`) ขณะเปิดแท็บค้างไว้ `HybridAuthProvider` ต่ออายุให้เป็นรอบและเมื่อเกิด `visibilitychange` แต่เมื่อเปิดแอปใหม่หลัง token หมดอายุ `proxy.ts` จะ redirect ไป `/auth/refresh?next=…` ทุกครั้ง การเปิดแอปส่วนใหญ่จึงผ่านเส้นทาง refresh

## การ cache ของหน้า `/auth/refresh`

หน้าที่ถูก cache ไว้อาจใช้เอกสารและ JavaScript รุ่นเก่า ถ้าเอกสารเก่าอ้างถึงชิ้นส่วน JavaScript ที่โหลดไม่ได้แล้ว หน้าจะค้างก่อนต่ออายุเซสชันได้

ให้หน้าต่ออายุเซสชันใช้ `export const dynamic = "force-dynamic"` เพื่อสร้าง HTML ทุกคำขอและส่ง `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` ไปยังเบราว์เซอร์และ CDN ตาม [คู่มือ self-hosting](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/self-hosting.mdx) [Next.js รองรับตัวเลือกนี้](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/caching-without-cache-components.mdx#dynamic) เมื่อไม่ได้เปิด Cache Components อย่างใน `next.config.ts` ของโครงการ

คง Suspense ใน `status` ไว้ เมื่อ render แบบ dynamic ฝั่งเซิร์ฟเวอร์อ่าน query จริงผ่าน [`useSearchParams`](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/03-api-reference/04-functions/use-search-params.mdx#dynamic-rendering) ได้ ข้อความแรกของ bridge ตรงกับ fallback จึงเห็นหน้าจอเดิมตั้งแต่แรก

กำหนดวิธี render ที่หน้าโดยตรง เพราะเอกสารไม่ได้รับรองว่า `headers()` ใน `next.config.ts` จะเขียนทับค่า cache ของหน้าได้ การเพิ่ม service worker หรือ query สำหรับเปลี่ยน cache key เพิ่มภาระดูแลเกินขอบเขตของหน้านี้

แท็บที่เปิดก่อน deploy อาจแสดง UI เดิมอีกครั้งจนกว่าจะ reload ได้ตามปกติของเว็บ นโยบาย HTTP ใหม่ไม่มีผลย้อนหลัง และ [Chrome อาจกู้ทั้งหน้าจาก back/forward cache](https://developer.chrome.com/docs/web-platform/bfcache-ccns) แม้มี `no-store` จึงรับประกันไม่ได้ว่ากด Back แล้วจะมีคำขอใหม่ทุกครั้ง

`/signup`, `/forgot-password`, `/reset-password` และ `/access-denied` ยังไม่ได้ตั้งค่านี้

## ลำดับการโหลดครั้งแรก

1. `AppLaunchScreen` (เซิร์ฟเวอร์ render ทุกคำขอ): โลโก้ + “NHFapp”; ถ้าเกิน 300ms แถบความคืบหน้าและ “กำลังตรวจสอบการเข้าสู่ระบบ” ค่อย ๆ ปรากฏ
2. หลัง hydrate หน้าจอเดิมยังอยู่ (ไม่ remount) เปลี่ยนเฉพาะข้อความเป็น “กำลังเข้าสู่ระบบ” หรือ “กรุณาเข้าสู่ระบบใหม่” แล้วไปหน้า login
3. Root loading (`app/loading.tsx` ครอบการรอผู้ใช้ใน `app/dashboard/layout.tsx`): `AppLaunchScreen` ตำแหน่งเดียวกัน ไม่มีข้อความที่มองเห็น แถบแสดงทันที
4. Dashboard พร้อม skeleton ของหน้านั้นเอง

โลโก้ ชื่อ และแถบอยู่ตำแหน่งเดิมทุกขั้น จึงอ่านเป็นหน้าจอเดียว

## Contract ของ component

`components/brand/AppLaunchScreen.tsx` — presentational component ที่ใช้ได้ทั้งฝั่ง server (ไม่มี `"use client"`, hooks หรือ effects)

| Prop | ชนิด | ความหมาย |
| --- | --- | --- |
| `status` | `ReactNode` (ไม่บังคับ) | ข้อความสถานะที่มองเห็น; ไม่ส่ง → ไม่มีข้อความที่มองเห็น |
| `srStatus` | `string` (ไม่บังคับ) | ข้อความสำหรับ screen reader เท่านั้น ใช้เมื่อไม่ส่ง `status` (แสดงใน `span.sr-only`) |
| `revealDelay` | `boolean` (ค่าเริ่มต้น `true`) | แถบและข้อความ fade in (opacity 0 → 1, เลื่อนขึ้น 4px, 400ms ease-out) เริ่มหลัง mount 300ms |

- พื้นที่สถานะ (`role="status"`, `aria-live="polite"`) มีอยู่เสมอ และกล่องสถานะสูงคงที่ `h-[52px]` โลโก้จึงไม่ขยับเมื่อเนื้อหาปรากฏหรือเปลี่ยน
- แถบความคืบหน้า (`aria-hidden="true"`) ใช้ `@keyframes launch-progress` ส่วน reveal ใช้ `@keyframes launch-reveal` ใน `app/globals.css` เมื่อ `prefers-reduced-motion: reduce` แถบหยุดนิ่งเต็มความกว้างที่ opacity 0.55 และไม่มี reveal (กฎสากลที่ย่อ animation เหลือ 0.01ms จะทำให้แถบไปค้างนอกราง และยังรอ delay 300ms จึงต้องมีกฎเฉพาะ)
- โลโก้ใช้ `AppLogo` variant `launch` (64px ต่ำกว่า `sm`, 72px ตั้งแต่ `sm`) แต่ละ variant ใน `LOGO_VARIANTS` มี `sizePx` ของตัวเองซึ่งกำหนด `width` / `height` / `sizes` ของรูป
- โหมดมืดทำงานผ่าน token ทั้งหมด (`app-shell-background`, `content-heading`, `content-secondary`, `border-subtle`, `brand-start`, `brand-end`) ไม่มี class เฉพาะโหมดมืด

### รูปแบบ `status` เป็น `ReactNode` ที่ทำให้ DOM คงอยู่

การสลับ Suspense fallback เป็นเนื้อหาจะ remount สิ่งที่อยู่ใน boundary ถ้าหน้าจอทั้งหน้าอยู่ใน fallback animation reveal จะเริ่มใหม่และข้อความจะหายไป 300ms ตอน hydrate จึงวาง `AppLaunchScreen` **นอก** boundary และส่ง boundary เข้าไปใน `status`:

```tsx
<AppLaunchScreen
    status={
        <Suspense fallback="กำลังตรวจสอบการเข้าสู่ระบบ">
            <RefreshSessionBridge />
        </Suspense>
    }
/>
```

`RefreshSessionBridge` คืนเฉพาะข้อความ (`<>{message}</>`) และใช้ `useSearchParams` ภายใน Suspense boundary นี้

### ผู้เรียกใช้และค่า `revealDelay`

| ผู้เรียก | `status` / `srStatus` | `revealDelay` | เหตุผล |
| --- | --- | --- | --- |
| `app/auth/refresh/page.tsx` | `status` = Suspense + `RefreshSessionBridge` | `true` (ค่าเริ่มต้น) | refresh ที่เร็วแสดงแค่โลโก้ ไม่กะพริบข้อความ |
| `app/loading.tsx` | `srStatus="กำลังโหลด"` | `false` | มักตามหลังหน้า refresh ถ้ามี delay แถบจะหายไป 300ms ตอนส่งต่อ |

## ทำไม root loading ไม่มีข้อความที่มองเห็น

`app/loading.tsx` เป็น boundary ของทุก route ที่ไม่มี `loading.tsx` ของตัวเอง (รวมการรอผู้ใช้ใน dashboard layout และการนำทาง login → dashboard) จึงไม่รู้ว่ากำลังโหลดอะไร ข้อความเฉพาะเจาะจงอาจผิด จึงมีเพียงข้อความสำหรับ screen reader “กำลังโหลด” และไม่แสดง skeleton เพราะ skeleton ที่เดารูปผิดแย่กว่าหน้าจอเปิดแอปที่ตรงไปตรงมา

## ทางเลือกที่ไม่ใช้

- **ครอบการรอผู้ใช้ใน dashboard layout ด้วย `<Suspense fallback={<DashboardShellSkeleton />}>`** — ทำให้ `redirect()` เกิดหลังเริ่ม streaming ซึ่งเปลี่ยนพฤติกรรม redirect ของการยืนยันตัวตน แลกกับประโยชน์เล็กน้อย
- **ต่ออายุ session ภายใน `proxy.ts`** — เป็นการเปลี่ยนสถาปัตยกรรม auth (การหมุน refresh token, คำขอพร้อมกันหลายรายการ) ไม่ใช่การแก้ UI

## ข้อจำกัดที่ทราบ: `DashboardShellSkeleton` แทบไม่ถูกใช้

`DashboardLayoutClient` แสดง `DashboardShellSkeleton` เมื่อ `status === "loading"` แต่ `app/dashboard/layout.tsx` ส่ง `initialUser` ให้ `DashboardProvider` เสมอ (ถ้าไม่มีผู้ใช้จะ `redirect` ก่อน) และ `DashboardProvider` คำนวณ `effectiveStatus` เป็น `"authenticated"` เมื่อมี `initialUser` สถานะจึงไม่เป็น `"loading"` ในทางปฏิบัติ
