import { z } from "zod";

/** 進め方の案の組み立て方（OptionDraft）。画面から送り返されるので、受け取るときに確かめる */
export const optionDraftSchema = z.object({
  title: z.string().min(1).max(200),
  reason: z.string().max(2000),
  risk: z.string().max(2000),
  prepWeeks: z.number(),
  singles: z.number(),
  singleIntervalWeeks: z.number(),
  releaseGapWeeks: z.number(),
  mvCount: z.number(),
  announceWeeks: z.number(),
  showAfterReleaseWeeks: z.number(),
  capacityPercent: z.number(),
});
