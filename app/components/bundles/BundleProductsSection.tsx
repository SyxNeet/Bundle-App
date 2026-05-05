import { useCallback } from "react";
import type { SelectedProduct } from "../../schemas/bundle.schema";

interface BundleProductsSectionProps {
  products: SelectedProduct[];
  onProductsChange: React.Dispatch<React.SetStateAction<SelectedProduct[]>>;
  error: string;
  onBrowse: () => void;
}

export function BundleProductsSection({
  products,
  onProductsChange,
  error,
  onBrowse,
}: BundleProductsSectionProps) {
  const handleVariantChange = useCallback(
    (productIndex: number, variantId: string) => {
      const product = products[productIndex];
      if (!product) return;
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant) return;
      onProductsChange((prev) =>
        prev.map((p, i) => {
          if (i !== productIndex) return p;
          return {
            ...p,
            shopifyVariantId: variant.id,
            sku: variant.sku || "",
            price: parseFloat(variant.price),
          };
        }),
      );
    },
    [products, onProductsChange],
  );

  return (
    <s-section heading="Products in bundle">
      {error && (
        <s-banner tone="critical" heading="Error">
          {error}
        </s-banner>
      )}

      {products.length === 0 ? (
        <s-box border="base" borderRadius="base" padding="large-400">
          <s-stack direction="block" alignItems="center" gap="base">
            <s-paragraph color="subdued">No products added yet.</s-paragraph>
            <s-button onClick={onBrowse}>Browse products</s-button>
          </s-stack>
        </s-box>
      ) : (
        <s-stack direction="block" gap="base">
          <s-button variant="tertiary" onClick={onBrowse}>
            Browse products
          </s-button>

          {products.map((product, index) => (
            <div key={`${product.shopifyProductId}-${index}`}>
              <s-stack
                direction="inline"
                alignItems="center"
                gap="small"
                justifyContent="space-between"
              >
                <s-stack direction="inline" gap="small" alignItems="center">
                  <s-thumbnail
                    src={product.imageUrl || ""}
                    alt={product.title}
                    size="small"
                  />
                  <s-stack direction="block" gap="small-200">
                    <s-text type="strong">{product.title}</s-text>
                    <s-text color="subdued">
                      SKU: {product.sku || "N/A"}
                    </s-text>
                  </s-stack>
                </s-stack>

                <s-stack direction="inline" gap="small" alignItems="center">
                  {product.variants.length > 1 && (
                    <s-select
                      label="Variant"
                      labelAccessibilityVisibility="exclusive"
                      value={product.shopifyVariantId}
                      onChange={(e: Event) => {
                        const value = (
                          e.currentTarget as unknown as { value: string }
                        ).value;
                        handleVariantChange(index, value);
                      }}
                    >
                      {product.variants.map((v) => (
                        <s-option key={v.id} value={v.id}>
                          {v.title}
                        </s-option>
                      ))}
                    </s-select>
                  )}
                  <s-text>${product.price.toFixed(2)}</s-text>
                  <s-button
                    icon="delete"
                    variant="tertiary"
                    tone="critical"
                    onClick={() =>
                      onProductsChange((prev) =>
                        prev.filter((_, i) => i !== index),
                      )
                    }
                    accessibilityLabel={`Remove ${product.title}`}
                  />
                </s-stack>
              </s-stack>
              {index < products.length - 1 && <s-divider />}
            </div>
          ))}
        </s-stack>
      )}
    </s-section>
  );
}
