import nodemailer from 'nodemailer';
import { env } from './env.js';

// Do NOT cache across serverless invocations — build fresh from current env values
export const getMailTransporter = async () => {
  if (!env.SMTP_USER || !env.SMTP_PASSWORD) {
    throw new Error('SMTP credentials missing. Configure SMTP_USER and SMTP_PASSWORD to send email.');
  }

  const secure = env.SMTP_PORT === 465
    ? true
    : env.SMTP_PORT === 587
      ? false
      : env.SMTP_SECURE;

  if (secure !== env.SMTP_SECURE) {
    console.warn(`SMTP port ${env.SMTP_PORT} requires secure=${secure}; overriding SMTP_SECURE=${env.SMTP_SECURE}.`);
  }

  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASSWORD
    },
    tls: {
      rejectUnauthorized: env.NODE_ENV === 'production'
    }
  });
};

export const verifyMailTransport = async () => {
  const transporter = await getMailTransporter();
  try {
    await transporter.verify();
    console.log(`✅ SMTP connected: ${env.SMTP_HOST}:${env.SMTP_PORT} as ${env.SMTP_USER}`);
    return true;
  } finally {
    transporter.close?.();
  }
};
