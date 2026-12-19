import { Global, Module } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { TokenCipher } from './token-cipher.js';

@Global()
@Module({
  providers: [
    {
      provide: TokenCipher,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => new TokenCipher(c.tokenKeys, c.activeTokenKeyId),
    },
  ],
  exports: [TokenCipher],
})
export class CryptoModule {}
