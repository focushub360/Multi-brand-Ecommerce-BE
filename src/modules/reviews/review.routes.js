import { Router } from 'express';
import * as reviewController from './review.controller.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { authorize, requireApprovedDealer } from '../../middlewares/role.middleware.js';
import { ROLES } from '../../constants/roles.js';
import { verifyAccessToken } from '../../utils/generateTokens.js';

const router = Router();

/**
 * Optional auth middleware so public product pages still show likedByMe/isOwner when signed in
 */
const optionalAuth = (req, _res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.split(' ')[1]
        : req.cookies?.accessToken;
    if (token) {
      const decoded = verifyAccessToken(token);
      if (decoded?.id) {
        req.user = { id: decoded.id, role: decoded.role };
      }
    }
  } catch {
    // Ignore invalid/expired token for public product review listing
  }
  next();
};

// Public product reviews
router.get('/product/:productId', optionalAuth, reviewController.getProductReviews);

// Authenticated endpoints
router.use(authenticate);

// Customer delivered-order reviews
router.get('/my-order/:orderNumber', authorize(ROLES.USER), reviewController.getMyOrderReviews);
router.post('/', authorize(ROLES.USER), reviewController.createReview);
router.patch('/:reviewId', authorize(ROLES.USER), reviewController.updateReview);

// Delete allowed for Review Author (USER) and Admin (SUPER_ADMIN) only — Dealers excluded
router.delete('/:reviewId', authorize(ROLES.USER, ROLES.SUPER_ADMIN), reviewController.deleteReview);
router.delete('/:reviewId/replies/:replyId', authorize(ROLES.USER, ROLES.SUPER_ADMIN), reviewController.deleteReply);

// Any logged-in user can like or reply
router.post('/:reviewId/like', reviewController.toggleLike);
router.post('/:reviewId/replies', reviewController.addReply);

// Dealer view-only reviews & Admin deletion requests
router.get('/dealer', authorize(ROLES.DEALER), requireApprovedDealer, reviewController.getDealerReviews);
router.post('/:reviewId/request-delete', authorize(ROLES.DEALER), requireApprovedDealer, reviewController.requestDeleteReview);
router.post('/:reviewId/replies/:replyId/request-delete', authorize(ROLES.DEALER), requireApprovedDealer, reviewController.requestDeleteReply);

// Admin moderation deletion requests (view flagged & reject)
router.get('/admin', authorize(ROLES.SUPER_ADMIN), reviewController.getAdminReviews);
router.post('/:reviewId/reject-delete', authorize(ROLES.SUPER_ADMIN), reviewController.rejectDeleteReview);
router.post('/:reviewId/replies/:replyId/reject-delete', authorize(ROLES.SUPER_ADMIN), reviewController.rejectDeleteReply);

export default router;
