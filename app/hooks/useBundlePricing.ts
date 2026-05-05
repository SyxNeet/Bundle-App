import { useMemo } from "react";
import type { SelectedProduct } from "../schemas/bundle.schema";

interface UseBundlePricingOptions {
  products: SelectedProduct[];
  discountType: "percentage" | "fixed" | "setPrice";
  discountValue: string;
}

export function useBundlePricing({
  products,
  discountType,
  discountValue,
}: UseBundlePricingOptions) {
  const totalProductValue = useMemo(
    () => products.reduce((sum, p) => sum + p.price, 0),
    [products],
  );

  const discountAmount = useMemo(() => {
    const val = parseFloat(discountValue) || 0;
    switch (discountType) {
      case "percentage":
        return totalProductValue * (val / 100);
      case "fixed":
        return val;
      case "setPrice":
        return Math.max(0, totalProductValue - val);
      default:
        return 0;
    }
  }, [discountType, discountValue, totalProductValue]);

  const finalPrice = useMemo(() => {
    if (discountType === "setPrice") return parseFloat(discountValue) || 0;
    return Math.max(0, totalProductValue - discountAmount);
  }, [discountType, discountValue, totalProductValue, discountAmount]);

  const discountLabel = useMemo(() => {
    switch (discountType) {
      case "percentage":
        return `${discountValue}%`;
      case "fixed":
        return `$${parseFloat(discountValue).toFixed(2)}`;
      case "setPrice":
        return "Set Price";
      default:
        return "";
    }
  }, [discountType, discountValue]);

  return { totalProductValue, discountAmount, finalPrice, discountLabel };
}
