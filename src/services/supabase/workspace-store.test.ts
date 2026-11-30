import assert from "node:assert/strict";
import test from "node:test";
import { SupabaseAdminRestClient } from "./admin-rest-client.ts";
import { SupabaseWorkspaceStore } from "./workspace-store.ts";
import type { SupabaseSnapshot } from "./workspace-store.ts";

const client = () => new SupabaseAdminRestClient({
  url: "http://localhost", secretKey: "fixture", schema: "gestion_trabajo",
});

test("envía el orden exacto al RPC y lee su resultado confirmado", async context => {
  const response = { version_id: "v", task_ids: ["b", "a"], revision: 5 };
  context.mock.method(globalThis, "fetch", async (url: URL, request?: RequestInit) => {
    if (request?.method === "POST") {
      assert.equal(url.pathname, "/rest/v1/rpc/reorder_version_tasks");
      assert.deepEqual(JSON.parse(String(request.body)), {
        p_project_id: "p", p_version_id: "v", p_expected_revision: 4, p_task_ids: ["b", "a"],
      });
      return Response.json(response);
    }
    assert.equal(url.pathname, "/rest/v1/version_task_orders");
    assert.equal(url.searchParams.get("version_id"), "eq.v");
    return Response.json([response]);
  });

  const store = new SupabaseWorkspaceStore(client());
  const stored = await store.reorderVersionTasks("p", "v", 4, ["b", "a"]);
  assert.deepEqual(stored, { versionId: "v", taskIds: ["b", "a"], revision: 5 });
  assert.deepEqual(await store.readVersionTaskOrder("v"), stored);
});

test("el portal puede cargar antes de la migración y los errores de permisos siguen siendo visibles", async context => {
  let code = "PGRST205";
  context.mock.method(globalThis, "fetch", async () => Response.json({ code }, { status: 404 }));
  const store = new SupabaseWorkspaceStore(client());
  context.mock.method(store, "snapshot", async (): Promise<SupabaseSnapshot> => ({
    rows: {} as SupabaseSnapshot["rows"],
    source: {
      users: [{ id: "admin", name: "Admin", email: "admin@example.invalid", initials: "A",
        role: "admin", active: true, assignedProjectIds: [] }],
      clients: [], projects: [], areas: [], projectMembers: [], initiatives: [],
      versions: [], tasks: [], subtasks: [], taskDependencies: [], scheduleBlocks: [], workPreferences: [],
    },
  }));
  assert.deepEqual((await store.load("admin")).versionTaskOrders, []);
  code = "42501";
  await assert.rejects(store.load("admin"), { responseCode: "42501" });
});
