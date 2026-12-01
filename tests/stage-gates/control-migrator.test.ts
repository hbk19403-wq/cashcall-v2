import { describe, expect, it } from "vitest";
import { applyControlPlaneMigration, type ControlSqlQueryable } from "@cashcall/control-db";

describe("Control Plane Migration Runner Parity (15 Tables)", () => {
  it("executes 0001_control_plane_init.sql inside BEGIN/COMMIT ensuring all 15 tables", async () => {
    const calls: string[] = [];
    const client: ControlSqlQueryable = {
      async query(sql) {
        calls.push(sql);
        return { rows: [] };
      }
    };
    const res = await applyControlPlaneMigration(client);
    expect(res.tablesEnsured).toBe(15);
    expect(calls[0]).toBe("BEGIN");
    expect(calls[2]).toBe("COMMIT");
  });
});
