interface BundlePricingSectionProps {
  discountType: string;
  discountValue: string;
  onDiscountTypeChange: (type: string) => void;
  onDiscountValueChange: (value: string) => void;
  totalProductValue: number;
  discountAmount: number;
  finalPrice: number;
  discountLabel: string;
}

export function BundlePricingSection({
  discountType,
  discountValue,
  onDiscountTypeChange,
  onDiscountValueChange,
  totalProductValue,
  discountAmount,
  finalPrice,
  discountLabel,
}: BundlePricingSectionProps) {
  return (
    <s-section heading="Pricing rules">
      <s-grid gridTemplateColumns="2fr 1fr" gap="base">
        <s-stack direction="block" gap="base">
          <s-choice-list
            label="Discount Type"
            name="discountType"
            onChange={(e: Event) => {
              const values = (
                e.currentTarget as unknown as { values: string[] }
              ).values;
              if (values?.[0]) onDiscountTypeChange(values[0]);
            }}
          >
            <s-choice
              value="percentage"
              selected={discountType === "percentage"}
            >
              Percentage
            </s-choice>
            <s-choice value="fixed" selected={discountType === "fixed"}>
              Fixed
            </s-choice>
            <s-choice value="setPrice" selected={discountType === "setPrice"}>
              Set Price
            </s-choice>
          </s-choice-list>

          <s-number-field
            label={
              discountType === "percentage"
                ? "Discount Value (%)"
                : discountType === "setPrice"
                  ? "Bundle Price ($)"
                  : "Discount Amount ($)"
            }
            name="discountValue"
            value={discountValue}
            min={0}
            onInput={(e: Event) =>
              onDiscountValueChange(
                (e.currentTarget as unknown as { value: string }).value,
              )
            }
          />
        </s-stack>

        <s-box background="subdued" padding="base" borderRadius="base">
          <s-stack direction="block" gap="small">
            <s-heading>SUMMARY</s-heading>
            <s-stack direction="inline" justifyContent="space-between">
              <s-text color="subdued">Total Product Value</s-text>
              <s-text color="subdued">${totalProductValue.toFixed(2)}</s-text>
            </s-stack>
            <s-stack direction="inline" justifyContent="space-between">
              <s-text color="subdued">Bundle Discount ({discountLabel})</s-text>
              <s-text tone="critical">-${discountAmount.toFixed(2)}</s-text>
            </s-stack>
            <s-divider />
            <s-stack direction="inline" justifyContent="space-between">
              <s-text type="strong">Final Bundle Price</s-text>
              <s-text type="strong">${finalPrice.toFixed(2)}</s-text>
            </s-stack>
          </s-stack>
        </s-box>
      </s-grid>
    </s-section>
  );
}
