import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMailTransporter } = vi.hoisted(() => ({
  getMailTransporter: vi.fn()
}));

vi.mock('../src/config/mail.js', () => ({ getMailTransporter }));

import { env } from '../src/config/env.js';
import { sendDealerApplicationNotification } from '../src/utils/sendEmail.js';

describe('Dealer application email notification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends application details to the configured admin and escapes HTML content', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'message-1' });
    getMailTransporter.mockResolvedValue({ sendMail });

    const result = await sendDealerApplicationNotification({
      dealerCode: 'DEALER_001',
      businessName: '<script>alert(1)</script>',
      ownerName: 'Sample Owner',
      officialEmail: 'owner@example.com',
      phone: '1234567890',
      primaryCategoryName: 'Agriculture',
      gstin: 'GSTIN123'
    });

    expect(result.success).toBe(true);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: env.ADMIN_EMAIL,
      subject: expect.stringContaining('New dealer application'),
      html: expect.stringContaining('&lt;script&gt;alert(1)&lt;/script&gt;'),
      text: expect.stringContaining('DEALER_001')
    }));
  });
});
