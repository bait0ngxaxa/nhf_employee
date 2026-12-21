# NHFapp LINE Rich Menu · Signature Blue

[Contact sheet](contact-sheet.png) · [Before](before.png) · [Production copy](after-2500.png) · [Tap bounds](tap-area-overlay.png)

The baseline is the committed PNG at f6a08511918615251beb94144d3a4c53fc7828d4, captured before generation. Historical v1.5 evidence remains intact.

Concept C uses #0EA5E9 through #126BEA to #4F46E5. The white NHFapp title, tapered rules and paired dot groups occupy the first 182 px. The official square mark has a white background and would resemble another button at this scale, so the header uses text alone.

Each 595 × 625 surface sits 15 px inside its column with a 70 px radius. The renderer adds clipped highlights and soft shadows to public/assets/modules/{stock,leave,routine,it-ticket}.svg. The 442 px SVG viewport includes transparent padding. The visible artwork spans roughly 320–350 px. The IT monitor retains its headset. Sharp shapes 108 px bold #0F172A labels with assets/fonts/NotoSansThai-Variable.ttf and optical adjustments for Thai marks.

## Offline reproduction

From the repository root in PowerShell with dependencies installed, run the following. For previews of the exact committed bytes, skip the first command. The synthetic ID is needed only for the overlay.

```powershell
npm run line:richmenu:asset
npm run line:richmenu:verify
$env:NEXT_PUBLIC_LINE_LIFF_ID = 'fixture-id'
npx --no-install tsx scripts/preview-nhf-rich-menu.ts
npm test -- __tests__/line/nhf-rich-menu-generation.test.ts __tests__/line/nhf-rich-menu.test.ts __tests__/line/rich-menu-provisioning.test.ts
npm run typecheck
```

The opaque 2500 × 843 PNG is 303,743 bytes. SHA-256 is `9e2368bf2787d4cd9420d526c546ef3852576397b1b3b530a71af6771314ec5e`. The fingerprint already includes the entire generator, four SVGs, font, geometry and byte limit. Rasterization may vary with platform libraries.

## Visual inspection

Reviewed [320](preview-320.png), [360](preview-360.png), [390](preview-390.png) and [430](preview-430.png) at native widths. The brand and all four labels remain legible, including งานของฉัน in an 80 px column. Marks clear the illustrations and edges. Shadows stay soft and the gradient shows no distracting bands.

The overlay uses the unchanged URI definition. Each area starts at y=0 and covers 625 × 843 px including the decorative header. LIFF paths remain เบิกวัสดุ → /stock (x=0), ลางาน → /leave (625), งานของฉัน → /routine (1250), แจ้งปัญหา → /it (1875). The IT URI action metadata still says แจ้ง IT.

These are offline resizes. LINE client scaling and physical-device taps remain untested. No live LINE operation or deployment was performed.
