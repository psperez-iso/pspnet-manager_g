import type {
  DiagnosticCheckItem,
  DiagnosticSession,
} from '../../domain/models/entities';
import { appActionUndoService } from '../appActionUndoService';
import { db, type PSPnetDatabase } from '../db';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';

export interface CreateDiagnosticSessionInput {
  installationId: string;
  deviceId?: string;
  symptom: string;
  checks: Array<{
    title: string;
    rationale: string;
    status?: 'pending' | 'ok' | 'failed' | 'not_applicable';
    notes?: string;
  }>;
}

export class DiagnosticSessionRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listAll(): Promise<DiagnosticSession[]> {
    const list = await this.database.diagnosticSessions.toArray();
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listByInstallation(
    installationId: string
  ): Promise<DiagnosticSession[]> {
    const list = await this.database.diagnosticSessions
      .where('installationId')
      .equals(installationId)
      .toArray();
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getById(id: string): Promise<DiagnosticSession | undefined> {
    return this.database.diagnosticSessions.get(id);
  }

  async create(input: CreateDiagnosticSessionInput): Promise<DiagnosticSession> {
    this.database.assertWritable();
    const cleanSymptom = sanitizeText(input.symptom);
    if (!cleanSymptom) {
      throw new Error('Describe el síntoma o escenario a diagnosticar.');
    }
    if (!input.installationId) {
      throw new Error('Selecciona la instalación sobre la que iniciar el diagnóstico.');
    }

    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        `Nueva sesión de diagnóstico: «${cleanSymptom.slice(0, 48)}»`
      );
    }

    const now = nowIso();
    const session: DiagnosticSession = {
      id: generateId(),
      installationId: input.installationId,
      deviceId: input.deviceId || undefined,
      symptom: cleanSymptom,
      sessionStatus: 'open',
      resolutionSummary: '',
      checks: input.checks.map((chk, idx) => ({
        id: generateId(),
        order: idx + 1,
        title: sanitizeText(chk.title),
        rationale: sanitizeText(chk.rationale),
        status: chk.status ?? 'pending',
        notes: sanitizeMultilineText(chk.notes ?? ''),
      })),
      createdAt: now,
      updatedAt: now,
    };

    await this.database.transaction(
      'rw',
      [this.database.diagnosticSessions, this.database.changeLogs],
      async () => {
        await this.database.diagnosticSessions.add(session);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: session.installationId,
          operation: 'create',
          entityType: 'diagnosticSession',
          entityId: session.id,
          summary: `Sesión de diagnóstico guiado iniciada: «${session.symptom}» (${session.checks.length} comprobaciones).`,
        });
      }
    );

    return session;
  }

  async updateCheckStatus(params: {
    sessionId: string;
    checkId: string;
    status: DiagnosticCheckItem['status'];
    notes?: string;
  }): Promise<DiagnosticSession> {
    this.database.assertWritable();
    const existing = await this.database.diagnosticSessions.get(
      params.sessionId
    );
    if (!existing) {
      throw new Error('Sesión de diagnóstico no encontrada.');
    }

    const now = nowIso();
    const nextChecks = existing.checks.map((chk) =>
      chk.id === params.checkId
        ? {
            ...chk,
            status: params.status,
            notes:
              params.notes !== undefined
                ? sanitizeMultilineText(params.notes)
                : chk.notes,
          }
        : chk
    );

    const updated: DiagnosticSession = {
      ...existing,
      checks: nextChecks,
      updatedAt: now,
    };

    await this.database.diagnosticSessions.put(updated);
    return updated;
  }

  async updateSessionResolution(params: {
    sessionId: string;
    sessionStatus: 'open' | 'resolved';
    resolutionSummary?: string;
  }): Promise<DiagnosticSession> {
    this.database.assertWritable();
    const existing = await this.database.diagnosticSessions.get(
      params.sessionId
    );
    if (!existing) {
      throw new Error('Sesión de diagnóstico no encontrada.');
    }

    const now = nowIso();
    const updated: DiagnosticSession = {
      ...existing,
      sessionStatus: params.sessionStatus,
      resolutionSummary:
        params.resolutionSummary !== undefined
          ? sanitizeMultilineText(params.resolutionSummary)
          : existing.resolutionSummary,
      updatedAt: now,
    };

    await this.database.transaction(
      'rw',
      [this.database.diagnosticSessions, this.database.changeLogs],
      async () => {
        await this.database.diagnosticSessions.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'update',
          entityType: 'diagnosticSession',
          entityId: existing.id,
          summary:
            params.sessionStatus === 'resolved'
              ? `Diagnóstico marcado como resuelto: «${existing.symptom}».`
              : `Diagnóstico reabierto: «${existing.symptom}».`,
        });
      }
    );

    return updated;
  }

  async delete(sessionId: string): Promise<void> {
    this.database.assertWritable();
    const existing = await this.database.diagnosticSessions.get(sessionId);
    if (!existing) return;

    await this.database.transaction(
      'rw',
      [this.database.diagnosticSessions, this.database.changeLogs],
      async () => {
        await this.database.diagnosticSessions.delete(sessionId);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'diagnosticSession',
          entityId: sessionId,
          summary: `Sesión de diagnóstico eliminada: «${existing.symptom}».`,
        });
      }
    );
  }
}

export const diagnosticSessionRepository = new DiagnosticSessionRepository();
