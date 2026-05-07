# Phase 2 - Giải thích chi tiết toàn bộ

## Đề bài Phase 2 là gì?

Tạo **trang bundle riêng trên storefront** (trang mà khách hàng thấy) — không phải trong Shopify Admin. Gồm 2 trang:

- `/a/bundles` — Danh sách tất cả bundle đang active
- `/a/bundles/:id` — Chi tiết 1 bundle, có nút Add to Cart

Khi khách Add to Cart, giá phải được **giảm tự động** tại checkout nhờ Shopify Functions.

---

## Tổng quan các file liên quan

```
Phase 2 gồm 2 phần lớn:

📦 PHẦN 1: HIỂN THỊ TRANG BUNDLE (App Proxy)
├── shopify.app.toml                         ← Đăng ký App Proxy với Shopify
├── app/routes/proxy.bundles._index.tsx      ← Trang danh sách
├── app/routes/proxy.bundles.$id.tsx         ← Trang chi tiết + Add to Cart
├── app/utils/proxy-helpers.server.ts        ← Hàm tính giá, escape HTML...
└── app/utils/proxy-styles.server.ts         ← CSS cho 2 trang

💰 PHẦN 2: TỰ ĐỘNG GIẢM GIÁ (Shopify Functions + Discount)
├── extensions/bundle-discount/src/cart_lines_discounts_generate_run.graphql  ← Yêu cầu data
├── extensions/bundle-discount/src/cart_lines_discounts_generate_run.js       ← Logic giảm giá
├── app/utils/discount.server.ts             ← Tạo automatic discount
├── app/routes/app.bundles.new.tsx           ← Gọi tạo discount khi save bundle
└── app/routes/app.bundles.$id.tsx           ← Gọi tạo discount khi update bundle
```

---

## PHẦN 1: HIỂN THỊ TRANG BUNDLE

### Bước 1: Shopify cần biết app có proxy

**File: `shopify.app.toml`**

```toml
[app_proxy]
url = "/proxy/bundles"
prefix = "a"
subpath = "bundles"
```

**Ý nghĩa:**

- Khi khách hàng truy cập `your-store.myshopify.com/a/bundles`, Shopify sẽ **chuyển tiếp** request đó đến app của bạn tại route `/proxy/bundles`
- `prefix = "a"` → phần đầu URL (`/a/...`)
- `subpath = "bundles"` → phần sau (`/a/bundles`)
- Không có cấu hình này, Shopify không biết phải gửi request đi đâu

**Tại sao dùng App Proxy thay vì Theme Extension?**

- Theme Extension (block) chỉ nhúng được vào **trang có sẵn** (trang product, trang home...)
- App Proxy tạo được **trang hoàn toàn mới** với URL riêng
- Response trả về dạng `liquid` → Shopify tự wrap vào theme (header, footer, menu của store vẫn hiển thị)

---

### Bước 2: Các hàm dùng chung

**File: `app/utils/proxy-helpers.server.ts`**

#### 2.1 Chống XSS — ngăn hacker chèn mã độc vào HTML

```typescript
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;") // & → &amp;
    .replace(/</g, "&lt;") // < → &lt;  (ngăn chèn <script>)
    .replace(/>/g, "&gt;") // > → &gt;
    .replace(/"/g, "&quot;") // " → &quot;
    .replace(/'/g, "&#039;"); // ' → &#039;
}
```

**Tại sao cần?** Vì ta đang ghép string HTML thủ công. Nếu tên bundle chứa `<script>alert('hack')</script>`, không escape thì trình duyệt sẽ chạy script đó.

#### 2.2 Tính giá bundle

```typescript
export function calculatePrices(bundle) {
  // Tổng giá gốc = tổng (giá × số lượng) mỗi sản phẩm
  const totalPrice = bundle.products.reduce(
    (sum, p) => sum + p.price * p.quantity,
    0,
  );

  // Tính giảm giá theo loại
  switch (bundle.discountType) {
    case "percentage": // Giảm 30% → discount = total × 0.3
      discountAmount = totalPrice * (bundle.discountValue / 100);
      finalPrice = totalPrice - discountAmount;
      break;
    case "fixed": // Giảm $50 → discount = 50
      discountAmount = bundle.discountValue;
      finalPrice = Math.max(0, totalPrice - discountAmount);
      break;
    case "setPrice": // Giá cố định $100 → discount = total - 100
      discountAmount = Math.max(0, totalPrice - bundle.discountValue);
      finalPrice = bundle.discountValue;
      break;
  }

  return { totalPrice, discountAmount, finalPrice };
}
```

#### 2.3 Lấy numeric ID từ Shopify GID

```typescript
// Shopify lưu: "gid://shopify/ProductVariant/12345678"
// Cart API cần: 12345678
export function parseVariantNumericId(gid: string): number {
  const match = gid.match(/(\d+)$/); // lấy số cuối cùng
  return match ? parseInt(match[1], 10) : 0;
}
```

#### 2.4 Kiểm tra bundle còn hiệu lực không

```typescript
export function isActiveBundle(bundle): boolean {
  if (bundle.status !== "active") return false;
  const now = new Date();
  if (bundle.startDate && bundle.startDate > now) return false; // chưa đến ngày bắt đầu
  if (bundle.endDate && bundle.endDate < now) return false; // đã qua ngày kết thúc
  return true;
}
```

#### 2.5 Chuẩn bị data để gửi lên /cart/add.js

```typescript
export function buildCartItems(bundle) {
  return bundle.products.map((p) => ({
    id: parseVariantNumericId(p.shopifyVariantId), // ID variant dạng số
    quantity: p.quantity,
    properties: { _bundle_id: bundle.id }, // ← DẤU HIỆU NHẬN BIẾT bundle
  }));
}
```

**`_bundle_id` là gì?** Đây là "nhãn dán" gắn vào mỗi sản phẩm trong cart. Khi discount function chạy, nó đọc nhãn này để biết "sản phẩm này thuộc bundle nào" → tính giảm giá.

---

### Bước 3: CSS cho 2 trang

**File: `app/utils/proxy-styles.server.ts`**

Chứa 2 chuỗi CSS:

- `LISTING_CSS` — Style cho trang danh sách (grid cards, giá gạch ngang, badge "SAVE $xx")
- `DETAIL_CSS` — Style cho trang chi tiết (gallery ảnh, bảng sản phẩm, nút Add to Cart, trust badges)

Tại sao tách file riêng? Để file route không quá dài, dễ đọc hơn.

---

### Bước 4: Trang danh sách bundle

**File: `app/routes/proxy.bundles._index.tsx`**

React Router quy ước: file `proxy.bundles._index.tsx` → route `/proxy/bundles` (trang index).

```typescript
export const loader = async ({ request }: LoaderFunctionArgs) => {
  // 1. Xác thực request đến từ Shopify (không phải ai đó random gọi)
  const { liquid } = await authenticate.public.appProxy(request);
```

**`authenticate.public.appProxy`** khác với `authenticate.admin`:

- `admin` = xác thực merchant đang đăng nhập Shopify Admin
- `appProxy` = xác thực request đến từ storefront qua App Proxy (khách hàng)
- Trả về hàm `liquid()` để wrap HTML trong Liquid template → Shopify render cùng theme

```typescript
// 2. Lấy shop domain từ URL
// Shopify tự thêm ?shop=xxx.myshopify.com vào request
const shopDomain = url.searchParams.get("shop");

// 3. Tìm shop trong DB
const shop = await prisma.shop.findUnique({ where: { shop: shopDomain } });

// 4. Lấy tất cả bundle active của shop
const bundles = await prisma.bundle.findMany({
  where: { shopId: shop.id, status: "active", deletedAt: null },
  include: { products: { orderBy: { position: "asc" } } },
});

// 5. Lọc thêm theo ngày (startDate, endDate)
const activeBundles = bundles.filter(isActiveBundle);
```

