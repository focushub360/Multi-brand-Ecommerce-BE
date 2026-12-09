import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { User } from '../src/modules/users/user.model.js';
import { Dealer } from '../src/modules/dealers/dealer.model.js';
import { PasswordResetOtp, RefreshToken } from '../src/modules/auth/auth.model.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { env } from '../src/config/env.js';

describe('Forgot Password OTP Flow', () => {
  const originalServiceId = env.EMAILJS_SERVICE_ID;
  const originalTemplateId = env.EMAILJS_TEMPLATE_ID;
  const originalPublicKey = env.EMAILJS_PUBLIC_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();
    env.EMAILJS_SERVICE_ID = 'service_test';
    env.EMAILJS_TEMPLATE_ID = 'template_test';
    env.EMAILJS_PUBLIC_KEY = 'pub_test_key';
  });

  afterEach(() => {
    env.EMAILJS_SERVICE_ID = originalServiceId;
    env.EMAILJS_TEMPLATE_ID = originalTemplateId;
    env.EMAILJS_PUBLIC_KEY = originalPublicKey;
    vi.unstubAllGlobals();
  });

  it('rejects unregistered email with 404 suggesting sign up', async () => {
    vi.spyOn(User, 'findOne').mockResolvedValue(null);
    vi.spyOn(Dealer, 'findOne').mockResolvedValue(null);

    await expect(AuthService.sendForgotPasswordCode('unknown@example.com')).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('Try signing up')
    });
  });

  it('sends 6-digit OTP via Resend for registered user and resets password on valid code', async () => {
    const fakeUser = {
      _id: '65f000000000000000000011',
      name: 'Ramesh Farmer',
      email: 'ramesh@example.com',
      password: 'OldPassword@1',
      mustChangePassword: false,
      save: vi.fn().mockResolvedValue(undefined)
    };

    vi.spyOn(User, 'findOne').mockResolvedValue(fakeUser);
    vi.spyOn(Dealer, 'findOne').mockResolvedValue(null);
    vi.spyOn(PasswordResetOtp, 'deleteMany').mockResolvedValue({ deletedCount: 0 });

    let savedOtpDoc = null;
    vi.spyOn(PasswordResetOtp, 'create').mockImplementation(async (doc) => {
      savedOtpDoc = {
        ...doc,
        _id: '65f000000000000000000099',
        attempts: 0,
        usedAt: null,
        save: vi.fn().mockResolvedValue(undefined)
      };
      return savedOtpDoc;
    });

    let sentCode = '';
    const fetchMock = vi.fn().mockImplementation(async (_url, opts) => {
      const parsed = JSON.parse(opts.body);
      const textBody = parsed.template_params?.message_text || parsed.text || '';
      const match = String(textBody).match(/(\d{6})/);
      sentCode = match ? match[1] : '';
      return { ok: true, text: async () => 'OK' };
    });
    vi.stubGlobal('fetch', fetchMock);

    const sendRes = await AuthService.sendForgotPasswordCode('ramesh@example.com');
    expect(sendRes.message).toContain('ramesh@example.com');
    expect(sentCode).toMatch(/^\d{6}$/);

    vi.spyOn(PasswordResetOtp, 'findOne').mockReturnValue({
      sort: vi.fn().mockResolvedValue(savedOtpDoc)
    });

    await expect(
      AuthService.verifyForgotPasswordCode({ email: 'ramesh@example.com', code: '000000' === sentCode ? '111111' : '000000' })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(savedOtpDoc.attempts).toBe(1);

    const verifyRes = await AuthService.verifyForgotPasswordCode({
      email: 'ramesh@example.com',
      code: sentCode
    });
    expect(verifyRes.verified).toBe(true);

    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockResolvedValue(fakeUser)
    });
    vi.spyOn(RefreshToken, 'updateMany').mockResolvedValue({ modifiedCount: 1 });

    const resetRes = await AuthService.resetForgotPassword({
      email: 'ramesh@example.com',
      code: sentCode,
      newPassword: 'NewStrong@123'
    });

    expect(resetRes.message).toContain('Password reset successfully');
    expect(fakeUser.password).toBe('NewStrong@123');
    expect(fakeUser.save).toHaveBeenCalledTimes(1);
    expect(savedOtpDoc.usedAt).toBeInstanceOf(Date);
  });
});
