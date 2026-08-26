import { query } from "../db.js";

export async function recordAudit({ merchantId, actorUserId, action, entityType, entityId, detail }) {
  await query(
    `INSERT INTO audit_log (merchant_id, actor_user_id, action, entity_type, entity_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [merchantId || null, actorUserId || null, action, entityType, entityId || null, detail || {}]
  );
}
