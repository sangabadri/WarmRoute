import { createHandler } from "./http.mjs";
import { createService } from "./service.mjs";
import { createDynamoStore, createMemoryStore } from "./stores.mjs";

let defaultHandlerPromise;

async function getDefaultHandler() {
  if (!defaultHandlerPromise) {
    defaultHandlerPromise = (async () => {
      const store = process.env.TABLE_NAME
        ? await createDynamoStore(process.env.TABLE_NAME)
        : createMemoryStore();
      return createHandler(createService(store));
    })();
    defaultHandlerPromise.catch(() => {
      defaultHandlerPromise = undefined;
    });
  }
  return defaultHandlerPromise;
}

export async function handle(event) {
  return (await getDefaultHandler())(event);
}

export const handler = handle;
