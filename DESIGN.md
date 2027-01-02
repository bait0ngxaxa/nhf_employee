---
name: "Employee Management System (NHF)"
description: "ศูนย์กลางงานภายใน NHF สำหรับข้อมูลพนักงาน คำขอ และงานปฏิบัติการ"
colors:
  primary: "oklch(0.588 0.158 241.966)"
  background: "oklch(0.985 0.004 247)"
  surface-raised: "#ffffff"
  surface-subtle: "#f8fafc"
  content-heading: "#020617"
  content-body: "#334155"
  content-muted: "#64748b"
  border-subtle: "#e2e8f0"
  brand-solid: "#0ea5e9"
  brand-foreground: "#0284c7"
  brand-strong: "#0c4a6e"
  brand-deep: "#082f49"
  content-on-brand: "#ffffff"
  action-primary-solid: "#2563eb"
  action-gradient-end: "#0891b2"
  status-danger-solid: "#e11d48"
  status-success-solid: "#059669"
  status-warning-solid: "#d97706"
  status-info-solid: "#0e7490"
  module-leave: "#4f46e5"
  module-stock: "#ea580c"
  module-routine: "#0d9488"
typography:
  display:
    fontFamily: "Noto Sans Thai, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Noto Sans Thai, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Noto Sans Thai, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "Noto Sans Thai, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.75
  label:
    fontFamily: "Noto Sans Thai, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0.08em"
rounded:
  sm: "0.4rem"
  md: "0.525rem"
  lg: "0.65rem"
  xl: "0.9rem"
  2xl: "1rem"
  3xl: "1.5rem"
  pill: "9999px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  2xl: "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.content-on-brand}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
    height: "2.75rem"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.content-body}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
    height: "2.75rem"
  button-destructive:
    backgroundColor: "{colors.status-danger-solid}"
    textColor: "{colors.content-on-brand}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
    height: "2.75rem"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.content-body}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 0.75rem"
    height: "2.75rem"
  card:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.content-body}"
    rounded: "{rounded.xl}"
    padding: "1.5rem"
  badge-status:
    backgroundColor: "{colors.brand-solid}"
    textColor: "{colors.content-on-brand}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.125rem 0.75rem"
  badge-success:
    backgroundColor: "{colors.status-success-solid}"
    textColor: "{colors.content-on-brand}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.125rem 0.75rem"
  section-tabs:
    backgroundColor: "transparent"
    textColor: "{colors.content-body}"
    rounded: "0"
    padding: "0.75rem 1rem"
    height: "2.75rem"
  navigation-sidebar-item:
    backgroundColor: "transparent"
    textColor: "{colors.content-body}"
    rounded: "{rounded.xl}"
    padding: "0.5rem 0.75rem"
    height: "2.75rem"
  featured-module-card:
    backgroundColor: "{colors.module-leave}"
    textColor: "{colors.content-on-brand}"
    rounded: "{rounded.2xl}"
    padding: "1.25rem"
    height: "12.25rem"
  liff-bottom-nav:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.content-muted}"
    rounded: "0"
    padding: "0.375rem 0.5rem"
    height: "3rem"
---

# Design System: Employee Management System (NHF)

## Overview

**Creative North Star: "The Trusted Operations Desk"**

NHFapp is an Operate-first internal work surface. Its visual language should feel calm, structured, and dependable: a cool pale canvas, raised work surfaces, restrained borders, and high-contrast Thai typography make dense administrative tasks easier to scan. Sky blue and blue-cyan carry NHF's identity. Rich Menu blue distinguishes IT; indigo, orange, and teal identify leave, stock, and routine without turning the interface into a marketing page.

The same language spans the desktop dashboard and the LINE/LIFF mobile experience. Desktop uses a persistent sidebar and sticky utility bar; mobile uses safe-area-aware sticky header and bottom navigation. The dashboard home intentionally gives the four core service modules richer, lifted cards, while ordinary management sections remain quieter and information-first. Dark mode keeps the same semantic relationships with charcoal surfaces and brighter text, borders, and accents.

**Key Characteristics:**

