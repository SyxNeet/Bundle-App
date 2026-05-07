import prisma from "../db.server";

export async function getShopId(session: { shop: string }): Promise<string> {
  const shop = await prisma.shop.upsert({
    where: { shop: session.shop },
    update: { updatedAt: new Date() },
    create: { shop: session.shop },
    select: { id: true },
  });
  return shop.id;
}
