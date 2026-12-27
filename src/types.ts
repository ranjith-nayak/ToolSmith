import { z } from "zod";

export const ParamSchema = z.object({
  name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
  type: z.enum(["string", "number", "boolean"]),
  required: z.boolean(),
  description: z.string(),
});

/** One thing the API can do, as found in its docs. Each action becomes one MCP tool. */
export const ActionSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/),
  description: z.string(),
  endpoint: z.string(),
  params: z.array(ParamSchema),
  /** Realistic arguments used to test the tool. */
  exampleArgs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  /** Field names that must appear in a correct result. Empty if the docs name none. */
  expectInResult: z.array(z.string()),
});
export type Action = z.infer<typeof ActionSchema>;

export const ActionListSchema = z.object({ actions: z.array(ActionSchema) });
export const CodeSchema = z.object({ code: z.string().min(1) });

export type TestResult =
  | {
      passed: true;
      output: unknown;
      /** True when no expected field could be confirmed, so only a real, non-empty answer was checked. */
      loose: boolean;
    }
  | { passed: false; error: string };

/** One version of a tool's code and what happened when it ran. */
export interface Attempt {
  code: string;
  result: TestResult;
}

export interface ToolReport {
  action: Action;
  code: string;
  result: TestResult;
  /** How many times the code was rewritten. 0 means it was right first time. */
  repairs: number;
}
