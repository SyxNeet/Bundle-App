import type { ActionFunctionArgs } from "react-router";
import { useNavigate } from "react-router";
import { useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { bundleFormSchema, flattenZodErrors } from "../schemas/bundle.schema";
import { BundleForm } from "../components/bundles/BundleForm";

export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const rawStr = formData.get("data");
  if (typeof rawStr !== "string") return { errors: { _form: "Invalid request" } };

  let raw;
  try {
    raw = JSON.parse(rawStr);
  } catch {
    return { errors: { _form: "Invalid request data" } };
  }

  const result = bundleFormSchema.safeParse(raw);

  if (!result.success) {
    return { errors: flattenZodErrors(result.error) };
  }

  const data = result.data;

  const bundle = await prisma.bundle.create({
    data: {
      title: data.title,
      internalRef: data.internalRef || null,
      tags: data.tags || null,
      description: data.description || null,
      discountType: data.discountType,
      discountValue: data.discountValue,
      status: data.status ? "active" : "draft",
      startDate: data.startDate ? new Date(data.startDate) : null,
      endDate: data.endDate ? new Date(data.endDate) : null,
      products: {
        create: data.products.map((p, i) => ({
          shopifyProductId: p.shopifyProductId,
          shopifyVariantId: p.shopifyVariantId,
          title: p.title,
          sku: p.sku || null,
          price: p.price,
          imageUrl: p.imageUrl || null,
          position: i,
        })),
      },
    },
  });

  return { success: true, bundleId: bundle.id };
};

export default function CreateBundlePage() {
  const navigate = useNavigate();

  const handleSuccess = useCallback(
    (data: { success: true; bundleId?: string }) => {
      if (data.bundleId) {
        navigate(`/app/bundles/${data.bundleId}`);
      }
    },
    [navigate],
  );

  return (
    <BundleForm
      heading="Create new bundle"
      successMessage="Bundle created successfully"
      onSuccess={handleSuccess}
    />
  );
}
