const { randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { assertSecureStorage } = require('../secure-storage');

function validateAccount(input) {
  const key = typeof input?.key === 'string' ? input.key.trim() : '';
  const steamId = typeof input?.steamId === 'string' ? input.steamId.trim() : '';
  if (!/^[0-9a-f]{32}$/i.test(key)) {
    throw new Error('A chave da Steam tem 32 letras e números. Confira se copiou inteira.');
  }
  if (!/^7656119\d{10}$/.test(steamId)) {
    throw new Error('O SteamID tem 17 números e começa com 7656119.');
  }
  return { key, steamId };
}

// Guarda a chave cifrada pelo chaveiro do sistema. Ela não volta para a interface.
class SteamAccount {
  constructor({ userDataPath, safeStorage, platform = process.platform }) {
    this.safeStorage = safeStorage;
    this.platform = platform;
    this.directory = path.join(userDataPath, 'steam');
    this.file = path.join(this.directory, 'credentials.bin');
  }

  async read() {
    let encrypted;
    try {
      encrypted = await readFile(this.file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
    await this.assertAvailable();
    const { result } = await this.safeStorage.decryptStringAsync(encrypted);
    return validateAccount(JSON.parse(result));
  }

  assertAvailable() {
    return assertSecureStorage(this.safeStorage, this.platform, 'Steam');
  }

  async save(account) {
    await this.assertAvailable();
    const encrypted = await this.safeStorage.encryptStringAsync(
      JSON.stringify(validateAccount(account)),
    );
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temporary = path.join(this.directory, `.credentials-${randomUUID()}`);
    try {
      await writeFile(temporary, encrypted, { mode: 0o600, flag: 'wx' });
      await rename(temporary, this.file);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async remove() {
    await rm(this.file, { force: true });
  }
}

module.exports = { SteamAccount, validateAccount };
