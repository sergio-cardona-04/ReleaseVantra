import { z } from 'zod';
import { changed, pageShape } from '../business/validation.js';

const settings = {
  requiredApprovals: z.number().int().min(0).max(2147483647),
  preventSelfApproval: z.literal(true),
  requireOperator: z.boolean(),
  riskThreshold: z.number().int().min(0).max(100).nullable(),
  blockHighRisk: z.boolean(),
};
export const createPolicySchema = z.strictObject({
  environmentId: z.uuid().toLowerCase(),
  ...settings,
  preventSelfApproval: settings.preventSelfApproval.default(true),
  requireOperator: settings.requireOperator.default(true),
  riskThreshold: settings.riskThreshold.default(null),
  blockHighRisk: settings.blockHighRisk.default(false),
  isActive: z.boolean().default(true),
});
export const editPolicySchema = changed({
  requiredApprovals: settings.requiredApprovals.optional(),
  preventSelfApproval: settings.preventSelfApproval.optional(),
  requireOperator: settings.requireOperator.optional(),
  riskThreshold: settings.riskThreshold.optional(),
  blockHighRisk: settings.blockHighRisk.optional(),
});
export const listPoliciesSchema = z.strictObject({
  ...pageShape,
  environmentId: z.uuid().toLowerCase().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((s) => s === 'true')
    .optional(),
});

export const policySnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  policyId: z.uuid(),
  policyUpdatedAt: z.iso.datetime(),
  ...settings,
  workflowPermissionId: z.uuid(),
  verificationStatus: z.literal('VERIFIED'),
});
export type PolicySnapshot = z.infer<typeof policySnapshotSchema>;
