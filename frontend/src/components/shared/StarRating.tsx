"use client";

import { Star } from "lucide-react";

interface StarRatingProps {
  averageRating?: number | null;
  reviewCount?: number;
  size?: "sm" | "md";
}

export function StarRating({ averageRating, reviewCount = 0, size = "sm" }: StarRatingProps) {
  const starSize = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  const textSize = size === "md" ? "text-sm" : "text-xs";

  if (!reviewCount || averageRating == null) {
    return (
      <span className={`inline-flex items-center gap-1 text-[#6E6B64] ${textSize}`}>
        <Star className={`${starSize} text-[#D6D3CB]`} aria-hidden="true" />
        <span>No reviews yet</span>
      </span>
    );
  }

  const filledCount = Math.round(averageRating);

  return (
    <span
      className={`inline-flex items-center gap-1.5 ${textSize}`}
      aria-label={`Rated ${averageRating.toFixed(1)} out of 5 from ${reviewCount} review${reviewCount === 1 ? "" : "s"}`}
    >
      <span className="inline-flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`${starSize} ${
              n <= filledCount
                ? "fill-[#B45309] text-[#B45309]"
                : "fill-transparent text-[#D6D3CB]"
            }`}
            aria-hidden="true"
          />
        ))}
      </span>
      <span className="font-bold text-[#1C1B19] tabular-nums">{averageRating.toFixed(1)}</span>
      <span className="text-[#52504B] tabular-nums">
        ({reviewCount} {reviewCount === 1 ? "review" : "reviews"})
      </span>
    </span>
  );
}
