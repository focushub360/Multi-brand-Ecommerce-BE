import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mailEnv } = vi.hoisted(() => ({
  mailEnv: {
    NODE_ENV: 'test',
    CLIENT_URL: 'https://grove.example.com/, https://preview.example.com',
    FRONTEND_URL: '',
    PUBLIC_URL: '',
    VERCEL_URL: '',
    ADMIN_EMAIL: 'admin@grove.com',
    EMAIL_FROM: '"GROVE Support <support@grove.com>"',
    EMAIL_TIMEOUT_MS: 5000,
    EMAILJS_SERVICE_ID: '',
    EMAILJS_TEMPLATE_ID: '',
    EMAILJS_PUBLIC_KEY: '',
    EMAILJS_PRIVATE_KEY: ''
  }
}));

vi.mock('../src/config/env.js', () => ({ env: mailEnv }));

import { getClientBaseUrl, sendEmail } from '../src/utils/sendEmail.js';

describe('EmailJS mail configuration', () => {
  beforeEach(() => {
    mailEnv.EMAILJS_SERVICE_ID = '';
    mailEnv.EMAILJS_TEMPLATE_ID = '';
    mailEnv.EMAILJS_PUBLIC_KEY = '';
    mailEnv.EMAILJS_PRIVATE_KEY = '';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes CLIENT_URL from comma-separated origins and trailing slashes', () => {
    expect(getClientBaseUrl()).toBe('https://grove.example.com');
  });

  it('dispatches via EmailJS REST API when EmailJS env vars are configured', async () => {
    mailEnv.EMAILJS_SERVICE_ID = 'service_test';
    mailEnv.EMAILJS_TEMPLATE_ID = 'template_test';
    mailEnv.EMAILJS_PUBLIC_KEY = 'pub_test_key';
    mailEnv.EMAILJS_PRIVATE_KEY = 'priv_test_key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'OK'
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sendEmail({
      to: 'dealer@example.com',
      subject: 'Test',
      html: '<p>Hello</p>'
    });

    expect(res).toEqual({ success: true, messageId: 'OK', provider: 'emailjs' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.emailjs.com/api/v1.0/email/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json'
        })
      })
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.service_id).toBe('service_test');
    expect(body.template_id).toBe('template_test');
    expect(body.user_id).toBe('pub_test_key');
    expect(body.accessToken).toBe('priv_test_key');
    expect(body.template_params.to_email).toBe('dealer@example.com');
    expect(body.template_params.subject).toBe('Test');
    expect(body.template_params.message_html).toBe('<p>Hello</p>');
  });

  it('returns an error when EmailJS config is missing', async () => {
    const res = await sendEmail({
      to: 'dealer@example.com',
      subject: 'Test',
      html: '<p>Hello</p>'
    });

    expect(res).toEqual({
      success: false,
      error: 'EmailJS is not configured (missing: EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY).'
    });
  });

  it('returns an error when EmailJS API responds with an HTTP error', async () => {
    mailEnv.EMAILJS_SERVICE_ID = 'service_test';
    mailEnv.EMAILJS_TEMPLATE_ID = 'template_test';
    mailEnv.EMAILJS_PUBLIC_KEY = 'pub_test_key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => 'Invalid service_id'
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sendEmail({
      to: 'dealer@example.com',
      subject: 'Test',
      html: '<p>Hello</p>'
    });

    expect(res).toEqual({ success: false, error: 'Invalid service_id' });
  });
});
