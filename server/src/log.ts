export function log(message: string) {
  console.log(`${new Date().toISOString()} [cvm-kv] ${message}`);
}
