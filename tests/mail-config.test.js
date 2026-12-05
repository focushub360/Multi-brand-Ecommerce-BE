import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createTransport, mailEnv } = vi.hoisted(() => ({
  createTransport: vi.fn(),
  mailEnv: {
    NODE_ENV: 'test',
    CLIENT_URL: 'https://grove.example.com/, https://preview.example.com',
    EMAIL_FROM: '"GROVE Support <support@grove.com>"',
    EMAIL_TIMEOUT_MS: 5000,
    RESEND_API_KEY: '',
    BREVO_API_KEY: '',
    SMTP_USER: 'smtp-user',
    SMTP_PASSWORD: 'smtp-password',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: 587,
    SMTP_SECURE: true
  }
}));

vi.mock('nodemailer', () => ({ default: { createTransport } }));
vi.mock('../src/config/env.js', () => ({ env: mailEnv }));

import { getMailTransporter } from '../src/config/mail.js';
import { getClientBaseUrl, sendEmail } from '../src/utils/sendEmail.js';

describe('SMTP transport configuration', () => {
  beforeEach(() => {
    createTransport.mockReset();
    mailEnv.SMTP_PORT = 587;
    mailEnv.SMTP_SECURE = true;
    mailEnv.RESEND_API_KEY = '';
    mailEnv.BREVO_API_KEY = '';
    createTransport.mockReturnValue({
      verify: vi.fn().mockResolvedValue(undefined),
      sendMail: vi.fn().mockResolvedValue({ messageId: 'smtp-1' }),
      close: vi.fn()
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { port: 587, configuredSecure: true, expectedSecure: false },
    { port: 465, configuredSecure: false, expectedSecure: true }
  ])('uses the correct TLS mode for SMTP port $port without calling verify()', async ({ port, configuredSecure, expectedSecure }) => {
    mailEnv.SMTP_PORT = port;
    mailEnv.SMTP_SECURE = configuredSecure;

    const transporter = await getMailTransporter();

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      port,
      secure: expectedSecure
    }));
    expect(transporter.verify).not.toHaveBeenCalled();
  });

  it('normalizes CLIENT_URL from comma-separated origins and trailing slashes', () => {
    expect(getClientBaseUrl()).toBe('https://grove.example.com');
  });

  it('dispatches via Resend HTTPS API when RESEND_API_KEY is configured', async () => {
    mailEnv.RESEND_API_KEY = 're_test_key';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'resend-msg-1' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sendEmail({
      to: 'dealer@example.com',
      subject: 'Test',
      html: '<p>Hello</p>'
    });

    expect(res).toEqual({ success: true, messageId: 'resend-msg-1', provider: 'resend' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({ method: 'POST' })
    );
    expect(createTransport).not.toHaveBeenCalled();
  });
});
