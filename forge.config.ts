import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerAppImage } from '@reforged/maker-appimage';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { version } from './package.json';

const config: ForgeConfig = {
  packagerConfig: {
    name: 'Bealight',
    executableName: 'bealight',
    icon: 'src/assets/icon',
    asar: true,
  },
  rebuildConfig: {},
  hooks: {
    // O SQLite vem compilado para todos os sistemas. Só o deste pacote serve, e os outros
    // ainda impedem a criação do .rpm.
    packageAfterPrune: async (_config, buildPath, _electronVersion, platform, arch) => {
      const directory = path.join(buildPath, 'node_modules/better-sqlite3/prebuilds');
      const others = (await readdir(directory)).filter((name) => name !== `${platform}-${arch}.node`);
      await Promise.all(others.map((name) => rm(path.join(directory, name))));
    },
  },
  makers: [
    new MakerSquirrel({ setupIcon: 'src/assets/icon.ico' }),
    new MakerZIP({}, ['darwin', 'linux']),
    new MakerDeb({
      options: {
        name: 'bealight',
        productName: 'Bealight',
        icon: 'src/assets/icon.png',
        categories: ['Game'],
      },
    }),
    new MakerRpm({
      options: {
        name: 'bealight',
        productName: 'Bealight',
        // Com "~", o Fedora entende que 1.0.0-beta.1 vem antes de 1.0.0.
        version: version.replace('-', '~'),
        license: 'MIT',
        icon: 'src/assets/icon.png',
        categories: ['Game'],
      },
    }),
    new MakerAppImage({
      options: {
        // Versão fixa: a padrão da ferramenta muda sem aviso.
        runtime:
          'https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64',
        name: 'bealight',
        productName: 'Bealight',
        icon: 'src/assets/icon.png',
        categories: ['Game'],
      },
    }),
  ],
  plugins: [
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
