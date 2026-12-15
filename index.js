/** Host half of dsh-iris-cost-meter: registers the session cost projection. */
import { costProjectionDefinition } from './cost.js';

export const name = 'iris-cost-meter';
export const inject = ['sessionProjections'];

export async function apply(ctx) {
  await ctx.sessionProjections.register(costProjectionDefinition);
}
