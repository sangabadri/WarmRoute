import { useEffect, useRef, useSyncExternalStore } from "react";
import { createHttpTransport, createSessionClient } from "../session";

export function useDashboard() {
  const clientRef = useRef(null);
  if (!clientRef.current) {
    clientRef.current = createSessionClient({
      transport: createHttpTransport(import.meta.env.VITE_API_BASE_URL),
    });
  }
  const client = clientRef.current;

  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);

  useEffect(() => {
    client.actions.init();
    return () => client.actions.dispose();
  }, [client]);

  return {
    ...snapshot,
    actions: client.actions,
  };
}
