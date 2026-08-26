import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.warn("[db] DATABASE_URL is not set — queries will fail.");
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost")
    ? false
    : { rejectUnauthorized: false },
});

// The pg Pool emits 'error' on an IDLE client that hits an unexpected
// problem (e.g. the connection was dropped by the server, a network blip).
// Without a listener here, that 'error' event becomes an uncaught exception
// and — with the process-level crash handlers in index.js — takes the
// entire server down over what should just be a logged, recoverable event.
// The pool itself handles reconnecting new clients; we only need to not
// crash on this.
pool.on("error", (err) => {
  console.error("[db] Unexpected error on idle client (pool recovers automatically):", err.message);
});

// Thin query helper — every store module goes through this so we have one
// place to add logging/metrics later.
export async function query(text, params) {
  const start = Date.now();
  const res = await pool.query(text, params);
  if (process.env.NODE_ENV !== "production") {
    console.log("[db]", text.replace(/\s+/g, " ").trim().slice(0, 120), `${Date.now() - start}ms`);
  }
  return res;
}

// Run a set of queries inside a single transaction. Pass an async fn that
// receives a client and uses client.query(...).
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
