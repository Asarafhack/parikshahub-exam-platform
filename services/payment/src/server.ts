import { createPaymentApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.PAYMENT_PORT ?? 4002);
const app = createPaymentApp();
app.listen(port, () => {
  console.log(`Payment service listening on port ${port}`);
});
