'use client';

import type {
  AutoPilotBudgetMinutes,
  AutoPilotFlowPlan,
  AutoPilotFlowStep,
  MemoryFeedbackRequest,
  MemoryInsightsResponse,
  TopicMasteryDelta,
} from '@/lib/v4-memory-contract';
import type { StudyDoc } from '@/lib/workspace-model';
import type { StudyNote } from '@/lib/notebook-model';

export type FlowStageProps = {
  open: boolean;
  plan: AutoPilotFlowPlan;
  currentIndex: number;
  insights?: MemoryInsightsResponse | null;
  docs: readonly StudyDoc[];
  notes: readonly StudyNote[];
  focusActive?: boolean;
  onAdvance: (nextIndex: number) => void;
  onChangeBudget?: (budget: AutoPilotBudgetMinutes) => void;
  onOpenSource: (step: AutoPilotFlowStep) => void;
  onFeedback?: (req: MemoryFeedbackRequest) => Promise<void>;
  onMasteryDelta?: (delta: TopicMasteryDelta) => void;
  onComplete: () => void;
  onClose: () => void;
};

/** Phase-0 typed stub; full Luminous Atelier FlowStage is implemented by T3. */
export default function FlowStage(_props: FlowStageProps) {
  void _props;
  return null;
}
