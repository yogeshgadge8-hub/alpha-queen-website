import { database, ensureSchema } from "@/db/mysql";
import type { RowDataPacket } from "mysql2/promise";

export async function getHomepageCover(): Promise<(number | null)[] | null> {
  await ensureSchema();
  const [rows] = await database().execute<(RowDataPacket & { image_ids: string })[]>(
    "SELECT image_ids FROM homepage_cover WHERE id = 1",
  );
  return rows[0] ? JSON.parse(rows[0].image_ids) : null;
}

export async function saveHomepageCover(slots: (number | null)[]) {
  await ensureSchema();
  await database().execute(
    "INSERT INTO homepage_cover (id, image_ids) VALUES (1, ?) ON DUPLICATE KEY UPDATE image_ids = ?",
    [JSON.stringify(slots), JSON.stringify(slots)],
  );
}