- Thai-first, direct, polite, and work-oriented
- Cool neutral canvas with blue-led identity
- Clear status and ownership signals for operational workflows
- Quiet data surfaces with a deliberate rich-card exception for core modules
- Responsive density that preserves touch targets and scanability

## Colors

The palette is a cool blue system with neutral work surfaces and small, semantic bursts of color. Saturation communicates identity, action, module, or state; it is not used as decoration without meaning.

### Primary

- **Core Cool Blue** (`colors.primary`): Default control, link, and focus color used by the shared button, badge, tooltip, and Radix-style primitives.
- **Brand Sky** (`colors.brand-solid`): NHF identity, active navigation icons, selected mobile navigation, and the strongest brand emphasis.
- **Deep Brand Blue** (`colors.brand-strong`, `colors.brand-deep`): Readable brand text and headings on pale brand surfaces.

### Secondary

- **Action Blue** (`colors.action-primary-solid`): The solid treatment for prominent actions and action-colored controls.
- **Action Cyan** (`colors.action-gradient-end`): The cool endpoint of the blue-to-cyan action gradient, reserved for high-salience entry points.

### Tertiary

- **Leave Indigo** (`colors.module-leave`): Leave-related tabs, badges, and featured dashboard surfaces.
- **Stock Orange** (`colors.module-stock`): Material and stock-related tabs, badges, and featured dashboard surfaces.
- **Routine Teal** (`colors.module-routine`): Routine-work tabs, badges, and featured dashboard surfaces.

### Neutral

- **Cool Paper** (`colors.background`): The default application canvas.
- **Raised White** (`colors.surface-raised`): Cards, dialogs, menus, and other foreground work surfaces.
- **Quiet Slate** (`colors.surface-subtle`): Section shells, dashboard framing, and low-emphasis containers.
- **Ink** (`colors.content-heading`): Page headings and the highest-priority text.
- **Work Slate** (`colors.content-body`): Body copy, field values, and ordinary interactive text.
- **Muted Slate** (`colors.content-muted`): Supporting copy, metadata, labels, and disabled-adjacent content.
- **Soft Divider** (`colors.border-subtle`): One-pixel separators and quiet component boundaries.

### Semantic States

Use the status families for meaning that crosses modules: danger for destructive or failed outcomes, success for completed or confirmed outcomes, warning for attention, and info for neutral guidance. Each family has matching surface, border, icon, foreground, and solid tokens in `app/globals.css`; pair the color with a text label or icon so meaning never depends on color alone.

The dark theme maps the canvas to `#09090b`, raised surfaces to `#18181b`, and the sidebar to `#141416`. Dark mode uses the brighter members of each semantic family for text and focus while retaining the same brand/module assignments.

**The Signal-First Rule.** Blue identifies NHF and the next action; indigo, orange, and teal identify modules; semantic state colors communicate outcomes. Do not use those colors as arbitrary decoration.

**The Quiet Canvas Rule.** Keep most of a screen neutral. Reserve saturated fills, gradients, and lifted shadows for an action, a module entry point, or a state that needs attention.

## Typography

**Display Font:** Noto Sans Thai (with `ui-sans-serif`, `system-ui`, and `sans-serif` fallbacks)

**Body Font:** Noto Sans Thai (with `ui-sans-serif`, `system-ui`, and `sans-serif` fallbacks)

**Label/Mono Font:** No separate label or mono family; labels stay in Noto Sans Thai.

**Character:** One Thai-first family keeps the product coherent across employee data, workflow status, reports, and LINE surfaces. Medium body weight and bold headings create a firm, readable hierarchy without a separate editorial display face.

### Hierarchy

- **Display** (700, `2.25rem` and up to `3rem` at larger widths, `1.12` line-height): Dashboard welcome and public entry-point hero headings.
- **Headline** (700, `1.5rem`, `1.25` line-height): Section titles, prominent card headings, and high-level workspace headings.
- **Title** (700, `1.125rem`, `1.5` line-height): Card titles, nav identity, and supporting page titles.
- **Body** (500, `1rem`, `1.75` line-height; `0.875rem` is used for dense supporting copy): Forms, explanations, table values, and workflow instructions. Keep long prose near `50–65ch` where the layout allows.
- **Label** (600–700, `0.75rem`, `1.25` line-height, modest tracking): Metadata, role labels, status labels, and compact navigation. Uppercase tracking is used selectively for short Latin labels such as roles or quick-action markers.

