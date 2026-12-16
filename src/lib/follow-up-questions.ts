import { z } from "zod";

export const followUpQuestions = z.array(z.string().trim().min(8).max(180)).min(2).max(3)
  .refine((questions) => new Set(questions.map((question) => question.toLowerCase())).size === questions.length);

export function explorationFollowUps(questions: string[] | undefined, title: string) {
  const parsed = followUpQuestions.safeParse(questions);
  if (parsed.success) return parsed.data.map((question) => ({ label: question, question }));
  return [
    { label: "Show me a real-world example", question: `Show a concrete real-world example that helps explain: ${title}` },
    { label: "What are the limits of this model?", question: `What are the assumptions and limits of a model explaining: ${title}` },
    { label: "Explain a contrasting case", question: `Explain a contrasting case that helps me understand: ${title}` },
  ];
}
