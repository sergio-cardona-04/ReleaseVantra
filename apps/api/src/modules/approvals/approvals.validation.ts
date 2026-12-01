import { z } from 'zod';
import { text } from '../business/validation.js';
export const approveSchema = z.strictObject({ comment: text(1, 2000).optional() });
export const rejectSchema = z.strictObject({ comment: text(10, 2000) });