```typescript
// 6. Tạo HTML cho mỗi bundle card
const cards = activeBundles.map((bundle) => {
  const { totalPrice, finalPrice, discountAmount } = calculatePrices(bundle);
  return `
      <div class="bundle-card">
        <a href="/a/bundles/${bundle.id}">    ← Link đến trang chi tiết
          <img src="..." />
          <h3>Tên bundle</h3>
          <span class="original">$100.00</span>   ← Giá gốc (gạch ngang)
          <span class="final">$70.00</span>        ← Giá sau giảm
          <span>SAVE $30.00</span>
        </a>
      </div>`;
});

// 7. Trả HTML wrapped trong Liquid
return liquid(`
    <style>${LISTING_CSS}</style>
    <div class="bundles-page">
      <h1>Our Bundles</h1>
      <div class="bundles-grid">${cards}</div>
    </div>
  `);
```

**Tại sao trả HTML string thay vì React component?** Vì App Proxy không render React. Nó nhận HTML/Liquid → Shopify chèn vào theme layout. Đây là **server-side rendering thuần** — không có JavaScript framework ở client.

---

### Bước 5: Trang chi tiết bundle

**File: `app/routes/proxy.bundles.$id.tsx`**

`$id` trong tên file = dynamic param (giống `/bundles/abc123`).

Tương tự trang danh sách nhưng phức tạp hơn:

```
┌─────────────────────────────────────────────┐
│ Home › Bundles › Tên Bundle                 │  ← Breadcrumb
├──────────────────┬──────────────────────────┤
│                  │ Tên Bundle               │
│   [Ảnh lớn]     │ Mô tả...                 │
│                  │                          │
│  [thumb][thumb]  │ BUNDLE PRICE             │
│                  │ $100  $70  SAVE $30      │
│                  │                          │
│                  │ INCLUDED IN THIS BUNDLE  │
│                  │ ┌─────────────────────┐  │
│                  │ │ [img] Product 1  $X │  │
│                  │ │ [img] Product 2  $X │  │
│                  │ └─────────────────────┘  │
│                  │                          │
│                  │ [- 1 +] [Add to Cart $70]│
│                  │                          │
│                  │ 🚚 Free  🔒 Secure  ↩ 30d│
└──────────────────┴──────────────────────────┘
│            Customer Reviews 4.8 ★★★★★       │
└─────────────────────────────────────────────┘
```

**Phần JavaScript (vanilla JS, không phải React):**

#### "Data inject từ server vào biến JS" — nghĩa là gì?

Hãy nhớ: file `proxy.bundles.$id.tsx` chạy trên **server** (Node.js). Nó trả về một **chuỗi HTML** cho trình duyệt. Chuỗi đó chứa cả thẻ `<script>`.

Trên server, biến `cartItems` đã có data (lấy từ DB). Khi server ghép chuỗi HTML, `${JSON.stringify(cartItems)}` sẽ **biến object JavaScript thành chuỗi text** và chèn thẳng vào HTML.

**Ví dụ cụ thể từng bước:**

```
BƯỚC 1: Server đọc DB, có data:
─────────────────────────────────
cartItems = [
  { id: 12345, quantity: 1, properties: { _bundle_id: "abc" } },
  { id: 67890, quantity: 1, properties: { _bundle_id: "abc" } }
]

BƯỚC 2: JSON.stringify() chuyển object → chuỗi text:
─────────────────────────────────────────────────────
'[{"id":12345,"quantity":1,"properties":{"_bundle_id":"abc"}},{"id":67890,"quantity":1,"properties":{"_bundle_id":"abc"}}]'

BƯỚC 3: Server ghép chuỗi này vào HTML template:
─────────────────────────────────────────────────
Code trên server (template literal):
  return liquid(`
    <script>
      var bundleItems = ${JSON.stringify(cartItems)};
    </script>
  `);

BƯỚC 4: HTML gửi đến trình duyệt trông như thế này:
─────────────────────────────────────────────────────
  <script>
    var bundleItems = [{"id":12345,"quantity":1,"properties":{"_bundle_id":"abc"}},{"id":67890,"quantity":1,"properties":{"_bundle_id":"abc"}}];
  </script>

BƯỚC 5: Trình duyệt chạy <script>, biến bundleItems giờ là 1 array JS thật
──────────────────────────────────────────────────────────────────────────────
  bundleItems[0].id       → 12345
  bundleItems[0].quantity → 1
```

**Tóm lại:** Server "nhúng" data vào giữa code JavaScript trong HTML. Khi trình duyệt nhận HTML và chạy `<script>`, data đó trở thành biến JS thật. Đây là kỹ thuật phổ biến khi không có framework (React, Vue) — gọi là **server-side data injection**.

**So sánh với React:** Trong React, bạn dùng `useLoaderData()` để nhận data từ server. Ở đây không có React, nên phải "nhét" data trực tiếp vào HTML.

```javascript
function addBundleToCart() {
  // 1. Disable nút, đổi text thành "Adding..."
  btn.disabled = true;

  // 2. Nhân quantity theo số lượng user chọn
  var items = bundleItems.map(function(item) {
    return {
      id: item.id,
      quantity: item.quantity * qty,  // nếu user chọn qty=2, mỗi SP x2
      properties: item.properties     // giữ nguyên _bundle_id
    };
  });

  // 3. Gọi Shopify Cart API
  fetch('/cart/add.js', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: items })
  })
  .then(function(res) {
    if (!res.ok) throw new Error('Failed');
    // 4. Đổi text thành "Added to Cart ✓"
    // 5. Cập nhật cart count trên header
    fetch('/cart.js').then(...)
  });
}
```

**Tại sao dùng vanilla JS?** Vì đây là HTML thuần trả qua Liquid, không có React/bundler. Dùng `function` thay vì arrow function để tương thích trình duyệt cũ.

---

## PHẦN 2: TỰ ĐỘNG GIẢM GIÁ

### Flow tổng thể

```
Khách Add to Cart          Shopify Cart          Checkout
     │                         │                     │
     │  POST /cart/add.js      │                     │
     │  items: [               │                     │
     │    {id: 123, qty: 1,    │                     │
     │     properties: {       │                     │
     │       _bundle_id:"abc"  │  ← nhãn bundle     │
     │     }}                  │                     │
     │  ]                      │                     │
     └─────────────────────────┘                     │
                                                     │
                               Shopify gọi Function ─┘
                                        │
                          ┌─────────────┘
                          ▼
              cart_lines_discounts_generate_run.js
              1. Đọc _bundle_id từ cart line
              2. Đọc metafield "bundles" từ product
              3. Tìm bundle config → tính discount
              4. Trả về: "giảm $X cho line A, $Y cho line B"
                          │
                          ▼
              Shopify áp dụng giảm giá tại checkout
```

#### "Shopify gọi Function" — cơ chế hoạt động chi tiết

Đây là phần nhiều người mới bị confused nhất. Hãy hiểu thế này:

**Shopify Functions KHÔNG phải API mà app gọi.** App KHÔNG chủ động gọi function. Thay vào đó, Shopify tự động gọi function khi cần.

Hãy tưởng tượng function như một **nhân viên tính giá** ngồi trong kho của Shopify:

