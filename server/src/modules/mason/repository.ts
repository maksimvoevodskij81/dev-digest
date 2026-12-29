import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export class MasonRepository {
  constructor(private db: Db) {}

  /** Setting `mason_writes_enabled`; off when missing. */
  writesEnabled(workspaceId: string): Promise<boolean> {
    return this.isOn(workspaceId, 'mason_writes_enabled');
  }

  /** Setting `translate_enabled`; off when missing. */
  translateEnabled(workspaceId: string): Promise<boolean> {
    return this.isOn(workspaceId, 'translate_enabled');
  }

  private async isOn(workspaceId: string, key: 'mason_writes_enabled' | 'translate_enabled'): Promise<boolean> {
    const [row] = await this.db
      .select({ value: t.settings.value })
      .from(t.settings)
      .where(and(eq(t.settings.workspaceId, workspaceId), eq(t.settings.key, key)))
      .limit(1);
    return row?.value === true;
  }
}
