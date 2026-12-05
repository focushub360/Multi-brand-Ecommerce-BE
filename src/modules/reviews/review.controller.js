import { ReviewService } from './review.service.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const getProductReviews = asyncHandler(async (req, res) => {
  const data = await ReviewService.getProductReviews(req.params.productId, req.user?.id || null);
  return res.status(200).json(ApiResponse.success(data, 'Product reviews retrieved successfully'));
});

export const getMyOrderReviews = asyncHandler(async (req, res) => {
  const data = await ReviewService.getOrderReviews(req.user.id, req.params.orderNumber);
  return res.status(200).json(ApiResponse.success(data, 'Order reviews retrieved successfully'));
});

export const createReview = asyncHandler(async (req, res) => {
  const data = await ReviewService.createReview(req.user, req.body);
  return res.status(201).json(ApiResponse.created(data, 'Review submitted successfully'));
});

export const updateReview = asyncHandler(async (req, res) => {
  const data = await ReviewService.updateReview(req.params.reviewId, req.user.id, req.body);
  return res.status(200).json(ApiResponse.success(data, 'Review updated successfully'));
});

export const deleteReview = asyncHandler(async (req, res) => {
  const data = await ReviewService.deleteReview(req.params.reviewId, req.user);
  return res.status(200).json(ApiResponse.success(data, 'Review deleted successfully'));
});

export const toggleLike = asyncHandler(async (req, res) => {
  const data = await ReviewService.toggleLike(req.params.reviewId, req.user.id);
  return res.status(200).json(ApiResponse.success(data, 'Review like updated'));
});

export const addReply = asyncHandler(async (req, res) => {
  const data = await ReviewService.addReply(req.params.reviewId, req.user, req.body.comment);
  return res.status(201).json(ApiResponse.created(data, 'Reply posted successfully'));
});

export const getDealerReviews = asyncHandler(async (req, res) => {
  const data = await ReviewService.getDealerReviews(req.dealer.id);
  return res.status(200).json(ApiResponse.success(data, 'Dealer product reviews retrieved successfully'));
});

export const getAdminReviews = asyncHandler(async (_req, res) => {
  const data = await ReviewService.getAdminReviews();
  return res.status(200).json(ApiResponse.success(data, 'All reviews retrieved successfully'));
});

export const requestDeleteReview = asyncHandler(async (req, res) => {
  const data = await ReviewService.requestDeleteReview(req.params.reviewId, req.dealer, req.body?.reason || '');
  return res.status(200).json(ApiResponse.success(data, 'Deletion request sent to Admin'));
});

export const requestDeleteReply = asyncHandler(async (req, res) => {
  const data = await ReviewService.requestDeleteReply(
    req.params.reviewId,
    req.params.replyId,
    req.dealer,
    req.body?.reason || ''
  );
  return res.status(200).json(ApiResponse.success(data, 'Comment deletion request sent to Admin'));
});

export const deleteReply = asyncHandler(async (req, res) => {
  const data = await ReviewService.deleteReply(req.params.reviewId, req.params.replyId, req.user);
  return res.status(200).json(ApiResponse.success(data, 'Comment deleted successfully'));
});

export const rejectDeleteReview = asyncHandler(async (req, res) => {
  const data = await ReviewService.rejectDeleteReview(req.params.reviewId);
  return res.status(200).json(ApiResponse.success(data, 'Review deletion request rejected'));
});

export const rejectDeleteReply = asyncHandler(async (req, res) => {
  const data = await ReviewService.rejectDeleteReply(req.params.reviewId, req.params.replyId);
  return res.status(200).json(ApiResponse.success(data, 'Comment deletion request rejected'));
});
