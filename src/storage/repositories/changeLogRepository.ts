import type { ChangeEntityType, ChangeLogEntry } from '../../domain/models/entities';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeText } from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';

export interface RecordChangeParams {
  operation: ChangeLogEntry['operation'];
  entityType: ChangeEntityType;
  entityId: string;
  summary: string;
  installationId?: string;
}

export class ChangeLogRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async record(params: RecordChangeParams): Promise<ChangeLogEntry> {
    this.database.assertWritable();
    const entry: ChangeLogEntry = {
      id: generateId(),
      timestamp: nowIso(),
      installationId: params.installationId,
      operation: params.operation,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: sanitizeText(params.summary),
    };
    await this.database.changeLogs.add(entry);
    return entry;
  }

  async listRecent(limit = 25): Promise<ChangeLogEntry[]> {
    return this.database.changeLogs
      .orderBy('timestamp')
      .reverse()
      .limit(limit)
      .toArray();
  }

  async count(): Promise<number> {
    return this.database.changeLogs.count();
  }
}

export const changeLogRepository = new ChangeLogRepository(db);
