import { v4 } from 'uuid';

// core-js covers language features, but the deposit dialog also uses this Web API.
if (typeof crypto.randomUUID !== 'function') {
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    writable: true,
    // Supplying options makes uuid use getRandomValues instead of calling back here.
    value: () => v4({}),
  });
}