**The Thai-First Hierarchy Rule.** Preserve natural Thai line wrapping and readable leading. Do not compress Thai labels to fit an English-shaped layout; let controls grow or wrap while retaining the minimum touch target. This rule covers copy and controls; fixed-vocabulary chips are identity tokens and stay on one line (see Chips).

## Layout

The product is an Operate-mode application: a desktop shell frames scrollable workspaces, while compact mobile surfaces prioritize one-handed navigation and safe-area padding.

- **Desktop shell:** A persistent sidebar begins at the `lg` breakpoint (`1024px`), uses `16rem` width at default desktop and `18rem` at `2xl`, and can collapse to `5rem`. The sticky utility bar and independently scrolling main area keep navigation available during long tasks.
- **Content frames:** The dashboard home uses a `max-w-7xl` frame (`80rem`), large management sections commonly use `max-w-6xl` (`72rem`), and focused forms use narrower `max-w-3xl` frames (`48rem`). Center content and avoid full-bleed data unless the table genuinely needs the width.
- **Rhythm:** The recurring spacing cadence is `0.5rem`, `1rem`, `1.5rem`, and `2rem`, with larger `2.5rem` section padding at wide desktop. Section shells step from `1rem` padding on small screens to `1.5rem` and `2.5rem` on larger layouts.
- **Responsive density:** Grids move from one column to two, three, and four columns as space permits. Featured module cards are one column on narrow screens and become multi-column/row layouts at container breakpoints. Tabs scroll horizontally on small screens and distribute across the available width on desktop.
- **LINE/LIFF:** The mobile shell is capped at `max-w-lg` (`32rem`) and uses a sticky header plus a five-column bottom nav. Use `env(safe-area-inset-*)` for edge padding and keep important actions at least `2.75rem` high.

**The Progressive Density Rule.** Add columns and breathing room as the viewport grows; do not shrink text or touch targets to force desktop density onto mobile.

## Elevation & Depth

Depth is primarily tonal: cool paper, quiet slate, and raised white surfaces establish the hierarchy before shadows appear. Ordinary cards and shells use restrained `shadow-sm` or no shadow; featured dashboard cards use `shadow-lg` at rest and `shadow-xl` on hover. The logo, sidebar toggle, and sticky table edge have dedicated ambient shadows. State changes are communicated with border, background, and focus-ring shifts before lift.

### Shadow Vocabulary

- **Brand control ambient** (`--sidebar-toggle-shadow` / `--brand-logo-shadow`): Soft two-layer shadow for the logo and compact sidebar control.
- **Table edge separation** (`--employee-table-sticky-shadow`): Directional shadow at a sticky table edge so horizontal scrolling remains legible.
- **Quiet container** (`shadow-none` or `shadow-sm`): Default for forms, section shells, dialogs, and ordinary data cards where content hierarchy matters more than lift.
- **Featured module lift** (`shadow-lg` → `shadow-xl`): Reserved for dashboard quick-action cards and their hover response.

The established motion grammar is short and state-led: most controls transition over `150–200ms`; dashboard cards enter over `420ms` with `cubic-bezier(0.22, 1, 0.36, 1)`; the stock-card sheen runs for `850ms` on hover. The global reduced-motion rule reduces transitions to `120ms`, removes decorative animation, and avoids smooth scrolling.

**The Tonal Layer Rule.** Establish depth with surface roles and borders first; use a shadow only when it clarifies a floating, sticky, or interactive relationship.

**The State-Only Lift Rule.** A component may lift on hover or active response when that movement explains interactivity. Static content should not look like a collection of floating cards.

## Shapes

The base geometry is gently rounded and consistent. `--radius` is `0.65rem`; shared controls use the derived `rounded-md` shape, cards and shells use `rounded-xl`, dashboard feature cards step up to `rounded-2xl` or `rounded-3xl`, and status/role labels use a pill silhouette. Dialogs and mobile menu surfaces use the same family rather than introducing a new corner language.

