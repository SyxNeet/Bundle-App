import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  useLoaderData,
  useNavigate,
  useSearchParams,
  useFetcher,
  useNavigation,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopId } from "../utils/shop.server";
import { removeBundleFromMetafields } from "../utils/metafield-sync.server";
import { useState, useEffect, useCallback, useRef } from "react";
import type { Bundle, BundleProduct } from "@prisma/client";

type BundleWithProducts = Bundle & { products: BundleProduct[] };

interface BundleInventory {
  [shopifyProductId: string]: number | null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shopId = await getShopId(session);

  const url = new URL(request.url);
  const search = url.searchParams.get("search") || "";
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = 5;

  const where = {
    shopId,
    deletedAt: null,
    ...(search
      ? {
          OR: [
            { title: { contains: search } },
            { internalRef: { contains: search } },
            { tags: { contains: search } },
          ],
        }
      : {}),
  };

  const [bundles, total] = await Promise.all([
    prisma.bundle.findMany({
      where,
      include: { products: true },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.bundle.count({ where }),
  ]);

  const inventory: BundleInventory = {};

  const allProductIds = [
    ...new Set(bundles.flatMap((b) => b.products.map((p) => p.shopifyProductId))),
  ];

  if (allProductIds.length > 0) {
    try {
      const response = await admin.graphql(
        `query getInventory($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product {
              id
              totalInventory
            }
          }
        }`,
        { variables: { ids: allProductIds } },
      );
      const json = await response.json();
      for (const node of json.data?.nodes ?? []) {
        if (node?.id) {
          inventory[node.id] = node.totalInventory ?? null;
        }
      }
    } catch {
      // Inventory data unavailable — column will show "--"
    }
  }

  return {
    bundles,
    total,
    page,
    pageSize,
    search,
    inventory,
    hasNextPage: page * pageSize < total,
    hasPreviousPage: page > 1,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shopId = await getShopId(session);

  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "delete") {
    const id = formData.get("id");
    if (typeof id !== "string" || !id) {
      return { ok: false, error: "Invalid bundle ID" };
    }
    const bundle = await prisma.bundle.findFirst({
      where: { id, shopId, deletedAt: null },
      include: { products: { select: { shopifyProductId: true } } },
    });
    if (!bundle) return { ok: false, error: "Bundle not found" };

    const productIds = [...new Set(bundle.products.map((p) => p.shopifyProductId))];

    await prisma.bundle.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    try {
      await removeBundleFromMetafields(admin, id, productIds);
    } catch (e) {
      console.error("Metafield cleanup failed:", e);
    }

    return { ok: true };
  }

  return { ok: false, error: "Invalid intent" };
};

function calculateBundlePrice(bundle: BundleWithProducts): number {
  const totalProductValue = bundle.products.reduce(
    (sum, p) => sum + p.price,
    0,
  );
  switch (bundle.discountType) {
    case "percentage":
      return totalProductValue * (1 - bundle.discountValue / 100);
    case "fixed":
      return Math.max(0, totalProductValue - bundle.discountValue);
    case "setPrice":
      return bundle.discountValue;
    default:
      return totalProductValue;
  }
}

function getBundleInventory(
  bundle: BundleWithProducts,
  inventory: BundleInventory,
): string {
  const counts = bundle.products.map((p) => inventory[p.shopifyProductId]);
  if (counts.every((c) => c == null)) return "--";
  const total = counts.reduce<number>((sum, c) => sum + (c ?? 0), 0);
  return `${total.toLocaleString()} in stock`;
}

function getStatusBadge(status: string) {
  switch (status) {
    case "active":
      return <s-badge tone="success">Active</s-badge>;
    case "draft":
      return <s-badge tone="neutral">Draft</s-badge>;
    case "archived":
      return <s-badge tone="info">Archived</s-badge>;
    default:
      return <s-badge>{status}</s-badge>;
  }
}

export default function BundlesPage() {
  const {
    bundles,
    total,
    page,
    pageSize,
    search,
    inventory,
    hasNextPage,
    hasPreviousPage,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [searchValue, setSearchValue] = useState(search);
  const modalRef = useRef<{ showOverlay: () => void; hideOverlay: () => void }>(
    null,
  );

  const isLoading = navigation.state === "loading";
  const startResult = (page - 1) * pageSize + 1;
  const endResult = Math.min(page * pageSize, total);

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show("Bundle deleted successfully");
      setDeleteTarget(null);
      modalRef.current?.hideOverlay();
    }
  }, [fetcher.data, shopify]);

