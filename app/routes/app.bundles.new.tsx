import type { ActionFunctionArgs } from "react-router";
import { useNavigate } from "react-router";
import { useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopId } from "../utils/shop.server";
import { syncBundleMetafields } from "../utils/metafield-sync.server";
import { ensureAutomaticDiscountExists } from "../utils/discount.server";
import { bundleFormSchema, flattenZodErrors } from "../schemas/bundle.schema";
import { BundleForm } from "../components/bundles/BundleForm";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shopId = await getShopId(session);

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
      shopId,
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

  let warning: string | null = null;
  try {
    await syncBundleMetafields(admin, bundle.id);
  } catch (e) {
    console.error("Metafield sync failed:", e);
    warning = "Bundle saved but storefront sync failed. Please re-save.";
  }

  try {
    await ensureAutomaticDiscountExists(admin, shopId);
  } catch (e) {
    console.error("Automatic discount setup failed:", e);
  }

  return { success: true, bundleId: bundle.id, warning };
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
