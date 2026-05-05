import { useState, useEffect, useCallback } from "react";
import { useNavigate, useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  bundleFormSchema,
  flattenZodErrors,
  isActionError,
  type SelectedProduct,
  type BundleInfo,
  type ActionResponse,
} from "../../schemas/bundle.schema";
import { BundleProductsSection } from "./BundleProductsSection";
import { BundlePricingSection } from "./BundlePricingSection";
import { useBundlePricing } from "../../hooks/useBundlePricing";

interface BundleFormProps {
  heading: string;
  initialValues?: {
    title: string;
    internalRef: string;
    tags: string;
    description: string;
    discountType: "percentage" | "fixed" | "setPrice";
    discountValue: string;
    status: boolean;
    startDate: string;
    endDate: string;
  };
  initialProducts?: SelectedProduct[];
  onSuccess?: (data: { success: true; bundleId?: string }) => void;
  successMessage: string;
}

export function BundleForm({
  heading,
  initialValues,
  initialProducts = [],
  onSuccess,
  successMessage,
}: BundleFormProps) {
  const navigate = useNavigate();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [bundleInfo, setBundleInfo] = useState<BundleInfo>({
    discountType: initialValues?.discountType ?? "percentage",
    discountValue: initialValues?.discountValue ?? "0",
    status: initialValues?.status ?? false,
    startDate: initialValues?.startDate ?? "",
    endDate: initialValues?.endDate ?? "",
  });
  const [products, setProducts] = useState<SelectedProduct[]>(initialProducts);
  const [productError, setProductError] = useState("");
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});

  const { totalProductValue, discountAmount, finalPrice, discountLabel } =
    useBundlePricing({
      products,
      discountType: bundleInfo.discountType,
      discountValue: bundleInfo.discountValue,
    });

  useEffect(() => {
    const result = fetcher.data as ActionResponse | undefined;
    if (result && fetcher.state === "idle") {
      if (isActionError(result)) {
        setValidationErrors(result.errors);
      } else if (result.success) {
        shopify.toast.show(successMessage);
        onSuccess?.(result);
      }
    }
  }, [fetcher.data, fetcher.state, shopify, successMessage, onSuccess]);

  const openResourcePicker = useCallback(async () => {
    const selected = await shopify.resourcePicker({
      type: "product",
      multiple: true,
      action: "select",
    });

    if (selected) {
      const newProducts: SelectedProduct[] = selected.map((product) => {
        const variant = product.variants[0];
        return {
          shopifyProductId: product.id,
          shopifyVariantId: variant?.id ?? "",
          title: product.title,
          sku: variant?.sku ?? "",
          price: parseFloat(String(variant?.price ?? "0")),
          imageUrl: product.images?.[0]?.originalSrc ?? "",
          variants: product.variants.map((v) => ({
            id: v.id ?? "",
            title: v.title ?? "",
            price: String(v.price ?? "0"),
            sku: v.sku ?? "",
          })),
        };
      });
      setProducts((prev) => {
        const existingIds = new Set(prev.map((p) => p.shopifyProductId));
        const unique = newProducts.filter(
          (p) => !existingIds.has(p.shopifyProductId),
        );
        return [...prev, ...unique];
      });
      setProductError("");
    }
  }, [shopify]);

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);

      if (products.length === 0) {
        setProductError("Add at least one product");
        return;
      }
      setProductError("");

      const payload = {
        title: fd.get("title") as string,
        internalRef: fd.get("internalRef") as string,
        tags: fd.get("tags") as string,
        description: fd.get("description") as string,
        discountType: bundleInfo.discountType,
        discountValue: parseFloat(bundleInfo.discountValue),
        status: bundleInfo.status,
        startDate: bundleInfo.startDate,
        endDate: bundleInfo.endDate,
        products,
      };

      const result = bundleFormSchema.safeParse(payload);
      if (!result.success) {
        setValidationErrors(flattenZodErrors(result.error));
        return;
      }
      setValidationErrors({});

      fetcher.submit({ data: JSON.stringify(payload) }, { method: "POST" });
    },
    [products, bundleInfo, fetcher],
  );

  const serverErrors = isActionError(fetcher.data) ? fetcher.data.errors : {};
  const errors = { ...validationErrors, ...serverErrors };

  return (
    <form
      data-save-bar
      data-discard-confirmation
      onSubmit={handleSubmit}
      onReset={() => navigate("/app/bundles")}
    >
      <s-page heading={heading}>
        <s-link slot="breadcrumb-actions" href="/app/bundles">
          Bundles
        </s-link>
        <s-button
          slot="primary-action"
          variant="primary"
          type="submit"
          loading={fetcher.state !== "idle"}
        >
          Save bundle
        </s-button>
        <s-button slot="secondary-actions" variant="secondary" type="reset">
          Discard
        </s-button>

        {Object.keys(errors).length > 0 && (
          <s-banner tone="critical" heading="There were errors" dismissible>
            {Object.values(errors).join(", ")}
          </s-banner>
        )}

        <s-section heading="Bundle details">
          <s-stack direction="block" gap="base">
            <s-text-field
              label="Bundle Name"
              name="title"
              placeholder="e.g., Summer Essentials Pack"
              required
              value={initialValues?.title ?? ""}
              error={errors.title}
            />

            <s-grid gridTemplateColumns="1fr 1fr" gap="base">
              <s-text-field
                label="Internal Reference"
                name="internalRef"
                placeholder="SKU-BUNDLE-001"
                value={initialValues?.internalRef ?? ""}
              />
              <s-text-field
                label="Tags"
                name="tags"
                placeholder="summer, sale, 2024"
                value={initialValues?.tags ?? ""}
              />
            </s-grid>

            <s-text-area
              label="Description"
              name="description"
              placeholder="Describe the contents and value of this bundle..."
              rows={4}
              value={initialValues?.description ?? ""}
            />
          </s-stack>
        </s-section>

        <BundleProductsSection
          products={products}
          onProductsChange={setProducts}
          error={productError}
          onBrowse={openResourcePicker}
        />

        <BundlePricingSection
          discountType={bundleInfo.discountType}
          discountValue={bundleInfo.discountValue}
          onDiscountTypeChange={(t) =>
            setBundleInfo((prev) => ({
              ...prev,
              discountType: t as "percentage" | "fixed" | "setPrice",
            }))
          }
          onDiscountValueChange={(v) =>
            setBundleInfo((prev) => ({ ...prev, discountValue: v }))
          }
          totalProductValue={totalProductValue}
          discountAmount={discountAmount}
          finalPrice={finalPrice}
          discountLabel={discountLabel}
        />

        <s-section heading="Availability">
          <s-stack direction="block" gap="base">
            <s-switch
              label="Active"
              name="status"
              checked={bundleInfo.status}
              onChange={() =>
                setBundleInfo((prev) => ({ ...prev, status: !prev.status }))
              }
            />
            <s-text color="subdued">
              Draft bundles are hidden from customers
            </s-text>

            <s-grid gridTemplateColumns="1fr 1fr" gap="base">
              <s-date-field
                label="Start Date"
                name="startDate"
                value={bundleInfo.startDate}
                onChange={(e: Event) => {
                  const value = (
                    e.currentTarget as unknown as { value: string }
                  ).value;
                  setBundleInfo((prev) => ({ ...prev, startDate: value }));
                }}
              />
              <s-stack direction="block" gap="small-200">
                <s-date-field
                  label="End Date"
                  name="endDate"
                  value={bundleInfo.endDate}
                  error={errors.endDate}
                  onChange={(e: Event) => {
                    const value = (
                      e.currentTarget as unknown as { value: string }
                    ).value;
                    setBundleInfo((prev) => ({ ...prev, endDate: value }));
                  }}
                />
                <s-text color="subdued">
                  Leave blank for indefinite availability
                </s-text>
              </s-stack>
            </s-grid>
          </s-stack>
        </s-section>
      </s-page>
    </form>
  );
}
