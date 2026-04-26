import type { StageId } from "@/types/ids";

export type Difficulty = "normal" | "hard";

export interface StageConfig {
  id: StageId;
  name: string;
  description: string;
  waveCount: number;
  background: string;
  unlockCondition: null | { highestWave: number } | { stageId: StageId };
}
