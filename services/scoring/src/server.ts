import { createScoringApp } from './index.js';

const port = Number(process.env.PORT ?? process.env.SCORING_PORT ?? 4006);
const app = createScoringApp();
app.listen(port, () => {
  console.log(`Scoring service listening on port ${port}`);
});
