import type { AuthenticatedRequest } from '../identity/rbac.js';
import { HttpError } from '../identity/errors.js';
import { BusinessTransactions, conflict, event } from '../business/context.js';
import {
  requestOf,
  snapshotOf,
  requireRiskEvidence,
} from '../deployment-requests/request-context.js';

export class ApprovalsService {
  constructor(private readonly transactions: BusinessTransactions) {}
  decide(
    identity: AuthenticatedRequest,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment: string | null = null,
  ) {
    return this.transactions.run(identity, 'approval.decide', true, async (context) => {
      const { tx, actor } = context;
      const request = await requestOf(context, id, true);
      if (request.requested_by_membership_id === actor.id)
        throw new HttpError(403, 'SELF_APPROVAL', 'No puedes decidir tu propia solicitud.');
      const existing = await tx.approvals.findFirst({
        where: { deployment_request_id: id, approver_membership_id: actor.id },
      });
      if (existing) {
        if (existing.decision !== decision || existing.comment !== comment)
          conflict('La decisión existente no se puede reemplazar.');
        return { approval: existing, request };
      }
      if (request.status !== 'PENDING_APPROVAL')
        conflict('La solicitud ya tiene un resultado terminal.');
      const snapshot = snapshotOf(request);
      if (decision === 'REJECTED' && (!comment || comment.trim().length < 10))
        conflict('El rechazo requiere un comentario suficiente.');
      const count = await tx.approvals.count({
        where: { deployment_request_id: id, decision: 'APPROVED' },
      });
      const final =
        decision === 'REJECTED'
          ? 'REJECTED'
          : count + 1 >= snapshot.requiredApprovals
            ? 'APPROVED'
            : null;
      if (final === 'APPROVED') await requireRiskEvidence(context, request, snapshot);
      const approval = await tx.approvals.create({
        data: {
          organization_id: context.organizationId,
          deployment_request_id: id,
          approver_membership_id: actor.id,
          decision,
          comment,
          decided_at: new Date(),
        },
      });
      await event(
        context,
        'approval',
        approval.id,
        decision === 'APPROVED' ? 'approve' : 'reject',
        { requestId: id, decision, commentProvided: comment !== null },
      );
      if (!final) return { approval, request };
      const updated = await tx.deployment_requests.update({
        where: { id },
        data: { status: final, decided_at: new Date() },
      });
      await event(context, 'deployment_request', id, final === 'APPROVED' ? 'approve' : 'reject', {
        previousStatus: request.status,
        status: final,
        approvalId: approval.id,
      });
      return { approval, request: updated };
    });
  }
}
