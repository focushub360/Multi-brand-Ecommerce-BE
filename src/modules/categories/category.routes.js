import { Router } from 'express';
import * as categoryController from './category.controller.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  updateCategorySchema,
  addSubcategorySchema,
  updateSubcategorySchema,
  categoryIdParamsSchema,
  subcategoryParamsSchema
} from './category.validation.js';

const router = Router();

/**
 * Public Endpoints: Browse Categories
 */
router.get('/', categoryController.getAllCategories);
router.get('/admin/all', authenticate, authorize(ROLES.SUPER_ADMIN), categoryController.getAllCategories);
router.get('/:slug', categoryController.getCategoryBySlug);

/**
 * Super Admin Protected Endpoints: Built-In Category Taxonomy Governance
 * Primary categories are built-in and cannot be created or deleted.
 */
router.post('/', authenticate, authorize(ROLES.SUPER_ADMIN), (_req, _res, next) =>
  next(ApiError.forbidden('Built-in primary categories cannot be created.'))
);

router.put(
  '/:id',
  authenticate,
  authorize(ROLES.SUPER_ADMIN),
  validate(categoryIdParamsSchema),
  validate(updateCategorySchema),
  categoryController.updateCategory
);

router.delete('/:id', authenticate, authorize(ROLES.SUPER_ADMIN), (_req, _res, next) =>
  next(ApiError.forbidden('Built-in primary categories cannot be deleted.'))
);

router.post(
  '/:id/subcategories',
  authenticate,
  authorize(ROLES.SUPER_ADMIN),
  validate(categoryIdParamsSchema),
  validate(addSubcategorySchema),
  categoryController.addSubcategory
);

router.put(
  '/:id/subcategories/:subId',
  authenticate,
  authorize(ROLES.SUPER_ADMIN),
  validate(subcategoryParamsSchema),
  validate(updateSubcategorySchema),
  categoryController.updateSubcategory
);

export default router;

