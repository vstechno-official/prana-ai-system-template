"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Star, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { getAuthSession } from "@/lib/session";
import type { ReviewRecord, UserProfile } from "@/lib/types";
import { StarRating } from "./StarRating";

interface ReviewsSectionProps {
  targetType: "doctor" | "hospital";
  targetId: string;
  targetName: string;
  onSummaryChange?: (averageRating: number | null, reviewCount: number) => void;
}

export function ReviewsSection({
  targetType,
  targetId,
  targetName,
  onSummaryChange,
}: ReviewsSectionProps) {
  const [patientUser, setPatientUser] = useState<UserProfile | null>(null);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listReviews(targetType, targetId);
      setReviews(res.reviews);
      setAverageRating(res.average_rating ?? null);
      setReviewCount(res.review_count);
      onSummaryChange?.(res.average_rating ?? null, res.review_count);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load reviews.");
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId, onSummaryChange]);

  useEffect(() => {
    const session = getAuthSession();
    if (session?.user?.role === "Patient") {
      setPatientUser(session.user);
    }
    loadReviews();
  }, [loadReviews]);

  useEffect(() => {
    if (!patientUser) return;
    const mine = reviews.find((r) => r.patient_id === patientUser.id);
    if (mine) {
      setRating(mine.rating);
      setComment(mine.comment);
    }
  }, [patientUser, reviews]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!patientUser) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await api.submitReview({
        target_type: targetType,
        target_id: targetId,
        patient_id: patientUser.id,
        rating,
        comment: comment.trim(),
      });
      await loadReviews();
      setNotice("Your review has been saved.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save review.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(reviewId: string) {
    if (!patientUser) return;
    setDeletingId(reviewId);
    setError(null);
    setNotice(null);
    try {
      await api.deleteReview(reviewId, patientUser.id);
      setComment("");
      setRating(5);
      await loadReviews();
      setNotice("Review removed.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete review.");
    } finally {
      setDeletingId(null);
    }
  }

  const myExisting = patientUser ? reviews.find((r) => r.patient_id === patientUser.id) : null;

  return (
    <section className="border border-[#D6D3CB] bg-white p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E9E7E0] pb-3">
        <div>
          <h2 className="font-title text-xl text-[#111827]">Patient Reviews</h2>
          <p className="text-xs text-[#52504B]">
            Verified feedback submitted by patients for {targetName}.
          </p>
        </div>
        <StarRating averageRating={averageRating} reviewCount={reviewCount} size="md" />
      </div>

      {patientUser ? (
        <form onSubmit={handleSubmit} className="border border-[#D6D3CB] bg-[#FAF9F6] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#1C1B19]">
              {myExisting ? `Update your review (${patientUser.full_name})` : `Leave a review as ${patientUser.full_name}`}
            </span>
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`${star} star${star === 1 ? "" : "s"}`}
                  className="p-0.5"
                >
                  <Star
                    className={`h-5 w-5 transition-colors ${
                      star <= rating
                        ? "fill-[#B45309] text-[#B45309]"
                        : "fill-transparent text-[#D6D3CB] hover:text-[#B45309]"
                    }`}
                  />
                </button>
              ))}
              <span className="ml-1.5 text-xs font-bold text-[#1C1B19]">{rating}/5</span>
            </div>
          </div>

          <textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={`Share your experience with ${targetName}...`}
            className="w-full border border-[#D6D3CB] bg-white px-3 py-2 text-sm text-[#1C1B19] outline-none focus:border-[#0F5C52]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 bg-[#0F5C52] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#0A423B] disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {myExisting ? "Update Review" : "Post Review"}
            </button>

            {notice && <span className="text-xs font-semibold text-[#0F5C52]">{notice}</span>}
          </div>
        </form>
      ) : (
        <div className="border border-[#D6D3CB] bg-[#FAF9F6] px-4 py-3 text-xs text-[#52504B]">
          Sign in as a Patient in the Patient Portal to post a star rating and review.
        </div>
      )}

      {error && (
        <div className="border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-[#52504B]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading reviews...
        </div>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-[#52504B]">No patient reviews have been posted yet.</p>
      ) : (
        <div className="divide-y divide-[#E9E7E0] border border-[#D6D3CB]">
          {reviews.map((rev) => (
            <div key={rev.id} className="p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#1C1B19]">{rev.patient_name}</span>
                  {rev.verified_visit && (
                    <span className="inline-flex items-center gap-1 border border-[#CEDFD1] bg-[#EEF5F2] px-2 py-0.5 text-[11px] font-bold text-[#0F5C52]">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified Visit
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-0.5" aria-label={`${rev.rating} out of 5 stars`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${
                          n <= rev.rating
                            ? "fill-[#B45309] text-[#B45309]"
                            : "fill-transparent text-[#D6D3CB]"
                        }`}
                      />
                    ))}
                  </span>
                  <span className="text-[11px] text-[#6E6B64]">
                    {new Date(rev.updated_at).toLocaleDateString()}
                  </span>
                  {patientUser && patientUser.id === rev.patient_id && (
                    <button
                      type="button"
                      disabled={deletingId === rev.id}
                      onClick={() => handleDelete(rev.id)}
                      aria-label="Delete your review"
                      className="inline-flex items-center gap-1 border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
              {rev.comment ? (
                <p className="text-sm leading-relaxed text-[#374151]">{rev.comment}</p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
