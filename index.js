// -----------------------------------------------------------------------------
// Entry point of the Zyxel / DrayTek integration.
//
// The router is read over SNMP on the LAN (src/snmp.js, src/router.js) by a
// monitor (src/monitor.js) that publishes the states, scene events and the
// transport badge; src/app.js registers the SDK handlers.
//
// The SDK reads GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN and
// GLADYS_INTEGRATION_SELECTOR, provided by the Gladys supervisor.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createApp } from './src/app.js';

const gladys = new GladysIntegration();
const monitor = createApp(gladys);

// SIGTERM/SIGINT: stop the timer, disconnect cleanly, exit 0.
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  monitor.stop();
});

logger.info('Starting the Zyxel / DrayTek integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
