import mongoose from 'mongoose';
import { Review } from './review.model.js';
import { Order } from '../orders/order.model.js';
import { Product } from '../products/product.model.js';
import { ApiError } from '../../utils/ApiError.js';
import { ROLES } from '../../constants/roles.js';
import { NotificationService } from '../admin/service/notification.service.js';

const formatReview = (rev, currentUserId = null) => {
  const likesArr = Array.isArray(rev.likes) ? rev.likes.map((id) => id.toString()) : [];
  const uid = currentUserId ? String(currentUserId) : null;
  const customerId = rev.customer?._id ? rev.customer._id.toString() : rev.customer?.toString();

  return {
    id: rev._id.toString(),
    productId: rev.product?._id ? rev.product._id.toString() : rev.product?.toString(),
    productName: rev.product?.name || '',
    productSku: rev.product?.sku || '',
    productImage: rev.product?.image || '',
    dealerId: rev.dealer?._id ? rev.dealer._id.toString() : rev.dealer?.toString(),
    dealerName: rev.dealer?.businessName || '',
    orderNumber: rev.orderNumber,
    authorName: rev.authorName,
    rating: rev.rating,
    title: rev.title || '',
    comment: rev.comment,
    verified: rev.verifiedPurchase !== false,
    likesCount: likesArr.length,
    likedByMe: uid ? likesArr.includes(uid) : false,
    isOwner: uid ? customerId === uid : false,
    deleteRequested: Boolean(rev.deleteRequested),
    deleteRequestReason: rev.deleteRequestReason || '',
    deleteRequestedAt: rev.deleteRequestedAt || null,
    replies: (rev.replies || []).map((r) => ({
      id: r._id?.toString(),
      authorName: r.authorName,
      authorRole: r.authorRole,
      comment: r.comment,
      deleteRequested: Boolean(r.deleteRequested),
      deleteRequestReason: r.deleteRequestReason || '',
      deleteRequestedAt: r.deleteRequestedAt || null,
      createdAt: r.createdAt
    })),
    createdAt: rev.createdAt,
    updatedAt: rev.updatedAt
  };
};

export class ReviewService {
  /**
   * Resolve product by Mongo ObjectId or slug
   */
  static async resolveProduct(productIdOrSlug) {
    if (!productIdOrSlug) {
      throw ApiError.badRequest('Product identifier is required.');
    }
    const isObjectId = mongoose.Types.ObjectId.isValid(productIdOrSlug);
    const product = isObjectId
      ? await Product.findById(productIdOrSlug)
      : await Product.findOne({ slug: productIdOrSlug });

    if (!product) {
      throw ApiError.notFound('Product not found.');
    }
    return product;
  }

  /**
   * Recompute Product.rating & Product.reviewCount from persisted Review docs
   */
  static async recalculateProductRating(productId) {
    const objId = new mongoose.Types.ObjectId(productId);
    const stats = await Review.aggregate([
      { $match: { product: objId } },
      {
        $group: {
          _id: '$product',
          avgRating: { $avg: '$rating' },
          total: { $sum: 1 }
        }
      }
    ]);

    if (stats.length === 0) {
      await Product.findByIdAndUpdate(objId, { rating: 0, reviewCount: 0 });
      return { rating: 0, reviewCount: 0 };
    }

    const rounded = Math.round(stats[0].avgRating * 10) / 10;
    const total = stats[0].total;
    await Product.findByIdAndUpdate(objId, { rating: rounded, reviewCount: total });
    return { rating: rounded, reviewCount: total };
  }

  /**
   * Customer creates a review for a delivered order item
   */
  static async createReview(customer, { orderNumber, productId, rating, title, comment }) {
    const numericRating = Number(rating);
    if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
      throw ApiError.badRequest('Rating must be between 1 and 5 stars.');
    }
    if (!comment || !String(comment).trim()) {
      throw ApiError.badRequest('Review comment is required.');
    }

    const orderQuery = mongoose.Types.ObjectId.isValid(orderNumber)
      ? { _id: orderNumber, customer: customer.id }
      : { orderNumber, customer: customer.id };

    const order = await Order.findOne(orderQuery);
    if (!order) {
      throw ApiError.notFound('Order not found for your account.');
    }
    const currentOrderStatus = String(order.orderStatus || order.status || '').toLowerCase();
    if (currentOrderStatus !== 'delivered') {
      throw ApiError.badRequest('You can only review products after the order is Delivered.');
    }

    const matchedItem = (order.items || []).find(
      (item) => item.product?.toString() === String(productId)
    );
    if (!matchedItem) {
      throw ApiError.badRequest('This product is not part of the specified order.');
    }

    const existing = await Review.findOne({
      product: matchedItem.product,
      customer: customer.id,
      order: order._id
    });
    if (existing) {
      throw ApiError.conflict('You have already reviewed this item. You can edit your existing review instead.');
    }