```
Bình thường (không có function):
─────────────────────────────────
Khách vào checkout → Shopify tự tính giá → hiển thị

Có function:
─────────────────────────────────
Khách vào checkout
    → Shopify kiểm tra: "Có Automatic Discount nào đang active không?"
    → Tìm thấy: "Bundle Discount" (ta tạo ở Bước 8)
    → Discount đó trỏ tới function "bundle-discount"
    → Shopify gọi function đó, truyền vào data cart
    → Function trả về: "Giảm $30 cho SP_A, giảm $60 cho SP_B"
    → Shopify áp dụng giảm giá → hiển thị cho khách
```

**Thứ tự sự kiện cụ thể:**

```
1. App deploy function lên Shopify        (shopify app deploy)
   → Function nằm trên server Shopify, CHƯA hoạt động

2. App tạo Automatic Discount             (ensureAutomaticDiscountExists)
   → Nói với Shopify: "Khi có cart, hãy chạy function này"
   → Bây giờ function MỚI được kích hoạt

3. Khách Add to Cart
   → Cart có sản phẩm với _bundle_id

4. Khách click Checkout
   → Shopify thấy có Automatic Discount active
   → Shopify đọc file .graphql để biết cần lấy data gì
   → Shopify lấy data (cart lines, attributes, metafields)
   → Shopify gọi function, truyền data vào dưới dạng input
   → Function chạy, trả về kết quả discount
   → Shopify áp dụng discount lên giá checkout
```

**Quan trọng:** Function chạy trên **server của Shopify** (biên dịch thành WebAssembly), KHÔNG chạy trên server của app. Nó được gọi **mỗi khi** có ai đó vào checkout/cart — hàng triệu lần mỗi ngày nếu store lớn. Vì vậy Shopify yêu cầu function phải nhanh (< 5ms) và nhẹ.

---

### Bước 6: GraphQL Input — Function cần data gì?

**File: `extensions/bundle-discount/src/cart_lines_discounts_generate_run.graphql`**

```graphql
query RunInput {
  cart {
    lines {
      id
      quantity
      cost {
        subtotalAmount {
          amount
        }
      }

      # Đọc property _bundle_id từ cart line
      attribute(key: "_bundle_id") {
        value
      }

      merchandise {
        ... on ProductVariant {
          id
          product {
            # Đọc metafield chứa config bundle
            metafield(namespace: "bundles", key: "data") {
              value
            }
          }
        }
      }
    }
  }
  discount {
    discountClasses
  } # xác nhận đây là Product discount
}
```

**Ý nghĩa:** File này là "đơn đặt hàng data" — nó nói với Shopify: "Khi chạy function, hãy cung cấp cho tôi những data này."

**Tại sao cần file này?** Function chạy trên server Shopify, cách biệt với app. Nó KHÔNG thể tự gọi DB, không thể gọi API. Nó chỉ nhận data mà Shopify truyền vào. Vì vậy phải khai báo trước "tôi cần gì" qua file `.graphql` này.

**Ví dụ cụ thể — Shopify đọc file này và làm gì:**

```
File .graphql nói:                    Shopify sẽ lấy:
─────────────────                     ────────────────
cart.lines.id                      →  "gid://shopify/CartLine/abc"
cart.lines.quantity                →  2
cart.lines.cost.subtotalAmount     →  "629.95"
cart.lines.attribute("_bundle_id") →  "bundle-uuid-123"  (từ properties lúc Add to Cart)
cart.lines.merchandise.product
  .metafield("bundles","data")     →  '[ {"bundleId":"bundle-uuid-123", ...} ]'
```

Tất cả data này được gộp thành 1 object `input` rồi truyền vào function:

```javascript
// Shopify gọi function với input trông như thế này:
cartLinesDiscountsGenerateRun({
  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/abc",
        quantity: 1,
        cost: { subtotalAmount: { amount: "629.95" } },
        attribute: { value: "bundle-uuid-123" }, // ← _bundle_id
        merchandise: {
          id: "gid://shopify/ProductVariant/12345",
          product: {
            metafield: {
              value:
                '[{"bundleId":"bundle-uuid-123","discountType":"percentage","discountValue":30,...}]',
            },
          },
        },
      },
      // ... line thứ 2
    ],
  },
  discount: { discountClasses: ["PRODUCT"] },
});
```

**Nếu không khai báo `attribute(key: "_bundle_id")` trong file .graphql** → field đó sẽ không có trong input → function không biết sản phẩm nào thuộc bundle nào → không thể tính discount.

**Metafield `bundles/data` là gì?** Mỗi product trong Shopify được gắn 1 metafield chứa JSON danh sách tất cả bundle mà product đó tham gia. Metafield này được ghi vào lúc merchant save bundle (ở Phase 1, file `app.bundles.new.tsx` gọi GraphQL `productUpdate` để ghi metafield lên từng product).

```json
[
  {
    "bundleId": "abc123",
    "bundleTitle": "Pack 2",
    "discountType": "percentage",
    "discountValue": 30,
    "status": "active",
    "products": [
      { "variantId": "gid://shopify/ProductVariant/111" },
      { "variantId": "gid://shopify/ProductVariant/222" }
    ]
  }
]
```

---

### Bước 7: Logic giảm giá

**File: `extensions/bundle-discount/src/cart_lines_discounts_generate_run.js`**

Function này nhận `input` (data từ Bước 6) và phải trả về kết quả dạng: "giảm bao nhiêu $ cho cart line nào".

#### Ví dụ cụ thể từ đầu đến cuối

Giả sử khách mua bundle "Pack 2" (giảm 30%), gồm 2 sản phẩm:

- Snowboard A ($630) — variant ID: 111
- Snowboard B ($730) — variant ID: 222

**Input mà Shopify truyền vào function:**

```javascript
input = {
  cart: {
    lines: [
      {
        id: "CartLine/0",
        quantity: 1,
        cost: { subtotalAmount: { amount: "630.00" } },
        attribute: { value: "bundle-uuid-abc" }, // ← _bundle_id
        merchandise: {
          id: "gid://shopify/ProductVariant/111",
          product: {
            metafield: {
              value:
                '[{"bundleId":"bundle-uuid-abc","bundleTitle":"Pack 2","discountType":"percentage","discountValue":30,"status":"active","products":[{"variantId":"gid://shopify/ProductVariant/111"},{"variantId":"gid://shopify/ProductVariant/222"}]}]',
            },
          },
        },
      },
      {
        id: "CartLine/1",
        quantity: 1,
        cost: { subtotalAmount: { amount: "730.00" } },
        attribute: { value: "bundle-uuid-abc" }, // ← cùng _bundle_id
        merchandise: {
          id: "gid://shopify/ProductVariant/222",
          product: {
            metafield: { value: "[...]" }, // cùng data
          },
        },
      },
    ],
  },
};
```

**Bước 7.1: Nhóm cart lines theo `_bundle_id`**

```javascript
const bundleGroups = groupLinesByBundle(input.cart.lines);
// Kết quả:
// {
//   "bundle-uuid-abc": [CartLine/0, CartLine/1]   ← 2 line cùng bundle
// }
//
// Nếu khách mua 2 bundle khác nhau:
// {
//   "bundle-uuid-abc": [CartLine/0, CartLine/1],  ← bundle A
//   "bundle-uuid-xyz": [CartLine/2, CartLine/3]   ← bundle B
// }
```

**Tại sao nhóm?** Vì cart có thể chứa sản phẩm từ nhiều bundle khác nhau, hoặc sản phẩm lẻ (không thuộc bundle nào). Ta cần xử lý từng bundle riêng.

**Bước 7.2: Tìm config bundle từ metafield**

```javascript
const bundleConfig = findBundleConfig(lines, "bundle-uuid-abc");
// Hàm này:
// 1. Lấy metafield từ product đầu tiên trong group
// 2. Parse JSON: [{"bundleId":"bundle-uuid-abc","discountType":"percentage",...}]
// 3. Tìm object có bundleId === "bundle-uuid-abc"
// 4. Trả về: { bundleId, bundleTitle: "Pack 2", discountType: "percentage", discountValue: 30, products: [...] }
```

