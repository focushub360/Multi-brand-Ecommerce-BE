import { Cart } from './cart.model.js';
import { Product } from '../products/product.model.js';
import { ApiError } from '../../utils/ApiError.js';

export class CartService {
  static resolveVariantInfo(prod, variantLabel = '') {
    const variants = Array.isArray(prod?.variants) ? prod.variants : [];
    const targetLabel = String(variantLabel || '').trim();
    if (variants.length > 0) {
      const matched =
        (targetLabel && variants.find((v) => v.label.toLowerCase() === targetLabel.toLowerCase())) ||
        variants.find((v) => v.isDefault) ||
        variants[0];
      const price = Number(matched.price ?? prod.price);
      const mrp = Number(matched.mrp ?? prod.mrp ?? price);
      const stock = Number(matched.stock ?? prod.stock ?? 0);
      return {
        variantLabel: matched.label,
        price,
        mrp,
        discount: mrp > price ? Math.round(((mrp - price) / mrp) * 100) : (prod.discount || 0),
        stock
      };
    }
    return {
      variantLabel: targetLabel,
      price: Number(prod.price),
      mrp: Number(prod.mrp || prod.price),
      discount: prod.discount || 0,
      stock: Number(prod.stock || 0)
    };
  }

  /**
   * Get or initialize customer cart with real-time database price recalculation
   */
  static async getCart(userId) {
    let cart = await Cart.findOne({ user: userId }).populate({
      path: 'items.product',
      populate: { path: 'dealer', select: 'businessName dealerCode status' }
    });

    if (!cart) {
      cart = await Cart.create({ user: userId, items: [] });
      return {
        items: [],
        pricing: {
          itemsTotal: 0,
          mrpTotal: 0,
          discountTotal: 0,
          deliveryFee: 0,
          tax: 0,
          total: 0
        },
        itemsCount: 0
      };
    }

    // Process valid items and recalculate
    const validItems = [];
    let itemsTotal = 0;
    let mrpTotal = 0;

    for (const item of cart.items) {
      const prod = item.product;
      // Filter out deleted or archived products automatically
      if (prod && prod.status === 'Active') {
        const variantInfo = this.resolveVariantInfo(prod, item.variantLabel);
        const itemQty = Math.min(item.quantity, Math.max(1, variantInfo.stock)); // Clamp to available stock
        const lineTotal = variantInfo.price * itemQty;
        const lineMrp = variantInfo.mrp * itemQty;

        itemsTotal += lineTotal;
        mrpTotal += lineMrp;

        validItems.push({
          id: prod._id,
          productId: prod._id,
          name: prod.name,
          sku: prod.sku,
          variantLabel: variantInfo.variantLabel,
          category: prod.categoryName,
          dealerId: prod.dealer?._id || prod.dealerCode,
          dealerCode: prod.dealerCode,
          dealerName: prod.dealer?.businessName || prod.dealerName,
          price: variantInfo.price,
          originalPrice: variantInfo.mrp,
          discount: variantInfo.discount,
          quantity: itemQty,
          stock: variantInfo.stock,
          inStock: variantInfo.stock > 0 && prod.isAcceptingOrders !== false,
          image: prod.image,
          subtotal: lineTotal
        });
      }
    }

    const discountTotal = Math.max(0, mrpTotal - itemsTotal);
    const deliveryFee = itemsTotal >= 5000 || itemsTotal === 0 ? 0 : 99; // Free shipping over ₹5000
    const total = itemsTotal + deliveryFee;

    return {
      items: validItems,
      pricing: {
        itemsTotal,
        mrpTotal,
        discountTotal,
        deliveryFee,
        tax: 0, // Included in GST rate
        total
      },
      itemsCount: validItems.reduce((acc, curr) => acc + curr.quantity, 0)
    };
  }

  /**
   * Helper to resolve a product by ObjectId, slug, or SKU
   */
  static async resolveProduct(productId) {
    if (!productId) return null;
    let product = null;
    const pidStr = String(productId).trim();
    if (pidStr.match(/^[0-9a-fA-F]{24}$/)) {
      product = await Product.findById(pidStr);
    }
    if (!product) {
      product = await Product.findOne({
        $or: [{ slug: pidStr }, { sku: pidStr.toUpperCase() }]
      });
    }
    return product;
  }