Borders are normally one pixel and cool-neutral or semantic. Use a stronger border for focus, selection, or a meaningful module accent; do not outline every nested element. The tab rail is an intentional exception: it stays visually flat with a two-pixel active bottom rule. Controls and links preserve a minimum `2.75rem` touch height, including on mobile where compact visual density is useful.

**The Explicit Geometry Rule.** Use the shared radius scale for recurring components; reserve one-off radii such as the app logo mask or decorative dashboard corner for those signature elements only.

**The One Touch Target Rule.** Keep interactive controls at least `2.75rem` high and give keyboard focus a visible `2–3px` ring with an offset where the surrounding surface is busy.

## Components

### Buttons

Buttons should feel direct, calm, and dependable: one clear action, medium-weight Thai text, and a stable touch target.

- **Shape:** Gently rounded shared control (`rounded-md`, derived from the `0.65rem` base radius).
- **Primary:** `bg-primary` with `text-primary-foreground`, `0.5rem 1rem` padding, and `2.75rem` default height. Use the blue-to-cyan gradient only for a high-salience entry point that already has a clear action hierarchy.
- **Hover / Focus:** Use a modest color shift rather than a large scale change. Shared primitives use a `3px` focus ring; custom buttons use a `2px` ring with an offset. Featured cards may translate by `0.5px` to `2px` when the movement communicates pressability.
- **Secondary / Ghost / Tertiary:** Outline buttons keep the work-surface background and a quiet border; secondary buttons use the muted neutral fill; ghost buttons reveal background only on hover. Destructive buttons use the danger family and must retain a text label.
- **Disabled:** Keep the layout stable, suppress pointer interaction, and use reduced opacity; do not communicate disabled state by color alone.

### Chips

- **Style:** The shared `Badge` is compact, border-aware, and normally uses `rounded-md`, `0.5rem` horizontal padding, and `0.75rem` text. Role and status badges may use a pill shape when their compact identity benefits from it.
- **State:** Use semantic surface/foreground/border combinations for selected, pending, success, warning, or destructive states. A selected tab is not a badge; keep its state in the tab underline pattern.
- **Wrapping:** Fixed-vocabulary chips (enum labels such as IT status, IT priority, triage state, and leave or stock request status) stay on one line with `whitespace-nowrap shrink-0`; the surrounding layout adapts instead (table scroll, flex-wrap rows). Free-text badges (category names, team or role names, audit labels that can fall back to raw strings) may wrap, so the shared `Badge` keeps `[overflow-wrap:anywhere]`. Render IT status and priority through `ITTicketStatusBadge` / `ITTicketPriorityBadge` and request status through `RequestStatusBadge`.

### Cards / Containers

- **Corner Style:** Generic cards use `rounded-xl`; dashboard frames use `rounded-2xl` to `rounded-3xl`; compact data panels may use `rounded-lg` or `rounded-xl`.
- **Background:** Use `surface-raised` for a work surface, `surface-subtle` for a quiet frame, and semantic/module surfaces only when the color explains a state or destination.
- **Shadow Strategy:** Follow Elevation & Depth. Ordinary cards stay flat or softly lifted; featured module cards are the sanctioned rich-card exception.
- **Border:** Start with `border-subtle` or `border-soft`; strengthen only for focus, selection, module identity, or an edge that needs separation.
- **Internal Padding:** Shared card internals commonly use `1.5rem`; compact panels use `1rem` to `1.25rem`; featured cards use `1.25rem` and expand at larger container widths.

### Inputs / Fields

- **Style:** Full-width fields use `2.75rem` height, `rounded-md`, a one-pixel input border, transparent or background-colored fill, and `0.75rem` horizontal padding. Text is body-sized and placeholders use muted content.
- **Focus:** Shift the border to the ring color and add a visible `3px` soft ring. Keep the field's surrounding geometry stable.
- **Error / Disabled:** Pair the danger border/ring with an explanatory message; disabled fields suppress interaction and reduce opacity without hiding the value.

