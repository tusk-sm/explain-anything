import { createLibrary, createParser, defineComponent } from "@openuidev/lang-core";
import { z } from "zod";
import librarySpec from "../generated/spec.json" with { type: "json" };
import { mathFunctions } from "./model-functions.ts";
import { prepareExperiment } from "./program-validation.ts";
import { savedExploration } from "./exploration-history.ts";

export const { promptOptions, ...promptLibrary } = librarySpec;
export const serverParser = createParser(promptLibrary.schema, promptLibrary.root);
const componentSchemas: Record<string, object> = promptLibrary.schema.$defs;
export const serverLibrary = createLibrary({
  id: librarySpec.id,
  root: promptLibrary.root,
  components: Object.keys(promptLibrary.components).map((name) => {
    const schema = componentSchemas[name];
    const fields = schema && "properties" in schema && schema.properties && typeof schema.properties === "object"
      ? Object.keys(schema.properties) : [];
    return defineComponent({ name, description: name,
      props: z.looseObject(Object.fromEntries(fields.map((key) => [key, z.unknown()]))), component: () => null });
  }),
  functions: mathFunctions,
});

export function validateSavedScene(input: unknown) {
  const parsed = savedExploration.safeParse(input);
  if (!parsed.success || parsed.data.registry !== librarySpec.id) return null;
  const checked = prepareExperiment(parsed.data.program, serverParser, serverLibrary, parsed.data.contract);
  if ("failure" in checked) return null;
  return { ...parsed.data, program: checked.program };
}
