import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env file from backend root or current working directory
const envPath = path.resolve(__dirname, '../../.env');

const result = dotenv.config({ path: envPath });

if (result.error && (!process.env.NODE_ENV || process.env.NODE_ENV === 'development')) {
  console.warn('No local .env file loaded (using process environment variables):', result.error.message);
}

const envSchema = z.object({
  PORT: z.string().default('5000').transform((val) => parseInt(val, 10)),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_URL: z.string().default('http://localhost:5173'),
  FRONTEND_URL: z.string().default(''),
  PUBLIC_URL: z.string().default(''),
  VERCEL_URL: z.string().default(''),

  
MONGODB_URI: z.string()
  .min(1, 'MONGODB_URI is required')
  .refine(
    (uri) => {
      try {
        const parsed = new URL(uri);

        if (parsed.protocol === 'mongodb+srv:') {
          return !parsed.port;
        }

        return parsed.protocol === 'mongodb:';
      } catch {
        return false;
      }
    },
    'Invalid MongoDB URI or port configuration'
  ),


  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters long'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters long'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_SALT_ROUNDS: z.string().default('12').transform((val) => parseInt(val, 10)),

  ADMIN_NAME: z.string().default('GROVE Super Admin'),
  ADMIN_EMAIL: z.string().email('ADMIN_EMAIL must be a valid email address').default('admin@grove.com'),
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters').default('Admin@123'),

  EMAIL_FROM: z.string().default('GROVE Platform Support <noreply@grove.com>'),
  EMAILJS_SERVICE_ID: z.string().default(''),
  EMAILJS_TEMPLATE_ID: z.string().default(''),
  EMAILJS_PUBLIC_KEY: z.string().default(''),
  EMAILJS_PRIVATE_KEY: z.string().default(''),
  EMAIL_TIMEOUT_MS: z.string().default('10000').transform((val) => parseInt(val, 10))
});

const parseEnv = () => {
  try {
    return envSchema.parse(process.env);
  } catch (err) {
    if (err instanceof z.ZodError) {
      console.error('❌ Environment Variable Validation Failed:');
      err.errors.forEach((e) => {
        console.error(`   - ${e.path.join('.')}: ${e.message}`);
      });
      process.exit(1);
    }
    throw err;
  }
};

export const env = parseEnv();