### Navigation

- **Desktop sidebar:** `16rem` wide by default, `18rem` at `2xl`, or `5rem` collapsed. It uses `sidebar` background and border tokens. Items are at least `2.75rem` high with `rounded-xl`; active items use sidebar accent. Functional Lucide items also use a brand-colored icon tile.
- **Utility bar:** Sticky at the top of the workspace with a faint bottom border and a translucent surface. Keep notifications, account controls, and the mobile menu trigger in the same predictable row.
- **Mobile/LIFF:** The LIFF header is sticky and safe-area aware. The bottom nav uses five columns, `3rem`-minimum controls, and a small brand-colored active rule. Inactive labels stay muted and the artwork retains its original colors.

### Dialogs & Sheets

- **Focus on close:** The shared `DialogContent`, `SheetContent` and `AlertDialogContent` give the keyboard focus back to the control that opened them, without scrolling. A dialog inside a dialog returns to the outer one, and a dialog opened from a menu returns to the button of the menu. Do not add code for this in a feature.
- **When the control disappears:** If the action of a dialog can remove the control that opened it, such as the row of a decided request, pass `fallbackFocusRef` to `DialogContent` or `AlertDialogContent` with a place that stays. Use `onCloseAutoFocus` with `preventDefault` only when the focus must always go somewhere else.
- **Focus on open:** Radix starts on the first control. If that control deletes or decides something, start on the title instead (`tabIndex={-1}` and `onOpenAutoFocus`). Do not start on a text field that the user did not ask for: it opens the keyboard of a phone.

### Section Tabs

Tabs are a workspace navigation pattern, not decorative pills. The rail scrolls horizontally on small screens, has a quiet bottom border, and gives the active tab a configurable `2px` module-colored underline. Group separators and labels are used only when they make a long tab set easier to scan.

### Status & Empty States

State panels use a raised surface, a rounded border, an icon or shape tile, plain-language Thai explanation, and an explicit next action where one exists. Loading skeletons echo the same radius and surface hierarchy. Empty, error, and access-denied states should be recognizable by text and structure even when semantic colors are unavailable.

### Module Quick-Action Card

The dashboard's featured cards are the signature component. Each card combines a module-specific solid surface, a translucent sheen and corner, a primary brand asset on the card surface, a `Quick action` marker, a two-line heading, supporting copy, and an arrow control. Stock, Leave, Routine, and IT use their own semantic tokens. Mobile Dashboard and LINE LIFF Home place the same artwork directly above the shortcut label on the existing page surface.

### NHFapp Visual Identity System v1

The Trusted Operations Desk uses a Fluent-inspired family of original vectors. Light arrives from the upper left. Rounded faces overlap darker silhouettes offset toward the lower right, with restrained gradients and one prominent detail per object. Leave pairs a calendar and approval stamp, Stock uses stacked cartons and packing tape, Routine uses a checklist and repeat loop, and IT-TICKET uses a monitor with a headset.

| Level | Role | Usage |
| --- | --- | --- |
| 1 · Module identity | Recognizable artwork for a major NHF service | Primary artwork at 64px on Dashboard featured cards, Dashboard mobile shortcuts, and LINE LIFF Home. |
| 2 · Menu identity | Simplified artwork for an individual destination | Primary artwork on Dashboard regular service cards and compact artwork in mobile More and persistent Dashboard navigation. |
| 3 · Functional icon | An interface action, affordance, or state | Lucide for controls, status, navigation arrows, Home, More, utility actions, and destinations without branded artwork. |

