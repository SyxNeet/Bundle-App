import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopId } from "../utils/shop.server";
import { syncBundleMetafields, removeBundleFromMetafields } from "../utils/metafield-sync.server";
import { ensureAutomaticDiscountExists } from "../utils/discount.server";
import {
  bundleFormSchema,
  flattenZodErrors,
  type SelectedProduct,
} from "../schemas/bundle.schema";
import { BundleForm } from "../components/bundles/BundleForm";

function formatDate(date: Date | string | null): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().split("T")[0];
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shopId = await getShopId(session);

  const bundle = await prisma.bundle.findFirst({
    where: { id: params.id, shopId, deletedAt: null },
    include: { products: { orderBy: { position: "asc" } } },
  });

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  const productIds = [
    ...new Set(bundle.products.map((p) => p.shopifyProductId)),
  ];

  const variantsByProduct: Record<
    string,
    Array<{ id: string; title: string; price: string; sku: string }>
  > = {};

  if (productIds.length > 0) {
    try {
      const response = await admin.graphql(
        `query getProductVariants($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product {
              id
              variants(first: 100) {
                edges {
                  node {
                    id
                    title
                    price
                    sku
                  }
                }
              }
            }
          }
        }`,
        { variables: { ids: productIds } },
      );
      const json = await response.json();
      for (const node of json.data?.nodes ?? []) {
        if (!node?.id) continue;
        variantsByProduct[node.id] = (node.variants?.edges ?? []).map(
          (e: { node: { id: string; title: string; price: string; sku: string | null } }) => ({
            id: e.node.id,
            title: e.node.title,
            price: e.node.price,
            sku: e.node.sku ?? "",
          }),
        );
      }
    } catch {
      // Variants will be empty — variant selector won't show but form still works
    }
  }

  const products: SelectedProduct[] = bundle.products.map((p) => ({
    shopifyProductId: p.shopifyProductId,
    shopifyVariantId: p.shopifyVariantId,
    title: p.title,
    sku: p.sku ?? "",
    price: p.price,
    imageUrl: p.imageUrl ?? "",
    variants: variantsByProduct[p.shopifyProductId] ?? [],
  }));

  return {
    bundle: {
      ...bundle,
      startDate: formatDate(bundle.startDate),
      endDate: formatDate(bundle.endDate),
    },
    products,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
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

  const bundleId = params.id;
  if (!bundleId) return { errors: { _form: "Missing bundle ID" } };

  const existing = await prisma.bundle.findFirst({
    where: { id: bundleId, shopId, deletedAt: null },
    include: { products: { select: { shopifyProductId: true } } },
  });
  if (!existing) return { errors: { _form: "Bundle not found" } };

  const oldProductIds = [...new Set(existing.products.map((p) => p.shopifyProductId))];

  await prisma.$transaction([
    prisma.bundleProduct.deleteMany({ where: { bundleId: existing.id } }),
    prisma.bundle.update({
      where: { id: existing.id },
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
    }),
  ]);

  let warning: string | null = null;
  try {
    const newProductIds = new Set(data.products.map((p) => p.shopifyProductId));
    const removedIds = oldProductIds.filter((id) => !newProductIds.has(id));
    if (removedIds.length > 0) {
      await removeBundleFromMetafields(admin, bundleId, removedIds);
    }
    await syncBundleMetafields(admin, bundleId);
  } catch (e) {
    console.error("Metafield sync failed:", e);
    warning = "Bundle saved but storefront sync failed. Please re-save.";
  }

  try {
    await ensureAutomaticDiscountExists(admin, shopId);
  } catch (e) {
    console.error("Automatic discount setup failed:", e);
  }

  return { success: true, warning };
};

export default function EditBundlePage() {
  const { bundle, products } = useLoaderData<typeof loader>();

  return (
    <BundleForm
      heading={bundle.title}
      successMessage="Bundle updated successfully"
      initialValues={{
        title: bundle.title,
        internalRef: bundle.internalRef ?? "",
        tags: bundle.tags ?? "",
        description: bundle.description ?? "",
        discountType: bundle.discountType as "percentage" | "fixed" | "setPrice",
        discountValue: String(bundle.discountValue),
        status: bundle.status === "active",
        startDate: bundle.startDate,
        endDate: bundle.endDate,
      }}
      initialProducts={products}
    />
  );
}