  const handleSearch = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    if (searchValue) {
      params.set("search", searchValue);
    } else {
      params.delete("search");
    }
    params.set("page", "1");
    setSearchParams(params);
  }, [searchValue, searchParams, setSearchParams]);

  const handlePageChange = useCallback(
    (newPage: number) => {
      const params = new URLSearchParams(searchParams);
      params.set("page", String(newPage));
      setSearchParams(params);
    },
    [searchParams, setSearchParams],
  );

  const handleDelete = useCallback(() => {
    if (!deleteTarget) return;
    fetcher.submit(
      { intent: "delete", id: deleteTarget.id },
      { method: "POST" },
    );
  }, [deleteTarget, fetcher]);

  const openDeleteModal = useCallback((id: string, title: string) => {
    setDeleteTarget({ id, title });
    setTimeout(() => modalRef.current?.showOverlay(), 0);
  }, []);

  return (
    <s-page heading="Product Bundles">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => navigate("/app/bundles/new")}
      >
        + Create bundle
      </s-button>

      {/* Search */}
      <s-section accessibilityLabel="Search bundles">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
        >
          <s-stack direction="inline" gap="small" alignItems="end">
            <s-box inlineSize="100%">
              <s-text-field
                label="Search"
                labelAccessibilityVisibility="exclusive"
                placeholder="Search bundles by name, ID, or tag..."
                icon="search"
                value={searchValue}
                onInput={(e: Event) => {
                  setSearchValue(
                    (e.currentTarget as unknown as { value: string }).value,
                  );
                }}
              />
            </s-box>
            <s-button variant="secondary" type="submit">
              Search
            </s-button>
          </s-stack>
        </form>
      </s-section>

      {isLoading ? (
        <s-section accessibilityLabel="Loading">
          <s-box padding="large-400">
            <s-stack direction="block" gap="base" alignItems="center">
              <s-spinner size="large" accessibilityLabel="Loading bundles" />
            </s-stack>
          </s-box>
        </s-section>
      ) : bundles.length === 0 ? (
        <s-section accessibilityLabel="Empty state">
          <s-grid gap="base" justifyItems="center" paddingBlock="large-400">
            <s-grid justifyItems="center" maxInlineSize="450px" gap="base">
              <s-stack alignItems="center">
                <s-heading>No bundles found</s-heading>
                <s-paragraph>
                  Create your first bundle to get started.
                </s-paragraph>
              </s-stack>
              <s-button
                variant="primary"
                onClick={() => navigate("/app/bundles/new")}
              >
                Create bundle
              </s-button>
            </s-grid>
          </s-grid>
        </s-section>
      ) : (
        <s-section padding="none" accessibilityLabel="Bundles table">
          <s-table
            paginate
            hasPreviousPage={hasPreviousPage}
            hasNextPage={hasNextPage}
            onPreviousPage={() => handlePageChange(page - 1)}
            onNextPage={() => handlePageChange(page + 1)}
          >
            <s-table-header-row>
              <s-table-header listSlot="primary">Bundle Name</s-table-header>
              <s-table-header listSlot="secondary">Status</s-table-header>
              <s-table-header>Products</s-table-header>
              <s-table-header>Inventory</s-table-header>
              <s-table-header format="currency">Price</s-table-header>
              <s-table-header>Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {bundles.map((bundle: BundleWithProducts) => (
                <s-table-row key={bundle.id}>
                  <s-table-cell>
                    <s-stack direction="inline" gap="small" alignItems="center">
                      <s-box
                        border="base"
                        borderRadius="base"
                        overflow="hidden"
                        inlineSize="40px"
                        blockSize="40px"
                      >
                        {bundle.products[0]?.imageUrl ? (
                          <s-image
                            object-fit="cover"
                            src={bundle.products[0].imageUrl}
                            alt={bundle.title}
                          />
                        ) : (
                          <s-box
                            background="subdued"
                            inlineSize="40px"
                            blockSize="40px"
                          />
                        )}
                      </s-box>
                      <s-stack direction="block" gap="small-200">
                        <s-link href={`/app/bundles/${bundle.id}`}>
                          <s-text type="strong">{bundle.title}</s-text>
                        </s-link>
                        <s-text color="subdued">
                          ID: #{bundle.id.slice(-8)}
                        </s-text>
                      </s-stack>
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>{getStatusBadge(bundle.status)}</s-table-cell>

                  <s-table-cell>
                    <s-text>{bundle.products.length} items</s-text>
                  </s-table-cell>

                  <s-table-cell>
                    <s-text>
                      {getBundleInventory(bundle, inventory)}
                    </s-text>
                  </s-table-cell>

                  <s-table-cell>
                    <s-text>
                      ${calculateBundlePrice(bundle).toFixed(2)}
                    </s-text>
                  </s-table-cell>

                  <s-table-cell>
                    <s-stack direction="inline" gap="small">
                      <s-button
                        icon="edit"
                        variant="tertiary"
                        onClick={() => navigate(`/app/bundles/${bundle.id}`)}
                        accessibilityLabel={`Edit ${bundle.title}`}
                      />
                      <s-button
                        icon="delete"
                        variant="tertiary"
                        tone="critical"
                        onClick={() =>
                          openDeleteModal(bundle.id, bundle.title)
                        }
                        accessibilityLabel={`Delete ${bundle.title}`}
                      />
                    </s-stack>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>

          <s-box padding="base">
            <s-text color="subdued">
              Showing {startResult} to {endResult} of {total} results
            </s-text>
          </s-box>
        </s-section>
      )}

      {/* Delete confirmation modal */}
      <s-modal
        ref={modalRef as React.Ref<never>}
        id="delete-confirm-modal"
        heading="Delete bundle?"
        size="small"
        accessibilityLabel="Delete bundle confirmation"
      >
        <s-box padding="base">
          <s-paragraph>
            Are you sure you want to delete{" "}
            <s-text type="strong">{deleteTarget?.title}</s-text>? This action
            cannot be undone.
          </s-paragraph>
        </s-box>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          loading={fetcher.state !== "idle"}
          onClick={handleDelete}
        >
          Delete
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          onClick={() => {
            setDeleteTarget(null);
            modalRef.current?.hideOverlay();
          }}
        >
          Cancel
        </s-button>
      </s-modal>
    </s-page>
  );
}