- **Palette ownership** belongs to the corresponding module tokens in `app/globals.css`. Anchor Leave in Indigo (`#4f46e5`), Stock in Orange (`#ea580c`), Routine in Teal (`#0d9488`), and IT in `--module-it-solid` (`#1d4ed8`). Derive highlights and depth from the same family and review against light, dark, and module-colored surfaces.
- **Variants** share a transparent `0 0 128 128` viewBox and consistent optical padding. Primary artwork supports 48–96px placements. At 20–32px use the compact artwork with simplified silhouettes and fewer details. Keep each self-contained SVG within 15 KB.
- **Naming and ownership** use stable kebab-case identifiers. Module vectors live in `public/assets/modules/` as `<id>.svg` and `<id>-compact.svg`. Statically import both sources in `lib/ui/visual-assets.ts` and register a Lucide fallback. Next.js serves the resulting build assets to both channels. Use the optional `MenuItem.asset` field when a menu opts in. Keep routes, permissions, ordering, and availability in their established owners.
- **Accessibility** uses `BrandAsset` with empty alt text beside an equivalent destination label. Supply concise alt text when the artwork alone conveys information, and name icon-only controls independently. The image and fallback use the same layout space and accessible name. Keep a visible label or state for unavailable destinations and distinguish identities through silhouettes.
- **Family review** compares proposed additions beside the existing four identities at 96, 64, 32, and 24px. Check optical weight, contrast, and recognizability before adding new placements. Keep the shared geometry, lighting, corner treatment, and palette ownership. Use original geometry and omit text, shadows, filters, raster layers, and external references inside the SVGs.

### NHFapp Visual Identity System v1.2 — Menu Identity Assets

Level 2 gives individual destinations a recognizable silhouette with a quieter palette and fewer layers than Level 1. Use an upper-left highlight, rounded geometry, a lower-right depth edge, and one distinguishing detail. The existing featured modules retain their product-level artwork and prominence.

