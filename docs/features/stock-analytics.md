# Stock analytics dashboard and Excel reports

Stock Reports opens **ภาพรวม** when `stock.report.read / ALL / DASHBOARD`
is effective. This capability has no domain default;
ADMIN, inventory management and export authority do not imply analytics read.
Grant it in Authorization Administration. Export-only users retain
the Reports entry and the **รายงาน Excel** view. Read-only users cannot export.

## HTTP contracts

- `GET /api/stock/reports/analytics`: active workforce session, central read
  authorization and explicit effective `ALL` scope before any report query.
  Responses are private/no-store. Errors do not expose database details.
- `GET /api/stock/reports/export`: needs export authorization. The supported
  reports are annual `requests` and current `balances`. Both panels use `StockLegacyReports` and `useStockAdminReports`.

Analytics filters: `year` (Gregorian Bangkok calendar year, current by default),
`fromMonth=1`, `toMonth=12`, optional `categoryId`, exact `projectCode`,
`metric=frequency|quantity`, and optional `unit`. Quantity ranking requires a
unit. `itemId` and `page` add a material's variant usage detail, 50 rows per page.
Analytics filters do not change Excel reporting. Annual Excel has its own
year selection; the inventory balance report is a current snapshot.

## Metric definitions

| Metric | Definition |
| --- | --- |
| Issued requests | Distinct issued request IDs with at least one matching line in the period/category/project |
| Issued lines | Matching `StockRequestItem` rows, not unique materials or physical quantity |
| Material frequency | Distinct issued request IDs grouped by canonical `StockItem.id`; several variants in one request count once |
| Quantity ranking | Sum of persisted line quantity within one exactly matched unit only; all-unit request frequency stays unchanged |
| Category share | Matching issued lines per category divided by all matching issued lines; multi-category requests contribute to multiple categories |
| Pending requests | Current global `PENDING_ISSUE` request count, independent of historical filters |
| Inventory health | Current active variants belonging to active items, counted once per variant |

Historical reads include only `ISSUED` and actual `issuedAt`, never creation
time, pending, cancelled or legacy-rejected records. MySQL physical mappings
remain `APPROVED` and `reviewedAt`. Periods are half-open Bangkok boundaries
`[start, end)`, using the same year-boundary utility as annual Excel reports.
Category labels, names, SKUs, attributes and units come from persisted catalog
relations; the schema has no historical catalog-label/unit snapshot to reconstruct.
Historical usage includes subsequently deactivated materials/variants.

Frequency and quantity ranks sort descending, then by numeric material ID
ascending. Drill-down ties sort by variant ID. Quantity breakdowns use exact
unit strings (binary grouping/comparison in MySQL); incompatible units never
become one total. Top-five availability also stays separated by unit.

Available stock uses `getAvailableQuantity`:
physical minus aggregated pending reservations, clamped to zero. Missing
pending variant snapshots fail with the inventory invariant error.
No parent quantity is added to variant quantities. Classifications are exclusive:

- Out: available ≤ 0.
- Low: available > 0 and minimum > 0 and available ≤ minimum.
- Healthy: otherwise. A zero minimum disables the positive low band, not out-of-stock detection.

Analytics runs in one RepeatableRead transaction. Historical rows are aggregated
in MySQL; Top N is bounded at 10. Current inventory is scanned in 500-variant
keyset batches with database-grouped reservations and bounded memory. Only
the first 20 attention variants reach the client, ordered out-first then ID;
the total count is shown. Detail reads are bounded and avoid per-variant queries.
Refresh recomputes the report; there is no cache. Indexes and measured limits are in
[Query performance](../engineering/query-performance.md).

## Dashboard interactions

The Top 10 chart reads the canonical material ID from Recharts'
`BarRectangleItem.payload`; text controls offer the same drill-down by keyboard.
The selected reporting filters are retained and focus moves to the detail heading.
Recharts also spreads the datum fields onto the rectangle, but that is not part of
its declared event contract, so do not read the ID from there.

Low-stock actions use one provider operation and one `router.push` through the
Stock URL helper. The destination sets the Inventory tab and SKU search,
clears category, resets both item-page keys to 1, and preserves unrelated query
parameters. A pending debounced search draft cannot overwrite this destination.
Back/forward derive tab, search and category from the canonical URL.

## Export limits

The annual workbook has the sheets **สรุปการใช้วัสดุ** and **รายละเอียดที่ใช้คำนวณ**.
The balance workbook has the sheet **ยอดคงเหลือจริง**. Balance metadata counts
expanded active variants plus fallback rows; actual workbook rows are checked again
against the row limit in `lib/ssot/exports.ts`. Download rules are in
[XLSX exports](../architecture/xlsx-exports.md).

## Browser checks

`node scripts/check-stock-analytics.mjs` renders the real Reports components with
synthetic transport data. It does not replace a deployed end-to-end test. Without
Puppeteer, set `STOCK_BROWSER_DRIVER` to the file URL of an external
`puppeteer-core` entry and `CHART_BROWSER_PATH` to a Chrome or Edge executable.

After `npm run build`, `node modules/stock/__tests__/integration/stock-analytics.browser.mjs`
checks the real APIs. It needs the same variables and `TEST_DATABASE_URL`, and it
refuses a database without a `_test` or `_integration` suffix.
