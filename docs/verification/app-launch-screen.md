# NHF Employee — หน้าจอเปิดแอป (App launch screen)

Base: `main` @ `a229de2d`
Branch: `feat/app-launch-screen` · PR: [#43](https://github.com/bait0ngxaxa/nhf_employee/pull/43)
วันที่ตรวจ: 11 ธันวาคม 2026
ขอบเขต: แทนหน้าจอโหลดครั้งแรกสามแบบ (การ์ด fallback ของ `/auth/refresh`, การ์ดพร้อม spinner ของ `RefreshSessionBridge`, skeleton การ์ดกลางจอของ `app/loading.tsx`) ด้วย `AppLaunchScreen` หน้าจอเดียวตาม mockup ที่เจ้าของอนุมัติ; ไม่มีการ merge หรือ deploy รายละเอียดการออกแบบและเหตุผลอยู่ใน [docs/engineering/app-launch-screen.md](../engineering/app-launch-screen.md)

## การตัดสินใจ

- component เดียว `AppLaunchScreen` ใช้กับทั้งสามสถานะ ไม่มี skeleton ก่อนรู้ปลายทาง (เจ้าของอนุมัติ)
- ไม่แตะ `app/dashboard/layout.tsx`, `DashboardLayoutClient`, `DashboardShellSkeleton`, `proxy.ts`, `HybridAuthProvider`, `refreshHybridSession` หรือ skeleton ระดับ route / section ทางเลือกที่ไม่ใช้ (Suspense + `DashboardShellSkeleton` ใน dashboard layout, refresh ใน proxy) และเหตุผลอยู่ในเอกสาร engineering
- `/auth/refresh` วาง `AppLaunchScreen` นอก Suspense และส่ง boundary เข้า prop `status` เพื่อให้ fallback ที่ prerender กับ bridge หลัง hydrate เป็น DOM ชุดเดียวกัน ตรวจกับเอกสาร Next.js 16.4.5 (`use-search-params`) และ React (`Suspense`) ผ่าน Context7 แล้ว (ดูเอกสาร engineering) และยืนยันจาก HTML ที่ build จริง
- `RefreshSessionBridge` คงตรรกะเดิมทุกบรรทัด เปลี่ยนเฉพาะการ render (คืน `<>{message}</>`, ลบ `<main>`, การ์ด และ `Loader2`)
- reduced motion: กฎสากลใน `globals.css` ย่อ animation เหลือ 0.01ms และเล่นครั้งเดียว ซึ่งจะทำให้แถบไปค้างที่ `translateX(260%)` (นอกราง) และ reveal ยังรอ delay 300ms จึงเพิ่มกฎเฉพาะ `animation: none !important` (แถบเต็มความกว้าง opacity 0.55)
- test ของหน้า refresh ใช้ `refreshHybridSession` ตัวจริงกับ `fetch` ที่ stub (รูปแบบเดียวกับ `hybrid-auth-provider.test.tsx`) เพราะ architecture checker ห้าม import `@/modules/auth/presentation/*` นอก `@/modules/auth/client`; commit 4 แก้ test ของ commit 2 เรื่องนี้ (ไม่ rewrite history)

## Commits และไฟล์ที่เปลี่ยน

### Commit 1: `162dd935f3695fddcb8caa4c282634f0e246a01c`

`feat(ui): add app launch screen`

- `components/brand/AppLaunchScreen.tsx` — component ใหม่ (props `status`, `srStatus`, `revealDelay`)
- `components/brand/AppLogo.tsx` — variant `launch` (`size-16 sm:size-[72px]`, รูป 72px, `sizes="72px"`); `LOGO_VARIANTS` มี `sizePx` ต่อ variant; variant เดิมให้ `width`/`height` 40, `sizes="40px"` และ class เหมือนเดิม
- `app/globals.css` — `@keyframes launch-progress`, `@keyframes launch-reveal`, class `.launch-progress-bar`, `.launch-reveal` และกฎ reduced motion
- `__tests__/components/AppLaunchScreen.test.tsx` (ใหม่), `__tests__/components/BrandAsset.test.tsx` (เพิ่ม `describe("AppLogo")`; test เดิมไม่แก้)

### Commit 2: `8ac72c9bf07940066827d0fcfe5e1ab9e8c51e66`

`fix(auth): use the launch screen while refreshing the session`

- `app/auth/refresh/page.tsx` — ลบ `LoadingFallback`, คง `metadata`
- `modules/auth/presentation/RefreshSessionBridge.tsx`
- `__tests__/auth/refresh-session-page.test.tsx` (ใหม่)

### Commit 3: `6ce6f5477dd888de584b465b158210bd016f3e8c`

`fix(ui): use the launch screen for root loading`

- `app/loading.tsx` — `<AppLaunchScreen srStatus="กำลังโหลด" revealDelay={false} />`
- `__tests__/components/RootLoading.test.tsx` (ใหม่)

### Commit 4: `af97e422daca71df1be188ca79949855ba6d9633`

`test(auth): stub fetch instead of the internal refresh transport`

- `__tests__/auth/refresh-session-page.test.tsx` — stub `fetch` แทน mock module ภายใน และ settle คำขอ refresh ที่ค้างหลังแต่ละ test (`refreshHybridSession` แชร์ in-flight promise ระดับ module คำขอที่ค้างจึงรั่วไป test ถัดไป ทำให้ 5 test ล้มก่อนแก้)

### Commit 5: commit ที่มีบันทึกฉบับนี้

`docs: record app launch screen`

- `docs/engineering/app-launch-screen.md`, `docs/verification/app-launch-screen.md`

## Tests

| ไฟล์ | กรณี |
| --- | --- |
| `__tests__/components/AppLaunchScreen.test.tsx` (5) | `main#main` + รูปโลโก้ 72px + wordmark เป็น `<p>` ไม่มี heading; `role="status"` + `aria-live="polite"` แสดง `status`; ไม่มี `status` → `srStatus` ใน `.sr-only`; track เป็น `aria-hidden`; ค่าเริ่มต้นมี `launch-reveal` และ `revealDelay={false}` ไม่มี |
| `__tests__/components/BrandAsset.test.tsx` (+4) | `navbar` / `sidebar` / `mark`: `width`/`height` 40, `sizes="40px"`, className ของกรอบตรงทุกตัวอักษรกับเดิม; `launch`: 72 / `72px` / `size-16 sm:size-[72px]` |
| `__tests__/auth/refresh-session-page.test.tsx` (7) | สถานะเริ่มต้น “กำลังตรวจสอบการเข้าสู่ระบบ” และ `POST /api/auth/refresh`; สำเร็จ → “กำลังเข้าสู่ระบบ”, `router.replace(next)` ก่อน `router.refresh()` และ `<main>` / `role="status"` เป็น node เดิม (`toBe`); ล้มเหลว → “กรุณาเข้าสู่ระบบใหม่” + `router.replace("/login")`; `next` ไม่ปลอดภัย (`//evil.com`, `https://evil.com/dashboard`, `/redirect?to=https://evil.com`) → `/dashboard`; unmount ก่อน resolve → ไม่เรียกอะไร |
| `__tests__/components/RootLoading.test.tsx` (1) | ไม่มี `[data-slot="skeleton"]`, มีโลโก้และ track, ไม่มี `launch-reveal`, พื้นที่สถานะมี “กำลังโหลด” แบบ `.sr-only` เท่านั้น |

ข้อจำกัด: ใน jsdom `useSearchParams` ที่ mock ไม่ suspend จึงไม่เห็น Suspense fallback ใน test; ข้อความ fallback ใน HTML ตรวจจากผล build แทน (ด้านล่าง)

### ตรวจว่า test จับข้อบกพร่องได้

ใส่ mutation ชั่วคราวใน `RefreshSessionBridge.tsx` (ไม่ตรวจ `next`, สลับเป็น `refresh()` ก่อน `replace()`, ลบการตรวจ `isCancelled`) แล้วรัน `refresh-session-page.test.tsx`: 5 จาก 7 test ล้ม (ลำดับ, `next` ไม่ปลอดภัยทั้ง 3, unmount) คืนไฟล์แล้ว `git diff` ของไฟล์ว่าง

## คำสั่งที่รันจริงและผลลัพธ์ (local, Windows)

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npx vitest run __tests__/components/AppLaunchScreen.test.tsx __tests__/components/BrandAsset.test.tsx __tests__/components/RootLoading.test.tsx __tests__/auth/refresh-session-page.test.tsx __tests__/auth/hybrid-auth-provider.test.tsx` (HEAD `af97e422`) | 5 files, 24 tests ผ่าน |
| `refresh-session-page.test.tsx` รัน 3 รอบติดหลังแก้การรั่วของ in-flight refresh | ผ่าน 7/7 ทุกรอบ |
| `npm run lint:strict` | ผ่าน (exit 0) |
| `npm run architecture:check` | ผ่าน (1579 files); ก่อน commit 4 ล้ม 1 จุด: test import `@/modules/auth/presentation/browser-transport` |
| `npm run typecheck` | ผ่านหลัง `npm run build` สร้าง `.next/types` ใหม่; ก่อน build มี error เดียวใน `.next/types/validator.ts` (build artifact เก่า, gitignore) เหมือน PR ก่อนหน้า |
| `npm run build` | ผ่าน; ไม่มี error missing Suspense ของ `useSearchParams`; `/auth/refresh` เป็น static (○) |
| ตรวจ `.next/server/app/auth/refresh.html` | `<main id="main" class="app-shell-background …">` → โลโก้ `width="72"` `sizes="72px"` alt “โลโก้ NHFapp” → “NHFapp” → `launch-reveal` → track `aria-hidden` → `role="status"` ที่มี marker ของ Suspense และ “กำลังตรวจสอบการเข้าสู่ระบบ” |
| ตรวจ CSS ที่ build | สร้าง `w-42`, `h-[52px]`, `gap-3.5`, `bg-linear-to-r`, `from-brand-start`, `to-brand-end`, `sm:size-[72px]`, `text-xl/7`, `sm:text-[22px]/7`, `min-h-svh` และ keyframes ทั้งสอง; กฎ `.launch-*` อยู่นอก `@layer` (ชนะ `w-2/5` ของ Tailwind) และกฎ reduced motion อยู่หลังกฎสากลในบล็อกเดียวกัน |
| `git grep -n "Loader2" -- modules/auth/presentation/RefreshSessionBridge.tsx app/auth app/loading.tsx` | ว่าง |
| `git diff main --stat` | เฉพาะไฟล์ในขอบเขต: component, `AppLogo.tsx`, `globals.css`, หน้า refresh, bridge, `app/loading.tsx`, test 4 ไฟล์ และเอกสาร 2 ไฟล์ |
| ตรวจ `git diff --cached` หาอักขระเสีย (U+FFFD) ก่อนแต่ละ commit | ไม่พบ |

## GitHub CI

Run: [48709356850](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/48709356850) · SHA ที่ทดสอบ: `15db21cbe7f4efab856e3f272ef43a09d29e97e0` (commit 5 ก่อนเพิ่มผล CI ในบันทึกนี้)

| Job | ผลลัพธ์ |
| --- | --- |
| Code Quality (รวม architecture checker) | success |
| Unit Tests | success — 496 files, 5867 tests ผ่าน |
| Full MySQL Integration | success — 29 files, 256 tests ผ่าน; cleanup ฐานข้อมูลชั่วคราวยืนยันแล้ว (`nhf-integration-48709356850-1` และ `-probe`) |
| Production Build | success |

commit ที่เพิ่มผล CI นี้เปลี่ยนเฉพาะไฟล์บันทึกฉบับนี้ CI ของ HEAD ใหม่ต้องตรวจซ้ำบน PR

## การตรวจด้วยมือ (manual verification)

**ยังไม่ได้รัน** — ในเซสชันนี้ไม่มี Chrome ที่เชื่อมต่อกับ Claude in Chrome (`list_connected_browsers` คืนรายการว่าง) และ repository ไม่มี Playwright / Puppeteer จึงไม่ได้เปิด browser และไม่มีภาพหน้าจอ ไม่มีผลที่สังเกตเห็นจริงสำหรับรายการต่อไปนี้ ซึ่งต้องทดสอบก่อนอนุมัติ

บังคับเส้นทาง refresh: เข้าสู่ระบบ ลบ cookie access token (`HYBRID_ACCESS_COOKIE_NAME`) ใน DevTools โดยคง refresh cookie ไว้ แล้ว reload `/dashboard`

- **เครือข่ายเร็ว**: เห็นเพียงโลโก้ (อาจมีแถบสั้น ๆ) แล้วเป็น dashboard ไม่มีการ์ดและไม่มี skeleton การ์ดกลางจอ
- **เครือข่ายช้า** (DevTools “Slow 4G”): โลโก้ → แถบ fade in พร้อม “กำลังตรวจสอบการเข้าสู่ระบบ” → “กำลังเข้าสู่ระบบ” → launch screen ไม่มีข้อความ → dashboard พร้อม skeleton ของหน้า; โลโก้ไม่ขยับทุกขั้น
- **ล้มเหลว**: ลบ cookie ทั้งสองและใส่ค่า refresh cookie เก่า → “กรุณาเข้าสู่ระบบใหม่” แล้วไปหน้า login
- login → dashboard แสดง launch screen (ไม่มีข้อความ) ไม่ใช่ skeleton การ์ดเดิม
- จอมือถือ (โลโก้ 64px), โหมดมืด, reduced motion ของระบบปฏิบัติการ (แถบนิ่ง ไม่มี fade) และ screen reader อ่านการเปลี่ยนสถานะ

## PR #44

[ป้องกัน HTTP cache ของหน้า refresh](https://github.com/bait0ngxaxa/nhf_employee/pull/44) บนสาขา `fix/auth-refresh-no-cache` ฐาน `main` ที่ `dc7db6f98af6ac665a03cb024f13581611fe29e5` ผลด้านบนเป็นประวัติของ PR #43

- `e2051334cbaff647bf41c2d75a32a53d4e9db339` เพิ่ม `force-dynamic` ใน `app/auth/refresh/page.tsx` และเพิ่ม `__tests__/auth/refresh-session-page-config.test.ts` เพื่อตรวจค่า export โดยตรง
- `docs: record the auth refresh cache decision` ปรับ `docs/engineering/app-launch-screen.md` และ `docs/verification/app-launch-screen.md` ฉบับนี้

### Production build และ HTTP บน Windows

รัน `npx prisma generate` แล้วใช้ `npm run build` และ `npm run start` บน main ที่ไม่มีไฟล์แก้ไขและบนโค้ดหลังแก้ เพื่อเทียบผลจาก Next.js 16.4.5 โดยตรง ทั้งสอง build ผ่าน

```text
ก่อนแก้
├ ○ /auth/refresh

หลังแก้
├ ƒ /auth/refresh
ƒ  (Dynamic)  server-rendered on demand
```

ผลส่วนที่เกี่ยวข้องจาก `curl.exe -sI "http://127.0.0.1:3000/auth/refresh?next=%2Fdashboard"`

```http
ก่อนแก้
HTTP/1.1 200 OK
x-nextjs-cache: HIT
x-nextjs-prerender: 1
x-nextjs-prerender: 1
x-nextjs-stale-time: 300
Cache-Control: s-maxage=31536000
Content-Type: text/html; charset=utf-8

หลังแก้
HTTP/1.1 200 OK
Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate
Content-Type: text/html; charset=utf-8
```

ทั้งสองครั้งได้ security headers ครบตาม `next.config.ts`

```http
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
X-XSS-Protection: 1; mode=block
Permissions-Policy: camera=(), microphone=(), geolocation=()
Strict-Transport-Security: max-age=31536000; includeSubDomains
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com https://api.line.me https://access.line.me https://liff.line.me; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
```

หลังแก้ `curl.exe -s "http://127.0.0.1:3000/auth/refresh?next=%2Fdashboard"` พบ `<main id="main"` รูป `alt="โลโก้ NHFapp"` ขนาด 72×72 และ `role="status"` ที่มี `<!--$-->กำลังตรวจสอบการเข้าสู่ระบบ<!--/$-->` ใน HTML ก่อน hydrate

เส้นทางอื่นที่ตรวจด้วย `curl.exe -sI` บน origin เดียวกันได้ 200 และค่าเดิมทั้งก่อนและหลังแก้ ให้เจ้าของพิจารณา 4 หน้า static แยกจาก PR นี้

| ผล build | Cache-Control |
| --- | --- |
| `┌ ƒ /` | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `├ ƒ /login` | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `└ ○ /signup` | `s-maxage=31536000` |
| `├ ○ /forgot-password` | `s-maxage=31536000` |
| `├ ○ /reset-password` | `s-maxage=31536000` |
| `├ ○ /access-denied` | `s-maxage=31536000` |

### การทดสอบเฉพาะจุด

- `npm run test -- __tests__/auth/refresh-session-page-config.test.ts` ก่อนแก้ล้มเหลวตามคาด ได้ `undefined` แทน `force-dynamic`
- `npm run test -- __tests__/auth/refresh-session-page-config.test.ts __tests__/auth/refresh-session-page.test.tsx` หลังแก้ผ่าน 2 ไฟล์ 8 tests โดยไม่แก้ test เดิม
- `npm run architecture:check` ผ่าน 1,580 ไฟล์ ส่วน `npm run lint:strict` และ `npm run typecheck` ผ่านทั้งคู่

### การกด Back ใน Chrome

ตรวจผ่าน DevTools Protocol บน Chrome 158.0.8127.109 แบบ headless บน Windows เปิด HTTP cache ไว้ทั้งสองรอบ พัก POST ไปยัง `/api/auth/refresh` เพื่อไม่ให้เกิด redirect อัตโนมัติ เปิด `/auth/refresh?next=/dashboard` ไป `/access-denied` แล้วกลับด้วยประวัติการนำทาง ไม่ได้ทดสอบด้วยมือบน Android

- ค่าเริ่มต้นของ Chrome แสดง `BackForwardCacheRestore` โดยไม่มีคำขอ document ใหม่ **ไม่ผ่านเกณฑ์ที่ต้องการให้ Back โหลดจากเครือข่ายเสมอ**
- เมื่อปิดเฉพาะ bfcache ด้วย `--disable-features=BackForwardCache` ได้ document จากเครือข่ายอีกครั้ง (200, `fromDiskCache=false`, ไม่มี `requestServedFromCache`) ยืนยันผลของ HTTP cache แยกจากการกู้ทั้งหน้า

### GitHub CI ของ PR #44

[Run 49072052523](https://github.com/bait0ngxaxa/nhf_employee/actions/runs/49072052523) ทดสอบ HEAD ของโค้ด `e2051334cbaff647bf41c2d75a32a53d4e9db339` ก่อนเพิ่มเอกสาร

| งาน | ผล |
| --- | --- |
| Code Quality | success |
| Unit Tests | success · 497 ไฟล์ 5,868 tests |
| Full MySQL Integration | success · 29 ไฟล์ 256 tests |
| Production Build | success · `├ ƒ /auth/refresh` |

ยืนยัน cleanup ทั้ง `nhf-integration-49072052523-1` และ `-probe` จาก runner และขั้นตอน Ensure disposable MySQL cleanup

ดู **ผลรอบสุดท้ายหลังเพิ่มเอกสาร** พร้อม URL ของ run, SHA และผลรายงานทั้งสี่งานใน [บันทึกท้ายคำอธิบาย PR #44](https://github.com/bait0ngxaxa/nhf_employee/pull/44) และตรวจเทียบกับ [Checks ของ HEAD](https://github.com/bait0ngxaxa/nhf_employee/pull/44/checks) การบันทึกผลรอบสุดท้ายไว้ที่ PR ช่วยให้ SHA ที่ตรวจไม่เปลี่ยนเพราะการแก้เอกสารอีกครั้ง
