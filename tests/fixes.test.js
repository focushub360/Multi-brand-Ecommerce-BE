import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockNotificationCreate, mockSendDealerAppEmail } = vi.hoisted(() => ({
  mockNotificationCreate: vi.fn(),
  mockSendDealerAppEmail: vi.fn()
}));

vi.mock('../src/modules/admin/service/notification.service.js', () => ({
  NotificationService: { createNotification: mockNotificationCreate }
}));

vi.mock('../src/utils/sendEmail.js', () => ({
  sendDealerApplicationNotification: mockSendDealerAppEmail,
  sendDealerApprovalEmail: vi.fn().mockResolvedValue({ success: true }),
  sendDealerRejectionEmail: vi.fn().mockResolvedValue({ success: true })
}));

import { Dealer } from '../src/modules/dealers/dealer.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Category } from '../src/modules/categories/category.model.js';
import { AdminSettings } from '../src/modules/admin/models/adminSettings.model.js';
import { AdminService } from '../src/modules/admin/service/admin.service.js';
import { DealerService } from '../src/modules/dealers/dealer.service.js';
import { Product } from '../src/modules/products/product.model.js';
import { ProductService } from '../src/modules/products/product.service.js';
import { DealerOrder } from '../src/modules/orders/dealerOrder.model.js';
import { Order } from '../src/modules/orders/order.model.js';
import { OrderService } from '../src/modules/orders/order.service.js';
import { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { refreshToken } from '../src/modules/auth/auth.controller.js';

describe('Backend fixes verification', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('DealerService.submitApplication non-blocking notifications', () => {
    it('resolves immediately without waiting for slow email delivery', async () => {
      vi.spyOn(Dealer, 'findOne').mockReturnValue({ lean: async () => null });
      vi.spyOn(User, 'findOne').mockReturnValue({ lean: async () => null });
      vi.spyOn(Category, 'findOne').mockReturnValue({
        lean: async () => ({ _id: '65f000000000000000000001', name: 'Agriculture & Farming' })
      });
      vi.spyOn(AdminSettings, 'findOne').mockReturnValue({
        select: () => ({ lean: async () => ({ notifications: { emailOnNewKyc: true } }) })
      });
      vi.spyOn(Dealer, 'countDocuments').mockResolvedValue(0);
      vi.spyOn(Dealer, 'exists').mockResolvedValue(null);
      vi.spyOn(Dealer.prototype, 'save').mockResolvedValue(undefined);

      // Never-resolving email promise to prove submitApplication does not await email dispatch
      mockNotificationCreate.mockResolvedValue({});
      mockSendDealerAppEmail.mockImplementation(() => new Promise(() => {}));

      const result = await DealerService.submitApplication({
        businessName: 'Fast Agro Depot',
        businessType: 'Authorized Dealer',
        primaryCategory: 'Agriculture & Farming',
        ownerName: 'Ramesh',
        officialEmail: 'fast@agro.com',
        phone: '9876543210',
        gstin: '27ABCDE1234F1Z5',
        pan: 'ABCDE1234F',
        businessAddress: { address: 'Plot 1', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
        warehouseAddress: 'Plot 1, Pune'
      });

      expect(result.dealerCode).toBe('DEALER_001');
      expect(mockSendDealerAppEmail).toHaveBeenCalledTimes(1);
    });

    it('recovers from stale lastLogin_1 unique index duplicate key error and retries save', async () => {
      vi.spyOn(Dealer, 'findOne').mockReturnValue({ lean: async () => null });
      vi.spyOn(User, 'findOne').mockReturnValue({ lean: async () => null });
      vi.spyOn(Category, 'findOne').mockReturnValue({
        lean: async () => ({ _id: '65f000000000000000000001', name: 'Agriculture & Farming' })
      });
      vi.spyOn(AdminSettings, 'findOne').mockReturnValue({
        select: () => ({ lean: async () => ({ notifications: { emailOnNewKyc: false } }) })
      });
      vi.spyOn(Dealer, 'countDocuments').mockResolvedValue(0);
      vi.spyOn(Dealer, 'exists').mockResolvedValue(null);

      const dupErr = Object.assign(new Error('E11000 duplicate key error'), {
        code: 11000,
        keyPattern: { lastLogin: 1 }
      });
      const saveSpy = vi.spyOn(Dealer.prototype, 'save')
        .mockRejectedValueOnce(dupErr)
        .mockResolvedValueOnce(undefined);
      const dropIndexSpy = vi.spyOn(Dealer.collection, 'dropIndex').mockResolvedValue('ok');
      mockNotificationCreate.mockResolvedValue({});

      const result = await DealerService.submitApplication({
        businessName: 'Harish Manufacturer',
        businessType: 'Manufacturer',
        primaryCategory: 'Agriculture & Farming',
        ownerName: 'Harish',
        officialEmail: 'harishcharishc25@gmail.com',
        phone: '9819563126',
        gstin: '33ABCDE1234F1Z5',
        pan: 'ABCDE1234F',
        businessAddress: { address: 'Plot 42', city: 'Vellore', state: 'Tamil Nadu', pincode: '632602' },
        warehouseAddress: 'Plot 42, Vellore'
      });

      expect(dropIndexSpy).toHaveBeenCalledWith('lastLogin_1');
      expect(saveSpy).toHaveBeenCalledTimes(2);
      expect(result.officialEmail).toBe('harishcharishc25@gmail.com');
    });
  });

  describe('Dealer onboarding confirmation & verifyKyc gating', () => {
    it('rejects verifyKyc when dealer has not confirmed onboarding', async () => {
      vi.spyOn(Dealer, 'findById').mockResolvedValue({
        _id: 'dealer1',
        status: 'PENDING_KYC',
        mustChangePassword: false,
        bankVerificationStatus: 'SUBMITTED',
        onboardingConfirmed: false
      });

      await expect(
        DealerService.verifyKyc('dealer1', { id: 'admin1', role: 'SUPER_ADMIN' })
      ).rejects.toThrow(/confirm onboarding/i);
    });

    it('confirmOnboarding sets onboardingConfirmed and allows verifyKyc to succeed', async () => {
      const dealerDoc = {
        _id: 'dealer1',
        businessName: 'Test Dealer',
        status: 'PENDING_KYC',
        mustChangePassword: false,
        bankVerificationStatus: 'SUBMITTED',
        bankDetails: { accountNumber: '1234567890', ifsc: 'SBIN0001234' },
        onboardingConfirmed: false,
        kycDocuments: [{ toObject: () => ({ name: 'GST', url: 'https://x', status: 'Under Review' }) }],
        approvalHistory: [],
        save: vi.fn().mockResolvedValue(undefined)
      };

      vi.spyOn(Dealer, 'findById').mockResolvedValue(dealerDoc);
      vi.spyOn(AdminService, 'recordAuditLog').mockResolvedValue(undefined);

      const confirmRes = await DealerService.confirmOnboarding('dealer1');
      expect(confirmRes.onboardingConfirmed).toBe(true);
      expect(dealerDoc.onboardingConfirmed).toBe(true);

      const verifyRes = await DealerService.verifyKyc('dealer1', { id: 'admin1', role: 'SUPER_ADMIN' });
      expect(verifyRes.dealer.status).toBe('APPROVED');
      expect(verifyRes.dealer.bankVerificationStatus).toBe('VERIFIED');
    });
  });

  describe('ProductService.updateDealerProduct', () => {
    it('updates sku, gstRate, price, mrp and resets discount to 0 when mrp <= price', async () => {
      const productDoc = {
        _id: '65f000000000000000000010',
        dealer: 'dealer1',
        name: 'Old Name',
        sku: 'OLD-SKU',
        price: 800,
        mrp: 1000,
        discount: 20,
        gstRate: 12,
        save: vi.fn().mockResolvedValue(undefined)
      };

      vi.spyOn(Product, 'findById').mockResolvedValue(productDoc);
      vi.spyOn(Product, 'exists').mockResolvedValue(null);
      vi.spyOn(ProductService, 'syncProductsJson').mockResolvedValue(undefined);

      const updated = await ProductService.updateDealerProduct('dealer1', '65f000000000000000000010', {
        name: 'New Name',
        sku: 'new-sku',
        gstRate: 18,
        price: 1000,
        mrp: 1000
      });

      expect(updated.name).toBe('New Name');
      expect(updated.sku).toBe('NEW-SKU');
      expect(updated.gstRate).toBe(18);
      expect(updated.discount).toBe(0);
      expect(productDoc.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('auth.controller refreshToken precedence', () => {
    it('uses req.body.refreshToken over req.cookies.refreshToken when both are present', async () => {
      const refreshSpy = vi.spyOn(AuthService, 'refreshSession').mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh'
      });

      const req = {
        body: { refreshToken: 'body-role-token' },
        cookies: { refreshToken: 'other-role-cookie-token' },
        ip: '127.0.0.1',
        headers: {}
      };
      const res = {
        cookie: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn()
      };

      await refreshToken(req, res, vi.fn());

      expect(refreshSpy).toHaveBeenCalledWith(expect.objectContaining({
        refreshToken: 'body-role-token'
      }));
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe('DealerService.updateStoreSettings store name propagation', () => {
    it('updates Dealer.businessName, propagates dealerName to Product, and syncs catalog JSON', async () => {
      const dealerDoc = {
        _id: 'dealer-123',
        businessName: 'Old Store Name',
        warehouseAddress: 'Old Address',
        businessAddress: {},
        storeSettings: {},
        save: vi.fn().mockResolvedValue(undefined)
      };

      vi.spyOn(Dealer, 'findById').mockResolvedValue(dealerDoc);
      const updateManySpy = vi.spyOn(Product, 'updateMany').mockResolvedValue({ modifiedCount: 3 });
      const syncSpy = vi.spyOn(ProductService, 'syncProductsJson').mockResolvedValue(undefined);

      const result = await DealerService.updateStoreSettings('dealer-123', {
        businessName: '  New Agro Store  '
      });

      expect(dealerDoc.businessName).toBe('New Agro Store');
      expect(dealerDoc.save).toHaveBeenCalledTimes(1);
      expect(updateManySpy).toHaveBeenCalledWith(
        { dealer: 'dealer-123' },
        { $set: { dealerName: 'New Agro Store' } }
      );
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(result.dealer.businessName).toBe('New Agro Store');
    });
  });

  describe('AnalyticsService.getDealerAnalytics real DB metrics', () => {
    it('returns zeroed/real SLA metrics instead of fake 99% / 4.2 Hours for a new dealer with 0 orders', async () => {
      vi.spyOn(Dealer, 'findOne').mockReturnValue({
        lean: async () => ({
          _id: '65f000000000000000000099',
          dealerCode: 'DEALER_099',
          status: 'PENDING_KYC',
          bankVerificationStatus: 'SUBMITTED',
          storeSettings: { fulfillmentSLA: 99.0 }
        })
      });
      vi.spyOn(DealerOrder, 'find').mockReturnValue({
        sort: () => ({ lean: async () => [] })
      });
      vi.spyOn(Product, 'find').mockReturnValue({
        lean: async () => []
      });

      const res = await AnalyticsService.getDealerAnalytics('65f000000000000000000099');

      expect(res.isVerified).toBe(false);
      expect(res.kpis.grossRevenue).toBe(0);
      expect(res.kpis.totalOrders).toBe(0);
      expect(res.slaHealth).toEqual({
        compliance: '0%',
        avgDispatchHours: '—',
        repeatBuyers: '0%',
        inventoryParity: '0 Products'
      });
    });
  });

  describe('ProductService.adminUpdateProduct', () => {
    it('recalculates discount and syncs products JSON on price/mrp update', async () => {
      vi.spyOn(Product, 'findById').mockReturnValue({
        lean: async () => ({
          _id: '65f000000000000000000055',
          name: 'Admin Product',
          sku: 'ADM-1',
          price: 800,
          mrp: 1000
        })
      });
      const updatedDoc = {
        _id: '65f000000000000000000055',
        name: 'Admin Product Updated',
        price: 750,
        mrp: 1000,
        discount: 25,
        toObject: () => ({ _id: '65f000000000000000000055', name: 'Admin Product Updated', price: 750, mrp: 1000, discount: 25 })
      };
      const updateSpy = vi.spyOn(Product, 'findByIdAndUpdate').mockResolvedValue(updatedDoc);
      const syncSpy = vi.spyOn(ProductService, 'syncProductsJson').mockResolvedValue(undefined);
      vi.spyOn(AdminService, 'recordAuditLog').mockResolvedValue(undefined);

      const result = await ProductService.adminUpdateProduct(
        '65f000000000000000000055',
        { name: 'Admin Product Updated', price: 750, mrp: 1000 },
        { id: 'admin1', role: 'SUPER_ADMIN' }
      );

      expect(updateSpy).toHaveBeenCalledWith(
        '65f000000000000000000055',
        expect.objectContaining({ discount: 25 }),
        { new: true, runValidators: true }
      );
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(result.discount).toBe(25);
    });
  });

  describe('OrderService.updateDealerFulfillmentStatus store-off gating', () => {
    it('blocks order processing when dealer storeSettings.isOpen is false', async () => {
      vi.spyOn(DealerOrder, 'findOne').mockResolvedValue({
        _id: 'suborder1',
        dealer: 'dealer1',
        orderStatus: 'Placed'
      });
      vi.spyOn(Dealer, 'findById').mockReturnValue({
        select: () => ({ lean: async () => ({ storeSettings: { isOpen: false } }) })
      });

      await expect(
        OrderService.updateDealerFulfillmentStatus(
          { id: 'dealer1', dealerCode: 'DEALER_001' },
          'suborder1',
          { orderStatus: 'Processing' }
        )
      ).rejects.toThrow(/store is currently closed/i);
    });
  });

  describe('ProductService returnPolicy normalization', () => {
    it('forces returnWindowDays to 0 when returnType is NO_RETURN', async () => {
      const productDoc = {
        _id: '65f000000000000000000011',
        dealer: 'dealer1',
        name: 'Final Sale Item',
        sku: 'FS-1',
        price: 500,
        mrp: 600,
        discount: 17,
        save: vi.fn().mockResolvedValue(undefined)
      };
      vi.spyOn(Product, 'findById').mockResolvedValue(productDoc);
      vi.spyOn(ProductService, 'syncProductsJson').mockResolvedValue(undefined);

      const updated = await ProductService.updateDealerProduct('dealer1', '65f000000000000000000011', {
        returnPolicy: { returnType: 'NO_RETURN', returnWindowDays: 15 }
      });

      expect(updated.returnPolicy).toEqual({
        returnType: 'NO_RETURN',
        allowedReturnTypes: ['NO_RETURN'],
        allowedReturnReasons: [],
        returnWindowDays: 0
      });
    });

    it('preserves multiple allowedReturnTypes and allowedReturnReasons when dealer selects them', async () => {
      const productDoc = {
        _id: '65f000000000000000000012',
        dealer: 'dealer1',
        name: 'Multi Return Item',
        sku: 'MR-1',
        price: 1500,
        mrp: 1800,
        discount: 17,
        save: vi.fn().mockResolvedValue(undefined)
      };
      vi.spyOn(Product, 'findById').mockResolvedValue(productDoc);
      vi.spyOn(ProductService, 'syncProductsJson').mockResolvedValue(undefined);

      const updated = await ProductService.updateDealerProduct('dealer1', '65f000000000000000000012', {
        returnPolicy: {
          allowedReturnTypes: ['RETURN_AND_REFUND', 'REPLACEMENT_ONLY'],
          allowedReturnReasons: ['Damaged product received', 'Defective / Not working properly'],
          returnWindowDays: 10
        }
      });

      expect(updated.returnPolicy).toEqual({
        returnType: 'RETURN_AND_REFUND',
        allowedReturnTypes: ['RETURN_AND_REFUND', 'REPLACEMENT_ONLY'],
        allowedReturnReasons: ['Damaged product received', 'Defective / Not working properly'],
        returnWindowDays: 10
      });
    });
  });

  describe('OrderService.requestItemReturn', () => {
    it('rejects return request when product policy is NO_RETURN', async () => {
      vi.spyOn(Order, 'findOne').mockResolvedValue({
        _id: 'ord1',
        orderNumber: 'GRV-100001',
        orderStatus: 'Delivered',
        timeline: [{ status: 'Delivered', timestamp: new Date() }],
        items: [
          {
            _id: 'item1',
            product: 'prod1',
            name: 'Non-Returnable Seed',
            returnStatus: 'None',
            returnPolicy: { returnType: 'NO_RETURN', returnWindowDays: 0 }
          }
        ]
      });

      await expect(
        OrderService.requestItemReturn('user1', 'GRV-100001', {
          productId: 'prod1',
          reason: 'No longer needed'
        })
      ).rejects.toThrow(/non-returnable/i);
    });

    it('rejects non-damage reason when product policy is DAMAGED_ONLY, and persists valid damage return', async () => {
      const orderDoc = {
        _id: 'ord2',
        orderNumber: 'GRV-100002',
        orderStatus: 'Delivered',
        dealerOrders: [],
        timeline: [{ status: 'Delivered', timestamp: new Date() }],
        items: [
          {
            _id: 'item2',
            product: 'prod2',
            name: 'Smartphone',
            sku: 'PHN-1',
            returnStatus: 'None',
            returnPolicy: { returnType: 'DAMAGED_ONLY', returnWindowDays: 7 }
          }
        ],
        save: vi.fn().mockResolvedValue(undefined)
      };
      vi.spyOn(Order, 'findOne').mockResolvedValue(orderDoc);

      await expect(
        OrderService.requestItemReturn('user1', 'GRV-100002', {
          productId: 'prod2',
          reason: 'No longer needed'
        })
      ).rejects.toThrow(/damaged/i);

      const updated = await OrderService.requestItemReturn('user1', 'GRV-100002', {
        productId: 'prod2',
        reason: 'Damaged product received',
        comments: 'Screen cracked'
      });

      expect(updated.items[0].returnStatus).toBe('Requested');
      expect(updated.items[0].returnReason).toBe('Damaged product received');
      expect(orderDoc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects return reason not in dealer allowedReturnReasons', async () => {
      vi.spyOn(Order, 'findOne').mockResolvedValue({
        _id: 'ord3',
        orderNumber: 'GRV-100003',
        orderStatus: 'Delivered',
        dealerOrders: [],
        timeline: [{ status: 'Delivered', timestamp: new Date() }],
        items: [
          {
            _id: 'item3',
            product: 'prod3',
            name: 'Sensor',
            sku: 'SNS-1',
            returnStatus: 'None',
            returnPolicy: {
              returnType: 'RETURN_AND_REFUND',
              allowedReturnTypes: ['RETURN_AND_REFUND'],
              allowedReturnReasons: ['Defective / Not working properly'],
              returnWindowDays: 7
            }
          }
        ]
      });

      await expect(
        OrderService.requestItemReturn('user1', 'GRV-100003', {
          productId: 'prod3',
          requestedAction: 'RETURN_AND_REFUND',
          reason: 'No longer needed'
        })
      ).rejects.toThrow(/not allowed/i);
    });
  });
});
