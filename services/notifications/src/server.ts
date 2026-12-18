import { createNotificationApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.NOTIFICATION_PORT ?? 4009);
const app = createNotificationApp();
app.listen(port, () => {
  console.log(`Notification service listening on port ${port}`);
});