**Tại sao config nằm trong metafield mà không gọi DB?** Vì function chạy trên server Shopify, KHÔNG thể gọi DB của app. Metafield là cách duy nhất để "nhét" config vào cho function đọc.

**Bước 7.3: Kiểm tra điều kiện**

```javascript
// Bundle đã bị tắt? → bỏ qua
if (bundleConfig.status !== 'active') continue;

// Chưa đến ngày bắt đầu, hoặc đã hết hạn? → bỏ qua
if (!isWithinDateRange(bundleConfig)) continue;

// Khách có đủ sản phẩm trong cart không?
// VD: Bundle cần SP_A + SP_B, nhưng khách xóa SP_B rồi → không đủ → không giảm
const allPresent = [...requiredProducts].every(v => lineVariants.has(v));
if (!allPresent) continue;
```

**Bước 7.4: Tính discount theo tỷ lệ**

```javascript
const lineDiscounts = calculateDiscounts(lines, bundleConfig);
```

Ví dụ chi tiết:

```
Tổng giá:    $630 + $730 = $1360
Discount 30%: $1360 × 0.3 = $408

Chia theo tỷ lệ:
  CartLine/0 ($630): chiếm 630/1360 = 46.3% → giảm $408 × 46.3% = $189.00
  CartLine/1 ($730): chiếm 730/1360 = 53.7% → giảm $408 × 53.7% = $219.00

Tại sao chia theo tỷ lệ mà không chia đều?
  → Nếu chia đều: mỗi SP giảm $204. SP giá $630 giảm $204 → $426. SP giá $730 giảm $204 → $526.
  → Nhìn không công bằng: SP rẻ hơn bị giảm % nhiều hơn SP đắt.
  → Chia theo tỷ lệ: mỗi SP đều giảm đúng 30% giá gốc của nó → hợp lý hơn.
```

**Bước 7.5: Tạo candidates và trả kết quả**

```javascript
// Mỗi candidate = 1 đề xuất giảm giá cho 1 cart line
candidates = [
  {
    message: "Bundle: Pack 2", // text hiện ở checkout
    targets: [{ cartLine: { id: "CartLine/0" } }], // giảm cho line nào
    value: { fixedAmount: { amount: 189.0 } }, // giảm bao nhiêu $
  },
  {
    message: "Bundle: Pack 2",
    targets: [{ cartLine: { id: "CartLine/1" } }],
    value: { fixedAmount: { amount: 219.0 } },
  },
];

// Trả về cho Shopify
return {
  operations: [
    {
      productDiscountsAdd: {
        candidates,
        selectionStrategy: ProductDiscountSelectionStrategy.All,
      },
    },
  ],
};
```

**`selectionStrategy` — quan trọng nhất:**

```
selectionStrategy: "FIRST" (bug cũ):
  → Shopify nhận 2 candidates nhưng chỉ CHỌN 1 cái đầu tiên
  → CartLine/0 được giảm $189, CartLine/1 KHÔNG được giảm
  → Khách chỉ thấy tiết kiệm $189 thay vì $408

selectionStrategy: "ALL" (đã fix):
  → Shopify áp dụng TẤT CẢ candidates
  → CartLine/0 giảm $189, CartLine/1 giảm $219
  → Khách thấy tiết kiệm $408 — đúng!
```

**Kết quả cuối cùng tại checkout:**

```
Snowboard A:  $630.00  →  $441.00  (giảm $189.00)  "BUNDLE: PACK 2"
Snowboard B:  $730.00  →  $511.00  (giảm $219.00)  "BUNDLE: PACK 2"
──────────────────────────────────────────────────
Subtotal:     $952.00
TOTAL SAVINGS: $408.00
```

---

### Bước 8: Tạo Automatic Discount

**File: `app/utils/discount.server.ts`**

```typescript
export async function ensureAutomaticDiscountExists(admin, shopId) {
  // 1. Đã tạo discount rồi? → bỏ qua
  const shop = await prisma.shop.findUnique(...);
  if (shop?.discountAppId) return;

  // 2. Tìm function ID (mỗi app deploy tạo ra 1 function ID khác nhau)
  const functionId = await findBundleDiscountFunctionId(admin);

  // 3. Tạo Automatic Discount qua GraphQL
  //    "Tạo 1 discount tự động, dùng function này để tính giá"
  await admin.graphql(`
    mutation {
      discountAutomaticAppCreate(
        automaticAppDiscount: {
          title: "Bundle Discount"
          functionId: "${functionId}"
          discountClasses: [PRODUCT]    ← bắt buộc
          combinesWith: {               ← cho phép kết hợp với discount khác
            productDiscounts: true
            orderDiscounts: true
            shippingDiscounts: true
          }
          startsAt: "..."
        }
      ) { ... }
    }
  `);

  // 4. Lưu discount ID vào DB để lần sau không tạo lại
  await prisma.shop.update({
    where: { id: shopId },
    data: { discountAppId: discountId }
  });
}
```

**Tại sao cần Automatic Discount?**

Hãy tưởng tượng thế này:

```
Function = một bài kiểm tra (đề thi) nằm trong ngăn kéo
Automatic Discount = tờ lịch treo trên tường ghi "Hôm nay thi"

Nếu chỉ có đề thi mà không có lịch thi → không ai biết phải thi → đề nằm im trong ngăn kéo
Nếu có lịch thi trỏ tới đề thi → Shopify biết "à, phải chạy function này"
```

Cụ thể hơn:

```
BƯỚC 1: shopify app deploy
  → Upload file .js (function) lên Shopify
  → Function được lưu trên Shopify với 1 function ID
  → NHƯNG nó chưa hoạt động — Shopify chưa biết khi nào phải gọi nó

BƯỚC 2: discountAutomaticAppCreate (GraphQL mutation)
  → Tạo 1 Automatic Discount trong Shopify
  → Discount này nói: "Tôi dùng function có ID = xxx"
  → Discount có title, ngày bắt đầu, combinesWith...
  → Bây giờ mỗi khi có checkout, Shopify thấy discount này active
    → Shopify gọi function mà discount trỏ tới
    → Function chạy và trả về kết quả giảm giá

Nếu XÓA Automatic Discount → Function vẫn tồn tại nhưng KHÔNG BAO GIỜ được gọi
Nếu XÓA Function → Discount vẫn tồn tại nhưng chạy lỗi (không tìm thấy function)
```

**Tóm lại:** Deploy function = chuẩn bị code. Tạo Automatic Discount = bật công tắc để code đó chạy.

**Tại sao lưu `discountAppId` vào Shop?**

- Để tránh tạo trùng. Mỗi lần merchant save bundle, code kiểm tra: đã có ID chưa? Có rồi → skip.

---

### Bước 9: Gọi tạo discount khi save bundle

**Files: `app/routes/app.bundles.new.tsx` và `app/routes/app.bundles.$id.tsx`**

```typescript
// Trong action (xử lý form submit)
// Sau khi lưu bundle vào DB thành công:
await ensureAutomaticDiscountExists(admin, shopId);
```

Chỉ 1 dòng. Lần đầu tạo bundle → tạo discount. Lần sau → hàm kiểm tra đã có → skip.

---

## PHẦN 3: THEME EXTENSION — BUNDLE BLOCK (App Block)

### Bundle Block là gì?

Block là một **khối giao diện** mà merchant có thể **kéo thả** vào bất kỳ trang nào trong theme editor (product page, home page...). Khác với App Proxy (tạo trang mới), block **nhúng vào trang có sẵn**.

