import { createProvider } from "./runtime.js";
import { writeOut } from "./output.js";

export async function runModels(
  baseUrl: string,
  apiKeyEnv: string,
  json: boolean,
  signal?: AbortSignal,
): Promise<number> {
  const provider = createProvider(baseUrl, apiKeyEnv);
  const models = await provider.listModels(signal);
  if (json) {
    writeOut(JSON.stringify(models, null, 2));
    return 0;
  }
  if (models.length === 0) {
    writeOut("The provider returned no models.");
    return 0;
  }
  for (const model of models) {
    const caps = model.capabilities.length > 0 ? model.capabilities.join(", ") : "unknown";
    writeOut(`${model.id}\t${caps}`);
  }
  return 0;
}