  /**
   * Add Item to Customer Cart
   */
  static async addItem(userId, { productId, quantity = 1, variantLabel = '' }) {
    const product = await this.resolveProduct(productId);
    if (!product || product.status !== 'Active') {
      throw ApiError.notFound('Product is currently unavailable.');
    }
    if (product.isAcceptingOrders === false) {
      throw ApiError.badRequest('Orders are currently paused for this product.');
    }

    const variantInfo = this.resolveVariantInfo(product, variantLabel);
    if (variantInfo.stock < 1) {
      throw ApiError.badRequest('This product variant is currently out of stock.');
    }

    let cart = await Cart.findOne({ user: userId });
    if (!cart) {
      cart = new Cart({ user: userId, items: [] });
    }

    const prodIdStr = product._id.toString();
    const targetVariant = String(variantInfo.variantLabel || '').trim();
    const existingIndex = cart.items.findIndex(
      (item) =>
        item.product.toString() === prodIdStr &&
        String(item.variantLabel || '').trim().toLowerCase() === targetVariant.toLowerCase()
    );

    const qtyToAdd = Math.max(1, parseInt(quantity, 10) || 1);

    if (existingIndex >= 0) {
      const newQty = cart.items[existingIndex].quantity + qtyToAdd;
      if (newQty > variantInfo.stock) {
        throw ApiError.badRequest(`Cannot add ${qtyToAdd} more. Maximum available stock is ${variantInfo.stock}.`);
      }
      cart.items[existingIndex].quantity = newQty;
    } else {
      if (qtyToAdd > variantInfo.stock) {
        throw ApiError.badRequest(`Cannot add ${qtyToAdd} items. Only ${variantInfo.stock} in stock.`);
      }
      cart.items.push({ product: product._id, quantity: qtyToAdd, variantLabel: targetVariant });
    }

    await cart.save();
    return await this.getCart(userId);
  }

  /**
   * Update Quantity
   */
  static async updateQuantity(userId, productId, quantity, variantLabel = '') {
    const cart = await Cart.findOne({ user: userId });
    if (!cart) throw ApiError.notFound('Cart not found.');

    const product = await this.resolveProduct(productId);
    const targetProdId = product ? product._id.toString() : String(productId).trim();
    const targetVariant = String(variantLabel || '').trim().toLowerCase();

    const item = cart.items.find((i) => {
      if (i.product.toString() !== targetProdId) return false;
      if (!targetVariant) return true;
      return String(i.variantLabel || '').trim().toLowerCase() === targetVariant;
    });
    if (!item) throw ApiError.notFound('Item not in cart.');

    if (!product) throw ApiError.notFound('Product not found.');

    const variantInfo = this.resolveVariantInfo(product, item.variantLabel || variantLabel);
    const newQty = Math.max(1, parseInt(quantity, 10));
    if (newQty > variantInfo.stock) {
      throw ApiError.badRequest(`Only ${variantInfo.stock} units available in stock.`);
    }

    item.quantity = newQty;
    await cart.save();

    return await this.getCart(userId);
  }

  /**
   * Remove Item from Cart
   */
  static async removeItem(userId, productId, variantLabel = '') {
    const cart = await Cart.findOne({ user: userId });
    if (!cart) return await this.getCart(userId);

    const product = await this.resolveProduct(productId);
    const targetProdId = product ? product._id.toString() : String(productId).trim();
    const targetVariant = String(variantLabel || '').trim().toLowerCase();

    cart.items = cart.items.filter((i) => {
      if (i.product.toString() !== targetProdId) return true;
      if (!targetVariant) return false;
      return String(i.variantLabel || '').trim().toLowerCase() !== targetVariant;
    });
    await cart.save();

    return await this.getCart(userId);
  }

  /**
   * Clear Cart
   */
  static async clearCart(userId) {
    await Cart.findOneAndUpdate({ user: userId }, { items: [] });
    return { message: 'Cart cleared successfully.' };
  }
}

