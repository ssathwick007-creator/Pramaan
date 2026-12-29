import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CUSTOM_NAV_ICON_ASSETS,
  CUSTOM_PRODUCT_ASSETS,
  ProductIcon,
  type ProductIconName,
} from "@/components/ui";

const CUSTOM_ICON_KEYS: ProductIconName[] = [
  "dashboard",
  "transactions",
  "documents",
  "verification",
  "intelligence",
  "reports",
  "aiAgent",
];

describe("ProductIcon custom navigation & assistant assets", () => {
  it("renders all seven custom assets via normalized mask-image with contain sizing", () => {
    expect(Object.keys(CUSTOM_NAV_ICON_ASSETS)).toHaveLength(6);
    expect(Object.keys(CUSTOM_PRODUCT_ASSETS).sort()).toEqual([...CUSTOM_ICON_KEYS].sort());

    for (const key of CUSTOM_ICON_KEYS) {
      const { unmount } = render(
        <ProductIcon name={key} tone="on-dark" label={`${key} nav icon`} />,
      );
      const glyph = screen.getByRole("img", { name: `${key} nav icon` });
      expect(glyph).toHaveAttribute("data-icon-src");
      expect(glyph.getAttribute("data-icon-src")).toBeTruthy();
      expect(glyph.style.maskSize).toBe("contain");
      expect(glyph.style.maskRepeat).toBe("no-repeat");
      expect(glyph.className).toContain("bg-current");
      expect(glyph.className).toContain("text-[#20C4B2]");
      unmount();
    }
  });

  it("falls back cleanly to Lucide SVG when a custom icon fails to load", () => {
    const { container } = render(
      <ProductIcon name="aiAgent" tone="white" label="Assistant launcher" />,
    );
    const probeImg = container.querySelector("img");
    expect(probeImg).not.toBeNull();
    fireEvent.error(probeImg!);

    expect(container.querySelector("[data-icon-src]")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("preserves Lucide SVG rendering for utility and domain icons like readiness and settings", () => {
    const { container } = render(
      <div>
        <ProductIcon name="readiness" className="h-5 w-5" />
        <ProductIcon name="settings" className="h-4 w-4" />
      </div>,
    );
    expect(container.querySelectorAll("svg")).toHaveLength(2);
    expect(container.querySelectorAll("[data-icon-src]")).toHaveLength(0);
  });
});
