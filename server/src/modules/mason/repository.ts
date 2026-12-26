import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export class MasonRepository {
  constructor(private db: Db) {}

  /** Setting `mason_writes_enabled`; off when missing. */
  async writesEnabled(workspaceId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ value: t.settings.value })
      .from(t.settings)
      .where(and(eq(t.settings.workspaceId, workspaceId), eq(t.settings.key, 'mason_writes_enabled')))
      .limit(1);
    return row?.value === true;
  }
}
