import mongoose, { Schema } from 'mongoose';

const reviewReplySchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      required: true
    },
    authorName: {
      type: String,
      required: true,
      trim: true
    },
    authorRole: {
      type: String,
      enum: ['USER', 'DEALER', 'SUPER_ADMIN'],
      default: 'USER'
    },
    comment: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000
    },
    deleteRequested: {
      type: Boolean,
      default: false
    },
    deleteRequestReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    deleteRequestedAt: {
      type: Date,
      default: null
    }
  },
  {
    _id: true,
    timestamps: { createdAt: true, updatedAt: false }
  }
);

const reviewSchema = new Schema(
  {
    product: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true
    },
    dealer: {
      type: Schema.Types.ObjectId,
      ref: 'Dealer',
      required: true,
      index: true
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: true
    },
    orderNumber: {
      type: String,
      required: true
    },
    customer: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    authorName: {
      type: String,
      required: true,
      trim: true
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5
    },
    title: {
      type: String,
      trim: true,
      maxlength: 120,
      default: ''
    },
    comment: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    verifiedPurchase: {
      type: Boolean,
      default: true
    },
    likes: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    replies: {
      type: [reviewReplySchema],
      default: []
    },
    deleteRequested: {
      type: Boolean,
      default: false
    },
    deleteRequestReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    deleteRequestedAt: {
      type: Date,
      default: null
    },
    deleteRequestedBy: {
      type: Schema.Types.ObjectId,
      ref: 'Dealer',
      default: null
    }
  },
  {
    timestamps: true
  }
);

// One review per customer per product per delivered order
reviewSchema.index({ product: 1, customer: 1, order: 1 }, { unique: true });

export const Review = mongoose.model('Review', reviewSchema);
