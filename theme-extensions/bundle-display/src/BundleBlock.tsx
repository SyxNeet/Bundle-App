import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { BundleData } from "./types";
import { calculatePrices, parseVariantId } from "./utils";

function refreshCartDrawer(
  sections: Record<string, string>,
  parser: DOMParser,
) {
  const cartDrawer = document.querySelector("cart-drawer");
  const drawerHtml = sections["cart-drawer"];
  if (!drawerHtml || !cartDrawer) return;

  const doc = parser.parseFromString(drawerHtml, "text/html");
  const newDrawer = doc.querySelector("cart-drawer");
  if (newDrawer) cartDrawer.innerHTML = newDrawer.innerHTML;

  cartDrawer.classList.toggle("is-empty", !doc.querySelector(".cart-item"));
  cartDrawer.classList.add("active");
  cartDrawer.setAttribute("open", "");
  const details = cartDrawer.querySelector("details");
  if (details) details.setAttribute("open", "");
  document.body.classList.add("overflow-hidden");
}

function refreshCartNotification(
  sections: Record<string, string>,
  parser: DOMParser,
) {
  const notifHtml = sections["cart-notification"];
  if (!notifHtml) return;

  const notif = document.querySelector("cart-notification");
  if (!notif) return;

  const doc = parser.parseFromString(notifHtml, "text/html");
  const newNotif = doc.querySelector("cart-notification");
  if (newNotif) notif.innerHTML = newNotif.innerHTML;
  notif.setAttribute("open", "");
}

function updateCartBubble(itemCount: number) {
  const bubble = document.querySelector(".cart-count-bubble");
  if (!bubble) return;

  const ariaSpan = bubble.querySelector("span[aria-hidden='true']");
  const visualSpan = bubble.querySelector("span.visually-hidden");
  if (ariaSpan) ariaSpan.textContent = String(itemCount);
  if (visualSpan)
    visualSpan.textContent = `${itemCount} item${itemCount === 1 ? "" : "s"}`;
}

interface Props {
  bundle: BundleData;
  accentColor: string;
}

export function BundleBlock({ bundle, accentColor }: Props) {
  const [qty, setQty] = useState<number>(1);
  const [status, setStatus] = useState<"idle" | "adding" | "added" | "error">(
    "idle",
  );

  const { totalPrice, discountAmount, finalPrice } = calculatePrices(bundle);

  const handleAddToCart = async (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    setStatus("adding");

    const items = bundle.products.map((p) => ({
      id: parseVariantId(p.variantId),
      quantity: (p.quantity || 1) * qty,
      properties: { _bundle_id: bundle.bundleId },
    }));

    try {
      const res = await fetch("/cart/add.js", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.description || "Failed to add to cart");
      }

      const [cartRes, sectionRes] = await Promise.all([
        fetch("/cart.js"),
        fetch("/?sections=cart-drawer,cart-notification"),
      ]);
      const cart = await cartRes.json();
      const sections = await sectionRes.json();
      const parser = new DOMParser();

      refreshCartDrawer(sections, parser);
      refreshCartNotification(sections, parser);
      updateCartBubble(cart.item_count);

      setStatus("added");
      setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("error");
    }
  };

  const btnText =
    status === "adding"
      ? "Adding..."
      : status === "added"
        ? "Added to Cart ✓"
        : status === "error"
          ? "Error — Try Again"
          : "Add to Cart";

  const style = { "--bundle-accent": accentColor } as JSX.CSSProperties;

  return (
    <div className="bundle-block" style={style}>
      <div className="bundle-block__price-header">
        <span className="bundle-block__label">BUNDLE PRICE</span>
        <div className="bundle-block__price-row">
          <span className="bundle-block__original-price">
            ${totalPrice.toFixed(2)}
          </span>
          <span className="bundle-block__final-price">
            ${finalPrice.toFixed(2)}
          </span>
          <span className="bundle-block__save-badge">
            SAVE ${discountAmount.toFixed(2)}
          </span>
        </div>
      </div>

      <div className="bundle-block__products">
        <div className="bundle-block__products-header">
          <span className="bundle-block__products-title">
            INCLUDED IN THIS BUNDLE
          </span>
          <span className="bundle-block__products-count">
            {bundle.products.length} Items
          </span>
        </div>

        {bundle.products.map((bp) => {
          const proportion = totalPrice > 0 ? bp.price / totalPrice : 0;
          const discountedPrice = Math.max(0, bp.price - discountAmount * proportion);

          return (
            <div className="bundle-block__product" key={bp.variantId}>
              {bp.imageUrl ? (
                <img
                  className="bundle-block__product-img"
                  src={bp.imageUrl}
                  alt={bp.title}
                  width={56}
                  height={56}
                  loading="lazy"
                />
              ) : (
                <div className="bundle-block__product-img bundle-block__product-img--placeholder" />
              )}

              <div className="bundle-block__product-details">
                <span className="bundle-block__product-name">{bp.title}</span>
                {bp.sku && (
                  <span className="bundle-block__product-meta">{bp.sku}</span>
                )}
                <span className="bundle-block__product-stock">● In Stock</span>
              </div>

              <div className="bundle-block__product-prices">
                <span className="bundle-block__product-original">
                  ${bp.price.toFixed(2)}
                </span>
                <span className="bundle-block__product-discounted">
                  ${discountedPrice.toFixed(2)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="bundle-block__actions">
        <div className="bundle-block__quantity">
          <button
            type="button"
            className="bundle-block__qty-btn"
            onClick={(e: Event) => {
              e.stopPropagation();
              setQty((q) => Math.max(1, q - 1));
            }}
          >
            −
          </button>
          <input
            type="number"
            className="bundle-block__qty-input"
            value={qty}
            readOnly
          />
          <button
            type="button"
            className="bundle-block__qty-btn"
            onClick={(e: Event) => {
              e.stopPropagation();
              setQty((q) => Math.min(99, q + 1));
            }}
          >
            +
          </button>
        </div>

        <button
          type="button"
          className="bundle-block__add-btn"
          disabled={status === "adding"}
          onClick={handleAddToCart}
        >
          <svg
            className="bundle-block__cart-icon"
            width={18}
            height={18}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <circle cx={9} cy={21} r={1} />
            <circle cx={20} cy={21} r={1} />
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
          </svg>
          <span>{btnText}</span>
          <span className="bundle-block__btn-price">
            • ${(finalPrice * qty).toFixed(2)}
          </span>
        </button>
      </div>
    </div>
  );
}
