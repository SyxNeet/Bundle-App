import type { BundleData } from "./types";

// Chuyển "gid://shopify/ProductVariant/12345" → 12345
// Cart API cần numeric ID
export function parseVariantId(gid: string): number | string {
  const match = gid.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : gid;
}

// Tính tổng tiền, giảm giá, giá cuối cùng của bundle
export function calculatePrices(bundle: BundleData) {
  const totalPrice = bundle.products.reduce(
    (sum, p) => sum + p.price * p.quantity,
    0,
  );

  let discountAmount = 0;
  let finalPrice = totalPrice;

  switch (bundle.discountType) {
    case "percentage":
      discountAmount = totalPrice * (bundle.discountValue / 100);
      finalPrice = totalPrice - discountAmount;
      break;
    case "fixed":
      discountAmount = bundle.discountValue;
      finalPrice = Math.max(0, totalPrice - discountAmount);
      break;
    case "setPrice":
      discountAmount = Math.max(0, totalPrice - bundle.discountValue);
      finalPrice = bundle.discountValue;
      break;
  }

  return { totalPrice, discountAmount, finalPrice };
}

export function isActiveBundle(bundle: BundleData): boolean {
  if (bundle.status !== "active") return false;

  const now = Date.now();
  if (bundle.startDate && new Date(bundle.startDate).getTime() > now)
    return false;
  if (bundle.endDate && new Date(bundle.endDate).getTime() < now) return false;

  return true;
}
