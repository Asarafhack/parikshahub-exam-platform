import { createScanningApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.SCANNING_PORT ?? 4005);
const app = createScanningApp();
app.listen(port, () => {
  console.log(`Scanning service listening on port ${port}`);
});