```
Trang Product trước khi có block:
┌─────────────────────────────┐
│ [Ảnh sản phẩm]  Tên SP     │
│                  $699.95    │
│                  [Add Cart] │
│                  [Buy Now]  │
│                  Mô tả...   │
└─────────────────────────────┘

Trang Product sau khi thêm bundle block:
┌─────────────────────────────┐
│ [Ảnh sản phẩm]  Tên SP     │
│                  $699.95    │
│                  [Add Cart] │
│                  [Buy Now]  │
│ ┌─────────────────────────┐ │
│ │ BUNDLE PRICE            │ │  ← Bundle Block
│ │ $1485.90  $1040.13      │ │
│ │ SAVE $445.77            │ │
│ │ ┌─────────────────────┐ │ │
│ │ │ SP A  $699.95 $489  │ │ │
│ │ │ SP B  $785.95 $550  │ │ │
│ │ └─────────────────────┘ │ │
│ │ [- 1 +] [Add to Cart]  │ │
│ └─────────────────────────┘ │
│                  Mô tả...   │
└─────────────────────────────┘
```

### Tổng quan các file

```
📁 theme-extensions/bundle-display/     ← SOURCE CODE (dev viết ở đây)
├── src/
│   ├── main.tsx              ← Entry point: mount app vào DOM
│   ├── BundleBlock.tsx       ← Component chính: UI + Add to Cart logic
│   ├── types.ts              ← TypeScript interfaces
│   ├── utils.ts              ← Hàm tính giá, parse ID
│   └── style.css             ← CSS styling
├── vite.config.ts            ← Build config
└── package.json

📁 extensions/bundle-block/              ← OUTPUT (Shopify đọc ở đây)
├── shopify.extension.toml    ← Khai báo extension với Shopify
├── blocks/
│   └── bundle-display.liquid ← Template: chỗ gắn block vào theme
├── assets/
│   ├── bundle-block.js       ← ⚡ File JS build từ source (Vite output)
│   └── bundle-block.css      ← ⚡ File CSS build từ source (Vite output)
└── locales/
    └── en.default.json       ← Translations
```

**Quan hệ giữa 2 thư mục:**

```
theme-extensions/bundle-display/src/*.tsx
         │
         │  npm run build (Vite + Preact)
         │  Preact JSX → vanilla JS, CSS → minified CSS
         ▼
extensions/bundle-block/assets/bundle-block.js + .css
         │
         │  shopify app dev / deploy
         │  Shopify đọc thư mục extensions/
         ▼
Hiển thị trên storefront
```

**Tại sao 2 thư mục?**

- `theme-extensions/` = nơi dev viết code bằng Preact/TypeScript (DX tốt)
- `extensions/` = nơi Shopify yêu cầu đặt file (chỉ chấp nhận JS/CSS thuần, không hiểu Preact/TS)
- Vite build từ thư mục 1 → output ra thư mục 2

---

### File 1: `shopify.extension.toml` — Khai báo extension

```toml
name = "bundle-block"
type = "theme"
```

Nói với Shopify: "Đây là theme extension tên bundle-block". Shopify sẽ tìm file `.liquid` trong `blocks/` và assets trong `assets/`.

---

### File 2: `bundle-display.liquid` — Cầu nối giữa Theme và JS

```liquid
{{ 'bundle-block.css' | asset_url | stylesheet_tag }}

<div id="bundle-root"></div>

<script>
  window.bundleData = {
    bundles: {{ product.metafields.bundles.data.value | json }},
    accentColor: {{ block.settings.accent_color | json }},
    maxBundles: {{ block.settings.max_bundles }}
  };
</script>

<script src="{{ 'bundle-block.js' | asset_url }}" defer></script>
```

**Giải thích từng dòng:**

```
{{ 'bundle-block.css' | asset_url | stylesheet_tag }}
```

→ Load file CSS. Shopify chuyển thành `<link href="cdn.shopify.com/.../bundle-block.css">`.

```html
<div id="bundle-root"></div>
```

