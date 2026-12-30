// Credenciais só são gravadas quando o chaveiro do sistema protege a chave de cifra.
async function assertSecureStorage(safeStorage, platform, account) {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('O armazenamento seguro do sistema não está disponível.');
  }
  if (platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') {
      throw new Error(`Configure GNOME Keyring ou KWallet antes de conectar a conta ${account}.`);
    }
  }
}

module.exports = { assertSecureStorage };
