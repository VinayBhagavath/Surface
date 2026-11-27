"use server";
import { submit } from "@/lib/submit";
import type { EvidenceRequestedData } from "@/lib/types";

export async function startRun(input: EvidenceRequestedData) {
  return submit(input);
}
