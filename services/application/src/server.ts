import { createApplicationApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.APPLICATION_PORT ?? 4001);
const app = createApplicationApp();
app.listen(port, () => {
  console.log(`Application service listening on port ${port}`);
});
