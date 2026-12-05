"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { AssistantRecord, AssistantWorkspace } from "@/lib/assistant-types";
import { FloatingAssistant } from "./floating-assistant";

const RecordContext = createContext<(record?: AssistantRecord) => void>(() => {});

export function AssistantWorkspaceShell({ role, children }: { role: AssistantWorkspace; children: ReactNode }) {
  const [record, setRecord] = useState<AssistantRecord>();
  return <RecordContext.Provider value={setRecord}>
    {children}
    <FloatingAssistant role={role} record={record} />
  </RecordContext.Provider>;
}

export function useAssistantRecord(id?: string, reference?: string, kind?: AssistantRecord["kind"]) {
  const setRecord = useContext(RecordContext);
  useEffect(() => {
    if (!id || !reference) return;
    setRecord({ id, reference, kind });
    return () => setRecord(undefined);
  }, [id, reference, kind, setRecord]);
}
