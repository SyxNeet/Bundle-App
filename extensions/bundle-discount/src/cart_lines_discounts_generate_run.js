import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  if (!input.cart.lines.length) {
    return { operations: [] };
  }

  const hasProductDiscountClass = input.discount.discountClasses.includes(
    DiscountClass.Product,
  );
  if (!hasProductDiscountClass) {
    return { operations: [] };
  }

  const bundleGroups = groupLinesByBundle(input.cart.lines);
  const candidates = [];

  for (const [bundleId, lines] of Object.entries(bundleGroups)) {
    const bundleConfig = findBundleConfig(lines, bundleId);
    if (!bundleConfig) continue;
    if (bundleConfig.status !== 'active') continue;
    if (!isWithinDateRange(bundleConfig)) continue;

    const requiredProducts = new Set(
      bundleConfig.products.map((p) => p.variantId),
    );
    const lineVariants = new Set(
      lines.map((l) => l.merchandise?.id).filter(Boolean),
    );

    const allPresent = [...requiredProducts].every((v) => lineVariants.has(v));
    if (!allPresent) continue;

    const lineDiscounts = calculateDiscounts(lines, bundleConfig);
    for (const ld of lineDiscounts) {
      if (ld.amount <= 0) continue;
      candidates.push({
        message: `Bundle: ${bundleConfig.bundleTitle}`,
        targets: [{ cartLine: { id: ld.lineId } }],
        value: { fixedAmount: { amount: ld.amount } },
      });
    }
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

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
}

function groupLinesByBundle(lines) {
  const groups = {};
  for (const line of lines) {
    const bundleId = line.attribute?.value;
    if (!bundleId) continue;
    if (!groups[bundleId]) groups[bundleId] = [];
    groups[bundleId].push(line);
  }
  return groups;
}

function findBundleConfig(lines, bundleId) {
  for (const line of lines) {
    const metafieldValue = line.merchandise?.product?.metafield?.value;
    if (!metafieldValue) continue;

    try {
      const bundles = JSON.parse(metafieldValue);
      const found = bundles.find((b) => b.bundleId === bundleId);
      if (found) return found;
    } catch {
      continue;
    }
  }
  return null;
}

function isWithinDateRange(bundle) {
  const now = new Date();
  if (bundle.startDate) {
    if (new Date(bundle.startDate) > now) return false;
  }
  if (bundle.endDate) {
    if (new Date(bundle.endDate) < now) return false;
  }
  return true;
}

function calculateDiscounts(lines, bundle) {
  const totalOriginal = lines.reduce(
    (sum, l) => sum + parseFloat(l.cost.subtotalAmount.amount),
    0,
  );

  if (totalOriginal <= 0) return [];

  let totalDiscount = 0;
  switch (bundle.discountType) {
    case 'percentage':
      totalDiscount = totalOriginal * (bundle.discountValue / 100);
      break;
    case 'fixed':
      totalDiscount = Math.min(bundle.discountValue, totalOriginal);
      break;
    case 'setPrice':
      totalDiscount = Math.max(0, totalOriginal - bundle.discountValue);
      break;
    default:
      return [];
  }

  if (totalDiscount <= 0) return [];

  return lines.map((line) => {
    const lineAmount = parseFloat(line.cost.subtotalAmount.amount);
    const proportion = lineAmount / totalOriginal;
    return {
      lineId: line.id,
      amount: parseFloat((totalDiscount * proportion).toFixed(2)),
    };
  });
}
