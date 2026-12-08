/** The filter matches more requests than one report may read (never truncated). */
export class LeaveReportRowLimitError extends Error {
    readonly statusCode = 400;

    constructor(
        readonly recordCount: number,
        readonly maxRows: number,
    ) {
        super(
            `ข้อมูลการลาตามตัวกรองนี้มี ${recordCount} รายการ เกินกว่าที่รายงานรองรับ (${maxRows} รายการ) กรุณาเลือกช่วงเดือน ประเภทการลา หรือแผนกให้แคบลง`,
        );
        this.name = "LeaveReportRowLimitError";
    }
}

/** The drill-down employee is outside the actor's report view. */
export class LeaveReportEmployeeNotFoundError extends Error {
    readonly statusCode = 404;

    constructor() {
        super("ไม่พบพนักงานในขอบเขตรายงานนี้");
        this.name = "LeaveReportEmployeeNotFoundError";
    }
}