    const created = await Review.create({
      product: matchedItem.product,
      dealer: matchedItem.dealer,
      order: order._id,
      orderNumber: order.orderNumber,
      customer: customer.id,
      authorName: customer.name || order.customerSnapshot?.name || 'Verified Customer',
      rating: numericRating,
      title: String(title || '').trim(),
      comment: String(comment).trim(),
      verifiedPurchase: true
    });

    await this.recalculateProductRating(matchedItem.product);
    return formatReview(created, customer.id);
  }

  /**
   * Customer edits their own review
   */
  static async updateReview(reviewId, customerId, { rating, title, comment }) {
    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }
    if (review.customer.toString() !== String(customerId)) {
      throw ApiError.forbidden('You can only edit your own review.');
    }

    if (rating !== undefined) {
      const numericRating = Number(rating);
      if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
        throw ApiError.badRequest('Rating must be between 1 and 5 stars.');
      }
      review.rating = numericRating;
    }
    if (title !== undefined) {
      review.title = String(title).trim();
    }
    if (comment !== undefined) {
      if (!String(comment).trim()) {
        throw ApiError.badRequest('Review comment cannot be empty.');
      }
      review.comment = String(comment).trim();
    }

    await review.save();
    await this.recalculateProductRating(review.product);
    return formatReview(review, customerId);
  }

  /**
   * Delete review: allowed ONLY for Admin or the review's author user. Dealers cannot delete.
   */
  static async deleteReview(reviewId, actor) {
    if (actor.role === ROLES.DEALER) {
      throw ApiError.forbidden('Dealers have view-only access to reviews and cannot delete them.');
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }

    const isAdmin = actor.role === ROLES.SUPER_ADMIN;
    const isAuthor = review.customer.toString() === String(actor.id);
    if (!isAdmin && !isAuthor) {
      throw ApiError.forbidden('You are not authorized to delete this review.');
    }

    const productId = review.product;
    await Review.deleteOne({ _id: review._id });
    await this.recalculateProductRating(productId);
    return { deletedId: reviewId };
  }

  /**
   * Any logged-in user can toggle like on a review
   */
  static async toggleLike(reviewId, userId) {
    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }

    const uid = String(userId);
    const idx = review.likes.findIndex((id) => id.toString() === uid);
    let likedByMe;
    if (idx >= 0) {
      review.likes.splice(idx, 1);
      likedByMe = false;
    } else {
      review.likes.push(userId);
      likedByMe = true;
    }

    await review.save();
    return {
      reviewId: review._id.toString(),
      likesCount: review.likes.length,
      likedByMe
    };
  }

  /**
   * Any logged-in user (customer, dealer, admin) can reply to a review
   */
  static async addReply(reviewId, actor, comment) {
    if (!comment || !String(comment).trim()) {
      throw ApiError.badRequest('Reply comment is required.');
    }
    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }

    const authorRole = [ROLES.USER, ROLES.DEALER, ROLES.SUPER_ADMIN].includes(actor.role)
      ? actor.role
      : ROLES.USER;

    review.replies.push({
      user: actor.id,
      authorName: actor.name || 'GROVE User',
      authorRole,
      comment: String(comment).trim()
    });

    await review.save();
    return formatReview(review, actor.id);
  }

  /**
   * Public: fetch all reviews and star distribution for a product
   */
  static async getProductReviews(productIdOrSlug, currentUserId = null) {
    const product = await this.resolveProduct(productIdOrSlug);
    const docs = await Review.find({ product: product._id }).sort({ createdAt: -1 }).lean();

    const totalReviews = docs.length;
    const sum = docs.reduce((acc, r) => acc + Number(r.rating || 0), 0);
    const averageRating = totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : 0;

    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    docs.forEach((r) => {
      const s = Math.min(5, Math.max(1, Math.round(Number(r.rating || 0))));
      counts[s] = (counts[s] || 0) + 1;
    });

    const distribution = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: counts[star],
      pct: totalReviews > 0 ? Math.round((counts[star] / totalReviews) * 100) : 0
    }));

    return {
      productId: product._id.toString(),
      averageRating,
      totalReviews,
      distribution,
      reviews: docs.map((d) => formatReview(d, currentUserId))
    };
  }

  /**
   * Customer: fetch their reviews for a specific order
   */
  static async getOrderReviews(customerId, orderNumber) {
    const docs = await Review.find({ customer: customerId, orderNumber }).lean();
    return docs.map((d) => formatReview(d, customerId));
  }

  /**
   * Dealer: view-only list of reviews for dealer's products
   */
  static async getDealerReviews(dealerId) {
    const docs = await Review.find({ dealer: dealerId })
      .populate('product', 'name sku image')
      .sort({ createdAt: -1 })
      .lean();
    return docs.map((d) => formatReview(d, dealerId));
  }

  /**
   * Admin: list only reviews or comments flagged with a dealer deletion request
   */
  static async getAdminReviews() {
    const docs = await Review.find({
      $or: [{ deleteRequested: true }, { 'replies.deleteRequested': true }]
    })
      .populate('product', 'name sku image')
      .populate('dealer', 'businessName dealerCode')
      .sort({ deleteRequestedAt: -1, createdAt: -1 })
      .lean();
    return docs.map((d) => formatReview(d, null));
  }

  /**
   * Dealer: request Admin to delete a review on their product (triggers AdminNotification)
   */
  static async requestDeleteReview(reviewId, dealer, reason = '') {
    const review = await Review.findById(reviewId).populate('product', 'name sku');
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }
    if (review.dealer.toString() !== String(dealer.id)) {
      throw ApiError.forbidden('You can only request deletion for reviews on your own products.');
    }

    review.deleteRequested = true;
    review.deleteRequestReason = String(reason || '').trim();
    review.deleteRequestedAt = new Date();
    review.deleteRequestedBy = dealer.id;
    await review.save();

    const prodName = review.product?.name || 'a product';
    const cleanReason = review.deleteRequestReason;
    await NotificationService.createNotification({
      sourceType: 'DEALER',
      sourceId: dealer.id,
      sourceName: dealer.businessName || 'Dealer',
      category: 'REVIEW_MODERATION',
      priority: 'URGENT',
      title: 'Dealer Requested Review Deletion',
      message: `${dealer.businessName || 'A dealer'} requested deletion of a ${review.rating}-star review on "${prodName}".${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
      entityType: 'Review',
      entityId: review._id.toString(),
      actionUrl: '/admin/deletion-requests',
      metadata: {
        reviewId: review._id.toString(),
        productId: review.product?._id?.toString() || '',
        reason: cleanReason
      }
    });

    return formatReview(review, dealer.id);
  }

  /**
   * Dealer: request Admin to delete a reply/comment on a review (triggers AdminNotification)
   */
  static async requestDeleteReply(reviewId, replyId, dealer, reason = '') {
    const review = await Review.findById(reviewId).populate('product', 'name sku');
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }
    if (review.dealer.toString() !== String(dealer.id)) {
      throw ApiError.forbidden('You can only request deletion for comments on your own products.');
    }

    const reply = review.replies.id(replyId);
    if (!reply) {
      throw ApiError.notFound('Comment not found.');
    }

    reply.deleteRequested = true;
    reply.deleteRequestReason = String(reason || '').trim();
    reply.deleteRequestedAt = new Date();
    await review.save();

    const prodName = review.product?.name || 'a product';
    const cleanReason = reply.deleteRequestReason;
    await NotificationService.createNotification({
      sourceType: 'DEALER',
      sourceId: dealer.id,
      sourceName: dealer.businessName || 'Dealer',
      category: 'REVIEW_MODERATION',
      priority: 'URGENT',
      title: 'Dealer Requested Comment Deletion',
      message: `${dealer.businessName || 'A dealer'} requested deletion of a comment by ${reply.authorName} on "${prodName}".${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
      entityType: 'ReviewReply',
      entityId: reply._id.toString(),
      actionUrl: '/admin/deletion-requests',
      metadata: {
        reviewId: review._id.toString(),
        replyId: reply._id.toString(),
        productId: review.product?._id?.toString() || '',
        reason: cleanReason
      }
    });

    return formatReview(review, dealer.id);
  }

  /**
   * Admin or Reply Author: delete a reply/comment on a review (Dealers blocked)
   */
  static async deleteReply(reviewId, replyId, actor) {
    if (actor.role === ROLES.DEALER) {
      throw ApiError.forbidden('Dealers have view-only access and cannot delete comments.');
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }

    const reply = review.replies.id(replyId);
    if (!reply) {
      throw ApiError.notFound('Comment not found.');
    }

    const isAdmin = actor.role === ROLES.SUPER_ADMIN;
    const isAuthor = reply.user?.toString() === String(actor.id);
    if (!isAdmin && !isAuthor) {
      throw ApiError.forbidden('You are not authorized to delete this comment.');
    }

    review.replies.pull({ _id: replyId });
    await review.save();
    return formatReview(review, actor.id);
  }

  /**
   * Admin: reject a dealer's review deletion request (clears flag, keeps review)
   */
  static async rejectDeleteReview(reviewId) {
    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }
    review.deleteRequested = false;
    review.deleteRequestReason = '';
    review.deleteRequestedAt = null;
    review.deleteRequestedBy = null;
    await review.save();
    return formatReview(review, null);
  }

  /**
   * Admin: reject a dealer's comment/reply deletion request (clears flag, keeps comment)
   */
  static async rejectDeleteReply(reviewId, replyId) {
    const review = await Review.findById(reviewId);
    if (!review) {
      throw ApiError.notFound('Review not found.');
    }
    const reply = review.replies.id(replyId);
    if (!reply) {
      throw ApiError.notFound('Comment not found.');
    }
    reply.deleteRequested = false;
    reply.deleteRequestReason = '';
    reply.deleteRequestedAt = null;
    await review.save();
    return formatReview(review, null);
  }
}
