import { expect, it } from "vitest";

import * as refreshPage from "@/app/auth/refresh/page";

it("renders the session refresh page dynamically on every request", () => {
    expect(refreshPage).toHaveProperty("dynamic", "force-dynamic");
});
