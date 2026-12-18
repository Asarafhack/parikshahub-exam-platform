import { createResultApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.RESULT_PORT ?? 4008);
const app = createResultApp();
app.listen(port, () => {
  console.log(`Result service listening on port ${port}`);
});
