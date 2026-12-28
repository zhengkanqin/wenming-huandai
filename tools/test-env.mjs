import { registerHooks } from 'node:module';

// Only test processes import this hook. Resolve both server and lib imports
// to a single fixture module without adding a test branch to production.
const samples = new URL('./test-data.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './seed.mjs' || specifier === './lib/seed.mjs') {
      return { url: samples, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});
