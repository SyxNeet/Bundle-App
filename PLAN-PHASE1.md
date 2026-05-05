# Phase 1 — Bundle Admin (CRUD)

> **Status:** Step 1 (Prisma schema + migration) ✅ DONE
>
> **Template pattern:** App dùng React Router (flat routes) + Shopify App Bridge web components (`<s-page>`, `<s-link>`, etc.) — KHÔNG dùng Polaris React components. Xem `app/routes/app._index.tsx` để tham khảo pattern.

---

## Step 1: Prisma Schema + Migration ✅ DONE

**File:** `prisma/schema.prisma` (đã xong)

Models `Bundle` và `BundleProduct` đã được tạo và migrate.

---

## Step 2: Navigation — Thêm link "Bundles" vào sidebar

**File:** `app/routes/app.tsx`

**Thay đổi:** Thêm 1 dòng `<s-link>` vào block `<s-app-nav>`:

```tsx
// Hiện tại (dòng 20-23):
<s-app-nav>
  <s-link href="/app">Home</s-link>
  <s-link href="/app/additional">Additional page</s-link>
</s-app-nav>

// Thay thành:
<s-app-nav>
  <s-link href="/app">Home</s-link>
  <s-link href="/app/bundles">Bundles</s-link>
</s-app-nav>
```

Xóa link "Additional page" (không cần nữa).

---

## Step 3: Listing Page

**File tạo mới:** `app/routes/app.bundles.tsx`

### 3.1 Loader — Query bundles từ DB

```ts
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);

  const url = new URL(request.url);
  const search = url.searchParams.get("search") || "";
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = 5;

  const where = search
    ? {
        OR: [
          { title: { contains: search } },
          { internalRef: { contains: search } },
          { tags: { contains: search } },
        ],
      }
    : {};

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

  return { bundles, total, page, pageSize, search };
};
```

### 3.2 Action — Handle DELETE

```ts
import type { ActionFunctionArgs } from "react-router";

export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "delete") {
    const id = formData.get("id") as string;
    await prisma.bundle.delete({ where: { id } });
    return { ok: true };
  }

  return { ok: false };
};
```

### 3.3 UI Component — Dùng App Bridge web components

Tham khảo design từ PDF (page 2-3). Dùng pattern giống `app._index.tsx`:

```tsx
export default function BundlesPage() {
  const { bundles, total, page, pageSize, search } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const fetcher = useFetcher();
  // State cho delete modal
  const [deleteTarget, setDeleteTarget] = useState<{id: string, title: string} | null>(null);

  return (
    <s-page heading="Product Bundles">
      {/* Nút "Create bundle" ở header */}
      <s-button slot="primary-action" variant="primary"
        onClick={() => navigate("/app/bundles/new")}>
        Create bundle
      </s-button>

      {/* Search bar */}
      <s-box padding="base">
        <s-text-field
          label="Search"
          placeholder="Search bundles by name, ID, or tag..."
          value={search}
          onChange={(e) => {/* update search params */}}
        />
      </s-box>

      {/* Table hiển thị bundles */}
      {/* Columns: Bundle Name | Status | Products | Inventory | Price | Actions */}
      {/* Mỗi row render từ bundles array */}
      {/* Bundle Name = thumbnail + title + "ID: #" + id.slice(-8) */}
      {/* Status = badge: active(green) / draft(yellow) / archived(gray) */}
      {/* Products = bundle.products.length + " items" */}
      {/* Price = tính từ discountType + discountValue + tổng product prices */}
      {/* Actions = nút edit (navigate to /app/bundles/{id}) + nút delete (mở modal) */}

      {/* Pagination */}
      {/* "Showing X to Y of Z results" */}
      {/* Previous / page numbers / Next */}

      {/* Delete confirmation modal */}
      {/* Title: "Delete bundle?" */}
      {/* Body: "Are you sure you want to delete {name}? This action cannot be undone." */}
      {/* Buttons: Cancel / Delete(destructive) */}
      {/* Submit: fetcher.submit({ intent: "delete", id }, { method: "POST" }) */}
    </s-page>
  );
}
```

**Chi tiết tính Price cho mỗi bundle:**
```ts
function calculateBundlePrice(bundle) {
  const totalProductValue = bundle.products.reduce((sum, p) => sum + p.price, 0);

  switch (bundle.discountType) {
    case "percentage":
      return totalProductValue * (1 - bundle.discountValue / 100);
    case "fixed":
      return totalProductValue - bundle.discountValue;
    case "setPrice":
      return bundle.discountValue;
    default:
      return totalProductValue;
  }
}
```

