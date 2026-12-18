import { createAdmitCardApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.ADMIT_CARD_PORT ?? 4004);
const app = createAdmitCardApp();
app.listen(port, () => {
  console.log(`Admit Card service listening on port ${port}`);
});
