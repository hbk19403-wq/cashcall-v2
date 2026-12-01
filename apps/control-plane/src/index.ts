/**
 * CashCall v2 — Isolated Internal Control Plane Service (apps/control-plane -> ops.cashcall.io)
 * Completely separated from customer apps/web (resolves AUD-002, AUD-010, AUD-038, AUD-048).
 * Houses: Split-Screen HITL OCR Exception Queue, Ring-Based Fleet Migrator & Consent-Verified Support Guard.
 */

import {
  validateSupportGrantAccess,
  type SupportAccessGrant
} from "@cashcall/security-vault";
import {
  runRingBasedFleetMigration,
  type FleetMigrationOutcome,
  type FleetTenantTarget
} from "@cashcall/integrations";

export interface HitlReviewTask {
  readonly id: string;
  readonly tenantId: string;
  readonly tenantInvoiceId: string;
  readonly failureReasons: readonly string[];
  readonly ocrConfidenceBps: number;
  status: "OPEN" | "CLAIMED" | "RESOLVED" | "ESCALATED_TO_TENANT";
  assignedReviewerId?: string;
}

export class ControlPlaneOpsService {
  private readonly hitlQueue = new Map<string, HitlReviewTask>();

  enqueueHitlTask(task: HitlReviewTask): void {
    this.hitlQueue.set(task.id, task);
  }

  claimHitlTask(taskId: string, reviewerUserId: string): HitlReviewTask {
    const task = this.hitlQueue.get(taskId);
    if (!task) throw new Error(`HITL_TASK_NOT_FOUND: ${taskId}`);
    task.status = "CLAIMED";
    task.assignedReviewerId = reviewerUserId;
    return task;
  }

  resolveHitlTask(taskId: string, mathVerifiedAfterFix: boolean): HitlReviewTask {
    const task = this.hitlQueue.get(taskId);
    if (!task) throw new Error(`HITL_TASK_NOT_FOUND: ${taskId}`);
    if (!mathVerifiedAfterFix) {
      throw new Error("HITL_MATH_GATE_REQUIRED: Cannot resolve invoice while deterministic math fails");
    }
    task.status = "RESOLVED";
    return task;
  }

  assertConsentedSupportImpersonation(
    grant: SupportAccessGrant | undefined,
    tenantId: string
  ): void {
    validateSupportGrantAccess(grant, tenantId);
  }

  triggerFleetSchemaRollout(
    fleet: readonly FleetTenantTarget[],
    targetSchemaVersion: number
  ): FleetMigrationOutcome {
    return runRingBasedFleetMigration(fleet, targetSchemaVersion);
  }
}
