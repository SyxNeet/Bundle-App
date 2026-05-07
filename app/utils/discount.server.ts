import prisma from "../db.server";
import type { AdminGraphQL } from "./types.server";

const FIND_FUNCTION = `#graphql
  query {
    shopifyFunctions(first: 25) {
      nodes {
        id
        title
        apiType
      }
    }
  }
`;

const CREATE_DISCOUNT = `#graphql
  mutation discountAutomaticAppCreate($automaticAppDiscount: DiscountAutomaticAppInput!) {
    discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
      userErrors { field message }
      automaticAppDiscount { discountId }
    }
  }
`;

async function findBundleDiscountFunctionId(
  admin: AdminGraphQL,
): Promise<string | null> {
  const res = await admin.graphql(FIND_FUNCTION);
  const json = await res.json();
  const fn = json.data?.shopifyFunctions?.nodes?.find(
    (f: any) => f.apiType === "discount" && f.title === "Bundle Discount",
  );
  return fn?.id ?? null;
}

export async function ensureAutomaticDiscountExists(
  admin: AdminGraphQL,
  shopId: string,
): Promise<void> {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { discountAppId: true },
  });

  if (shop?.discountAppId) return;

  const functionId = await findBundleDiscountFunctionId(admin);
  if (!functionId) {
    console.error("Bundle Discount function not found — is the app deployed?");
    return;
  }

  const res = await admin.graphql(CREATE_DISCOUNT, {
    variables: {
      automaticAppDiscount: {
        title: "Bundle Auto Discount",
        functionId,
        startsAt: new Date().toISOString(),
        discountClasses: ["PRODUCT"],
        combinesWith: {
          orderDiscounts: true,
          productDiscounts: true,
          shippingDiscounts: true,
        },
      },
    },
  });

  const json = await res.json();
  const { userErrors, automaticAppDiscount } =
    json.data.discountAutomaticAppCreate;

  if (userErrors?.length) {
    console.error("[discount] Failed to create automatic discount:", userErrors);
    return;
  }

  await prisma.shop.update({
    where: { id: shopId },
    data: { discountAppId: automaticAppDiscount.discountId },
  });
}
