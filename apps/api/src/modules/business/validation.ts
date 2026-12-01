import { z } from 'zod';
export const idSchema = z.uuid();
export const emptySchema = z.strictObject({});
export const pageShape = {
  page: z.coerce.number().int().min(1).max(1001).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const pageSchema = z.strictObject(pageShape);
export type Page = z.infer<typeof pageSchema>;
export const pageArgs = (page: Page) => ({ skip: (page.page - 1) * page.limit, take: page.limit });
export const pageResult = <T>(items: T[], total: number, page: Page) => ({
  items,
  total,
  page: page.page,
  limit: page.limit,
});
export const text = (minimum: number, maximum: number) =>
  z
    .string()
    .trim()
    .min(minimum)
    .max(maximum)
    .refine(
      (value) =>
        !/\p{Cc}/u.test(value.replaceAll('\n', '').replaceAll('\r', '').replaceAll('\t', '')),
      'Caracteres de control no permitidos.',
    );
export const nullableText = (maximum: number) => text(1, maximum).nullable().optional();
export const changed = <T extends z.ZodRawShape>(shape: T) =>
  z
    .strictObject(shape)
    .refine((value) => Object.keys(value).length > 0, 'Indica al menos un campo.');
