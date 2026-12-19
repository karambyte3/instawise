import { Logger } from '@nestjs/common';

import { createApp } from './app.factory.js';
import { loadConfig } from './config/env.js';

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.port);
new Logger('Bootstrap').log(`API listening on port ${config.port} (${config.nodeEnv})`);
