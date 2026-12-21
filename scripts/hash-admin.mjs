import { randomBytes, scryptSync } from 'node:crypto';

const password = process.env.TOMATO_ADMIN_PASSWORD;
if (!password || password.length < 16) {
  console.error('Set TOMATO_ADMIN_PASSWORD to a password of at least 16 characters');
  process.exit(1);
}
const salt = randomBytes(16);
console.log(`ADMIN_PASSWORD_HASH=${salt.toString('hex')}.${scryptSync(password, salt, 64).toString('hex')}`);
