export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  if (result.url.includes("/dist/experiments/phase3rSchemaProbe/")) {
    process.stderr.write(`[phase3r-loaded-module]${result.url}\n`);
  }
  return result;
}