---

## Step 4: Create Page

**File tạo mới:** `app/routes/app.bundles.new.tsx`

### 4.1 UI — 4 Sections

```tsx
export default function CreateBundlePage() {
  const navigate = useNavigate();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  // Form state
  const [title, setTitle] = useState("");
  const [internalRef, setInternalRef] = useState("");
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [products, setProducts] = useState([]);       // Array of selected products
  const [discountType, setDiscountType] = useState("percentage");
  const [discountValue, setDiscountValue] = useState("0");
  const [status, setStatus] = useState(false);        // false = draft, true = active
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState({});

  return (
    <s-page heading="Create new bundle" backAction={{ url: "/app/bundles" }}>
      {/* Header buttons */}
      <s-button slot="secondary-action" onClick={() => navigate("/app/bundles")}>
        Discard
      </s-button>
      <s-button slot="primary-action" variant="primary" onClick={handleSave}>
        Save bundle
      </s-button>

      {/* ===== SECTION 1: Bundle Details ===== */}
      <s-card>
        <s-heading>Bundle details</s-heading>
        <s-text-field label="Bundle Name" required
          value={title} onChange={setTitle}
          error={errors.title} placeholder="e.g., Summer Essentials Pack" />

        <s-stack direction="inline" gap="base">
          <s-text-field label="Internal Reference"
            value={internalRef} onChange={setInternalRef}
            placeholder="SKU-BUNDLE-001" />
          <s-text-field label="Tags"
            value={tags} onChange={setTags}
            placeholder="summer, sale, 2024" />
        </s-stack>

        <s-text-field label="Description" multiline
          value={description} onChange={setDescription}
          placeholder="Describe the contents and value of this bundle..." />
      </s-card>

      {/* ===== SECTION 2: Products in Bundle ===== */}
      <s-card>
        <s-heading>Products in bundle</s-heading>
        {/* Link "Browse products" → mở Resource Picker */}
        <s-button variant="tertiary" onClick={openResourcePicker}>
          Browse products
        </s-button>
        {/* Search input */}
        <s-text-field placeholder="Search products to add..." />
        {/* List products đã chọn — mỗi item: thumbnail, title, SKU, variant dropdown, price, remove btn */}
        {/* Xem chi tiết ở mục 4.2 */}
      </s-card>

      {/* ===== SECTION 3: Pricing Rules ===== */}
      <s-card>
        <s-heading>Pricing rules</s-heading>
        {/* Discount Type — 3 buttons: Percentage | Fixed | Set Price */}
        {/* Discount Value — input với suffix "%" hoặc "$" */}
        {/* Summary panel bên phải:
            - Total Product Value:  $XX.XX (gạch ngang)
            - Bundle Discount:     -$XX.XX
            - Final Bundle Price:   $XX.XX (bold)
        */}
        {/* Xem chi tiết ở mục 4.3 */}
      </s-card>

      {/* ===== SECTION 4: Availability ===== */}
      <s-card>
        <s-heading>Availability</s-heading>
        {/* Status toggle: on = active, off = draft */}
        {/* "Draft bundles are hidden" subtitle */}
        {/* Start Date + End Date (date inputs) */}
        {/* "Leave blank for indefinite availability" subtitle */}
      </s-card>
    </s-page>
  );
}
```

### 4.2 Resource Picker — Chọn products từ Shopify

```ts
async function openResourcePicker() {
  const selected = await shopify.resourcePicker({
    type: "product",
    multiple: true,
    action: "select",
    filter: { variants: true },
  });

  if (selected) {
    const newProducts = selected.map((product, index) => ({
      shopifyProductId: product.id,
      shopifyVariantId: product.variants[0].id,
      title: product.title,
      sku: product.variants[0].sku || "",
      price: parseFloat(product.variants[0].price),
      imageUrl: product.images?.[0]?.originalSrc || "",
      variants: product.variants,          // Lưu tất cả variants để render dropdown
      selectedVariantId: product.variants[0].id,
      position: products.length + index,
    }));
    setProducts([...products, ...newProducts]);
  }
}
```

