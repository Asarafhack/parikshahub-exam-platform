import { createAllocationApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.ALLOCATION_PORT ?? 4003);
const app = createAllocationApp();
app.listen(port, () => {
  console.log(`Allocation service listening on port ${port}`);
});
