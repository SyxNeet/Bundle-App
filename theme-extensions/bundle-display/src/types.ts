// Đây là shape của JSON trong metafield bundles/data.
// TypeScript dùng interface này để kiểm tra code compile time
// —> nếu viết sai tên field sẽ báo lỗi ngay.
export interface BundleProduct {
  productId: string;
  variantId: string; // gid://shopify/ProductVariant/...
  title: string;
  price: number;
  imageUrl: string | null;
  sku: string | null;
  quantity: number;
}

export interface BundleData {
  bundleId: string;
  bundleTitle: string;
  description: string | null;
  discountType: "percentage" | "fixed" | "setPrice";
  discountValue: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  products: BundleProduct[];
}
