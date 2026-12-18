import { createObjectionApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.OBJECTION_PORT ?? 4007);
const app = createObjectionApp();
app.listen(port, () => {
  console.log(`Objection service listening on port ${port}`);
});
