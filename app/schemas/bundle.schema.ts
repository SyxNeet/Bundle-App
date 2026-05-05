import { z } from "zod";

const variantSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    price: z.string(),
    sku: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
  })
  .passthrough();

export const bundleProductSchema = z.object({
  shopifyProductId: z.string().min(1),
  shopifyVariantId: z.string().min(1),
  title: z.string().min(1),
  sku: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  price: z.number().min(0),
  imageUrl: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  variants: z.array(variantSchema).default([]),
});

export const bundleFormSchema = z
  .object({
    title: z
      .string({ error: "Bundle name is required" })
      .min(1, "Bundle name is required")
      .trim(),
    sku: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    internalRef: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    tags: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    description: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    products: z.array(bundleProductSchema).min(1, "Add at least one product"),
    discountType: z.enum(["percentage", "fixed", "setPrice"]),
    discountValue: z
      .number({ error: "Discount value is required" })
      .positive("Discount value must be greater than 0"),
    status: z.boolean().default(false),
    startDate: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    endDate: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
  })
  .refine(
    (data) => data.discountType !== "percentage" || data.discountValue <= 100,
    {
      message: "Percentage cannot exceed 100%",
      path: ["discountValue"],
    },
  )
  .refine(
    (data) =>
      !data.endDate ||
      !data.startDate ||
      new Date(data.endDate) >= new Date(data.startDate),
    {
      message: "End date must be after start date",
      path: ["endDate"],
    },
  );

export type BundleFormData = z.infer<typeof bundleFormSchema>;
export type SelectedProduct = z.infer<typeof bundleProductSchema>;

export interface BundleInfo {
  discountType: "percentage" | "fixed" | "setPrice";
  discountValue: string;
  status: boolean;
  startDate: string;
  endDate: string;
}

export type ActionSuccess = { success: true; bundleId?: string };
export type ActionError = { errors: Record<string, string> };
export type ActionResponse = ActionSuccess | ActionError;

export function isActionError(data: unknown): data is ActionError {
  return !!data && typeof data === "object" && "errors" in data;
}

export function flattenZodErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}
