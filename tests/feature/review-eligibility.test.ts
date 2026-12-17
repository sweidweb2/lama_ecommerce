import { beforeEach, describe, expect, it, vi } from "vitest";

const createReview = vi.fn();
const hasReceivedProduct = vi.fn();

vi.mock("@/services/profile.service", () => ({
  getCurrentUserProfile: vi.fn(),
  getAdminShopBlockForUserId: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/repositories/review.repository", () => ({
  hasReceivedProduct: (...args: unknown[]) => hasReceivedProduct(...args),
  createReview: (...args: unknown[]) => createReview(...args),
  createReviewForAdmin: vi.fn(),
  getProductReviews: vi.fn(),
  getAllReviewsForAdmin: vi.fn(),
  listReviewsForAdmin: vi.fn(),
  getAdminReviewStats: vi.fn(),
  updateReview: vi.fn(),
  deleteReview: vi.fn(),
}));

const productId = "8b0e8a6b-6f0a-4f3a-9d36-1d2f4b7c9a10";

describe("createReviewService needs a delivered purchase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("refuses customers without a delivered order for the product", async () => {
    hasReceivedProduct.mockResolvedValue(false);
    const { createReviewService, REVIEW_NEEDS_DELIVERY_MESSAGE } = await import(
      "@/services/review.service"
    );
    const result = await createReviewService("u1", {
      product_id: productId,
      rating: 5,
      comment: "Great",
    });
    expect(result).toEqual({ success: false, error: REVIEW_NEEDS_DELIVERY_MESSAGE });
    expect(createReview).not.toHaveBeenCalled();
  });

  it("creates the review once the product was delivered", async () => {
    hasReceivedProduct.mockResolvedValue(true);
    createReview.mockResolvedValue({ success: true, data: { id: "r1" } });
    const { createReviewService } = await import("@/services/review.service");
    const result = await createReviewService("u1", {
      product_id: productId,
      rating: 5,
      comment: "Great",
    });
    expect(result.success).toBe(true);
    expect(hasReceivedProduct).toHaveBeenCalledWith("u1", productId);
  });

  it("shows the real validation message (Zod v4 issues)", async () => {
    const { createReviewService } = await import("@/services/review.service");
    const result = await createReviewService("u1", {
      product_id: productId,
      rating: 9,
      comment: "Great",
    });
    expect(result.success).toBe(false);
    expect(result.error).not.toBe("Invalid review data");
    expect(hasReceivedProduct).not.toHaveBeenCalled();
  });
});
