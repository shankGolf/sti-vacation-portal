import type { Db } from "../db";

export async function audit(
  db: Db,
  input: {
    actorId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: unknown;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [input.actorId ?? null, input.action, input.entityType, input.entityId ?? null, JSON.stringify(input.details ?? {})],
  );
}
