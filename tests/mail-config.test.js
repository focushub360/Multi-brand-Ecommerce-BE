import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createTransport, mailEnv } = vi.hoisted(() => ({
  createTransport: vi.fn(),
  mailEnv: {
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

describe('SMTP transport configuration', () => {
  beforeEach(() => {
    createTransport.mockReset();
    mailEnv.SMTP_PORT = 587;
    mailEnv.SMTP_SECURE = true;
    createTransport.mockReturnValue({
      verify: vi.fn().mockResolvedValue(undefined)
    });
  });

  it.each([
    { port: 587, configuredSecure: true, expectedSecure: false },
    { port: 465, configuredSecure: false, expectedSecure: true }
  ])('uses the correct TLS mode for SMTP port $port', async ({ port, configuredSecure, expectedSecure }) => {
    mailEnv.SMTP_PORT = port;
    mailEnv.SMTP_SECURE = configuredSecure;

    await getMailTransporter();

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      port,
      secure: expectedSecure
    }));
  });
});
