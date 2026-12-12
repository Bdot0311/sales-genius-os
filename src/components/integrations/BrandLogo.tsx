import { cn } from "@/lib/utils";
import { BRAND_LOGOS, type BrandLogoId } from "@/lib/brand-logos";

export { BRAND_LOGOS, isBrandLogoId, type BrandLogoId } from "@/lib/brand-logos";

/** The brand's mark in its own color on a white tile, at list size by default. */
export function BrandLogo({ id, className, markClassName }: { id: BrandLogoId; className?: string; markClassName?: string }) {
  const logo = BRAND_LOGOS[id];
  return (
    <div
      className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/40 bg-white", className)}
      role="img"
      aria-label={`${logo.name} logo`}
    >
      <svg viewBox="0 0 24 24" className={cn("h-[18px] w-[18px]", markClassName)} fill={logo.color} aria-hidden="true">
        <path d={logo.path} />
      </svg>
    </div>
  );
}
