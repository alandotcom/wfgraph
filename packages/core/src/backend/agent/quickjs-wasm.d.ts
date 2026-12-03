/**
 * What `import ... from "quickjs-wasi/quickjs.wasm"` answers in a Worker
 * bundle: wrangler's default module rule loads a `.wasm` import as a compiled
 * `WebAssembly.Module`. Only `quickjs-executor-workerd.ts` imports it.
 */
declare module "quickjs-wasi/quickjs.wasm" {
  const interpreter: WebAssembly.Module;
  export default interpreter;
}
