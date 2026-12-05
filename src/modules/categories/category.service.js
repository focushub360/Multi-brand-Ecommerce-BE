
import { Category } from './category.model.js';
import { ApiError } from '../../utils/ApiError.js';
import { AdminService } from '../admin/service/admin.service.js';
import { Product } from '../products/product.model.js';
import { Dealer } from '../dealers/dealer.model.js';

const auditCategoryAction = (actor, action, category, details) =>
  AdminService.recordAuditLog({
    action,
    actor: actor.id,
    actorRole: actor.role,
    targetEntity: 'Category',
    targetId: category._id.toString(),
    details,
    ipAddress: actor.ipAddress || '',
    userAgent: actor.userAgent || ''
  });

export class CategoryService {

  static async getAllCategories(includeInactive = false) {
    const filter = includeInactive ? {} : { status: 'Active' };

    const [categories, productCounts] = await Promise.all([
      Category.find(filter).sort({ name: 1 }).lean(),
      Product.aggregate([
        {
          $group: {
            _id: {
              category: '$category',
              subcategory: { $toLower: { $trim: { input: { $ifNull: ['$subcategory', ''] } } } }
            },
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const categoryTotals = new Map();
    const subcategoryTotals = new Map();

    for (const row of productCounts) {
      const catId = row?._id?.category ? String(row._id.category) : '';
      const subKey = row?._id?.subcategory || '';
      const count = Number(row?.count || 0);
      if (!catId) continue;

      categoryTotals.set(catId, (categoryTotals.get(catId) || 0) + count);
      if (subKey) {
        subcategoryTotals.set(`${catId}::${subKey}`, count);
      }
    }

    return categories.map((cat) => {
      const catId = String(cat._id);
      const subcategories = (cat.subcategories || []).map((sub) => {
        const subNameKey = String(sub.name || '').trim().toLowerCase();
        const subSlugKey = String(sub.slug || '').trim().toLowerCase();
        const count =
          subcategoryTotals.get(`${catId}::${subNameKey}`) ??
          subcategoryTotals.get(`${catId}::${subSlugKey}`) ??
          0;
        return {
          ...sub,
          productCount: count
        };
      });

      return {
        ...cat,
        productCount: categoryTotals.get(catId) || 0,
        subcategories
      };
    });
  }

  static async getCategoryBySlug(slug) {
    const category = await Category.findOne({ slug }).lean();

    if (!category) {
      throw ApiError.notFound(
        `Category with slug '${slug}' not found.`
      );
    }

    return category;
  }

  // CREATE CATEGORY
  static async createCategory(data, actor) {
    const slug =
      data.slug ||
      data.name.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

    const existing = await Category.findOne({
      $or: [
        { name: data.name },
        { slug }
      ]
    });

    if (existing) {
      throw ApiError.conflict(
        `Category '${data.name}' or slug '${slug}' already exists.`
      );
    }

    // Format subcategories if provided
    const formattedSubcategories = (data.subcategories || []).map((sub) => {
      if (typeof sub === 'string') {
        const subName = sub.trim();
        const subSlug = subName.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        return {
          name: subName,
          slug: subSlug,
          description: '',
          status: 'Active'
        };
      }
      return {
        name: sub.name?.trim(),
        slug: sub.slug || sub.name?.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
        description: sub.description || '',
        status: sub.status || 'Active'
      };
    }).filter((s) => Boolean(s.name));

    const imagesList = Array.isArray(data.images) && data.images.length > 0
      ? data.images
      : (data.image ? [data.image] : []);

    const category = new Category({
      name: data.name.trim(),
      slug,
      image: data.image || (imagesList[0] || ''),
      images: imagesList,
      description: data.description || '',
      icon: data.icon || 'Package',
      commissionRate: data.commissionRate !== undefined ? Number(data.commissionRate) : 5.0,
      status: data.status || 'Active',
      subcategories: formattedSubcategories
    });

    await category.save();

    await auditCategoryAction(
      actor,
      'CATEGORY_CREATED',
      category,
      `Created category ${category.name}.`
    );

    return category;
  }

  // UPDATE CATEGORY
  static async updateCategory(id, data, actor) {
    const category = await Category.findById(id);

    if (!category) {
      throw ApiError.notFound('Category not found.');
    }

    const previousName = category.name;

    if (data.name && data.name.trim().toLowerCase() !== category.name.toLowerCase()) {
      const duplicate = await Category.findOne({
        name: data.name.trim(),
        _id: { $ne: category._id }
      });

      if (duplicate) {
        throw ApiError.conflict(
          'A category with that name already exists.'
        );
      }

      category.name = data.name.trim();
    } else if (data.name) {
      category.name = data.name.trim();
    }

    if (data.slug && data.slug !== category.slug) {
      const duplicateSlug = await Category.findOne({
        slug: data.slug,
        _id: { $ne: category._id }
      });

      if (duplicateSlug) {
        throw ApiError.conflict(
          'That category slug is already in use.'
        );
      }

      category.slug = data.slug;
    }

    if (data.image !== undefined) {
      category.image = data.image;
      if (data.images === undefined) {
        category.images = data.image ? [data.image] : [];
      }
    }

    if (data.images !== undefined && Array.isArray(data.images)) {
      category.images = data.images;
    }

    if (data.description !== undefined) {
      category.description = data.description;
    }

    if (data.icon) category.icon = data.icon;

    if (data.commissionRate !== undefined) {
      category.commissionRate = Number(data.commissionRate);
    }

    if (data.status) category.status = data.status;

    if (data.subcategories && Array.isArray(data.subcategories)) {
      category.subcategories = data.subcategories.map((sub) => {
        if (typeof sub === 'string') {
          const subName = sub.trim();
          const subSlug = subName.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
          return { name: subName, slug: subSlug, description: '', status: 'Active' };
        }
        return {
          name: sub.name?.trim(),
          slug: sub.slug || sub.name?.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
          description: sub.description || '',
          status: sub.status || 'Active'
        };
      }).filter((s) => Boolean(s.name));
    }

    await category.save();

    if (previousName !== category.name) {
      await Promise.all([
        Product.updateMany({ category: category._id }, { categoryName: category.name }),
        Dealer.updateMany({ primaryCategory: category._id }, { primaryCategoryName: category.name })
      ]);
    }

    await auditCategoryAction(
      actor,
      'CATEGORY_UPDATED',
      category,
      `Updated category ${category.name}.`
    );

    return category;
  }

  // DELETE CATEGORY
  static async deleteCategory(id, actor) {
    const category = await Category.findById(id);

    if (!category) {
      throw ApiError.notFound('Category not found.');
    }

    const [productCount, dealerCount] = await Promise.all([
      Product.countDocuments({ category: category._id }),
      Dealer.countDocuments({ primaryCategory: category._id })
    ]);

    if (productCount || dealerCount) {
      throw ApiError.conflict(
        'This category is assigned to products or dealers. Deactivate it instead of deleting it.'
      );
    }

    await Category.findByIdAndDelete(id);

    await auditCategoryAction(
      actor,
      'CATEGORY_DELETED',
      category,
      `Deleted category ${category.name}.`
    );

    return {
      message: `Category '${category.name}' removed successfully.`
    };
  }

  // ADD SUBCATEGORY
  static async addSubcategory(categoryId, data, actor) {
    const category = await Category.findById(categoryId);

    if (!category) {
      throw ApiError.notFound('Category not found.');
    }

    const slug =
      data.slug ||
      data.name.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-');

    const exists = category.subcategories.some(
      (s) =>
        s.slug === slug ||
        s.name.toLowerCase() === data.name.toLowerCase()
    );

    if (exists) {
      throw ApiError.conflict(
        `Subcategory '${data.name}' already exists in ${category.name}.`
      );
    }

    category.subcategories.push({
      name: data.name.trim(),
      slug,
      description: data.description || '',
      image: data.image || '',
      status: 'Active'
    });

    await category.save();

    await auditCategoryAction(
      actor,
      'SUBCATEGORY_CREATED',
      category,
      `Added subcategory ${data.name} to ${category.name}.`
    );

    return category;
  }

  // UPDATE SUBCATEGORY
  static async updateSubcategory(categoryId, subId, data, actor) {
    const category = await Category.findById(categoryId);
    if (!category) {
      throw ApiError.notFound('Category not found.');
    }

    const sub =
      category.subcategories.id(subId) ||
      category.subcategories.find((s) => s.slug === subId);

    if (!sub) {
      throw ApiError.notFound('Subcategory not found.');
    }

    const previousSubName = sub.name;
    const nextName = data.name ? data.name.trim() : sub.name;
    const nextSlug = data.slug
      ? data.slug.trim()
      : data.name
      ? nextName.toLowerCase().replace(/ & /g, '-').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
      : sub.slug;

    const conflict = category.subcategories.some(
      (s) =>
        String(s._id || s.slug) !== String(sub._id || sub.slug) &&
        (s.slug === nextSlug || s.name.toLowerCase() === nextName.toLowerCase())
    );
    if (conflict) {
      throw ApiError.conflict(`Subcategory '${nextName}' already exists in ${category.name}.`);
    }

    sub.name = nextName;
    sub.slug = nextSlug;
    if (data.description !== undefined) sub.description = data.description;
    if (data.image !== undefined) sub.image = data.image;
    if (data.status !== undefined) sub.status = data.status;

    await category.save();

    if (previousSubName !== sub.name) {
      await Product.updateMany(
        { category: category._id, subcategory: previousSubName },
        { subcategory: sub.name }
      );
    }

    await auditCategoryAction(
      actor,
      'SUBCATEGORY_UPDATED',
      category,
      `Updated subcategory ${sub.name} in ${category.name}.`
    );

    return category;
  }
}
