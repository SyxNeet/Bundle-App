-- CreateTable
CREATE TABLE "Shop" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "Shop_shop_key" ON "Shop"("shop");

-- Insert a placeholder shop for existing bundles (will be replaced on next auth)
INSERT INTO "Shop" ("id", "shop") VALUES ('placeholder-shop', 'dev-store.myshopify.com');

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Bundle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL DEFAULT 'placeholder-shop',
    "title" TEXT NOT NULL,
    "internalRef" TEXT,
    "tags" TEXT,
    "description" TEXT,
    "discountType" TEXT NOT NULL,
    "discountValue" REAL NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "startDate" DATETIME,
    "endDate" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "Bundle_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Bundle" ("id", "shopId", "title", "internalRef", "tags", "description", "discountType", "discountValue", "status", "startDate", "endDate", "createdAt", "updatedAt")
SELECT "id", 'placeholder-shop', "title", "internalRef", "tags", "description", "discountType", "discountValue", "status", "startDate", "endDate", "createdAt", "updatedAt" FROM "Bundle";
DROP TABLE "Bundle";
ALTER TABLE "new_Bundle" RENAME TO "Bundle";
CREATE INDEX "Bundle_shopId_idx" ON "Bundle"("shopId");

CREATE TABLE "new_BundleProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bundleId" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "shopifyVariantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sku" TEXT,
    "price" REAL NOT NULL,
    "imageUrl" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL,
    CONSTRAINT "BundleProduct_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_BundleProduct" ("id", "bundleId", "shopifyProductId", "shopifyVariantId", "title", "sku", "price", "imageUrl", "position")
SELECT "id", "bundleId", "shopifyProductId", "shopifyVariantId", "title", "sku", "price", "imageUrl", "position" FROM "BundleProduct";
DROP TABLE "BundleProduct";
ALTER TABLE "new_BundleProduct" RENAME TO "BundleProduct";
CREATE INDEX "BundleProduct_bundleId_idx" ON "BundleProduct"("bundleId");
CREATE INDEX "BundleProduct_shopifyProductId_idx" ON "BundleProduct"("shopifyProductId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
