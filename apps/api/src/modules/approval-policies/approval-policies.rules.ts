import { conflict } from '../business/context.js';

/** A6 cannot evaluate risk for a request that has not yet been committed. */
export function requireCoherentApprovalPolicy(policy: {
  required_approvals: number;
  risk_threshold: number | null;
  block_high_risk: boolean;
}) {
  if (policy.required_approvals === 0 && (policy.risk_threshold !== null || policy.block_high_risk))
    conflict('Las políticas con cero aprobaciones no pueden exigir evaluación de riesgo.');
}
