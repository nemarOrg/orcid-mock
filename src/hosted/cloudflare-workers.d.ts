// The one name the hosted entry takes from the Workers runtime's own module, declared here instead
// of depending on @cloudflare/workers-types, whose globals clash with the portable type check
// (ADR 0012). A Durable Object class must extend `DurableObject` for its methods to be callable by
// remote procedure call (RPC); workerd refuses RPC to any other class ("The receiving Durable
// Object does not support RPC, because its class was not declared with `extends DurableObject`").
// This file declares the module that only src/hosted.ts imports (ADR 0023); only workerd can load
// it, so that file is the one module under src/ that the portable tripwire test does not import.
declare module "cloudflare:workers" {
  export abstract class DurableObject<Env = unknown> {
    protected ctx: unknown;
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
}
