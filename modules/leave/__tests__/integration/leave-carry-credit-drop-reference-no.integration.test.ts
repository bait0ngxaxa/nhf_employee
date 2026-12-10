import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";

/**
 * Migration 20261210090000_leave_carry_credit_drop_reference_no (ADR 0004
 * amendment 2026-12-10). The runner applies every migration to an empty
 * database, which covers the empty-database path; the second test replays the
 * same migration statements against copies of the pre-migration tables that
 * already hold rows, so the data-preserving rewrite of `reason` is verified.
 */
const MIGRATION_PATH = "prisma/migrations/20261210090000_leave_carry_credit_drop_reference_no/migration.sql";
const CREDITS_COPY = "lcc_drop_ref_test_credits";
const REVISIONS_COPY = "lcc_drop_ref_test_revisions";

function assertDedicatedDatabase(): void {
    const url = new URL(process.env.DATABASE_URL ?? "");
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(databaseName)) {
        throw new Error("Refusing to run: DATABASE_URL is not a dedicated integration database");
    }
}

/** The fixed migration text split into statements, renamed to the copies. */
function migrationStatementsForCopies(): string[] {
    const migration = readFileSync(resolve(process.cwd(), MIGRATION_PATH), "utf8");
    return migration
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .split(";")
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0)
        .map((statement) => statement
            .replaceAll("leave_carry_credit_revisions", REVISIONS_COPY)
            .replaceAll("leave_carry_credits", CREDITS_COPY));
}

async function dropCopies(): Promise<void> {
    // Fixed identifiers only; no external input.
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${REVISIONS_COPY}\``);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${CREDITS_COPY}\``);
}

async function columnNames(table: string): Promise<string[]> {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
        SELECT COLUMN_NAME AS name
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
        ORDER BY ORDINAL_POSITION`;
    return rows.map(({ name }) => name);
}

async function checkClause(constraintName: string): Promise<string | null> {
    const rows = await prisma.$queryRaw<{ clause: string }[]>`
        SELECT CHECK_CLAUSE AS clause
        FROM information_schema.CHECK_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${constraintName}`;
    return rows[0]?.clause ?? null;
}

describe.sequential("leave carry credit reference number removal migration (MySQL)", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
        await dropCopies();
    });

    afterAll(async () => {
        await dropCopies();
        await prisma.$disconnect();
    });

    it("leaves the migrated schema without the column and with the reduced CHECK", async () => {
        expect(await columnNames("leave_carry_credits")).not.toContain("referenceNo");
        expect(await columnNames("leave_carry_credit_revisions")).not.toContain("referenceNo");
        const clause = await checkClause("leave_carry_credits_values_valid");
        expect(clause).not.toBeNull();
        expect(clause).toContain("halfDays");
        expect(clause).toContain("PERSONAL");
        expect(clause).not.toContain("referenceNo");
    });

    it("preserves existing reference numbers in reason before dropping the columns", async () => {
        // Copies of the pre-migration shape (migrations 20261207090000 and 20261208090000).
        await prisma.$executeRawUnsafe(`
            CREATE TABLE \`${CREDITS_COPY}\` (
                \`id\` VARCHAR(191) NOT NULL,
                \`halfDays\` INTEGER NOT NULL,
                \`leaveType\` ENUM('SICK', 'PERSONAL', 'VACATION') NOT NULL,
                \`reason\` TEXT NOT NULL,
                \`referenceNo\` VARCHAR(100) NOT NULL,
                PRIMARY KEY (\`id\`),
                CONSTRAINT \`${CREDITS_COPY}_values_valid\`
                    CHECK (\`halfDays\` > 0 AND \`leaveType\` IN ('PERSONAL', 'VACATION') AND CHAR_LENGTH(TRIM(\`referenceNo\`)) > 0)
            ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await prisma.$executeRawUnsafe(`
            CREATE TABLE \`${REVISIONS_COPY}\` (
                \`id\` VARCHAR(191) NOT NULL,
                \`halfDays\` INTEGER NOT NULL,
                \`referenceNo\` VARCHAR(100) NOT NULL,
                \`reason\` TEXT NOT NULL,
                PRIMARY KEY (\`id\`)
            ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await prisma.$executeRawUnsafe(`
            INSERT INTO \`${CREDITS_COPY}\` (\`id\`, \`halfDays\`, \`leaveType\`, \`reason\`, \`referenceNo\`)
            VALUES ('c1', 10, 'VACATION', 'ตรวจสอบจากสมุดลาเดิมแล้ว', '  HR-2026-001 ')`);
        await prisma.$executeRawUnsafe(`
            INSERT INTO \`${REVISIONS_COPY}\` (\`id\`, \`halfDays\`, \`referenceNo\`, \`reason\`)
            VALUES ('r1', 10, 'HR-2026-001', 'ตรวจสอบจากสมุดลาเดิมแล้ว'),
                   ('r2', 8, '   ', 'ไม่มีเลขที่เอกสาร')`);

        for (const statement of migrationStatementsForCopies()) {
            // Fixed migration text with fixed copy-table names; no external input.
            await prisma.$executeRawUnsafe(statement);
        }

        expect(await columnNames(CREDITS_COPY)).toEqual(["id", "halfDays", "leaveType", "reason"]);
        expect(await columnNames(REVISIONS_COPY)).toEqual(["id", "halfDays", "reason"]);
        expect(await checkClause(`${CREDITS_COPY}_values_valid`)).not.toContain("referenceNo");

        const credits = await prisma.$queryRawUnsafe<{ id: string; reason: string }[]>(
            `SELECT \`id\`, \`reason\` FROM \`${CREDITS_COPY}\` ORDER BY \`id\``,
        );
        const revisions = await prisma.$queryRawUnsafe<{ id: string; reason: string }[]>(
            `SELECT \`id\`, \`reason\` FROM \`${REVISIONS_COPY}\` ORDER BY \`id\``,
        );
        expect(credits).toEqual([
            { id: "c1", reason: "ตรวจสอบจากสมุดลาเดิมแล้ว\n(เลขที่อ้างอิงเดิม: HR-2026-001)" },
        ]);
        expect(revisions).toEqual([
            { id: "r1", reason: "ตรวจสอบจากสมุดลาเดิมแล้ว\n(เลขที่อ้างอิงเดิม: HR-2026-001)" },
            { id: "r2", reason: "ไม่มีเลขที่เอกสาร" },
        ]);

        // The re-added constraint still enforces the remaining invariants.
        await expect(prisma.$executeRawUnsafe(
            `INSERT INTO \`${CREDITS_COPY}\` (\`id\`, \`halfDays\`, \`leaveType\`, \`reason\`) VALUES ('c2', 0, 'VACATION', 'ศูนย์วัน')`,
        )).rejects.toThrow();
        await expect(prisma.$executeRawUnsafe(
            `INSERT INTO \`${CREDITS_COPY}\` (\`id\`, \`halfDays\`, \`leaveType\`, \`reason\`) VALUES ('c3', 2, 'SICK', 'ลาป่วย')`,
        )).rejects.toThrow();
    });
});