| Family | Artwork | Palette ownership |
| --- | --- | --- |
| Workforce administration | Employee Management uses an ID card with a portrait and records. Add Employee shares that card with an addition mark. Import Employee uses a sheet and an arrow entering a tray. New Employee Request nests a workforce card in an envelope. | NHF brand blue from `--brand-surface` (#f0f9ff), `--brand-surface-strong` (#e0f2fe), `--brand-border-default` (#bae6fd), `--brand-foreground` (#0284c7), `--brand-emphasis` (#0369a1), and `--brand-heading` (#075985). |
| Organizational communication | Announcement Management uses an asymmetric megaphone and a short broadcast signal. | The same NHF brand-blue family. |
| System administration | Authorization Administration uses a shield and key. Audit Logs uses an offset ledger with a vertical event sequence. | Cool neutrals from `--content-on-inverted-strong` (#f1f5f9), `--content-border` (#cbd5e1), `--content-muted` (#64748b), `--content-secondary` (#475569), and `--content-body` (#334155). |

- **Ownership and naming.** Store `<menu-id>.svg` and `<menu-id>-compact.svg` in `public/assets/menus/`. Embed the token values above as SVG fills and validate contrast on both themes. Add both static imports to the existing `VISUAL_ASSETS` registry and reference the ID through `MenuItem.asset`. Resolve the menu's existing Lucide icon from the fallback entry.
- **Approved surfaces.** Use `BrandAsset` primary at 32–48px on Dashboard regular service cards and compact at 24px in the mobile More list, including existing module artwork where those destinations appear. Employee Import appears through the existing capability-dependent More projection. Persistent navigation usage follows the v1.3 guidance below.
- **Accessibility and extension.** Keep adjacent labels as the source of accessible names and use decorative artwork with empty alt text. Keep state labels visible, reserve the same geometry for the fallback, and distinguish destinations through silhouette and detail. Review new assets beside the Level 1 families at 96, 48, 32, 24, and 20px on light and dark surfaces. Extend the existing registry and keep route, capability, ordering, and availability rules in their current owners.

### NHFapp Visual Identity System v1.3 — Navigation Identity

- **Expanded and collapsed Sidebar.** Use a 24px compact `BrandAsset` for destinations in the existing menu groups. In indented rows, a smaller gap balances the wider artwork slot and preserves the label position. Center the same slot in the collapsed rail. Keep icon-only button names and the existing hover and keyboard-focus tooltips.
- **Dashboard Bottom Navigation.** Carry `MenuItem.asset` through the existing capability-filtered tab projection. Render compact artwork in a 24px slot, including secondary destinations when projected. Home and More use their 20px Lucide icons centered in the same slot. The bar shows Home, up to three available destinations, and More. The order is Routine, Stock, Leave, then IT, and other destinations fill free places. Match the current path to the most specific destination before checking access, so a page the user cannot open never highlights its parent. The bar filters what is shown and is not an authorization check. Before leaving a page, the navigation guard checks for a save in progress, then for a save with an unknown result, then for unsaved changes.
- **LINE LIFF Bottom Navigation.** Reference the shared compact identities for Stock, Leave, Routine, and IT in the LIFF route configuration. Home uses its 20px House icon. Preserve the five-column layout and the LIFF-specific selected top indicator.
- **Identity and state.** Keep artwork in its original colors for active and inactive destinations. Use the existing selection surface, foreground, border or indicator, and `aria-current="page"` to convey the current destination. Active branded Sidebar rows also use semibold labels. Keep hover and focus styling on the control. Sidebar artwork is grayscale when the destination is unavailable or coming soon. An unavailable destination keeps its existing status and navigation behavior, and a coming-soon destination stays disabled.
- **Accessibility and extension.** Treat artwork and its fallback as decorative when the destination already has a label or an explicit accessible name. Preserve the artwork slot on fallback, the row dimensions, and touch targets. Reuse the shared renderer and registry for new identities, and keep utilities and interface affordances in Lucide. Review optical weight at actual size on both themes, including the existing More Menu, before changing an approved compact SVG.

### NHFapp Visual Identity System v1.4 — Workspace Header Identity

- **Title first.** Set the existing page title and supporting copy beside the approved primary artwork on the neutral workspace surface. Keep actions in the workspace's existing responsive action area. Leave space for Thai copy to wrap and controls to stay reachable.
- **Placement and size.** Pass `asset` to `SectionHeader` for core Dashboard modules. Use a 48px slot below the desktop breakpoint and 64px on desktop. Custom Dashboard headers use `WorkspaceHeading` with a 32px slot on narrow screens and 48px from `sm`. LINE LIFF content headers use 32px. Artwork uses `BrandAsset` and the existing registry. A decorative image has an empty alt value, and its functional-icon fallback occupies the same slot.
- **Header ownership.** The destination or module entry owns the identity. The IT workspace displays one identity across its tabs. Embedded lists, forms, dialogs, details, reports, and other task-specific content retain their contextual headings and functional icons.
- **LINE LIFF.** The sticky header owns the NHFapp master logo and section label. Stock, Leave, Routine, and IT use the module artwork in their entry content. Stock introduces the title “บริการเบิกวัสดุ”; the Leave page of the employee introduces the remaining days with their year, such as “วันลาคงเหลือ ปี 2570”, and the Leave approvals tab uses “คำขอที่รอคุณพิจารณา”. IT creation and ticket details keep their task-specific titles. Unavailable or access-denied screens keep their status icons and recovery controls.
- **Semantics and loading.** Keep the textual heading as the accessible name. Dashboard route focus targets use `data-page-heading` and `tabIndex={-1}` on the heading itself. Align existing skeletons with the responsive artwork slot where the skeleton already depicts a page header. Artwork and fallback stay separate from the heading and its actions, including when the service is unavailable.

### NHFapp Visual Identity System v1.5 — LINE Rich Menu Identity

- **Artwork ownership.** Use the approved primary Stock, Leave, Routine, and IT SVGs from `public/assets/modules/`. The unified PNG at `assets/line/nhf-rich-menu.png` is a generated distribution asset. Artwork changes belong in the canonical SVGs and need review on their existing surfaces before regenerating the Rich Menu.
- **Composition.** Keep four equal horizontal action areas in the order Stock, Leave, Routine, IT. The background is a blue-to-indigo brand gradient with a white NHFapp title in a decorative band at the top. Each area holds one rounded, near-white surface with a soft shadow, and centers the module artwork above one Thai service label in bundled Noto Sans Thai Bold. The band belongs to the action area below it. Keep labels on one line at a consistent size, with enough space for Thai marks and room at both edges.
- **Output and runtime.** `npm run line:richmenu:asset` uses Sharp to read the SVGs and the bundled font from disk. Next.js static imports remain owned by the web asset registry. The output is an opaque 2500 × 843 PNG, at most 1,000,000 bytes, with four 625 × 843 tiles. `lib/line/rich-menu.ts` owns LINE actions, geometry, and LIFF destinations.
- **Review.** Inspect the actual generated PNG at full resolution and at 430, 390, 360, and 320px. Verify the artwork and Thai text against the action-area diagnostic. Preserve the single-label layout when approved artwork evolves. Changes to available destinations or action areas require a separate navigation decision.

### NHFapp Visual Identity System v1.6 — Approved Design and Resilience

- **Approved baseline.** Preserve the reviewed cards, navigation, workspace headers, LINE LIFF surfaces, master logo, palettes, and unified LINE Rich Menu artwork. The deferred v1.1 desktop redesign was cancelled. A future visual change requires explicit product approval and comparison with the rendered baseline.
- **Artwork failure.** Keep the original responsive artwork slot and accessible name. A compact fallback fills 80% of the slot. A primary fallback uses half the slot with a minimum of 20px when space allows, capped at 80% of the slot. These sizes apply only after an image error.
- **Mobile labels.** Use short Thai labels only in the Dashboard mobile tab projection. Keep the full destination name available to assistive technology and include the visible wording in that name. Check crowded and restricted projections down to 320px.
- **Workspace stability.** Measure real loading and ready components at the same viewport. Match placeholder artwork slots and known action rows to the ready header while allowing Thai copy to wrap and actions to vary with permissions.
- **Canonical assets.** Keep all eleven identities and twenty-two SVGs in the shared registry. Use `npm run line:richmenu:verify` to verify the committed PNG and its source fingerprint offline. When approved inputs change, run `npm run line:richmenu:asset`, review the mobile previews, verify again, and commit the PNG and manifest together if they changed. Component fixtures and offline images supplement the authorized application, physical-device, LINE and screen-reader checks.

## Product Language

Employee screens describe the task. Only the permission administration and audit screens describe the system behind it.

- **Name the service or the task.** Do not show a capability, scope, role, session, or payload name to an employee. The word `ADMIN` in the employee import example is a department code.
- **Say what the person can do next.** Give a different message when a service is turned off, when the account cannot use it, when loading fails, and when the person must sign in again. A `401` asks the person to sign in again; it is not a permission refusal.
- **Use a general message for a `5xx`.** Never show the server's text. Keep the server's message for validation and workflow errors, because it tells the person what to correct.
- **IT words depend on the reader.** The person who asks for help sees “คำขอ” with its reference number. The IT team sees “Ticket”.
- **New-employee access is not NHFapp access.** In a new-employee request, “สิทธิ์ที่ขอ” means access to other services, such as Shared Drive.
- **Keep technical details where someone uses them.** Session management shows the IP address, browser, and time so the owner can recognize a sign-in. Permission administration keeps capability codes and request IDs in a technical-details area so an operator can trace a problem.
- **Reminder recipients** have the same name in the option list and in the summary.

## Do's and Don'ts

### Do:

- **Do** follow the Product Language rules for every visible string.
- **Do** use Noto Sans Thai for all product UI and preserve natural Thai wrapping.
- **Do** keep page backgrounds, data surfaces, and ordinary containers in the cool neutral family.
- **Do** map blue to NHF/next action, module colors to their module, and semantic colors to outcomes.
- **Do** preserve `2.75rem` touch targets, visible keyboard focus, and safe-area padding on mobile.
- **Do** use borders and tonal layers before adding a shadow.
- **Do** keep desktop and LINE/LIFF surfaces visually related through the same semantic tokens.

### Don't:

- **Don't** turn an internal workflow screen into a marketing landing page or add unsupported claims.
- **Don't** use saturated module or status colors as generic decoration.
- **Don't** rely on color alone for status, errors, selection, or permission outcomes.
- **Don't** introduce a second font family, arbitrary radius scale, or unrelated component style.
- **Don't** compress Thai copy, hide important actions behind unpredictable patterns, or reduce mobile touch targets.
- **Don't** make every card look elevated; reserve rich fills and strong lift for purposeful module entry points.
