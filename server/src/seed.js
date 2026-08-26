import "./loadEnv.js"; // must run before ./db.js reads process.env
import bcrypt from "bcryptjs";
import { pool, query } from "./db.js";

async function seed() {
  const email = process.env.SEED_ADMIN_EMAIL || "admin@nexus.dev";
  const password = process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!";

  const { rows: existing } = await query("SELECT id FROM users WHERE email = $1", [email.toLowerCase()]);
  if (existing.length) {
    console.log(`[seed] Admin user ${email} already exists — skipping.`);
    await pool.end();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await query(
    `INSERT INTO users (merchant_id, email, password_hash, full_name, role)
     VALUES (NULL, $1, $2, 'Platform Admin', 'super_admin')`,
    [email.toLowerCase(), passwordHash]
  );

  console.log(`[seed] Created super_admin user:`);
  console.log(`  email:    ${email}`);
  console.log(`  password: ${password}`);
  console.log(`  (set SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD env vars to customize, and change this password after first login)`);

  await pool.end();
}

seed().catch((err) => {
  console.error("[seed] failed:", err);
  process.exit(1);
});
