import { PrismaClient } from "@prisma/client";
import { holidayOptions, runHolidayCommand } from "../application/holiday-operations";

async function main(): Promise<number> {
    const options = holidayOptions(process.argv.slice(2));
    if (!options) {
        console.error("Usage: leave:holidays:sync [--year YYYY] [--dry-run] | leave:holidays:status [--year YYYY]");
        return 2;
    }
    // No Prisma query/error logging in cron output. Only emit safe operational categories.
    const db = new PrismaClient({ log: [] });
    try {
        return await runHolidayCommand(db, options, line => process.stdout.write(line + "\n"));
    } finally {
        await db.$disconnect();
    }
}

main().then(code => { process.exitCode = code; }).catch(() => {
    console.error("Holiday command failed (database or runtime)");
    process.exitCode = 1;
});
