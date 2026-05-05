import type { ActionFunctionArgs } from "react-router";
import { useNavigate, useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  bundleFormSchema,
  flattenZodErrors,
  isActionError,
  type SelectedProduct,
  type BundleInfo,
  type ActionResponse,
} from "../schemas/bundle.schema";
import { BundleProductsSection } from "../components/bundles/BundleProductsSection";
import { BundlePricingSection } from "../components/bundles/BundlePricingSection";
import { useBundlePricing } from "../hooks/useBundlePricing";

export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const raw = JSON.parse(formData.get("data") as string);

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
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const formRef = useRef<HTMLFormElement>(null);

  const [bundleInfo, setBundleInfo] = useState<BundleInfo>({
    discountType: "percentage",
    discountValue: "0",
    status: false,
    startDate: "",
    endDate: "",
  });
  const [products, setProducts] = useState<SelectedProduct[]>([]);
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
      } else if (result.success && result.bundleId) {
        shopify.toast.show("Bundle created successfully");
        navigate(`/app/bundles/${result.bundleId}`);
      }
    }
  }, [fetcher.data, fetcher.state, shopify, navigate]);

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
      setProducts((prev) => [...prev, ...newProducts]);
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
        startDate: fd.get("startDate") as string,
        endDate: fd.get("endDate") as string,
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
      ref={formRef}
      data-save-bar
      data-discard-confirmation
      onSubmit={handleSubmit}
      onReset={() => navigate("/app/bundles")}
    >
      <s-page heading="Create new bundle">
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
        {/* Server errors banner */}
        {Object.keys(errors).length > 0 && (
          <s-banner tone="critical" heading="There were errors" dismissible>
            {Object.values(errors).join(", ")}
          </s-banner>
        )}

        {/* Bundle Details */}
        <s-section heading="Bundle details">
          <s-stack direction="block" gap="base">
            <s-text-field
              label="Bundle Name"
              name="title"
              placeholder="e.g., Summer Essentials Pack"
              required
              error={errors.title}
            />

            <s-grid gridTemplateColumns="1fr 1fr" gap="base">
              <s-text-field
                label="Internal Reference"
                name="internalRef"
                placeholder="SKU-BUNDLE-001"
              />
              <s-text-field
                label="Tags"
                name="tags"
                placeholder="summer, sale, 2024"
              />
            </s-grid>

            <s-text-area
              label="Description"
              name="description"
              placeholder="Describe the contents and value of this bundle..."
              rows={4}
            />
          </s-stack>
        </s-section>

        {/* Products */}
        <BundleProductsSection
          products={products}
          onProductsChange={setProducts}
          error={productError}
          onErrorChange={setProductError}
          onBrowse={openResourcePicker}
        />

        {/* Pricing */}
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

        {/* Availability */}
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
              <s-date-field label="Start Date" name="startDate" />
              <s-stack direction="block" gap="small-200">
                <s-date-field
                  label="End Date"
                  name="endDate"
                  error={errors.endDate}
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
