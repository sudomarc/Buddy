import { resolveTarget } from "./resolve.js";
import { writeOut } from "./output.js";

export interface ModelsOptions {
  baseUrl?: string;
  provider?: string;
  apiKeyEnv?: string;
  json: boolean;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}

export async function runModels(options: ModelsOptions): Promise<number> {
  const target = await resolveTarget({
    ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    ...(options.provider === undefined ? {} : { providerId: options.provider }),
    ...(options.apiKeyEnv === undefined ? {} : { explicitEnvName: options.apiKeyEnv }),
    env: options.env ?? process.env,
  });

  const models = await target.adapter.listModels(options.signal);
  if (options.json) {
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
