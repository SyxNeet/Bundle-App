import prisma from "../db.server";

import type { AdminGraphQL } from "./types.server";


interface BundleMetafieldEntry {
  bundleId: string;
  bundleTitle: string;
  description: string | null;
  discountType: string;
  discountValue: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  products: Array<{
    productId: string;
    variantId: string;
    title: string;
    price: number;
    imageUrl: string | null;
    sku: string | null;
    quantity: number;
  }>;
}

const GET_PRODUCT_METAFIELDS = `
  query GetProductBundleMetafields($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        metafield(namespace: "bundles", key: "data") {
          id
          value
        }
      }
    }
  }
`;

const SET_METAFIELDS = `
  mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

function bundleToMetafieldEntry(
  bundle: {
    id: string;
    title: string;
    description: string | null;
    discountType: string;
    discountValue: number;
    status: string;
    startDate: Date | null;
    endDate: Date | null;
    products: Array<{
      shopifyProductId: string;
      shopifyVariantId: string;
      title: string;
      price: number;
      imageUrl: string | null;
      sku: string | null;
      quantity: number;
    }>;
  },
): BundleMetafieldEntry {
  return {
    bundleId: bundle.id,
    bundleTitle: bundle.title,
    description: bundle.description,
    discountType: bundle.discountType,
    discountValue: bundle.discountValue,
    status: bundle.status,
    startDate: bundle.startDate?.toISOString() ?? null,
    endDate: bundle.endDate?.toISOString() ?? null,
    products: bundle.products.map((p) => ({
      productId: p.shopifyProductId,
      variantId: p.shopifyVariantId,
      title: p.title,
      price: p.price,
      imageUrl: p.imageUrl,
      sku: p.sku,
      quantity: p.quantity,
    })),
  };
}

async function getExistingMetafields(
  admin: AdminGraphQL,
  productIds: string[],
): Promise<Record<string, BundleMetafieldEntry[]>> {
  const result: Record<string, BundleMetafieldEntry[]> = {};
  const batchSize = 25;

  const batches: string[][] = [];
  for (let i = 0; i < productIds.length; i += batchSize) {
    batches.push(productIds.slice(i, i + batchSize));
  }

  const responses = await Promise.all(
    batches.map((batch) =>
      admin.graphql(GET_PRODUCT_METAFIELDS, { variables: { ids: batch } }),
    ),
  );

  for (const response of responses) {
    const json = await response.json();
    for (const node of json.data?.nodes ?? []) {
      if (!node?.id) continue;
      try {
        result[node.id] = node.metafield?.value
          ? JSON.parse(node.metafield.value)
          : [];
      } catch {
        result[node.id] = [];
      }
    }
  }

  return result;
}

async function writeMetafields(
  admin: AdminGraphQL,
  updates: Array<{ ownerId: string; value: string }>,
) {
  const batchSize = 25;

  for (let i = 0; i < updates.length; i += batchSize) {
    const batch = updates.slice(i, i + batchSize);
    const metafields = batch.map((u) => ({
      ownerId: u.ownerId,
      namespace: "bundles",
      key: "data",
      type: "json",
      value: u.value,
    }));

    const response = await admin.graphql(SET_METAFIELDS, {
      variables: { metafields },
    });
    const json = await response.json();
    const errors = json.data?.metafieldsSet?.userErrors;
    if (errors?.length) {
      console.error("Metafield sync errors:", errors);
    }
  }
}

export async function syncBundleMetafields(
  admin: AdminGraphQL,
  bundleId: string,
) {
  const bundle = await prisma.bundle.findUnique({
    where: { id: bundleId },
    include: { products: { orderBy: { position: "asc" } } },
  });
  if (!bundle) return;

  const productIds = [...new Set(bundle.products.map((p) => p.shopifyProductId))];
  if (productIds.length === 0) return;

  const existing = await getExistingMetafields(admin, productIds);
  const entry = bundleToMetafieldEntry(bundle);

  const updates = productIds.map((pid) => {
    const entries = (existing[pid] ?? []).filter(
      (e) => e.bundleId !== bundleId,
    );
    entries.push(entry);
    return { ownerId: pid, value: JSON.stringify(entries) };
  });

  await writeMetafields(admin, updates);
}

export async function removeBundleFromMetafields(
  admin: AdminGraphQL,
  bundleId: string,
  productIds: string[],
) {
  if (productIds.length === 0) return;

  const existing = await getExistingMetafields(admin, productIds);

  const updates = productIds.map((pid) => {
    const entries = (existing[pid] ?? []).filter(
      (e) => e.bundleId !== bundleId,
    );
    return { ownerId: pid, value: JSON.stringify(entries) };
  });

  if (updates.length > 0) {
    await writeMetafields(admin, updates);
  }
}
