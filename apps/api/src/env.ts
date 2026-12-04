import { config } from 'dotenv';
import { resolve } from 'node:path';

// Load environment variables before any module reads process.env at import time
// (for example JwtModule.register in app.module.ts).
config({ path: resolve(__dirname, '../../../.env') });
