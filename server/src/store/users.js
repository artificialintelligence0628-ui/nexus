import { query } from "../db.js";

export async function createUser({ merchantId, email, passwordHash, fullName, role = "owner" }) {
  const { rows } = await query(
    `INSERT INTO users (merchant_id, email, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [merchantId, email.toLowerCase(), passwordHash, fullName, role]
  );
  return rows[0];
}

export async function getUserByEmail(email) {
  const { rows } = await query(`SELECT * FROM users WHERE email = $1`, [email.toLowerCase()]);
  return rows[0] || null;
}

export async function getUserById(id) {
  const { rows } = await query(`SELECT * FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

export async function updatePasswordHash(userId, passwordHash) {
  const { rows } = await query(
    `UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id, email`,
    [userId, passwordHash]
  );
  return rows[0];
}

export async function markEmailVerified(userId) {
  const { rows } = await query(
    `UPDATE users SET email_verified_at = now() WHERE id = $1 RETURNING id, email, email_verified_at`,
    [userId]
  );
  return rows[0];
}
