import { createDepartmentApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.DEPARTMENT_PORT ?? 4010);
const app = createDepartmentApp();
app.listen(port, () => {
  console.log(`Department service listening on port ${port}`);
});
