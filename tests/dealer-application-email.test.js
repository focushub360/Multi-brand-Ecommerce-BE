import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mailEnv } = vi.hoisted(() => ({
  mailEnv: {
    ADMIN_EMAIL: 'admin@grove.com',
    EMAIL_FROM: 'GROVE Platform Support <noreply@grove.com>',
    EMAIL_TIMEOUT_MS: 5000,
    EMAILJS_SERVICE_ID: 'service_test',
    EMAILJS_TEMPLATE_ID: 'template_test',
    EMAILJS_PUBLIC_KEY: 'pub_test_key',
    EMAILJS_PRIVATE_KEY: 'priv_test_key',
    CLIENT_URL: 'http://localhost:5174'
  }
}));

vi.mock('../src/config/env.js', () => ({ env: mailEnv }));

import { sendDealerApplicationNotification } from '../src/utils/sendEmail.js';

describe('Dealer application email notification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends application details to the configured admin via EmailJS and escapes HTML content', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'OK'
    });
    vi.stubGlobal('fetch', fetchMock);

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
    expect(result.provider).toBe('emailjs');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.emailjs.com/api/v1.0/email/send',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('&lt;script&gt;alert(1)&lt;/script&gt;')
      })
    );
  });
});
