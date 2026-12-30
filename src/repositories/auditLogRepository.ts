import type { db } from "../db/database.ts";
import { auditLog } from "../db/schema/index.ts";

export type AuditAction =
    | "user.created"
    | "user.updated"
    | "user.disabled"
    | "user.enabled"
    | "user.password.reset"
    | "user.deleted"
    | "group.created"
    | "group.updated"
    | "group.deleted"
    | "group.permission.added"
    | "group.permission.removed"
    | "group.member.added"
    | "group.member.removed"
    | "api_role.scope.added"
    | "api_role.scope.removed"
    | "api_key.created"
    | "api_key.revoked";

export type AuditTargetType = "user" | "group" | "api_role" | "api_key";

export interface AuditContext {
    actorApiKeyId?: string | null;
    actorApiKeyName: string | null;
    actorUserId: string | null;
    requestId: string | null;
}

export interface AuditEntryInput {
    action: AuditAction;
    targetType: AuditTargetType;
    targetId: string;
    metadata?: Record<string, unknown>;
}

export type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function recordAuditLogs(
    client: DbOrTx,
    context: AuditContext,
    entries: readonly AuditEntryInput[],
): Promise<void> {
    if (entries.length === 0) return;
    await client.insert(auditLog).values(
        entries.map(entry => (
            {
                action: entry.action,
                targetType: entry.targetType,
                targetId: entry.targetId,
                metadata: entry.metadata ?? {},
                actorApiKeyId: context.actorApiKeyId ?? null,
                actorApiKeyName: context.actorApiKeyName ?? null,
                actorUserId: context.actorUserId ?? null,
                requestId: context.requestId ?? null,
            }),
        ),
    );
}

export async function recordAuditLog(
    client: DbOrTx,
    context: AuditContext,
    entry: AuditEntryInput,
): Promise<void> {
    await recordAuditLogs(client, context, [entry]);
}