**Render mỗi product trong list:**
```tsx
{products.map((product, index) => (
  <s-stack key={product.shopifyProductId} direction="inline" gap="base" align="center">
    {/* Thumbnail */}
    <img src={product.imageUrl} width={40} height={40} />
    {/* Title + SKU */}
    <s-stack direction="block">
      <s-text fontWeight="bold">{product.title}</s-text>
      <s-text variant="subdued">SKU: {product.sku}</s-text>
    </s-stack>
    {/* Variant dropdown */}
    <select value={product.selectedVariantId}
      onChange={(e) => handleVariantChange(index, e.target.value)}>
      {product.variants.map(v => (
        <option key={v.id} value={v.id}>{v.title}</option>
      ))}
    </select>
    {/* Price */}
    <s-text>${product.price.toFixed(2)}</s-text>
    {/* Remove button */}
    <s-button variant="tertiary" tone="critical"
      onClick={() => removeProduct(index)}>✕</s-button>
  </s-stack>
))}
```

### 4.3 Pricing Logic — Tính toán summary

```ts
const totalProductValue = products.reduce((sum, p) => sum + p.price, 0);

const discountAmount = (() => {
  const val = parseFloat(discountValue) || 0;
  switch (discountType) {
    case "percentage": return totalProductValue * (val / 100);
    case "fixed":      return val;
    case "setPrice":   return totalProductValue - val;
    default:           return 0;
  }
})();

const finalPrice = discountType === "setPrice"
  ? parseFloat(discountValue) || 0
  : totalProductValue - discountAmount;
```

**Render Summary:**
```tsx
<s-stack direction="block">
  <s-text>SUMMARY</s-text>
  <s-stack direction="inline" justify="space-between">
    <s-text>Total Product Value</s-text>
    <s-text style={{ textDecoration: "line-through" }}>${totalProductValue.toFixed(2)}</s-text>
  </s-stack>
  <s-stack direction="inline" justify="space-between">
    <s-text>Bundle Discount ({discountLabel})</s-text>
    <s-text tone="critical">-${discountAmount.toFixed(2)}</s-text>
  </s-stack>
  <s-stack direction="inline" justify="space-between">
    <s-text fontWeight="bold">Final Bundle Price</s-text>
    <s-text fontWeight="bold">${finalPrice.toFixed(2)}</s-text>
  </s-stack>
</s-stack>
```

### 4.4 Action — Save to DB

```ts
export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const data = JSON.parse(formData.get("data") as string);

  // Server-side validation
  const errors: Record<string, string> = {};
  if (!data.title?.trim()) errors.title = "Bundle name is required";
  if (!data.products?.length) errors.products = "Add at least one product";
  if (!data.discountValue || data.discountValue <= 0)
    errors.discountValue = "Discount value must be greater than 0";
  if (data.discountType === "percentage" && data.discountValue > 100)
    errors.discountValue = "Percentage cannot exceed 100%";
  if (data.endDate && data.startDate && new Date(data.endDate) < new Date(data.startDate))
    errors.endDate = "End date must be after start date";

  if (Object.keys(errors).length > 0) return { errors };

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
        create: data.products.map((p: any, i: number) => ({
          shopifyProductId: p.shopifyProductId,
          shopifyVariantId: p.selectedVariantId,
          title: p.title,
          sku: p.sku || null,
          price: p.price,
          imageUrl: p.imageUrl || null,
          position: i,
        })),
      },
    },
  });

  // Redirect đến edit page (stay on form)
  return redirect(`/app/bundles/${bundle.id}`);
};
```

**Client-side submit:**
```ts
function handleSave() {
  // Client-side validation trước
  const newErrors = {};
  if (!title.trim()) newErrors.title = "Bundle name is required";
  if (products.length === 0) newErrors.products = "Add at least one product";
  // ... more validations

  if (Object.keys(newErrors).length > 0) {
    setErrors(newErrors);
    return;
  }

  fetcher.submit(
    { data: JSON.stringify({
        title, internalRef, tags, description,
        products, discountType,
        discountValue: parseFloat(discountValue),
        status, startDate, endDate,
      })
    },
    { method: "POST" }
  );
}
```

### 4.5 Save Bar — Shopify contextual save bar

```tsx
// Trong component, dùng useEffect để show/hide save bar
useEffect(() => {
  if (isDirty) {
    shopify.saveBar.show("bundle-save-bar");
  } else {
    shopify.saveBar.hide("bundle-save-bar");
  }
}, [isDirty]);

// Trong JSX, thêm:
<s-save-bar id="bundle-save-bar">
  <button variant="primary" onClick={handleSave}>Save</button>
  <button onClick={handleDiscard}>Discard</button>
</s-save-bar>
```

### 4.6 Toast — Sau khi save thành công

