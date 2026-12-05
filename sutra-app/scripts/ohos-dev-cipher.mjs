// 复刻 DevEco hvigor-ohos-plugin 之 DecipherUtil（`decipher-util.js`）
// —— 仅用于 build-profile.json5 签名口令之加解密。
//
// **为何须加密形口令**：hvigor 校验 signingConfigs 时，恒以
// `DecipherUtil.decryptPwd(materialDir, ...)` 解密 `keyPassword`／
// `storePassword`（AES-128-GCM，密钥自 p12 旁之 `material/`
// 目录派生）—— 明文口令必失败（00303116／00303117）。
//
// 密钥派生：`material/fd/{0,1,2}` 三段 16 字节与固定 COMPONENT
// 逐字节异或 → `pbkdf2Sync(xor, material/ac 之盐, 10000, 16, sha256)`
// 得 rootKey → rootKey 解密 `material/ce`（48 字节）得 AES 密钥。
//
// 用法（materialDir 取 p12 所在目录，即含 `material/` 子目录者）：
//   node scripts/ohos-dev-cipher.mjs encrypt keys/ohos '新口令明文'
//   → 输出加密形 hex，写入 ohos/build-profile.json5 之 keyPassword/storePassword
//   node scripts/ohos-dev-cipher.mjs decrypt keys/ohos '<加密形hex>'
//   → 验证（应还原口令明文）
//
// debug 配置之口令同理（materialDir 为 ~/.ohos/config）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const COMPONENT = Int8Array.from([49, 243, 9, 115, 214, 175, 91, 184, 211, 190, 177, 88, 101, 131, 192, 119]);
const DS = '.DS_Store';

function readDirBytes(p) {
  const entries = fs.readdirSync(p).filter((n) => n !== DS);
  if (entries.length !== 1) throw new Error(`目录须恰含一文件：${p}`);
  return new Int8Array(fs.readFileSync(path.join(p, entries[0])));
}

function getKey(materialDir) {
  const matDir = path.join(materialDir, 'material');
  const fdDir = path.join(matDir, 'fd');
  const fdEntries = fs.readdirSync(fdDir).filter((n) => n !== DS);
  if (fdEntries.length !== 3) throw new Error('fd 须含三目录');
  const parts = fdEntries.sort().map((n) => readDirBytes(path.join(fdDir, n)));
  parts.push(COMPONENT);
  parts.forEach((p) => { if (p.length !== 16) throw new Error('材料片段须为 16 字节'); });
  let x = Buffer.from(parts[0]);
  for (let i = 1; i < parts.length; i++) {
    const b = Buffer.from(parts[i]);
    const out = Buffer.alloc(16);
    for (let j = 0; j < 16; j++) out[j] = x[j] ^ b[j];
    x = out;
  }
  const salt = readDirBytes(path.join(matDir, 'ac'));
  const rootKey = crypto.pbkdf2Sync(x.toString(), salt, 10000, 16, 'sha256');
  const work = readDirBytes(path.join(matDir, 'ce'));
  return new Int8Array(decrypt(rootKey, work));
}

// data 格式：4 字节 head（ivLen = len - 4 - head）+ iv + 密文 + 16 字节 GCM tag
function decrypt(key, data) {
  const head = ((data[0] & 255) << 24) | ((data[1] & 255) << 16) | ((data[2] & 255) << 8) | (data[3] & 255);
  const ivLen = data.length - 4 - head;
  const ctIv = data.slice(4, 4 + ivLen);
  const ct = data.slice(4 + ivLen, data.length - 16);
  const tag = data.slice(data.length - 16);
  const d = crypto.createDecipheriv('aes-128-gcm', key, ctIv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

function encrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-128-gcm', key, iv);
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  const tag = c.getAuthTag();
  const head = Buffer.alloc(4);
  head.writeUInt32BE(ct.length + 16); // 使 ivLen = len - 4 - head = 12
  return Buffer.concat([head, iv, ct, tag]);
}

const [mode, materialDir, value] = process.argv.slice(2);
if (!mode || !materialDir || !value) {
  console.error('用法：node scripts/ohos-dev-cipher.mjs encrypt|decrypt <materialDir> <value>');
  process.exit(1);
}
const key = getKey(materialDir);
if (mode === 'decrypt') {
  const data = new Int8Array(Buffer.from(value, 'hex'));
  console.log(decrypt(key, data).toString('utf8'));
} else if (mode === 'encrypt') {
  console.log(encrypt(key, value).toString('hex'));
} else {
  console.error('用法：node scripts/ohos-dev-cipher.mjs encrypt|decrypt <materialDir> <value>');
  process.exit(1);
}
