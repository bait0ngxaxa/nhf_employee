import { createConnection, type RowDataPacket } from "mysql2/promise";
import { afterAll, expect } from "vitest";

interface AccountCounts extends RowDataPacket {
    readonly users: number;
    readonly employees: number;
    readonly departments: number;
}

// Accounts left behind change what later files count, so the file that leaks them must be the one that fails.
afterAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is required to check for leftover accounts");
    const connection = await createConnection(url);
    try {
        const [rows] = await connection.query<AccountCounts[]>(
            `SELECT (SELECT COUNT(*) FROM users) AS users,
                    (SELECT COUNT(*) FROM employees) AS employees,
                    (SELECT COUNT(*) FROM departments) AS departments`,
        );
        expect(rows[0], "This test file left accounts behind")
            .toEqual({ users: 0, employees: 0, departments: 0 });
    } finally {
        await connection.end();
    }
});
