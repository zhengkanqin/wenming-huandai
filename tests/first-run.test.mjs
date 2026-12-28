import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { initialAdminPassword } from '../lib/first-admin.mjs';
import { fixture } from '../tools/test-service.mjs';

test('首次启动只在本机交互终端生成随机密码，部署时使用单独提供的密钥', async () => {
  const messages = [];
  const tty = {isTTY: true, write: value => messages.push(value)};
  const random = initialAdminPassword(false, {}, tty);
  assert.ok(random.length >= 12 && messages[0].includes(random));
  assert.notEqual(initialAdminPassword(false, {}, tty), random);
  assert.throws(() => initialAdminPassword(true, {}, tty), /INITIAL_ADMIN_PASSWORD/);
  assert.throws(() => initialAdminPassword(false, {}, {isTTY: false}), /INITIAL_ADMIN_PASSWORD/);
  assert.throws(() => initialAdminPassword(true, {INITIAL_ADMIN_PASSWORD: 'short'}), /12/);
  await mkdir('.cache', {recursive: true});
  const file = join(await mkdtemp(join(process.cwd(), '.cache', 'test-secret-')), 'input');
  await writeFile(file, random + '\r\n', {mode: 0o600});
  assert.equal(initialAdminPassword(true, {INITIAL_ADMIN_PASSWORD_FILE: file}, tty), random);
  assert.throws(() => initialAdminPassword(true, {
    INITIAL_ADMIN_PASSWORD_FILE: file, INITIAL_ADMIN_PASSWORD: random
  }), /一项/);
  assert.equal(messages.length, 2);
  await unlink(file);
});

for (const production of [false, true]) {
  test((production ? '生产' : '本地') + '环境仅创建 admin，重启保留账号且不加载测试内容', async t => {
    const initialPassword = randomBytes(24).toString('base64url');
    const f = await fixture({production, samples: false, initialPassword});
    t.after(f.close);
    const c = f.client(), state = await c.login('admin', initialPassword);
    assert.deepEqual(Object.keys(state.accounts), ['admin']);
    assert.equal(state.user.superuser, true);
    assert.equal(state.meta.demo, !production);
    assert.equal(state.controlPlane.hosts.length, 0);
    assert.equal(state.controlPlane.modules.length, 0);
    assert.equal(state.controlPlane.mappings.length, 0);
    assert.deepEqual(state.channels, []);
    assert.deepEqual(state.projects, []);
    assert.deepEqual(state.maps, []);
    assert.ok(state.controlPlane.channels.some(s => s.id === 'public'));
    assert.ok(state.controlPlane.channels.some(s => s.id === 'private-admin'));
    assert.ok(!f.logs().includes(initialPassword));
    assert.ok(!JSON.stringify(state).includes(initialPassword));
    await f.close();
    assert.ok(!(await readFile(join(f.dir, 'pocket.sqlite'))).includes(initialPassword));
    const restart = await fixture({production, samples: false, baseDir: f.dir, initialPassword: null});
    t.after(restart.close);
    assert.equal((await restart.client().login('admin', initialPassword)).user.superuser, true);
  });
}
