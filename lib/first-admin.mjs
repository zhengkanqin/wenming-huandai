import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Called only while creating the first administrator, never on a routine restart.
export function initialAdminPassword(live, env = process.env, terminal = process.stdout) {
  const file = env.INITIAL_ADMIN_PASSWORD_FILE;
  if (file && env.INITIAL_ADMIN_PASSWORD) {
    throw Error('请只设置 INITIAL_ADMIN_PASSWORD_FILE 和 INITIAL_ADMIN_PASSWORD 中的一项');
  }
  const provided = file ? readFileSync(file, 'utf8').replace(/\r?\n$/, '') : env.INITIAL_ADMIN_PASSWORD;
  if (provided !== undefined) {
    if (provided.trim().length < 12 || provided.length > 128 || /[\r\n\0]/.test(provided)) {
      throw Error('管理员初始密码应为单行，长度为 12 到 128 个字符');
    }
    return provided;
  }
  if (live || !terminal.isTTY) {
    throw Error('首次启动请设置 INITIAL_ADMIN_PASSWORD_FILE 或 INITIAL_ADMIN_PASSWORD');
  }
  const password = randomBytes(18).toString('base64url');
  terminal.write('首次启动，本机 admin 的随机密码为 ' + password + '\n请登录后修改密码。\n');
  return password;
}