```tsx
useEffect(() => {
  if (fetcher.data?.ok || fetcher.state === "idle" && fetcher.data?.id) {
    shopify.toast.show("Bundle saved successfully");
  }
}, [fetcher.data]);
```

---

## Step 5: Edit Page

**File tạo mới:** `app/routes/app.bundles.$id.tsx`

### 5.1 Loader — Load existing bundle

```ts
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  await authenticate.admin(request);

  const bundle = await prisma.bundle.findUnique({
    where: { id: params.id },
    include: { products: { orderBy: { position: "asc" } } },
  });

  if (!bundle) throw new Response("Not found", { status: 404 });

  return { bundle };
};
```

### 5.2 UI — Reuse create form, pre-fill data

```tsx
export default function EditBundlePage() {
  const { bundle } = useLoaderData<typeof loader>();

  // Khởi tạo state từ bundle data (thay vì empty strings)
  const [title, setTitle] = useState(bundle.title);
  const [internalRef, setInternalRef] = useState(bundle.internalRef || "");
  const [tags, setTags] = useState(bundle.tags || "");
  const [description, setDescription] = useState(bundle.description || "");
  const [products, setProducts] = useState(bundle.products);
  const [discountType, setDiscountType] = useState(bundle.discountType);
  const [discountValue, setDiscountValue] = useState(String(bundle.discountValue));
  const [status, setStatus] = useState(bundle.status === "active");
  const [startDate, setStartDate] = useState(bundle.startDate || "");
  const [endDate, setEndDate] = useState(bundle.endDate || "");

  // Heading thay đổi
  return (
    <s-page heading="Edit bundle" backAction={{ url: "/app/bundles" }}>
      {/* Cùng layout 4 sections như Create page */}
      {/* ... */}
    </s-page>
  );
}
```

### 5.3 Action — Update bundle

```ts
export const action = async ({ request, params }: ActionFunctionArgs) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const data = JSON.parse(formData.get("data") as string);

  // Validation giống create...

  // Update bundle + replace products
  await prisma.$transaction([
    prisma.bundleProduct.deleteMany({ where: { bundleId: params.id } }),
    prisma.bundle.update({
      where: { id: params.id },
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
          create: data.products.map((p: any, i: number) => ({
            shopifyProductId: p.shopifyProductId,
            shopifyVariantId: p.selectedVariantId || p.shopifyVariantId,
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

  return { ok: true };
};
```

---

## Step 6: Refactor — Extract shared BundleForm component

**File tạo mới:** `app/components/BundleForm.tsx`

Sau khi cả Create và Edit page hoạt động, extract phần form chung thành 1 component:

```tsx
interface BundleFormProps {
  initialData?: Bundle & { products: BundleProduct[] };  // undefined = create mode
}

export function BundleForm({ initialData }: BundleFormProps) {
  const isEditing = !!initialData;
  // ... tất cả state + UI từ Step 4
  // heading = isEditing ? "Edit bundle" : "Create new bundle"
}
```

Rồi cả 2 page chỉ cần:
```tsx
// app.bundles.new.tsx
export default function () { return <BundleForm />; }

// app.bundles.$id.tsx
export default function () {
  const { bundle } = useLoaderData();
  return <BundleForm initialData={bundle} />;
}
```

---

## Tổng hợp files cần tạo/sửa

| #  | File                              | Action   | Mục đích                    |
|----|-----------------------------------|----------|-----------------------------|
| 1  | `prisma/schema.prisma`            | ✅ Done  | Bundle + BundleProduct models |
| 2  | `app/routes/app.tsx`              | Sửa      | Thêm nav link "Bundles"     |
| 3  | `app/routes/app.bundles.tsx`      | Tạo mới  | Listing page                |
| 4  | `app/routes/app.bundles.new.tsx`  | Tạo mới  | Create bundle page          |
| 5  | `app/routes/app.bundles.$id.tsx`  | Tạo mới  | Edit bundle page            |
| 6  | `app/components/BundleForm.tsx`   | Tạo mới  | Shared form component       |

---

## Checklist hoàn thành

- [ ] Step 1: Prisma schema ✅
- [ ] Step 2: Navigation link
- [ ] Step 3: Listing page (table + pagination + search + delete modal)
- [ ] Step 4: Create page (form + resource picker + pricing + save)
- [ ] Step 5: Edit page (load data + update)
- [ ] Step 6: Extract BundleForm component
- [ ] Validation + error messages trên cả client & server
- [ ] Save Bar hoạt động
- [ ] Toast notifications
- [ ] Test tạo → edit → delete flow hoàn chỉnh