→ Tạo 1 div rỗng. Preact sẽ render component vào đây (giống React's `root.render()`).

```javascript
window.bundleData = {
  bundles: {{ product.metafields.bundles.data.value | json }},
  //        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  //        Liquid đọc metafield "bundles/data" từ product đang xem
  //        và chuyển thành JSON
  accentColor: {{ block.settings.accent_color | json }},
  //             ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  //             Merchant chọn màu trong theme editor
  maxBundles: {{ block.settings.max_bundles }}
  //            ^^^^^^^^^^^^^^^^^^^^^^^^
  //            Merchant chọn số bundle tối đa hiển thị
};
```

**Đây chính là "data injection" giống proxy page**, nhưng dùng Liquid thay vì template literal:

```
Proxy page (server-side JS):
  var bundleItems = ${JSON.stringify(cartItems)};

Liquid template (Shopify render):
  window.bundleData = { bundles: {{ metafield | json }} };

Cùng mục đích: nhét data vào biến JS để code client đọc được.
```

```html
<script src="{{ 'bundle-block.js' | asset_url }}" defer></script>
```

→ Load file JS (Preact app). `defer` = chờ HTML parse xong rồi mới chạy.

**Schema settings:**

```liquid
{% schema %}
{
  "name": "Bundle Display",
  "target": "section",
  "settings": [
    { "type": "color", "id": "accent_color", "default": "#22c55e" },
    { "type": "range", "id": "max_bundles", "min": 1, "max": 10, "default": 3 }
  ]
}
{% endschema %}
```

→ Khai báo block có 2 settings mà merchant tùy chỉnh trong theme editor:

- `accent_color`: màu chủ đạo (nút, badge)
- `max_bundles`: hiện tối đa bao nhiêu bundle

---

### File 3: `types.ts` — Định nghĩa kiểu dữ liệu

```typescript
export interface BundleProduct {
  productId: string;
  variantId: string; // "gid://shopify/ProductVariant/12345"
  title: string;
  price: number;
  imageUrl: string | null;
  sku: string | null;
  quantity: number; // bao nhiêu cái của SP này trong bundle
}

export interface BundleData {
  bundleId: string;
  bundleTitle: string;
  discountType: "percentage" | "fixed" | "setPrice";
  discountValue: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  products: BundleProduct[];
}
```

Đây là shape của JSON trong metafield `bundles/data`. TypeScript dùng interface này để kiểm tra code compile time — nếu viết sai tên field sẽ báo lỗi ngay.

---

### File 4: `utils.ts` — Hàm tính toán

```typescript
// Chuyển "gid://shopify/ProductVariant/12345" → 12345
// Cart API cần numeric ID
export function parseVariantId(gid: string): number | string {
  const match = gid.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : gid;
}

// Tính giá (giống proxy-helpers.server.ts)
export function calculatePrices(bundle: BundleData) { ... }

// Kiểm tra bundle còn active không (giống proxy-helpers.server.ts)
export function isActiveBundle(bundle: BundleData): boolean { ... }
```

**Tại sao trùng code với proxy-helpers?** Vì:

- `proxy-helpers` chạy trên server (Node.js) — import bình thường
- `utils.ts` chạy trên browser (Preact) — không thể import file server
- Hai môi trường khác nhau, phải copy logic

#### Tại sao không cần `escapeHtml` và `buildCartItems`?

**`escapeHtml` — không cần vì Preact tự escape:**

```
Proxy page (ghép HTML thủ công):
  return `<h3>${bundle.title}</h3>`
  → Nếu title = "<script>hack</script>" → trình duyệt chạy script
  → CẦN escapeHtml() để ngăn

Theme block (dùng Preact JSX):
  return <span>{bp.title}</span>
  → Preact tự động escape text content khi render
  → "<script>hack</script>" sẽ hiện đúng text, KHÔNG chạy script
  → KHÔNG CẦN escapeHtml()
```

Đây là lợi thế lớn của framework (React/Preact) so với ghép HTML string: **XSS protection tự động**.

**`buildCartItems` — không cần vì logic nằm ngay trong `handleAddToCart`:**

```typescript
// Proxy page cần tách riêng vì:
// 1. buildCartItems() chạy trên SERVER, chuẩn bị data
// 2. Inject data vào biến JS
// 3. Client JS đọc biến và gửi đi
// → 2 bước riêng biệt, cần hàm riêng

// Theme block không cần vì:
// 1. Data đã có sẵn trong props (bundle.products)
// 2. Build items ngay trong handleAddToCart
// 3. Gửi đi luôn
// → 1 bước duy nhất, không cần tách hàm
const items = bundle.products.map((p) => ({
  id: parseVariantId(p.variantId),
  quantity: (p.quantity || 1) * qty,
  properties: { _bundle_id: bundle.bundleId },
}));
```

#### Phân biệt code Server vs Client

```
┌─────────────────────────────────────────────────────────┐
│ SERVER (Node.js)                                         │
│ Chạy trên máy chủ, có quyền truy cập DB, API bí mật     │
│                                                          │
│ File nhận biết: có đuôi .server.ts hoặc nằm trong       │
│ app/routes/, app/utils/*.server.ts                       │
│                                                          │
│ Ví dụ:                                                   │
│ - proxy-helpers.server.ts  → đọc DB, ghép HTML           │
│ - discount.server.ts       → gọi Shopify Admin API       │
│ - app.bundles.new.tsx      → xử lý form, lưu DB          │
│                                                          │
│ Có thể: đọc DB, gọi API bí mật, dùng env secrets         │
│ KHÔNG thể: thao tác DOM, lắng nghe click, hiện UI        │
├─────────────────────────────────────────────────────────┤
│ CLIENT (Browser)                                         │
│ Chạy trên trình duyệt khách hàng                         │
│                                                          │
│ File nhận biết: nằm trong theme-extensions/src/           │
│ hoặc trong <script> tag                                   │
│                                                          │
│ Ví dụ:                                                   │
│ - BundleBlock.tsx  → render UI, xử lý click              │
│ - utils.ts         → tính giá (trên browser)             │
│ - main.tsx         → mount Preact app                     │
│                                                          │
│ Có thể: thao tác DOM, lắng nghe event, gọi fetch         │
│ KHÔNG thể: đọc DB, dùng env secrets, import file server  │
└─────────────────────────────────────────────────────────┘
```

---

### File 5: `main.tsx` — Entry point

```tsx
declare global {
  interface Window {
    bundleData?: {
      bundles: BundleData[];
      accentColor: string;
      maxBundles: number;
    };
  }
}
```

#### `declare global` có tác dụng gì?

TypeScript mặc định không biết `window.bundleData` tồn tại. Nếu viết `window.bundleData` mà không khai báo, TypeScript sẽ báo lỗi: "Property 'bundleData' does not exist on type 'Window'".

`declare global` nói với TypeScript: "Tôi biết `window` có thêm field `bundleData` với kiểu dữ liệu như thế này — hãy cho phép tôi dùng nó."

```
Không có declare global:
  window.bundleData   → ❌ TypeScript error: Property 'bundleData' does not exist

Có declare global:
  window.bundleData   → ✅ TypeScript biết nó là { bundles: BundleData[], ... }
  window.bundleData.bundles[0].bundleId  → ✅ autocomplete hoạt động
```

**Quan trọng:** `declare global` KHÔNG tạo biến. Nó chỉ "khai báo kiểu" cho TypeScript. Biến thật sự được tạo bởi Liquid trong file `.liquid`:
```javascript
window.bundleData = { bundles: {{ metafield | json }}, ... };
```

```tsx
function App() {
  const data = window.bundleData; // đọc data từ Liquid inject
  if (!data?.bundles?.length) return null; // không có bundle → không render gì

  const activeBundles = data.bundles
    .filter(isActiveBundle) // lọc bundle active + trong date range
    .slice(0, data.maxBundles); // giới hạn theo setting merchant

  return (
    <>
      {activeBundles.map((bundle) => (
        <BundleBlock bundle={bundle} accentColor={data.accentColor} />
      ))}
    </>
  );
}

const root = document.getElementById("bundle-root"); // div từ .liquid
if (root) {
  render(<App />, root); // Preact mount vào DOM
}
```

#### Lọc bundle bằng JS có vấn đề hiệu suất không?

**Không đáng lo.** Lý do:

```
Số lượng bundle trên 1 product thường rất ít:
  - Product A tham gia 1-5 bundle → filter 5 phần tử
  - Ngay cả 100 bundle → filter vẫn < 1ms
  - Đây là O(n) với n rất nhỏ → không có bottleneck

So sánh: React Virtual DOM reconciliation phức tạp gấp 1000 lần
         mà vẫn chạy mượt. Filter 5 items không đáng nhắc tới.
```

**Tuy nhiên**, nếu lọc trên server (Liquid) thì tốt hơn vì:
- Không gửi data thừa (bundle inactive) xuống browser
- Giảm payload size

Nhưng Liquid không có filter phức tạp (check date range), nên lọc trên JS là hợp lý.

#### App khác xử lý như nào?

```
Cách 1 (app nhỏ, như mình): Metafield + Client-side filter
  → Ghi tất cả bundle data vào metafield
  → Client JS đọc và lọc
  → Ưu: đơn giản, không cần backend call
  → Nhược: data có thể stale nếu merchant sửa bundle mà metafield chưa update

Cách 2 (app trung bình): App Proxy API
  → Block gọi AJAX đến /a/api/bundles?product_id=xxx
  → Server lọc trên DB, trả JSON
  → Ưu: luôn mới nhất, lọc chính xác
  → Nhược: thêm 1 network request, chậm hơn

Cách 3 (app lớn như Shopify Bundles): Shopify native
  → Dùng Shopify's built-in bundle system (Metaobjects + Functions)
  → Không cần metafield thủ công
  → Ưu: tích hợp sâu, hiệu suất tốt nhất
  → Nhược: ít tùy biến, phụ thuộc Shopify roadmap
```

**Flow:**

```
1. Shopify render bundle-display.liquid
2. Liquid inject data vào window.bundleData
3. Browser load bundle-block.js
4. main.tsx chạy → tìm #bundle-root → render <App />
5. App đọc window.bundleData → lọc active → render BundleBlock cho mỗi bundle
```

---

### File 6: `BundleBlock.tsx` — Component chính

#### Phần 1: State và tính giá

```tsx
export function BundleBlock({ bundle, accentColor }: Props) {
  const [qty, setQty] = useState(1);           // số lượng bundle user chọn
  const [status, setStatus] = useState("idle"); // trạng thái nút: idle/adding/added/error

  const { totalPrice, discountAmount, finalPrice } = calculatePrices(bundle);
```

#### Phần 2: Add to Cart + Refresh cart drawer (Dawn theme)

```tsx
const handleAddToCart = async (e: Event) => {
  e.preventDefault();      // ngăn form submit mặc định
  e.stopPropagation();     // ngăn event lan ra form product của theme
  setStatus("adding");     // đổi nút thành "Adding..."

  // Chuẩn bị items: mỗi SP trong bundle = 1 item
  const items = bundle.products.map((p) => ({
    id: parseVariantId(p.variantId),           // numeric ID
    quantity: (p.quantity || 1) * qty,          // qty trong bundle × qty user chọn
    properties: { _bundle_id: bundle.bundleId }, // nhãn bundle cho discount function
  }));
```

#### `properties: { _bundle_id: bundle.bundleId }` — là gì?

Shopify Cart API cho phép gắn **line item properties** vào mỗi sản phẩm khi add to cart. Đây là key-value pairs tùy ý, lưu cùng sản phẩm trong cart.

```
Ví dụ: Khách add 2 SP từ bundle "Pack 2" (bundleId = "abc-123"):

Cart sẽ chứa:
  Line 1: Snowboard A, qty: 1, properties: { _bundle_id: "abc-123" }
  Line 2: Snowboard B, qty: 1, properties: { _bundle_id: "abc-123" }

Nếu khách add SP lẻ (không qua bundle block):
  Line 3: Jacket C, qty: 1, properties: {}  ← không có _bundle_id
```

**Ý nghĩa:**
- `_bundle_id` là **"nhãn dán"** gắn vào sản phẩm trong cart
- Discount function đọc nhãn này để biết: "SP nào thuộc bundle nào"
- Nếu không có nhãn → function bỏ qua → không giảm giá
- Dấu `_` đầu tiên = convention: property bắt đầu bằng `_` sẽ **ẩn** trên storefront (khách không thấy), nhưng vẫn có trong cart data

```
_bundle_id → ẩn (khách không thấy trên cart page)
Gift Message → hiện (khách thấy "Gift Message: Happy Birthday!")
```

#### Nếu là theme khác (không phải Dawn) thì sao?

Code Add to Cart (`/cart/add.js`) hoạt động với **mọi theme** — đây là Shopify Cart API chuẩn.

Phần khác nhau là **refresh cart drawer** sau khi add:

```
Dawn theme:
  → <cart-drawer> custom element
  → Section ID: "cart-drawer"
  → Mở drawer: class "active" + attribute "open" + <details open>
  → Bubble: .cart-count-bubble > span[aria-hidden]

Refresh theme:
  → <cart-drawer> với structure khác
  → Section ID có thể là "cart-drawer" hoặc "mini-cart"
  → Mở drawer: khác class names

Debut / Minimal / custom theme:
  → Có thể dùng .cart-drawer (class, không phải custom element)
  → Hoặc redirect thẳng đến /cart (không có drawer)
  → Section ID hoàn toàn khác

Nếu theme KHÔNG phải Dawn, cần:
1. Inspect DOM để tìm cart drawer element + section ID
2. Sửa selectors trong BundleBlock.tsx cho phù hợp
3. Hoặc dùng fallback: redirect đến /cart sau khi add
```

**Code hiện tại chỉ hỗ trợ Dawn.** Để hỗ trợ nhiều theme, cần thêm logic detect theme hoặc cung cấp settings cho merchant chọn.

**Gọi Shopify Cart API:**

```tsx
const res = await fetch("/cart/add.js", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ items }),
});
```

#### Tại sao dùng REST API (`/cart/add.js`) mà không phải GraphQL?

Shopify có **2 loại API hoàn toàn khác nhau** cho 2 mục đích khác nhau:

```
┌─────────────────────────────────────────────────────────┐
│ 1. Admin API (GraphQL)                                   │
│    URL: https://store.myshopify.com/admin/api/graphql     │
│    Ai dùng: App (server-side), cần authentication         │
│    Làm gì: Quản lý products, orders, discounts...         │
│    Ví dụ: discountAutomaticAppCreate, productUpdate       │
│    Gọi từ: Server (app.bundles.new.tsx, discount.server)  │
│                                                           │
│    → Cần access token, chỉ merchant/app mới gọi được      │
│    → KHÔNG gọi được từ browser khách hàng                  │
├─────────────────────────────────────────────────────────┤
│ 2. Ajax API (REST)                                       │
│    URL: /cart/add.js, /cart.js, /cart/change.js            │
│    Ai dùng: Theme, browser (client-side), KHÔNG cần auth  │
│    Làm gì: Thao tác cart (add, update, remove)             │
│    Ví dụ: thêm SP vào cart, lấy cart count                 │
│    Gọi từ: Browser (BundleBlock.tsx, theme JS)             │
│                                                           │
│    → Không cần token, khách hàng nào cũng gọi được         │
│    → CHỈ có thể thao tác cart, không quản lý store          │
└─────────────────────────────────────────────────────────┘
```

**Tại sao cart dùng REST mà không phải GraphQL?**

```
1. Cart API chạy trên BROWSER của khách hàng
   → Không có access token
   → Không thể gọi Admin GraphQL API

2. /cart/add.js là API dành riêng cho storefront
   → Shopify thiết kế nó cho theme dùng
   → Mọi theme (Dawn, Debut...) đều dùng API này
   → Đơn giản: 1 endpoint, POST JSON, xong

3. Storefront API (GraphQL) cũng có thể thao tác cart
   → Nhưng cần Storefront Access Token
   → Phức tạp hơn (mutations, cart ID management)
   → Overkill cho việc đơn giản là "thêm SP vào cart"
```

**Tài liệu:**
- Ajax API: `shopify.dev/docs/api/ajax` → mục Cart
- Các endpoint: `/cart/add.js`, `/cart.js`, `/cart/change.js`, `/cart/update.js`, `/cart/clear.js`
- Section Rendering API: `shopify.dev/docs/api/ajax/section-rendering`

**Refresh cart drawer (Dawn-specific):**

```tsx
// 1. Lấy cart count mới
const cartRes = await fetch("/cart.js");
const cart = await cartRes.json();

// 2. Lấy HTML mới cho cart-drawer và cart-notification
//    Section Rendering API: Shopify render lại section với data mới nhất
const sectionRes = await fetch("/?sections=cart-drawer,cart-notification");
const sections = await sectionRes.json();
//    sections = {
//      "cart-drawer": "<cart-drawer>...HTML mới với đúng số lượng...</cart-drawer>",
//      "cart-notification": "<cart-notification>...</cart-notification>"
//    }
```

**Tại sao dùng Section Rendering API?**

```
Cách 1 (không dùng): Reload cả trang
  → Chậm, UX tệ

Cách 2 (không dùng): Tự build HTML bằng JS
  → Phải tự viết lại toàn bộ template cart drawer → dễ sai, khó maintain

Cách 3 (đang dùng): Section Rendering API
  → Nhờ Shopify render lại đúng section cart-drawer
  → Shopify dùng chính template Liquid của theme → HTML luôn đúng
  → Chỉ cần replace innerHTML → cart drawer luôn khớp theme
```

**Replace nội dung cart drawer:**

```tsx
const cartDrawer = document.querySelector("cart-drawer");
const drawerHtml = sections["cart-drawer"];
if (drawerHtml && cartDrawer) {
  // Parse HTML string thành document
  const parser = new DOMParser();
  const doc = parser.parseFromString(drawerHtml, "text/html");
  const newDrawer = doc.querySelector("cart-drawer");

  // Thay nội dung BÊN TRONG (không thay element gốc)
  if (newDrawer) {
    cartDrawer.innerHTML = newDrawer.innerHTML;
  }
  //  ⚠️ Dùng innerHTML (không phải outerHTML)
  //  outerHTML = thay cả element → mất reference → lần sau không tìm được
  //  innerHTML = chỉ thay nội dung → element gốc vẫn còn → luôn hoạt động

  // Mở cart drawer (Dawn dùng class + attribute)
  cartDrawer.classList.add("active"); // trigger CSS animation slide-in
  cartDrawer.setAttribute("open", ""); // custom element attribute
  const details = cartDrawer.querySelector("details");
  if (details) details.setAttribute("open", ""); // Dawn wraps trong <details>
  document.body.classList.add("overflow-hidden"); // lock scroll body
}
```

**Cập nhật cart count bubble trên header:**

```tsx
// Bubble là phần số nhỏ trên icon giỏ hàng: 🛒(3)
// Trong Dawn DOM:
// <div class="cart-count-bubble">
//   <span aria-hidden="true">3</span>           ← hiển thị
//   <span class="visually-hidden">3 items</span> ← screen reader
// </div>

const bubble = document.querySelector(".cart-count-bubble");
if (bubble) {
  const count = cart.item_count;
  const ariaSpan = bubble.querySelector("span[aria-hidden='true']");
  const visualSpan = bubble.querySelector("span.visually-hidden");
  if (ariaSpan) ariaSpan.textContent = String(count);
  if (visualSpan)
    visualSpan.textContent = `${count} item${count === 1 ? "" : "s"}`;
}
```

**Tại sao không dùng Section Rendering cho bubble?** Vì `cart-count-bubble` nằm trong header section, không phải section riêng. Fetch section header sẽ replace quá nhiều, dễ gây bug. Đơn giản hơn: lấy `item_count` từ `/cart.js` rồi update text trực tiếp.

#### Phần 3: UI render (JSX)

```tsx
return (
  <div className="bundle-block" style={{ "--bundle-accent": accentColor }}>
    {/* Giá bundle */}
    <div className="bundle-block__price-header">
      BUNDLE PRICE $699.95 (gạch) $489.97 (đậm) SAVE $209.98
    </div>

    {/* Danh sách sản phẩm trong bundle */}
    <div className="bundle-block__products">
      INCLUDED IN THIS BUNDLE — 2 Items
      {bundle.products.map((bp) => (
        <div>[img] Tên SP $699.95 (gạch) SKU $489.97 (đậm) ● In Stock</div>
      ))}
    </div>

    {/* Nút chọn số lượng + Add to Cart */}
    <div className="bundle-block__actions">
      [- qty +] [🛒 Add to Cart • $489.97]
    </div>
  </div>
);
```

**`--bundle-accent` là gì?** CSS custom property (CSS variable). Merchant chọn màu trong theme editor → Liquid truyền vào Preact → Preact đặt làm CSS variable → CSS dùng `var(--bundle-accent)` cho nút, badge, text.

---

### File 7: `vite.config.ts` — Build configuration

```typescript
export default defineConfig(({ mode }) => ({
  plugins: [preact()], // plugin chuyển Preact JSX → JS
  build: {
    outDir: getOutputDir(mode, __dirname), // → extensions/bundle-block/assets/
    emptyOutDir: false, // không xóa file cũ trong thư mục
    rollupOptions: {
      input: { "bundle-block": "./src/main.tsx" }, // file đầu vào
      output: {
        entryFileNames: "bundle-block.js", // tên file JS output
        assetFileNames: "bundle-block.css", // tên file CSS output
      },
    },
  },
}));
```

**Build pipeline:**

```
main.tsx (import BundleBlock, utils, style.css)
    │
    │  Vite + @preact/preset-vite
    │  1. TypeScript → JavaScript
    │  2. Preact JSX → createElement calls
    │  3. Tree-shake: bỏ code không dùng
    │  4. Minify: nén code
    │  5. Bundle: gộp tất cả thành 1 file
    ▼
extensions/bundle-block/assets/
├── bundle-block.js   (18KB, chứa Preact runtime + component + utils)
└── bundle-block.css  (3.5KB, minified CSS)
```

---

### Flow hoàn chỉnh: Từ lúc deploy đến lúc khách mua

```
1. Dev viết code Preact → npm run build → output ra extensions/

2. shopify app deploy → upload extensions/ lên Shopify

3. Merchant vào Theme Editor → Add block "Bundle Display" vào product page

4. Khách vào product page:
   a. Shopify render bundle-display.liquid
   b. Liquid đọc product.metafields.bundles.data → inject vào window.bundleData
   c. Browser load bundle-block.js
   d. Preact render BundleBlock component vào #bundle-root
   e. Khách thấy bundle UI với giá, sản phẩm, nút Add to Cart

5. Khách bấm Add to Cart:
   a. POST /cart/add.js với items + _bundle_id
   b. Fetch /?sections=cart-drawer,cart-notification → lấy HTML mới
   c. Replace innerHTML của cart-drawer → hiện đúng số lượng + giá
   d. Update cart-count-bubble → hiện đúng tổng số items
   e. Mở cart drawer (slide-in animation)

6. Khách checkout:
   a. Shopify thấy Automatic Discount active
   b. Chạy discount function
   c. Function đọc _bundle_id → tìm bundle config → tính discount
   d. Checkout hiện giá đã giảm
```

---

## Mối liên hệ giữa TẤT CẢ các file

```
MERCHANT tạo bundle trong Admin
         │
         ▼
app.bundles.new.tsx ──────────────────────────┐
  │  1. Lưu bundle vào DB (Prisma)            │
  │  2. Ghi metafield lên product (GraphQL)    │
  │  3. ensureAutomaticDiscountExists()        │
  │                                            ▼
  │                              discount.server.ts
  │                                Tạo Automatic Discount
  │                                trỏ tới function
  │                                            │
  ▼                                            ▼
prisma DB                      Shopify (discount + function)
  │                                            │
  │  KHÁCH vào product page                    │
  │         │                                  │
  │         ▼                                  │
  │  bundle-display.liquid                     │
  │    Đọc product metafield → inject data     │
  │         │                                  │
  │         ▼                                  │
  │  bundle-block.js (Preact)                  │
  │    Render BundleBlock component             │
  │    ├── types.ts: data interfaces           │
  │    ├── utils.ts: tính giá, parse ID        │
  │    └── style.css: styling                  │
  │         │                                  │
  │  Khách click Add to Cart                   │
  │         │                                  │
  │         ▼                                  │
  │  /cart/add.js (Shopify Cart API)           │
  │    items có property _bundle_id            │
  │         │                                  │
  │  Cart drawer refresh                       │
  │    /?sections=cart-drawer                   │
  │         │                                  │
  │  Khách vào Checkout                        │
  │         │                                  │
  │         ▼                                  │
  │  Shopify chạy Function ◄───────────────────┘
  │         │
  │         ▼
  │  cart_lines_discounts_generate_run.js
  │    Đọc _bundle_id → đọc metafield
  │    → tính discount → trả kết quả
  │         │
  │         ▼
  │  Checkout hiển thị giá đã giảm
```

---

## Tóm tắt theo vai trò từng file

| File                                        | Vai trò                                    | Khi nào chạy                   |
| ------------------------------------------- | ------------------------------------------ | ------------------------------ |
| `shopify.extension.toml`                    | Khai báo theme extension                   | Khi deploy                     |
| `bundle-display.liquid`                     | Template: inject data + load JS/CSS        | Shopify render product page    |
| `main.tsx`                                  | Entry point: mount Preact app              | Browser load JS                |
| `BundleBlock.tsx`                           | Component: UI + Add to Cart + cart refresh | User tương tác                 |
| `types.ts`                                  | TypeScript interfaces                      | Compile time                   |
| `utils.ts`                                  | Tính giá, parse variant ID, check active   | Runtime                        |
| `style.css`                                 | Styling cho block                          | Browser render                 |
| `vite.config.ts`                            | Build Preact → vanilla JS                  | Dev chạy `npm run build`       |
| `discount.server.ts`                        | Tạo Automatic Discount 1 lần               | Merchant save bundle lần đầu   |
| `cart_lines_discounts_generate_run.graphql` | Khai báo data cần cho function             | Shopify đọc khi setup function |
| `cart_lines_discounts_generate_run.js`      | Logic tính discount                        | Mỗi khi có cart → checkout     |
